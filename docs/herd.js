// Little players, seen from above, who run in and stand together as a word. A wolf scares them off.

const COLORS = ["#fff3e6", "#ffb0aa", "#4d0716", "#ffc53d"];
const SHARES = [0.62, 0.83, 0.93, 1]; // how many are of each colour, added up
const TURNS = 32; // directions a figure can face
const LIGHT = [0.94, 0.62]; // where shadows fall, per unit of height

/** The same numbers every time, so that the picture is always the same one. */
export function dice(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function sheet(w, h) {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w);
  c.height = Math.ceil(h);
  return c;
}

/** Every colour of player in every direction, drawn once. `r` is in device pixels. */
export function drawFigures(r, colors = COLORS) {
  const cell = Math.ceil(r * 3.4), all = sheet(cell * TURNS, cell * colors.length), g = all.getContext("2d");
  colors.forEach((color, row) => {
    for (let i = 0; i < TURNS; i++) {
      g.save();
      g.translate((i + 0.5) * cell, (row + 0.5) * cell);
      g.beginPath();
      g.rotate(i / TURNS * Math.PI * 2);
      g.arc(0, 0, r, 0.5, Math.PI * 2 - 0.5); // shoulders, and a nose that shows the way
      g.lineTo(r * 1.5, 0);
      g.closePath();
      g.fillStyle = color;
      g.fill();
      g.clip();
      g.rotate(-i / TURNS * Math.PI * 2);
      g.fillStyle = "#4a03132e"; // the side away from the sun
      g.beginPath();
      g.arc(0, 0, r * 2, 0, 7);
      g.arc(-r * 0.4, -r * 0.34, r * 1.08, 0, 7, true);
      g.fill();
      g.restore();
    }
  });
  return { all, cell };
}

function drawShadow(r) {
  const w = Math.ceil(r * 6), c = sheet(w, w), g = c.getContext("2d");
  g.strokeStyle = "#4a0313";
  g.lineCap = "round";
  g.lineWidth = r * 1.8;
  g.beginPath();
  g.moveTo(r * 1.2, r * 1.2);
  g.lineTo(r * (1.2 + LIGHT[0] * 2.4), r * (1.2 + LIGHT[1] * 2.4));
  g.stroke();
  return c;
}

export function drawWolf(g, x, y, angle, size) {
  for (const shadow of [true, false]) {
    g.save();
    g.translate(x + (shadow ? size * 0.5 : 0), y + (shadow ? size * 0.36 : 0));
    g.rotate(angle);
    g.scale(size, size);
    g.fillStyle = shadow ? "#4a031388" : "#2b0a11";
    g.beginPath(); // tail
    g.moveTo(-0.7, -0.16); g.quadraticCurveTo(-1.3, -0.24, -1.7, 0.06); g.quadraticCurveTo(-1.2, 0.2, -0.7, 0.16);
    g.fill();
    g.beginPath(); // body
    g.ellipse(-0.05, 0, 0.92, 0.42, 0, 0, 7);
    g.fill();
    if (!shadow) g.fillStyle = "#571b28";
    g.beginPath(); // ears back, snout forward
    g.moveTo(1.42, 0); g.lineTo(0.86, 0.3); g.lineTo(0.4, 0.5); g.lineTo(0.55, 0);
    g.lineTo(0.4, -0.5); g.lineTo(0.86, -0.3);
    g.fill();
    if (!shadow) {
      g.fillStyle = "#ffc53d";
      g.beginPath(); g.arc(0.86, 0.13, 0.055, 0, 7); g.arc(0.86, -0.13, 0.055, 0, 7); g.fill();
    }
    g.restore();
  }
}

/** A red meadow in low sun. `keep` answers whether a spot is free for something to grow. */
export function drawMeadow(g, w, h, unit, seed = 5, keep = () => true) {
  const roll = dice(seed);
  const light = g.createLinearGradient(0, 0, w, h);
  light.addColorStop(0, "#e92f3f");
  light.addColorStop(0.55, "#c9162f");
  light.addColorStop(1, "#a00c28");
  g.fillStyle = light;
  g.fillRect(0, 0, w, h);
  const tile = unit * 9;
  g.fillStyle = "#ffffff0b";
  for (let y = 0, j = 0; y < h; y += tile, j++) for (let x = (j % 2) * tile; x < w; x += tile * 2) g.fillRect(x, y, tile, tile);
  const count = w * h / (unit * unit) / 28;
  for (let i = 0; i < count; i++) {
    const x = roll() * w, y = roll() * h, kind = roll(), s = unit * (0.6 + roll() * 0.6);
    if (!keep(x, y)) { roll(); continue; }
    if (kind < 0.82) { // grass
      g.strokeStyle = kind < 0.5 ? "#ff7d7a99" : "#8c0a24aa";
      g.lineWidth = Math.max(1, unit * 0.13);
      g.beginPath();
      for (const lean of [-0.5, 0, 0.5]) { g.moveTo(x, y); g.lineTo(x + lean * s, y - s * 0.9); }
      g.stroke();
    } else if (kind < 0.965) { // flowers
      g.fillStyle = kind < 0.87 ? "#fff6dc" : kind < 0.93 ? "#ffb9b3" : "#ffb9b3";
      for (let k = 0; k < 3; k++) {
        g.beginPath();
        g.arc(x + (k - 1) * s * 0.7, y + Math.sin(i + k * 2) * s * 0.6, unit * 0.17, 0, 7);
        g.fill();
      }
      roll();
    } else { // a stone
      const lean = roll() * 3;
      g.fillStyle = "#4a031366";
      g.beginPath(); g.ellipse(x + s * 0.4, y + s * 0.3, s * 0.75, s * 0.5, lean, 0, 7); g.fill();
      g.fillStyle = "#f0a09b";
      g.beginPath(); g.ellipse(x, y, s * 0.7, s * 0.45, lean, 0, 7); g.fill();
    }
  }
}

/** Spots inside the letters of `lines`, as evenly spread as `count` allows. */
function spots(lines, box, count, font, roll) {
  const q = 2, c = sheet(box.w / q, box.h / q), g = c.getContext("2d", { willReadFrequently: true });
  g.letterSpacing = "3px"; // where it is supported
  g.font = `900 100px ${font}`;
  const wide = Math.max(...lines.map((l) => g.measureText(l).width));
  const size = Math.min(c.width / wide * 100, c.height / lines.length / 0.76);
  g.letterSpacing = `${size * 0.03}px`;
  g.font = `900 ${size}px ${font}`;
  g.textAlign = "center";
  g.textBaseline = "alphabetic";
  const line = size * 0.8, top = (c.height - line * lines.length) / 2;
  lines.forEach((l, i) => g.fillText(l, c.width / 2, top + line * (i + 1) - size * 0.05));
  const ink = g.getImageData(0, 0, c.width, c.height).data;
  const at = (gap) => {
    const found = [];
    for (let y = gap / 2, row = 0; y < c.height; y += gap * 0.866, row++) {
      for (let x = (row % 2) * gap / 2; x < c.width; x += gap) {
        if (ink[((y | 0) * c.width + (x | 0)) * 4 + 3] > 127) found.push([x, y]);
      }
    }
    return found;
  };
  let low = 0.5, high = 60; // the widest gap that still gives everyone a place
  for (let i = 0; i < 18; i++) {
    const mid = (low + high) / 2;
    if (at(mid).length >= count) low = mid; else high = mid;
  }
  const found = at(low);
  for (let i = found.length - 1; i > 0; i--) { const j = roll() * (i + 1) | 0; [found[i], found[j]] = [found[j], found[i]]; }
  return {
    gap: low * q,
    list: found.slice(0, count).map(([x, y]) => [box.x + x * q + (roll() - 0.5) * low * q * 0.3, box.y + y * q + (roll() - 0.5) * low * q * 0.3]),
  };
}

export class Herd {
  /** `lines` and `box` are functions of the size: the words, and where they go. */
  constructor(canvas, { lines, box, count, font = "Gabarito", chased = true, seed = 11 }) {
    Object.assign(this, { canvas, lines, box, count, font, chased, seed });
    this.g = canvas.getContext("2d");
    this.wolves = [];
    this.guest = null; // the wolf that visitors steer
  }

  /** Lays everything out for a size in CSS pixels. `settled` puts everyone in place at once. */
  layout(w, h, dpr, settled) {
    const roll = dice(this.seed);
    Object.assign(this, { w, h, dpr });
    this.canvas.width = Math.round(w * dpr);
    this.canvas.height = Math.round(h * dpr);
    const n = this.n = this.count(w, h);
    const { gap, list } = spots(this.lines(w, h), this.box(w, h), n, this.font, roll);
    this.r = gap * 0.43;
    this.unit = Math.max(9, Math.min(15, w / 90));
    this.wolfSize = Math.max(this.r * 4, 15);
    this.figures = drawFigures(this.r * dpr);
    this.shadow = drawShadow(this.r * dpr);
    this.ground = sheet(this.canvas.width, this.canvas.height);
    const gg = this.ground.getContext("2d");
    gg.scale(dpr, dpr);
    drawMeadow(gg, w, h, this.unit, this.seed);
    for (const k of ["tx", "ty", "x", "y", "vx", "vy", "face", "pace"]) this[k] = new Float32Array(n);
    this.color = new Uint8Array(n);
    // Whoever stands lower is drawn later, over the shadows of those above.
    list.sort((a, b) => a[1] - b[1]);
    const run = Math.max(w, 500);
    this.speed = run / 1.7;
    list.forEach(([x, y], i) => {
      this.tx[i] = x;
      this.ty[i] = y;
      this.pace[i] = 0.75 + roll() * 0.5;
      const lag = roll();
      this.x[i] = settled ? x : x - run * (0.95 + lag * 0.7);
      this.y[i] = settled ? y : y + (roll() - 0.5) * h * 0.5;
      this.vx[i] = this.vy[i] = 0;
      this.face[i] = settled ? (roll() - 0.5) * 0.9 : 0;
      const c = roll();
      this.color[i] = SHARES.findIndex((s) => c < s);
    });
    this.wolves = [];
    if (!settled && this.chased) {
      for (let i = 0; i < 5; i++) {
        this.wolves.push({ x: -run * (1.02 + i * 0.09), y: h * (0.2 + 0.15 * i), vx: this.speed * 1.02, vy: 0, angle: 0, weave: i * 1.7 });
      }
    }
    this.time = 0;
    this.calm = settled;
  }

  /** Where the visitor's wolf wants to go, or null to send it away. */
  lure(x, y) {
    if (x === null) { if (this.guest) this.guest.goal = null; return; }
    if (!this.guest) {
      const left = x < this.w / 2;
      this.guest = { x: left ? -40 : this.w + 40, y, vx: 0, vy: 0, angle: left ? 0 : Math.PI };
    }
    this.guest.goal = [x, y];
    this.calm = false;
  }

  step(dt) {
    this.time += dt;
    const { x, y, vx, vy, tx, ty, face, pace, n, w, h, speed } = this;
    for (const wolf of this.wolves) {
      wolf.vy = Math.sin(this.time * 2.2 + wolf.weave) * h * 0.13;
      wolf.x += wolf.vx * dt;
      wolf.y += wolf.vy * dt;
      wolf.angle = Math.atan2(wolf.vy, wolf.vx);
    }
    this.wolves = this.wolves.filter((o) => o.x < w + 80);
    const guest = this.guest;
    if (guest) {
      const [gx, gy] = guest.goal ?? [guest.x < w / 2 ? -90 : w + 90, guest.y];
      const dx = gx - guest.x, dy = gy - guest.y, far = Math.hypot(dx, dy);
      const top = Math.min(far * 5, Math.max(500, w * 0.75)), ease = 1 - Math.exp(-dt * 9);
      if (far > 1) { guest.vx += (dx / far * top - guest.vx) * ease; guest.vy += (dy / far * top - guest.vy) * ease; }
      guest.x += guest.vx * dt;
      guest.y += guest.vy * dt;
      if (Math.hypot(guest.vx, guest.vy) > 12) guest.angle = turned(guest.angle, Math.atan2(guest.vy, guest.vx), 1 - Math.exp(-dt * 12));
      if (!guest.goal && (guest.x < -80 || guest.x > w + 80)) this.guest = null;
    }
    const fears = this.guest ? [...this.wolves, this.guest] : this.wolves;
    const reach = Math.max(46, Math.min(w, h) * 0.13), grip = 1 - Math.exp(-dt * 7), slow = 1 - Math.exp(-dt * 10);
    let moving = 0;
    for (let i = 0; i < n; i++) {
      let dx = tx[i] - x[i], dy = ty[i] - y[i];
      const far = Math.hypot(dx, dy);
      const top = Math.min(speed * pace[i], far * 4.5);
      let wx = far > 0.05 ? dx / far * top : 0, wy = far > 0.05 ? dy / far * top : 0;
      for (const o of fears) {
        dx = x[i] - o.x; dy = y[i] - o.y;
        const d = Math.hypot(dx, dy);
        if (d < reach && d > 0.01) {
          const push = (1 - d / reach) * speed * 1.5 * pace[i];
          wx = wx * 0.3 + dx / d * push;
          wy = wy * 0.3 + dy / d * push;
        }
      }
      vx[i] += (wx - vx[i]) * grip;
      vy[i] += (wy - vy[i]) * grip;
      x[i] += vx[i] * dt;
      y[i] += vy[i] * dt;
      const fast = Math.hypot(vx[i], vy[i]);
      if (fast > 14) face[i] = turned(face[i], Math.atan2(vy[i], vx[i]), slow);
      if (fast > 0.6) moving++;
    }
    this.calm = !moving && !this.wolves.length && !(guest && Math.hypot(guest.vx, guest.vy) > 1);
  }

  draw() {
    const { g, dpr, x, y, vx, vy, face, color, n, r, shadow, figures: { all, cell } } = this;
    const right = this.canvas.width + cell, bottom = this.canvas.height + cell;
    g.drawImage(this.ground, 0, 0);
    g.globalAlpha = 0.34;
    const off = r * dpr * 1.2;
    for (let i = 0; i < n; i++) {
      const px = x[i] * dpr;
      if (px > -cell * 3 && px < right) g.drawImage(shadow, px - off, y[i] * dpr - off);
    }
    g.globalAlpha = 1;
    for (let i = 0; i < n; i++) {
      const px = x[i] * dpr, py = y[i] * dpr;
      if (px < -cell || px > right || py < -cell || py > bottom) continue;
      const turn = ((Math.round(face[i] / (Math.PI * 2) * TURNS) % TURNS) + TURNS) % TURNS;
      const hop = Math.min(1, Math.hypot(vx[i], vy[i]) / 160) * Math.abs(Math.sin(this.time * 13 + i)) * r * dpr * 0.7;
      g.drawImage(all, turn * cell, color[i] * cell, cell, cell, px - cell / 2, py - cell / 2 - hop, cell, cell);
    }
    g.save();
    g.scale(dpr, dpr);
    for (const o of this.guest ? [...this.wolves, this.guest] : this.wolves) drawWolf(g, o.x, o.y, o.angle, this.wolfSize);
    g.restore();
  }
}

function turned(from, to, by) {
  return from + Math.atan2(Math.sin(to - from), Math.cos(to - from)) * by;
}

/** Keeps a herd running on the page: only while it is on screen, and only while something moves. */
export function live(canvas, options) {
  const herd = new Herd(canvas, options);
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let seen = false, running = false, last = 0, size = "", away = 0;
  const frame = (now) => {
    if (!seen || herd.calm) { running = false; return; }
    herd.step(Math.min(0.033, (now - last) / 1000));
    last = now;
    herd.draw();
    requestAnimationFrame(frame);
  };
  const wake = () => {
    if (running || !seen || still.matches) return;
    running = true;
    last = performance.now();
    requestAnimationFrame(frame);
  };
  const fit = () => {
    const w = canvas.clientWidth, h = canvas.clientHeight;
    if (!w || !h || size === `${w} ${h}`) return;
    herd.layout(w, h, Math.min(devicePixelRatio || 1, 2), size !== "" || still.matches);
    size = `${w} ${h}`;
    herd.draw();
    wake();
  };
  fit();
  new ResizeObserver(fit).observe(canvas);
  new IntersectionObserver(([e]) => { seen = e.isIntersecting; wake(); }, { threshold: 0.15 }).observe(canvas);
  const host = canvas.parentElement;
  const point = (e) => {
    if (still.matches) return;
    const box = canvas.getBoundingClientRect();
    herd.lure(e.clientX - box.left, e.clientY - box.top);
    clearTimeout(away);
    if (e.pointerType !== "mouse") away = setTimeout(() => herd.lure(null), 900); // a tap calls it for a moment
    wake();
  };
  host.addEventListener("pointermove", point);
  host.addEventListener("pointerdown", point);
  host.addEventListener("pointerleave", (e) => { if (e.pointerType === "mouse") { herd.lure(null); wake(); } });
  return herd;
}
