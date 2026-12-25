// The browser's side of Rampage's wire format, version 2. It mirrors rampage/wire.blood,
// rampage/snapshot.blood and rampage/client.blood: change them together. One WebSocket message
// holds one datagram, and messages can go missing, just as over UDP.

export const PROTOCOL = 2;
const HISTORY = 32;
const MAX_VISIBLE = 200;
const HEADER = 15;
const NEW = 255;
const STEP = 1, JUMP = 2, HP = 4, KIND = 8;
const RETRY_MS = 250;
const LOST_MS = 3000;

function message(size, tag) {
  const v = new DataView(new ArrayBuffer(size));
  v.setUint8(0, tag);
  return v;
}

export function encodeHello() {
  const v = message(13, 1);
  v.setUint16(1, PROTOCOL, true);
  return v.buffer;
}

/** `token` is the 8 bytes the server sent; the client never needs to know the number. */
function encodeToken(tag, token) {
  const v = message(9, tag);
  new Uint8Array(v.buffer).set(token, 1);
  return v.buffer;
}
export const encodeJoin = (token) => encodeToken(2, token);
export const encodeLeave = (token) => encodeToken(4, token);

export function encodeMove(token, ack, input) {
  const v = message(20, 3);
  new Uint8Array(v.buffer).set(token, 1);
  v.setUint32(9, ack, true);
  v.setUint32(13, input.seq, true);
  v.setInt8(17, input.dx);
  v.setInt8(18, input.dy);
  v.setUint8(19, input.buttons);
  return v.buffer;
}

/** Whether `a` comes after `b`, across the wrap at 2^32. */
export function newer(a, b) {
  const ahead = (a - b) >>> 0;
  return ahead !== 0 && ahead < 0x80000000;
}

/**
 * The entities that snapshot `v` (a DataView) makes of `base`, in ascending order of id, or null
 * when it is damaged or doesn't fit `base`. `base` stays as it was.
 */
export function applySnapshot(v, base) {
  if (v.byteLength < HEADER || v.getUint8(0) !== 19) return null;
  const gone = v.getUint8(13);
  const count = v.getUint8(14);
  if (v.byteLength < HEADER + gone) return null;
  const all = base.slice();
  for (let i = 0; i < gone; i++) {
    const at = v.getUint8(HEADER + i);
    if (!all[at]) return null;
    all[at] = null;
  }
  let at = HEADER + gone;
  try {
    for (let i = 0; i < count; i++) {
      const which = v.getUint8(at++);
      if (which === NEW) {
        all.push({
          id: v.getUint32(at, true), kind: v.getUint16(at + 4, true), hp: v.getUint16(at + 6, true),
          x: v.getInt32(at + 8, true), y: v.getInt32(at + 12, true),
        });
        at += 16;
        continue;
      }
      if (which >= base.length || !all[which]) return null;
      const e = { ...all[which] };
      const mask = v.getUint8(at++);
      if (mask & STEP) { e.x += v.getInt16(at, true); e.y += v.getInt16(at + 2, true); at += 4; }
      if (mask & JUMP) { e.x = v.getInt32(at, true); e.y = v.getInt32(at + 4, true); at += 8; }
      if (mask & HP) { e.hp = v.getUint16(at, true); at += 2; }
      if (mask & KIND) { e.kind = v.getUint16(at, true); at += 2; }
      all[which] = e;
    }
  } catch (e) {
    if (e instanceof RangeError) return null; // it ended too soon
    throw e;
  }
  if (at !== v.byteLength) return null;
  const seen = all.filter((e) => e);
  if (seen.length > MAX_VISIBLE) return null;
  return seen.sort((a, b) => a.id - b.id);
}

/**
 * Joins, steers and watches. It knows nothing about WebSockets: give it `send(buffer)`, pass what
 * arrives to `receive`, and call `tick` once per client tick.
 */
export class Session {
  constructor(send, onSnapshot = () => {}) {
    this.send = send;
    this.onSnapshot = onSnapshot;
    this.phase = "greeting"; // then "joining", then "playing"
    this.entity = 0;
    this.tickHz = 20;
    this.tickNo = 0;
    this.seq = 0;
    this.token = null;
    this.history = [];
    this.heard = 0;
    this.asked = -Infinity;
    /** Snapshots that couldn't be read, which a healthy connection never has. */
    this.refused = 0;
  }

  /** Sends `input` ({dx, dy, buttons}), or the next step of joining. Answers the input's number. */
  tick(now, input) {
    if (this.phase === "playing" && now > this.heard + LOST_MS) this.phase = "greeting";
    if (this.phase === "playing") {
      this.seq = (this.seq + 1) >>> 0;
      this.send(encodeMove(this.token, this.tickNo, { ...input, seq: this.seq }));
      return this.seq;
    }
    if (now >= this.asked + RETRY_MS) {
      this.asked = now;
      this.send(this.phase === "joining" ? encodeJoin(this.token) : encodeHello());
    }
    return null;
  }

  leave() {
    if (this.phase === "playing") this.send(encodeLeave(this.token));
    this.phase = "greeting";
  }

  receive(buffer, now) {
    const v = new DataView(buffer);
    if (v.byteLength === 0) return;
    const tag = v.getUint8(0);
    if (tag === 17 && v.byteLength === 9 && this.phase === "greeting") {
      this.token = new Uint8Array(buffer.slice(1, 9));
      this.phase = "joining";
      this.asked = -Infinity;
    } else if (tag === 18 && v.byteLength === 7 && this.phase === "joining") {
      this.entity = v.getUint32(1, true);
      this.tickHz = v.getUint16(5, true) || 20;
      this.phase = "playing";
      this.tickNo = 0;
      this.seq = 0;
      this.history = [];
      this.heard = now;
    } else if (tag === 19 && v.byteLength >= HEADER && this.phase === "playing") {
      const tick = v.getUint32(1, true);
      const base = v.getUint32(5, true);
      if (this.tickNo !== 0 && !newer(tick, this.tickNo)) return;
      const from = base === 0 ? { tick: 0, seen: [] } : this.history[base % HISTORY];
      const seen = from && from.tick === base ? applySnapshot(v, from.seen) : null;
      if (!seen) { this.refused++; return; }
      this.history[tick % HISTORY] = { tick, seen };
      this.tickNo = tick;
      this.heard = now;
      this.onSnapshot({ tick, lastSeq: v.getUint32(9, true), seen, now });
    }
  }
}
