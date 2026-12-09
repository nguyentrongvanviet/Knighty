import { cp, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { contentType } from './types.mjs';

const root = new URL('./', import.meta.url);
async function list(path) {
    const entries = await readdir(new URL('public' + path, root), { withFileTypes: true });
    const files = [];
    for (const entry of entries) {
        const child = path + '/' + entry.name;
        if (entry.isDirectory()) files.push(...await list(child));
        else {
            const bytes = await readFile(new URL('public' + child, root));
            files.push([child, [contentType(child), bytes.toString('base64')]]);
        }
    }
    return files;
}
const world = JSON.parse(await readFile(new URL('world.generated.json', root), 'utf8'));
const files = Object.fromEntries(await list(''));
const motion = (await readFile(new URL('public/motion.mjs', root), 'utf8')).replace(/^export /gm, '');
const game = (await readFile(new URL('game.mjs', root), 'utf8'))
    .replace(/^import[^\n]*\n/, '').replace(/^export /gm, '');
const api = (await readFile(new URL('api.mjs', root), 'utf8'))
    .replace(/^import[\s\S]*?from '\.\/game\.mjs';\n/, '').replace(/^export /gm, '');
const dist = new URL('dist/', root);
await mkdir(new URL('server/', dist), { recursive: true });
await mkdir(new URL('.openai/', dist), { recursive: true });
await cp(new URL('.openai/hosting.json', root), new URL('.openai/hosting.json', dist));
await cp(new URL('drizzle/', root), new URL('.openai/drizzle/', dist), { recursive: true });
const entry = [
    motion, game, api,
    `const STAGES = prepareStages(${JSON.stringify(world)});`,
    `const ASSETS = ${JSON.stringify(files)};`,
    `export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    if (url.pathname.startsWith('/api/')) {
      return createApi(databaseStore(env.DB), STAGES)(request, url);
    }
    const path = url.pathname === '/' ? '/index.html' : url.pathname;
    if (!['GET','HEAD'].includes(request.method)) return new Response('Method not allowed', { status: 405 });
    if (!Object.hasOwn(ASSETS, path)) return new Response('Not found', { status: 404 });
    const [type, encoded] = ASSETS[path];
    const body = request.method === 'HEAD' ? null : Uint8Array.from(atob(encoded), char => char.charCodeAt(0));
    return new Response(body, { headers: { 'content-type': type, 'x-content-type-options': 'nosniff',
      'cache-control': path.startsWith('/assets/') ? 'public,max-age=3600' : 'no-cache' } });
  }
};`,
].join('\n');
await writeFile(new URL('server/index.js', dist), entry);
console.log(`Worker: ${Object.keys(files).length} tệp, ${Math.round(Buffer.byteLength(entry) / 1024)} KiB.`);
