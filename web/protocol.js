// The browser's side of Rampage's messages, protocol 4. It mirrors rampage/wire.blood,
// rampage/snapshot.blood and rampage/client.blood: change them together. The gateway logs us in and
// does the encryption. One WebSocket message holds one message. Snapshots can go missing; mail can't.

const HISTORY = 32;
const MAX_VISIBLE = 200;
const HEADER = 15;
const NEW = 255;
const STEP = 1, JUMP = 2, HP = 4, KIND = 8;
const LOST_MS = 10_000;
const MSG_MOVE = 3, MSG_LEAVE = 4, MSG_MAIL = 5, MSG_WHO = 6;
const MSG_WELCOME = 18, MSG_SNAPSHOT = 19, MSG_BYE = 20, MSG_MOVED = 21, MSG_NAMES = 22;
/** How many entities one question may be about. */
export const MAX_WHO = 40;
/** Why the server said goodbye. */
export const BYE = { LEFT: 0, ELSEWHERE: 1, LATER: 2, FULL: 3 };

export function encodeMove(ack, input) {
  const v = new DataView(new ArrayBuffer(12));
  v.setUint8(0, MSG_MOVE);
  v.setUint32(1, ack, true);
  v.setUint32(5, input.seq, true);
  v.setInt8(9, input.dx);
  v.setInt8(10, input.dy);
  v.setUint8(11, input.buttons);
  return v.buffer;
}

const fromHex = (hex) => Uint8Array.from(hex.match(/../g) ?? [], (h) => parseInt(h, 16));

/** The first message on every connection says who we are: a login's grant, or a guest's secret. */
export function encodeHello({ grant, guest }) {
  const body = fromHex(grant ?? guest);
  const b = new Uint8Array(1 + body.length);
  b[0] = grant ? 1 : 2;
  b.set(body, 1);
  return b.buffer;
}

export function encodeMail(lane, body) {
  const b = new Uint8Array(2 + body.length);
  b.set([MSG_MAIL, lane]);
  b.set(body, 2);
  return b.buffer;
}

/** Asks what entities are called. The answer may get lost, so ask again. */
export function encodeWho(ids) {
  const v = new DataView(new ArrayBuffer(1 + ids.length * 4));
  v.setUint8(0, MSG_WHO);
  ids.forEach((id, i) => v.setUint32(1 + i * 4, id, true));
  return v.buffer;
}

/** The answer: [{ id, name, tag }], where a tag is a guild, or "". What is damaged ends the list. */
export function decodeNames(buffer) {
  const v = new DataView(buffer), all = [];
  let at = 1;
  const word = () => {
    const from = at + 1, end = from + v.getUint8(at);
    if (end > v.byteLength) throw new RangeError("it ended too soon");
    at = end;
    return new TextDecoder().decode(new Uint8Array(buffer, from, end - from));
  };
  try {
    while (at < v.byteLength) {
      const id = v.getUint32(at, true);
      at += 4;
      const name = word(), tag = word();
      all.push({ id, name, tag });
    }
  } catch (e) { if (!(e instanceof RangeError)) throw e; }
  return all;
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
  if (v.byteLength < HEADER || v.getUint8(0) !== MSG_SNAPSHOT) return null;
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
 * Steers and watches, for as long as one WebSocket lasts. It knows nothing about WebSockets: give it
 * `send(buffer)`, pass what arrives to `receive`, and call `tick` once per client tick.
 * `on.snapshot({tick, lastSeq, seen, now})`, `on.mail(lane, bytes)`, `on.names(list)` and `on.moved()`
 * tell what happened.
 */
export class Session {
  constructor(send, on = {}) {
    this.send = send;
    this.on = on;
    /** One of BYE once `phase` is "over". */
    this.why = null;
    /** Snapshots that couldn't be read. A few follow a slow line; a healthy one has none. */
    this.refused = 0;
    this.restart();
  }

  restart() {
    this.phase = "joining"; // then "playing", then "over"
    this.entity = 0;
    this.tickHz = 20;
    this.size = 0;
    this.tickNo = 0;
    this.seq = 0;
    this.history = [];
    this.heard = 0;
  }

  /** Sends `input` ({dx, dy, buttons}). Answers its number, or null when not playing. */
  tick(now, input) {
    if (this.phase === "playing" && now > this.heard + LOST_MS) { this.phase = "over"; this.why = BYE.LATER; }
    if (this.phase !== "playing") return null;
    this.seq = (this.seq + 1) >>> 0;
    this.send(encodeMove(this.tickNo, { ...input, seq: this.seq }));
    return this.seq;
  }

  mail(lane, body) { if (this.phase === "playing") this.send(encodeMail(lane, body)); }

  who(ids) { if (this.phase === "playing") this.send(encodeWho(ids.slice(0, MAX_WHO))); }

  leave() {
    if (this.phase === "playing") this.send(Uint8Array.of(MSG_LEAVE).buffer);
    this.phase = "over";
    this.why = BYE.LEFT;
  }

  receive(buffer, now) {
    const v = new DataView(buffer);
    if (v.byteLength === 0 || this.phase === "over") return;
    this.heard = now;
    const tag = v.getUint8(0);
    if (tag === MSG_WELCOME && v.byteLength === 11) {
      // It comes again every few seconds, because the server slows down when it's overloaded.
      this.entity = v.getUint32(1, true);
      this.tickHz = v.getUint16(5, true) || 20;
      this.size = v.getInt32(7, true);
      this.phase = "playing";
    } else if (tag === MSG_SNAPSHOT && v.byteLength >= HEADER && this.phase === "playing") {
      const tick = v.getUint32(1, true);
      const base = v.getUint32(5, true);
      if (this.tickNo !== 0 && !newer(tick, this.tickNo)) return;
      const from = base === 0 ? { tick: 0, seen: [] } : this.history[base % HISTORY];
      const seen = from && from.tick === base ? applySnapshot(v, from.seen) : null;
      if (!seen) { this.refused++; return; }
      this.history[tick % HISTORY] = { tick, seen };
      this.tickNo = tick;
      this.on.snapshot?.({ tick, lastSeq: v.getUint32(9, true), seen, now });
    } else if (tag === MSG_MAIL && v.byteLength >= 2) {
      this.on.mail?.(v.getUint8(1), new Uint8Array(buffer, 2));
    } else if (tag === MSG_NAMES) {
      this.on.names?.(decodeNames(buffer));
    } else if (tag === MSG_BYE && v.byteLength === 2) {
      this.phase = "over";
      this.why = v.getUint8(1);
    } else if (tag === MSG_MOVED) {
      this.restart(); // the gateway is logging us in at another server
      this.on.moved?.();
    }
  }
}
