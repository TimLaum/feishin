import isElectron from 'is-electron';

import { webOfflineDownloads } from '/@/renderer/features/offline/web-offline-downloads';

// Téléchargements hors ligne : API native (Electron/Tauri) ou, en web, Cache Storage servi par
// le service worker. Absent si le navigateur n'a ni l'un ni l'autre.
export const offlineApi:
    | null
    | (Omit<Window['api']['offlineDownloads'], 'openFolder'> &
          Partial<Window['api']['offlineDownloads']>) = isElectron()
    ? window.api.offlineDownloads
    : 'caches' in window && 'serviceWorker' in navigator
      ? webOfflineDownloads
      : null;
