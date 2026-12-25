// The arena in a browser: reads the keys, asks the server to move, and draws what it answers.
import { BYE, MAX_WHO, Session, encodeHello } from "./protocol.js";
import { LANE_EVENTS, decodeEvent, encodeAccept, encodeAsk, encodeCancel, encodeConfirm, encodeOffer } from "./trade.js";
import { LANE_SOCIAL, decodeSocial } from "./social.js";
import { Trail, Walker } from "./motion.js";

const PLAYER = 1, WOLF = 2, GOLD = 3, ATTACK = 1;
const FULL_HP = 100;
const ARMS_LENGTH = 5; // metres between two players who trade, as there
const REACH = 2; // metres, as in examples/arena/game.blood
const LANE_CHAT = 1;
const LONGEST_LINE = 200; // bytes, as in the arena
const VIEW = 40; // metres the server shows around a player
/** Metres of a field that lie in the next one too, as in examples/arena/fields.blood: the way across is
 * from 2.5 to 1 metre before a side, and whoever takes it comes in 2.5 metres from the other. */
const OVERLAP = 3.5;

const $ = (id) => document.getElementById(id);
const canvas = $("field");
const g = canvas.getContext("2d");

const trail = new Trail();
const walker = new Walker();
const flashes = new Map(); // entity id -> when it was last hurt
const facing = new Map(); // entity id -> angle
const sayings = new Map(); // entity id -> what they last said, and when
const labels = new Map(); // entity id -> what they are called, their guild, and when we heard
let askedNames = 0;
let me = null;
/** Which field of the row we are on, of how many, and its side in metres. */
let field = 1, fields = 1, side = 0;
/** The field we are on our way to. */
let nextField = 1;
/** When we set off to another server; 0 once we are there. */
let crossing = 0;
let ping = null;
const sentAt = new Map(); // input number -> when it was sent

// --- The connection ---------------------------------------------------------------------------

let socket = null;
let session = null;
let retry = 500;
let opened = 0;
let timer = 0;
let timerHz = 0;

/**
 * Who plays: null until they choose, then { guest: true } or { name, password }. A login is good for
 * one connection, so coming back needs the password again. It lives here only, never in storage.
 */
let who = null;

/** Asks the accounts service. Answers its JSON, or throws an Error with words for the player. */
async function ask(path, { name, password }) {
  let answer;
  try {
    answer = await fetch(path, {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, password }),
    });
  } catch { throw new Error("Can’t reach the server. Try again in a moment."); }
  const said = await answer.json().catch(() => ({}));
  if (answer.ok) return said;
  const words = typeof said.message === "string" ? said.message : "accounts aren’t available here, but you can play as a guest";
  // Being refused for these won't get better by trying again.
  throw Object.assign(new Error(`${words[0].toUpperCase()}${words.slice(1)}.`), { final: answer.status < 429 });
}

/** A secret that stands for this browser's character, so that it's still ours next time. */
function guest() {
  let id = null;
  try { id = localStorage.getItem("rampage-guest"); } catch { /* storage is blocked */ }
  if (!/^[0-9a-f]{32}$/.test(id ?? "")) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, "0")).join("");
    try { localStorage.setItem("rampage-guest", id); } catch { /* a new character every visit, then */ }
  }
  return id;
}
const guestId = guest();

/** Connects as `who`, and again whenever the connection drops. */
async function connect() {
  let hello = { guest: guestId };
  if (who.password) {
    try { hello = { grant: (await ask("/login", who)).grant }; } catch (e) {
      if (e.final) leaveArena(e.message); else again(e.message);
      return;
    }
  }
  const scheme = location.protocol === "https:" ? "wss:" : "ws:";
  const mine = new WebSocket(`${scheme}//${location.host}/ws`);
  socket = mine;
  mine.binaryType = "arraybuffer";
  session = new Session((message) => { if (mine.readyState === WebSocket.OPEN) mine.send(message); }, { snapshot: onSnapshot, mail: onMail, names: onNames, moved: onMoved });
  mine.onopen = () => { opened = performance.now(); trouble = ""; mine.send(encodeHello(hello)); };
  mine.onmessage = (e) => {
    session.receive(e.data, performance.now());
    if (session.phase === "playing") retry = 500;
  };
  mine.onclose = () => {
    opened = 0;
    if (session.phase !== "over") { session.phase = "over"; session.why = null; }
    // Coming back by ourselves would throw the other tab out, and it us, for ever.
    if (session.why !== BYE.ELSEWHERE) again("");
  };
}

/** What last went wrong while logging in again. */
let trouble = "";
function again(words) {
  trouble = words;
  setTimeout(connect, retry);
  retry = Math.min(retry * 2, 8000);
}

/** Back to the form. */
function leaveArena(words) {
  who = null;
  $("trouble").textContent = words;
}

async function enter(as, path) {
  if (who || $("login").disabled) return;
  $("trouble").textContent = "";
  if (path) {
    for (const b of $("door").querySelectorAll("button")) b.disabled = true;
    try { await ask(path, as); } catch (e) { $("trouble").textContent = e.message; return; } finally {
      for (const b of $("door").querySelectorAll("button")) b.disabled = false;
    }
  }
  who = as;
  me = null;
  crossing = 0;
  retry = 500;
  trouble = "";
  document.activeElement?.blur(); // so that keys walk
  connect();
}
const typed = () => ({ name: $("name").value.trim(), password: $("password").value });
$("door").addEventListener("submit", (e) => { e.preventDefault(); enter(typed()); });
$("signup").addEventListener("click", () => { if ($("door").reportValidity()) enter(typed(), "/signup"); });
$("guest").addEventListener("click", () => enter({ guest: true }));
$("again").addEventListener("click", () => { session.why = null; connect(); });

/** The game goes on at another server. Until it does, we keep looking at the last thing we saw. */
function onMoved() {
  if (!me) return;
  crossing = performance.now();
  nextField = field + (me.x / 1000 > side / 2 ? 1 : -1); // it will tell us for sure in a moment
}

/** Whether to show the game: while we play, and in the blink of an eye between two servers. */
const inside = (now) => me !== null && (session?.phase === "playing" || (session?.phase === "joining" && crossing > 0 && now - crossing < 3000));

function onNames(all) {
  const at = performance.now();
  for (const { id, name, tag } of all) labels.set(id, { name, tag, at });
}

/** Asks for the names we don't know, and now and then for the others, as guilds change. */
function askNames(now) {
  if (session?.phase !== "playing" || !trail.newest() || now - askedNames < 300) return;
  const ids = trail.newest().seen
    .filter((e) => e.kind === PLAYER && !(now - labels.get(e.id)?.at < 5000))
    .map((e) => e.id).slice(0, MAX_WHO);
  if (!ids.length) return;
  askedNames = now;
  session.who(ids);
}

function onSnapshot(snap) {
  if (crossing) {
    const before = trail.newest()?.seen ?? [], from = shift();
    crossing = 0;
    field = nextField;
    me = null;
    trail.clear();
    walker.clear();
    sentAt.clear();
    // The same people have other ids here, so we go by where they stand.
    const move = (from - shift()) * 1000;
    const ids = new Map();
    for (const e of snap.seen) {
      const far = (was) => Math.hypot(was.x + move - e.x, was.y - e.y);
      const was = before.filter((o) => o.kind === e.kind && far(o) < 1500).sort((a, b) => far(a) - far(b))[0];
      if (was) ids.set(e.id, was.id);
    }
    for (const map of [labels, flashes, facing, sayings]) {
      const old = new Map(map);
      map.clear();
      for (const [id, was] of ids) if (old.has(was)) map.set(id, old.get(was));
    }
    for (const l of labels.values()) l.at = -Infinity; // a guess, so ask
  }
  side = session.size / 1000;
  const mine = snap.seen.find((e) => e.id === session.entity);
  const before = new Map(trail.newest()?.seen.map((e) => [e.id, e]));
  for (const e of snap.seen) if (before.has(e.id) && e.hp < before.get(e.id).hp) flashes.set(e.id, snap.now);
  if (mine && me && me.id === mine.id && jumped(me, mine)) toast("You fell, and woke up somewhere else");
  trail.push(snap);
  me = mine ?? null;
  if (mine) walker.correct(mine, snap.lastSeq);
  if (sentAt.has(snap.lastSeq)) {
    const took = snap.now - sentAt.get(snap.lastSeq);
    ping = ping === null ? took : ping + (took - ping) * 0.1;
    for (const seq of sentAt.keys()) if (seq <= snap.lastSeq) sentAt.delete(seq);
  }
}

/** Farther than anyone runs between two snapshots, so they respawned. */
function jumped(a, b) { return Math.hypot(a.x - b.x, a.y - b.y) > 10_000; }

function step() {
  const now = performance.now();
  const hz = session?.tickHz ?? 20;
  if (timerHz !== hz) {
    clearInterval(timer);
    timerHz = hz;
    timer = setInterval(step, 1000 / timerHz);
  }
  const input = readInput();
  if (socket?.readyState === WebSocket.OPEN) {
    const seq = session.tick(now, input);
    if (session.phase === "over") socket.close();
    if (seq === 1) sentAt.clear(); // joined afresh
    if (seq !== null) { tapped = false; sentAt.set(seq, now); walker.tickMs = 1000 / session.tickHz; walker.size = session.size; walker.step(seq, input, now); }
  }
  askNames(now);
  showStatus(now);
}

// --- Chat -------------------------------------------------------------------------------------

function onMail(lane, body) {
  if (lane === LANE_EVENTS) return onEvent(decodeEvent(body));
  if (lane === LANE_SOCIAL) return onSocial(decodeSocial(body));
  if (lane !== LANE_CHAT || body.length < 5) return;
  const id = new DataView(body.buffer, body.byteOffset).getUint32(0, true);
  const text = new TextDecoder().decode(body.subarray(4));
  sayings.set(id, { text, at: performance.now() });
  addLine("", nameOf(id), text, id === session.entity);
}

function addLine(kind, from, text, mine = false) {
  const line = document.createElement("li");
  line.className = kind;
  if (from) {
    const who = document.createElement("b");
    who.textContent = from;
    if (mine) who.className = "you";
    line.append(who, " ");
  }
  line.append(text);
  $("log").append(line);
  while ($("log").children.length > 50) $("log").firstChild.remove();
  $("log").scrollTop = $("log").scrollHeight;
}

/** Who last whispered to us, for /r. */
let whisperer = "";
let guild = "";

function onSocial(m) {
  if (!m) return;
  if (m.kind === "badge") { guild = m.name; if (me) labels.delete(me.id); }
  if (m.kind === "whisper") { whisperer = m.name; addLine("whisper", `${m.name} whispers`, m.text); }
  if (m.kind === "whispered") addLine("whisper", `To ${m.name}`, m.text);
  if (m.kind === "guild") addLine("guild", `[Guild] ${m.name}`, m.text);
  if (m.kind === "notice") addLine("notice", "", m.text);
}

const nameOf = (id) => id === session.entity ? "You" : labels.get(id)?.name ?? `Player ${id}`;

$("say").addEventListener("submit", (e) => {
  e.preventDefault();
  if (session?.phase !== "playing") return; // between two servers: a moment later it works
  let words = $("words").value.trim();
  if (/^\/r(\s|$)/i.test(words)) {
    if (!whisperer) return toast("Nobody has whispered to you yet");
    words = `/w ${whisperer}${words.slice(2)}`;
  }
  const bytes = new TextEncoder().encode(words);
  if (bytes.length > LONGEST_LINE) return toast("That’s too long to shout");
  if (bytes.length) session.mail(LANE_CHAT, bytes);
  $("words").value = "";
  $("words").blur();
});
$("words").addEventListener("focus", () => held.clear());
$("words").addEventListener("keydown", (e) => {
  e.stopPropagation(); // letters are words here, not steps
  if (e.key === "Escape") $("words").blur();
});

// --- Gold and trading -------------------------------------------------------------------------

let purse = 0n;
/** Who asked us to trade and hasn't had an answer. */
let asker = null;
/** The newest table the server showed us, while a trade is open. */
let table = null;
/** When what they give last changed. */
let changedAt = 0;
/** After a change, Agree waits this long, so nobody can swap the goods under a moving finger. */
const LOOK_MS = 1000;

const send = (body) => session.mail(LANE_EVENTS, body);

function onEvent(e) {
  if (!e) return;
  if (e.what === "purse") purse = e.gold;
  if (e.what === "where") {
    fields = e.fields;
    if (crossing) nextField = e.field; else field = e.field;
  }
  // The first to ask stays on screen: another name must not slip under the button.
  if (e.what === "asked" && !table && !asker) {
    asker = { id: e.other, at: performance.now() };
    $("asker").textContent = `${nameOf(e.other)} wants to trade with you.`;
  }
  if (e.what === "table") {
    if (!table) { asker = null; held.clear(); $("amount").value = "0"; $("partner").textContent = `Trade with ${nameOf(e.other)}`; }
    if (!table || table.theirs !== e.theirs) changedAt = performance.now();
    table = e;
  }
  if (e.what === "off") {
    if (table) toast("The trade is off");
    if (table || asker?.id === e.other) endTrade();
  }
  if (e.what === "done") { toast("Traded"); endTrade(); }
}

function endTrade() {
  table = asker = null;
  if ($("table").contains(document.activeElement)) document.activeElement.blur();
}

/** The amount in the box, or null if it isn't one we could give. */
function typedOffer() {
  const words = $("amount").value;
  if (!/^[0-9]{1,19}$/.test(words)) return null;
  const n = BigInt(words);
  return n <= purse ? n : null;
}

function showTrade(now) {
  if (session?.phase !== "playing") table = asker = null;
  if (asker && now - asker.at > 15_000) asker = null;
  $("asked").hidden = asker === null;
  $("table").hidden = table === null;
  $("gold").textContent = purse;
  if (!table) return;
  const typed = typedOffer();
  $("theirs").textContent = table.theirs;
  $("offer").querySelector("button").disabled = typed === null || typed === table.mine;
  $("agree").disabled = table.iAgreed || typed !== table.mine || now - changedAt < LOOK_MS;
  $("deal").textContent = typed === null ? `You have ${purse} gold.`
    : typed !== table.mine ? `On the table from you: ${table.mine}. Press Offer to change it.`
    : table.iAgreed ? "Waiting for them to agree."
    : table.theyAgreed ? "They agree. Do you?"
    : "Both of you have to agree.";
}

canvas.addEventListener("pointerdown", (e) => {
  if (session?.phase !== "playing" || !me || table) return;
  const eye = walker.at(performance.now());
  const x = eye.x + (e.clientX - width / 2) / scale * 1000, y = eye.y + (e.clientY - height / 2) / scale * 1000;
  const far = (p) => Math.hypot(p.x - x, p.y - y);
  const hit = trail.at(performance.now(), session.tickHz)
    .filter((p) => p.kind === PLAYER && p.id !== session.entity && far(p) < 1500)
    .sort((a, b) => far(a) - far(b))[0];
  if (!hit) return;
  if (abroad(hit)) return toast(`${nameOf(hit.id)} is on the other server. Cross the light to trade`);
  if (Math.hypot(hit.x - eye.x, hit.y - eye.y) > ARMS_LENGTH * 1000) return toast(`Walk up to ${nameOf(hit.id)} to trade`);
  send(encodeAsk(hit.id));
  toast(`You asked ${nameOf(hit.id)} to trade`);
});
$("accept").addEventListener("click", () => { if (asker) send(encodeAccept(asker.id)); asker = null; });
$("ignore").addEventListener("click", () => { asker = null; });
$("offer").addEventListener("submit", (e) => {
  e.preventDefault();
  const n = typedOffer();
  if (table && n !== null) send(encodeOffer(n));
});
$("agree").addEventListener("click", () => { if (table) send(encodeConfirm(table.revision)); });
$("stop").addEventListener("click", () => send(encodeCancel()));
$("table").addEventListener("keydown", (e) => e.stopPropagation()); // typing isn't walking

// --- Input ------------------------------------------------------------------------------------

const held = new Set();
const stick = { x: 0, y: 0, finger: null };
let striking = false;
let tapped = false; // an attack shorter than a tick still counts
const KEYS = {
  KeyW: [0, -1], ArrowUp: [0, -1], KeyS: [0, 1], ArrowDown: [0, 1],
  KeyA: [-1, 0], ArrowLeft: [-1, 0], KeyD: [1, 0], ArrowRight: [1, 0],
};

function readInput() {
  let { x, y } = stick;
  for (const code of held) if (KEYS[code]) { x += KEYS[code][0]; y += KEYS[code][1]; }
  const len = Math.max(1, Math.hypot(x, y));
  const attack = tapped || striking || held.has("Space");
  return { dx: Math.round(x / len * 127), dy: Math.round(y / len * 127), buttons: attack ? ATTACK : 0 };
}

addEventListener("keydown", (e) => {
  if (e.ctrlKey || e.metaKey || e.altKey || !inside(performance.now())) return;
  if (e.code === "Enter" && !$("chat").hidden) { e.preventDefault(); $("words").focus(); return; }
  if (!KEYS[e.code] && e.code !== "Space") return;
  e.preventDefault();
  held.add(e.code);
  if (e.code === "Space") tapped = true;
  $("keys").classList.add("done");
});
addEventListener("keyup", (e) => held.delete(e.code));
addEventListener("blur", () => held.clear()); // the keyup may go to another window
addEventListener("pagehide", () => session?.leave());

function moveStick(e) {
  const r = $("stick").getBoundingClientRect();
  const x = (e.clientX - r.left - r.width / 2) / (r.width / 2);
  const y = (e.clientY - r.top - r.height / 2) / (r.height / 2);
  const len = Math.max(1, Math.hypot(x, y));
  stick.x = x / len;
  stick.y = y / len;
  $("stick").firstElementChild.style.transform = `translate(${stick.x * 44}px, ${stick.y * 44}px)`;
}
$("stick").addEventListener("pointerdown", (e) => {
  stick.finger = e.pointerId;
  $("stick").setPointerCapture(e.pointerId);
  moveStick(e);
});
$("stick").addEventListener("pointermove", (e) => { if (e.pointerId === stick.finger) moveStick(e); });
for (const end of ["pointerup", "pointercancel"]) {
  $("stick").addEventListener(end, () => {
    stick.x = stick.y = 0;
    stick.finger = null;
    $("stick").firstElementChild.style.transform = "";
  });
  $("strike").addEventListener(end, () => { striking = false; });
}
$("strike").addEventListener("pointerdown", (e) => { striking = tapped = true; $("strike").setPointerCapture(e.pointerId); });

// --- What surrounds the field -----------------------------------------------------------------

let toastTimer = 0;
function toast(text) {
  $("toast").textContent = text;
  $("toast").classList.add("on");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $("toast").classList.remove("on"), 2500);
}

const touch = matchMedia("(pointer: coarse)").matches;
if (touch) $("words").placeholder = "Say something";

function showStatus(now) {
  showTrade(now);
  const playing = inside(now);
  $("cover").hidden = playing;
  $("chat").hidden = !playing;
  $("again").hidden = who === null || session?.why !== BYE.ELSEWHERE;
  $("door").hidden = who !== null;
  $("status").hidden = who === null;
  $("vitals").hidden = $("line").hidden = !playing;
  $("keys").hidden = !playing || touch;
  $("stick").hidden = $("strike").hidden = !playing || !touch;
  if (!playing) {
    $("status").textContent = trouble ? `${trouble} Trying again…`
      : session === null ? "Joining the arena…"
      : session.why === BYE.ELSEWHERE ? "You’re playing in another tab."
      : session.why === BYE.FULL ? "The arena is full. Trying again…"
      : session.why === BYE.LATER ? "The game server isn’t answering. Trying again…"
      : !opened ? "Can’t reach the gateway. Trying again…"
      : now - opened > 3000 ? "The game server isn’t answering. Is it running?"
      : "Joining the arena…";
    return;
  }
  const hp = Math.min(me.hp / FULL_HP, 1);
  $("health").firstElementChild.style.transform = `scaleX(${hp})`;
  $("health").classList.toggle("low", hp <= 0.3);
  $("health").setAttribute("aria-valuenow", me.hp);
  $("hp").textContent = me.hp;
  $("guild").hidden = !guild;
  $("guild").textContent = guild;
  $("place").textContent = `${fields > 1 ? `Server ${field} of ${fields} · ` : ""}${Math.round(me.x / 1000 + shift())} m east, ${Math.round(me.y / 1000)} m south`;
  const others = trail.newest().seen.filter((e) => e.kind !== GOLD).length - 1;
  $("line").textContent = `${others} nearby${ping === null ? "" : ` · ${Math.round(ping)} ms`}`;
}

// --- Drawing ----------------------------------------------------------------------------------

let scale = 20; // pixels per metre
let width = 0, height = 0;

function resize() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  width = innerWidth;
  height = innerHeight;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
  g.setTransform(dpr, 0, 0, dpr, 0, 0);
  // The corners of the screen are as far as the server shows.
  scale = Math.hypot(width, height) / 2 / (VIEW - 2);
}
addEventListener("resize", resize);

/** The same pseudo-random number in 0..1 for the same cell, every time. */
function grain(x, y, salt) {
  let h = Math.imul(x, 374761393) ^ Math.imul(y, 668265263) ^ Math.imul(salt, 2147483647);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
}

/** How far east of the first field this one starts. Fields overlap, so that the way across is seamless. */
const shift = () => fields > 1 ? (field - 1) * (side - OVERLAP) : 0;

/** Whether `e` stands on another server's side of the light. */
const abroad = (e) => (field < fields && e.x > (side - 1) * 1000) || (field > 1 && e.x < 1000);

/** The border between two servers: a band of light. */
function drawBorders(x0, now) {
  for (let f = 1; f < fields; f++) {
    const left = (f * (side - OVERLAP) + 1 - x0) * scale, w = (OVERLAP - 2) * scale;
    if (left > width || left + w < 0) continue;
    const glow = g.createLinearGradient(left - w, 0, left + 2 * w, 0);
    glow.addColorStop(0, "#7cc8e600");
    glow.addColorStop(0.5, "#7cc8e666");
    glow.addColorStop(1, "#7cc8e600");
    g.fillStyle = glow;
    g.fillRect(left - w, 0, 3 * w, height);
    g.fillStyle = "#d6f1fb";
    for (let i = 0; i < 40; i++) { // sparks that rise
      const y = height - (now * (0.02 + grain(i, f, 5) * 0.05) + grain(i, f, 6) * height) % height;
      g.globalAlpha = 0.3 + 0.6 * grain(i, f, 7);
      g.fillRect(left + grain(i, f, 8) * w, y, 2, 6);
    }
    g.globalAlpha = 1;
  }
}

function drawGround(cx, cy) {
  const edge = side, east = side + (fields - 1) * (side - OVERLAP);
  const x0 = cx - width / 2 / scale, y0 = cy - height / 2 / scale;
  const x1 = cx + width / 2 / scale, y1 = cy + height / 2 / scale;
  g.fillStyle = "#23372f";
  g.fillRect(0, 0, width, height);
  const TILE = 5;
  const size = TILE * scale;
  const tiles = [];
  for (let ty = Math.floor(y0 / TILE); ty * TILE < y1; ty++) {
    for (let tx = Math.floor(x0 / TILE); tx * TILE < x1; tx++) {
      const px = (tx * TILE - x0) * scale, py = (ty * TILE - y0) * scale;
      const outside = tx < 0 || ty < 0 || tx * TILE >= east || ty * TILE >= edge; // beyond the world's edge
      if (outside || (tx + ty) % 2) {
        g.fillStyle = outside ? "#14211c" : "#263c33";
        g.fillRect(px, py, size + 1, size + 1);
      }
      if (!outside) tiles.push([tx, ty, px, py]);
    }
  }
  // What grows on a tile may stick out over the next, so it's drawn after all of them.
  for (const [tx, ty, px, py] of tiles) {
    const kind = grain(tx, ty, 1);
    const gx = px + grain(tx, ty, 2) * size, gy = py + grain(tx, ty, 3) * size;
    if (kind < 0.35) { // grass
      g.strokeStyle = "#3f6350";
      g.lineWidth = Math.max(1, scale * 0.08);
      g.beginPath();
      for (const lean of [-0.3, 0, 0.3]) { g.moveTo(gx, gy); g.lineTo(gx + lean * scale, gy - 0.5 * scale); }
      g.stroke();
    } else if (kind < 0.42) { // a stone
      g.fillStyle = "#4a5a52";
      g.beginPath();
      g.ellipse(gx, gy, (0.3 + kind) * scale, 0.35 * scale, kind * 40, 0, 7);
      g.fill();
    } else if (kind < 0.47) { // flowers
      g.fillStyle = kind < 0.445 ? "#d9a5b3" : "#d8cf9a";
      for (let i = 0; i < 3; i++) {
        g.beginPath();
        g.arc(gx + (grain(tx, ty, 10 + i) - 0.5) * scale * 1.4, gy + (grain(tx, ty, 20 + i) - 0.5) * scale * 1.4, 0.12 * scale, 0, 7);
        g.fill();
      }
    }
  }
}

function drawGold(e, x, y) {
  g.strokeStyle = "#7a5613";
  g.lineWidth = Math.max(1, scale * 0.06);
  for (const [dx, dy] of [[-0.28, 0.1], [0.26, 0.14], [0, -0.12]]) {
    g.fillStyle = "#ffd766";
    g.beginPath();
    g.ellipse(x + dx * scale, y + dy * scale, 0.3 * scale, 0.22 * scale, 0, 0, 7);
    g.fill();
    g.stroke();
  }
  g.font = "700 12px ui-rounded, system-ui, sans-serif";
  g.textAlign = "center";
  g.textBaseline = "bottom";
  g.fillStyle = "#ffd766";
  g.fillText(e.hp, x, y - 0.45 * scale);
}

function drawEntity(e, x, y, now) {
  const hurt = now - (flashes.get(e.id) ?? -Infinity) < 120;
  const mine = e.id === me.id;
  g.save();
  g.translate(x, y);
  g.scale(scale, scale); // one unit is a metre
  g.fillStyle = "#0004";
  g.beginPath();
  g.ellipse(0, 0.35, 0.75, 0.5, 0, 0, 7);
  g.fill();
  g.rotate(facing.get(e.id) ?? 0);
  if (e.kind === WOLF) {
    const fur = hurt ? "#fff" : "#8d97a0";
    g.fillStyle = fur;
    g.beginPath(); // tail, body, then head
    g.moveTo(-0.7, -0.12); g.lineTo(-1.35, 0); g.lineTo(-0.7, 0.12);
    g.fill();
    g.beginPath();
    g.ellipse(-0.05, 0, 0.8, 0.38, 0, 0, 7);
    g.fill();
    g.fillStyle = hurt ? "#fff" : "#b4bcc2";
    g.beginPath(); // ears back, snout forward
    g.moveTo(1.25, 0); g.lineTo(0.75, 0.3); g.lineTo(0.42, 0.38); g.lineTo(0.55, 0);
    g.lineTo(0.42, -0.38); g.lineTo(0.75, -0.3);
    g.fill();
  } else {
    g.fillStyle = hurt ? "#fff" : mine ? "#f4b942" : e.kind === PLAYER ? "#5fb6d9" : "#c48be0";
    g.strokeStyle = "#14211c";
    g.lineWidth = 0.1;
    g.beginPath(); // shoulders, with a nose that shows which way they face
    g.arc(0, 0, 0.6, 0.45, Math.PI * 2 - 0.45);
    g.lineTo(0.95, 0);
    g.closePath();
    g.fill();
    g.stroke();
  }
  g.restore();
  if (e.hp < FULL_HP) {
    const w = 1.5 * scale, top = y - 1.25 * scale;
    g.fillStyle = "#0009";
    g.fillRect(x - w / 2, top, w, 4);
    g.fillStyle = e.hp <= 30 ? "#e5533d" : "#f1ecd9";
    g.fillRect(x - w / 2, top, w * e.hp / FULL_HP, 4);
  }
}

/** What someone is called, and their guild below it. */
function drawLabel(id, x, y) {
  const label = labels.get(id);
  if (!label) return;
  g.textAlign = "center";
  g.textBaseline = "bottom";
  g.lineWidth = 3;
  g.lineJoin = "round";
  g.strokeStyle = "#14211ccc";
  const write = (text, font, color, top) => {
    g.font = font;
    g.strokeText(text, x, top);
    g.fillStyle = color;
    g.fillText(text, x, top);
  };
  let top = y - 1.4 * scale;
  if (label.tag) {
    write(`‹${label.tag}›`, "600 11px ui-rounded, system-ui, sans-serif", "#9fdc8c", top);
    top -= 13;
  }
  write(label.name, "700 13px ui-rounded, system-ui, sans-serif", id === me.id ? "#f4b942" : "#f1ecd9", top);
}

function drawSaying(id, x, y, now) {
  const said = sayings.get(id);
  if (!said) return;
  const left = 6000 - (now - said.at);
  if (left <= 0) { sayings.delete(id); return; }
  const text = said.text.length > 40 ? `${said.text.slice(0, 39)}…` : said.text;
  g.font = "600 14px ui-rounded, system-ui, sans-serif";
  const w = g.measureText(text).width + 20, top = y - 1.4 * scale - 62;
  g.globalAlpha = Math.min(1, left / 500);
  g.fillStyle = "#f1ecd9";
  g.beginPath();
  g.roundRect(x - w / 2, top, w, 26, 8);
  g.moveTo(x - 6, top + 26); g.lineTo(x, top + 33); g.lineTo(x + 6, top + 26);
  g.fill();
  g.fillStyle = "#14211c";
  g.textAlign = "center";
  g.textBaseline = "middle";
  g.fillText(text, x, top + 13.5);
  g.globalAlpha = 1;
}

function drawStrike(x, y, now) {
  const beat = (now % 300) / 300;
  g.strokeStyle = `rgba(244, 185, 66, ${0.9 - beat * 0.7})`;
  g.lineWidth = 3;
  g.beginPath();
  g.arc(x, y, (0.8 + (REACH - 0.8) * beat) * scale, 0, 7);
  g.stroke();
}

function turn(id, dx, dy) {
  if (Math.hypot(dx, dy) < 1) return; // under a millimetre is standing still
  const want = Math.atan2(dy, dx);
  const from = facing.get(id) ?? want;
  const gap = Math.atan2(Math.sin(want - from), Math.cos(want - from));
  facing.set(id, from + gap * 0.25);
}

function draw() {
  requestAnimationFrame(draw);
  if (!trail.newest() || !me || !session) return;
  const now = performance.now();
  const eye = walker.at(now);
  const cx = eye.x / 1000, cy = eye.y / 1000;
  drawGround(cx + shift(), cy);
  drawBorders(cx + shift() - width / 2 / scale, now);
  const place = (e) => [(e.x / 1000 - cx) * scale + width / 2, (e.y / 1000 - cy) * scale + height / 2];
  const everyone = trail.at(now, session.tickHz);
  const shown = new Set();
  for (const e of everyone) if (e.kind === GOLD) drawGold(e, ...place(e)); // it lies under everyone's feet
  for (const e of everyone.sort((a, b) => a.y - b.y)) {
    shown.add(e.id);
    if (e.kind === GOLD) continue;
    if (e.id === me.id) continue;
    turn(e.id, e.vx, e.vy);
    drawEntity(e, ...place(e), now);
  }
  const input = readInput();
  turn(me.id, input.dx, input.dy);
  if (input.buttons & ATTACK) drawStrike(width / 2, height / 2, now);
  drawEntity({ ...me, x: eye.x, y: eye.y }, width / 2, height / 2, now);
  for (const e of everyone) if (e.id !== me.id && e.kind === PLAYER) drawLabel(e.id, ...place(e));
  drawLabel(me.id, width / 2, height / 2);
  for (const e of everyone) if (e.id !== me.id) drawSaying(e.id, ...place(e), now); // above every body
  drawSaying(me.id, width / 2, height / 2, now);
  for (const map of [facing, flashes, sayings, labels]) for (const id of map.keys()) if (!shown.has(id) && id !== me.id) map.delete(id);
}

resize();
step();
draw();
