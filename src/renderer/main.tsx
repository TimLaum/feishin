import {
    PersistedClient,
    Persister,
    PersistQueryClientProvider,
} from '@tanstack/react-query-persist-client';
import { del, get, set } from 'idb-keyval';
import { createRoot } from 'react-dom/client';

import { App } from '/@/renderer/app';
import { queryClient } from '/@/renderer/lib/react-query';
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
