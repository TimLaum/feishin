import { useMemo } from 'react';

import { api } from '/@/renderer/api';
import { useIsMobile } from '/@/renderer/hooks/use-is-mobile';
import { useCurrentServer } from '/@/renderer/store';

type PlaylistListArgs = Parameters<typeof api.controller.getPlaylistList>[0];

/**
 * Mobile : les playlists de l'utilisateur d'abord, celles des autres comptes ensuite (même tri
 * à l'intérieur de chaque groupe). Navidrome ne sait pas trier ainsi : tout est chargé puis découpé.
 * shortcut: une requête complète par page, à revoir au-delà de quelques centaines de playlists.
 */
export const usePlaylistListQueryFn = () => {
    const isMobile = useIsMobile();
    const userId = useCurrentServer()?.userId;

    return useMemo(() => {
        if (!isMobile || !userId) return api.controller.getPlaylistList;

        return async ({ apiClientProps, query }: PlaylistListArgs) => {
            const all = await api.controller.getPlaylistList({
                apiClientProps,
                query: { ...query, limit: 10000, startIndex: 0 },
            });
            const items = [...all.items].sort(
                (a, b) => Number(b.ownerId === userId) - Number(a.ownerId === userId),
            );
            return {
                ...all,
                items: items.slice(
                    query.startIndex,
                    query.startIndex + (query.limit || items.length),
                ),
                startIndex: query.startIndex,
            };
        };
    }, [isMobile, userId]);
};
