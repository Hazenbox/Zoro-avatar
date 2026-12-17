/**
 * The orb's face: two small matte black dots, as on the reference, and no
 * mouth until it speaks.
 *
 * Each feature is painted in 2D in the plane of the ball's surface where it
 * sits (the caller sets the transform from orb-gl's `orbFacePoint`), so it
 * wraps round the ball and foreshortens as it turns. Everything is in R,
 * centred on the feature.
 *
 * The dots carry the plain states; the rest (hearts, stars, spirals, happy
 * arcs) borrow the ghost's eye shapes, drawn to the dots' size.
 */

import { paintGhostEye, type GhostEyeShape } from "./ghost-face";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const INK = "rgb(12,12,16)";

/** One dot: matte black, the faintest lift where the light falls. */
function dot(x: Ctx, r: number, gx: number, gy: number) {
  const g = x.createRadialGradient(r * 0.3 + gx, -r * 0.35 + gy, 0, 0, 0, r);
  g.addColorStop(0, "rgb(44,46,54)");
  g.addColorStop(0.6, "rgb(14,14,18)");
  g.addColorStop(1, "rgb(6,6,8)");
  x.fillStyle = g;
  x.beginPath();
  x.arc(0, 0, r, 0, TAU);
  x.fill();
}

/** Paints one eye at the origin, for the side `sd` (-1 on our left, 1 on our right). */
export function paintOrbEye(x: Ctx, R: number, sd: number, shape: GhostEyeShape, open: number, es: number, gazeX: number, gazeY: number, t: number) {
  const k = clamp(es, 0.8, 1.4);
  const r = 0.036 * R * k;
  // Confused is its own dots too, one squinting and one wide (the ghost's version has a cloth lid).
  const plain = shape === "pill" || shape === "wide" || shape === "half" || shape === "confused" || (shape === "wink" && sd < 0);
  if (!plain) {
    // The other shapes, from the ghost's set, brought down to the dots' size.
    x.save();
    x.scale(0.42, 0.42);
    paintGhostEye(x, R, sd, shape, open, es, gazeX, gazeY, t);
    x.restore();
    return;
  }
  const blink = clamp(open, 0, 1);
  x.save();
  if (blink < 0.25) {
    x.strokeStyle = INK;
    x.lineCap = "round";
    x.lineWidth = 0.014 * R;
    x.beginPath();
    x.moveTo(-r * 1.1, 0);
    x.lineTo(r * 1.1, 0);
    x.stroke();
    x.restore();
    return;
  }
  const big = shape === "wide" ? 1.3 : shape === "confused" && sd < 0 ? 1.2 : 1;
  const gx = clamp(gazeX, -1, 1) * r * 0.15;
  const gy = clamp(gazeY, -1, 1) * r * 0.15;
  // Unimpressed: only the lower half shows, flat across the top; confused, the right eye squints.
  const lid = shape === "half" ? 0.45 : shape === "confused" && sd > 0 ? 0.4 : 0;
  if (lid > 0) {
    x.beginPath();
    x.rect(-r * 2, -r * big + 2 * r * big * lid, r * 4, r * 4);
    x.clip();
  }
  x.scale(1, blink);
  dot(x, r * big, gx, gy);
  x.restore();
}

/** The mouth, only while it speaks or is startled: a small dark oval, `m` how open, 0..1. */
export function paintOrbMouth(x: Ctx, R: number, m: number) {
  const w = (0.03 + 0.012 * m) * R;
  const h = (0.008 + 0.04 * m) * R;
  x.save();
  x.fillStyle = "rgb(18,22,44)";
  x.beginPath();
  x.ellipse(0, 0, w, h, 0, 0, TAU);
  x.fill();
  x.restore();
}

/**
 * Where WebGL2 is missing: the orb's shape in 2D, a shaded blue ball on
 * thin legs, its arms as soft strokes, so the face still has somewhere to
 * sit. Centred on the ball, with `S` its radius in R.
 */
export function paintOrbFlat(x: Ctx, R: number, S: number, floor: number, armL: number, armR: number) {
  const r = S * R;
  x.save();
  x.lineCap = "round";
  x.strokeStyle = "rgb(178,214,255)";
  x.lineWidth = 0.16 * r;
  for (const sd of [-1, 1]) {
    x.beginPath();
    x.moveTo(sd * 0.225 * r, 0.7 * r);
    x.lineTo(sd * 0.225 * r, (floor - 0.12) * r);
    x.stroke();
    x.fillStyle = "rgb(178,214,255)";
    x.beginPath();
    x.ellipse(sd * 0.235 * r, (floor - 0.085) * r, 0.135 * r, 0.09 * r, 0, 0, TAU);
    x.fill();
  }
  for (const [sd, a] of [[-1, armL], [1, armR]] as const) {
    const len = 0.6 + 0.24 * clamp((a - 0.8) / 1.6, 0, 1);
    const hx = sd * (0.72 + Math.sin(a) * len) * r;
    const hy = (0.3 + Math.cos(a) * len) * r;
    x.beginPath();
    x.moveTo(sd * 0.72 * r, 0.3 * r);
    x.lineTo(hx, hy);
    x.stroke();
    x.beginPath();
    x.arc(hx, hy, 0.118 * r, 0, TAU);
    x.fill();
  }
  const g = x.createRadialGradient(0.35 * r, -0.4 * r, 0, 0, 0, r);
  g.addColorStop(0, "rgb(186,228,255)");
  g.addColorStop(0.65, "rgb(96,172,255)");
  g.addColorStop(1, "rgb(64,150,255)");
  x.fillStyle = g;
  x.beginPath();
  x.arc(0, 0, r, 0, TAU);
  x.fill();
  x.restore();
}
