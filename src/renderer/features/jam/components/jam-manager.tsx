import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';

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
import { LibraryItem } from '/@/shared/types/domain-types';
import { Play } from '/@/shared/types/types';

const POLL_MS = 4000;

interface JamItem {
    by: string;
    n: number;
    song_id: null | string;
    status: 'error' | 'ok' | 'pending';
    title: string;
}

// Comme Spotify : les ajouts du jam passent après ceux déjà en file, avant le reste de la file
const insertPosition = (items: JamItem[], handled: Set<number>) => {
    const jamIds = new Set(
        items.flatMap((it) => (handled.has(it.n) && it.song_id ? [it.song_id] : [])),
    );
    const state = usePlayerStoreBase.getState();
    let index = state.player.index;
    if (isShuffleEnabled(state)) index = mapShuffledToQueueIndex(index, state.queue.shuffled);
    const last = state
        .getQueue()
        .items.slice(index + 1)
        .reverse()
        .find((song) => jamIds.has(song.id));
    return last ? { edge: 'bottom' as const, uniqueId: last._uniqueId } : Play.NEXT;
};

/** Jam en cours : met dans la file les titres ajoutés par les invités sur la page du lien. */
export const JamManager = () => {
    const { t } = useTranslation();
    const token = useJamStore((s) => s.token);
    const serverId = useCurrentServerId();
    const { addToQueueByFetch } = usePlayer();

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
                // Un titre en cours de téléchargement n'attend pas les suivants : il arrivera plus tard
                const fresh = items.filter((it) => !handled.has(it.n) && it.status !== 'pending');
                if (!fresh.length) return;
                const added = fresh.filter((it) => it.status === 'ok' && it.song_id);
                if (added.length) {
                    await addToQueueByFetch(
                        serverId,
                        added.map((it) => it.song_id as string),
                        LibraryItem.SONG,
                        insertPosition(items, handled),
                        { skipConfirmation: true },
                    );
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
    }, [token, serverId, addToQueueByFetch, t]);

    return null;
};
