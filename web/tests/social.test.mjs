import test from "node:test";
import assert from "node:assert/strict";
import { decodeSocial } from "../social.js";
import { decodeNames, encodeWho } from "../protocol.js";

const bytes = (...parts) => Uint8Array.from(parts.flatMap((p) => typeof p === "string" ? [...new TextEncoder().encode(p)] : p));

test("whispers, notices and badges are read, nonsense isn't", () => {
  assert.deepEqual(decodeSocial(bytes(1, 3, "Ann", "hi there")), { kind: "whisper", name: "Ann", text: "hi there" });
  assert.deepEqual(decodeSocial(bytes(4, 0, "Declined.")), { kind: "notice", name: "", text: "Declined." });
  assert.deepEqual(decodeSocial(bytes(5, 4, "Owls")), { kind: "badge", name: "Owls", text: "" });
  assert.equal(decodeSocial(bytes(1, 9, "Ann")), null);
  assert.equal(decodeSocial(bytes(77, 0)), null);
  assert.equal(decodeSocial(new Uint8Array(0)), null);
});

test("names come with a guild or without, and a cut-off one is left out", () => {
  const all = bytes(22, [1, 0, 0, 0], 3, "Ann", 4, "Owls", [2, 1, 0, 0], 3, "Bob", 0);
  assert.deepEqual(decodeNames(all.buffer), [{ id: 1, name: "Ann", tag: "Owls" }, { id: 258, name: "Bob", tag: "" }]);
  assert.deepEqual(decodeNames(all.slice(0, 16).buffer), [{ id: 1, name: "Ann", tag: "Owls" }]);
  assert.deepEqual([...new Uint8Array(encodeWho([258]))], [6, 2, 1, 0, 0]);
});
