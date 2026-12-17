/**
 * The README's animations, made by Zoro itself. Each scene drives seeded engines on a fixed clock,
 * so every frame is exact and the same on every run, composes them on one canvas, and posts each
 * frame to the dev server (ZORO_CAPTURE=1), which writes .capture/<scene>/. tools/capture.md has
 * the ffmpeg step.
 */
import { DEFAULT_LOOK, Zoro, type MascotEmote, type MascotLook, type MascotState } from "zoro-avatar";
import { UPEN_ICONS } from "./upen-icons";

const upenSans = new URL("./fonts/UpenSans-VF.woff2", import.meta.url).href;
const geistMono = new URL("./fonts/GeistMono-Variable.woff2", import.meta.url).href;

const FPS = 15;
const DT = 1 / FPS;
const canvas = document.getElementById("c") as HTMLCanvasElement;
const x = canvas.getContext("2d")!;
const status = document.getElementById("status")!;

const UI = "'Upen Sans', system-ui, sans-serif";
const MONO = "'Geist Mono', ui-monospace, monospace";
const PAGE = "#eef2f7";
const INK = "#18181b";
const MUTED = "#75757e";

type Tile = "light" | "ink" | "dark" | "sky";
const TILE: Record<Tile, [string, string]> = {
  light: ["#ffffff", "#e1e8f1"],
  // The Classic: a deep navy, so its fur and the light round it glow.
  ink: ["#26324d", "#0d1322"],
  dark: ["#262a35", "#101217"],
  sky: ["#a4dcff", "#6dbdf8"],
};
const TILE_INK: Record<Tile, [string, string]> = {
  light: [INK, MUTED],
  ink: ["#f3f3f5", "#a3acc0"],
  dark: ["#f3f3f5", "#9b9ba3"],
  sky: ["#ffffff", "rgba(255,255,255,0.78)"],
};

const LOOK = {
  classic: { ...DEFAULT_LOOK, head: "classic" as const, color: "#69bcff", fur: true, addons: ["studio" as const] },
  classicPlain: { ...DEFAULT_LOOK, head: "classic" as const, color: "#69bcff", fur: true },
  screen: { ...DEFAULT_LOOK, head: "screen" as const },
  orb: { ...DEFAULT_LOOK, head: "orb" as const },
} satisfies Record<string, MascotLook>;

function engine(look: MascotLook, seed: number): Zoro {
  const z = new Zoro({ seed, look, glowAmount: 0.25, shadow: true });
  return z;
}

function size(w: number, h: number) {
  canvas.width = w;
  canvas.height = h;
}

function page() {
  x.setTransform(1, 0, 0, 1, 0, 0);
  x.fillStyle = PAGE;
  x.fillRect(0, 0, canvas.width, canvas.height);
}

function tile(px: number, py: number, w: number, h: number, kind: Tile, r = 28) {
  const [a, b] = TILE[kind];
  const g = x.createRadialGradient(px + w / 2, py + h * 0.42, 0, px + w / 2, py + h * 0.42, Math.max(w, h) * 0.75);
  g.addColorStop(0, a);
  g.addColorStop(1, b);
  x.fillStyle = g;
  x.beginPath();
  x.roundRect(px, py, w, h, r);
  x.fill();
}

function text(s: string, px: number, py: number, font: string, color: string, align: CanvasTextAlign = "left", alpha = 1) {
  x.save();
  x.globalAlpha = alpha;
  x.font = font;
  x.fillStyle = color;
  x.textAlign = align;
  x.textBaseline = "alphabetic";
  x.fillText(s, px, py);
  x.restore();
}

/** Draws an engine inside a rounded tile, clipped to it. */
function figure(z: Zoro, px: number, py: number, w: number, h: number, cx: number, cy: number, R: number, r = 28) {
  x.save();
  x.beginPath();
  x.roundRect(px, py, w, h, r);
  x.clip();
  z.draw(x, cx, cy, R);
  x.restore();
}

async function post(scene: string, name: string, blob: Blob) {
  const res = await fetch(`/__capture?scene=${scene}&name=${name}`, { method: "POST", body: blob });
  if (!res.ok) throw new Error(`capture failed: ${res.status}`);
}

async function frame(scene: string, i: number) {
  const blob = await new Promise<Blob>((ok) => canvas.toBlob((b) => ok(b!), "image/png"));
  await post(scene, `f${String(i).padStart(4, "0")}.png`, blob);
}

/** Steps every engine `seconds` without drawing, so a scene opens settled. */
function warm(engines: Zoro[], seconds: number) {
  for (let t = 0; t < seconds; t += DT) for (const z of engines) z.update(DT);
}

/** A timeline: which state is on at time t, and how far into it. */
function at<T>(steps: [T, number][], t: number): { value: T; since: number; index: number } {
  const total = steps.reduce((s, [, d]) => s + d, 0);
  let u = ((t % total) + total) % total;
  for (let i = 0; i < steps.length; i++) {
    if (u < steps[i][1]) return { value: steps[i][0], since: u, index: i };
    u -= steps[i][1];
  }
  return { value: steps[0][0], since: 0, index: 0 };
}

const LABEL: Record<MascotState, string> = {
  idle: "idle", listening: "listening", speaking: "speaking", thinking: "thinking", happy: "happy",
  unimpressed: "unimpressed", error: "error", sleeping: "sleeping", dizzy: "dizzy", nodding: "nodding",
  loading: "loading", processing: "processing", generating: "generating", meditating: "meditating",
};

// ── Scenes ───────────────────────────────────────────────────────────────────

/** Hero: the three heads side by side, moving through one conversation together. */
async function hero() {
  const W = 1200, H = 560, pad = 36, gap = 24;
  size(W, H);
  const tw = (W - pad * 2 - gap * 2) / 3, th = H - pad * 2;
  const heads: { look: MascotLook; tile: Tile; name: string }[] = [
    { look: LOOK.classic, tile: "ink", name: "Classic" },
    { look: LOOK.screen, tile: "dark", name: "Screen" },
    { look: LOOK.orb, tile: "sky", name: "Orb" },
  ];
  const zs = heads.map((h, i) => engine(h.look, 11 + i * 7));
  const steps: [MascotState, number][] = [["idle", 0.8], ["listening", 1.8], ["thinking", 2.2], ["generating", 2.6], ["happy", 1.4]];
  const total = steps.reduce((s, [, d]) => s + d, 0);
  warm(zs, 1.5);
  let last = -1;
  const n = Math.round(total * FPS);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    const cur = at(steps, t);
    if (cur.index !== last) {
      zs.forEach((z) => z.setState(cur.value, true));
      last = cur.index;
    }
    zs.forEach((z) => {
      z.room = cur.value === "listening" ? 0.35 + 0.3 * Math.sin(t * 5) : 0;
      z.update(DT);
    });
    page();
    heads.forEach((h, k) => {
      const px = pad + k * (tw + gap);
      tile(px, pad, tw, th, h.tile);
      const R = tw * 0.27;
      const cy = pad + th * (h.look.head === "orb" ? 0.47 : 0.45);
      figure(zs[k], px, pad, tw, th, px + tw / 2, cy, R);
      const [ink, muted] = TILE_INK[h.tile];
      text(h.name, px + 28, pad + th - 52, `500 22px ${UI}`, ink);
      // The state, crossfading as it changes.
      const fade = Math.min(1, cur.since / 0.25);
      text(`${LABEL[cur.value]}`, px + 28, pad + th - 26, `400 14px ${MONO}`, muted, "left", fade);
    });
    await frame("hero", i);
  }
}

/** Follow: the three heads all look at a point of light moving round the frame. */
async function follow() {
  const W = 1200, H = 440, pad = 36, gap = 24;
  size(W, H);
  const tw = (W - pad * 2 - gap * 2) / 3, th = H - pad * 2;
  const heads = [
    { look: LOOK.classicPlain, tile: "ink" as Tile },
    { look: LOOK.screen, tile: "dark" as Tile },
    { look: LOOK.orb, tile: "sky" as Tile },
  ];
  const zs = heads.map((h, i) => engine(h.look, 31 + i * 5));
  const total = 6;
  warm(zs, 1.5);
  const n = Math.round(total * FPS);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    const a = (t / total) * Math.PI * 2;
    // A figure-of-eight across the whole frame.
    const dx = W / 2 + Math.sin(a) * W * 0.42;
    const dy = H / 2 + Math.sin(a * 2) * H * 0.3;
    page();
    heads.forEach((h, k) => {
      const px = pad + k * (tw + gap);
      const cx = px + tw / 2;
      const cy = pad + th * (h.look.head === "orb" ? 0.47 : 0.5);
      const z = zs[k];
      z.lookX = Math.max(-1, Math.min(1, (dx - cx) / 260));
      z.lookY = Math.max(-1, Math.min(1, (dy - cy) / 220));
      z.lookActiveUntil = Infinity;
      z.update(DT);
      tile(px, pad, tw, th, h.tile);
      figure(z, px, pad, tw, th, cx, cy, tw * 0.25);
    });
    // The point: a soft glowing dot.
    const g = x.createRadialGradient(dx, dy, 0, dx, dy, 22);
    g.addColorStop(0, "rgba(255,255,255,1)");
    g.addColorStop(0.35, "rgba(255,255,255,0.9)");
    g.addColorStop(1, "rgba(111,91,255,0)");
    x.fillStyle = g;
    x.beginPath();
    x.arc(dx, dy, 22, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = "#6f5bff";
    x.beginPath();
    x.arc(dx, dy, 6, 0, Math.PI * 2);
    x.fill();
    await frame("follow", i);
  }
}

/** States: every head in every working state, as a grid. */
async function states() {
  const cols: MascotState[] = ["listening", "thinking", "loading", "processing", "generating"];
  const rows: { look: MascotLook; tile: Tile; name: string }[] = [
    { look: LOOK.classicPlain, tile: "ink", name: "Classic" },
    { look: LOOK.screen, tile: "dark", name: "Screen" },
    { look: LOOK.orb, tile: "sky", name: "Orb" },
  ];
  const W = 1200, pad = 36, gap = 14, labelW = 96, headH = 34;
  const tw = (W - pad * 2 - labelW - gap * (cols.length - 1)) / cols.length;
  const th = tw * 1.08;
  const H = Math.round(pad * 2 + headH + rows.length * th + (rows.length - 1) * gap);
  size(W, H);
  const zs = rows.flatMap((r, ri) => cols.map((s, ci) => {
    const z = engine(r.look, 100 + ri * 13 + ci * 3);
    z.setState(s, true);
    return z;
  }));
  warm(zs, 2.5);
  const total = 4;
  const n = Math.round(total * FPS);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    page();
    cols.forEach((s, ci) => text(LABEL[s], pad + labelW + ci * (tw + gap) + tw / 2, pad + 18, `400 14px ${MONO}`, MUTED, "center"));
    rows.forEach((r, ri) => {
      const py = pad + headH + ri * (th + gap);
      text(r.name, pad, py + th / 2 + 7, `500 19px ${UI}`, INK);
      cols.forEach((s, ci) => {
        const z = zs[ri * cols.length + ci];
        z.room = s === "listening" ? 0.35 + 0.3 * Math.sin(t * 5 + ci) : 0;
        z.update(DT);
        const px = pad + labelW + ci * (tw + gap);
        tile(px, py, tw, th, r.tile, 22);
        const cy = py + th * (r.look.head === "orb" ? 0.52 : 0.52);
        figure(z, px, py, tw, th, px + tw / 2, cy, tw * (r.look.head === "orb" ? 0.24 : 0.25), 22);
      });
    });
    await frame("states", i);
  }
}

/** Orb: its five working states, on its sky-blue sheet. */
async function orb() {
  const W = 1200, pad = 36, gap = 24, top = 340, bottom = 340;
  const H = pad * 2 + top + gap + bottom;
  size(W, H);
  const row1: MascotState[] = ["thinking", "loading", "generating"];
  const row2: MascotState[] = ["meditating", "processing"];
  const zs = [...row1, ...row2].map((s, i) => {
    const z = engine(LOOK.orb, 200 + i * 9);
    z.setState(s, true);
    return z;
  });
  warm(zs, 3);
  const total = 4.6;
  const n = Math.round(total * FPS);
  const w1 = (W - pad * 2 - gap * 2) / 3;
  const w2 = (W - pad * 2 - gap) / 2;
  for (let i = 0; i < n; i++) {
    zs.forEach((z) => z.update(DT));
    page();
    const draw = (k: number, s: MascotState, px: number, py: number, w: number, h: number) => {
      tile(px, py, w, h, "sky");
      figure(zs[k], px, py, w, h, px + w / 2, py + h * 0.46, h * 0.27);
      const name = s[0].toUpperCase() + s.slice(1);
      text(name, px + w / 2, py + h - 26, `500 22px ${UI}`, "#ffffff", "center");
    };
    row1.forEach((s, k) => draw(k, s, pad + k * (w1 + gap), pad, w1, top));
    row2.forEach((s, k) => draw(row1.length + k, s, pad + k * (w2 + gap), pad + top + gap, w2, bottom));
    await frame("orb", i);
  }
}

/** Looks: four Classic looks, each playing a reaction in turn. */
async function looks() {
  const W = 1200, pad = 36, gap = 20, th = 300;
  const H = pad * 2 + th;
  size(W, H);
  const variants: { look: MascotLook; emote: MascotEmote; name: string }[] = [
    { look: { ...DEFAULT_LOOK, head: "classic", color: "#8b6cff", fur: true, addons: ["studio"] }, emote: "love", name: "Violet · headset" },
    { look: { ...DEFAULT_LOOK, head: "classic", color: "#7fe0b8", fur: true, addons: ["muffler"] }, emote: "wink", name: "Mint · scarf" },
    { look: { ...DEFAULT_LOOK, head: "classic", color: "#ffb48a", fur: true, addons: ["goggles"] }, emote: "excited", name: "Peach · goggles" },
    { look: { ...DEFAULT_LOOK, head: "classic", color: null, fur: false, addons: ["visor"] }, emote: "surprised", name: "Original · visor" },
  ];
  const zs = variants.map((v, i) => engine(v.look, 300 + i * 11));
  warm(zs, 1.5);
  const tw = (W - pad * 2 - gap * 3) / 4;
  const total = 6;
  const n = Math.round(total * FPS);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    variants.forEach((v, k) => {
      // Each reacts in turn, a beat apart.
      if (Math.abs(t - (0.4 + k * 1.3)) < DT / 2) zs[k].emote(v.emote, 1.6);
      zs[k].update(DT);
    });
    page();
    variants.forEach((v, k) => {
      const px = pad + k * (tw + gap);
      tile(px, pad, tw, th, "ink", 24);
      figure(zs[k], px, pad, tw, th, px + tw / 2, pad + th * 0.44, tw * 0.25, 24);
      text(v.name, px + tw / 2, pad + th - 22, `400 13px ${MONO}`, TILE_INK.ink[1], "center");
    });
    await frame("looks", i);
  }
}

/** Wraps text into lines that fit `w`. */
function wrap(s: string, w: number, font: string): string[] {
  x.font = font;
  const out: string[] = [];
  let line = "";
  for (const word of s.split(" ")) {
    const next = line ? `${line} ${word}` : word;
    if (x.measureText(next).width > w && line) {
      out.push(line);
      line = word;
    } else line = next;
  }
  if (line) out.push(line);
  return out;
}

/** Chat: Zoro as an assistant's face, from the question to the answer. */
async function chat() {
  const W = 1200, H = 640;
  size(W, H);
  const z = engine(LOOK.screen, 404);
  warm([z], 1.5);
  const question = "Plan a slow weekend in Kyoto";
  const answer =
    "Saturday: Fushimi Inari at sunrise, before the crowds, then tea in Higashiyama. " +
    "Sunday: the Arashiyama bamboo grove early, a boat on the Hozu river, and dinner in Pontocho.";
  const timeline: [MascotState, number][] = [["listening", 1.6], ["thinking", 1.6], ["generating", 3.4], ["happy", 1.2], ["idle", 1.4]];
  const total = timeline.reduce((s, [, d]) => s + d, 0);
  const n = Math.round(total * FPS);
  let last = -1;
  const font = `400 21px ${UI}`;
  const card = { x: 140, y: 40, w: 920, h: 560 };
  const lines = wrap(answer, 620, font);
  for (let i = 0; i < n; i++) {
    const t = i * DT;
    const cur = at(timeline, t);
    if (cur.index !== last) {
      z.setState(cur.value, true);
      if (cur.value === "happy") z.emote("proud", 1.2);
      last = cur.index;
    }
    z.room = cur.value === "listening" ? 0.4 + 0.3 * Math.sin(t * 6) : 0;
    z.update(DT);
    page();
    // The window.
    x.fillStyle = "#ffffff";
    x.beginPath();
    x.roundRect(card.x, card.y, card.w, card.h, 32);
    x.fill();
    // The question: typed into the field while it listens, then sent as a bubble.
    const typed = Math.min(question.length, Math.floor((t / 1.3) * question.length));
    const sent = t >= 1.6;
    const field = { x: card.x + 32, y: card.y + card.h - 92, w: card.w - 64, h: 60 };
    x.fillStyle = "#f3f3f5";
    x.beginPath();
    x.roundRect(field.x, field.y, field.w, field.h, 30);
    x.fill();
    if (!sent) text(question.slice(0, typed), field.x + 28, field.y + 38, font, INK);
    else text("Ask anything", field.x + 28, field.y + 38, font, "#9b9ba3");
    // The send button.
    x.fillStyle = sent || typed === question.length ? INK : "#dddde1";
    x.beginPath();
    x.arc(field.x + field.w - 30, field.y + 30, 20, 0, Math.PI * 2);
    x.fill();
    // Its arrow, from Upen Icons.
    x.save();
    x.translate(field.x + field.w - 30 - 12, field.y + 30 - 12);
    x.fillStyle = "#ffffff";
    for (const d of UPEN_ICONS.arrow_upward.line) x.fill(new Path2D(d));
    x.restore();
    if (sent) {
      x.font = font;
      const bw = x.measureText(question).width + 48;
      const by = card.y + 40;
      const rise = Math.min(1, (t - 1.6) / 0.25);
      x.save();
      x.globalAlpha = rise;
      x.fillStyle = "#18181b";
      x.beginPath();
      x.roundRect(card.x + card.w - 32 - bw, by + (1 - rise) * 12, bw, 54, 27);
      x.fill();
      text(question, card.x + card.w - 32 - bw + 24, by + 35 + (1 - rise) * 12, font, "#ffffff");
      x.restore();
    }
    // Zoro, the assistant's face, and its answer arriving line by line as it generates.
    const av = { cx: card.x + 92, cy: card.y + 190, R: 44 };
    z.draw(x, av.cx, av.cy, av.R);
    const tGen = t - 3.2;
    if (tGen > 0) {
      const chars = Math.floor((tGen / 3.2) * answer.length);
      let left = chars;
      lines.forEach((ln, li) => {
        if (left <= 0) return;
        const show = ln.slice(0, left);
        left -= ln.length + 1;
        text(show, card.x + 170, card.y + 172 + li * 34, font, INK);
      });
    } else if (cur.value === "thinking") {
      text("Thinking…", card.x + 170, card.y + 198, `400 15px ${MONO}`, MUTED);
    }
    await frame("chat", i);
  }
}

/** The social card: a still, 1280 × 640. */
async function social() {
  const W = 1280, H = 640;
  size(W, H);
  const zs = [engine(LOOK.classic, 7), engine(LOOK.screen, 8), engine(LOOK.orb, 9)];
  zs[0].setState("listening", true);
  zs[1].setState("thinking", true);
  zs[2].setState("happy", true);
  warm(zs, 2.4);
  page();
  text("Zoro", 88, 250, `600 104px ${UI}`, INK);
  text("A face for your AI.", 92, 322, `500 40px ${UI}`, INK);
  text("Little robots that show what your AI is doing.", 92, 372, `400 24px ${UI}`, MUTED);
  text("zoro-avatar.vercel.app", 92, 548, `400 20px ${MONO}`, "#6f5bff");
  const tiles: [Tile, number, number][] = [["ink", 640, 96], ["dark", 900, 96], ["sky", 770, 352]];
  tiles.forEach(([kind, px, py], k) => {
    const w = 240, h = 232;
    tile(px, py, w, h, kind, 28);
    const orb = k === 2;
    figure(zs[k], px, py, w, h, px + w / 2, py + h * (orb ? 0.44 : 0.5), orb ? 76 : 62, 28);
  });
  await frame("social", 0);
}

const SCENES: Record<string, () => Promise<void>> = { hero, follow, states, orb, looks, chat, social };

async function loadFonts() {
  for (const [family, url] of [["Upen Sans", upenSans], ["Geist Mono", geistMono]] as const) {
    const f = new FontFace(family, `url(${url})`, { weight: "100 900" });
    await f.load();
    document.fonts.add(f);
  }
}

const ready = loadFonts();

async function runCapture(name: string) {
  await ready;
  status.textContent = `Capturing ${name}…`;
  const started = performance.now();
  await SCENES[name]();
  status.textContent = `${name}: done in ${((performance.now() - started) / 1000).toFixed(1)} s`;
  return status.textContent;
}

async function runAll() {
  for (const name of Object.keys(SCENES)) await runCapture(name);
  return "all done";
}

Object.assign(window, { runCapture, runAll });
