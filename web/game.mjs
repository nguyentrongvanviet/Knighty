import { move, movePlayer, STEP, walkable } from './public/motion.mjs';

export const MAX_PLAYERS = 4;
export const MIN_PLAYERS = 2;
const STALE_PLAYER = 60_000;
const IDLE_INPUT = 450;
const COLORS = ['#7ee7ff', '#ffc072', '#b8ed88', '#f897c3'];

const ARCHETYPES = {
    Boar: [70, 121, 15, 64],
    GoblinShooter: [70, 94, 9, 234],
    GoblinWarrior: [100, 102, 13, 67],
    GoblinSupport: [90, 95, 10, 69],
    GoblinExecutor: [135, 100, 17, 72],
    GoblinMageRoyal: [110, 85, 12, 260],
    GoblinMageSorcerer: [85, 97, 11, 230],
    MadScientist: [90, 100, 11, 218],
    SwordMinion: [75, 111, 10, 63],
    RifleMinion: [85, 90, 11, 255],
    BlunderbussPistolMinion: [100, 90, 14, 178],
    GoblinPriest: [420, 97, 21, 250],
    Zulan: [520, 108, 22, 255],
};

function findSpawn(stage, x, y) {
    if (walkable(stage, x, y, 14)) return [x, y];
    for (let offset = 16; offset <= 160; offset += 16) {
        for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1], [1, 1], [-1, -1], [1, -1], [-1, 1]]) {
            if (walkable(stage, x + dx * offset, y + dy * offset, 14)) {
                return [x + dx * offset, y + dy * offset];
            }
        }
    }
    return [x, y];
}

function visible(stage, a, b) {
    const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 24);
    for (let i = 1; i < steps; i++) {
        if (!walkable(stage, a.x + (b.x - a.x) * i / steps, a.y + (b.y - a.y) * i / steps, 1)) return false;
    }
    return true;
}

export function createRoom(code, now) {
    return { code, stage: 'lobby', players: [], enemies: [], shots: [], events: [],
        host: null, tick: now, epoch: 0, eventId: 0, outcome: '' };
}

export function addPlayer(room, stages, { id, token, name }, now) {
    const color = COLORS.find(color => room.players.every(player => player.color !== color));
    const player = { id, token, name, color, hp: 100, lastSeen: now };
    placePlayer(player, stages[room.stage], COLORS.indexOf(color), now);
    room.players.push(player);
    room.host ??= id;
    return player;
}

function placePlayer(player, stage, index, now) {
    const [x, y] = findSpawn(stage, stage.spawn[0] + (index % 2) * 40 - 20,
        stage.spawn[1] + Math.floor(index / 2) * 44);
    Object.assign(player, { x, y, hp: 100, face: 1, moving: false, nextAttack: now,
        hurtUntil: 0, attackUntil: 0, input: {}, inputAt: 0, passageRequested: false });
}

export function changeStage(room, stages, name, now) {
    const stage = stages[name];
    room.stage = name;
    room.epoch = (room.epoch ?? 0) + 1;
    room.outcome = '';
    room.enemies = stage.enemies.flatMap((enemy, index) => {
        const stats = ARCHETYPES[enemy.kind];
        if (!stats) return [];
        const [x, y] = findSpawn(stage, enemy.x, enemy.y);
        return [{ id: 'e' + index, kind: enemy.kind, x, y, hp: stats[0],
            face: 1, moving: false, nextAttack: now + 800 }];
    });
    room.players.forEach(player => placePlayer(player, stage, COLORS.indexOf(player.color), now));
    room.shots = [];
    room.events = [];
    room.tick = now;
}

export function setInput(player, input, now) {
    const normalize = value => Number.isFinite(value) ? Math.min(1, Math.max(-1, value)) : 0;
    const aim = input.aim;
    player.input = {
        dx: normalize(input.dx), dy: normalize(input.dy), attack: input.attack === true,
        aim: Number.isFinite(aim) ? Math.max(-Math.PI, Math.min(Math.PI, aim)) : null,
    };
    player.inputAt = now;
    if (input.interact === true) player.passageRequested = true;
}

function usePassage(stage, player) {
    if (!player.passageRequested) return;
    player.passageRequested = false;
    const passage = stage.passages?.find(entry => Math.hypot(player.x - entry.x, player.y - entry.y) < 52);
    if (passage) {
        player.x = passage.toX;
        player.y = passage.toY;
    }
}

function event(room, kind, point, now, detail = {}) {
    room.events.push({ id: ++room.eventId, kind, x: point.x, y: point.y, at: now, ...detail });
}

function playerAttack(room, stage, player, angle, now) {
    player.nextAttack = now + 350;
    player.attackUntil = now + 180;
    const direction = angle ?? (player.face === 1 ? 0 : Math.PI);
    player.face = Math.cos(direction) < 0 ? -1 : 1;
    event(room, 'swing', player, now, { angle: direction, actor: player.id });
    for (const enemy of room.enemies) {
        if (enemy.hp <= 0) continue;
        const dx = enemy.x - player.x, dy = enemy.y - player.y;
        const distance = Math.hypot(dx, dy);
        if (distance > 126 || dx * Math.cos(direction) + dy * Math.sin(direction) < distance * -0.1) continue;
        if (!visible(stage, player, enemy)) continue;
        enemy.hp = Math.max(0, enemy.hp - 34);
        enemy.hurtUntil = now + 170;
        event(room, 'hit', enemy, now, { amount: 34 });
    }
}

function damagePlayer(room, player, amount, now) {
    if (player.hurtUntil > now || player.hp <= 0) return;
    player.hp = Math.max(0, player.hp - amount);
    player.hurtUntil = now + 650;
    event(room, 'hurt', player, now, { amount });
}

function nearestPlayer(enemy, players) {
    let distance = 630;
    let target = null;
    for (const player of players) {
        const gap = Math.hypot(player.x - enemy.x, player.y - enemy.y);
        if (gap < distance) {
            distance = gap;
            target = player;
        }
    }
    return { target, distance };
}

function updateEnemies(room, stage, players, now) {
    for (const enemy of room.enemies) {
        enemy.moving = false;
        if (enemy.hp <= 0) continue;
        const { target, distance } = nearestPlayer(enemy, players);
        if (!target) continue;
        const [, speed, damage, range] = ARCHETYPES[enemy.kind];
        const dx = target.x - enemy.x, dy = target.y - enemy.y;
        if (dx) enemy.face = Math.sign(dx);
        const clear = distance <= range && visible(stage, enemy, target);
        if (clear && now >= enemy.nextAttack) {
            enemy.nextAttack = now + (range > 100 ? 1400 : 950);
            if (range > 100 && distance > 0) {
                room.shots.push({ id: ++room.eventId, x: enemy.x, y: enemy.y, dx: dx / distance,
                    dy: dy / distance, damage, until: now + 1550 });
            } else damagePlayer(room, target, damage, now);
        } else if (!clear && distance > 0) {
            move(stage, enemy, dx / distance * speed * STEP / 1000, dy / distance * speed * STEP / 1000);
        }
    }
    room.shots = room.shots.filter(shot => {
        if (shot.until <= now) return false;
        const x = shot.x + shot.dx * 365 * STEP / 1000;
        const y = shot.y + shot.dy * 365 * STEP / 1000;
        if (!walkable(stage, x, y, 3)) return false;
        for (const player of players) {
            if (Math.hypot(x - player.x, y - player.y) < 21) {
                damagePlayer(room, player, shot.damage, now);
                return false;
            }
        }
        shot.x = x;
        shot.y = y;
        return true;
    });
}

export function prune(room, now) {
    room.players = room.players.filter(player => now - player.lastSeen < STALE_PLAYER);
    if (!room.players.some(player => player.id === room.host)) {
        room.host = room.players[0]?.id ?? null;
    }
}

export function advance(room, stages, now, realtimeInputs = null) {
    const stage = stages[room.stage];
    // Restart the clock after a paused room instead of replaying a long backlog.
    room.tick = Math.max(room.tick, now - 240);
    while (room.tick + STEP <= now) {
        room.tick += STEP;
        const players = room.players.filter(player => player.hp > 0);
        for (const player of room.players) player.moving = false;
        for (const player of room.players) {
            if (realtimeInputs) {
                const command = realtimeInputs.get(player.id)?.shift();
                if (!command) continue;
                player.ack = command.seq;
                if (player.hp <= 0 || room.outcome) continue;
                setInput(player, command, room.tick);
            } else if (player.hp <= 0 || room.outcome || now - player.inputAt > IDLE_INPUT) continue;
            const { attack, aim } = player.input;
            movePlayer(stage, player, player.input);
            usePassage(stage, player);
            if (attack && room.stage === 'jungle' && player.nextAttack <= room.tick) {
                playerAttack(room, stage, player, aim, room.tick);
            }
        }
        if (room.outcome) continue;
        if (room.stage === 'jungle' && players.length) updateEnemies(room, stage, players, room.tick);
        if (room.stage === 'jungle' && room.players.length) {
            if (room.enemies.every(enemy => enemy.hp <= 0)) room.outcome = 'won';
            else if (room.players.every(player => player.hp <= 0)) room.outcome = 'lost';
        }
    }
    room.events = room.events.filter(entry => now - entry.at < 650);
}

export function snapshot(room, now) {
    const actor = ({ id, name, color, kind, x, y, hp, face, moving, hurtUntil, ack }) => ({
        id, name, color, kind, x: Math.round(x * 10) / 10, y: Math.round(y * 10) / 10, hp,
        maxHp: ARCHETYPES[kind]?.[0] ?? 100, face, moving, hurt: hurtUntil > now, ack,
    });
    return { code: room.code, host: room.host, stage: room.stage, outcome: room.outcome, epoch: room.epoch ?? 0, at: now,
        players: room.players.map(actor), enemies: room.enemies.filter(enemy => enemy.hp > 0).map(actor),
        remaining: room.enemies.filter(enemy => enemy.hp > 0).length,
        shots: room.shots.map(({ id, x, y }) => ({ id, x, y })), events: room.events };
}
