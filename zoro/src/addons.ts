/**
 * Things Zoro can wear: a visor, goggles, a headset and a knitted scarf.
 *
 * Add-ons are strictly additive. The engine draws none of this unless an
 * add-on is switched on, so with the set empty it looks exactly as it
 * always has. One palette across the set -- graphite, Violet and a single
 * cyan accent -- so any combination reads as one outfit: clean shapes, soft
 * light, one point of glow, nothing fussy. The scarf is knitted: every stitch
 * is drawn, so it reads as wool, not plastic.
 *
 * Everything is drawn in the engine's own frame (body centre at the origin,
 * squash already applied) from an AddonPose the engine hands over, so the
 * add-ons turn, tilt, hop and squash with it. Soft parts (the scarf's tail)
 * lag behind on the engine's spring.
 */

import { drawHeadsetSolid, headsetKey, headsetPxPerR, headsetRect, headsetTurn } from "./headset-gl";
import { WEAR_RECT, drawWearSolid, type WearPose } from "./wear-gl";
import { poseKey } from "./gl-core";

export type MascotAddon = "visor" | "goggles" | "studio" | "muffler";

export const MASCOT_ADDONS: readonly MascotAddon[] = [
  "visor",
  "goggles",
  "studio",
  "muffler",
];

export const ADDON_LABEL: Record<MascotAddon, string> = {
  visor: "Visor",
  goggles: "Goggles",
  studio: "Headset",
  muffler: "Scarf",
};

/** Pieces that sit in the same place: wearing one takes the other off. */
const RIVALS: readonly (readonly MascotAddon[])[] = [
  ["visor", "goggles"],
];

/**
 * A whole outfit from untrusted input (config, the API): known names only,
 * in wardrobe order, and never two rival pieces -- the earlier one wins.
 */
export function outfitOf(value: unknown): MascotAddon[] {
  return parseAddons(value).reduce<MascotAddon[]>((worn, a) => {
    const rivals = RIVALS.find((g) => g.includes(a)) ?? [];
    return rivals.some((r) => r !== a && worn.includes(r)) ? worn : [...worn, a];
  }, []);
}

/** Puts one add-on on or takes it off, swapping out whatever it would clash with. */
export function toggleAddon(
  worn: readonly MascotAddon[],
  addon: MascotAddon,
  on: boolean,
): MascotAddon[] {
  if (!on) return worn.filter((a) => a !== addon);
  const rivals = RIVALS.find((g) => g.includes(addon))?.filter((a) => a !== addon) ?? [];
  return MASCOT_ADDONS.filter((a) => a === addon || (worn.includes(a) && !rivals.includes(a)));
}

/** What to wear, from config: known names only, anything else ignored. */
export function parseAddons(value: unknown): MascotAddon[] {
  if (!Array.isArray(value)) return [];
  return MASCOT_ADDONS.filter((a) => value.includes(a));
}

type RGB = [number, number, number];
type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Where it is and how it is moving, in the engine's units (R = body radius). */
export type AddonPose = {
  R: number;
  /** Yaw and pitch of its face, in radians. */
  a: number;
  b: number;
  /** The face plate's centre, and its foreshortening as it turns. */
  fx: number;
  fy: number;
  ca: number;
  cb: number;
  /** Its head tilt, radians. */
  tilt: number;
  /** Spring lag of soft parts, -1…1. */
  swayX: number;
  swayY: number;
  /** Where the scarf's tail has swung to, and how fast. */
  tailX: number;
  tailVX: number;
  /** Seconds, for anything that breathes. */
  t: number;
  /** The louder of its voice and the room, 0…1. */
  level: number;
  /** Whose pose it is, for anything drawn ahead of time and kept between frames (the headset). */
  owner?: object;
  /**
   * The 3D classic head: everything it wears is built in 3D (headset-gl, wear-gl), turned with it
   * to any angle. With it, its face's own roll (its features' tilt) and the flat face drawing the
   * visor's glowing eyes are read from, covering ±faceExt R of its front.
   */
  full3d?: boolean;
  /** How its eyes look now, so what shows them (the 3D visor) is redrawn only when they change. */
  eyes?: string;
  /**
   * Its fur is drawn on the GPU and given the headset (body-gl), so the headset is drawn whole under
   * it and the fur takes care of what is in front. Set by the engine.
   */
  merged?: boolean;
  /** Its fur's colour, sRGB 0..1, for the light it bounces onto what it wears. */
  furColor?: [number, number, number];
  /** Its fur's pile length in R (0 or none: no fur), whose fluff the headset is sized to sit on (headsetFit). */
  fur?: number;
  faceRoll?: number;
  face?: HTMLCanvasElement | null;
  faceExt?: number;
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const rgba = (c: RGB, a = 1) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${clamp(a, 0, 1)})`;

const ACCENT: RGB = [96, 226, 255];
const VIOLET_HI: RGB = [154, 128, 255];
const VIOLET: RGB = [106, 74, 240];
const VIOLET_LO: RGB = [52, 30, 160];
const SHADOW: RGB = [12, 10, 40];

/** The visor's eyes: lit from inside rather than inked. */
export const LED_CORE = "rgb(206,250,255)";
export const LED_GLOW = "rgba(80,220,255,0.9)";

/* ------------------------------------------------------------------------ */
/* Visor: one sweep of smoked glass across both eyes, which glow through.    */
/* Drawn in the face-plate frame (origin at the plate, turned with it).     */
/* ------------------------------------------------------------------------ */

const VISOR = { w: 1.4, h: 0.44, y: -0.045 };

function visorPath(x: Ctx, R: number, ca: number, cb: number) {
  const W = VISOR.w * R * ca;
  const H = VISOR.h * R * cb;
  const y = VISOR.y * R * cb;
  const r = H / 2;
  x.beginPath();
  x.moveTo(-W / 2 + r, y - H / 2);
  // A slight wrap: the top edge lifts toward the middle, the bottom dips.
  x.quadraticCurveTo(0, y - H / 2 - 0.05 * R * cb, W / 2 - r, y - H / 2);
  x.arc(W / 2 - r, y, r, -Math.PI / 2, Math.PI / 2);
  x.quadraticCurveTo(0, y + H / 2 + 0.03 * R * cb, -W / 2 + r, y + H / 2);
  x.arc(-W / 2 + r, y, r, Math.PI / 2, Math.PI * 1.5);
  x.closePath();
}

/** Strap and glass, under the eyes. The engine draws the glowing eyes next. */
export function drawVisorUnder(x: Ctx, p: AddonPose) {
  const { R, ca, cb } = p;
  const W = VISOR.w * R * ca;
  const y = VISOR.y * R * cb;

  // Contact shadow on the plate, then the glass.
  x.save();
  x.shadowColor = rgba(SHADOW, 0.4);
  x.shadowBlur = 0.07 * R;
  x.shadowOffsetY = 0.03 * R;
  visorPath(x, R, ca, cb);
  x.fillStyle = "rgb(14,15,26)";
  x.fill();
  x.restore();

  visorPath(x, R, ca, cb);
  const H = VISOR.h * R * cb;
  const g = x.createLinearGradient(0, y - H / 2, 0, y + H / 2);
  g.addColorStop(0, "rgb(44,46,72)");
  g.addColorStop(0.55, "rgb(20,21,36)");
  g.addColorStop(1, "rgb(10,11,20)");
  x.fillStyle = g;
  x.fill();
  // A faint iridescent tint across the glass: violet to cyan.
  const tint = x.createLinearGradient(-W / 2, 0, W / 2, 0);
  tint.addColorStop(0, rgba(VIOLET, 0.28));
  tint.addColorStop(0.5, rgba(VIOLET, 0));
  tint.addColorStop(1, rgba(ACCENT, 0.18));
  x.fillStyle = tint;
  x.fill();
}

/** Reflections and edge light, over the eyes. */
export function drawVisorOver(x: Ctx, p: AddonPose) {
  const { R, ca, cb } = p;
  const W = VISOR.w * R * ca;
  const H = VISOR.h * R * cb;
  const y = VISOR.y * R * cb;

  x.save();
  visorPath(x, R, ca, cb);
  x.clip();
  // Two clean diagonal sheens, the broad one and a thin echo.
  x.fillStyle = "rgba(255,255,255,0.10)";
  x.beginPath();
  x.moveTo(-W * 0.36, y - H);
  x.lineTo(-W * 0.18, y - H);
  x.lineTo(-W * 0.4, y + H);
  x.lineTo(-W * 0.58, y + H);
  x.closePath();
  x.fill();
  x.fillStyle = "rgba(255,255,255,0.07)";
  x.beginPath();
  x.moveTo(-W * 0.12, y - H);
  x.lineTo(-W * 0.07, y - H);
  x.lineTo(-W * 0.29, y + H);
  x.lineTo(-W * 0.34, y + H);
  x.closePath();
  x.fill();
  // A soft top-light inside the glass.
  const top = x.createLinearGradient(0, y - H / 2, 0, y);
  top.addColorStop(0, "rgba(255,255,255,0.16)");
  top.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = top;
  x.fillRect(-W, y - H, 2 * W, H);
  x.restore();

  // Edge: a hairline rim, brighter along the top.
  visorPath(x, R, ca, cb);
  x.strokeStyle = "rgba(255,255,255,0.16)";
  x.lineWidth = 0.01 * R;
  x.stroke();
  x.beginPath();
  x.moveTo(-W / 2 + H * 0.5, y - H / 2 + 0.006 * R);
  x.quadraticCurveTo(0, y - H / 2 - 0.044 * R * cb, W / 2 - H * 0.5, y - H / 2 + 0.006 * R);
  x.strokeStyle = "rgba(255,255,255,0.42)";
  x.lineWidth = 0.012 * R;
  x.lineCap = "round";
  x.stroke();

  // The one accent: a thin cyan line along the lower edge.
  x.save();
  x.shadowColor = LED_GLOW;
  x.shadowBlur = 0.05 * R;
  x.beginPath();
  x.moveTo(-W / 2 + H * 0.6, y + H / 2 - 0.004 * R);
  x.quadraticCurveTo(0, y + H / 2 + 0.026 * R * cb, W / 2 - H * 0.6, y + H / 2 - 0.004 * R);
  x.strokeStyle = rgba(ACCENT, 0.55);
  x.lineWidth = 0.008 * R;
  x.stroke();
  x.restore();
}

/* ------------------------------------------------------------------------ */
/* Knitwear: the scarf is wool. Every stitch is a small V of two strands,     */
/* laid out row by row and column by column on the head's own curve, so the  */
/* knit turns with it. Edges are fuzzy, as wool is.                          */
/* ------------------------------------------------------------------------ */

/** A repeatable pseudo-random number in 0…1, so the fuzz never flickers. */
const hash = (i: number) => {
  const v = Math.sin(i * 127.1 + 311.7) * 43758.5453;
  return v - Math.floor(v);
};

/** One knitted stitch: a V of two slanted strands, lit on the left and shaded on the right. */
function stitch(x: Ctx, X: number, Y: number, w: number, h: number, lw: number, lit: string, shade: string) {
  x.lineCap = "round";
  x.lineWidth = lw;
  x.strokeStyle = shade;
  x.beginPath();
  x.moveTo(X + w / 2, Y - h / 2);
  x.lineTo(X, Y + h / 2);
  x.stroke();
  x.strokeStyle = lit;
  x.beginPath();
  x.moveTo(X - w / 2, Y - h / 2);
  x.lineTo(X, Y + h / 2);
  x.stroke();
}

/** Loose fibres standing off an edge, given points on it and their outward directions. */
function fuzz(x: Ctx, R: number, pts: readonly (readonly [number, number, number, number])[], seed: number, colors: readonly string[], len: number) {
  x.lineCap = "round";
  x.lineWidth = 0.011 * R;
  pts.forEach(([px, py, nx, ny], i) => {
    const l = len * R * (0.45 + hash(seed + i));
    const bend = (hash(seed + i * 7.3) - 0.5) * 0.9;
    x.strokeStyle = colors[i % colors.length];
    x.beginPath();
    x.moveTo(px - nx * 0.012 * R, py - ny * 0.012 * R);
    x.lineTo(px + (nx - ny * bend) * l, py + (ny + nx * bend) * l);
    x.stroke();
  });
}

const WOOL_LIT = rgba(VIOLET_HI, 0.92);
const WOOL_SHADE = rgba(VIOLET_LO, 0.7);
const FIBRES = [rgba(VIOLET_HI, 0.6), rgba(VIOLET, 0.65), rgba(VIOLET_LO, 0.4)];

/* ------------------------------------------------------------------------ */
/* Scarf: two chunky knitted wraps round its lower half, a tail hanging with  */
/* a fringe, swaying when it moves.                                           */
/* ------------------------------------------------------------------------ */

function drawMuffler(x: Ctx, p: AddonPose) {
  const { R, a, swayY, tilt } = p;
  // It follows its head a little: the wraps shift toward where it looks and
  // rise and fall with its chin.
  const topY = 0.5 * R + p.fy * 0.5;
  x.save();
  x.translate(p.fx * 0.2, 0);
  const half = (yy: number) => 1.03 * R * Math.sqrt(Math.max(0, 1 - (yy / R) ** 2)) + 0.06 * R;

  // One knitted wrap: a soft tube with stitches across its thickness.
  const wrap = (y0: number, T: number, sag: number, phase: number, seed: number) => {
    const y1 = y0 + T;
    const xt = half(y0);
    const xb = half(y1);
    const xm = (xt + xb) / 2;
    const topAt = (u: number) => y0 + (sag * (1 - u * u)) / 2;
    const botAt = (u: number) => y1 + (1.2 * sag * (1 - u * u)) / 2;
    const band = new Path2D();
    band.moveTo(-xt, y0);
    band.quadraticCurveTo(0, y0 + sag, xt, y0);
    band.quadraticCurveTo(xt + 0.035 * R, (y0 + y1) / 2, xb, y1);
    band.quadraticCurveTo(0, y1 + 1.2 * sag, -xb, y1);
    band.quadraticCurveTo(-xt - 0.035 * R, (y0 + y1) / 2, -xt, y0);
    band.closePath();

    x.save();
    x.shadowColor = rgba(SHADOW, 0.42);
    x.shadowBlur = 0.07 * R;
    x.shadowOffsetY = 0.03 * R;
    const g = x.createLinearGradient(0, y0, 0, y1 + sag);
    g.addColorStop(0, rgba(VIOLET_HI));
    g.addColorStop(0.5, rgba(VIOLET));
    g.addColorStop(1, rgba(VIOLET_LO));
    x.fillStyle = g;
    x.fill(band);
    x.restore();

    x.save();
    x.clip(band);
    const cols = 26;
    const per = 3;
    for (let c = 0; c < cols; c++) {
      const th = (c / cols) * Math.PI * 2 + a + phase;
      const ct = Math.cos(th);
      if (ct < 0.05) continue;
      const X = Math.sin(th) * xm;
      const u = clamp(X / xt, -1, 1);
      const w = xm * ((Math.PI * 2) / cols) * ct * 0.98;
      if (w < 0.012 * R) continue;
      const top = topAt(u);
      const bot = botAt(u);
      for (let r = 0; r < per; r++) {
        const yy = top + ((bot - top) * (r + 0.5)) / per;
        stitch(x, X, yy, w, ((bot - top) / per) * 1.25, Math.max(0.013 * R, 0.034 * R * Math.sqrt(ct)), WOOL_LIT, WOOL_SHADE);
      }
    }
    // A rounded tube: a light along its top, a core shadow below, darker where it turns away.
    const tube = x.createLinearGradient(0, y0, 0, y1 + sag);
    tube.addColorStop(0, "rgba(255,255,255,0.2)");
    tube.addColorStop(0.3, "rgba(255,255,255,0)");
    tube.addColorStop(0.75, "rgba(10,0,40,0)");
    tube.addColorStop(1, "rgba(10,0,40,0.38)");
    x.fillStyle = tube;
    x.fillRect(-1.3 * R, y0 - 0.1 * R, 2.6 * R, T + 0.3 * R);
    const side = x.createLinearGradient(-xt, 0, xt, 0);
    side.addColorStop(0, "rgba(10,0,40,0.5)");
    side.addColorStop(0.25, "rgba(10,0,40,0)");
    side.addColorStop(0.75, "rgba(10,0,40,0)");
    side.addColorStop(1, "rgba(10,0,40,0.4)");
    x.fillStyle = side;
    x.fillRect(-1.3 * R, y0 - 0.1 * R, 2.6 * R, T + 0.3 * R);
    x.restore();

    const e: [number, number, number, number][] = [];
    for (let i = 0; i < 46; i++) {
      const u = -0.95 + (1.9 * i) / 45;
      e.push([u * xt, topAt(u), 0, -1]);
      e.push([u * xb, botAt(u), 0, 1]);
    }
    fuzz(x, R, e, seed, FIBRES, 0.032);
  };

  // The back wrap sits a little higher, the front one over it, set half a stitch round.
  wrap(topY, 0.2 * R, 0.09 * R, 0, 200);
  wrap(topY + 0.14 * R, 0.21 * R, 0.1 * R, 0.12, 300);

  // The tail hangs from a knot at the front right. It is a soft strip on its
  // own, heavier spring: it swings from the knot, and its free end lags behind,
  // so it bends into a curve as it swings and straightens as it settles.
  const lon = 0.42 + a;
  if (Math.cos(lon) < 0.1) {
    x.restore();
    return;
  }
  const ax = Math.sin(lon) * 0.82 * R;
  const ay = topY + 0.27 * R;
  const L = (0.52 + swayY * 0.05 - Math.abs(p.tailX) * 0.03) * R;
  const swing = 0.08 + p.tailX * 0.55 - tilt;
  const bend = clamp(-p.tailVX * 0.045 - p.tailX * 0.12, -0.5, 0.5);
  x.save();
  x.translate(ax, ay);
  x.rotate(swing);
  const w0 = 0.25 * R;
  const w1 = 0.23 * R;
  const N = 14;
  // The strip's centre line, curving away from the knot more the further it goes.
  const mid = (f: number) => bend * L * f * f * 0.55;
  const wid = (f: number) => w0 + (w1 - w0) * f;
  const tail = new Path2D();
  for (let i = 0; i <= N; i++) {
    const f = i / N;
    const px = mid(f) - wid(f) / 2;
    if (i === 0) tail.moveTo(px, L * f);
    else tail.lineTo(px, L * f);
  }
  for (let i = N; i >= 0; i--) {
    const f = i / N;
    tail.lineTo(mid(f) + wid(f) / 2, L * f);
  }
  tail.closePath();
  x.save();
  x.shadowColor = rgba(SHADOW, 0.42);
  x.shadowBlur = 0.07 * R;
  x.shadowOffsetX = -0.025 * R;
  x.shadowOffsetY = 0.025 * R;
  const tg = x.createLinearGradient(-w0 / 2, 0, w0 / 2, 0);
  tg.addColorStop(0, rgba(VIOLET_LO));
  tg.addColorStop(0.45, rgba(VIOLET));
  tg.addColorStop(1, rgba(VIOLET_HI));
  x.fillStyle = tg;
  x.fill(tail);
  x.restore();
  x.save();
  x.clip(tail);
  // Knit rows down its length, two bands of a lighter yarn near the end.
  const rowsN = 12;
  for (let r = 0; r < rowsN; r++) {
    const f = (r + 0.5) / rowsN;
    const w = wid(f);
    for (let c = 0; c < 4; c++) {
      const X = mid(f) - w / 2 + (w * (c + 0.5)) / 4;
      stitch(x, X, L * f, (w / 4) * 0.96, (L / rowsN) * 1.2, 0.03 * R, WOOL_LIT, WOOL_SHADE);
    }
  }
  for (const f of [0.74, 0.83]) {
    x.fillStyle = "rgba(226,214,255,0.55)";
    x.fillRect(mid(f) - w0, L * f - 0.018 * R, 2 * w0, 0.036 * R);
  }
  const shade = x.createLinearGradient(-w0 / 2, 0, w0 / 2, 0);
  shade.addColorStop(0, "rgba(10,0,40,0.4)");
  shade.addColorStop(0.35, "rgba(10,0,40,0)");
  shade.addColorStop(0.8, "rgba(255,255,255,0.06)");
  shade.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = shade;
  x.fillRect(-w0 - Math.abs(mid(1)), 0, 2 * (w0 + Math.abs(mid(1))), L);
  x.restore();
  // The end: a fringe of strands that hang from it and trail with its swing.
  x.lineCap = "round";
  const endX = mid(1);
  for (let i = 0; i < 8; i++) {
    const fxp = endX - w1 * 0.44 + (i / 7) * w1 * 0.88;
    const trail = clamp(-p.tailVX * 0.012 + bend * 0.1, -0.06, 0.06) * R;
    x.lineWidth = 0.024 * R;
    x.strokeStyle = i % 2 ? rgba(VIOLET, 0.95) : rgba(VIOLET_HI, 0.95);
    x.beginPath();
    x.moveTo(fxp, L - 0.01 * R);
    x.quadraticCurveTo(fxp + trail * 0.4, L + 0.04 * R, fxp + trail, L + 0.085 * R + hash(i) * 0.02 * R);
    x.stroke();
  }
  x.restore();

  // The knot: a chunky twist of the same yarn.
  const kg = x.createRadialGradient(ax + 0.03 * R, ay - 0.05 * R, 0, ax, ay - 0.02 * R, 0.14 * R);
  kg.addColorStop(0, rgba(VIOLET_HI));
  kg.addColorStop(1, rgba(VIOLET_LO));
  x.save();
  x.shadowColor = rgba(SHADOW, 0.35);
  x.shadowBlur = 0.05 * R;
  x.fillStyle = kg;
  x.beginPath();
  x.ellipse(ax, ay - 0.02 * R, 0.115 * R, 0.09 * R, -0.2, 0, Math.PI * 2);
  x.fill();
  x.restore();
  for (let i = 0; i < 5; i++) {
    stitch(x, ax - 0.07 * R + i * 0.035 * R, ay - 0.04 * R + (i % 2) * 0.03 * R, 0.03 * R, 0.05 * R, 0.014 * R, WOOL_LIT, WOOL_SHADE);
  }
  x.restore();
}

/* ------------------------------------------------------------------------ */
/* Goggles: clear blue-grey glass in a glossy white frame, with a cut-out     */
/* for the bridge of the nose. Its own eyes show through, so every            */
/* expression still reads. Drawn in the face-plate frame, like the visor.    */
/* ------------------------------------------------------------------------ */

/*
 * The goggles move rigidly with its face plate, exactly as its eyes do, so
 * the shape stays clean and its eyes stay centred in the lenses at any
 * glance. Their outline is laid out flat (u across, v down, in R, around the
 * face plate's centre) and given only a gentle wrap: a wide cylinder
 * (GOGGLE_WRAP) that narrows the end turning away a touch. A tight wrap, or
 * tilting the ends with its pitch, bent the band out of shape at full turn.
 */
const GOGGLE = {
  halfW: 0.82,
  top: -0.43,
  bottom: 0.28,
  corner: 0.32, // pill-round ends
  arch: 0.03, // the top edge lifts a little toward the middle
  nose: 0.14, // how far the nose cut-out rises: a broad, shallow curve
  noseWidth: 0.27,
  rim: 0.042,
};
const GOGGLE_WRAP = 2.2;

type Pt = [number, number];

/** The flat outline, inset by `inset` (in R): inset by the rim's width, it is the glass. */
function gogglesOutline(inset: number): Pt[] {
  const g = GOGGLE;
  const W2 = g.halfW - inset;
  const v0 = (g.top + g.bottom) / 2;
  const H2 = (g.bottom - g.top) / 2 - inset;
  const r = Math.max(0.02, g.corner - inset * 0.6);
  const pts: Pt[] = [];
  const edge = (u0: number, v0_: number, u1: number, v1: number) => {
    const n = Math.max(2, Math.ceil(Math.hypot(u1 - u0, v1 - v0_) / 0.04));
    for (let i = 0; i < n; i++) pts.push([u0 + ((u1 - u0) * i) / n, v0_ + ((v1 - v0_) * i) / n]);
  };
  const corner = (cu: number, cv: number, a0: number, a1: number) => {
    for (let i = 0; i < 10; i++) {
      const a = a0 + ((a1 - a0) * i) / 10;
      pts.push([cu + Math.cos(a) * r, cv + Math.sin(a) * r]);
    }
  };
  const T = v0 - H2;
  const B = v0 + H2;
  edge(-W2 + r, T, W2 - r, T);
  corner(W2 - r, T + r, -Math.PI / 2, 0);
  edge(W2, T + r, W2, B - r);
  corner(W2 - r, B - r, 0, Math.PI / 2);
  edge(W2 - r, B, -W2 + r, B);
  corner(-W2 + r, B - r, Math.PI / 2, Math.PI);
  edge(-W2, B - r, -W2, T + r);
  corner(-W2 + r, T + r, Math.PI, Math.PI * 1.5);
  // Shape it: the top arches up a touch, the bottom rises for the nose.
  return pts.map(([u, v]) => {
    const across = 1 - Math.min(1, (u / W2) ** 2);
    if (v < v0) return [u, v - g.arch * across];
    const low = Math.min(1, Math.max(0, (v - v0) / H2)) ** 2;
    const noseRise = (g.nose - inset * 0.4) * Math.exp(-((u / g.noseWidth) ** 2));
    return [u, v - noseRise * low];
  });
}

/** A flat point (in R) placed on the goggles' cylinder and turned with it, in the face-plate frame. */
function wrapPoint(p: AddonPose, u: number, v: number): Pt {
  const { R, ca, cb } = p;
  const phi = Math.asin(Math.max(-0.99, Math.min(0.99, u / GOGGLE_WRAP)));
  const sag = GOGGLE_WRAP * (1 - Math.cos(phi)); // how far this point curves back from the plate
  return [(GOGGLE_WRAP * Math.sin(phi) * ca - sag * Math.sin(p.a)) * R, v * cb * R];
}

function wrapPath(p: AddonPose, pts: Pt[], path = new Path2D()): Path2D {
  pts.forEach(([u, v], i) => {
    const [x, y] = wrapPoint(p, u, v);
    if (i === 0) path.moveTo(x, y);
    else path.lineTo(x, y);
  });
  path.closePath();
  return path;
}

/** How much the surface at `u` is foreshortened on screen, for sizing things drawn on it. */
function wrapScale(p: AddonPose, u: number): number {
  const phi = Math.asin(Math.max(-0.99, Math.min(0.99, u / GOGGLE_WRAP)));
  return Math.max(0.15, p.ca - Math.tan(phi) * Math.sin(p.a));
}

/** Shadow on the plate and the glass, under the eyes. */
export function drawGogglesUnder(x: Ctx, p: AddonPose) {
  const { R } = p;
  const outer = wrapPath(p, gogglesOutline(0));
  const glass = wrapPath(p, gogglesOutline(GOGGLE.rim));

  x.save();
  x.shadowColor = rgba(SHADOW, 0.32);
  x.shadowBlur = 0.08 * R;
  x.shadowOffsetY = 0.035 * R;
  x.fillStyle = "rgb(205,210,222)";
  x.fill(outer);
  x.restore();

  // Glass: a darker grey-blue band at the top, clearing to lavender below.
  const g = x.createLinearGradient(0, GOGGLE.top * R, 0, GOGGLE.bottom * R);
  g.addColorStop(0, "rgb(80,90,118)");
  g.addColorStop(0.45, "rgb(134,148,184)");
  g.addColorStop(1, "rgb(188,203,234)");
  x.fillStyle = g;
  x.fill(glass);
  // The end turning away from the viewer darkens as the glass turns edge-on.
  const [lx] = wrapPoint(p, -GOGGLE.halfW, 0);
  const [rx] = wrapPoint(p, GOGGLE.halfW, 0);
  const wrap = x.createLinearGradient(lx, 0, rx, 0);
  const away = Math.sin(p.a);
  wrap.addColorStop(0, `rgba(30,40,70,${0.2 + Math.max(0, -away) * 0.2})`);
  wrap.addColorStop(0.2, "rgba(30,40,70,0)");
  wrap.addColorStop(0.8, "rgba(30,40,70,0)");
  wrap.addColorStop(1, `rgba(30,40,70,${0.16 + Math.max(0, away) * 0.2})`);
  x.fillStyle = wrap;
  x.fill(glass);
}

/** Light in the glass, then the thin white rim over its edge. */
export function drawGogglesOver(x: Ctx, p: AddonPose) {
  const { R } = p;
  const outer = wrapPath(p, gogglesOutline(0));
  const glass = wrapPath(p, gogglesOutline(GOGGLE.rim));

  x.save();
  x.clip(glass);
  // Sky along the top of the glass.
  const top = x.createLinearGradient(0, (GOGGLE.top + 0.02) * R, 0, (GOGGLE.top + 0.2) * R);
  top.addColorStop(0, "rgba(255,255,255,0.3)");
  top.addColorStop(1, "rgba(255,255,255,0)");
  x.fillStyle = top;
  x.fillRect(-1.5 * R, -0.6 * R, 3 * R, 0.5 * R);
  // Blue light caught inside each end, brighter on the left.
  for (const [sd, a] of [[-1, 1], [1, 0.55]] as const) {
    const u = sd * (GOGGLE.halfW - 0.11);
    const [ex, ey] = wrapPoint(p, u, -0.07);
    const k = wrapScale(p, u);
    const glow = x.createRadialGradient(ex, ey, 0.02 * R, ex, ey, 0.3 * R);
    glow.addColorStop(0, `rgba(160,205,255,${0.36 * a})`);
    glow.addColorStop(1, "rgba(160,205,255,0)");
    x.fillStyle = glow;
    x.fillRect(ex - 0.4 * R, ey - 0.45 * R, 0.8 * R, 0.9 * R);
    const streak = x.createLinearGradient(0, ey - 0.2 * R, 0, ey + 0.2 * R);
    streak.addColorStop(0, "rgba(195,228,255,0)");
    streak.addColorStop(0.5, `rgba(195,228,255,${a})`);
    streak.addColorStop(1, "rgba(195,228,255,0)");
    x.fillStyle = streak;
    x.beginPath();
    x.ellipse(ex - sd * 0.03 * R * k, ey, 0.038 * R * k, 0.22 * R, 0, 0, Math.PI * 2);
    x.fill();
  }
  x.restore();

  // A soft dark line where the glass meets the rim.
  x.strokeStyle = "rgba(40,50,80,0.35)";
  x.lineWidth = 0.01 * R;
  x.stroke(glass);

  // The rim: a thin glossy white band -- the outline minus the glass.
  const ring = wrapPath(p, gogglesOutline(0));
  wrapPath(p, gogglesOutline(GOGGLE.rim), ring);
  const rg = x.createLinearGradient(0, GOGGLE.top * R, 0, GOGGLE.bottom * R);
  rg.addColorStop(0, "rgb(255,255,255)");
  rg.addColorStop(0.6, "rgb(238,242,252)");
  rg.addColorStop(1, "rgb(202,211,234)");
  x.fillStyle = rg;
  x.fill(ring, "evenodd");
  // Gloss along the top of the rim.
  x.save();
  x.clip(ring, "evenodd");
  const gloss = new Path2D();
  for (let i = 0; i <= 24; i++) {
    const u = -0.55 * GOGGLE.halfW + (1.1 * GOGGLE.halfW * i) / 24;
    const across = 1 - (u / GOGGLE.halfW) ** 2;
    const [gx, gy] = wrapPoint(p, u, GOGGLE.top + GOGGLE.rim * 0.45 - GOGGLE.arch * across);
    if (i === 0) gloss.moveTo(gx, gy);
    else gloss.lineTo(gx, gy);
  }
  x.strokeStyle = "rgba(255,255,255,0.95)";
  x.lineWidth = 0.014 * R;
  x.lineCap = "round";
  x.stroke(gloss);
  x.restore();
  x.strokeStyle = "rgba(110,120,150,0.35)";
  x.lineWidth = 0.007 * R;
  x.stroke(outer);
}

/* ------------------------------------------------------------------------ */
/* Headset: soft, oversized over-ears, built as a small 3D model and turned */
/* with its head: one thick rounded band over the crown, a short connector  */
/* down each side, and two round, pillowy cups. Warm white with a hint of   */
/* lavender, satin rather than gloss. It sits clear of the fur and casts    */
/* nothing on it, so the face keeps its own light.                          */
/* ------------------------------------------------------------------------ */

/**
 * How the headset sits on its head. Everything is in R (the body's radius),
 * in the head's own frame: x toward the viewer's right, y down, z out of its face.
 * Change these to refit it; the engine turns it with the head either way.
 */
export const HEADSET_FIT = {
  /** Its size, 1 for the reference's. */
  scale: 1,
  /** Moved off its rest position, in R. */
  offset: { x: 0, y: 0, z: 0 },
  /** Turned on its own, in radians: forward/back about the ear axis (pitch), and side to side (roll). */
  pitch: 0,
  roll: 0,
};

/**
 * On fur the headset is sized up to sit on its fluff, not on the ball under it: only for a pile longer
 * than the reference's plush (about 0.1 R), by the extra length.
 */
const furFits = new Map<number, typeof HEADSET_FIT>();

/** The fit the headset is drawn with on a head whose pile is `fur` long (0 or none: no fur). */
export function headsetFit(fur: number | undefined): typeof HEADSET_FIT {
  if (!fur) return HEADSET_FIT;
  const f = HEADSET_FIT;
  const k = Math.round((1 + Math.max(0, fur - 0.1)) * 200) / 200;
  const have = furFits.get(k);
  if (have && have.offset === f.offset && have.pitch === f.pitch && have.roll === f.roll && have.scale === f.scale * k) return have;
  const made = { ...f, scale: f.scale * k };
  furFits.set(k, made);
  return made;
}

/*
 * The shape, measured pixel by pixel off the reference (in R), close to headset-gl's HEADSET_LIB:
 * - Each cup sits on its ear a little below the equator: a tall, soft housing block (radius
 *   0.455 R, 0.8 to 1.07 R out) whose inner face sinks into the fluff, and on it a smaller domed
 *   oval plate (radius 0.41 R) reaching 1.275 R out.
 * - A short stalk rises from the top of each cup into the rounded end of the band: a padded strip
 *   on an oval round the head (centre line 1.09 R out at the sides, 1.165 R up at the crown).
 */
const HS = {
  cupY: 0.035,
  /** The cup's profile, inner face to outer: [distance along the ear axis, radius]. The first 9 are the housing, the rest its plate. */
  profile: [
    [0.855, 0.0], [0.855, 0.345], [0.865, 0.39], [0.89, 0.43], [0.925, 0.45], [0.965, 0.455], [1.055, 0.455], [1.095, 0.443], [1.115, 0.41],
    [1.152, 0.404], [1.206, 0.372], [1.253, 0.314], [1.291, 0.235], [1.317, 0.14], [1.33, 0.0],
  ] as [number, number][],
  /** The band's centre line round the head's centre: this far out at the sides, this high at the crown. */
  bandR: 1.09,
  bandTop: 1.247,
  armX: 1.0,
  armBottom: -0.36,
  armTop: -0.6,
  band: { t: 0.166, w: 0.37 },
  arm: { t: 0.104, w: 0.2 },
  corner: 0.08,
};

type V3 = [number, number, number];
type Vert = { p: V3; n: V3 };
interface Face {
  /** Screen points, x0 y0 x1 y1 ... */
  pts: number[];
  z: number;
  fill: string;
  hidden: boolean;
}

const norm = (v: V3): V3 => {
  const l = Math.hypot(v[0], v[1], v[2]) || 1;
  return [v[0] / l, v[1] / l, v[2] / l];
};

// Satin lighting: a soft key from the upper left, a broad wrap, and only a faint sheen.
const KEY = norm([0.45, -0.72, 0.5]); // the key light, from the upper right (headset-gl's)
const HALF = norm([KEY[0], KEY[1], KEY[2] + 1]);
const LIT: V3 = [247, 241, 249];
const DIM: V3 = [176, 176, 212];
const SATIN = new Map<number, string>();
function satin(n: V3): string {
  const d = n[0] * KEY[0] + n[1] * KEY[1] + n[2] * KEY[2];
  const wrap = Math.min(1, Math.max(0, (d + 0.45) / 1.45)) ** 0.85;
  const h = Math.max(0, n[0] * HALF[0] + n[1] * HALF[1] + n[2] * HALF[2]);
  // Quantized to 64 steps of light and 8 of sheen, so neighbouring facets share a colour and draw together.
  const w = Math.round(wrap * 64);
  const sh = Math.round(h ** 16 * 8);
  const key = w * 16 + sh;
  let c = SATIN.get(key);
  if (!c) {
    const ch = (i: number) => Math.round(Math.min(255, DIM[i] + ((LIT[i] - DIM[i]) * w) / 64 + (4 * sh) / 8));
    c = `rgb(${ch(0)},${ch(1)},${ch(2)})`;
    SATIN.set(key, c);
  }
  return c;
}

/** The head's turn, plus the fit: from the headset's frame to the screen's (still in R). */
function placer(p: AddonPose) {
  const f = headsetFit(p.fur);
  const ya = p.a;
  const pb = p.b + f.pitch;
  const [ca, sa, cb, sb] = [Math.cos(ya), Math.sin(ya), Math.cos(pb), Math.sin(pb)];
  const turn = (v: V3): V3 => {
    const x1 = v[0] * ca + v[2] * sa;
    const z1 = -v[0] * sa + v[2] * ca;
    return [x1, v[1] * cb + z1 * sb, -v[1] * sb + z1 * cb];
  };
  return {
    point: (v: V3): V3 => turn([v[0] * f.scale + f.offset.x, v[1] * f.scale + f.offset.y, v[2] * f.scale + f.offset.z]),
    normal: turn,
  };
}

/**
 * Whether a point (in R, turned) is hidden by its head: behind its middle inside its fluffy
 * outline, or behind its firm core (the fur squashes to about 0.85 R under a cushion). Those go
 * under the body; the rest sits over the fur, pressed into it rather than sunk.
 */
function behindHead(c: V3) {
  const r2 = c[0] * c[0] + c[1] * c[1];
  return (c[2] < -0.02 && r2 < 1.25) || (r2 < 0.9 && c[2] < Math.sqrt(0.9 - r2));
}

/** Turns rings of vertices (each the same length, closed round) into faces between neighbouring rings. */
function skin(rings: Vert[][], closed: boolean, R: number, out: Face[]) {
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i];
    const b = rings[i + 1];
    const m = a.length;
    for (let j = 0; j < (closed ? m : m - 1); j++) {
      const k = (j + 1) % m;
      const q = [a[j], a[k], b[k], b[j]];
      const n = norm([q[0].n[0] + q[1].n[0] + q[2].n[0] + q[3].n[0], q[0].n[1] + q[1].n[1] + q[2].n[1] + q[3].n[1], q[0].n[2] + q[1].n[2] + q[2].n[2] + q[3].n[2]]);
      if (n[2] < -0.05) continue; // facing away
      const c: V3 = [0, 0, 0];
      const pts: number[] = [];
      for (const v of q) {
        c[0] += v.p[0] / 4;
        c[1] += v.p[1] / 4;
        c[2] += v.p[2] / 4;
        pts.push(v.p[0] * R, v.p[1] * R);
      }
      out.push({ pts, z: c[2], fill: satin(n), hidden: behindHead(c) });
    }
  }
}

/** One cup: the profile spun round the ear axis of side sd (-1 left, 1 right). */
function cupFaces(sd: number, around: number, place: ReturnType<typeof placer>, R: number, out: Face[][]) {
  const prof = HS.profile;
  // Each profile point's outward normal, (−dρ, dd) along it, averaged at the joints.
  const pn = prof.map((_, i) => {
    const a = prof[Math.max(0, i - 1)];
    const b = prof[Math.min(prof.length - 1, i + 1)];
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
  });
  const rings: Vert[][] = prof.map(([d, r], i) => {
    const ring: Vert[] = [];
    for (let j = 0; j < around; j++) {
      const t = (j / around) * Math.PI * 2;
      const [cy, cz] = [Math.cos(t), Math.sin(t)];
      ring.push({
        p: place.point([sd * d, HS.cupY + r * cy, r * cz]),
        n: norm(place.normal([sd * pn[i][0], pn[i][1] * cy, pn[i][1] * cz])),
      });
    }
    return ring;
  });
  // Two parts, so the plate always laps over the housing: the housing's rings, then the plate's.
  const cushion: Face[] = [];
  const shell: Face[] = [];
  skin(rings.slice(0, 9), true, R, cushion);
  skin(rings.slice(8), true, R, shell);
  out.push(cushion, shell);
}

/** The band and its connectors: a rounded-rectangle section swept along one centre line. */
function bandFaces(samples: number, corner: number, place: ReturnType<typeof placer>, R: number, out: Face[][]) {
  // The centre line, in the ear plane: up the left connector, over the arch, down the right one.
  const line: [number, number][] = [];
  const armSteps = 4;
  for (let i = 0; i <= armSteps; i++) line.push([-HS.armX, HS.armBottom + ((HS.armTop - HS.armBottom) * i) / armSteps]);
  const end = Math.acos(-HS.armTop / HS.bandTop);
  for (let i = 1; i < samples; i++) {
    const t = -end + (2 * end * i) / samples;
    line.push([HS.bandR * Math.sin(t), -HS.bandTop * Math.cos(t)]);
  }
  for (let i = 0; i <= armSteps; i++) line.push([HS.armX, HS.armTop + ((HS.armBottom - HS.armTop) * i) / armSteps]);

  // How far each point is from the nearer top of a connector, along the line: the band flares from there.
  const len = [0];
  for (let i = 1; i < line.length; i++) len.push(len[i - 1] + Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]));
  const j0 = len[armSteps];
  const j1 = len[line.length - 1 - armSteps];

  const rings: Vert[][] = line.map(([X, Y], i) => {
    const a = line[Math.max(0, i - 1)];
    const b = line[Math.min(line.length - 1, i + 1)];
    const tl = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const N: V3 = [(b[1] - a[1]) / tl, -(b[0] - a[0]) / tl, 0]; // outward, in the ear plane
    const into = Math.min(len[i] - j0, j1 - len[i]);
    const k = into <= 0 ? 0 : into >= 0.22 ? 1 : (into / 0.22) ** 2 * (3 - (2 * into) / 0.22);
    const ht = (HS.arm.t + (HS.band.t - HS.arm.t) * k) / 2;
    const hw = (HS.arm.w + (HS.band.w - HS.arm.w) * k) / 2;
    const r = Math.min(HS.corner, ht * 0.9);
    // Round the section: four corners of `corner` steps each, (out along N, out along z).
    const ring: Vert[] = [];
    const corners: [number, number, number][] = [[ht - r, hw - r, 0], [-(ht - r), hw - r, Math.PI / 2], [-(ht - r), -(hw - r), Math.PI], [ht - r, -(hw - r), (3 * Math.PI) / 2]];
    for (const [cu, cv, a0] of corners) {
      for (let s = 0; s <= corner; s++) {
        const ang = a0 + ((Math.PI / 2) * s) / corner;
        const nu = Math.cos(ang);
        const nv = Math.sin(ang);
        const u = cu + r * nu;
        const v = cv + r * nv;
        ring.push({
          p: place.point([X + N[0] * u, Y + N[1] * u, v]),
          n: norm(place.normal([N[0] * nu, N[1] * nu, nv])),
        });
      }
    }
    return ring;
  });
  // Two halves, left and right, so seen from the side the near one draws over the far.
  const mid = rings.length >> 1;
  const left: Face[] = [];
  const right: Face[] = [];
  skin(rings.slice(0, mid + 1), true, R, left);
  skin(rings.slice(mid), true, R, right);
  out.push(left, right);
}

type Batch = [fill: string, path: Path2D];

/** The colour under each part: its light at a middle angle. */
const UNDER = satin(norm([0, -0.3, 1]));

function facet(pt: number[]): Path2D {
  const f = new Path2D();
  f.moveTo(pt[0], pt[1]);
  for (let i = 2; i < pt.length; i += 2) f.lineTo(pt[i], pt[i + 1]);
  f.closePath();
  return f;
}
interface Built {
  behind: Batch[];
  front: Batch[];
}

/**
 * The whole headset for this pose, ready to draw: its parts back to front, and
 * each part's facets gathered by colour into a few paths. A part's facets that
 * face the viewer don't overlap one another, so their order inside it doesn't
 * matter. Kept for recent poses, so a still head (or a grid of them) costs a
 * few fills a frame.
 */
const builtCache = new Map<string, Built>();
function headsetBuilt(p: AddonPose): Built {
  const f = headsetFit(p.fur);
  const key = [p.R.toFixed(1), p.a.toFixed(4), p.b.toFixed(4), f.scale, f.offset.x, f.offset.y, f.offset.z, f.pitch].join("|");
  const have = builtCache.get(key);
  if (have) {
    builtCache.delete(key);
    builtCache.set(key, have);
    return have;
  }
  const { R } = p;
  // Fewer facets when small: a thumbnail needs a fraction of a full-size one's.
  const around = Math.round(Math.min(32, Math.max(12, R / 6)));
  const samples = Math.round(Math.min(28, Math.max(12, R / 8)));
  const corner = R < 80 ? 1 : 2;
  const place = placer(p);
  const parts: Face[][] = [];
  bandFaces(samples, corner, place, R, parts);
  cupFaces(-1, around, place, R, parts);
  cupFaces(1, around, place, R, parts);
  const depth = (fs: Face[]) => (fs.length ? fs.reduce((t, q) => t + q.z, 0) / fs.length : 0);
  const order = parts.map((fs, i) => ({ fs, z: depth(fs) + i * 1e-6 })).sort((a, b) => a.z - b.z);
  const built: Built = { behind: [], front: [] };
  for (const { fs } of order) {
    // Each part starts with all its facets in one fill of a middle colour, so the hairline
    // seams between colours show that rather than what's behind.
    const under: [Path2D, Path2D] = [new Path2D(), new Path2D()];
    const by: [Map<string, Path2D>, Map<string, Path2D>] = [new Map(), new Map()];
    for (const q of fs) {
      const side = q.hidden ? 0 : 1;
      const m = by[side];
      let path = m.get(q.fill);
      if (!path) m.set(q.fill, (path = new Path2D()));
      const pt = q.pts;
      path.moveTo(pt[0], pt[1]);
      for (let i = 2; i < pt.length; i += 2) path.lineTo(pt[i], pt[i + 1]);
      path.closePath();
      under[side].addPath(facet(pt));
    }
    for (const side of [0, 1] as const) {
      const list = side ? built.front : built.behind;
      if (by[side].size) list.push([UNDER, under[side]], ...by[side]);
    }
  }
  builtCache.set(key, built);
  if (builtCache.size > 48) builtCache.delete(builtCache.keys().next().value as string);
  return built;
}

/** Without WebGL: the same model as flat-shaded facets, drawn on the canvas. */
function drawStudioMesh(x: Ctx, p: AddonPose, front: boolean) {
  const built = headsetBuilt(p);
  for (const [fill, path] of front ? built.front : built.behind) {
    x.fillStyle = fill;
    x.fill(path);
  }
}

/** Each head's last GPU drawing of its headset, both layers, kept while its pose holds. */
interface HeadsetDrawn {
  key: string;
  layers: { all?: HTMLCanvasElement; back?: HTMLCanvasElement; front?: HTMLCanvasElement; contact?: HTMLCanvasElement };
  rect: [number, number, number, number];
}
/** Each head's last GPU drawing of its headset, kept while its pose holds. */
const solid = new WeakMap<object, HeadsetDrawn | null>();
const anyone = {};

/**
 * The headset's turn for this pose (row-major, its frame to the view): as the head turns, plus its
 * lean. The fur is given the same one (body-gl), so it presses and parts exactly round it.
 */
export function headsetTurnFor(p: AddonPose): number[] {
  const fit = headsetFit(p.fur);
  // The 3D head leans as one piece; the 2D head's headset leans a little less than its face.
  const roll = (p.full3d ? p.tilt : p.tilt * 0.8) + fit.roll;
  return headsetTurn(p.a, p.b + fit.pitch, roll);
}

/**
 * With WebGL: ray-marched and smoothly lit (headset-gl). When the fur is drawn on the GPU too
 * (`merged`), the headset is one layer under it, and the fur presses, shades and gives way round it;
 * otherwise three: what the head hides, the rest, and the shade it lays on the fur. False if it
 * can't, for the mesh to stand in.
 */
function drawStudioGl(x: Ctx, p: AddonPose, layer: "back" | "front" | "contact"): boolean {
  if (typeof document === "undefined") return false;
  const merged = !!p.merged;
  if (merged && layer !== "back") return true;
  const owner = p.owner ?? anyone;
  const m = x.getTransform();
  const px = headsetPxPerR(p.R * (Math.hypot(m.a, m.b) || 1));
  const fit = headsetFit(p.fur);
  const turn = headsetTurnFor(p);
  const bounce = p.furColor ?? [0.47, 0.68, 1];
  const roll = (p.full3d ? p.tilt : p.tilt * 0.8) + fit.roll;
  const key = `${merged}|${bounce.join(",")}|${headsetKey(p.a, p.b + fit.pitch, roll, fit, px)}`;
  let have = solid.get(owner);
  if (have === null) return false;
  if (!have || have.key !== key) {
    const make = (c?: HTMLCanvasElement) => c ?? document.createElement("canvas");
    const layers = merged
      ? { all: make(have?.layers.all) }
      : { back: make(have?.layers.back), front: make(have?.layers.front), contact: make(have?.layers.contact) };
    const rect = headsetRect(fit);
    if (!drawHeadsetSolid(layers, turn, fit, bounce, rect, px)) {
      solid.set(owner, null);
      return false;
    }
    solid.set(owner, (have = { key, layers, rect }));
  }
  const img = merged ? have.layers.all : have.layers[layer];
  if (!img) return true;
  const r = have.rect;
  x.drawImage(img, r[0] * p.R, r[1] * p.R, (r[2] - r[0]) * p.R, (r[3] - r[1]) * p.R);
  return true;
}

function drawStudio(x: Ctx, p: AddonPose, front: boolean) {
  x.save();
  if (!drawStudioGl(x, p, front ? "front" : "back")) {
    x.rotate((p.full3d ? p.tilt : p.tilt * 0.8) + headsetFit(p.fur).roll);
    drawStudioMesh(x, p, front);
  }
  x.restore();
}

/* ------------------------------------------------------------------------ */
/* Layers the engine calls.                                                  */
/* ------------------------------------------------------------------------ */

/** The 3D head's last GPU drawing of what it wears (wear-gl), both layers, kept while its pose holds. */
const worn = new WeakMap<object, { key: string; back: HTMLCanvasElement; front: HTMLCanvasElement } | null>();

/** Visor, goggles and scarf in 3D, for the 3D head. False if the GPU can't. */
function drawWearGl(x: Ctx, addons: ReadonlySet<MascotAddon>, p: AddonPose, front: boolean): boolean {
  const visor = addons.has("visor");
  const goggles = !visor && addons.has("goggles");
  const scarf = addons.has("muffler");
  if (!visor && !goggles && !scarf) return true;
  if (typeof document === "undefined") return false;
  const owner = p.owner ?? anyone;
  const m = x.getTransform();
  const px = headsetPxPerR(p.R * (Math.hypot(m.a, m.b) || 1));
  // The scarf's tail, as the 2D scarf swings it.
  const bend = clamp(-p.tailVX * 0.045 - p.tailX * 0.12, -0.5, 0.5);
  const pose: WearPose = {
    yaw: p.a,
    pitch: p.b,
    tilt: p.full3d ? p.tilt : 0,
    roll: p.faceRoll ?? p.tilt,
    visor,
    goggles,
    scarf,
    tail: [
      0.08 + p.tailX * 0.55 - p.tilt,
      bend,
      0.6 + p.swayY * 0.05 - Math.abs(p.tailX) * 0.03,
      clamp(-p.tailVX * 0.012 + bend * 0.1, -0.06, 0.06),
    ],
  };
  // The visor shows its eyes: it is redrawn when they change (blinks, expressions), not every frame.
  const fine = px < 160 ? 50 : 150;
  const key = poseKey({ ...pose, tail: pose.tail.map((v) => Math.round(v * 100) / 100) }, { yaw: fine, pitch: fine, roll: fine }, [], px) + (visor ? p.eyes : "");
  let have = worn.get(owner);
  if (have === null) return false;
  if (!have || have.key !== key) {
    const back = have?.back ?? document.createElement("canvas");
    const fr = have?.front ?? document.createElement("canvas");
    if (!drawWearSolid(back, fr, pose, WEAR_RECT, px, p.face ?? null, p.faceExt ?? 1)) {
      worn.set(owner, null);
      return false;
    }
    worn.set(owner, (have = { key, back, front: fr }));
  }
  const r = WEAR_RECT;
  const at = [r[0] * p.R, r[1] * p.R, (r[2] - r[0]) * p.R, (r[3] - r[1]) * p.R] as const;
  if (front) {
    // The soft shade what it wears casts on its fur: only the shadow is drawn (the picture itself is
    // thrown far off, its shadow brought back), kept to the ball.
    const scale = Math.hypot(m.a, m.b) || 1;
    const far = 4 * p.R + 4000;
    x.save();
    x.beginPath();
    x.arc(0, 0, 1.1 * p.R, 0, Math.PI * 2);
    x.clip();
    x.shadowColor = "rgba(14, 30, 72, 0.42)";
    x.shadowBlur = 0.1 * p.R * scale;
    x.shadowOffsetX = -m.a * far + 0.012 * p.R * scale;
    x.shadowOffsetY = -m.b * far + 0.055 * p.R * scale;
    x.drawImage(have.front, at[0] + far, at[1], at[2], at[3]);
    x.restore();
  }
  x.drawImage(front ? have.front : have.back, ...at);
  return true;
}

/** Over the body, under the face: the shade what it wears lays on the fur where it touches (the headset's). */
export function drawAddonsContact(x: Ctx, addons: ReadonlySet<MascotAddon>, p: AddonPose) {
  if (!addons.has("studio") || typeof document === "undefined") return;
  drawStudioGl(x, p, "contact");
}

/** Before the body: whatever is round the back of it. */
export function drawAddonsBehind(x: Ctx, addons: ReadonlySet<MascotAddon>, p: AddonPose) {
  if (p.full3d) drawWearGl(x, addons, p, false);
  if (addons.has("studio")) drawStudio(x, p, false);
}

/** After the face: everything on the front of it, back to front. */
export function drawAddonsFront(x: Ctx, addons: ReadonlySet<MascotAddon>, p: AddonPose) {
  if (!p.full3d || !drawWearGl(x, addons, p, true)) {
    if (addons.has("muffler")) drawMuffler(x, p);
  }
  if (addons.has("studio")) drawStudio(x, p, true);
}
