type DownloadRequest = Parameters<OfflineDownloads['download']>[0];
// Téléchargements hors ligne de la version web (PWA) : même contrat que l'API native
// (preload/offline-downloads.ts). Sur iPhone, un fichier entier en mémoire (FLAC de 30 à 70 Mo)
// faisait planter la page : chaque fichier est écrit dans Cache Storage par morceaux de 1 Mo,
// plus une fiche (taille, type, nombre de morceaux) écrite en dernier. Le service worker
// (web-public/offline-sw.js) recompose les plages demandées sans jamais charger le fichier entier.
type OfflineDownloads = Window['api']['offlineDownloads'];
type ProgressListener = Parameters<OfflineDownloads['onProgress']>[0];

export const WEB_OFFLINE_ENABLED = true;
export const WEB_OFFLINE_CACHE = 'feishin-offline-v2';
// Cache de la première version (fichiers entiers), purgé au démarrage
export const WEB_OFFLINE_LEGACY_CACHE = 'feishin-offline';
export const WEB_OFFLINE_PREFIX = './offline/';
// Doit rester égal à CHUNK_SIZE dans web-public/offline-sw.js
const CHUNK_SIZE = 1024 * 1024;

const listeners = new Set<ProgressListener>();

const url = (kind: 'chunk' | 'meta', relPath: string, index = 0) =>
    new URL(
        `./offline-${kind}/${encodeURI(relPath)}${kind === 'chunk' ? `/${index}` : ''}`,
        document.baseURI,
    ).href;

const AUDIO_TYPES: Record<string, string> = {
    aac: 'audio/aac',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
};

interface Meta {
    chunks: number;
    size: number;
    type: string;
}

const readMeta = async (cache: Cache, relPath: string): Promise<Meta | null> => {
    const response = await cache.match(url('meta', relPath));
    return response ? ((await response.json()) as Meta) : null;
};

// Lit la réponse en flux et l'écrit par morceaux : jamais plus d'un morceau en mémoire
const store = async (
    cache: Cache,
    relPath: string,
    response: Response,
    type: string,
    onBytes?: (received: number, total: number) => void,
) => {
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

    const total = Number(response.headers.get('content-length')) || 0;
    const reader = response.body.getReader();
    let buffer = new Uint8Array(CHUNK_SIZE);
    let filled = 0;
    let chunks = 0;
    let size = 0;

    const flush = async () => {
        if (filled === 0) return;
        await cache.put(url('chunk', relPath, chunks), new Response(buffer.slice(0, filled)));
        chunks += 1;
        filled = 0;
        buffer = new Uint8Array(CHUNK_SIZE);
    };

    for (;;) {
        const { done, value } = await reader.read();
        if (done) break;

        let offset = 0;
        while (offset < value.byteLength) {
            const take = Math.min(CHUNK_SIZE - filled, value.byteLength - offset);
            buffer.set(value.subarray(offset, offset + take), filled);
            filled += take;
            offset += take;
            if (filled === CHUNK_SIZE) await flush();
        }
        size += value.byteLength;
        onBytes?.(size, total);
    }
    await flush();

    // Fiche écrite en dernier : un fichier interrompu n'est jamais considéré présent
    const meta: Meta = { chunks, size, type };
    await cache.put(url('meta', relPath), new Response(JSON.stringify(meta)));
    return size;
};

const removeOne = async (cache: Cache, relPath: string) => {
    const meta = await readMeta(cache, relPath);
    await cache.delete(url('meta', relPath));
    for (let index = 0; index < (meta?.chunks ?? 0); index += 1) {
        await cache.delete(url('chunk', relPath, index));
    }
};

const download: OfflineDownloads['download'] = async ({
    container,
    coverUrl,
    key,
    url: sourceUrl,
}: DownloadRequest) => {
    // iOS : sans stockage persistant, le système peut vider le cache s'il manque de place
    await navigator.storage?.persist?.().catch(() => false);

    const cache = await caches.open(WEB_OFFLINE_CACHE);
    const ext = (container || 'mp3').toLowerCase();
    const relPath = `${key}.${ext}`;
    // Nouveau téléchargement d'un titre déjà présent : pas de morceaux orphelins s'il est plus court
    await removeOne(cache, relPath);

    const size = await store(
        cache,
        relPath,
        await fetch(sourceUrl),
        AUDIO_TYPES[ext] ?? 'application/octet-stream',
        (received, total) => listeners.forEach((listener) => listener({ key, received, total })),
    );

    let coverRelPath: null | string = null;
    if (coverUrl) {
        try {
            const cover = await fetch(coverUrl);
            await store(
                cache,
                `${key}.cover`,
                cover,
                cover.headers.get('content-type') || 'image/jpeg',
            );
            coverRelPath = `${key}.cover`;
        } catch {
            coverRelPath = null; // pochette facultative
        }
    }

    return { coverRelPath, filePath: relPath, relPath, size };
};

const remove: OfflineDownloads['remove'] = async (relPaths) => {
    const cache = await caches.open(WEB_OFFLINE_CACHE);
    for (const relPath of relPaths) await removeOne(cache, relPath);
};

const verify: OfflineDownloads['verify'] = async (relPaths) => {
    const cache = await caches.open(WEB_OFFLINE_CACHE);
    const found = await Promise.all(
        relPaths.map(async (relPath) => [relPath, Boolean(await readMeta(cache, relPath))]),
    );
    return Object.fromEntries(found);
};

const onProgress: OfflineDownloads['onProgress'] = (listener) => {
    listeners.add(listener);
    return () => {
        listeners.delete(listener);
    };
};

export const webOfflineDownloads: Omit<OfflineDownloads, 'openFolder'> = {
    download,
    onProgress,
    remove,
    verify,
};
