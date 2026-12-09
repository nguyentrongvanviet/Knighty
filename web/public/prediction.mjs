import { movePlayer } from './motion.mjs';

export class PlayerPrediction {
    pending = [];
    sequence = 0;
    actor = null;
    correctionX = 0;
    correctionY = 0;

    reset(actor = null, resetSequence = false) {
        this.pending = [];
        if (resetSequence) this.sequence = 0;
        this.actor = actor && { ...actor };
        this.correctionX = this.correctionY = 0;
    }

    input(control, collision) {
        if (!this.actor || this.pending.length >= 16) return null;
        const frame = { ...control, seq: ++this.sequence };
        this.pending.push(frame);
        if (this.actor.hp > 0) movePlayer(collision, this.actor, frame);
        return frame;
    }

    reconcile(actor, collision) {
        if (!actor || !this.actor || actor.id !== this.actor.id) {
            this.reset(actor);
            return;
        }
        this.pending = this.pending.filter(frame => frame.seq > (actor.ack ?? 0));
        const previous = this.actor;
        this.actor = { ...actor };
        if (this.actor.hp > 0) {
            for (const frame of this.pending) movePlayer(collision, this.actor, frame);
        }
        const deltaX = previous.x + this.correctionX - this.actor.x;
        const deltaY = previous.y + this.correctionY - this.actor.y;
        // Large position changes, such as a passage between rooms, should snap.
        if (Math.hypot(deltaX, deltaY) < 95 && this.actor.hp > 0) {
            this.correctionX = deltaX;
            this.correctionY = deltaY;
        } else {
            this.correctionX = this.correctionY = 0;
        }
    }

    draw(elapsed) {
        if (!this.actor) return null;
        const remaining = Math.exp(-elapsed / 60);
        this.correctionX *= remaining;
        this.correctionY *= remaining;
        return { ...this.actor, x: this.actor.x + this.correctionX, y: this.actor.y + this.correctionY };
    }
}

export class SnapshotBuffer {
    frames = [];

    reset() {
        this.frames.length = 0;
    }

    push(room, now) {
        this.frames.push({
            now,
            actors: new Map([...room.players, ...room.enemies, ...room.shots].map(actor => [actor.id, actor])),
        });
        while (this.frames.length > 8) this.frames.shift();
    }

    sample(now) {
        if (!this.frames.length) return actor => actor;
        const target = now - 95;
        const rightIndex = this.frames.findIndex(frame => frame.now >= target);
        const right = this.frames[rightIndex] ?? this.frames.at(-1);
        const left = rightIndex > 0 ? this.frames[rightIndex - 1] : right;
        const alpha = right.now === left.now ? 1 : (target - left.now) / (right.now - left.now);
        return actor => {
            const first = left.actors.get(actor.id);
            const second = right.actors.get(actor.id);
            if (!first || !second) return actor;
            if (Math.hypot(first.x - second.x, first.y - second.y) > 130) return { ...actor, ...second };
            return {
                ...actor, moving: second.moving,
                x: first.x + (second.x - first.x) * alpha,
                y: first.y + (second.y - first.y) * alpha,
            };
        };
    }
}
