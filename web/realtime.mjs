import { WebSocket, WebSocketServer } from 'ws';
import { advance, prune, snapshot } from './game.mjs';
import { STEP } from './public/motion.mjs';

const SNAPSHOT_MS = 60;
const INPUT_LIMIT = 12;
const OPEN = WebSocket.OPEN;

function sameHost(request) {
    if (!request.headers.origin) return false;
    try {
        const origin = new URL(request.headers.origin);
        return (origin.protocol === 'http:' || origin.protocol === 'https:')
            && origin.host === request.headers.host;
    } catch {
        return false;
    }
}

export function attachRealtime(server, store, stages) {
    const network = new WebSocketServer({ noServer: true, maxPayload: 4096, perMessageDeflate: false });
    const rooms = new Map();

    server.on('upgrade', (request, socket, head) => {
        if (request.url !== '/realtime' || !sameHost(request)) {
            socket.end('HTTP/1.1 403 Forbidden\r\nConnection: close\r\n\r\n');
            return;
        }
        network.handleUpgrade(request, socket, head, connection => network.emit('connection', connection));
    });

    network.on('connection', socket => {
        let active;
        let epoch = -1;
        let highest = 0;
        const input = [];
        const handshake = setTimeout(() => socket.close(1008, 'Join timeout'), 4000);
        socket.alive = true;
        socket.on('pong', () => { socket.alive = true; });
        socket.on('error', () => socket.terminate());
        socket.on('close', () => {
            clearTimeout(handshake);
            if (!active) return;
            const peers = rooms.get(active.code);
            if (peers?.get(active.id)?.socket !== socket) return;
            peers.delete(active.id);
            if (!peers.size) rooms.delete(active.code);
        });

        socket.on('message', (data, binary) => {
            if (binary) return;
            let message;
            try { message = JSON.parse(data.toString()); } catch { return; }
            if (!message || typeof message !== 'object') return;
            if (!active) {
                if (message.type !== 'join' || typeof message.code !== 'string'
                    || typeof message.token !== 'string') return;
                const now = Date.now();
                const accepted = store.updateLive(message.code, now, room => {
                    prune(room, now);
                    const player = room.players.find(candidate => candidate.token === message.token);
                    if (!player) return null;
                    player.lastSeen = now;
                    player.ack = 0;
                    return { id: player.id, code: room.code, room: snapshot(room, now) };
                });
                if (!accepted) {
                    socket.close(4001, 'Phiên chơi đã hết hạn');
                    return;
                }
                clearTimeout(handshake);
                active = accepted;
                epoch = accepted.room.epoch;
                if (!rooms.has(active.code)) rooms.set(active.code, new Map());
                const peers = rooms.get(active.code);
                peers.get(active.id)?.socket.close(4002, 'Đã mở phòng từ tab khác');
                peers.set(active.id, {
                    socket, input,
                    reset(next) {
                        if (epoch === next) return;
                        epoch = next;
                        input.length = 0;
                    },
                });
                socket.send(JSON.stringify({ type: 'ready', room: accepted.room }));
                return;
            }
            if (message.type !== 'input' || message.epoch !== epoch || !Array.isArray(message.frames)) return;
            for (const frame of message.frames.slice(0, 6)) {
                if (!frame || !Number.isSafeInteger(frame.seq) || frame.seq <= highest
                    || frame.seq > highest + 2048) continue;
                if (input.length >= INPUT_LIMIT) input.shift();
                input.push({ seq: frame.seq, dx: frame.dx, dy: frame.dy, aim: frame.aim,
                    attack: frame.attack === true, interact: frame.interact === true });
                highest = frame.seq;
            }
        });
    });

    const simulation = setInterval(() => {
        const now = Date.now();
        for (const [code, peers] of rooms) {
            store.updateLive(code, now, room => {
                const controls = new Map();
                const players = new Map(room.players.map(player => [player.id, player]));
                for (const [id, peer] of peers) {
                    const player = players.get(id);
                    if (!player) {
                        peer.socket.close(4001, 'Phiên chơi đã hết hạn');
                        continue;
                    }
                    peer.reset(room.epoch);
                    player.lastSeen = now;
                    controls.set(id, peer.input);
                }
                prune(room, now);
                advance(room, stages, now, controls);
            });
        }
    }, STEP);

    const broadcast = setInterval(() => {
        const now = Date.now();
        for (const [code, peers] of rooms) {
            const current = store.liveSnapshot(code, now, snapshot);
            if (!current) continue;
            const message = JSON.stringify({ type: 'state', room: current });
            for (const { socket } of peers.values()) {
                if (socket.readyState === OPEN && socket.bufferedAmount < 64 * 1024) socket.send(message);
            }
        }
    }, SNAPSHOT_MS);

    const heartbeat = setInterval(() => {
        for (const socket of network.clients) {
            if (!socket.alive) socket.terminate();
            else {
                socket.alive = false;
                socket.ping();
            }
        }
    }, 15_000);

    const close = () => {
        clearInterval(simulation);
        clearInterval(broadcast);
        clearInterval(heartbeat);
        for (const socket of network.clients) socket.terminate();
        network.close();
    };
    server.on('close', close);
    return close;
}
