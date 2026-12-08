import isElectron from 'is-electron';

import {
    offlineActions,
    useOfflineStoreBase,
} from '/@/renderer/features/offline/store/offline-store';
import {
    WEB_OFFLINE_CACHE,
    WEB_OFFLINE_ENABLED,
    webOfflineDownloads,
} from '/@/renderer/features/offline/web-offline-downloads';

// Téléchargements hors ligne : API native (Electron/Tauri) ou, en web, Cache Storage servi par
// le service worker. Absent si le navigateur n'a ni l'un ni l'autre.
export const offlineApi:
    | null
    | (Omit<Window['api']['offlineDownloads'], 'openFolder'> &
          Partial<Window['api']['offlineDownloads']>) = isElectron()
    ? window.api.offlineDownloads
    : // Désactivé en web : sur iPhone, les FLAC téléchargés saturaient la mémoire et la
      // page plantait en boucle au démarrage (reprise de la file). Voir web-offline-downloads.
      WEB_OFFLINE_ENABLED && 'caches' in window && 'serviceWorker' in navigator
      ? webOfflineDownloads
      : null;

// Web désactivé : on libère l'espace des téléchargements déjà faits (plusieurs Go en FLAC)
// et on vide la liste, pour que rien ne tente de les relire
if (!isElectron() && !WEB_OFFLINE_ENABLED && 'caches' in window) {
    caches.delete(WEB_OFFLINE_CACHE).catch(() => {});
    const clearEntries = () => {
        if (Object.keys(useOfflineStoreBase.getState().entries).length > 0) {
            offlineActions().removeAll();
        }
    };
    if (useOfflineStoreBase.persist.hasHydrated()) clearEntries();
    else useOfflineStoreBase.persist.onFinishHydration(clearEntries);
}
