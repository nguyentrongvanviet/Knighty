import assert from 'node:assert/strict';
import { setTimeout as delay } from 'node:timers/promises';
import WebSocket from 'ws';

const origin = new URL(process.argv[2] ?? 'http://127.0.0.1:4173').origin;
const sessions = [];
const peers = [];

async function request(action, body, expected = 200) {
    const result = await fetch(origin + '/api/' + action, {
        method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin },
        body: JSON.stringify(body), signal: AbortSignal.timeout(3000),
    });
    const data = await result.json();
    assert.equal(result.status, expected, JSON.stringify(data));
    return data;
}

async function waitFor(condition, message, ms = 4000) {
    const end = performance.now() + ms;
    while (performance.now() < end) {
        const value = condition();
        if (value) return value;
        await delay(10);
    }
    assert.fail(message);
}

async function connect(session) {
    const address = new URL('/realtime', origin);
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
    const socket = new WebSocket(address, { origin });
    const peer = { socket, seq: 0, received: [], waiting: new Map(), roundTrips: [], session, room: null,
        command(direction = {}) {
            const seq = ++this.seq;
            this.waiting.set(seq, performance.now());
            this.socket.send(JSON.stringify({ type: 'input', epoch: this.room.epoch,
                frames: [{ seq, dx: 0, dy: 0, ...direction }] }));
            return seq;
        },
    };
    peers.push(peer);
    socket.once('open', () => socket.send(JSON.stringify({ type: 'join', ...session })));
    socket.on('error', error => { peer.error = error; });
    socket.on('message', data => {
        const receivedAt = performance.now();
        const { room } = JSON.parse(data.toString());
        const self = room.players.find(player => player.id === session.id);
        if (!self) return;
        if (peer.received.length < 180) peer.received.push(receivedAt);
        peer.room = room;
        for (const [seq, start] of peer.waiting) {
            if (seq > self.ack) break;
            peer.roundTrips.push(receivedAt - start);
            peer.waiting.delete(seq);
        }
    });
    await waitFor(() => peer.error || peer.room, 'WebSocket did not receive a room');
    if (peer.error) throw peer.error;
    return peer;
}

const percentile = (values, fraction) => {
    const ordered = values.toSorted((a, b) => a - b);
    return Math.round(ordered[Math.floor((ordered.length - 1) * fraction)]);
};

try {
    const world = await (await fetch(origin + '/world.json')).json();
    assert.equal(world.realtime, true, 'This endpoint is the HTTP version, not the local WebSocket server');
    const host = await request('create', { name: 'Host test' });
    const code = host.room.code;
    sessions.push({ code, id: host.id, token: host.token });
    const guests = await Promise.all([2, 3, 4].map(index => request('join', { code, name: 'Player ' + index })));
    sessions.push(...guests.map(({ id, token }) => ({ code, id, token })));
    await request('join', { code, name: 'Player 5' }, 409);
    await Promise.all(sessions.map(connect));
    const leader = peers.find(peer => peer.session.id === host.id);
    const initialX = leader.room.players.find(player => player.id === host.id).x;
    await waitFor(() => peers.every(peer => peer.room.players.length === 4), 'Roster was not broadcast to all four');
    for (let frame = 0; frame < 50; frame++) {
        peers.forEach(peer => peer.command({ dx: peer === leader ? 1 : 0 }));
        await delay(40);
    }
    await waitFor(() => peers.every(peer => peer.waiting.size === 0), 'Pending input was not acknowledged');
    const measurements = peers.flatMap(peer => peer.roundTrips);
    const gaps = peers.flatMap(peer => peer.received.slice(1).map((value, i) => value - peer.received[i]));
    const position = leader.room.players.find(player => player.id === host.id).x;
    assert.ok(position > initialX + 10, 'The server did not apply movement');
    const observer = peers.find(peer => peer !== leader);
    assert.equal(observer.room.players.find(player => player.id === host.id).x, position);

    const started = await request('start', sessions[0]);
    await waitFor(() => peers.every(peer => peer.room.stage === 'jungle'), 'Round transition was not broadcast');
    const initialHealth = new Map(started.room.enemies.map(enemy => [enemy.id, enemy.hp]));
    let wounded;
    for (let frame = 0; frame < 85 && !wounded; frame++) {
        const me = leader.room.players.find(player => player.id === host.id);
        const nearest = leader.room.enemies.reduce((best, enemy) => {
            const distance = Math.hypot(enemy.x - me.x, enemy.y - me.y);
            return !best || distance < best.distance ? { enemy, distance } : best;
        }, null);
        const aim = Math.atan2(nearest.enemy.y - me.y, nearest.enemy.x - me.x);
        const moving = nearest.distance > 102 ? 1 : 0;
        leader.command({ dx: Math.cos(aim) * moving, dy: Math.sin(aim) * moving, aim, attack: true });
        await delay(40);
        wounded = leader.room.enemies.find(enemy => enemy.hp < initialHealth.get(enemy.id));
    }
    assert.ok(wounded, 'The host did not land a sword hit on the original map');
    await waitFor(() => peers.every(peer => peer.room.enemies.some(enemy => enemy.id === wounded.id && enemy.hp === wounded.hp)),
        'Sword damage was not replicated to all four');
    console.log(JSON.stringify({
        players: peers.length,
        inputSamples: measurements.length,
        inputAckMedianMs: percentile(measurements, .5),
        inputAckP95Ms: percentile(measurements, .95),
        snapshotMedianMs: percentile(gaps, .5),
        snapshotP95Ms: percentile(gaps, .95),
        enemyHealthBefore: initialHealth.get(wounded.id),
        enemyHealthAfter: wounded.hp,
    }, null, 2));
} finally {
    peers.forEach(peer => peer.socket.terminate());
    await Promise.allSettled(sessions.map(session => request('leave', session)));
}
