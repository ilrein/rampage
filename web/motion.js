// Makes 20 snapshots a second look smooth. Everyone else is drawn a little in the past, between two
// snapshots; the player's own character moves at once and is corrected when the server answers.

const TICKS_BEHIND = 2.5;
const FAR = 10_000; // millimetres: a respawn, not a stride

/** The last few snapshots, and where everyone was between them. */
export class Trail {
  constructor() { this.snaps = []; this.offset = null; }

  clear() { this.snaps = []; this.offset = null; }

  newest() { return this.snaps[this.snaps.length - 1]; }

  push(snap) {
    const last = this.newest();
    // Ticks going back or leaping mean another server, or a long silence.
    if (last && (snap.tick <= last.tick || snap.tick > last.tick + 60)) { this.snaps = []; this.offset = null; }
    this.snaps.push({ ...snap, byId: new Map(snap.seen.map((e) => [e.id, e])) });
    if (this.snaps.length > 40) this.snaps.shift();
  }

  /** Everyone at `now`, with `vx` and `vy` showing where they are heading. */
  at(now, hz) {
    const last = this.newest();
    // What the server's tick would be now, judging by the promptest recent snapshot.
    const reading = Math.max(...this.snaps.slice(-20).map((s) => s.tick - s.now * hz / 1000));
    this.offset = this.offset === null ? reading : this.offset + (reading - this.offset) * 0.05;
    const t = now * hz / 1000 + this.offset - TICKS_BEHIND;
    let i = this.snaps.length - 1;
    while (i > 0 && this.snaps[i].tick > t) i--;
    const a = this.snaps[i];
    const b = this.snaps[i + 1] ?? last;
    const part = b === a ? 0 : Math.min(Math.max((t - a.tick) / (b.tick - a.tick), 0), 1);
    return b.seen.map((e) => {
      const was = a.byId.get(e.id);
      if (!was || Math.hypot(e.x - was.x, e.y - was.y) > FAR) return { ...e, vx: 0, vy: 0 };
      const vx = e.x - was.x, vy = e.y - was.y;
      return { ...e, x: was.x + vx * part, y: was.y + vy * part, vx, vy };
    });
  }
}

/** Millimetres per tick at full stick, the same as `stride` in examples/arena/game.blood. */
const SPEED = 250;
export function stride({ dx, dy }) {
  const len = Math.max(Math.trunc(Math.sqrt(dx * dx + dy * dy)), 127);
  return [Math.trunc(dx * SPEED / len), Math.trunc(dy * SPEED / len)];
}

/** Guesses the player's own position from inputs the server hasn't confirmed yet. */
export class Walker {
  constructor() {
    this.tickMs = 50;
    /** The side of the world in millimetres, which nobody walks out of. */
    this.size = 0;
    this.pending = [];
    this.from = this.to = null;
    this.since = 0;
    /** What the last correction moved us by; it fades instead of showing as a jerk. */
    this.slip = { x: 0, y: 0 };
  }

  /** Forgets where we were, for a new server. */
  clear() { this.pending = []; this.from = this.to = null; this.slip = { x: 0, y: 0 }; }

  within(x, y) {
    const top = this.size || Infinity;
    return { x: Math.min(Math.max(x, 0), top), y: Math.min(Math.max(y, 0), top) };
  }

  step(seq, input, now) {
    if (seq === 1) this.pending = []; // joined afresh
    this.pending.push({ seq, input });
    if (this.pending.length > 40) this.pending.shift();
    if (!this.to) return;
    const [x, y] = stride(input);
    this.from = this.to;
    this.to = this.within(this.to.x + x, this.to.y + y);
    this.since = now;
    this.slip.x *= 0.8;
    this.slip.y *= 0.8;
  }

  correct(mine, lastSeq) {
    this.pending = this.pending.filter((p) => p.seq > lastSeq);
    let { x, y } = mine;
    for (const p of this.pending) {
      const [sx, sy] = stride(p.input);
      ({ x, y } = this.within(x + sx, y + sy));
    }
    const off = this.to ? { x: this.to.x - x, y: this.to.y - y } : { x: 0, y: 0 };
    if (!this.to || Math.hypot(off.x, off.y) > FAR) {
      this.from = this.to = { x, y };
      this.slip = { x: 0, y: 0 };
      return;
    }
    this.from = { x: this.from.x - off.x, y: this.from.y - off.y };
    this.to = { x, y };
    this.slip.x += off.x;
    this.slip.y += off.y;
  }

  at(now) {
    const part = Math.min((now - this.since) / this.tickMs, 1);
    return {
      x: this.from.x + (this.to.x - this.from.x) * part + this.slip.x,
      y: this.from.y + (this.to.y - this.from.y) * part + this.slip.y,
    };
  }
}
