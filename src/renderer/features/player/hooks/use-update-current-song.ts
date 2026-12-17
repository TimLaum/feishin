import { useQueryClient } from '@tanstack/react-query';
import isEqual from 'lodash/isEqual';
import { useCallback } from 'react';

import { api } from '/@/renderer/api';
import { queryKeys } from '/@/renderer/api/query-keys';
import { usePlayerEvents } from '/@/renderer/features/player/audio-player/hooks/use-player-events';
import { queryClient } from '/@/renderer/lib/react-query';
import {
    uniqueSeekToTimestamp,
    updateQueueSong,
    usePlayerProperties,
    usePlayerStoreBase,
} from '/@/renderer/store/player.store';
import { logger } from '/@/renderer/utils/logger';
import { QueueSong, SongDetailQuery } from '/@/shared/types/domain-types';
import { PlayerStyle } from '/@/shared/types/types';

const EDIT_REFRESH_ATTEMPTS = 15;
const EDIT_REFRESH_DELAY_MS = 2000;

/**
 * Après une édition des tags, Navidrome ne voit le fichier réécrit qu'à son rescan : on relit
 * chaque titre de la file jusqu'à ce que son updatedAt change, puis on le remplace. Sans ça,
 * pochette et infos restent les anciennes, et l'URL de transcodage (jeton lié à updatedAt)
 * est refusée par Navidrome, d'où des relances en boucle puis l'arrêt de la lecture.
 */
export const refreshEditedQueueSongs = (serverId: string, ids: string[]) => {
    const queued = Object.values(usePlayerStoreBase.getState().queue.songs);
    const fetchSong = (id: string) =>
        api.controller
            .getSongDetail({ apiClientProps: { serverId }, query: { id } })
            .catch(() => null);
    return Promise.all(
        ids.map(async (id) => {
            if (!queued.some((s) => s.id === id && s._serverId === serverId)) return;
            // référence lue côté serveur (updatedAt vide dans la file pour les titres Subsonic) ;
            // le watcher de Navidrome attend ~5 s après l'écriture avant de rescanner
            const before = await fetchSong(id);
            let song = before;
            for (let attempt = 0; attempt < EDIT_REFRESH_ATTEMPTS; attempt += 1) {
                await new Promise((resolve) => setTimeout(resolve, EDIT_REFRESH_DELAY_MS));
                song = (await fetchSong(id)) ?? song;
                if (song && song.updatedAt !== before?.updatedAt) break;
            }
            // rescan pas vu (déjà passé ou trop lent) : on prend quand même la dernière version
            if (!song) return;
            updateQueueSong(id, song);
            queryClient.invalidateQueries({ queryKey: queryKeys.songs.lyrics(serverId) });
        }),
    );
};

export const useUpdateCurrentSong = () => {
    const queryClient = useQueryClient();

    const handleSongChange = useCallback(
        async (properties: { index: number; song: QueueSong | undefined }) => {
            const currentSong = properties.song;

            if (!currentSong?.id || !currentSong?._serverId) {
                return;
            }

            try {
                const queryFilter: SongDetailQuery = { id: currentSong.id };
                const queryKey = queryKeys.songs.detail(currentSong._serverId, queryFilter);

                const updatedSong = await queryClient.fetchQuery({
                    queryFn: async ({ signal }) =>
                        api.controller.getSongDetail({
                            apiClientProps: {
                                serverId: currentSong._serverId,
                                signal,
                            },
                            query: queryFilter,
                        }),
                    queryKey,
                });

                if (updatedSong) {
                    // eslint-disable-next-line @typescript-eslint/no-unused-vars
                    const { _uniqueId, ...currentSongData } = currentSong;

                    if (!isEqual(currentSongData, updatedSong)) {
                        updateQueueSong(currentSong.id, updatedSong);

                        logger.debug('Differences found, updating song in queue', {
                            id: currentSong.id,
                            name: updatedSong.name,
                        });
                    }
                }
            } catch (error) {
                logger.error('Failed to update song in queue', {
                    error: error instanceof Error ? error.message : String(error),
                    id: currentSong.id,
                });
            }
        },
        [queryClient],
    );

    const resetSeekToTimestamp = useCallback(() => {
        usePlayerStoreBase.setState((state) => {
            state.player.seekToTimestamp = uniqueSeekToTimestamp(0);
        });
    }, []);

    const { transitionType } = usePlayerProperties();

    usePlayerEvents(
        {
            onCurrentSongChange: (properties, prev) => {
                // Only update if the song actually changed
                if (
                    properties.song?.id !== prev.song?.id ||
                    properties.song?._uniqueId !== prev.song?._uniqueId
                ) {
                    handleSongChange(properties);
                    // Prevents issues with lingering seekToTimestamp on song autonext
                    if (transitionType !== PlayerStyle.CROSSFADE) {
                        resetSeekToTimestamp();
                    }
                }
            },
        },
        [handleSongChange, resetSeekToTimestamp, transitionType],
    );
};

export const UpdateCurrentSongHook = () => {
    useUpdateCurrentSong();
    return null;
};
