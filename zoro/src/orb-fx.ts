/**
 * The orb's state effects: the light that tells what it is doing, drawn round
 * the one shared figure. Each state names at most one effect; the engine fades
 * each effect's amount in and out, so a change of state crossfades rather than
 * cuts. Every effect draws in two passes, `back` before the body and `front`
 * after it, so rings and trails pass behind the ball and come round in front.
 *
 * Everything is in canvas units with the ball's centre at the origin and `B`
 * the ball's radius. `t` is the engine's clock; with reduced motion the caller
 * passes a fixed time, so each effect holds one calm frame.
 */

import type { MascotState } from "./zoro";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type OrbFx = "bubble" | "trail" | "rings" | "aura";

/** Which effect each state shows on the orb. */
export const ORB_FX: Partial<Record<MascotState, OrbFx>> = {
  thinking: "bubble",
  generating: "trail",
  processing: "rings",
  meditating: "aura",
};

/** The classic head borrows the orb's effect for generating: the same sweeping trail of light. */
export const CLASSIC_FX: Partial<Record<MascotState, OrbFx>> = {
  generating: "trail",
};

export const ORB_FX_KINDS: readonly OrbFx[] = ["bubble", "trail", "rings", "aura"];

export type OrbFxLayer = "back" | "front";

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const easeBack = (p: number) => {
  const c = 1.70158;
  return 1 + (c + 1) * Math.pow(p - 1, 3) + c * Math.pow(p - 1, 2);
};

/** A point of light: a white core and a soft glow round it. */
function spark(x: Ctx, X: number, Y: number, r: number, alpha: number) {
  if (alpha <= 0.002) return;
  x.save();
  const g = x.createRadialGradient(X, Y, 0, X, Y, r * 3.2);
  g.addColorStop(0, `rgba(255,255,255,${alpha.toFixed(3)})`);
  g.addColorStop(0.28, `rgba(255,255,255,${(alpha * 0.85).toFixed(3)})`);
  g.addColorStop(0.45, `rgba(220,240,255,${(alpha * 0.3).toFixed(3)})`);
  g.addColorStop(1, "rgba(200,230,255,0)");
  x.fillStyle = g;
  x.beginPath();
  x.arc(X, Y, r * 3.2, 0, TAU);
  x.fill();
  x.restore();
}

/** An ellipse round the body: centre, radii, tilt. A point on it at angle `a`, and whether it is behind the ball. */
interface Orbit {
  cx: number;
  cy: number;
  rx: number;
  ry: number;
  tilt: number;
}
function at(o: Orbit, a: number): [number, number, boolean] {
  const ex = Math.cos(a) * o.rx;
  const ey = Math.sin(a) * o.ry;
  const c = Math.cos(o.tilt);
  const s = Math.sin(o.tilt);
  // The far half of the ring is the one drawn above its centre line: sin(a) < 0.
  return [o.cx + ex * c - ey * s, o.cy + ex * s + ey * c, Math.sin(a) < 0];
}

/**
 * A stretch of an orbit from angle a0 to a1, drawn only where it is on this layer's side of the
 * ball, its width and brightness running from `w0`/`al0` at a0 to `w1`/`al1` at a1.
 */
function strand(x: Ctx, o: Orbit, a0: number, a1: number, layer: OrbFxLayer, w0: number, w1: number, al0: number, al1: number) {
  const n = Math.max(8, Math.ceil(Math.abs(a1 - a0) / 0.05));
  x.save();
  x.lineCap = "round";
  for (let i = 0; i < n; i++) {
    const u0 = i / n;
    const u1 = (i + 1) / n;
    const pa = at(o, a0 + (a1 - a0) * u0);
    const pb = at(o, a0 + (a1 - a0) * u1);
    const u = (u0 + u1) / 2;
    // Each little segment goes on the side its middle is on.
    if ((layer === "back") !== at(o, a0 + (a1 - a0) * u)[2]) continue;
    const w = w0 + (w1 - w0) * u;
    const al = al0 + (al1 - al0) * Math.sqrt(u);
    if (al <= 0.003) continue;
    // A soft glow under a bright thread.
    x.strokeStyle = `rgba(215,238,255,${(al * 0.28).toFixed(3)})`;
    x.lineWidth = w * 3.2;
    x.beginPath();
    x.moveTo(pa[0], pa[1]);
    x.lineTo(pb[0], pb[1]);
    x.stroke();
    x.strokeStyle = `rgba(255,255,255,${al.toFixed(3)})`;
    x.lineWidth = w;
    x.beginPath();
    x.moveTo(pa[0], pa[1]);
    x.lineTo(pb[0], pb[1]);
    x.stroke();
  }
  x.restore();
}

/** A spark on an orbit, drawn on the layer its point is on. */
function node(x: Ctx, o: Orbit, a: number, layer: OrbFxLayer, r: number, alpha: number) {
  const [px, py, back] = at(o, a);
  if ((layer === "back") !== back) return;
  spark(x, px, py, r, back ? alpha * 0.7 : alpha);
}

/**
 * Thinking: a small cloud up to its right with two bubbles leading to it, and three dots
 * inside that appear one after another, then clear and start again.
 */
function bubble(x: Ctx, B: number, k: number, t: number) {
  const pop = easeBack(clamp(k, 0, 1));
  x.save();
  x.globalAlpha = clamp(k * 1.4, 0, 1);
  const cx = 0.95 * B;
  const cy = -1.32 * B;
  const fill = (X: number, Y: number, r: number) => {
    const g = x.createRadialGradient(X - r * 0.3, Y - r * 0.4, 0, X, Y, r);
    g.addColorStop(0, "rgba(255,255,255,0.97)");
    g.addColorStop(1, "rgba(232,244,255,0.9)");
    x.fillStyle = g;
    x.beginPath();
    x.arc(X, Y, r, 0, TAU);
    x.fill();
  };
  // The two little bubbles that lead from its head to the cloud, appearing first.
  const lead: [number, number, number, number][] = [[0.55, -0.88, 0.055, 0], [0.7, -1.04, 0.085, 0.15]];
  for (const [bx, by, br, delay] of lead) {
    const p = easeBack(clamp((k - delay) / (1 - delay), 0, 1));
    if (p > 0) fill(bx * B, by * B, br * B * p);
  }
  // The cloud: a few overlapping puffs.
  const s = B * pop;
  if (s > 0) {
    x.save();
    x.translate(cx, cy);
    for (const [px, py, pr] of [[-0.22, 0.05, 0.2], [0.0, -0.08, 0.25], [0.22, 0.02, 0.21], [0.05, 0.1, 0.2], [-0.08, 0.1, 0.18]] as const) {
      fill(px * s, py * s, pr * s);
    }
    // Three dots, appearing in turn: each holds, and all three clear before the next round.
    const cycle = 2.4;
    const ph = (t % cycle) / cycle;
    for (let i = 0; i < 3; i++) {
      const on = clamp((ph - 0.12 - i * 0.2) / 0.08, 0, 1) * clamp((0.95 - ph) / 0.06, 0, 1);
      if (on <= 0) continue;
      x.fillStyle = `rgba(74,150,255,${on.toFixed(3)})`;
      x.beginPath();
      x.arc((i - 1) * 0.15 * s, 0.03 * s, 0.045 * s * (0.6 + 0.4 * on), 0, TAU);
      x.fill();
    }
    x.restore();
  }
  x.restore();
}

/**
 * Generating: a thin trail of light sweeps round it on a tilted ellipse, behind and then in front,
 * its bright head leading a long fading tail, with a few particles riding it. Its speed breathes,
 * so it reads as busy making rather than a steady spinner.
 */
function trail(x: Ctx, B: number, k: number, t: number, layer: OrbFxLayer) {
  const o: Orbit = { cx: 0, cy: 0.18 * B, rx: 1.95 * B, ry: 0.52 * B, tilt: -0.3 };
  const head = t * 2.1 + 0.35 * Math.sin(t * 1.4);
  const len = 2.9;
  strand(x, o, head - len, head, layer, 0.012 * B, 0.045 * B, 0.18 * k, k);
  node(x, o, head, layer, 0.06 * B, k);
  for (const [back, r, al] of [[0.9, 0.036, 0.85], [1.9, 0.028, 0.6]] as const) node(x, o, head - back, layer, r * B, al * k);
  // A second, fainter strand on the far side keeps it going all the way round.
  strand(x, o, head + Math.PI - 1.4, head + Math.PI, layer, 0.008 * B, 0.024 * B, 0.1 * k, 0.6 * k);
  node(x, o, head + Math.PI, layer, 0.04 * B, 0.75 * k);
}

/**
 * Processing: three thin rings at different tilts, turning at different speeds, each with a node or
 * two riding it and a pulse of light running along it. Their far halves pass behind the ball.
 */
const RINGS: { o: (B: number) => Orbit; speed: number; nodes: number[]; pulse: number }[] = [
  { o: (B) => ({ cx: 0, cy: 0.02 * B, rx: 1.5 * B, ry: 0.36 * B, tilt: -0.18 }), speed: 0.9, nodes: [0, 2.6], pulse: 1.6 },
  { o: (B) => ({ cx: 0, cy: 0.12 * B, rx: 1.38 * B, ry: 0.42 * B, tilt: 0.22 }), speed: -1.25, nodes: [1.2], pulse: -2.1 },
  { o: (B) => ({ cx: 0, cy: 0.3 * B, rx: 1.22 * B, ry: 0.24 * B, tilt: -0.05 }), speed: 0.6, nodes: [0.4, 3.6], pulse: 1.1 },
];
function rings(x: Ctx, B: number, k: number, t: number, layer: OrbFxLayer) {
  for (const ring of RINGS) {
    const o = ring.o(B);
    // The ring itself: a faint, even thread.
    strand(x, o, 0, TAU, layer, 0.012 * B, 0.012 * B, 0.5 * k, 0.5 * k);
    // A pulse running along it.
    const p = t * ring.pulse;
    strand(x, o, p - 0.9, p, layer, 0.008 * B, 0.022 * B, 0, 0.6 * k);
    for (const n0 of ring.nodes) node(x, o, n0 + t * ring.speed, layer, 0.04 * B, k);
  }
}

/**
 * How the orb is moving, for the effects that follow its body: where it is in its float (`rise`, 0
 * at the bottom of a breath, 1 at the top), and how far a slower follower trails behind it (`lag`,
 * in balls: + below the body).
 */
export interface OrbFxMotion {
  rise: number;
  lag: number;
}

/**
 * Meditating: behind it a soft aura in two rings of light that swell as it rises on an in-breath and
 * settle as it sinks, trailing the body a touch (the outer ring more), and under it a soft pool of
 * light on the air that brightens and spreads as it sinks toward it and draws in as it rises.
 */
function aura(x: Ctx, B: number, k: number, t: number, m: OrbFxMotion) {
  const rise = clamp(m.rise, 0, 1);
  x.save();
  for (const [r, a, trail] of [[1.82, 0.13, 1.3], [1.42, 0.17, 0.7]] as const) {
    const rr = r * B * (1 + 0.06 * rise);
    const cy = m.lag * trail * B;
    const g = x.createRadialGradient(0, cy, rr * 0.55, 0, cy, rr);
    g.addColorStop(0, `rgba(225,242,255,${(a * k).toFixed(3)})`);
    g.addColorStop(0.88, `rgba(225,242,255,${(a * k * (0.82 + 0.18 * rise)).toFixed(3)})`);
    g.addColorStop(1, "rgba(225,242,255,0)");
    x.fillStyle = g;
    x.beginPath();
    x.arc(0, cy, rr, 0, TAU);
    x.fill();
  }
  x.restore();

  // The pool beneath stays on the same air while the body rises and sinks above it.
  x.save();
  const near = 1 - rise;
  const size = 0.62 + 0.2 * near;
  // It stays put while the body rises and sinks above it (the float is 0.072 balls top to bottom).
  x.translate(0, (1.5 + 0.072 * rise) * B);
  x.scale(1, 0.16);
  const R0 = size * B;
  const pool = x.createRadialGradient(0, 0, 0, 0, 0, R0);
  pool.addColorStop(0, `rgba(255,255,255,${(k * (0.3 + 0.25 * near)).toFixed(3)})`);
  pool.addColorStop(0.5, `rgba(210,235,255,${(k * (0.12 + 0.14 * near)).toFixed(3)})`);
  pool.addColorStop(1, "rgba(210,235,255,0)");
  x.fillStyle = pool;
  x.beginPath();
  x.arc(0, 0, R0, 0, TAU);
  x.fill();
  x.restore();
}

/** Draws every effect that is showing, at its amount (0..1), on one layer, following the body's motion. */
export function drawOrbFx(
  x: Ctx, B: number, amounts: Record<OrbFx, number>, t: number, layer: OrbFxLayer,
  motion: OrbFxMotion = { rise: 0.5, lag: 0 },
) {
  if (amounts.aura > 0 && layer === "back") aura(x, B, amounts.aura, t, motion);
  if (amounts.rings > 0) rings(x, B, amounts.rings, t, layer);
  if (amounts.trail > 0) trail(x, B, amounts.trail, t, layer);
  if (amounts.bubble > 0 && layer === "front") bubble(x, B, amounts.bubble, t);
}
