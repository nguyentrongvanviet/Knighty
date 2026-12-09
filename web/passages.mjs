import { prepareStages, walkable } from './public/motion.mjs';

const STEP = 16;
const OFFSETS = [[STEP, 0], [-STEP, 0], [0, STEP], [0, -STEP]];
const key = (x, y) => x + ',' + y;
const inside = (map, x, y) => x >= map.x && x < map.x + map.w && y >= map.y && y < map.y + map.h;

function closest(points, x, y) {
    let best = null;
    let distance = Infinity;
    for (const point of points) {
        const score = (point.x - x) ** 2 + (point.y - y) ** 2;
        if (score < distance) {
            best = point;
            distance = score;
        }
    }
    return best;
}

function sharedEdge(a, b) {
    const minX = Math.max(a.x, b.x), maxX = Math.min(a.x + a.w, b.x + b.w);
    const minY = Math.max(a.y, b.y), maxY = Math.min(a.y + a.h, b.y + b.h);
    if (minX === maxX && maxY - minY >= 64 || minY === maxY && maxX - minX >= 64) {
        return [(minX + maxX) / 2, (minY + maxY) / 2];
    }
    return null;
}

export function addPassages(stageData, maps) {
    const stage = prepareStages({ stage: stageData }).stage;
    const points = new Map();
    for (const map of maps) {
        for (let x = map.x + STEP / 2; x < map.x + map.w; x += STEP) {
            for (let y = map.y + STEP / 2; y < map.y + map.h; y += STEP) {
                if (walkable(stage, x, y, 16)) points.set(key(x, y), { x, y, region: null });
            }
        }
    }

    let regions = 0;
    for (const point of points.values()) {
        if (point.region !== null) continue;
        const queue = [point];
        point.region = regions++;
        for (let i = 0; i < queue.length; i++) {
            const current = queue[i];
            for (const [dx, dy] of OFFSETS) {
                const candidate = points.get(key(current.x + dx, current.y + dy));
                if (!candidate || candidate.region !== null) continue;
                if (!walkable(stage, current.x + dx / 2, current.y + dy / 2, 16)) continue;
                candidate.region = point.region;
                queue.push(candidate);
            }
        }
    }

    const occupied = new Map();
    const perMap = maps.map(map => {
        const neighbors = [...points.values()].filter(point => inside(map, point.x, point.y));
        const center = closest(neighbors, map.x + map.w / 2, map.y + map.h / 2);
        return center ? neighbors.filter(point => point.region === center.region) : [];
    });
    const passages = [];
    for (const [i, a] of maps.entries()) {
        for (let j = i + 1; j < maps.length; j++) {
            const b = maps[j];
            const edge = sharedEdge(a, b);
            const optionsA = perMap[i].filter(point => !occupied.has(i) || occupied.get(i)
                .every(other => Math.hypot(point.x - other.x, point.y - other.y) >= 112));
            const optionsB = perMap[j].filter(point => !occupied.has(j) || occupied.get(j)
                .every(other => Math.hypot(point.x - other.x, point.y - other.y) >= 112));
            if (!edge) continue;
            const source = closest(optionsA, ...edge);
            const target = closest(optionsB, ...edge);
            if (!source || !target || source.region === target.region) continue;
            passages.push({ x: source.x, y: source.y, toX: target.x, toY: target.y },
                { x: target.x, y: target.y, toX: source.x, toY: source.y });
            occupied.set(i, [...(occupied.get(i) ?? []), source]);
            occupied.set(j, [...(occupied.get(j) ?? []), target]);
        }
    }

    // Detect broken routes at build time, including the approach to the original boss room.
    const linked = new Set();
    const start = closest([...points.values()], ...stage.spawn);
    if (!start) throw new Error('Không tìm được vị trí bắt đầu trong Rừng.');
    const queue = [start.region];
    linked.add(start.region);
    for (let i = 0; i < queue.length; i++) {
        for (const passage of passages) {
            const from = points.get(key(passage.x, passage.y));
            const to = points.get(key(passage.toX, passage.toY));
            if (from.region === queue[i] && !linked.has(to.region)) {
                linked.add(to.region);
                queue.push(to.region);
            }
        }
    }
    const reachable = [...points.values()].filter(point => linked.has(point.region));
    for (const enemy of stage.enemies) {
        const approach = closest(reachable, enemy.x, enemy.y);
        if (!approach || Math.hypot(approach.x - enemy.x, approach.y - enemy.y) > 116) {
            throw new Error(`Không có lối tới ${enemy.kind} tại ${enemy.x}, ${enemy.y}.`);
        }
    }
    return passages;
}
