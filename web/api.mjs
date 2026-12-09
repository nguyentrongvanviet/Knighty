import { addPlayer, advance, changeStage, createRoom, MAX_PLAYERS, MIN_PLAYERS,
    prune, setInput, snapshot } from './game.mjs';

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_AGE = 12 * 60 * 60 * 1000;
const NO_CACHE = { 'cache-control': 'no-store' };

class RoomError extends Error {
    constructor(message, status) {
        super(message);
        this.status = status;
    }
}

const fail = (message, status = 400) => { throw new RoomError(message, status); };

function createCode() {
    return Array.from(crypto.getRandomValues(new Uint8Array(6)),
        byte => ALPHABET[byte & 31]).join('');
}

function nameFrom(input) {
    return typeof input === 'string' ? input.replace(/[\p{Cc}\p{Cf}]/gu, '').trim().slice(0, 18) : '';
}

async function readBody(request) {
    if (Number(request.headers.get('content-length')) > 2048) fail('Yêu cầu quá lớn.', 413);
    if (!request.body) fail('Thiếu dữ liệu.');
    const reader = request.body.getReader();
    const decoder = new TextDecoder();
    let bytes = 0, text = '';
    try {
        while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            bytes += value.byteLength;
            if (bytes > 2048) {
                await reader.cancel();
                fail('Yêu cầu quá lớn.', 413);
            }
            text += decoder.decode(value, { stream: true });
        }
        return JSON.parse(text + decoder.decode());
    } catch (error) {
        if (error instanceof RoomError) throw error;
        return fail('Dữ liệu phòng không hợp lệ.');
    }
}

export function createApi(store, stages, { realtime = false } = {}) {
    async function mutate(code, change) {
        for (let attempt = 0; attempt < 16; attempt++) {
            const row = await store.read(code);
            const now = Date.now();
            if (!row || now - row.updatedAt > MAX_AGE) fail('Phòng đã hết hạn hoặc mã phòng không đúng.', 404);
            const room = row.state;
            prune(room, now);
            const output = change(room, now);
            if (await store.update(code, row.revision, room, now)) return output;
        }
        return fail('Kết nối phòng đang bận. Đang thử lại…', 503);
    }

    return async function api(request, url) {
        if (request.method !== 'POST') return Response.json({ error: 'Phương thức không hợp lệ.' },
            { status: 405, headers: NO_CACHE });
        const origin = request.headers.get('origin');
        if (origin && origin !== url.origin) {
            return Response.json({ error: 'Nguồn yêu cầu không hợp lệ.' }, { status: 403, headers: NO_CACHE });
        }

        try {
            const operation = url.pathname.slice('/api/'.length);
            const data = await readBody(request);
            if (!data || typeof data !== 'object' || Array.isArray(data)) fail('Dữ liệu phòng không hợp lệ.');
            if (operation === 'create') {
                const now = Date.now();
                await store.clean(now - MAX_AGE);
                for (let attempt = 0; attempt < 8; attempt++) {
                    const room = createRoom(createCode(), now);
                    const player = addPlayer(room, stages, {
                        id: crypto.randomUUID(), token: crypto.randomUUID(), name: nameFrom(data.name) || 'Hiệp sĩ 1',
                    }, now);
                    if (await store.create(room, now)) {
                        return Response.json({ id: player.id, token: player.token, room: snapshot(room, now) },
                            { headers: NO_CACHE });
                    }
                }
                fail('Chưa tạo được phòng. Hãy thử lại.', 503);
            }

            const code = typeof data.code === 'string' ? data.code.toUpperCase().trim() : '';
            if (code.length !== 6 || [...code].some(c => !ALPHABET.includes(c))) {
                fail('Nhập mã phòng gồm 6 ký tự.');
            }
            const result = await mutate(code, (room, now) => {
                if (operation === 'join') {
                    if (room.players.length >= MAX_PLAYERS) fail('Phòng đã đủ 4 người.', 409);
                    if (room.stage !== 'lobby') fail('Nhóm đang trong rừng. Hãy chờ họ về sảnh.', 409);
                    const player = addPlayer(room, stages, {
                        id: crypto.randomUUID(), token: crypto.randomUUID(),
                        name: nameFrom(data.name) || `Hiệp sĩ ${room.players.length + 1}`,
                    }, now);
                    return { id: player.id, token: player.token, room: snapshot(room, now) };
                }
                const player = room.players.find(player => player.token === data.token);
                if (!player) fail('Phiên chơi đã hết hạn. Hãy vào phòng lại.', 401);
                player.lastSeen = now;
                if (operation === 'leave') {
                    room.players = room.players.filter(candidate => candidate.id !== player.id);
                    prune(room, now);
                    return { left: true };
                }
                if (operation === 'start' || operation === 'lobby') {
                    if (player.id !== room.host) fail('Chỉ chủ phòng có thể đổi bản đồ.', 403);
                    if (operation === 'start' && (room.stage !== 'lobby' || room.players.length < MIN_PLAYERS)) {
                        fail('Cần ít nhất hai người ở sảnh để bắt đầu.', 409);
                    }
                    changeStage(room, stages, operation === 'start' ? 'jungle' : 'lobby', now);
                } else if (operation === 'sync') {
                    if (!realtime) {
                        if (data.input && typeof data.input === 'object') setInput(player, data.input, now);
                        advance(room, stages, now);
                    }
                } else fail('Không tìm thấy yêu cầu.', 404);
                return { room: snapshot(room, now) };
            });
            return Response.json(result, { headers: NO_CACHE });
        } catch (error) {
            if (!(error instanceof RoomError)) {
                console.error(error);
                return Response.json({ error: 'Máy chủ phòng đang gián đoạn. Hãy thử lại.' },
                    { status: 500, headers: NO_CACHE });
            }
            return Response.json({ error: error.message }, { status: error.status, headers: NO_CACHE });
        }
    };
}

export function databaseStore(db) {
    return {
        async create(room, now) {
            const result = await db.prepare('INSERT OR IGNORE INTO rooms VALUES (?, 0, ?, ?)')
                .bind(room.code, JSON.stringify(room), now).run();
            return result.meta.changes === 1;
        },
        async read(code) {
            const row = await db.prepare('SELECT revision, state, updated_at FROM rooms WHERE code = ?')
                .bind(code).first();
            return row && { revision: row.revision, state: JSON.parse(row.state), updatedAt: row.updated_at };
        },
        async update(code, revision, room, now) {
            const result = await db.prepare('UPDATE rooms SET revision = revision + 1, state = ?, updated_at = ? WHERE code = ? AND revision = ?')
                .bind(JSON.stringify(room), now, code, revision).run();
            return result.meta.changes === 1;
        },
        async clean(before) {
            await db.prepare('DELETE FROM rooms WHERE code IN (SELECT code FROM rooms WHERE updated_at < ? LIMIT 20)')
                .bind(before).run();
        },
    };
}

export function memoryStore() {
    const rooms = new Map();
    return {
        async create(room, now) {
            if (rooms.has(room.code)) return false;
            rooms.set(room.code, { revision: 0, state: structuredClone(room), updatedAt: now });
            return true;
        },
        async read(code) {
            return structuredClone(rooms.get(code));
        },
        liveSnapshot(code, now, snapshot) {
            const room = rooms.get(code);
            return room && snapshot(room.state, now);
        },
        updateLive(code, now, mutate) {
            const row = rooms.get(code);
            if (!row) return;
            const result = mutate(row.state);
            row.revision++;
            row.updatedAt = now;
            return result;
        },
        async update(code, revision, room, now) {
            if (rooms.get(code)?.revision !== revision) return false;
            rooms.set(code, { revision: revision + 1, state: structuredClone(room), updatedAt: now });
            return true;
        },
        async clean(before) {
            for (const [code, row] of rooms) if (row.updatedAt < before) rooms.delete(code);
        },
    };
}
