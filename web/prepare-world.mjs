import { createHash } from 'node:crypto';
import { copyFile, mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { basename, dirname, extname, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { addPassages } from './passages.mjs';

const web = dirname(fileURLToPath(import.meta.url));
const media = resolve(process.argv[2] ?? resolve(web, '../Media'));
const database = {};
const visuals = {};
const files = new Map();

async function exactPath(file) {
    const parent = dirname(file);
    if (parent === file) return file;
    const folder = await exactPath(parent);
    const names = await readdir(folder);
    const actual = names.find(name => name === basename(file))
        ?? names.find(name => name.toLowerCase() === basename(file).toLowerCase());
    if (!actual) throw new Error(`Thiếu tài nguyên ${relative(media, file)}`);
    return resolve(folder, actual);
}

async function asset(folder, ref) {
    const file = resolve(folder, ref);
    if (!file.startsWith(media + sep)) throw new Error(`Đường dẫn ngoài Media: ${ref}`);
    if (!files.has(file)) {
        const id = createHash('sha256').update(relative(media, file)).digest('hex').slice(0, 12);
        const name = '/assets/' + id + extname(file).toLowerCase();
        await mkdir(resolve(web, 'public/assets'), { recursive: true });
        await copyFile(await exactPath(file), resolve(web, 'public' + name));
        files.set(file, name);
    }
    return files.get(file);
}

async function json(path) {
    return JSON.parse(await readFile(path, 'utf8'));
}

const spriteSources = {
    Knight: 'Characters/Knight/knight_1.png',
    KnightServant: 'Mobs/Ally/KnightServant.png',
    Boar: 'Mobs/Boar/NormalBoar.png',
    GoblinShooter: 'Mobs/GoblinShooter/GoblinShooter.png',
    GoblinPriest: 'Mobs/GoblinPriest/goblinpriest.png',
    Zulan: 'Mobs/Zulan/NormalZulan.png',
};
for (const name of ['GoblinWarrior', 'GoblinSupport', 'GoblinExecutor', 'GoblinMageRoyal',
    'GoblinMageSorcerer', 'MadScientist', 'SwordMinion', 'RifleMinion', 'BlunderbussPistolMinion']) {
    spriteSources[name] = 'Mobs/Enemy/' + name + '.png';
}
const sprites = {};
for (const [name, source] of Object.entries(spriteSources)) {
    sprites[name] = await asset(resolve(media, 'Assets'), source);
}
const sounds = {
    swing: await asset(media, 'Sound/swordSwing.wav'),
    hurt: await asset(media, 'Sound/hurt.wav'),
};

for (const [name, source, defaultSpawn] of [
    ['lobby', 'Lobby/lobby.world', [693, 370]],
    ['jungle', 'Dungeon/Jungle/jungle.world', [2800, 540]],
]) {
    const worldPath = resolve(media, 'Assets/Maps', source);
    const mapDirectory = dirname(worldPath);
    const rectangles = [];
    const obstacles = [];
    const starts = [];
    const enemies = [];
    const maps = [];
    for (const part of (await json(worldPath)).maps) {
        const map = await json(resolve(mapDirectory, part.fileName));
        const gids = {};
        for (const set of map.tilesets) {
            if (set.image) {
                const image = await asset(mapDirectory, set.image);
                for (let id = 0; id < set.tilecount; id++) {
                    const w = set.tilewidth, h = set.tileheight;
                    gids[set.firstgid + id] = {
                        image, crop: [(id % set.columns) * w, Math.floor(id / set.columns) * h, w, h],
                    };
                }
            }
            for (const tile of set.tiles ?? []) {
                if (!tile.image) continue;
                const image = await asset(mapDirectory, tile.image);
                gids[set.firstgid + tile.id] = {
                    image, crop: [0, 0, tile.imagewidth, tile.imageheight],
                    collision: (tile.objectgroup?.objects ?? []).filter(o => o.width > 0 && o.height > 0),
                    hazard: tile.image.includes('SpikeFloor'),
                };
            }
        }

        const layers = [];
        const objects = [];
        for (const layer of map.layers) {
            if (layer.visible === false) continue;
            if (layer.type === 'imagelayer') {
                layers.push({ image: await asset(mapDirectory, layer.image),
                    x: part.x + (layer.x ?? 0), y: part.y + (layer.y ?? 0) });
            } else if (layer.type === 'tilelayer') {
                layers.push({ data: layer.data, columns: layer.width, x: part.x + (layer.x ?? 0) * map.tilewidth,
                    y: part.y + (layer.y ?? 0) * map.tileheight });
            } else if (layer.type === 'objectgroup') {
                for (const o of layer.objects) {
                    const x = part.x + o.x, y = part.y + o.y;
                    if (o.type === 'Point') {
                        if (o.name === 'StartingPoint') starts.push([x, y]);
                        if (sprites[o.name]) enemies.push({ kind: o.name, x, y });
                    } else if (o.type === 'Collider') {
                        obstacles.push([x, y, o.width, o.height]);
                    } else if (o.gid !== undefined) {
                        const gid = o.gid & 0x0fffffff;
                        const tile = gids[gid];
                        if (!tile || o.visible === false) continue;
                        objects.push({ gid, x, y, width: o.width, height: o.height,
                            angle: o.rotation ?? 0, flipX: Boolean(o.gid & 0x80000000),
                            flipY: Boolean(o.gid & 0x40000000) });
                        if (tile.hazard) continue;
                        for (const hit of tile.collision ?? []) {
                            const scaleX = o.width / tile.crop[2], scaleY = o.height / tile.crop[3];
                            if (!o.rotation) {
                                const hitX = o.gid & 0x80000000 ? tile.crop[2] - hit.x - hit.width : hit.x;
                                const hitY = o.gid & 0x40000000 ? tile.crop[3] - hit.y - hit.height : hit.y;
                                obstacles.push([x + hitX * scaleX, y - o.height + hitY * scaleY,
                                    hit.width * scaleX, hit.height * scaleY]);
                            }
                        }
                    }
                }
            }
        }
        if (layers.some(layer => layer.image || layer.data?.some(Boolean))) {
            rectangles.push([part.x, part.y, part.width, part.height]);
        }
        maps.push({ x: part.x, y: part.y, w: part.width, h: part.height,
            tileWidth: map.tilewidth, tileHeight: map.tileheight, gids, layers, objects });
    }
    visuals[name] = maps;
    database[name] = { spawn: name === 'lobby' ? starts[0] ?? defaultSpawn : defaultSpawn,
        rectangles, obstacles, enemies };
}
const passages = addPassages(database.jungle, visuals.jungle);
database.jungle.passages = passages;
await writeFile(resolve(web, 'public/world.json'), JSON.stringify({ sprites, visuals, sounds, passages }));
await writeFile(resolve(web, 'world.generated.json'), JSON.stringify(database));
console.log(`Đã nhập ${visuals.lobby.length + visuals.jungle.length} tệp bản đồ và ${files.size} tài nguyên.`);
