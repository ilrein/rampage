// Run with `node --test web/tests/`.
import test from "node:test";
import assert from "node:assert/strict";
import { Session, applySnapshot, encodeHello, encodeMove, newer } from "../protocol.js";

const bytes = (...parts) => new DataView(Uint8Array.from(parts.flat()).buffer);
const u16 = (n) => [n & 255, (n >> 8) & 255];
const u32 = (n) => [...u16(n & 65535), ...u16((n >>> 16) & 65535)];
const header = (tick, base, seq, gone, count) => [19, u32(tick), u32(base), u32(seq), gone.length, count, gone].flat();
const fresh = (id, x, y, hp = 100, kind = 1) => [255, u32(id), u16(kind), u16(hp), u32(x), u32(y)].flat();

test("messages have the layout wire.blood reads", () => {
  assert.deepEqual([...new Uint8Array(encodeHello())], [1, 2, 0, ...Array(10).fill(0)]);
  const move = encodeMove(Uint8Array.of(1, 2, 3, 4, 5, 6, 7, 8), 258, { seq: 3, dx: -127, dy: 127, buttons: 1 });
  assert.deepEqual([...new Uint8Array(move)], [3, 1, 2, 3, 4, 5, 6, 7, 8, 2, 1, 0, 0, 3, 0, 0, 0, 129, 127, 1]);
});

test("a snapshot adds, changes and removes without touching its base", () => {
  const base = applySnapshot(bytes(header(1, 0, 0, [], 3), fresh(9, 5, 5), fresh(2, 10, 20), fresh(4, 7, -7)), []);
  assert.deepEqual(base.map((e) => e.id), [2, 4, 9]);
  assert.equal(base[1].y, -7);
  const before = structuredClone(base);
  const step = [0, 1 | 4, u16(-3), u16(4), u16(55)].flat(); // entity 2 steps and is hurt
  const jump = [2, 2 | 8, u32(100000), u32(-1), u16(6)].flat(); // entity 9 jumps and changes kind
  const next = applySnapshot(bytes(header(2, 1, 0, [1], 3), step, jump, fresh(3, 1, 1)), base);
  assert.deepEqual(next, [
    { id: 2, kind: 1, hp: 55, x: 7, y: 24 },
    { id: 3, kind: 1, hp: 100, x: 1, y: 1 },
    { id: 9, kind: 6, hp: 100, x: 100000, y: -1 },
  ]);
  assert.deepEqual(base, before);
});

test("damaged snapshots are refused", () => {
  const good = [...header(2, 1, 0, [0], 1), ...fresh(3, 1, 1)];
  const base = [{ id: 1, kind: 1, hp: 1, x: 0, y: 0 }];
  assert.ok(applySnapshot(bytes(good), base));
  for (let n = 0; n < good.length; n++) assert.equal(applySnapshot(bytes(good.slice(0, n)), base), null);
  assert.equal(applySnapshot(bytes(good, 0), base), null);
  assert.equal(applySnapshot(bytes(good), []), null); // removes someone we never saw
  assert.equal(applySnapshot(bytes(header(2, 1, 0, [0], 1), [0, 4, 1, 0]), base), null); // changes someone removed
});

test("numbers wrap", () => {
  assert.ok(newer(1, 0) && newer(0, 0xffffffff) && !newer(5, 5) && !newer(4, 5));
});

test("a session joins, ignores what is old or unreadable, and rejoins after silence", () => {
  const sent = [];
  const got = [];
  const s = new Session((b) => sent.push(new Uint8Array(b)[0]), (snap) => got.push(snap.tick));
  const still = { dx: 0, dy: 0, buttons: 0 };
  s.tick(0, still);
  s.tick(100, still); // too soon to ask again
  s.receive(bytes([17, 1, 2, 3, 4, 5, 6, 7, 8]).buffer, 110);
  s.tick(110, still);
  s.receive(bytes([18], u32(7), u16(20)).buffer, 120);
  assert.deepEqual([s.phase, s.entity, sent], ["playing", 7, [1, 2]]);
  s.receive(bytes(header(5, 0, 0, [], 1), fresh(7, 0, 0)).buffer, 130);
  s.receive(bytes(header(4, 0, 0, [], 0)).buffer, 131); // late
  s.receive(bytes(header(6, 3, 0, [], 0)).buffer, 132); // builds on one we never had
  s.receive(bytes(header(7, 5, 0, [], 0)).buffer, 133);
  assert.deepEqual([got, s.refused, s.tickNo], [[5, 7], 1, 7]);
  s.tick(3200, still);
  assert.equal(s.phase, "greeting");
});
