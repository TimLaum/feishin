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
} from '/@/renderer/store';
import { logger } from '/@/renderer/utils/logger';
import { toast } from '/@/shared/components/toast/toast';
import { QueueSong, Song } from '/@/shared/types/domain-types';
import { Play } from '/@/shared/types/types';

const POLL_MS = 4000;

interface JamItem {
    by: string;
    n: number;
    song_id: null | string;
    status: 'error' | 'ok' | 'pending';
    title: string;
}

// Entrées de file créées par le jam. Par identifiant d'entrée et non de titre : la file peut
// contenir toute la bibliothèque, le même titre y est alors aussi bien plus loin.
// shortcut: perdu au rechargement de l'app (les ajouts suivants repartent juste après le titre en cours)
const queued = new Set<string>();

// Comme Spotify : les ajouts du jam passent juste après le titre en cours, à la suite des
// ajouts du jam qui le suivent déjà ; file vide = lecture immédiate
const insertPosition = () => {
    const state = usePlayerStoreBase.getState();
    const queue = state.getQueue().items;
    if (!queue.length) return Play.NOW;
    let index = state.player.index;
    if (isShuffleEnabled(state)) index = mapShuffledToQueueIndex(index, state.queue.shuffled);
    let last: QueueSong | undefined;
    for (const song of queue.slice(index + 1)) {
        if (!queued.has(song._uniqueId)) break;
        last = song;
    }
    return last ? { edge: 'bottom' as const, uniqueId: last._uniqueId } : Play.NEXT;
};

/** Jam en cours : met dans la file les titres ajoutés par les invités. */
export const JamManager = () => {
    const { t } = useTranslation();
    const token = useJamStore((s) => s.token);
    const serverId = useCurrentServerId();
    const { addToQueueByData } = usePlayer();

    useEffect(() => {
        if (!token || !serverId) return;
        let busy = false;

        const tick = async () => {
            if (busy) return;
            busy = true;
            try {
                const res = await nasFetch(`/j/${token}/queue`);
                if (res.status === 404) {
                    useJamStore.getState().stop();
                    toast.info({ message: t('player.jamEnded') });
                    return;
                }
                if (!res.ok) return;
                const { items } = (await res.json()) as { items: JamItem[] };
                const handled = new Set(useJamStore.getState().handled);
                // Un titre en cours de téléchargement ne bloque pas les suivants : il arrivera plus tard
                const fresh = items.filter((it) => !handled.has(it.n) && it.status !== 'pending');
                if (!fresh.length) return;
                // Par le détail de chaque titre : addToQueueByFetch ne sait pas charger des titres
                // par id (fetchSongsByItemType n'a pas de cas SONG) et ne mettait rien en file
                const added = fresh.filter((it) => it.status === 'ok' && it.song_id);
                const songs = (
                    await Promise.all(
                        added.map((it) =>
                            api.controller
                                .getSongDetail({
                                    apiClientProps: { serverId },
                                    query: { id: it.song_id as string },
                                })
                                .catch(() => null),
                        ),
                    )
                ).filter((song): song is Song => Boolean(song));
                if (songs.length) {
                    const before = new Set(usePlayerStoreBase.getState().queue.default);
                    addToQueueByData(songs, insertPosition(), undefined, undefined, true);
                    for (const id of usePlayerStoreBase.getState().queue.default) {
                        if (!before.has(id)) queued.add(id);
                    }
                    toast.info({
                        message: added.map((it) => `${it.title} (${it.by})`).join(', '),
                        title: t('player.jamAdded'),
                    });
                }
                useJamStore.getState().markHandled(fresh.map((it) => it.n));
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
