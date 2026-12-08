/* eslint-disable @typescript-eslint/explicit-function-return-type -- JavaScript de service worker, sans types */
// Importé par le service worker de la version web (workbox.importScripts, web.vite.config.ts).
// Sert les titres et pochettes téléchargés hors ligne, rangés par morceaux de 1 Mo dans
// Cache Storage (features/offline/web-offline-downloads.ts). Seuls les morceaux couverts par
// la plage demandée sont lus, en flux : jamais de fichier entier en mémoire (plantages iOS).
// Réponses 206 : iOS les exige pour lire un <audio>.
const OFFLINE_CACHE = 'feishin-offline-v2';
const CHUNK_SIZE = 1024 * 1024; // doit rester égal à CHUNK_SIZE dans web-offline-downloads.ts

const serveOffline = async (request, url) => {
    const cache = await caches.open(OFFLINE_CACHE);
    const relPath = url.pathname.slice('/offline/'.length);
    const metaResponse = await cache.match(`${url.origin}/offline-meta/${relPath}`);
    if (!metaResponse) return new Response('Not found', { status: 404 });

    const { chunks, size, type } = await metaResponse.json();
    const match = /bytes=(\d*)-(\d*)/.exec(request.headers.get('range') || '');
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

    let index = Math.floor(start / CHUNK_SIZE);
    const last = Math.min(Math.floor(end / CHUNK_SIZE), chunks - 1);
    const body = new ReadableStream({
        async pull(controller) {
            if (index > last) {
                controller.close();
                return;
            }
            const chunkResponse = await cache.match(
                `${url.origin}/offline-chunk/${relPath}/${index}`,
            );
            if (!chunkResponse) {
                controller.error(new Error('chunk missing'));
                return;
            }
            const bytes = new Uint8Array(await chunkResponse.arrayBuffer());
            const chunkStart = index * CHUNK_SIZE;
            const from = Math.max(start - chunkStart, 0);
            const to = Math.min(end - chunkStart + 1, bytes.byteLength);
            controller.enqueue(bytes.subarray(from, to));
            index += 1;
        },
    });

    const headers = {
        'Accept-Ranges': 'bytes',
        'Content-Length': String(end - start + 1),
        'Content-Type': type,
    };
    if (!match) return new Response(body, { headers });
    return new Response(body, {
        headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}` },
        status: 206,
    });
};

self.addEventListener('fetch', (event) => {
    const url = new URL(event.request.url);
    if (url.origin !== self.location.origin || !url.pathname.startsWith('/offline/')) return;
    event.respondWith(serveOffline(event.request, url));
});
