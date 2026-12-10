import { useEffect } from 'react';

import { nasFetch } from '/@/renderer/features/web-search/nas-fetch';
import { usePlayerStoreBase } from '/@/renderer/store';
import { isIOS } from '/@/renderer/utils/is-ios';

// Sur iPhone, les titres arrivent en MP3 transcodé par Navidrome (ReplayGain, voir
// use-stream-url). Au premier passage ce flux n'a ni taille ni Range : on fait transcoder le
// titre suivant d'avance par l'API musique, il sera servi depuis le cache de Navidrome, avec sa
// durée et l'avance dans le titre, y compris quand il démarre écran verrouillé.
export const IosPrewarm = () => {
    useEffect(() => {
        if (!isIOS) return undefined;
        return usePlayerStoreBase.subscribe(
            (state) => state.getPlayerData().nextSong?.id,
            (id) => {
                if (id) nasFetch(`/prewarm/${id}`, { method: 'POST' }).catch(() => {});
            },
        );
    }, []);

    return null;
};
