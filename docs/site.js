import { live, dice, drawFigures } from "./herd.js";

const $ = (id) => document.getElementById(id);

// --- The words made of players ------------------------------------------------------------------

const narrow = (w) => w < 700;
document.fonts.load("900 100px Gabarito", "RAMPAGE").finally(() => {
  live($("herd"), {
    lines: (w) => narrow(w) ? ["RAM", "PAGE"] : ["RAMPAGE"],
    box: (w, h) => {
      const top = 76, bottom = $("pitch").offsetHeight + 28, gutter = narrow(w) ? 20 : Math.max(24, w * 0.05);
      return { x: gutter, y: top, w: w - gutter * 2, h: Math.max(120, h - top - bottom) };
    },
    count: (w) => {
      const n = narrow(w) ? 1000 : 3000;
      $("many").textContent = n.toLocaleString("en");
      return n;
    },
  });
  live($("bye"), {
    lines: () => ["GG"],
    box: (w, h) => ({ x: w * 0.08, y: 34, w: w * 0.84, h: h - 68 }),
    count: () => 700,
    chased: false,
    seed: 23,
  });
});

// --- Only what is near --------------------------------------------------------------------------

{
  const canvas = $("near"), g = canvas.getContext("2d"), ALL = 900, SIDE = 200, VIEW = 40, MOST = 200;
  const roll = dice(3), people = [];
  for (let i = 0; i < ALL; i++) {
    const town = i % 3 === 0; // a third of them crowd around the market
    const a = roll() * 7, d = roll() * 27;
    people.push(town
      ? { x: 142 + Math.cos(a) * d, y: 48 + Math.sin(a) * d, face: roll() * 32 | 0 }
      : { x: roll() * SIDE, y: roll() * SIDE * 0.63, face: roll() * 32 | 0 });
  }
  const me = { x: 62, y: 60 };
  let k = 1, dpr = 1, bright, pale, mine, queued = false;
  const draw = () => {
    queued = false;
    const w = canvas.width, h = canvas.height;
    g.fillStyle = "#ffc53d";
    g.fillRect(0, 0, w, h);
    g.fillStyle = "#ffe39a";
    g.beginPath();
    g.arc(me.x * k, me.y * k, VIEW * k, 0, 7);
    g.fill();
    const near = people.map((p) => ({ p, d: Math.hypot(p.x - me.x, p.y - me.y) }));
    const seen = new Set(near.filter((o) => o.d < VIEW).sort((a, b) => a.d - b.d).slice(0, MOST).map((o) => o.p));
    for (const p of people) {
      const from = seen.has(p) ? bright : pale;
      g.drawImage(from.all, p.face * from.cell, 0, from.cell, from.cell, p.x * k - from.cell / 2, p.y * k - from.cell / 2, from.cell, from.cell);
    }
    g.drawImage(mine.all, 0, 0, mine.cell, mine.cell, me.x * k - mine.cell / 2, me.y * k - mine.cell / 2, mine.cell, mine.cell);
    $("seen").textContent = seen.size;
    $("unseen").textContent = ALL - seen.size;
    $("full").hidden = seen.size < MOST;
  };
  const ask = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
  const fit = () => {
    dpr = Math.min(devicePixelRatio || 1, 2);
    canvas.width = canvas.clientWidth * dpr;
    canvas.height = canvas.clientHeight * dpr;
    k = canvas.width / SIDE;
    const r = Math.max(2.1 * dpr, k * 0.68);
    bright = drawFigures(r, ["#123d2b"]);
    pale = drawFigures(r, ["#e9a91d"]);
    mine = drawFigures(r * 2.1, ["#f0512c"]);
    draw();
  };
  const move = (x, y) => {
    me.x = Math.max(0, Math.min(SIDE, x));
    me.y = Math.max(0, Math.min(canvas.height / k, y));
    ask();
  };
  const point = (e) => {
    const box = canvas.getBoundingClientRect();
    move((e.clientX - box.left) * dpr / k, (e.clientY - box.top) * dpr / k);
  };
  canvas.addEventListener("pointermove", point);
  canvas.addEventListener("pointerdown", point);
  canvas.addEventListener("keydown", (e) => {
    const way = { ArrowLeft: [-4, 0], ArrowRight: [4, 0], ArrowUp: [0, -4], ArrowDown: [0, 4] }[e.key];
    if (!way) return;
    e.preventDefault();
    move(me.x + way[0], me.y + way[1]);
  });
  new ResizeObserver(fit).observe(canvas);
}

// --- The film plays while you look at it --------------------------------------------------------

{
  const film = $("film");
  let stopped = matchMedia("(prefers-reduced-motion: reduce)").matches, ours = false;
  film.addEventListener("pause", () => { if (!ours) stopped = true; ours = false; });
  film.addEventListener("play", () => { stopped = false; });
  new IntersectionObserver(([e]) => {
    if (e.isIntersecting && !stopped) film.play().catch(() => {});
    else if (!e.isIntersecting && !film.paused) { ours = true; film.pause(); }
  }, { threshold: 0.35 }).observe(film);
}

// --- Commands -----------------------------------------------------------------------------------

const tabs = [...document.querySelectorAll("[role=tab]")];
const show = (tab) => {
  for (const t of tabs) {
    t.setAttribute("aria-selected", t === tab);
    t.tabIndex = t === tab ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = t !== tab;
  }
};
tabs.forEach((tab, i) => {
  tab.addEventListener("click", () => show(tab));
  tab.addEventListener("keydown", (e) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!step) return;
    const next = tabs[(i + step + tabs.length) % tabs.length];
    show(next);
    next.focus();
  });
});
for (const button of document.querySelectorAll(".copy")) {
  button.addEventListener("click", async () => {
    const text = button.parentElement.querySelector("code").textContent;
    let done = "Copied";
    try { await navigator.clipboard.writeText(text); } catch { done = "Select it by hand"; }
    button.textContent = done;
    setTimeout(() => { button.textContent = "Copy"; }, 1600);
  });
}
