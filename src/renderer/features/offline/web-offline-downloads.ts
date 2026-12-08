type DownloadRequest = Parameters<OfflineDownloads['download']>[0];
// Téléchargements hors ligne de la version web (PWA) : même contrat que l'API native
// (preload/offline-downloads.ts), fichiers rangés dans Cache Storage. Le service worker
// (web-public/offline-sw.js) les sert sous ./offline/ avec les requêtes Range qu'exige iOS.
type OfflineDownloads = Window['api']['offlineDownloads'];
type ProgressListener = Parameters<OfflineDownloads['onProgress']>[0];

export const WEB_OFFLINE_ENABLED = false;
export const WEB_OFFLINE_CACHE = 'feishin-offline';
export const WEB_OFFLINE_PREFIX = './offline/';

const listeners = new Set<ProgressListener>();

const offlineUrl = (relPath: string) =>
    new URL(`${WEB_OFFLINE_PREFIX}${encodeURI(relPath)}`, document.baseURI).href;

const AUDIO_TYPES: Record<string, string> = {
    aac: 'audio/aac',
    flac: 'audio/flac',
    m4a: 'audio/mp4',
    mp3: 'audio/mpeg',
    ogg: 'audio/ogg',
    opus: 'audio/ogg',
    wav: 'audio/wav',
};

// Copie la réponse dans le cache en flux (pas de fichier entier en mémoire), en comptant les octets
const store = async (
    cache: Cache,
    relPath: string,
    response: Response,
    contentType: string,
    onBytes?: (received: number, total: number) => void,
) => {
    if (!response.ok || !response.body) throw new Error(`HTTP ${response.status}`);

    const total = Number(response.headers.get('content-length')) || 0;
    let received = 0;
    const counter = new TransformStream<Uint8Array, Uint8Array>({
        transform(chunk, controller) {
            received += chunk.byteLength;
            onBytes?.(received, total);
            controller.enqueue(chunk);
        },
    });

    await cache.put(
        offlineUrl(relPath),
        new Response(response.body.pipeThrough(counter), {
            headers: { 'Content-Type': contentType },
        }),
    );
    return received;
};

const download: OfflineDownloads['download'] = async ({
    container,
    coverUrl,
    key,
    url,
}: DownloadRequest) => {
    // iOS : sans stockage persistant, le système peut vider le cache s'il manque de place
    await navigator.storage?.persist?.().catch(() => false);

    const cache = await caches.open(WEB_OFFLINE_CACHE);
    const ext = (container || 'mp3').toLowerCase();
    const relPath = `${key}.${ext}`;

    const size = await store(
        cache,
        relPath,
        await fetch(url),
        AUDIO_TYPES[ext] ?? 'application/octet-stream',
        (received, total) => listeners.forEach((listener) => listener({ key, received, total })),
    );

    let coverRelPath: null | string = null;
    if (coverUrl) {
        try {
            const cover = await fetch(coverUrl);
            coverRelPath = `${key}.cover`;
            await store(
                cache,
                coverRelPath,
                cover,
                cover.headers.get('content-type') || 'image/jpeg',
            );
        } catch {
            coverRelPath = null; // pochette facultative
        }
    }

    return { coverRelPath, filePath: relPath, relPath, size };
};

const remove: OfflineDownloads['remove'] = async (relPaths) => {
    const cache = await caches.open(WEB_OFFLINE_CACHE);
    await Promise.all(relPaths.map((relPath) => cache.delete(offlineUrl(relPath))));
};

const verify: OfflineDownloads['verify'] = async (relPaths) => {
    const cache = await caches.open(WEB_OFFLINE_CACHE);
    const found = await Promise.all(
        relPaths.map(async (relPath) => [relPath, Boolean(await cache.match(offlineUrl(relPath)))]),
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
