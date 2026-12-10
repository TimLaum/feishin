import {
    PersistedClient,
    Persister,
    PersistQueryClientProvider,
} from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import isElectron from 'is-electron';
import { createRoot } from 'react-dom/client';

import { App } from '/@/renderer/app';
import { queryClient } from '/@/renderer/lib/react-query';
import { usePlayerStoreBase } from '/@/renderer/store';
import { startTauriMigrationExport } from '/@/renderer/tauri-migration-export';

function createIDBPersister(idbValidKey: IDBValidKey = 'reactQuery') {
    return {
        persistClient: async (client: PersistedClient) => {
            set(idbValidKey, client);
        },
        removeClient: async () => {
            await del(idbValidKey);
        },
        restoreClient: async () => {
            return await get<PersistedClient>(idbValidKey);
        },
    } as Persister;
}

const indexedDbPersister = createIDBPersister('feishin');

// Version web mise à jour pendant que l'appli était ouverte : les morceaux de code de l'ancienne
// version n'existent plus (« text/html is not a valid JavaScript MIME type »). On recharge sur la
// nouvelle, une seule fois par minute pour ne jamais boucler.
// Appli web installée (iPhone) : reprise depuis la mémoire sans rechargement, elle gardait
// l'ancienne version des heures. Au retour au premier plan, recherche de mise à jour ; la nouvelle
// version installée (skipWaiting + clientsClaim), rechargement dès que rien ne joue.
if (!isElectron() && 'serviceWorker' in navigator) {
    const hadController = Boolean(navigator.serviceWorker.controller);
    let updated = false;
    const reloadIfIdle = () => {
        if (!updated || document.visibilityState !== 'visible') return;
        if (usePlayerStoreBase.getState().player.status === 'playing') return;
        window.location.reload();
    };
    navigator.serviceWorker.addEventListener('controllerchange', () => {
        // Première installation : pas une mise à jour
        if (!hadController) return;
        updated = true;
        reloadIfIdle();
    });
    document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return;
        reloadIfIdle();
        navigator.serviceWorker
            .getRegistration()
            .then((registration) => registration?.update())
            .catch(() => undefined);
    });
    usePlayerStoreBase.subscribe((state) => state.player.status, reloadIfIdle);
}

window.addEventListener('vite:preloadError', (event) => {
    let last = 0;
    try {
        last = Number(sessionStorage.getItem('feishin-chunk-reload')) || 0;
    } catch {
        /* stockage indisponible : on recharge quand même */
    }
    if (Date.now() - last < 60_000) return;
    event.preventDefault();
    try {
        sessionStorage.setItem('feishin-chunk-reload', String(Date.now()));
    } catch {
        /* idem */
    }
    window.location.reload();
});

startTauriMigrationExport();

createRoot(document.getElementById('root')!).render(
    <PersistQueryClientProvider
        client={queryClient}
        persistOptions={{
            buster: 'feishin',
            dehydrateOptions: {
                shouldDehydrateQuery: (query) => {
                    const isSuccess = query.state.status === 'success';
                    const isLyricsQueryKey =
                        query.queryKey.includes('song') &&
                        query.queryKey.includes('lyrics') &&
                        query.queryKey.includes('select');

                    return isSuccess && isLyricsQueryKey;
                },
            },
            hydrateOptions: {
                defaultOptions: {
                    queries: {
                        gcTime: Infinity,
                    },
                },
            },
            maxAge: Infinity,
            persister: indexedDbPersister,
        }}
    >
        <App />
    </PersistQueryClientProvider>,
);
