const GRID = 96;
export const STEP = 40;

function floorContains(rectangles, x, y) {
    return rectangles.some(([left, top, width, height]) =>
        x >= left && x < left + width && y >= top && y < top + height);
}

export function prepareStages(raw) {
    return Object.fromEntries(Object.entries(raw).map(([key, stage]) => {
        const grid = new Map();
        for (const rect of stage.obstacles) {
            const [x, y, w, h] = rect;
            for (let gx = Math.floor(x / GRID); gx <= Math.floor((x + w) / GRID); gx++) {
                for (let gy = Math.floor(y / GRID); gy <= Math.floor((y + h) / GRID); gy++) {
                    const key = gx + ',' + gy;
                    if (!grid.has(key)) grid.set(key, []);
                    grid.get(key).push(rect);
                }
            }
        }
        return [key, { ...stage, grid }];
    }));
}

export function walkable(stage, x, y, radius) {
    if (!floorContains(stage.rectangles, x - radius, y)
        || !floorContains(stage.rectangles, x + radius, y)
        || !floorContains(stage.rectangles, x, y - radius)
        || !floorContains(stage.rectangles, x, y + radius)) return false;
    for (let gx = Math.floor((x - radius) / GRID); gx <= Math.floor((x + radius) / GRID); gx++) {
        for (let gy = Math.floor((y - radius) / GRID); gy <= Math.floor((y + radius) / GRID); gy++) {
            const nearby = stage.grid.get(gx + ',' + gy);
            if (nearby?.some(([left, top, width, height]) =>
                x + radius > left && x - radius < left + width
                && y + radius > top && y - radius < top + height)) return false;
        }
    }
    return true;
}

export function move(stage, actor, dx, dy, radius = 13) {
    const fromX = actor.x, fromY = actor.y;
    if (dx && walkable(stage, actor.x + dx, actor.y, radius)) actor.x += dx;
    if (dy && walkable(stage, actor.x, actor.y + dy, radius)) actor.y += dy;
    actor.moving = actor.x !== fromX || actor.y !== fromY;
    if (dx) actor.face = Math.sign(dx);
}

export function movePlayer(stage, player, input) {
    const { dx, dy } = input;
    const scale = 205 * STEP / 1000 / Math.max(1, Math.hypot(dx, dy));
    move(stage, player, dx * scale, dy * scale);
}

export function aimFromScreen(pointer, actor, camera, viewport) {
    if (!pointer || !actor) return null;
    const worldX = camera.x + (pointer.x - viewport.w / 2) / camera.zoom;
    const worldY = camera.y + (pointer.y - viewport.h / 2) / camera.zoom;
    return Math.atan2(worldY - actor.y, worldX - actor.x);
}
