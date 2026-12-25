// Whispers, guild chat and notices, which arrive as mail on lane 2. The layout is in social/items.blood,
// above LANE_SOCIAL. The other way round, players type commands into the chat.

export const LANE_SOCIAL = 2;
const KINDS = { 1: "whisper", 2: "whispered", 3: "guild", 4: "notice", 5: "badge" };

/** What a lane 2 message says, or null when it makes no sense. For a badge, `name` is the guild. */
export function decodeSocial(body) {
  const kind = KINDS[body[0]];
  if (!kind || body.length < 2 + body[1]) return null;
  const text = new TextDecoder();
  return { kind, name: text.decode(body.subarray(2, 2 + body[1])), text: text.decode(body.subarray(2 + body[1])) };
}
