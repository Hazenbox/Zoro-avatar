/**
 * The ghost's face: glossy black bead eyes, a small open smile with a pink
 * tongue, and a blush on each cheek, as on the reference.
 *
 * Each feature is painted in 2D in the plane of the head's surface where it
 * sits (the caller sets the transform from ghost-gl's `ghostFacePoint`), so
 * it wraps round the head and foreshortens as the ghost turns. Everything is
 * in R, centred on the feature.
 *
 * The eyes carry every state: beads at rest, bigger when surprised, a sheet
 * lid half over them when unimpressed, happy arcs, sleepy curves, and hearts,
 * stars, spirals and crosses for the rest.
 */

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

export type GhostEyeShape =
  | "pill" | "wide" | "happy" | "closed" | "half" | "x" | "spiral" | "heart" | "star" | "wink"
  | "excited" | "confused";

const TAU = Math.PI * 2;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const INK = "rgb(14,12,16)";
const CLOTH = "rgb(236,232,226)";

function heart(x: Ctx, s: number) {
  x.beginPath();
  x.moveTo(0, s * 0.38);
  x.bezierCurveTo(-s * 1.05, -s * 0.15, -s * 0.5, -s * 0.95, 0, -s * 0.38);
  x.bezierCurveTo(s * 0.5, -s * 0.95, s * 1.05, -s * 0.15, 0, s * 0.38);
  x.closePath();
}

function star(x: Ctx, ro: number, ri: number) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? ri : ro;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
}

/** A glossy black bead: deep black, a soft lift at its top, the cloth reflected along its bottom, two catchlights. */
function bead(x: Ctx, rx: number, ry: number, gx: number, gy: number) {
  const g = x.createRadialGradient(-rx * 0.25, -ry * 0.35, 0, 0, 0, Math.max(rx, ry) * 1.05);
  g.addColorStop(0, "rgb(52,50,58)");
  g.addColorStop(0.55, "rgb(16,14,18)");
  g.addColorStop(1, "rgb(4,4,6)");
  x.fillStyle = g;
  x.beginPath();
  x.ellipse(0, 0, rx, ry, 0, 0, TAU);
  x.fill();
  // The white cloth round it, reflected along its lower edge.
  x.save();
  x.beginPath();
  x.ellipse(0, 0, rx, ry, 0, 0, TAU);
  x.clip();
  const rim = x.createRadialGradient(0, -ry * 0.5, ry * 1.1, 0, -ry * 0.5, ry * 1.55);
  rim.addColorStop(0, "rgba(200,196,206,0)");
  rim.addColorStop(1, "rgba(200,196,206,0.45)");
  x.fillStyle = rim;
  x.fillRect(-rx, -ry, 2 * rx, 2 * ry);
  x.restore();
  x.fillStyle = "rgba(255,255,255,0.96)";
  x.beginPath();
  x.ellipse(-rx * 0.32 + gx, -ry * 0.36 + gy, rx * 0.3, ry * 0.26, -0.5, 0, TAU);
  x.fill();
  x.beginPath();
  x.arc(rx * 0.34 + gx * 0.5, ry * 0.32 + gy * 0.5, rx * 0.11, 0, TAU);
  x.fill();
}

/** Paints one eye at the origin, for the side `sd` (-1 on our left, 1 on our right). */
export function paintGhostEye(x: Ctx, R: number, sd: number, shape: GhostEyeShape, open: number, es: number, gazeX: number, gazeY: number, t: number) {
  if (shape === "wink") shape = sd > 0 ? "happy" : "pill";
  const k = clamp(es, 0.8, 1.4);
  const rx = 0.1 * R * k;
  const ry = 0.112 * R * k;
  x.save();
  x.lineCap = "round";
  x.lineJoin = "round";
  x.strokeStyle = INK;
  const closed = (up: boolean) => {
    x.lineWidth = 0.028 * R;
    x.beginPath();
    if (up) x.arc(0, ry * 0.5, rx * 1.05, Math.PI * 1.15, Math.PI * 1.85);
    else x.arc(0, -ry * 0.35, rx * 1.05, Math.PI * 0.15, Math.PI * 0.85);
    x.stroke();
  };
  // A blink squeezes any open eye shut for a moment.
  const blink = clamp(open, 0, 1);
  switch (shape) {
    case "happy":
      closed(true);
      break;
    case "closed":
      closed(false);
      break;
    case "excited":
      x.lineWidth = 0.028 * R;
      x.beginPath();
      x.moveTo(-sd * rx * 0.7, -ry * 0.75);
      x.lineTo(sd * rx * 0.6, 0);
      x.lineTo(-sd * rx * 0.7, ry * 0.75);
      x.stroke();
      break;
    case "x":
      x.lineWidth = 0.026 * R;
      for (const d of [1, -1]) {
        x.beginPath();
        x.moveTo(-rx * 0.75, -rx * 0.75 * d);
        x.lineTo(rx * 0.75, rx * 0.75 * d);
        x.stroke();
      }
      break;
    case "spiral":
      x.lineWidth = 0.018 * R;
      x.beginPath();
      for (let a = 0; a < 4.4 * Math.PI; a += 0.2) {
        const r = rx * (0.08 + a * 0.075);
        const aa = a + t * 9 * sd;
        if (a === 0) x.moveTo(Math.cos(aa) * r, Math.sin(aa) * r);
        else x.lineTo(Math.cos(aa) * r, Math.sin(aa) * r);
      }
      x.stroke();
      break;
    case "heart":
      x.fillStyle = "#ff4f73";
      heart(x, rx * 1.45);
      x.fill();
      x.fillStyle = "rgba(255,255,255,0.8)";
      x.beginPath();
      x.ellipse(-rx * 0.45, -ry * 0.45, rx * 0.2, ry * 0.14, -0.6, 0, TAU);
      x.fill();
      break;
    case "star":
      x.fillStyle = "#f7b32b";
      x.rotate(t * 1.5 * sd);
      star(x, rx * 1.35, rx * 0.6);
      x.fill();
      break;
    default: {
      if (blink < 0.25) {
        closed(false);
        break;
      }
      const big = shape === "wide" ? 1.18 : 1;
      const gx = clamp(gazeX, -1, 1) * rx * 0.18;
      const gy = clamp(gazeY, -1, 1) * ry * 0.14;
      x.save();
      x.scale(1, blink);
      bead(x, rx * big, ry * big, gx, gy);
      x.restore();
      // Unimpressed: the sheet hangs over the top half, a flat, unbothered lid; confused, on one side only.
      const lid = shape === "half" ? 0.5 : shape === "confused" && sd < 0 ? 0.45 : 0;
      if (lid > 0) {
        const edge = -ry + 2 * ry * lid;
        x.fillStyle = CLOTH;
        x.beginPath();
        x.moveTo(-rx * 1.4, -ry * 1.5);
        x.lineTo(rx * 1.4, -ry * 1.5);
        x.lineTo(rx * 1.4, edge + sd * 0.1 * ry);
        x.lineTo(-rx * 1.4, edge - sd * 0.1 * ry);
        x.closePath();
        x.fill();
        x.strokeStyle = "rgba(120,110,110,0.55)";
        x.lineWidth = 0.008 * R;
        x.beginPath();
        x.moveTo(-rx * 1.05, edge - sd * 0.08 * ry);
        x.lineTo(rx * 1.05, edge + sd * 0.08 * ry);
        x.stroke();
      }
    }
  }
  x.restore();
}

export type GhostMouth = "smile" | "talk" | "flat" | "o" | "frown";

/** Paints the mouth at the origin: an open smile with a pink tongue, or the state's own. `m` is how open, 0..1. */
export function paintGhostMouth(x: Ctx, R: number, kind: GhostMouth, m: number) {
  x.save();
  x.lineCap = "round";
  if (kind === "flat") {
    x.strokeStyle = "rgb(60,30,34)";
    x.lineWidth = 0.016 * R;
    x.beginPath();
    x.moveTo(-0.035 * R, 0);
    x.lineTo(0.035 * R, 0);
    x.stroke();
    x.restore();
    return;
  }
  if (kind === "frown") {
    x.strokeStyle = "rgb(60,30,34)";
    x.lineWidth = 0.016 * R;
    x.beginPath();
    x.arc(0, 0.035 * R, 0.04 * R, Math.PI * 1.2, Math.PI * 1.8);
    x.stroke();
    x.restore();
    return;
  }
  // An open "D" turned over: a gently curved top, a round bottom; wider when it talks.
  const w = (kind === "o" ? 0.045 : 0.085 + 0.015 * m) * R;
  const h = (kind === "o" ? 0.048 : kind === "talk" ? 0.035 + 0.08 * m : 0.1) * R;
  const mouth = new Path2D();
  if (kind === "o") {
    mouth.ellipse(0, h * 0.5, w, h, 0, 0, TAU);
  } else {
    mouth.moveTo(-w, -h * 0.15);
    mouth.quadraticCurveTo(0, h * 0.12, w, -h * 0.15);
    mouth.bezierCurveTo(w * 0.95, h * 0.9, -w * 0.95, h * 0.9, -w, -h * 0.15);
    mouth.closePath();
  }
  const g = x.createLinearGradient(0, -h * 0.2, 0, h);
  g.addColorStop(0, "rgb(70,18,26)");
  g.addColorStop(1, "rgb(120,34,42)");
  x.fillStyle = g;
  x.fill(mouth);
  if (kind !== "o") {
    x.save();
    x.clip(mouth);
    x.fillStyle = "rgb(255,128,140)";
    x.beginPath();
    x.ellipse(w * 0.05, h * 0.78, w * 0.62, h * 0.42, 0, 0, TAU);
    x.fill();
    x.restore();
  }
  // A soft shade on the cloth just above it, where the lip turns in.
  x.strokeStyle = "rgba(120,80,80,0.25)";
  x.lineWidth = 0.008 * R;
  x.stroke(mouth);
  x.restore();
}

/** A soft pink blush on one cheek; `k` 0..1 how strong. */
export function paintGhostBlush(x: Ctx, R: number, k: number) {
  const r = 0.13 * R;
  x.save();
  x.scale(1, 0.72);
  const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(255,120,138,${0.5 * k})`);
  g.addColorStop(0.6, `rgba(255,140,150,${0.22 * k})`);
  g.addColorStop(1, "rgba(255,150,160,0)");
  x.fillStyle = g;
  x.fillRect(-r, -r, 2 * r, 2 * r);
  x.restore();
}

/**
 * Where WebGL2 is missing: the ghost's shape in 2D, a soft lit sheet with a
 * wavy hem, so the face still has somewhere to sit. Centred on its middle.
 */
export function paintGhostFlat(x: Ctx, R: number, t: number, armL: number, armR: number) {
  const p = new Path2D();
  const hem = 1.1 * R;
  p.moveTo(-0.6 * R, -0.5 * R);
  p.bezierCurveTo(-0.62 * R, -1.45 * R, 0.62 * R, -1.45 * R, 0.6 * R, -0.5 * R);
  p.bezierCurveTo(0.62 * R, 0.1 * R, 0.85 * R, 0.6 * R, 0.92 * R, hem);
  for (let i = 0; i <= 5; i++) {
    const xx = 0.92 * R - (i / 5) * 1.84 * R;
    const yy = hem + Math.sin(i * 1.7 + t * 1.3) * 0.05 * R;
    p.quadraticCurveTo(xx + 0.18 * R, yy + 0.12 * R, xx, yy);
  }
  p.bezierCurveTo(-0.85 * R, 0.6 * R, -0.62 * R, 0.1 * R, -0.6 * R, -0.5 * R);
  p.closePath();
  for (const [sd, lift] of [[-1, armL], [1, armR]] as const) {
    p.moveTo(sd * 0.5 * R, -0.1 * R);
    p.ellipse(sd * 0.75 * R, -0.12 * R - Math.sin(lift) * 0.25 * R, 0.24 * R, 0.15 * R, -sd * lift, 0, TAU);
  }
  x.save();
  x.shadowColor = "rgba(255,200,140,0.55)";
  x.shadowBlur = 0.25 * R * (Math.hypot(x.getTransform().a, x.getTransform().b) || 1);
  const g = x.createRadialGradient(-0.25 * R, -0.9 * R, 0, 0, -0.2 * R, 1.6 * R);
  g.addColorStop(0, "rgb(252,250,246)");
  g.addColorStop(0.7, "rgb(226,220,212)");
  g.addColorStop(1, "rgb(196,186,176)");
  x.fillStyle = g;
  x.fill(p, "nonzero");
  x.restore();
}
