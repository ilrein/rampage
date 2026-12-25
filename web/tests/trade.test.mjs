import test from "node:test";
import assert from "node:assert/strict";
import { decodeEvent, encodeAsk, encodeCancel, encodeConfirm, encodeOffer } from "../trade.js";

test("trading messages have the layout the arena reads", () => {
  assert.deepEqual([...encodeAsk(258)], [1, 2, 1, 0, 0]);
  assert.deepEqual([...encodeOffer(300n)], [3, 44, 1, 0, 0, 0, 0, 0, 0]);
  assert.deepEqual([...encodeConfirm(2n ** 64n - 1n)], [4, ...Array(8).fill(255)]);
  assert.deepEqual([...encodeCancel()], [5]);
});

test("a table is read whole or not at all", () => {
  const b = new Uint8Array(2 + 31); // it sits inside a longer message, as mail does
  b[2] = 2; b[3] = 7; b[7] = 9; b[15] = 5; b[23] = 6; b[32] = 1;
  assert.deepEqual(decodeEvent(b.subarray(2)), {
    what: "table", other: 7, revision: 9n, mine: 5n, theirs: 6n, iAgreed: false, theyAgreed: true,
  });
  assert.equal(decodeEvent(b.subarray(2, 32)), null);
  assert.equal(decodeEvent(new Uint8Array(0)), null);
  assert.equal(decodeEvent(Uint8Array.of(9, 0, 0, 0, 0)), null);
  assert.deepEqual(decodeEvent(Uint8Array.of(4, 1, 0, 0, 0)), { what: "off", other: 1 });
});
