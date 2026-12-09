import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApi, memoryStore } from './api.mjs';
import { addPlayer, advance, changeStage, createRoom, setInput } from './game.mjs';

import { aimFromScreen, prepareStages } from './public/motion.mjs';

const raw = JSON.parse(await readFile(new URL('./world.generated.json', import.meta.url), 'utf8'));
const stages = prepareStages(raw);
const url = new URL('http://knighty.local');

function createClient() {
    const api = createApi(memoryStore(), stages);
    return async (path, data) => {
        const endpoint = new URL('/api/' + path, url);
        const response = await api(new Request(endpoint, { method: 'POST',
            body: JSON.stringify(data), headers: { origin: url.origin } }), endpoint);
        return { status: response.status, ...(await response.json()) };
    };
}

test('2–4 players share a room, only the host starts, and a fifth player is rejected', async () => {
    const request = createClient();
    const host = await request('create', { name: 'Thảo' });
    const code = host.room.code;
    assert.equal(host.status, 200);
    assert.equal(host.room.players.length, 1);
    assert.equal((await request('start', { code, token: host.token })).status, 409);

    const guests = await Promise.all(['Vân', 'An', 'Bình', 'Chi'].map(name => request('join', { code, name })));
    assert.equal(guests.filter(guest => guest.status === 200).length, 3);
    assert.equal(guests.filter(guest => guest.status === 409).length, 1);
    const guest = guests.find(guest => guest.status === 200);
    assert.equal((await request('start', { code, token: guest.token })).status, 403);
    assert.equal((await request('sync', { code, token: 'unknown' })).status, 401);

    const started = await request('start', { code, token: host.token });
    const observed = await request('sync', { code, token: guest.token });
    assert.equal(started.room.stage, 'jungle');
    assert.equal(observed.room.stage, 'jungle');
    assert.equal(observed.room.players.length, 4);
    assert.ok(observed.room.enemies.some(enemy => enemy.kind === 'Zulan'));
    assert.deepEqual(observed.room.players.map(player => player.id), started.room.players.map(player => player.id));
    assert.ok(observed.room.players.every(player => !('token' in player)));

    await request('leave', { code, token: host.token });
    const after = await request('sync', { code, token: guest.token });
    assert.equal(after.room.players.length, 3);
    assert.notEqual(after.room.host, host.id);
});

test('movement and sword damage are calculated once on the shared simulation', () => {
    const data = { spawn: [90, 90], rectangles: [[0, 0, 500, 500]],
        obstacles: [[215, 0, 15, 500]], enemies: [{ kind: 'GoblinWarrior', x: 160, y: 90 }] };
    const levels = prepareStages({ lobby: data, jungle: data });
    const room = createRoom('ABCDEF', 1000);
    const player = addPlayer(room, levels, { id: 'player', token: 'private', name: 'Knight' }, 1000);
    changeStage(room, levels, 'jungle', 1000);
    setInput(player, { dx: 1, dy: 0, attack: true, aim: 0 }, 1050);
    advance(room, levels, 1160);
    assert.ok(player.x > 70);
    assert.equal(room.enemies[0].hp, 66);
    assert.equal(room.events.filter(event => event.kind === 'hit').length, 1);
    for (let now = 1200; now <= 1880; now += 40) {
        setInput(player, { dx: 1, dy: 0 }, now);
        advance(room, levels, now);
    }
    assert.ok(player.x <= 215 - 13);
});

test('the current jungle spawn is playable and close to original enemies', () => {
    const room = createRoom('ABCDEF', 1000);
    const player = addPlayer(room, stages, { id: 'player', token: 'private', name: 'Knight' }, 1000);
    changeStage(room, stages, 'jungle', 1000);
    const from = player.x;
    setInput(player, { dx: 1, dy: 0 }, 1040);
    advance(room, stages, 1120);
    assert.ok(player.x > from);
    assert.ok(room.enemies.some(enemy => Math.hypot(enemy.x - player.x, enemy.y - player.y) < 420));
});

test('original jungle passages are traversed on the server', () => {
    const room = createRoom('ABCDEF', 1000);
    const player = addPlayer(room, stages, { id: 'player', token: 'private', name: 'Knight' }, 1000);
    changeStage(room, stages, 'jungle', 1000);
    const passage = stages.jungle.passages[0];
    player.x = passage.x;
    player.y = passage.y;
    setInput(player, { interact: true }, 1040);
    advance(room, stages, 1120);
    assert.deepEqual([player.x, player.y], [passage.toX, passage.toY]);
});

test('local movement predicts before acknowledgement and replays remaining commands without doubling', async () => {
    const { PlayerPrediction } = await import('./public/prediction.mjs');
    const { movePlayer, prepareStages } = await import('./public/motion.mjs');
    const field = prepareStages({ lobby: { rectangles: [[0, 0, 500, 500]], obstacles: [] } }).lobby;
    const serverPlayer = { id: 'knight', x: 150, y: 150, hp: 100, face: 1, ack: 0 };
    const client = new PlayerPrediction();
    client.reset(serverPlayer);
    const one = client.input({ dx: 1, dy: 0 }, field);
    assert.ok(client.draw(0).x > serverPlayer.x);
    const two = client.input({ dx: 1, dy: 0 }, field);
    const predicted = client.actor.x;
    movePlayer(field, serverPlayer, one);
    serverPlayer.ack = one.seq;
    client.reconcile(serverPlayer, field);
    assert.deepEqual(client.pending, [two]);
    assert.equal(client.actor.x, predicted);
    movePlayer(field, serverPlayer, two);
    serverPlayer.ack = two.seq;
    client.reconcile(serverPlayer, field);
    assert.equal(client.pending.length, 0);
    assert.equal(client.actor.x, serverPlayer.x);
});

test('a stationary mouse keeps its screen-relative aim as the camera follows the knight', () => {
    const viewport = { w: 1000, h: 700 };
    const pointer = { x: 620, y: 350 };
    const first = aimFromScreen(pointer, { x: 400, y: 300 }, { x: 400, y: 300, zoom: 1.5 }, viewport);
    const afterMoving = aimFromScreen(pointer, { x: 560, y: 300 }, { x: 560, y: 300, zoom: 1.5 }, viewport);
    const left = aimFromScreen({ x: 380, y: 350 }, { x: 560, y: 300 }, { x: 560, y: 300, zoom: 1.5 }, viewport);
    assert.equal(first, 0);
    assert.equal(afterMoving, 0);
    assert.equal(left, Math.PI);
    assert.equal(aimFromScreen(null, {}, {}, {}), null);
});
