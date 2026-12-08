import isElectron from 'is-electron';

import {
    WEB_OFFLINE_ENABLED,
    WEB_OFFLINE_LEGACY_CACHE,
    webOfflineDownloads,
} from '/@/renderer/features/offline/web-offline-downloads';

// Téléchargements hors ligne : API native (Electron/Tauri) ou, en web, Cache Storage servi par
// le service worker. Absent si le navigateur n'a ni l'un ni l'autre.
export const offlineApi:
    | null
    | (Omit<Window['api']['offlineDownloads'], 'openFolder'> &
          Partial<Window['api']['offlineDownloads']>) = isElectron()
    ? window.api.offlineDownloads
    : WEB_OFFLINE_ENABLED && 'caches' in window && 'serviceWorker' in navigator
      ? webOfflineDownloads
      : null;

// Première version web (fichiers entiers, plantages iOS) : on libère son espace
if (!isElectron() && 'caches' in window) {
    caches.delete(WEB_OFFLINE_LEGACY_CACHE).catch(() => {});
}
