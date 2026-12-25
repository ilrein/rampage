// The arena's own messages, which travel as mail on lane 0. The layout is in
// examples/arena/game.blood, in the comment above ASK. Gold is a BigInt, as it has 64 bits there.

export const LANE_EVENTS = 0;

function message(what, size) {
  const v = new DataView(new ArrayBuffer(1 + size));
  v.setUint8(0, what);
  return v;
}
function aboutPlayer(what, id) {
  const v = message(what, 4);
  v.setUint32(1, id, true);
  return new Uint8Array(v.buffer);
}
function aboutNumber(what, n) {
  const v = message(what, 8);
  v.setBigUint64(1, n, true);
  return new Uint8Array(v.buffer);
}
export const encodeAsk = (id) => aboutPlayer(1, id);
export const encodeAccept = (id) => aboutPlayer(2, id);
export const encodeOffer = (gold) => aboutNumber(3, gold);
/** Agrees to exactly the table that `revision` names. */
export const encodeConfirm = (revision) => aboutNumber(4, revision);
export const encodeCancel = () => Uint8Array.of(5);

/** What a lane 0 message says, or null when it makes no sense. */
export function decodeEvent(body) {
  if (body.length === 0) return null;
  const v = new DataView(body.buffer, body.byteOffset, body.length);
  const what = v.getUint8(0);
  if (what === 5 && body.length === 9) return { what: "purse", gold: v.getBigUint64(1, true) };
  if (what === 6 && body.length === 9) return { what: "where", field: v.getUint32(1, true), fields: v.getUint32(5, true) };
  if (what === 2 && body.length === 31) {
    return {
      what: "table", other: v.getUint32(1, true), revision: v.getBigUint64(5, true),
      mine: v.getBigUint64(13, true), theirs: v.getBigUint64(21, true),
      iAgreed: v.getUint8(29) === 1, theyAgreed: v.getUint8(30) === 1,
    };
  }
  const about = { 1: "asked", 3: "done", 4: "off" }[what];
  return about && body.length === 5 ? { what: about, other: v.getUint32(1, true) } : null;
}
