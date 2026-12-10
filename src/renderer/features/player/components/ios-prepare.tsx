import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';

import { prefetchIosSongUrl } from '/@/renderer/features/player/audio-player/hooks/use-stream-url';
import { usePlayerStoreBase, useSettingsStore } from '/@/renderer/store';
import { isIOS } from '/@/renderer/utils/is-ios';

// Titres préparés d'avance sur iPhone (fichier FLAC sur le NAS + URL signée) : passer plusieurs
// titres d'affilée, écran verrouillé, ne fait plus attendre la préparation de chacun
const AHEAD = 5;

export const IosPrepare = () => {
    const queryClient = useQueryClient();

    useEffect(() => {
        if (!isIOS) return undefined;
        return usePlayerStoreBase.subscribe(
            (state) => {
                // Ordre de la file = ordre de lecture (aléatoire rangé, voir fin de player.store)
                const { default: order, songs } = state.queue;
                return order
                    .slice(Math.max(0, state.player.index), state.player.index + 1 + AHEAD)
                    .map((uid) => songs[uid])
                    .filter(Boolean);
            },
            (upcoming) => {
                if (useSettingsStore.getState().playback.transcode.enabled) return;
                upcoming.forEach((song) => prefetchIosSongUrl(queryClient, song));
            },
            {
                equalityFn: (a, b) =>
                    a.length === b.length &&
                    a.every((song, i) => song._uniqueId === b[i]._uniqueId),
            },
        );
    }, [queryClient]);

    return null;
};
