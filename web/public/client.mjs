import { aimFromScreen, prepareStages, STEP } from './motion.mjs';
import { PlayerPrediction, SnapshotBuffer } from './prediction.mjs';

const byId = id => document.getElementById(id);
const canvas = byId('game');
const ctx = canvas.getContext('2d', { alpha: false });
const nameInput = byId('player-name');
const codeInput = byId('room-code');
const front = byId('front');
const hud = byId('hud');
const gateStatus = byId('gate-status');
const roomStatus = byId('room-status');
const parties = byId('party');
const stageAction = byId('stage-action');
const keys = new Set();
const pictures = new Map();
const spritesOnScreen = new Map();
const actionEffects = new Map();
const camera = { x: 0, y: 0, zoom: 1 };

let world, room, session, roomTimer;
let collisionStages, connection, realtimeReady = false, frameTime = 0, inputTime = 0;
let lastLocalAttack = -Infinity;
const prediction = new PlayerPrediction();
const snapshotBuffer = new SnapshotBuffer();
let frameView = { w: 1, h: 1 };
let lastStage, lastEvent = 0, lastRoster = '', lastHud = '';
let sending = false, changing = false, failed = false, mouseDown = false, attackQueued = false;
let passageQueued = false;
let pointer = null, soundUnlocked = false;
const audio = {};

const inviteCode = new URL(location.href).searchParams.get('room');
if (inviteCode) codeInput.value = inviteCode.toUpperCase().slice(0, 6);
try { nameInput.value = localStorage.getItem('knighty.name') ?? ''; } catch {}

function feedback(element, message, error = false) {
    element.textContent = message;
    element.dataset.error = String(error);
}

function picture(url) {
    if (!pictures.has(url)) {
        const image = new Image();
        image.src = url;
        pictures.set(url, image);
    }
    const image = pictures.get(url);
    return image?.complete && image.naturalWidth ? image : null;
}

async function api(operation, payload) {
    const response = await fetch('/api/' + operation, {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify(payload), signal: AbortSignal.timeout(6000),
    });
    const data = await response.json();
    if (!response.ok) {
        const error = new Error(data.error);
        error.status = response.status;
        throw error;
    }
    return data;
}

function rememberSession() {
    try {
        if (session) {
            sessionStorage.setItem('knighty.session', JSON.stringify(session));
            localStorage.setItem('knighty.name', nameInput.value.trim());
        } else {
            sessionStorage.removeItem('knighty.session');
        }
    } catch {}
}

function setUrl(code) {
    const url = new URL(location.href);
    if (code) url.searchParams.set('room', code);
    else url.searchParams.delete('room');
    history.replaceState(null, '', url);
}

function resetRoom() {
    clearTimeout(roomTimer);
    const previous = connection;
    connection = null;
    realtimeReady = false;
    previous?.close();
    prediction.reset(null, true);
    snapshotBuffer.reset();
    session = room = null;
    lastStage = undefined;
    lastEvent = 0;
    spritesOnScreen.clear();
    actionEffects.clear();
    keys.clear();
    pointer = null;
    mouseDown = attackQueued = passageQueued = false;
    failed = false;
    rememberSession();
    hud.hidden = true;
    document.body.classList.remove('in-combat');
    front.hidden = false;
}

function useRoom(next) {
    if (!session) return;
    if (!room || (next.epoch ?? 0) > (room.epoch ?? 0)
            || ((next.epoch ?? 0) === (room.epoch ?? 0) && next.at >= room.at)) {
        const stageChanged = lastStage !== next.stage || next.epoch !== room?.epoch;
        if (stageChanged) {
            lastStage = next.stage;
            spritesOnScreen.clear();
            actionEffects.clear();
            const self = next.players.find(player => player.id === session.id);
            if (self) {
                camera.x = self.x;
                camera.y = self.y;
            }
        }
        room = next;
        if (realtimeReady) {
            const player = next.players.find(actor => actor.id === session.id);
            if (stageChanged) {
                prediction.reset(player);
                snapshotBuffer.reset();
                inputTime = 0;
            } else if (player && collisionStages?.[next.stage]) {
                prediction.reconcile(player, collisionStages[next.stage]);
            }
            snapshotBuffer.push(next, performance.now());
        }
        for (const event of room.events) {
            if (event.id <= lastEvent) continue;
            lastEvent = event.id;
            if (event.kind === 'swing' && event.actor === session.id && realtimeReady) continue;
            actionEffects.set(event.id, { ...event, start: performance.now() });
            if (soundUnlocked && (event.kind === 'swing' && event.actor === session.id
                    || event.kind === 'hurt' && selfNear(event.x, event.y))) {
                play(event.kind);
            }
        }
        renderHud();
    }
}

function selfNear(x, y) {
    const me = room?.players.find(player => player.id === session?.id);
    return me && Math.hypot(x - me.x, y - me.y) < 95;
}

function play(name) {
    const sound = audio[name];
    if (!sound) return;
    sound.currentTime = 0;
    sound.play().catch(() => {});
}

function updatePolling() {
    clearTimeout(roomTimer);
    if (!session) return;
    if (world?.realtime) connectRealtime();
    else roomTimer = setTimeout(sync, room?.stage === 'jungle' ? 110 : 160);
}

function connectRealtime() {
    if (!session || connection) return;
    const address = new URL('/realtime', location.href);
    address.protocol = address.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = session;
    const socket = new WebSocket(address);
    connection = socket;
    socket.addEventListener('open', () => {
        socket.send(JSON.stringify({ type: 'join', code: current.code, token: current.token }));
    });
    socket.addEventListener('message', event => {
        if (connection !== socket) return;
        const data = JSON.parse(event.data);
        if (data.type === 'ready') {
            realtimeReady = true;
            prediction.reset(data.room.players.find(player => player.id === current.id), true);
            snapshotBuffer.reset();
            inputTime = 0;
            feedback(roomStatus, '');
        }
        if (realtimeReady && data.room) useRoom(data.room);
    });
    socket.addEventListener('close', event => {
        if (connection !== socket) return;
        connection = null;
        realtimeReady = false;
        if (event.code === 4001 || event.code === 4002) {
            resetRoom();
            feedback(gateStatus, event.reason || 'Hãy vào phòng lại.', true);
            return;
        }
        feedback(roomStatus, 'Mất kết nối. Đang kết nối lại…', true);
        roomTimer = setTimeout(connectRealtime, 700);
    });
}

function getInput() {
    const on = (...list) => list.some(key => keys.has(key));
    const self = (realtimeReady && prediction.actor) || room?.players.find(player => player.id === session?.id);
    return {
        dx: Number(on('d', 'arrowright')) - Number(on('a', 'arrowleft')),
        dy: Number(on('s', 'arrowdown')) - Number(on('w', 'arrowup')),
        attack: mouseDown || attackQueued || on(' '),
        interact: passageQueued,
        aim: aimFromScreen(pointer, self, camera, frameView),
    };
}

async function sync() {
    if (!session || sending || changing || world?.realtime) return;
    const current = session;
    sending = true;
    try {
        const input = getInput();
        attackQueued = passageQueued = false;
        const { room: next } = await api('sync', { ...current, input });
        if (session !== current) return;
        if (failed) {
            failed = false;
            feedback(roomStatus, '');
        }
        useRoom(next);
    } catch (error) {
        if (session !== current) return;
        if (error.status === 401 || error.status === 404) {
            resetRoom();
            feedback(gateStatus, error.message, true);
        } else {
            failed = true;
            feedback(roomStatus, 'Mất kết nối. Đang kết nối lại…', true);
        }
    } finally {
        sending = false;
        updatePolling();
    }
}

async function enter(operation) {
    if (changing) return;
    changing = true;
    byId('join').disabled = byId('create').disabled = true;
    feedback(gateStatus, operation === 'create' ? 'Đang tạo phòng…' : 'Đang vào phòng…');
    try {
        const result = await api(operation, { code: codeInput.value, name: nameInput.value });
        session = { code: result.room.code, id: result.id, token: result.token };
        rememberSession();
        setUrl(session.code);
        feedback(gateStatus, '');
        feedback(roomStatus, '');
        front.hidden = true;
        hud.hidden = false;
        lastRoster = lastHud = '';
        useRoom(result.room);
    } catch (error) {
        feedback(gateStatus, error.status ? error.message : 'Chưa kết nối được máy chủ. Hãy thử lại.', true);
    } finally {
        changing = false;
        byId('join').disabled = byId('create').disabled = false;
        updatePolling();
    }
}

function renderHud() {
    const host = room.host === session.id;
    const isLobby = room.stage === 'lobby';
    const code = room.code;
    const roster = JSON.stringify(room.players.map(({ id, name, hp, color }) => [id, name, hp, color, id === room.host]));
    if (lastRoster !== roster) {
        lastRoster = roster;
        parties.replaceChildren(...room.players.map(player => {
            const li = document.createElement('li');
            const label = document.createElement('span');
            label.textContent = player.name + (player.id === session.id ? ' (bạn)' : '');
            label.style.color = player.color;
            if (player.id === room.host) label.title = 'Chủ phòng';
            const hp = document.createElement('meter');
            hp.min = 0;
            hp.max = 100;
            hp.value = player.hp;
            hp.setAttribute('aria-label', `Máu của ${player.name}`);
            li.append(label, hp);
            return li;
        }));
    }
    const me = room.players.find(player => player.id === session.id);
    document.body.classList.toggle('in-combat', !isLobby && !room.outcome && me?.hp > 0);
    const nearPassage = room.stage === 'jungle' && me?.hp > 0 && world?.passages?.some(passage =>
        Math.hypot(passage.x - me.x, passage.y - me.y) < 52);
    const uiState = [code, room.stage, room.remaining, room.outcome, room.players.length, host, me?.hp > 0, nearPassage].join();
    if (uiState === lastHud) return;
    lastHud = uiState;
    byId('zone').textContent = isLobby ? 'Sảnh' : 'Rừng';
    byId('room-label').textContent = code;
    byId('player-count').textContent = room.players.length + '/4';
    stageAction.hidden = !host;
    stageAction.disabled = isLobby && room.players.length < 2;
    stageAction.textContent = isLobby ? 'Vào rừng' : 'Về sảnh';
    let objective;
    if (isLobby) objective = room.players.length < 2 ? 'Mời thêm một người để bắt đầu.'
        : host ? 'Vào rừng để thử đánh bằng chuột.' : 'Đang chờ chủ phòng vào rừng.';
    else if (room.outcome === 'won') objective = 'Cả đội đã dọn sạch khu rừng!';
    else if (room.outcome === 'lost') objective = 'Cả đội đã gục ngã.';
    else if (me?.hp <= 0) objective = 'Bạn đã gục. Đang xem đồng đội.';
    else if (nearPassage) objective = 'E · Qua lối đi';
    else objective = 'Quái còn lại · ' + room.remaining;
    byId('objective').textContent = objective;
    byId('touch-passage').hidden = !nearPassage;
}

byId('join-form').addEventListener('submit', event => {
    event.preventDefault();
    enter('join');
});
byId('create').addEventListener('click', () => enter('create'));
byId('invite').addEventListener('click', async () => {
    try {
        await navigator.clipboard.writeText(location.href);
        feedback(roomStatus, 'Đã chép link mời.');
    } catch {
        feedback(roomStatus, 'Gửi địa chỉ trên thanh trình duyệt hoặc mã ' + room?.code + '.');
    }
});
stageAction.addEventListener('click', async () => {
    if (!session || changing) return;
    changing = true;
    const current = session;
    stageAction.disabled = true;
    try {
        const { room: next } = await api(room.stage === 'lobby' ? 'start' : 'lobby', current);
        if (session === current) {
            useRoom(next);
            stageAction.blur();
            feedback(roomStatus, '');
        }
    } catch (error) {
        feedback(roomStatus, error.message, true);
    } finally {
        changing = false;
        if (session === current) {
            lastHud = '';
            renderHud();
            updatePolling();
        }
    }
});
byId('leave').addEventListener('click', () => {
    if (!session) return;
    api('leave', session).catch(() => {});
    resetRoom();
    setUrl(null);
    feedback(gateStatus, '');
});

function clearInputs() {
    keys.clear();
    mouseDown = attackQueued = passageQueued = false;
    pointer = null;
}
window.addEventListener('blur', clearInputs);
document.addEventListener('visibilitychange', () => { if (document.hidden) clearInputs(); });
window.addEventListener('keydown', event => {
    if (!session || event.altKey || event.metaKey || event.ctrlKey || event.target.matches('input, textarea')) return;
    const key = event.key.toLowerCase();
    if (key === ' ' && event.target.matches('button')) return;
    if (key === 'e' && !event.repeat) {
        passageQueued = true;
        sync();
        return;
    }
    if (['w', 'a', 's', 'd', 'arrowup', 'arrowleft', 'arrowdown', 'arrowright', ' '].includes(key)) {
        event.preventDefault();
        soundUnlocked = true;
        keys.add(key);
        if (key === ' ' && !event.repeat) attackQueued = true;
        if (!event.repeat) sync();
    }
});
window.addEventListener('keyup', event => keys.delete(event.key.toLowerCase()));
function rememberPointer(event) {
    pointer = { x: event.clientX, y: event.clientY };
}
canvas.addEventListener('pointermove', event => {
    if (event.pointerType === 'mouse' || event.pointerType === 'pen') rememberPointer(event);
});
canvas.addEventListener('pointerleave', () => { if (!mouseDown) pointer = null; });
canvas.addEventListener('pointerdown', event => {
    if (!session || event.button !== 0) return;
    rememberPointer(event);
    if (room?.stage !== 'jungle' || room.outcome) return;
    soundUnlocked = true;
    mouseDown = attackQueued = true;
    sync();
});
window.addEventListener('pointerup', () => { mouseDown = false; });
window.addEventListener('pointercancel', () => { mouseDown = false; });
for (const button of document.querySelectorAll('[data-key]')) {
    const key = button.dataset.key;
    button.addEventListener('pointerdown', event => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        soundUnlocked = true;
        keys.add(key);
        if (key === 'e') passageQueued = true;
        if (key === ' ') {
            pointer = null;
            attackQueued = true;
        }
        sync();
    });
    for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
        button.addEventListener(type, () => keys.delete(key));
    }
}

function intersects(minX, minY, maxX, maxY, view) {
    return minX < view.right && maxX > view.left && minY < view.bottom && maxY > view.top;
}

function drawTiles(map, view) {
    const { tileWidth: w, tileHeight: h } = map;
    for (const layer of map.layers) {
        if (layer.image) {
            const image = picture(layer.image);
            if (image) ctx.drawImage(image, layer.x, layer.y);
            continue;
        }
        const startColumn = Math.max(0, Math.floor((view.left - layer.x) / w));
        const endColumn = Math.min(layer.columns, Math.ceil((view.right - layer.x) / w));
        const startRow = Math.max(0, Math.floor((view.top - layer.y) / h));
        const endRow = Math.min(layer.data.length / layer.columns, Math.ceil((view.bottom - layer.y) / h));
        for (let row = startRow; row < endRow; row++) {
            for (let column = startColumn; column < endColumn; column++) {
                const raw = layer.data[row * layer.columns + column];
                const tile = map.gids[raw & 0x0fffffff];
                if (!tile) continue;
                const image = picture(tile.image);
                if (!image) continue;
                const x = layer.x + column * w, y = layer.y + row * h;
                if (raw >>> 28) {
                    ctx.save();
                    ctx.translate(x + w / 2, y + h / 2);
                    if (raw & 0x20000000) ctx.transform(0, 1, 1, 0, 0, 0);
                    ctx.scale(raw & 0x80000000 ? -1 : 1, raw & 0x40000000 ? -1 : 1);
                    ctx.drawImage(image, ...tile.crop, -w / 2, -h / 2, w, h);
                    ctx.restore();
                } else ctx.drawImage(image, ...tile.crop, x, y, w, h);
            }
        }
    }
}

function drawObject(object, map) {
    const tile = map.gids[object.gid];
    const image = picture(tile.image);
    if (!image) return;
    ctx.save();
    ctx.translate(object.x, object.y);
    ctx.rotate(object.angle * Math.PI / 180);
    ctx.scale(object.flipX ? -1 : 1, object.flipY ? -1 : 1);
    ctx.drawImage(image, ...tile.crop, object.flipX ? -object.width : 0,
        object.flipY ? 0 : -object.height, object.width, object.height);
    ctx.restore();
}

function updateActor(actor, activeIds) {
    activeIds.add(actor.id);
    const current = spritesOnScreen.get(actor.id) ?? { x: actor.x, y: actor.y };
    const blend = Math.hypot(actor.x - current.x, actor.y - current.y) > 150 ? 1 : .29;
    current.x += (actor.x - current.x) * blend;
    current.y += (actor.y - current.y) * blend;
    spritesOnScreen.set(actor.id, current);
    return { ...actor, x: current.x, y: current.y };
}

function drawActor(actor, now) {
    const image = picture(world.sprites[actor.kind ?? 'Knight']);
    const boss = actor.kind === 'Zulan';
    const width = boss ? 98 : actor.kind === 'Boar' ? 77 : 75;
    const cellWidth = image && (boss ? image.width : image.width / 8);
    const cellHeight = image && (boss ? image.height : image.height / 3);
    ctx.save();
    ctx.translate(actor.x, actor.y);
    ctx.globalAlpha = actor.hp > 0 ? 1 : .36;
    ctx.fillStyle = '#0c1924a8';
    ctx.beginPath();
    ctx.ellipse(0, 2, width * .24, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    if (!actor.kind) {
        ctx.strokeStyle = actor.color;
        ctx.lineWidth = actor.id === session?.id ? 2.5 : 1.7;
        ctx.beginPath();
        ctx.ellipse(0, 2, 21, 9, 0, 0, Math.PI * 2);
        ctx.stroke();
    }
    if (image) {
        const frame = actor.moving ? Math.floor(now / 85) % 8 : Math.floor(now / 180) % 8;
        const bob = actor.moving ? Math.sin(now / 66) * 2.5 : 0;
        ctx.save();
        if (actor.hurt) ctx.filter = 'brightness(1.7)';
        ctx.scale(actor.face >= 0 ? -1 : 1, 1);
        ctx.drawImage(image, boss ? 0 : cellWidth * frame, boss ? 0 : cellHeight * Number(actor.moving),
            cellWidth, cellHeight, -width / 2, -width * .76 + bob, width, width);
        ctx.restore();
    }
    if (actor.name || actor.hurt || actor.kind === 'Zulan') {
        const y = -width * .72;
        const ratio = Math.max(0, actor.hp / actor.maxHp);
        ctx.fillStyle = '#191b24';
        ctx.fillRect(-19, y - 4, 38, 5);
        ctx.fillStyle = actor.color ?? '#fb805c';
        ctx.fillRect(-19, y - 4, 38 * ratio, 5);
        if (actor.name || boss) {
            ctx.font = 'bold 13px system-ui, sans-serif';
            ctx.textAlign = 'center';
            ctx.strokeStyle = '#0c1118';
            ctx.lineWidth = 3;
            ctx.strokeText(actor.name ?? 'Zulan', 0, y - 9);
            ctx.fillText(actor.name ?? 'Zulan', 0, y - 9);
        }
    }
    ctx.restore();
}

function drawEffects(time) {
    for (const [id, effect] of actionEffects) {
        const elapsed = (time - effect.start) / 320;
        if (elapsed >= 1) {
            actionEffects.delete(id);
            continue;
        }
        ctx.save();
        ctx.globalAlpha = 1 - elapsed;
        if (effect.kind === 'swing') {
            ctx.strokeStyle = '#ffe5a1';
            ctx.lineWidth = 7 * (1 - elapsed) + 1;
            ctx.beginPath();
            ctx.arc(effect.x, effect.y - 12, 52 + elapsed * 57, effect.angle - 1.12, effect.angle + 1.12);
            ctx.stroke();
        } else {
            ctx.font = 'bold 18px system-ui, sans-serif';
            ctx.strokeStyle = '#19202a';
            ctx.lineWidth = 4;
            ctx.fillStyle = effect.kind === 'hit' ? '#fff0a5' : '#ff997e';
            const label = '-' + effect.amount;
            const y = effect.y - 30 - elapsed * 36;
            ctx.strokeText(label, effect.x, y);
            ctx.fillText(label, effect.x, y);
        }
        ctx.restore();
    }
}

function realtimeFrame(time, elapsed) {
    if (!realtimeReady || !room || !collisionStages?.[room.stage]) return;
    inputTime += elapsed;
    const frames = [];
    while (inputTime >= STEP) {
        inputTime -= STEP;
        const input = getInput();
        const frame = prediction.input(input, collisionStages[room.stage]);
        if (!frame) break;
        frames.push(frame);
        passageQueued = attackQueued = false;
        const actor = prediction.actor;
        if (input.attack && actor.hp > 0 && room.stage === 'jungle' && !room.outcome && time - lastLocalAttack >= 350) {
            lastLocalAttack = time;
            actionEffects.set('local-swing', { kind: 'swing', x: actor.x, y: actor.y,
                angle: input.aim ?? (actor.face === 1 ? 0 : Math.PI), start: time });
            if (soundUnlocked) play('swing');
        }
    }
    if (frames.length && connection?.readyState === WebSocket.OPEN) {
        connection.send(JSON.stringify({ type: 'input', epoch: room.epoch, frames }));
    }
}

function draw(time) {
    const elapsed = frameTime ? Math.min(80, time - frameTime) : 0;
    frameTime = time;
    realtimeFrame(time, elapsed);
    frameView = { w: window.innerWidth, h: window.innerHeight };
    const density = Math.min(window.devicePixelRatio || 1, 2);
    const width = Math.round(frameView.w * density), height = Math.round(frameView.h * density);
    if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
    }
    ctx.setTransform(density, 0, 0, density, 0, 0);
    ctx.imageSmoothingEnabled = false;
    ctx.fillStyle = '#141d22';
    ctx.fillRect(0, 0, frameView.w, frameView.h);
    if (!world) {
        requestAnimationFrame(draw);
        return;
    }

    const stage = room?.stage ?? 'jungle';
    const activeIds = new Set();
    const sample = realtimeReady ? snapshotBuffer.sample(time) : null;
    const predicted = realtimeReady ? prediction.draw(elapsed) : null;
    const actors = (room ? [...room.players, ...room.enemies] : [
        { id: 'preview1', kind: 'GoblinWarrior', x: 2685, y: 650, hp: 100, moving: false },
        { id: 'preview2', kind: 'GoblinShooter', x: 3060, y: 370, hp: 100, moving: false },
    ]).map(actor => {
        if (!sample) return updateActor(actor, activeIds);
        return actor.id === predicted?.id ? predicted : sample(actor);
    });
    for (const id of spritesOnScreen.keys()) if (!activeIds.has(id)) spritesOnScreen.delete(id);
    const self = room && actors.find(actor => actor.id === session.id);
    const target = self?.hp > 0 ? self : actors.find(actor => actor.name && actor.hp > 0) ?? self;
    if (target) {
        camera.x += (target.x - camera.x) * .13;
        camera.y += (target.y - camera.y) * .13;
        camera.zoom = Math.min(1.35, Math.max(.76, frameView.w / 850));
    } else {
        camera.x = 2790 + Math.sin(time / 8500) * 80;
        camera.y = 545 + Math.sin(time / 10700) * 40;
        camera.zoom = Math.max(.95, Math.min(frameView.w / 735, 1.9));
    }
    const halfW = frameView.w / (2 * camera.zoom), halfH = frameView.h / (2 * camera.zoom);
    const view = { left: camera.x - halfW, top: camera.y - halfH, right: camera.x + halfW, bottom: camera.y + halfH };
    ctx.translate(frameView.w / 2, frameView.h / 2);
    ctx.scale(camera.zoom, camera.zoom);
    ctx.translate(-camera.x, -camera.y);
    const display = [];
    for (const map of world.visuals[stage]) {
        if (!intersects(map.x - 350, map.y - 350, map.x + map.w + 350, map.y + map.h + 350, view)) continue;
        drawTiles(map, view);
        for (const object of map.objects) {
            if (intersects(object.x, object.y - object.height, object.x + object.width, object.y, view)) {
                display.push({ object, map, order: object.y });
            }
        }
    }
    for (const actor of actors) {
        if (intersects(actor.x - 50, actor.y - 100, actor.x + 50, actor.y + 10, view)) {
            display.push({ actor, order: actor.y });
        }
    }
    if (stage === 'jungle') {
        for (const passage of world.passages ?? []) {
            if (!intersects(passage.x - 26, passage.y - 26, passage.x + 26, passage.y + 26, view)) continue;
            ctx.save();
            ctx.translate(passage.x, passage.y);
            ctx.fillStyle = '#255551aa';
            ctx.strokeStyle = '#9be4d6';
            ctx.lineWidth = 2 + Math.sin(time / 220);
            ctx.beginPath();
            ctx.ellipse(0, 0, 21, 12, 0, 0, Math.PI * 2);
            ctx.fill();
            ctx.stroke();
            ctx.font = 'bold 14px system-ui, sans-serif';
            ctx.fillStyle = '#edfff7';
            ctx.textAlign = 'center';
            ctx.fillText('E', 0, 5);
            ctx.restore();
        }
    }
    display.sort((a, b) => a.order - b.order);
    for (const item of display) {
        if (item.actor) {
            const actor = item.actor;
            const aim = actor.id === session?.id && stage === 'jungle'
                ? aimFromScreen(pointer, actor, camera, frameView) : null;
            drawActor(aim === null || Math.abs(Math.cos(aim)) < .12
                ? actor : { ...actor, face: Math.sign(Math.cos(aim)) }, time);
        }
        else drawObject(item.object, item.map);
    }
    for (const currentShot of room?.shots ?? []) {
        const shot = sample ? sample(currentShot) : currentShot;
        ctx.fillStyle = '#f692ab';
        ctx.fillRect(shot.x - 4, shot.y - 4, 8, 8);
        ctx.fillStyle = '#ffe6a4';
        ctx.fillRect(shot.x - 2, shot.y - 2, 4, 4);
    }
    drawEffects(time);
    requestAnimationFrame(draw);
}

requestAnimationFrame(draw);
try {
    const response = await fetch('/world.json');
    if (!response.ok) throw Error('Tài nguyên bản đồ chưa sẵn sàng.');
    world = await response.json();
    if (world.realtime) collisionStages = prepareStages(world.collision);
    for (const [kind, file] of Object.entries(world.sounds)) {
        const sound = new Audio(file);
        sound.volume = .24;
        audio[kind] = sound;
    }
    try {
        const saved = JSON.parse(sessionStorage.getItem('knighty.session'));
        if (saved?.token && (!inviteCode || inviteCode === saved.code)) {
            session = saved;
            const { room: next } = await api('sync', session);
            front.hidden = true;
            hud.hidden = false;
            useRoom(next);
            setUrl(saved.code);
            updatePolling();
        }
    } catch {
        resetRoom();
    }
} catch (error) {
    feedback(gateStatus, error.message, true);
}
