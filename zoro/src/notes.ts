/**
 * The notepad of the "notes" emote: a small spiral-bound pad with a pencil
 * that writes on it as the seconds go by, one wobbly line after another.
 * Drawn about the pad's centre, in 2D, the same for every head; the caller
 * places it (low in front of the body) and says how far in it is.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const LINES = 5;

/** The wobble of a pen stroke at `u` along line `i`: a few loops, as handwriting. */
function scribble(u: number, i: number): number {
  return Math.sin(u * 26 + i * 1.7) * 0.5 + Math.sin(u * 61 + i * 3.1) * 0.25;
}

/**
 * `k` 0..1 is how far the pad has come in (it pops up from low and grows); `t` the engine's clock,
 * which paces the writing. `held`: a hand holds the pencil, so none is drawn here.
 */
export function drawNotes(x: Ctx, R: number, k: number, t: number, held = false) {
  if (k <= 0.01) return;
  const e = clamp(k, 0, 1);
  const pop = 0.55 + 0.45 * (1 - Math.pow(1 - e, 3));
  const w = 0.5 * R;
  const h = 0.62 * R;
  x.save();
  x.globalAlpha = Math.min(1, e * 1.6);
  x.rotate(-0.1);
  x.scale(pop, pop);
  x.lineCap = "round";
  x.lineJoin = "round";

  // A soft shadow, then the paper.
  x.fillStyle = "rgba(20,24,50,0.22)";
  x.beginPath();
  x.roundRect(-w / 2 + w * 0.03, -h / 2 + h * 0.05, w, h, w * 0.07);
  x.fill();
  const paper = x.createLinearGradient(0, -h / 2, 0, h / 2);
  paper.addColorStop(0, "rgb(255,252,242)");
  paper.addColorStop(1, "rgb(244,238,222)");
  x.fillStyle = paper;
  x.strokeStyle = "rgba(60,60,80,0.35)";
  x.lineWidth = Math.max(1, R * 0.012);
  x.beginPath();
  x.roundRect(-w / 2, -h / 2, w, h, w * 0.07);
  x.fill();
  x.stroke();

  // The spiral along its top edge.
  const rings = 5;
  for (let i = 0; i < rings; i++) {
    const rx = -w / 2 + (w * (i + 0.5)) / rings;
    x.fillStyle = "rgb(70,74,96)";
    x.beginPath();
    x.arc(rx, -h / 2, w * 0.032, 0, Math.PI * 2);
    x.fill();
    x.strokeStyle = "rgb(150,156,176)";
    x.lineWidth = Math.max(1, R * 0.016);
    x.beginPath();
    x.moveTo(rx, -h / 2 - w * 0.03);
    x.lineTo(rx, -h / 2 + w * 0.05);
    x.stroke();
  }

  // Ruled lines, and the writing: each line fills left to right, then the next, round and round.
  const left = -w / 2 + w * 0.12;
  const right = w / 2 - w * 0.12;
  const top = -h / 2 + h * 0.2;
  const gap = (h * 0.72) / LINES;
  const cycle = t * 0.55;
  const done = Math.floor(cycle) % (LINES + 1);
  const along = cycle - Math.floor(cycle);
  let penX = left;
  let penY = top;
  for (let i = 0; i < LINES; i++) {
    const y = top + gap * i;
    x.strokeStyle = "rgba(120,150,200,0.45)";
    x.lineWidth = Math.max(1, R * 0.009);
    x.beginPath();
    x.moveTo(-w / 2 + w * 0.06, y + gap * 0.5);
    x.lineTo(w / 2 - w * 0.06, y + gap * 0.5);
    x.stroke();
    const fill = i < done ? 1 : i === done ? along : 0;
    if (fill <= 0) continue;
    x.strokeStyle = "rgb(52,58,92)";
    x.lineWidth = Math.max(1, R * 0.017);
    x.beginPath();
    const n = Math.max(2, Math.round(fill * 38));
    for (let s = 0; s <= n; s++) {
      const u = (s / 38) * (right - left);
      const px = left + u;
      const py = y + gap * 0.32 + scribble(s / 38, i) * gap * 0.22;
      if (s === 0) x.moveTo(px, py);
      else x.lineTo(px, py);
      penX = px;
      penY = py;
    }
    x.stroke();
  }

  // The pencil: yellow, an eraser, a graphite point, jiggling as it writes.
  if (!held) {
    x.save();
    x.translate(penX, penY);
    x.rotate(0.6 + Math.sin(t * 17) * 0.06);
    const L = h * 0.62;
    const pw = w * 0.075;
    x.fillStyle = "rgb(247,196,60)";
    x.strokeStyle = "rgba(90,60,10,0.6)";
    x.lineWidth = Math.max(1, R * 0.01);
    x.beginPath();
    x.rect(-pw / 2, -L, pw, L - pw * 1.6);
    x.fill();
    x.stroke();
    x.fillStyle = "rgb(236,170,140)";
    x.beginPath();
    x.moveTo(-pw / 2, -pw * 1.6);
    x.lineTo(0, 0);
    x.lineTo(pw / 2, -pw * 1.6);
    x.closePath();
    x.fill();
    x.fillStyle = "rgb(60,64,84)";
    x.beginPath();
    x.moveTo(-pw * 0.18, -pw * 0.3);
    x.lineTo(0, 0);
    x.lineTo(pw * 0.18, -pw * 0.3);
    x.closePath();
    x.fill();
    x.fillStyle = "rgb(240,130,150)";
    x.beginPath();
    x.roundRect(-pw / 2, -L - pw * 0.7, pw, pw * 0.8, pw * 0.25);
    x.fill();
    x.restore();
  }
  x.restore();
}

// ── The classic head's own: a real pad and pen, held in its mittens ─────────
// Drawn about its body's centre, in R. Its hands are a solid of their own (body-gl), laid over these.

const PAD: [number, number][] = [[0.3, 0.37], [0.82, 0.34], [0.52, 0.97], [-0.1, 1.0]]; // top left, top right, bottom right, bottom left

/** A sheet of the pad, moved by (dx, dy), its low left corner lifting away by `fan`, its left edge bowing as it does. */
function sheet(x: Ctx, R: number, dx: number, dy: number, fan: number) {
  const [a, b, c, d] = PAD.map(([px, py]) => [(px + dx) * R, (py + dy) * R]);
  const dl: [number, number] = [d[0] - fan * R, d[1] - fan * 0.5 * R];
  const toward = (p: number[], q: number[], l: number): [number, number] => {
    const L = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
    return [p[0] + ((q[0] - p[0]) / L) * l, p[1] + ((q[1] - p[1]) / L) * l];
  };
  const r = 0.03 * R;
  const low = 0.095 * R; // the low left corner is soft and well rounded, as a used pad's is
  x.beginPath();
  x.moveTo(...toward(a, b, r));
  x.lineTo(...toward(b, a, r));
  x.quadraticCurveTo(b[0], b[1], ...toward(b, c, r));
  x.lineTo(...toward(c, b, r));
  x.quadraticCurveTo(c[0], c[1], ...toward(c, dl, r));
  x.quadraticCurveTo((c[0] + dl[0]) / 2, (c[1] + dl[1]) / 2 + 0.014 * R, ...toward(dl, c, low));
  x.quadraticCurveTo(dl[0], dl[1], ...toward(dl, a, low));
  x.quadraticCurveTo((a[0] + dl[0]) / 2 + 0.018 * R, (a[1] + dl[1]) / 2 + 0.01 * R, ...toward(a, dl, r));
  x.quadraticCurveTo(a[0], a[1], ...toward(a, b, r));
  x.closePath();
}

/** Where the pad's page block runs to from the top sheet: down and left, as it is seen from above. */
const BLOCK: [number, number] = [-0.026, 0.05];
const RINGS = 5;

/** Ring `i`: where it crosses the pad's top edge, in px. */
function ringAt(R: number, i: number): [number, number] {
  const [a, b] = PAD;
  const u = (i + 0.75) / (RINGS + 0.5);
  return [(a[0] + (b[0] - a[0]) * u) * R, (a[1] + (b[1] - a[1]) * u) * R];
}

/** One ring's wire, about where it crosses the top edge: small and upright, leaning with the pad. `half` draws only its front. */
function ringWire(x: Ctx, R: number, at: [number, number], half: boolean, style: string | CanvasGradient, width: number) {
  x.save();
  x.translate(at[0], at[1]);
  x.rotate(0.3);
  x.strokeStyle = style;
  x.lineWidth = width;
  x.lineCap = "round";
  x.beginPath();
  // The front of the loop runs from behind the top edge, over it, and down into its hole.
  if (half) x.ellipse(0, 0.002 * R, 0.02 * R, 0.046 * R, 0, -Math.PI * 0.62, Math.PI * 0.5);
  else x.ellipse(0, 0.002 * R, 0.02 * R, 0.046 * R, 0, 0, Math.PI * 2);
  x.stroke();
  x.restore();
}

/** The pad: a solid block of cream pages, its corner curling, its top sheet blank, small wire rings seated along the top. */
export function drawNotesPad(x: Ctx, R: number) {
  x.save();
  x.lineJoin = "round";
  // It casts a soft shade on the fur behind it, which is what lifts the cream paper off the cream face.
  const scale = Math.hypot(x.getTransform().a, x.getTransform().b);
  x.save();
  x.shadowColor = "rgba(24,20,28,0.6)";
  x.shadowBlur = 0.09 * R * scale;
  x.shadowOffsetX = -0.012 * R * scale;
  x.shadowOffsetY = 0.03 * R * scale;
  sheet(x, R, BLOCK[0], BLOCK[1], 0.055);
  x.fillStyle = "rgb(198,180,152)";
  x.fill();
  x.restore();
  // The page block: many thin layers from the bottom up, so its side reads as paper, not as outlined sheets.
  const LAYERS = 12;
  for (let i = LAYERS; i >= 1; i--) {
    const f = i / LAYERS;
    // No two pages lift the same at the corner, so the stack stays loose.
    sheet(x, R, BLOCK[0] * f, BLOCK[1] * f, 0.055 * f * (1 + 0.28 * Math.sin(i * 2.4)));
    const stripe = i % 2 ? 0 : 6;
    x.fillStyle = `rgb(${228 - f * 26 + stripe},${214 - f * 30 + stripe},${190 - f * 34 + stripe})`;
    x.fill();
    // Every few pages a fine soft line, where they part at the curl.
    if (i % 3 === 0) {
      x.strokeStyle = "rgba(92,70,44,0.17)";
      x.lineWidth = Math.max(0.5, R * 0.0028);
      x.stroke();
    }
  }
  // Behind the paper, the back of each ring.
  for (let i = 0; i < RINGS; i++) ringWire(x, R, ringAt(R, i), false, "rgb(92,94,106)", Math.max(1, 0.009 * R));
  // The top sheet: light falls across it from its far corner.
  sheet(x, R, 0, 0, 0);
  const g = x.createLinearGradient(0.72 * R, 0.42 * R, 0.0 * R, 0.98 * R);
  g.addColorStop(0, "rgb(247,237,219)");
  g.addColorStop(0.5, "rgb(241,228,207)");
  g.addColorStop(1, "rgb(228,212,186)");
  x.fillStyle = g;
  x.fill();
  x.save();
  x.clip();
  // Under the rings, a band of shade; along the left edge, the page turning down at its curl.
  const top = x.createLinearGradient(0.545 * R, 0.455 * R, 0.53 * R, 0.56 * R);
  top.addColorStop(0, "rgba(110,84,50,0.32)");
  top.addColorStop(1, "rgba(110,84,50,0)");
  x.fillStyle = top;
  x.fillRect(-0.2 * R, 0.3 * R, 1.2 * R, 0.8 * R);
  const side = x.createLinearGradient(0.02 * R, 0.76 * R, 0.17 * R, 0.86 * R);
  side.addColorStop(0, "rgba(110,84,50,0.16)");
  side.addColorStop(1, "rgba(110,84,50,0)");
  x.fillStyle = side;
  x.fillRect(-0.2 * R, 0.3 * R, 1.2 * R, 0.8 * R);
  x.restore();

  // Each ring's hole, and the front of its wire going down into it, with a touch of shade under the wire.
  for (let i = 0; i < RINGS; i++) {
    const at = ringAt(R, i);
    x.fillStyle = "rgb(62,50,38)";
    x.beginPath();
    x.ellipse(at[0] - 0.012 * R, at[1] + 0.046 * R, 0.0095 * R, 0.007 * R, -0.2, 0, Math.PI * 2);
    x.fill();
    ringWire(x, R, [at[0] + 0.002 * R, at[1] + 0.003 * R], true, "rgba(50,40,32,0.4)", Math.max(1, 0.012 * R));
    const m = x.createLinearGradient(at[0] - 0.02 * R, at[1] - 0.03 * R, at[0] + 0.02 * R, at[1] + 0.04 * R);
    m.addColorStop(0, "rgb(170,174,186)");
    m.addColorStop(0.4, "rgb(250,251,254)");
    m.addColorStop(0.7, "rgb(176,180,192)");
    m.addColorStop(1, "rgb(112,116,130)");
    ringWire(x, R, at, true, m, Math.max(1, 0.0095 * R));
  }
  x.restore();
}

/** A point on the top sheet: `u` across (0 left, 1 right), `v` down (0 at the rings, 1 at the bottom edge), in R. */
export function padPoint(u: number, v: number): [number, number] {
  const [a, b, c, d] = PAD;
  const top = [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u];
  const bot = [d[0] + (c[0] - d[0]) * u, d[1] + (c[1] - d[1]) * u];
  return [top[0] + (bot[0] - top[0]) * v, top[1] + (bot[1] - top[1]) * v];
}

/** Where the pen's point rests, for the writing's progress `t` (seconds): along a line, line after line. */
export function writingAt(t: number): { u: number; v: number; lines: number; along: number } {
  const cycle = t * 0.42;
  const line = Math.floor(cycle) % 4;
  const along = cycle - Math.floor(cycle);
  return { u: 0.16 + 0.68 * along, v: 0.15 + 0.115 * line, lines: line, along };
}

/** What the pen has written so far on the top sheet: a few lines of loops and gaps, as handwriting. Starts over like a turned page. */
export function drawNotesInk(x: Ctx, R: number, t: number) {
  const w = writingAt(t);
  x.save();
  sheet(x, R, 0, 0, 0);
  x.clip();
  x.strokeStyle = "rgb(44,52,104)";
  x.lineCap = "round";
  x.lineJoin = "round";
  x.lineWidth = Math.max(0.8, R * 0.0075);
  for (let i = 0; i <= w.lines; i++) {
    const v0 = 0.15 + 0.115 * i;
    const upTo = i < w.lines ? 1 : w.along;
    // A line is some words: runs of loops with gaps between.
    x.beginPath();
    let pen = false;
    for (let s = 0; s <= 160; s++) {
      const f = s / 160;
      if (f > upTo) break;
      const u = 0.16 + 0.68 * f;
      const gap = Math.sin(f * 17 + i * 2.3) > 0.82 || Math.sin(f * 29 + i) > 0.93;
      const wob = Math.sin(f * 140 + i) * 0.011 + Math.sin(f * 61 + i * 1.7) * 0.01;
      const [px, py] = padPoint(u, v0 + wob + (Math.sin(f * 7 + i) > 0 ? 0.003 : 0));
      if (gap) {
        pen = false;
        continue;
      }
      if (!pen) x.moveTo(px * R, py * R);
      else x.lineTo(px * R, py * R);
      pen = true;
    }
    x.stroke();
  }
  x.restore();
}

/** The pen, from its end down to its point `to` on the paper (R from the body's middle): slate blue, a clip, a steel tip. */
export function drawNotesPen(x: Ctx, R: number, from: [number, number], to: [number, number]) {
  const len = Math.hypot(to[0] - from[0], to[1] - from[1]) * R;
  const w = 0.084 * R;
  x.save();
  x.translate(from[0] * R, from[1] * R);
  // Along the pen is +y, from its end to its point.
  x.rotate(Math.atan2(to[1] - from[1], to[0] - from[0]) - Math.PI / 2);
  const body = x.createLinearGradient(-w / 2, 0, w / 2, 0);
  body.addColorStop(0, "rgb(38,41,66)");
  body.addColorStop(0.36, "rgb(98,105,146)");
  body.addColorStop(0.6, "rgb(62,67,100)");
  body.addColorStop(1, "rgb(30,32,54)");
  // It shades whatever is under it: the face, then the page. (A shadow's offset ignores the transform.)
  const scale = Math.hypot(x.getTransform().a, x.getTransform().b);
  x.save();
  x.shadowColor = "rgba(30,24,30,0.42)";
  x.shadowBlur = 0.03 * R * scale;
  x.shadowOffsetX = 0.012 * R * scale;
  x.shadowOffsetY = 0.024 * R * scale;
  x.fillStyle = body;
  x.beginPath();
  x.roundRect(-w / 2, 0, w, len * 0.89, [w * 0.45, w * 0.45, 0, 0]);
  x.fill();
  x.restore();
  // Its clip, on the side away from the hand.
  x.fillStyle = "rgb(150,156,190)";
  x.beginPath();
  x.roundRect(-w * 0.62, w * 0.25, w * 0.2, len * 0.26, w * 0.1);
  x.fill();
  // The steel cone, then the point.
  const steel = x.createLinearGradient(-w / 2, 0, w / 2, 0);
  steel.addColorStop(0, "rgb(96,100,112)");
  steel.addColorStop(0.45, "rgb(226,228,234)");
  steel.addColorStop(1, "rgb(90,94,106)");
  x.fillStyle = steel;
  x.beginPath();
  x.moveTo(-w / 2, len * 0.89);
  x.lineTo(w / 2, len * 0.89);
  x.lineTo(w * 0.1, len * 0.985);
  x.lineTo(-w * 0.1, len * 0.985);
  x.closePath();
  x.fill();
  x.fillStyle = "rgb(30,30,40)";
  x.beginPath();
  x.moveTo(-w * 0.1, len * 0.985);
  x.lineTo(w * 0.1, len * 0.985);
  x.lineTo(0, len);
  x.closePath();
  x.fill();
  x.restore();
}
