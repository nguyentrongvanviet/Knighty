import { createServer } from 'node:http';
import { Readable } from 'node:stream';
import { readFile } from 'node:fs/promises';
import { createApi, memoryStore } from './api.mjs';
import { prepareStages } from './public/motion.mjs';
import { attachRealtime } from './realtime.mjs';
import { contentType } from './types.mjs';

const world = JSON.parse(await readFile(new URL('./world.generated.json', import.meta.url), 'utf8'));
const viewData = JSON.parse(await readFile(new URL('./public/world.json', import.meta.url), 'utf8'));
const collision = Object.fromEntries(Object.entries(world).map(([name, { rectangles, obstacles }]) =>
    [name, { rectangles, obstacles }]));
const stageData = JSON.stringify({ ...viewData, collision, realtime: true });
const stages = prepareStages(world);
const store = memoryStore();
const api = createApi(store, stages, { realtime: true });
const server = createServer(async (incoming, outgoing) => {
    const protocol = incoming.socket.encrypted ? 'https://' : 'http://';
    const url = new URL(incoming.url, protocol + incoming.headers.host);
    let response;
    if (url.pathname.startsWith('/api/')) {
        const request = new Request(url, { method: incoming.method, headers: incoming.headers,
            ...(incoming.method === 'POST' ? { body: Readable.toWeb(incoming), duplex: 'half' } : {}) });
        response = await api(request, url);
    } else if (url.pathname === '/world.json') {
        response = new Response(stageData, { headers: { 'content-type': contentType(url.pathname) } });
    } else if (/^\/(?:index\.html|client\.mjs|prediction\.mjs|motion\.mjs|style\.css|assets\/[0-9a-f]{12}\.[a-z0-9]+)?$/.test(url.pathname)) {
        const path = url.pathname === '/' ? '/index.html' : url.pathname;
        try {
            const file = await readFile(new URL('./public' + path, import.meta.url));
            response = new Response(file, { headers: { 'content-type': contentType(path) } });
        } catch {
            response = new Response('Not found', { status: 404 });
        }
    } else {
        response = new Response('Not found', { status: 404 });
    }
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
});
const stopRealtime = attachRealtime(server, store, stages);
for (const signal of ['SIGINT', 'SIGTERM']) {
    process.once(signal, () => {
        stopRealtime();
        server.close();
    });
}
server.listen(Number(process.env.PORT ?? 4173), process.env.HOST ?? '127.0.0.1', () => {
    const { address, port } = server.address();
    console.log(`Knighty: http://${address}:${port}`);
});
