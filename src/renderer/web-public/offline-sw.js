/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript de service worker, sans types */
// Importé par le service worker de la version web (workbox.importScripts, web.vite.config.ts).
// Sert les titres et pochettes téléchargés hors ligne (Cache Storage, voir
// features/offline/web-offline-downloads.ts), avec les réponses partielles 206 qu'iOS exige
// pour lire un <audio>.
const OFFLINE_CACHE = 'feishin-offline';

const serveOffline = async (request, url) => {
    const cache = await caches.open(OFFLINE_CACHE);
    const cached = await cache.match(url.origin + url.pathname);
    if (!cached) return new Response('Not found', { status: 404 });

    const range = request.headers.get('range');
    const blob = await cached.blob();
    const type = cached.headers.get('content-type') || 'application/octet-stream';
    const size = blob.size;

    if (!range) {
        return new Response(blob, {
            headers: {
                'Accept-Ranges': 'bytes',
                'Content-Length': String(size),
                'Content-Type': type,
            },
        });
    }

    const match = /bytes=(\d*)-(\d*)/.exec(range);
    let start = match && match[1] ? Number(match[1]) : 0;
    let end = match && match[2] ? Number(match[2]) : size - 1;
    if (match && !match[1] && match[2]) {
        start = Math.max(0, size - Number(match[2]));
        end = size - 1;
    }
    end = Math.min(end, size - 1);

    if (start >= size || start > end) {
        return new Response(null, { headers: { 'Content-Range': `bytes */${size}` }, status: 416 });
    }

    return new Response(blob.slice(start, end + 1), {
        headers: {
            'Accept-Ranges': 'bytes',
            'Content-Length': String(end - start + 1),
            'Content-Range': `bytes ${start}-${end}/${size}`,
            'Content-Type': type,
        },
        status: 206,
    });
};

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin || !url.pathname.startsWith('/offline/')) return;
    event.respondWith(serveOffline(event.request, url));
});
