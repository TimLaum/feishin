import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

import { api } from '/@/renderer/api';
import { useJamStore } from '/@/renderer/features/jam/jam-store';
import { usePlayer } from '/@/renderer/features/player/context/player-context';
import { nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import {
    isShuffleEnabled,
    mapShuffledToQueueIndex,
    useCurrentServerId,
    usePlayerStoreBase,
    useTimestampStoreBase,
} from '/@/renderer/store';
import { logger } from '/@/renderer/utils/logger';
import { toast } from '/@/shared/components/toast/toast';
import { QueueSong, Song } from '/@/shared/types/domain-types';
import { Play, PlayerStatus } from '/@/shared/types/types';

const POLL_MS = 3000;
// Titres à venir montrés aux invités
const QUEUE_SHARED = 50;

interface JamCommand {
    op: 'after' | 'down' | 'next' | 'up';
    // op « after » (glisser-déposer) : entrée après laquelle placer
    target?: string;
    uid: string;
}

interface JamItem {
    by: string;
    n: number;
    song_id: null | string;
    status: 'error' | 'ok' | 'pending';
    title: string;
}

// Entrées de file créées par le jam -> prénom de qui les a ajoutées. Par identifiant d'entrée
// et non de titre : la file peut contenir toute la bibliothèque, le même titre y est plus loin.
// shortcut: perdu au rechargement de l'app (les ajouts suivants repartent juste après le titre en cours)
const queued = new Map<string, string>();

const upcoming = () => {
    const state = usePlayerStoreBase.getState();
    const items = state.getQueue().items;
    let index = state.player.index;
    if (isShuffleEnabled(state)) index = mapShuffledToQueueIndex(index, state.queue.shuffled);
    return { current: items[index] as QueueSong | undefined, next: items.slice(index + 1) };
};

// Comme Spotify : les ajouts du jam passent juste après le titre en cours, à la suite des
// ajouts du jam qui le suivent déjà ; file vide = lecture immédiate
const insertPosition = () => {
    const { current, next } = upcoming();
    if (!current) return Play.NOW;
    let last: QueueSong | undefined;
    for (const song of next) {
        if (!queued.has(song._uniqueId)) break;
        last = song;
    }
    return last ? { edge: 'bottom' as const, uniqueId: last._uniqueId } : Play.NEXT;
};

// Déplacements demandés depuis la page invités
// shortcut: en lecture aléatoire, déplace dans l'ordre de la file et non dans l'ordre de lecture
const applyCommand = ({ op, target, uid }: JamCommand) => {
    const { current, next } = upcoming();
    const i = next.findIndex((song) => song._uniqueId === uid);
    if (!current || i === -1) return;
    const { moveSelectedTo } = usePlayerStoreBase.getState();
    if (op === 'next' && i > 0) moveSelectedTo([next[i]], current._uniqueId, 'bottom');
    if (op === 'after' && target && target !== uid && next.some((s) => s._uniqueId === target)) {
        moveSelectedTo([next[i]], target, 'bottom');
    }
    if (op === 'up' && i > 0) moveSelectedTo([next[i]], next[i - 1]._uniqueId, 'top');
    if (op === 'down' && i < next.length - 1) {
        moveSelectedTo([next[i]], next[i + 1]._uniqueId, 'bottom');
    }
};

// Lecture et file de l'hôte, pour la page invités (position exacte, ordre réel)
const publishState = async (token: string) => {
    const { current, next } = upcoming();
    const song = (s: QueueSong) => ({
        artist: (s.artistName ?? '').slice(0, 300),
        duration: (s.duration ?? 0) / 1000,
        song_id: s.id,
        title: (s.name ?? '').slice(0, 300),
    });
    const res = await nasFetch(`/jam/${token}/state`, {
        body: JSON.stringify({
            now: current && {
                ...song(current),
                playing: usePlayerStoreBase.getState().player.status === PlayerStatus.PLAYING,
                position: useTimestampStoreBase.getState().timestamp,
            },
            queue: next.slice(0, QUEUE_SHARED).map((s) => ({
                ...song(s),
                by: queued.get(s._uniqueId) ?? null,
                uid: s._uniqueId,
            })),
        }),
        headers: { 'Content-Type': 'application/json' },
        method: 'POST',
    });
    if (!res.ok) return;
    const { commands } = (await res.json()) as { commands: JamCommand[] };
    commands.forEach(applyCommand);
};

/** Jam en cours : met en file les ajouts des invités, publie la lecture, applique leurs déplacements. */
export const JamManager = () => {
    const { t } = useTranslation();
    const token = useJamStore((s) => s.token);
    const serverId = useCurrentServerId();
    const { addToQueueByData } = usePlayer();

    useEffect(() => {
        if (!token || !serverId) return;
        let busy = false;

        const addFromGuests = async () => {
            const res = await nasFetch(`/j/${token}/queue`);
            if (res.status === 404) {
                useJamStore.getState().stop();
                toast.info({ message: t('player.jamEnded') });
                return false;
            }
            if (!res.ok) return true;
            const { items } = (await res.json()) as { items: JamItem[] };
            const handled = new Set(useJamStore.getState().handled);
            // Un titre en cours de téléchargement ne bloque pas les suivants : il arrivera plus tard
            const fresh = items.filter((it) => !handled.has(it.n) && it.status !== 'pending');
            if (!fresh.length) return true;
            // Par le détail de chaque titre : addToQueueByFetch ne sait pas charger des titres
            // par id (fetchSongsByItemType n'a pas de cas SONG) et ne mettait rien en file
            const added = fresh.filter((it) => it.status === 'ok' && it.song_id);
            const loaded = await Promise.all(
                added.map((it) =>
                    api.controller
                        .getSongDetail({
                            apiClientProps: { serverId },
                            query: { id: it.song_id as string },
                        })
                        .then((song) => (song ? { by: it.by, song } : null))
                        .catch(() => null),
                ),
            );
            const ready = loaded.filter((x): x is { by: string; song: Song } => Boolean(x));
            if (ready.length) {
                const before = new Set(usePlayerStoreBase.getState().queue.default);
                addToQueueByData(
                    ready.map((x) => x.song),
                    insertPosition(),
                    undefined,
                    undefined,
                    true,
                );
                // Nouvelles entrées dans l'ordre d'insertion, celui de « ready »
                const newIds = usePlayerStoreBase
                    .getState()
                    .queue.default.filter((id) => !before.has(id));
                newIds.forEach((id, i) => queued.set(id, ready[i]?.by ?? ''));
                toast.info({
                    message: ready.map((x) => `${x.song.name} (${x.by})`).join(', '),
                    title: t('player.jamAdded'),
                });
            }
            useJamStore.getState().markHandled(fresh.map((it) => it.n));
            return true;
        };

        const tick = async () => {
            if (busy) return;
            busy = true;
            try {
                if (await addFromGuests()) await publishState(token);
            } catch (error) {
                logger.error('Jam poll failed', { error: (error as Error).message });
            } finally {
                busy = false;
            }
        };

        tick();
        const id = setInterval(tick, POLL_MS);
        return () => clearInterval(id);
    }, [token, serverId, addToQueueByData, t]);

    return null;
};
