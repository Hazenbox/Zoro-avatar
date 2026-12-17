/**
 * Zoro: a lit sphere with an inset face plate, drawn entirely in Canvas 2D
 * (and, for the turning solid body, WebGL2). No images, no Rive, no Lottie.
 *
 * The design is one table of states, a handful of animated numbers moved by
 * tweens or by easing toward a target, and a draw pass that reads them every
 * frame. (Inspired by coucou's Mochi; no code is shared.)
 *
 * Units: everything is in R, the body's vertical radius, so the same engine
 * draws a favicon, a hero and a video-call tile.
 */

import {
  drawAddonsBehind,
  drawAddonsContact,
  headsetTurnFor,
  headsetFit,
  drawAddonsFront,
  drawGogglesOver,
  drawGogglesUnder,
  drawVisorOver,
  drawVisorUnder,
  LED_CORE,
  LED_GLOW,
  type AddonPose,
  type MascotAddon,
} from "./addons";

import { BODY_BOTTOM, bodyPath, drawFur, drawFurUnder, hexRgb } from "./body";
import { BODY_EXTENT, FRONT_DEPTH, NOTES_HANDS, drawSolidBody, drawSolidHands, solidBodyLive, solidPxPerR } from "./body-gl";
import { faceValues, type FaceTune } from "./face-style";
import { drawStrandFur } from "./strand-gl";
import { furValues, furVector, type FurStyle, type FurTune } from "./fur-style";
import { DEFAULT_LOOK, isClassic, type HeadStyle, type MascotLook } from "./look";
import { paintGhostBlush, paintGhostEye, paintGhostFlat, paintGhostMouth, type GhostMouth } from "./ghost-face";
import { GHOST_HEM, drawGhostSolid, ghostFacePoint, ghostKey, ghostLive, ghostPxPerR, type GhostPose } from "./ghost-gl";
import { drawNotes, drawNotesPad, drawNotesPen } from "./notes";
import { paintOrbEye, paintOrbFlat, paintOrbMouth } from "./orb-face";
import { CLASSIC_FX, ORB_FX, ORB_FX_KINDS, drawOrbFx, type OrbFx, type OrbFxMotion } from "./orb-fx";
import {
  ORB_ARM_ROOT, ORB_FACE_YAW, ORB_FLOOR, ORB_LEG_LENGTH, ORB_LEG_ROOT, ORB_SIZE,
  drawOrbSolid, orbArmLength, orbFrontNeeded, orbFacePoint, orbFromWorld, orbKey, orbLive, orbMatrix, orbPxPerR, orbToWorld, type OrbPose,
} from "./orb-gl";
import { headTurn, poseKey } from "./gl-core";
import { drawFaceLayer } from "./face-gl";
import { warmGhost } from "./ghost-gl";
import { warmOrb } from "./orb-gl";
import { warmSolidBody } from "./body-gl";
import { SCREEN_HEAD_BOTTOM, drawScreenHead, type ScreenGlyph } from "./screen-head";
import { Chain, Emitter, Spring, Timers, damp, rng, substeps } from "./motion";
import { solvePose } from "./pose";
import { GHOST_POSE, ORB_POSE } from "./poses";
import type { ZoroCue } from "./sound";

export type { MascotAddon } from "./addons";

type RGB = [number, number, number];
type EaseFn = (t: number) => number;
type TweenKey = [target: number, ms: number, ease: EaseFn];

/** The moments of its animation that other things (sounds, particles, your own UI) can react to. */
export type ZoroBeat = "blink" | "land" | "syllable";

/** What `zoro.events` carries: every cue its sounds are made from, each new state, and the beats. */
export interface ZoroEvents {
  cue: ZoroCue;
  state: MascotState;
  beat: ZoroBeat;
}

export type MascotState =
  | "idle"
  | "listening"
  | "speaking"
  | "thinking"
  | "happy"
  | "unimpressed"
  | "error"
  | "sleeping"
  | "dizzy"
  | "nodding"
  | "loading"
  | "processing"
  | "generating"
  | "meditating";

export type MascotEmote = "love" | "proud" | "surprised" | "wink" | "excited" | "confused" | "notes";

type Eye =
  | "pill" | "wide" | "happy" | "closed" | "half" | "x" | "spiral" | "heart" | "star" | "wink"
  | "excited" | "confused";
type Prop = "arcs" | "bars" | "bubbles" | "stress" | "orbit" | "arc" | "dots";

type StateCfg = {
  /** The halo's colour. */
  glow: RGB;
  /** How far the halo, and the underside of the body, lean toward `glow`. */
  tint: number;
  eye: Eye;
  mouth: "talk" | "flat" | null;
  /** The one accessory the state shows; "zz" is particles, not a prop. */
  prop: Prop | "zz" | null;
  look?: [number, number];
  /** The gaze moves by itself: "sweep" scans side to side, as when reading through a lot. */
  scan?: "sweep";
  glowI?: number;
  bounce?: boolean;
  breathe?: boolean;
};

type Particle = {
  type: "heart" | "star" | "spark" | "z";
  x: number; y: number; vx: number; vy: number;
  age: number; life: number; rot: number; size: number;
};

type Animated =
  | "yaw" | "pitch" | "open" | "es" | "sx" | "sy" | "ox" | "oy" | "tilt" | "roll";

type Tween = { prop: Animated; keys: TweenKey[]; i: number; from: number; /** seconds into the current key */ t: number; done?: () => void };

const TAU = Math.PI * 2;
// The orb's limbs: each chain's middle and tip springs, in Hz and damping ratio. Arms are quicker and
// looser than legs; the tip rings a little longer than the middle, which is what makes a limb whip.
const ARM_FREQ = [3.2, 1.1];
const ARM_DAMP = [0.4, 0.18];
const LEG_FREQ = [2.6, 1];
const LEG_DAMP = [0.35, 0.16];
// How far a limb may fold at its middle, radians from straight: it curls, and never doubles back.
const LIMB_BEND = 1.6;
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
const mix = (a: RGB, b: RGB, t: number): RGB => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
const rgba = (c: RGB, a = 1) =>
  `rgba(${Math.round(c[0])},${Math.round(c[1])},${Math.round(c[2])},${clamp(a, 0, 1)})`;

const Ease: Record<"lin" | "out" | "inOut" | "back", EaseFn> = {
  lin: (t) => t,
  out: (t) => 1 - Math.pow(1 - t, 3),
  inOut: (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  back: (t) => {
    const c1 = 1.7;
    const c3 = c1 + 1;
    return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
  },
};

// ── Geometry (in R, the body's vertical radius) ──────────────────────────────

const G = {
  bodyRx: 1.03, // the body is a touch wider than tall
  plateRx: 0.797,
  plateRy: 0.757,
  plateDepth: 0.62, // how far the plate's centre travels across the sphere as it turns
  maxYaw: 0.55, // radians at look = ±1
  maxPitch: 0.42,
  eyeX: 0.377,
  eyeY: -0.045,
  eyeW: 0.16,
  eyeH: 0.305,
  mouthY: 0.17,
};

/** The 3D classic head turns for real, its face wrapped on its ball, so it can turn much further. */
const G3 = { maxYaw: 0.95, maxPitch: 0.5 };
/** The 3D head's face drawing covers this much of its ball's front, ±R, as seen straight on. */
const FACE_EXT = 1.0;

// ── Palette ──────────────────────────────────────────────────────────────────

const BODY_STOPS: [number, RGB][] = [
  [0, [250, 249, 247]],
  [0.3, [243, 242, 241]],
  [0.45, [228, 228, 229]],
  [0.62, [204, 205, 210]],
  [0.9, [165, 168, 180]],
  [1, [135, 138, 150]],
];
const PLATE_STOPS: [number, RGB][] = [
  [0, [253, 250, 246]],
  [0.33, [246, 245, 243]],
  [0.5, [219, 219, 221]],
  [0.9, [186, 190, 200]],
  [1, [172, 177, 190]],
];
const COOL_SHADE: RGB = [150, 175, 230];
const RIM_COOL: RGB = [205, 224, 255];
const RIM_WARM: RGB = [255, 252, 246];
const GLOW_COOL: RGB = [200, 220, 255];
const GLOW_WARM: RGB = [255, 250, 244];
const AO: RGB = [15, 15, 25];
const WHITE: RGB = [255, 255, 255];
const INK_TOP: RGB = [8, 8, 10];
const INK_BOTTOM: RGB = [42, 42, 48];
const INK = "rgb(14,14,17)";

/** The yaw of the studio pose: the plate a touch right of centre. */
const REF_YAW = Math.asin(0.081 / G.plateDepth) / G.maxYaw;

/**
 * The studio halo: 0.9 at the edge, 0.73 at 1.06 R, 0.28 at 1.25 R, nothing
 * past 1.6 R. Split across two passes. Only `studioPose` uses it.
 */
const STUDIO_GLOW_STOPS: [number, number][] = (
  [
    [0, 0.95], [0.143, 0.9], [0.229, 0.73], [0.329, 0.53],
    [0.5, 0.28], [0.686, 0.12], [0.857, 0.04], [1, 0],
  ] as [number, number][]
).map(([o, a]) => [o, 1 - Math.sqrt(1 - a)]);

/** A gaussian falloff, tight to the body, split across two overlapping passes. */
const GLOW_STOPS: [number, number][] = Array.from({ length: 11 }, (_, i) => {
  const t = i / 10;
  return [t, 1 - Math.sqrt(1 - 0.9 * Math.exp(-Math.pow(t * 2.4, 2)))];
});

export const MASCOT_STATES: Record<MascotState, StateCfg> = {
  idle: { glow: [255, 255, 255], tint: 0, eye: "pill", mouth: null, prop: null },
  listening: { glow: [170, 200, 255], tint: 0.4, eye: "pill", mouth: null, prop: "arcs" },
  speaking: { glow: [190, 165, 255], tint: 0.4, eye: "pill", mouth: "talk", prop: "bars" },
  thinking: { glow: [175, 145, 255], tint: 0.45, eye: "pill", mouth: null, prop: "bubbles", look: [0.55, -0.8] },
  happy: { glow: [255, 232, 175], tint: 0.35, eye: "happy", mouth: null, prop: null, bounce: true },
  unimpressed: { glow: [255, 196, 130], tint: 0.45, eye: "half", mouth: "flat", prop: null, look: [-0.2, 0.15] },
  error: { glow: [255, 110, 110], tint: 0.6, eye: "x", mouth: null, prop: "stress" },
  sleeping: { glow: [140, 156, 190], tint: 0.5, eye: "closed", mouth: null, prop: "zz", look: [0, 0.35], glowI: 0.45, breathe: true },
  dizzy: { glow: [255, 160, 210], tint: 0.5, eye: "spiral", mouth: null, prop: null },
  // A yes: it nods now and then.
  nodding: { glow: [175, 230, 195], tint: 0.3, eye: "pill", mouth: null, prop: null },
  // Waiting on something: a ring of light circles it, and it looks up at it.
  loading: { glow: [150, 190, 255], tint: 0.4, eye: "pill", mouth: null, prop: "orbit", look: [0, -0.3] },
  // Working through a lot: a spinner round it, and its eyes read from side to side.
  processing: { glow: [160, 140, 255], tint: 0.45, eye: "pill", mouth: null, prop: "arc", scan: "sweep" },
  // Making something: sparks rise off it, and three dots bounce as in a chat that is typing.
  generating: { glow: [255, 200, 150], tint: 0.4, eye: "wide", mouth: null, prop: "dots", look: [0.2, -0.35] },
  // At rest and centred: eyes closed, breathing slowly, a calm cool glow.
  meditating: { glow: [175, 215, 255], tint: 0.3, eye: "closed", mouth: null, prop: null, glowI: 0.8, breathe: true },
};

const PROPS: Prop[] = ["arcs", "bars", "bubbles", "stress", "orbit", "arc", "dots"];

// ── Path helpers ─────────────────────────────────────────────────────────────

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

function pill(x: Ctx, X: number, Y: number, W: number, H: number) {
  const r = Math.max(0, Math.min(W / 2, H / 2));
  x.beginPath();
  x.moveTo(X + r, Y);
  x.arcTo(X + W, Y, X + W, Y + H, r);
  x.arcTo(X + W, Y + H, X, Y + H, r);
  x.arcTo(X, Y + H, X, Y, r);
  x.arcTo(X, Y, X + W, Y, r);
  x.closePath();
}

function heartPath(x: Ctx, s: number) {
  x.beginPath();
  x.moveTo(0, s * 0.38);
  x.bezierCurveTo(-s * 1.05, -s * 0.15, -s * 0.5, -s * 0.95, 0, -s * 0.38);
  x.bezierCurveTo(s * 0.5, -s * 0.95, s * 1.05, -s * 0.15, 0, s * 0.38);
  x.closePath();
}

function starPath(x: Ctx, ro: number, ri: number) {
  x.beginPath();
  for (let i = 0; i < 10; i++) {
    const r = i % 2 ? ri : ro;
    const a = -Math.PI / 2 + (i * Math.PI) / 5;
    x.lineTo(Math.cos(a) * r, Math.sin(a) * r);
  }
  x.closePath();
}

function radial(
  x: Ctx, cx: number, cy: number, r0: number, r1: number,
  stops: readonly (readonly [number, RGB, number?])[],
) {
  const g = x.createRadialGradient(cx, cy, r0, cx, cy, r1);
  for (const [o, c, a] of stops) g.addColorStop(o, rgba(c, a ?? 1));
  return g;
}

/**
 * A one-sided light: a radial gradient whose centre sits off to one side, so
 * only the far edge of the body reaches its outer radius. Cheap rim lighting.
 */
function crescent(
  x: Ctx, R: number, ox: number, oy: number, r0: number, r1: number, color: RGB, alpha: number,
) {
  x.fillStyle = radial(x, ox * R, oy * R, r0 * R, r1 * R, [[0, color, 0], [1, color, alpha]]);
  x.fillRect(-1.6 * R, -1.6 * R, 3.2 * R, 3.2 * R);
}

/** A small lit ball: the thought bubbles reuse the body's shading. */
function ball(x: Ctx, X: number, Y: number, r: number, alpha: number) {
  x.save();
  x.globalAlpha = alpha;
  x.fillStyle = radial(x, X + r * 0.45, Y - r * 0.42, 0, r * 1.6, BODY_STOPS);
  x.beginPath();
  x.arc(X, Y, r, 0, TAU);
  x.fill();
  x.restore();
}

/** A dot of light: soft white, a touch brighter at its middle, glowing as much as it is lit (`glow`, 0..1). */
function lightDot(x: Ctx, X: number, Y: number, r: number, alpha: number, glow: number) {
  x.save();
  x.globalAlpha = alpha;
  const g = x.createRadialGradient(X - r * 0.25, Y - r * 0.3, 0, X, Y, r);
  g.addColorStop(0, "rgb(255,255,255)");
  g.addColorStop(1, "rgba(255,255,255,0.82)");
  x.fillStyle = g;
  if (glow > 0) {
    x.shadowColor = `rgba(255,255,255,${(0.9 * glow).toFixed(3)})`;
    x.shadowBlur = r * 1.4 * glow;
  }
  x.beginPath();
  x.arc(X, Y, r, 0, TAU);
  x.fill();
  x.restore();
}

/**
 * Meditating, the orb tucks its legs away and floats, so its ball sits where its whole standing
 * figure did: its centre a touch above the stage's middle (the ball's centre is at oy - 0.32), its
 * breath carrying it this far up and down.
 */
const MEDITATE_OY = 0.28;
const MEDITATE_FLOAT = 0.028;

/**
 * The classic head's effects are sized as for a ball this much of its body's radius: the orb's
 * trail, scaled so it sweeps just clear of the fur, in proportion with the head (about 1.4 R across
 * each way) rather than the orb's wide sweep.
 */
const CLASSIC_FX_BALL = 0.72;

/** Whether a head takes a state: meditating is the orb's alone (it needs its arms and its float). */
export function takesState(head: HeadStyle, state: MascotState): boolean {
  return state !== "meditating" || head === "orb";
}

/** Whether a head plays the notes emote: the orb and the screen head have no notepad. */
export function takesNotes(head: HeadStyle): boolean {
  return head !== "orb" && head !== "screen";
}

/** The eyes a state gives a head: as the state says, except the orb and the classic head, which make things with happy, focused eyes. */
function eyeFor(head: HeadStyle, state: MascotState): Eye {
  return (head === "orb" || isClassic(head)) && state === "generating" ? "happy" : MASCOT_STATES[state].eye;
}

/** Starts building the shaders the head is drawn with, if it has any. */
function warmHead(head: HeadStyle) {
  if (typeof document === "undefined") return;
  if (isClassic(head)) warmSolidBody();
  else if (head === "ghost") warmGhost();
  else if (head === "orb") warmOrb();
}

// ── Engine ───────────────────────────────────────────────────────────────────

export class Zoro {
  /** prefers-reduced-motion: no float, bounce or particles. */
  reduced: boolean;
  /** 0 = no halo, 1 = a strong one. */
  glowAmount: number;
  /** A soft contact shadow under it, so it sits in the scene. */
  shadow: boolean;
  /**
   * What it is wearing (addons). Empty by default, and with it
   * empty nothing below draws differently: add-ons only ever add.
   */
  addons: Set<MascotAddon>;
  /**
   * Freezes it in a fixed studio pose (idle, facing a touch right, full halo,
   * no blinking or floating): deterministic frames for screenshots and visual
   * regression tests. Off everywhere else.
   */
  studioPose = false;
  /** Fired by three pokes inside 1.7 s; without it it just goes dizzy. */
  onDizzy: (() => void) | null = null;
  /** Fired on every new state, emote, poke and nod: where its sounds come from (see sound.ts). */
  onCue: ((cue: ZoroCue) => void) | null = null;
  /*
   * The rest of its look (look). The defaults are the original
   * character, drawn exactly as before.
   */
  head: HeadStyle = DEFAULT_LOOK.head;
  fur = DEFAULT_LOOK.fur;
  furStyle: FurStyle = DEFAULT_LOOK.furStyle;
  furTune: FurTune = DEFAULT_LOOK.furTune;
  /** A colour for its whole body, `#rrggbb`, or null for its own white. */
  color: string | null = DEFAULT_LOOK.color;
  facePlate = DEFAULT_LOOK.facePlate;
  faceRing = DEFAULT_LOOK.faceRing;
  faceTune: FaceTune = DEFAULT_LOOK.faceTune;
  /** Its body drawn as a turning solid (body-gl), and what it was drawn for. */
  private solid: { canvas: HTMLCanvasElement; key: string } | null = null;
  /** How far out its face rides as it turns, in R. */
  private faceDepth = G.plateDepth;
  /** Its face plate is drawn into the fur as a pale patch, not over it. */
  private plushFace = false;

  state: MascotState = "idle";
  private cfg: StateCfg = MASCOT_STATES.idle;
  private eye: Eye = "pill";
  private eyeOverride: Eye | null = null;
  private eyeOverrideUntil = 0;
  /** The notes emote: until when it is writing, and how far the notepad has come in (0 to 1). */
  private notesUntil = 0;
  private notes = 0;
  /** The classic head's mittens for it, drawn once for a coat and size. */
  private mittens: { canvas: HTMLCanvasElement; key: string } | null = null;

  // Animated numbers. yaw/pitch are -1…1; offsets are in R.
  yaw = 0; pitch = 0;
  open = 1; es = 1;
  sx = 1; sy = 1; ox = 0; oy = 0;
  tilt = 0; roll = 0;
  private mouth = 0;
  private bars = [0, 0, 0];
  private barJitter = [1, 1, 1];
  private nextJitter = 0;
  private glowI = 1;
  private glowCol: RGB = [...MASCOT_STATES.idle.glow];
  private tint = 0;
  private props: Record<Prop, number> = { arcs: 0, bars: 0, bubbles: 0, stress: 0, orbit: 0, arc: 0, dots: 0 };

  // Inputs, fed by the host.
  /** Where to look, -1…1; wins over idle glances until `lookActiveUntil` (seconds). */
  lookX = 0;
  lookY = 0;
  lookActiveUntil = 0;
  /** Zoro's own voice level, 0…1: drives the mouth and the level bars. */
  voice = 0;
  /** The meeting's level, 0…1: lifts the listening arcs. */
  room = 0;

  private tweens = new Map<Animated, Tween>();
  private locks = new Set<Animated>();
  private particles: Particle[] = [];
  /** Seconds of engine time, plus a phase offset so two avatars never move in step. Only `update` moves it. */
  private clock = 0;
  private readonly timers = new Timers();
  /*
   * One random stream for each thing it does, all grown from the one seed: a blink
   * landing a frame earlier or later at another frame rate must not change which
   * glance it makes next.
   */
  private readonly rBlink: () => number;
  private readonly rGlance: () => number;
  private readonly rFx: () => number;
  /** The beats of the animation (blinks, landings, syllables) and the cues behind its sounds. */
  readonly events = new Emitter<ZoroEvents>();
  private syllableArmed = true;
  private nextBlink = 0;
  private nextGlance = 0;
  private glance: [number, number] = [0, 0];
  private lastAmbient = 0;
  /** The screen head's rim light: where its colours sit, how fast they flow, how bright. */
  private rimSpin = 0;
  private rimSpeed = 0;
  private rimLevel = 1;
  private nextNod = 0;
  private pokes: number[] = [];

  // Spring lag of soft add-on parts (the pompom, the muffler's tail), -1…1.
  private physDx = new Spring(0);
  private physDy = new Spring(0);
  /** The scarf's tail: heavier than the pompom, so it swings wider and slower. */
  private tailDx = new Spring(0);
  private prevYaw = 0;
  private prevOy = 0;
  private prevOx = 0;
  private prevHv = 0;

  // The ghost's arms (ghost-gl): how far each is lifted, radians, on springs.
  private armL = new Spring(0.45);
  private armR = new Spring(0.45);
  // The ghost's body, on springs: a slow drift, the hem trailing behind it,
  // a lean into the drift, and a stretch as it rises and squash as it settles.
  private gDrift = 0;
  private gPrevX = 0;
  private gPrevY = 0;
  private gPrevYaw = 0;
  private gBend = new Spring(0);
  private gLean = new Spring(0);
  private gStretch = new Spring(1);
  // The body's turn, nod and tilt (head and shoulders as one), and where its skirt has got to in the turn.
  private sYaw = new Spring(0);
  private hPitch = new Spring(0);
  private hRoll = new Spring(0);
  private bYaw = new Spring(0);
  /** The ghost drawn as a solid, and what it was drawn for. */
  private ghostSolid: { canvas: HTMLCanvasElement; key: string } | null = null;
  // The orb's arms (orb-gl): each one's swing and elbow, on springs; its body's
  // turn and lean over its feet, its squash and stretch, and where its face looks.
  private oArmL = new Spring(0.22);
  private oArmR = new Spring(2.45);
  private oElbL = 0.1;
  private oElbR = 0.2;
  // How far forward each hand reaches, on soft springs (a hand over its face).
  private oReachL = new Spring(0);
  private oReachR = new Spring(0);
  // Its legs: where each is held at rest, on soft springs; the chains then add how they trail.
  private oLegL = new Spring(0);
  private oLegR = new Spring(0);
  // Its limbs hang from its body as soft chains (arm L, arm R, leg L, leg R): they trail behind its
  // motion and whip back, and what comes out is the swing and sideways bow each is drawn with.
  private oChains = [new Chain(2), new Chain(2), new Chain(2), new Chain(2)];
  private oLimb = [{ swing: 0.22, bend: 0 }, { swing: 2.45, bend: 0 }, { swing: 0, bend: 0 }, { swing: 0, bend: 0 }];
  private oYaw = new Spring(0);
  private oRoll = new Spring(0);
  private oStretch = new Spring(1);
  private oPrevY = 0;
  private oFaceYaw = new Spring(ORB_FACE_YAW);
  // How far each arm is folded, the legs tucked and the hands ringed (see orb-gl), eased toward the state's pose.
  private oFoldL = 0;
  private oBowL = 0;
  private oBowR = 0;
  private oFoldR = 0;
  private oLegFold = 0;
  private oMudra = 0;
  // How its hands are shaped while they have fingers (meditating; orb-gl), eased toward the state's pose.
  private oHand = { curlL: 0, curlR: 0, spreadL: 0, spreadR: 0, palmL: 0, palmR: 0, wristL: 0, wristR: 0 };
  /** How much of each state effect is showing (orb-fx; the orb's, and the classic head's for generating): they crossfade as the state changes. */
  private stateFx: Record<OrbFx, number> = { bubble: 0, trail: 0, rings: 0, aura: 0 };
  /** A slow follower of its height, for what trails its body (the meditating aura). */
  private oyLag = 0;
  /** The orb drawn as a solid, and what it was drawn for. */
  private face3d: { face: HTMLCanvasElement; layer: HTMLCanvasElement; key?: string } | null = null;
  private orbSolid: { canvas: HTMLCanvasElement; front: HTMLCanvasElement | null; key: string } | null = null;

  constructor(
    opts: {
      reduced?: boolean;
      glowAmount?: number;
      shadow?: boolean;
      addons?: readonly MascotAddon[];
      look?: MascotLook;
      /** Seeds its blinks and glances: the same seed gives the same animation. Default: a random one. */
      seed?: number;
      /** Your own source of randomness, 0 up to 1, instead of a seeded one. */
      random?: () => number;
    } = {},
  ) {
    const seeded = opts.random ?? rng(opts.seed ?? Math.random());
    this.rBlink = rng(seeded());
    this.rGlance = rng(seeded());
    seeded(); // once the llama's ear flicks: kept so every later stream stays as it was
    this.rFx = rng(seeded());
    this.clock = seeded() * 10;
    this.nextBlink = this.clock + 1.5 + this.rBlink() * 2;
    this.reduced = !!opts.reduced;
    this.glowAmount = opts.glowAmount ?? 0.3;
    this.shadow = opts.shadow !== false;
    this.addons = new Set(opts.addons ?? []);
    if (opts.look) this.setLook(opts.look);
  }

  /** Puts on a whole look: wearables, fur, colour and the face switches. */
  setLook(look: MascotLook) {
    this.addons = new Set(look.addons);
    // Looks saved before there was a choice of head have the classic one.
    this.head = look.head ?? DEFAULT_LOOK.head;
    // A new head that does not take the state it was in (meditating) comes back to idle.
    if (!takesState(this.head, this.state)) this.setState("idle", true);
    this.eye = eyeFor(this.head, this.state);
    // Its shaders start building now, in the background, so its first frame does not wait on the driver.
    warmHead(this.head);
    this.fur = look.fur;
    // Looks saved before the coat had styles have neither.
    this.furStyle = look.furStyle ?? DEFAULT_LOOK.furStyle;
    this.furTune = look.furTune ?? DEFAULT_LOOK.furTune;
    this.color = look.color;
    this.facePlate = look.facePlate;
    this.faceRing = look.faceRing;
    this.faceTune = look.faceTune ?? DEFAULT_LOOK.faceTune;
  }

  // ── Public API ─────────────────────────────────────────────────────────────

  private cue(c: ZoroCue) {
    this.onCue?.(c);
    this.events.emit("cue", c);
  }

  private beat(b: ZoroBeat) {
    this.events.emit("beat", b);
  }

  setState(name: MascotState, force = false) {
    // A state this head does not take (meditating, but for the orb) leaves it as it is.
    if (!takesState(this.head, name)) return;
    const cfg = MASCOT_STATES[name];
    if (name === this.state && !force) return;
    this.state = name;
    this.cfg = cfg;
    this.events.emit("state", name);
    this.cue(name);
    // The eyes change behind a blink, so it reads as a reaction rather than a cut.
    this.blink(() => { this.eye = eyeFor(this.head, name); });

    switch (name) {
      case "happy":
        this.hop(0.22);
        this.timers.after(0.18, () => this.emit("spark", 6));
        break;
      case "error":
        this.anim("ox", [
          [0.06, 50, Ease.out], [-0.06, 70, Ease.inOut], [0.04, 70, Ease.inOut],
          [-0.02, 70, Ease.inOut], [0, 90, Ease.out],
        ]);
        break;
      case "listening":
        this.anim("sy", [[1.04, 140, Ease.out], [1, 280, Ease.back]]);
        break;
      case "speaking":
        this.hop(0.06);
        break;
      case "dizzy":
        this.spin(1300, 2);
        break;
      case "nodding":
        this.nextNod = 0;
        break;
    }
  }

  /** Three nods: its face dips, comes back, dips again. */
  private nod() {
    this.cue("nod");
    this.anim("pitch", [
      [0.85, 170, Ease.out], [-0.05, 160, Ease.inOut],
      [0.85, 170, Ease.out], [-0.05, 160, Ease.inOut],
      [0.7, 160, Ease.out], [0, 260, Ease.inOut],
    ]);
    this.anim("sy", [[0.97, 170, Ease.out], [1, 300, Ease.back]]);
  }

  blink(onClosed?: () => void) {
    if (this.locks.has("open")) { onClosed?.(); return; }
    this.beat("blink");
    this.anim("open", [[0.05, 75, Ease.inOut], [1, 140, Ease.out]]);
    if (onClosed) this.timers.after(0.075, onClosed);
  }

  /** A short reaction on top of the current state. */
  emote(name: MascotEmote, duration = name === "notes" ? 4 : 1.8) {
    // The orb and the screen head have no notepad: notes is not theirs.
    if (name === "notes" && !takesNotes(this.head)) return;
    this.cue(name);
    switch (name) {
      case "love":
        this.eyeOverride = "heart";
        this.emit("heart", 4);
        this.hop(0.1);
        break;
      case "proud":
        this.eyeOverride = "star";
        this.emit("star", 5);
        this.anim("tilt", [[-0.14, 220, Ease.out], [-0.14, (duration - 0.5) * 1000, Ease.lin], [0, 280, Ease.inOut]]);
        break;
      case "surprised":
        this.eyeOverride = "wide";
        this.anim("es", [[1.25, 120, Ease.out], [1, 500, Ease.inOut]]);
        this.hop(0.25);
        break;
      case "wink":
        this.eyeOverride = "wink";
        this.anim("tilt", [[0.12, 160, Ease.out], [0.12, (duration - 0.4) * 1000, Ease.lin], [0, 240, Ease.inOut]]);
        break;
      case "excited":
        this.eyeOverride = "excited";
        this.emit("spark", 5);
        this.hop(0.18);
        this.anim("sx", [[1.06, 90, Ease.out], [1, 260, Ease.back]]);
        break;
      case "confused":
        this.eyeOverride = "confused";
        // The screen says it with a question mark; only the classic head cocks itself too.
        if (this.head !== "screen") this.anim("tilt", [[-0.1, 200, Ease.out], [-0.1, (duration - 0.45) * 1000, Ease.lin], [0, 250, Ease.inOut]]);
        break;
      case "notes":
        // Head down over a notepad, writing: its gaze drops (see update), and the pad comes up.
        this.notesUntil = this.clock + duration;
        // The classic head's face leans into it.
        if (isClassic(this.head)) {
          this.anim("tilt", [[0.075, 260, Ease.out], [0.075, (duration - 0.55) * 1000, Ease.lin], [0, 290, Ease.inOut]]);
          this.anim("es", [[0.9, 260, Ease.out], [0.9, (duration - 0.55) * 1000, Ease.lin], [1, 290, Ease.inOut]]);
        }
        return;
    }
    this.eyeOverrideUntil = this.clock + duration;
  }

  /** A click on it: a squash and a flat look; three in a row make it dizzy. */
  poke() {
    const n = this.clock;
    this.pokes = this.pokes.filter((p) => n - p < 1.7);
    this.pokes.push(n);
    this.cue("poke");
    this.anim("sy", [[0.84, 70, Ease.out], [1.08, 130, Ease.out], [1, 180, Ease.inOut]]);
    this.anim("sx", [[1.12, 70, Ease.out], [0.96, 130, Ease.out], [1, 180, Ease.inOut]]);
    if (this.pokes.length >= 3) {
      this.pokes = [];
      if (this.onDizzy) this.onDizzy();
      else this.setState("dizzy", true);
      return;
    }
    // A poke makes the classic head flat-eyed, and the screen squeeze shut.
    this.eyeOverride = this.head === "screen" ? "excited" : "half";
    this.eyeOverrideUntil = n + 0.8;
  }

  private hop(height: number) {
    if (this.reduced) return;
    this.anim("oy", [[-height, 170, Ease.out], [0, 320, Ease.back]], () => this.beat("land"));
    this.anim("sy", [[0.94, 80, Ease.out], [1.05, 160, Ease.out], [1, 300, Ease.back]]);
  }

  private spin(ms: number, turns: number) {
    this.roll = 0;
    this.anim("roll", [[TAU * turns, ms, Ease.inOut]], () => { this.roll = 0; });
  }

  private emit(type: Particle["type"], count: number) {
    if (this.reduced) return;
    for (let i = 0; i < count; i++) {
      const isZ = type === "z";
      this.particles.push({
        type,
        x: isZ ? 0.55 : (this.rFx() - 0.5) * 1.1,
        y: isZ ? -0.75 : -0.8 - this.rFx() * 0.2,
        vx: (this.rFx() - 0.5) * 0.35 + (isZ ? 0.2 : 0),
        vy: -(0.45 + this.rFx() * 0.35),
        age: -i * 0.14,
        life: 1.3 + this.rFx() * 0.5,
        rot: this.rFx() * TAU,
        size: 0.13 + this.rFx() * 0.07,
      });
    }
  }

  private anim(prop: Animated, keys: TweenKey[], done?: () => void) {
    this.tweens.set(prop, { prop, keys, i: 0, from: this[prop], t: 0, done });
    this.locks.add(prop);
  }

  /** Its pile's length in R, 0 without fur. */
  private furLength(): number {
    return this.fur ? furValues(this.furStyle, this.furTune).length : 0;
  }

  private currentEye(): Eye {
    return this.eyeOverride ?? this.eye;
  }

  // ── Update ─────────────────────────────────────────────────────────────────

  update(dtIn: number) {
    // A tab that comes back after a long gap never moves it more than a tenth of a second at once.
    const dt = clamp(dtIn, 0, 0.1);
    this.clock += dt;
    this.timers.advance(dt);
    const n = this.clock;
    const t = this.clock;
    const cfg = this.cfg;
    const still = this.reduced || this.studioPose;

    // Keyframes are counted in engine time, and whatever is left over when one ends carries on into the next.
    for (const tw of [...this.tweens.values()]) {
      tw.t += dt;
      while (tw.i < tw.keys.length) {
        const k = tw.keys[tw.i];
        const len = k[1] / 1000;
        const p = clamp(tw.t / len, 0, 1);
        this[tw.prop] = tw.from + (k[0] - tw.from) * k[2](p);
        if (tw.t < len) break;
        tw.from = k[0];
        tw.t -= len;
        tw.i += 1;
      }
      if (tw.i >= tw.keys.length) {
        this.tweens.delete(tw.prop);
        this.locks.delete(tw.prop);
        tw.done?.();
      }
    }

    // Gaze: the state's own look, then whoever the host points it at, then idle glances.
    let gx: number;
    let gy: number;
    if (this.studioPose) {
      gx = REF_YAW;
      gy = 0;
    } else if (n < this.notesUntil) {
      // Writing: eyes down on the page, drifting along each line. The classic head, its face
      // sliding on its body, turns toward its right hand and only looks a little down.
      if (isClassic(this.head)) {
        // The same turn on the 3D head, which turns twice as far for the same look.
        gx = (this.head === "classic3d" ? 0.43 : 0.74) + Math.sin(t * 1.4) * 0.03;
        gy = 0.75;
      } else {
        gx = Math.sin(t * 1.4) * 0.3;
        gy = 0.8;
      }
    } else if (cfg.scan === "sweep") {
      gx = Math.sin(t * 1.9) * 0.9;
      gy = -0.1 + Math.sin(t * 0.7) * 0.2;
    } else if (this.head === "orb" && (this.state === "loading" || this.state === "processing" || this.state === "generating")) {
      // The orb looks straight out, focused, while its light does the work.
      gx = this.lookX * 0.15;
      gy = this.lookY * 0.15;
    } else if (cfg.look) {
      gx = cfg.look[0] * 0.8 + this.lookX * 0.2;
      gy = cfg.look[1] * 0.8 + this.lookY * 0.2;
    } else if (n < this.lookActiveUntil) {
      gx = this.lookX;
      gy = this.lookY;
    } else {
      if (n > this.nextGlance) {
        this.glance = this.rGlance() < 0.35 ? [0, 0] : [(this.rGlance() - 0.5) * 0.7, (this.rGlance() - 0.5) * 0.4];
        this.nextGlance = n + 1.2 + this.rGlance() * 2.4;
      }
      [gx, gy] = this.glance;
    }
    if (this.state === "dizzy") gx += Math.sin(t * 8) * 0.25;
    // Quick to follow: the gaze closes most of the gap in a tenth of a second.
    if (!this.locks.has("yaw")) this.yaw = damp(this.yaw, clamp(gx, -1, 1), dt, 0.07526);
    if (!this.locks.has("pitch")) this.pitch = damp(this.pitch, clamp(gy, -1, 1), dt, 0.07526);

    // Body: a slow float, a bounce when happy, breathing, a swell on loud syllables.
    let tgOy = 0;
    // The ghost floats: a slower, deeper bob. The orb stands on the floor and only leaves it to hop.
    if (!still) {
      tgOy = cfg.bounce ? -Math.abs(Math.sin(t * 4.4)) * (this.head === "orb" ? 0.1 : 0.07)
        : this.head === "ghost" ? Math.sin(t * 1.1) * 0.06
        : this.head === "orb" ? (
          // Meditating, it floats and rises and sinks with a slow breath; generating, it bounces lightly on its toes.
          this.state === "meditating" ? MEDITATE_OY + MEDITATE_FLOAT * Math.cos((t * TAU) / 4.6)
          : this.state === "generating" ? -0.014 * (0.5 - 0.5 * Math.cos(t * 4.2))
          : this.state === "processing" ? 0.006 * Math.sin(t * 1.9)
          : 0)
        : this.state === "generating" ? -0.014 * (0.5 - 0.5 * Math.cos(t * 4.2))
        : Math.sin(t * 1.25) * 0.02;
    }
    if (!this.locks.has("oy")) this.oy = damp(this.oy, tgOy, dt, 0.0972);

    const br = still ? 0 : cfg.breathe ? 0.03 : 0.012;
    let tgSy = 1 + Math.sin(t * 1.7) * br;
    let tgSx = 1 - Math.sin(t * 1.7) * br * 0.6;
    if (this.state === "speaking" && !still) {
      tgSy += this.mouth * 0.02;
      tgSx -= this.mouth * 0.008;
    }
    if (!this.locks.has("sy")) this.sy = damp(this.sy, tgSy, dt, 0.0972);
    if (!this.locks.has("sx")) this.sx = damp(this.sx, tgSx, dt, 0.0972);
    // The screen head leans into a turn more: its whole head tips toward where it looks.
    const tgTilt = still ? 0 : this.yaw * (this.head === "screen" ? 0.1 : 0.06);
    if (!this.locks.has("tilt")) this.tilt = damp(this.tilt, tgTilt, dt, 0.0972);

    // Mouth: fast attack, slower release, like a VU meter, so it never chatters.
    const mt = cfg.mouth === "talk" ? clamp(this.voice, 0, 1) : 0;
    this.mouth = damp(this.mouth, mt, dt, mt > this.mouth ? 0.043 : 0.1003);
    if (cfg.mouth === "talk") {
      if (this.syllableArmed && this.mouth > 0.55) {
        this.syllableArmed = false;
        this.beat("syllable");
      } else if (this.mouth < 0.35) this.syllableArmed = true;
    }

    if (n > this.nextJitter) {
      this.barJitter = this.barJitter.map(() => 0.55 + this.rFx() * 0.45);
      this.nextJitter = n + 0.09;
    }
    for (let i = 0; i < 3; i++) {
      const tg = cfg.prop === "bars" ? clamp(this.voice * this.barJitter[i] * (0.8 + i * 0.2), 0, 1) : 0;
      this.bars[i] = damp(this.bars[i], tg, dt, 0.07526);
    }

    for (let c = 0; c < 3; c++) this.glowCol[c] = damp(this.glowCol[c], cfg.glow[c], dt, 0.1505);
    this.tint = damp(this.tint, cfg.tint, dt, 0.1505);
    let gi = (cfg.glowI ?? 1) * (still ? 1 : 1 + 0.05 * Math.sin(t * 1.3));
    if (this.state === "speaking") gi += this.mouth * 0.25;
    if (this.state === "listening") gi += this.room * 0.2;
    this.glowI = damp(this.glowI, gi, dt, 0.1772);

    this.notes = damp(this.notes, n < this.notesUntil ? 1 : 0, dt, n < this.notesUntil ? 0.09 : 0.07);
    if (this.notes < 0.002) this.notes = 0;
    // The orb shows its own effect for some states (orb-fx), and the classic head borrows its
    // generating trail; then the shared prop stays off.
    const orbFx = this.head === "orb" ? ORB_FX[this.state] : isClassic(this.head) ? CLASSIC_FX[this.state] : undefined;
    this.oyLag = still ? this.oy : damp(this.oyLag, this.oy, dt, 0.3);
    for (const kind of ORB_FX_KINDS) {
      const on = orbFx === kind ? 1 : 0;
      this.stateFx[kind] = damp(this.stateFx[kind], on, dt, on ? 0.11 : 0.08);
      if (this.stateFx[kind] < 0.002) this.stateFx[kind] = 0;
    }
    for (const key of PROPS) {
      const on = cfg.prop === key && !orbFx ? 1 : 0;
      this.props[key] = damp(this.props[key], on, dt, on ? 0.1255 : 0.08859);
      if (this.props[key] < 0.002) this.props[key] = 0;
    }

    if (!this.studioPose && n > this.nextBlink) {
      const e = this.currentEye();
      if (e === "pill" || e === "wide") {
        this.blink();
        if (this.rBlink() < 0.2) this.timers.after(0.24, () => this.blink());
      }
      this.nextBlink = n + 2.2 + this.rBlink() * 3.4;
    }
    if (this.eyeOverride && n > this.eyeOverrideUntil) this.eyeOverride = null;

    if (this.state === "nodding" && !still && !this.locks.has("pitch") && n > this.nextNod) {
      this.nod();
      this.nextNod = n + 2.4;
    }
    // The rim's colours flow round while it processes, faster while it generates;
    // it breathes brighter while generating, lifts with the room while listening,
    // and dims while it sleeps.
    const speed = this.state === "processing" ? 1.5 : this.state === "generating" ? 3.4 : 0;
    this.rimSpeed = damp(this.rimSpeed, speed, dt, 0.1772);
    if (!still) this.rimSpin = (this.rimSpin + this.rimSpeed * dt) % TAU;
    const level =
      this.state === "generating" ? 1.15 + 0.2 * Math.sin(t * 4.2)
      : this.state === "listening" ? 1 + this.room * 0.6
      : this.state === "sleeping" ? 0.45
      : 1;
    this.rimLevel = damp(this.rimLevel, level, dt, 0.1505);


    if (n - this.lastAmbient > 1.4) {
      this.lastAmbient = n;
      if (cfg.prop === "zz") this.emit("z", 1);
    }
    for (const p of this.particles) p.age += dt;
    this.particles = this.particles.filter((p) => p.age < p.life);

    // Soft parts (the pompom, the scarf's tail) are springs hung from its head.
    // They are driven by how it moves (its speed, and above all how fast that
    // speed changes: a jerk throws them, a steady turn lets them settle),
    // pulled back by gravity, slowed by drag, and stepped finely enough that
    // they overshoot and ring down as real soft things do. Only add-ons read them.
    if (dt > 0) {
      const hv = (this.yaw * 0.9 + this.ox * 1.4 - (this.prevYaw * 0.9 + this.prevOx * 1.4)) / dt;
      const ha = (hv - this.prevHv) / dt;
      this.prevHv = hv;
      const oyVel = (this.oy - this.prevOy) / dt;
      const wind = still ? 0 : 0.035 * Math.sin(t * 1.3) + 0.02 * Math.sin(t * 2.3 + 1);
      const tDx = clamp(-hv * 0.3 - ha * 0.012 - this.tilt * 2, -1.2, 1.2);
      const tDy = clamp(oyVel * 0.55, -1.2, 1.2);
      const tTail = clamp(tDx * 1.25 + wind, -1.3, 1.3);
      substeps(dt, (h) => {
        this.physDx.step(tDx, h, 1.332, 0.4183);
        this.physDy.step(tDy, h, 1.233, 0.4841);
        this.tailDx.step(tTail, h, 0.8115, 0.3334);
        this.physDx.x = clamp(this.physDx.x, -1.3, 1.3);
        this.physDy.x = clamp(this.physDy.x, -1.3, 1.3);
        this.tailDx.x = clamp(this.tailDx.x, -1.4, 1.4);
      });
    }
    this.prevOx = this.ox;
    this.prevYaw = this.yaw;
    this.prevOy = this.oy;
    if (this.head === "ghost") this.stepGhost(dt, t, still);
    if (this.head === "orb") this.stepOrb(dt, t, still);
  }

  /**
   * The orb's springs. One arm hangs and the other is raised in a wave, as on
   * the reference; every few seconds it waves properly. Both go up when it
   * is happy or alarmed, hang when it sleeps or sulks, and gesture as it
   * talks. Its body turns a little toward where it looks and its face the
   * rest of the way; it leans over its feet with its mood, breathes, and
   * squashes as it lands from a hop.
   */
  private stepOrb(dt: number, t: number, still: boolean) {
    const s = this.state;
    // The emote its pose follows: usually the one its eyes show, or the notes it is writing.
    const e = this.eyeOverride;
    // A wave: a short burst every seven seconds, a slow sway in between.
    const ph = t % 7;
    const burst = still ? 0 : clamp(ph / 0.25, 0, 1) * clamp((1.8 - ph) / 0.4, 0, 1);
    // What its state asks of its arms and its lean (see poses.ts); the springs below chase it.
    const want = solvePose(ORB_POSE, s, e, { t, still, mouth: this.mouth, burst, tilt: this.tilt, face: still ? ORB_FACE_YAW : this.oFaceYaw.x });
    const l = want.armL;
    const r = want.armR;
    const el = want.elbowL;
    const er = want.elbowR;

    // Its body turns a little toward where it looks; its face turns the rest of the way.
    const tgYaw = still ? 0 : clamp(this.yaw * 0.28, -0.3, 0.3);
    // Its legs hang from its hips (folded under it while it meditates); hops make them trail.
    const legL = want.legL;
    const legR = want.legR;
    // Meditating and waiting, it faces straight out; otherwise its face looks a little to our right, as on the reference.
    const centred = s === "meditating" || s === "loading";
    const tgFace = centred ? 0 : still ? ORB_FACE_YAW : clamp(ORB_FACE_YAW * (1 - Math.abs(this.yaw)) + this.yaw * 0.8, -0.9, 0.9);
    const tgRoll = want.roll;
    // It breathes, and squashes as it lands from a hop.
    const vy = dt > 0 ? (this.oy - this.oPrevY) / dt : 0;
    this.oPrevY = this.oy;
    const tgStretch = still ? 1 : clamp(1 + (this.sy - 1) * 0.8 - vy * 0.35, 0.9, 1.1);
    substeps(dt, (h) => {
      this.oArmL.step(l, h, 1.233, 0.5164);
      this.oArmR.step(r, h, 1.233, 0.5164);
      this.oReachL.step(want.reachL, h, 1.233, 0.7);
      this.oReachR.step(want.reachR, h, 1.233, 0.7);
      this.oLegL.step(legL, h, 0.8717, 0.4564);
      this.oLegR.step(legR, h, 0.8717, 0.4564);
      this.oYaw.step(tgYaw, h, 1.007, 0.8696);
      this.oFaceYaw.step(tgFace, h, 1.51, 0.8433);
      this.oRoll.step(tgRoll, h, 1.007, 0.7115);
      this.oStretch.step(tgStretch, h, 1.743, 0.4564);
      if (!still) this.stepLimbs(h);
    });
    if (still) this.restLimbs();
    this.oElbL = damp(this.oElbL, el, dt, 0.08664);
    this.oElbR = damp(this.oElbR, er, dt, 0.08664);
    this.oFoldL = damp(this.oFoldL, want.foldL, dt, 0.09);
    this.oBowL = damp(this.oBowL, want.bowArmL, dt, 0.09);
    this.oBowR = damp(this.oBowR, want.bowArmR, dt, 0.09);
    this.oFoldR = damp(this.oFoldR, want.foldR, dt, 0.09);
    this.oLegFold = damp(this.oLegFold, want.legFold, dt, 0.12);
    this.oMudra = damp(this.oMudra, want.mudra, dt, 0.1);
    for (const k of Object.keys(this.oHand) as (keyof typeof this.oHand)[]) this.oHand[k] = damp(this.oHand[k], want[k], dt, 0.07);
  }

  /**
   * Its limbs, as soft chains hung from its body. Each is held where its state wants it (the
   * springs above); the chain is what the body's own motion does to it: a hop leaves the legs
   * behind and swings them after, a turn makes the arms trail, a tumble throws all four into
   * ribbons. It runs on screen, in R, where motion is real, and comes back to the swing and
   * sideways bow the shader draws each limb with.
   */
  private stepLimbs(h: number) {
    const body = this.orbBody(false);
    const m = orbMatrix(body);
    const hold = [this.oArmL.x, this.oArmR.x, this.oLegL.x, this.oLegR.x];
    for (let i = 0; i < 4; i++) {
      const arm = i < 2;
      const sd = i % 2 ? 1 : -1;
      const root = arm ? ORB_ARM_ROOT : ORB_LEG_ROOT;
      const ax = sd * root[0];
      const ay = root[1];
      const swing = hold[i];
      // The chain keeps each limb's full length: folding is only how it is drawn, and a very short chain would spin.
      const len = arm ? orbArmLength(swing) : ORB_LEG_LENGTH;
      const dx = arm ? sd * Math.sin(swing) : Math.sin(swing);
      const dy = Math.cos(swing);
      // Where it hangs from and where its tip would be at rest, on screen.
      const A = orbToWorld(body, m, [ax, ay, 0]);
      const T = orbToWorld(body, m, [ax + dx * len, ay + dy * len, 0]);
      const wx = T[0] - A[0];
      const wy = T[1] - A[1];
      const wl = Math.hypot(wx, wy) || 1e-9;
      const chain = this.oChains[i];
      chain.step(A[0], A[1], wx / wl, wy / wl, wl / 2, h, arm ? ARM_FREQ : LEG_FREQ, arm ? ARM_DAMP : LEG_DAMP, LIMB_BEND);
      // Back in its own space: the chord from root to tip gives the swing; how far the middle sits off it, the bow.
      const mid = orbFromWorld(body, m, chain.x[0], chain.y[0]);
      const tip = orbFromWorld(body, m, chain.x[1], chain.y[1]);
      let cx = tip[0] - ax;
      let cy = tip[1] - ay;
      const cl = Math.hypot(cx, cy) || 1e-9;
      cx /= cl;
      cy /= cl;
      const off = 2 * ((mid[0] - (ax + tip[0]) / 2) * cy - (mid[1] - (ay + tip[1]) / 2) * cx);
      // The angle nearest the one it had a moment ago, so an arm swung up and over carries on past straight up.
      const got = arm ? Math.atan2(sd * cx, cy) : Math.atan2(cx, cy);
      const was = this.oLimb[i].swing;
      this.oLimb[i].swing = was + Math.atan2(Math.sin(got - was), Math.cos(got - was));
      this.oLimb[i].bend = clamp(off, -0.7, 0.7);
    }
  }

  /** Still (reduced motion, a studio pose): every limb straight at rest, and the chains forget where they were. */
  private restLimbs() {
    const hold = [this.oArmL.x, this.oArmR.x, this.oLegL.x, this.oLegR.x];
    for (let i = 0; i < 4; i++) {
      this.oLimb[i].swing = hold[i];
      this.oLimb[i].bend = 0;
      this.oChains[i].forget();
    }
  }

  /** How its body stands this moment (the limbs, which hang from it, are filled in by the caller). */
  private orbBody(still: boolean): OrbPose {
    return {
      yaw: still ? 0 : this.oYaw.x,
      roll: still ? 0 : this.oRoll.x,
      x: this.ox,
      y: this.oy - 0.32,
      pivot: ORB_FLOOR,
      armL: this.oLimb[0].swing,
      elbowL: this.oElbL,
      sweepL: clamp(this.oLimb[0].bend + this.oBowL, -0.7, 0.7),
      armR: this.oLimb[1].swing,
      elbowR: this.oElbR,
      sweepR: clamp(this.oLimb[1].bend + this.oBowR, -0.7, 0.7),
      reachL: this.oReachL.x,
      reachR: this.oReachR.x,
      foldL: this.oFoldL,
      foldR: this.oFoldR,
      legFold: this.oLegFold,
      mudra: this.oMudra,
      ...this.oHand,
      legL: still ? 0 : this.oLimb[2].swing,
      bowL: still ? 0 : this.oLimb[2].bend,
      legR: still ? 0 : this.oLimb[3].swing,
      bowR: still ? 0 : this.oLimb[3].bend,
      stretch: still ? 1 : this.oStretch.x,
      faceYaw: still ? ORB_FACE_YAW : this.oFaceYaw.x,
      facePitch: still ? 0 : this.pitch * 0.4,
      faceRoll: this.state === "dizzy" ? -0.14 : -0.14 + this.roll,
    };
  }

  /**
   * The ghost's arms: held out and up, as on the reference, lifting higher
   * when it is happy or alarmed, drooping when it sleeps or sulks, one raised
   * while it thinks, and always bobbing a little, each on its own spring.
   */
  private stepGhost(dt: number, t: number, still: boolean) {
    const s = this.state;
    const e = this.eyeOverride;
    // It drifts on a slow figure-eight while it floats; how fast it moves drives the rest.
    this.gDrift = still ? 0 : 0.07 * Math.sin(t * 0.47) + 0.025 * Math.sin(t * 1.31 + 1.2);
    const x = this.ox + this.gDrift;
    const vx = dt > 0 ? (x - this.gPrevX) / dt : 0;
    const vy = dt > 0 ? (this.oy - this.gPrevY) / dt : 0;
    const vYaw = dt > 0 ? (this.yaw - this.gPrevYaw) / dt : 0;
    this.gPrevX = x;
    this.gPrevY = this.oy;
    this.gPrevYaw = this.yaw;
    // The skirt trails behind the way it drifts and turns; the body leans into it.
    const tgBend = still ? 0 : clamp(-vx * 1.1 - vYaw * 0.04, -0.16, 0.16);
    const tgLean = still ? 0 : clamp(vx * 0.6, -0.08, 0.08);
    // Rising, it stretches a touch; settling, it squashes and its hem flares.
    const tgStretch = still ? 1 : clamp(1 - vy * 0.3, 0.95, 1.05);
    // What its state asks of its arms and its cock of the head (see poses.ts); the springs below chase it.
    const want = solvePose(GHOST_POSE, s, e, { t, still, mouth: this.mouth, vy, tilt: this.tilt, pitch: this.pitch });
    const l = want.armL;
    const r = want.armR;
    // Head and shoulders are one firm toy piece. It turns to look, its skirt coming round after it.
    const tgYaw = still ? 0 : clamp(this.yaw * 0.6, -0.55, 0.55);
    const tgPitch = want.pitch;
    const tgRoll = clamp(want.roll, -0.16, 0.16);
    substeps(dt, (h) => {
      // The body turns briskly and settles without wobble; the skirt follows on a slower, looser spring.
      this.bYaw.step(tgYaw, h, 1.233, 0.9037);
      this.sYaw.step(this.bYaw.x, h, 0.5955, 0.6013);
      this.hPitch.step(tgPitch, h, 1.125, 0.7071);
      this.hRoll.step(tgRoll, h, 1.007, 0.7115);
      this.armL.step(l, h, 1.18, 0.4045);
      this.armR.step(r, h, 1.18, 0.4045);
      // Cloth is loose: the hem overshoots and swings back before it settles.
      this.gBend.step(tgBend, h, 0.8115, 0.3138);
      this.gLean.step(tgLean, h, 1.007, 0.5534);
      this.gStretch.step(tgStretch, h, 1.51, 0.4743);
    });
  }

  /** How far its head is turned, in radians: the 3D head turns further. */
  private get turnYaw(): number {
    return this.yaw * (this.head === "classic3d" ? G3.maxYaw : G.maxYaw);
  }
  private get turnPitch(): number {
    return this.pitch * (this.head === "classic3d" ? G3.maxPitch : G.maxPitch);
  }

  /** Its pose, for add-ons to draw against. */
  private addonPose(R: number): AddonPose {
    const a = this.turnYaw;
    const b = this.turnPitch;
    return {
      R,
      a,
      b,
      fx: Math.sin(a) * G.plateDepth * R,
      fy: Math.sin(b) * G.plateDepth * R,
      ca: Math.cos(a),
      cb: Math.cos(b),
      tilt: this.tilt,
      swayX: this.physDx.x,
      swayY: this.physDy.x,
      tailX: this.tailDx.x,
      tailVX: this.tailDx.v,
      t: this.clock,
      level: Math.max(this.voice, this.room),
      owner: this,
      full3d: this.head === "classic3d",
      // What its eyes look like, for the visor that shows them.
      eyes: `${this.currentEye()}|${Math.round(this.open * 8)}|${Math.round(this.roll * 30)}|${/spiral|star/.test(this.currentEye()) ? Math.floor(this.clock * 30) : 0}`,
      fur: this.furLength(),
      // The 3D head leans as one piece (tilt, in its turn); only its features spin in the face's plane.
      faceRoll: this.head === "classic3d" ? this.roll : this.tilt + this.roll,
      face: this.face3d?.face ?? null,
      faceExt: FACE_EXT,
    };
  }

  // ── Draw ───────────────────────────────────────────────────────────────────

  /** Draws its centred on (cx, cy) with body radius R. */
  draw(x: Ctx, cx: number, cy: number, R: number) {
    if (this.head === "ghost") {
      this.drawGhost(x, cx, cy, R);
      return;
    }
    if (this.head === "orb") {
      this.drawOrb(x, cx, cy, R);
      return;
    }
    if (this.shadow && !this.studioPose) this.drawShadow(x, cx, cy, R);
    x.save();
    x.translate(cx + this.ox * R, cy + this.oy * R);
    // The screen head has no halo of its own: its rim light is the glow.
    if (this.head !== "screen") this.drawGlow(x, R);
    // Its state's effect (generating: the orb's trail of light), the part behind it.
    const fxOn = isClassic(this.head) && ORB_FX_KINDS.some((k) => this.stateFx[k] > 0);
    const fxT = this.reduced ? 0.9 : this.clock;
    if (fxOn) drawOrbFx(x, R * CLASSIC_FX_BALL, this.stateFx, fxT, "back");

    x.save();
    x.scale(this.sx, this.sy);
    if (this.head === "screen") {
      // Everything it shows is on its screen and its rim: nothing floats round it.
      // The whole head also shifts a little toward where it looks.
      x.translate(this.yaw * 0.055 * R, this.pitch * 0.04 * R);
      this.drawScreen(x, R);
      x.restore();
      x.restore();
      return;
    }
    const body = bodyPath(R, G.bodyRx);
    const pose = this.addons.size ? this.addonPose(R) : null;
    const furRgb = this.fur && this.color ? hexRgb(this.color) : null;
    // Fur is a solid that turns with it, drawn on the GPU (body-gl). Its own
    // smooth round body is drawn in 2D, as it always was -- a plain ball looks
    // the same turned -- and so is everything where WebGL2 is missing, with
    // the 2D fur from body. A headset on GPU fur is drawn whole under it, and
    // the fur presses, shades and gives way round it (merged).
    const m = x.getTransform();
    const solid = this.fur ? this.solidBody(R * Math.hypot(m.a, m.b), pose) : null;
    if (pose) {
      // Shell fur takes the headset in and wraps it; over strands it is drawn in layers, round them.
      pose.merged = !!solid && !this.strandCoat() && this.addons.has("studio");
      const c = this.color ? hexRgb(this.color) : [246, 243, 238];
      pose.furColor = [c[0] / 255, c[1] / 255, c[2] / 255];
      drawAddonsBehind(x, this.addons, pose);
    }
    if (solid) {
      x.drawImage(solid, -BODY_EXTENT * R, -BODY_EXTENT * R, 2 * BODY_EXTENT * R, 2 * BODY_EXTENT * R);
      // Its face rides on the solid's front.
      this.faceDepth = FRONT_DEPTH;
      this.plushFace = true;
    } else {
      if (this.fur) drawFurUnder(x, body, R, furRgb);
      this.drawBody(x, body, R);
      if (this.fur) drawFur(x, body, R, furRgb, this.physDx.x);
      this.faceDepth = G.plateDepth;
      this.plushFace = false;
    }
    // Where what it wears touches its fur, a soft shade on the fur, under its face.
    if (pose) drawAddonsContact(x, this.addons, pose);
    x.save();
    // A turned solid's face stays on its front, so only the 2D body clips it.
    if (!solid) x.clip(body);
    // The 3D head's face is wrapped onto its ball; where that can't be drawn, it slides as the classic's does.
    if (this.head !== "classic3d" || !this.drawFace3d(x, R, pose)) this.drawFace(x, R, pose);
    x.restore();
    if (pose) drawAddonsFront(x, this.addons, pose);
    if (this.notes > 0) this.drawClassicNotes(x, R);
    x.restore();

    // The part in front: the near side of the trail.
    if (fxOn) drawOrbFx(x, R * CLASSIC_FX_BALL, this.stateFx, fxT, "front");
    this.drawProps(x, R);
    this.drawParticles(x, R);
    x.restore();
  }

  /**
   * Taking notes, the classic head: a pad held low at its right and a pen at its left, each in a
   * furry mitten. The mittens are a drawing of their own, kept and laid over the pad and pen, so
   * the writing moves them in 2D and the fur is never redrawn for it. They rise into place as `notes` comes up.
   */
  private drawClassicNotes(x: Ctx, R: number) {
    const k = clamp(this.notes, 0, 1);
    const still = this.reduced || this.studioPose;
    const t = this.clock;
    // The writing: small loops of the pen hand, drifting along the line and back.
    const wx = still ? 0 : 0.012 * Math.sin(t * 9.5) + 0.018 * Math.sin(t * 1.4);
    const wy = still ? 0 : 0.01 * Math.sin(t * 13.3 + 1);
    const hold = still ? 0 : 0.006 * Math.sin(t * 2.1);
    x.save();
    x.translate(0, (1 - k) * 0.55 * R);
    x.globalAlpha = clamp(k * 1.5, 0, 1);

    // The pen first, then the pad over it: its point goes behind the pad's edge.
    x.save();
    x.translate(wx * R, wy * R);
    drawNotesPen(x, R, [-0.12, 0.36], [0.18, 0.7]);
    x.restore();
    x.save();
    x.translate(0, hold * R);
    drawNotesPad(x, R);
    x.restore();

    const m = x.getTransform();
    const hands = this.notesHands(R * Math.hypot(m.a, m.b));
    if (hands) {
      const size = 2 * BODY_EXTENT * R;
      const place = (left: boolean, dx: number, dy: number) => {
        x.save();
        // The drawing holds both: each is cut out by which side of the gap between them it is on.
        x.beginPath();
        x.rect(left ? -BODY_EXTENT * R : 0.2 * R, -BODY_EXTENT * R, BODY_EXTENT * R + (left ? 0.2 * R : -0.2 * R), size);
        x.clip();
        x.drawImage(hands, -BODY_EXTENT * R + dx * R, -BODY_EXTENT * R + dy * R, size, size);
        x.restore();
      };
      place(true, wx, wy);
      place(false, 0, hold);
    }
    x.restore();
  }

  /** The mittens' drawing, for this coat and size. Null where the solid can't be drawn. */
  private notesHands(pxPerR: number): HTMLCanvasElement | null {
    if (typeof document === "undefined" || solidBodyLive() === null) return null;
    const px = solidPxPerR(pxPerR);
    const params = this.fur ? furVector(this.furStyle, this.furTune) : null;
    const key = poseKey({ fur: this.fur, color: this.color, px, params }, { px: 0 });
    if (this.mittens?.key === key) return this.mittens.canvas;
    const canvas = this.mittens?.canvas ?? document.createElement("canvas");
    const look = { fur: this.fur, color: this.color ? hexRgb(this.color) : null, params };
    const solid = document.createElement("canvas");
    if (!drawSolidHands(solid, look, px)) return null;
    // Laid with their shade, baked in once: it falls on the pad, the pen and the fur under them, and
    // where a mitten fades into the coat it casts none, so the join stays clean.
    canvas.width = solid.width;
    canvas.height = solid.height;
    const c = canvas.getContext("2d");
    if (!c) return solid;
    c.shadowColor = "rgba(10,22,52,0.42)";
    c.shadowBlur = 0.09 * px;
    c.shadowOffsetX = -0.008 * px;
    c.shadowOffsetY = 0.045 * px;
    c.drawImage(solid, 0, 0);
    this.mittens = { canvas, key };
    return canvas;
  }

  /**
   * The ghost: a warm glow on the floor under it, the cloth as a solid on the
   * GPU where it can be (a 2D sheet elsewhere), its face painted onto its
   * head's curve, and what floats round its head.
   */
  private drawGhost(x: Ctx, cx: number, cy: number, R: number) {
    const live = typeof document === "undefined" ? null : ghostLive();
    const t = this.clock;
    const still = this.reduced || this.studioPose || !live;
    const pose: GhostPose = {
      yaw: still ? 0 : this.bYaw.x,
      pitch: still ? 0 : this.hPitch.x,
      roll: still ? this.tilt * 0.6 : this.hRoll.x + this.gLean.x,
      x: this.ox + (still ? 0 : this.gDrift),
      y: this.oy + 0.04,
      time: still ? 0 : t,
      armL: this.armL.x,
      armR: this.armR.x,
      flare: 1 + (this.sy - 1) * 1.5 + (still ? 0 : (1 - this.gStretch.x) * 1.6),
      skirt: still ? 0 : clamp(this.sYaw.x - this.bYaw.x, -0.3, 0.3),
      bend: still ? 0 : this.gBend.x,
      stretch: still ? 1 : this.gStretch.x,
    };
    x.save();
    x.translate(cx, cy);

    // Its glow on the floor: broad and soft, fainter the higher it floats.
    if (this.shadow && !this.studioPose) {
      const lift = clamp(-this.oy, -0.1, 0.4);
      x.save();
      x.translate((this.ox + this.gDrift) * R, (GHOST_HEM + 0.42) * R);
      x.scale(1, 0.16);
      const r = R * (0.95 + lift * 0.8);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
      g.addColorStop(0, `rgba(255,214,160,${(0.42 * (1 - lift)).toFixed(3)})`);
      g.addColorStop(0.5, `rgba(255,190,130,${(0.16 * (1 - lift)).toFixed(3)})`);
      g.addColorStop(1, "rgba(255,180,120,0)");
      x.fillStyle = g;
      x.fillRect(-r, -r, 2 * r, 2 * r);
      x.restore();
    }

    let drawn = false;
    if (live !== null) {
      const m = x.getTransform();
      const px = ghostPxPerR(R * (Math.hypot(m.a, m.b) || 1));
      const rect: [number, number, number, number] = [
        Math.round((pose.x - 1.5) * 20) / 20,
        Math.round((pose.y - 1.85) * 20) / 20,
        Math.round((pose.x + 1.5) * 20) / 20,
        Math.round((pose.y + 1.55) * 20) / 20,
      ];
      // The folds ripple all the time: small drawings follow at a gentler rate.
      const key = ghostKey(pose, rect, px);
      if (this.ghostSolid?.key !== key) {
        const canvas = this.ghostSolid?.canvas ?? document.createElement("canvas");
        if (drawGhostSolid(canvas, pose, rect, px)) this.ghostSolid = { canvas, key };
        else this.ghostSolid = null;
      }
      if (this.ghostSolid) {
        x.drawImage(this.ghostSolid.canvas, rect[0] * R, rect[1] * R, (rect[2] - rect[0]) * R, (rect[3] - rect[1]) * R);
        drawn = true;
      }
    }
    if (!drawn) {
      x.save();
      x.translate(pose.x * R, pose.y * R);
      x.rotate(pose.roll);
      paintGhostFlat(x, R, pose.time, pose.armL, pose.armR);
      x.restore();
    }

    // The face, on the head's curve.
    const eye = this.currentEye();
    const kind = this.cfg.mouth;
    const mouth: GhostMouth =
      kind === "talk" || this.mouth > 0.05 ? "talk"
      : kind === "flat" ? "flat"
      : this.state === "sleeping" || this.state === "dizzy" || eye === "wide" ? "o"
      : this.state === "error" ? "frown"
      : "smile";
    const feature = (u: number, v: number, paint: () => void) => {
      const f = ghostFacePoint(pose, u, v);
      if (f.facing < 0.12) return;
      x.save();
      x.translate(f.at[0] * R, f.at[1] * R);
      x.transform(f.ax[0], f.ax[1], f.ay[0], f.ay[1], 0, 0);
      x.globalAlpha = clamp((f.facing - 0.12) * 5, 0, 1);
      paint();
      x.restore();
    };
    const blush = this.state === "happy" || eye === "heart" || eye === "happy" ? 1 : 0.75;
    for (const sd of [-1, 1]) feature(sd * 0.37, -0.38, () => paintGhostBlush(x, R, blush));
    for (const sd of [-1, 1]) {
      feature(sd * 0.27, -0.54, () => {
        x.rotate(this.roll);
        paintGhostEye(x, R, sd, eye, this.open, this.es, this.yaw, this.pitch, this.clock);
      });
    }
    feature(0.0, -0.4, () => paintGhostMouth(x, R, mouth, this.mouth));

    const hc = ghostFacePoint(pose, 0, -0.6);
    x.translate(hc.at[0] * R, hc.at[1] * R);
    this.drawProps(x, R);
    this.drawParticles(x, R);
    x.restore();
  }

  /**
   * The orb: a soft shadow on the floor under its feet, its body as a solid on
   * the GPU where it can be (a flat 2D figure elsewhere), its two dots painted
   * onto the ball's curve, and what floats over its head.
   */
  private drawOrb(x: Ctx, cx: number, cy: number, R: number) {
    const live = typeof document === "undefined" ? null : orbLive();
    const still = this.reduced || this.studioPose || !live;
    // The figure is centred on the stage: its ball sits above the middle, its feet below.
    const pose = this.orbBody(still);
    x.save();
    x.translate(cx, cy);

    // Its shadow on the floor: a broad soft pool, and a darker touch under each foot; fainter as it hops.
    const floorY = -0.32 + ORB_FLOOR * ORB_SIZE;
    if (this.shadow && !this.studioPose) {
      // Floating in meditation it has left the floor: its shadow fades with its aura coming in.
      const lift = clamp(-this.oy * 6, 0, 0.8) + (1 - clamp(-this.oy * 6, 0, 0.8)) * this.stateFx.aura;
      x.save();
      x.translate(this.ox * R, floorY * R);
      x.scale(1, 0.14);
      const pool = (px: number, r: number, a: number) => {
        const g = x.createRadialGradient(px, 0, 0, px, 0, r);
        g.addColorStop(0, `rgba(0,60,200,${(a * (1 - lift)).toFixed(3)})`);
        g.addColorStop(0.5, `rgba(0,60,200,${(a * 0.45 * (1 - lift)).toFixed(3)})`);
        g.addColorStop(1, "rgba(0,60,200,0)");
        x.fillStyle = g;
        x.fillRect(px - r, -r, 2 * r, 2 * r);
      };
      pool(0, R * 0.62, 0.42);
      for (const sd of [-1, 1]) pool(sd * 0.24 * ORB_SIZE * R, R * 0.16, 0.3);
      x.restore();
    }

    // Its state's effect, the part behind it: an aura, and the far side of its rings and trails.
    const bc = orbToWorld(pose, orbMatrix(pose), [0, 0, 0]);
    const fxOn = ORB_FX_KINDS.some((k) => this.stateFx[k] > 0);
    // With reduced motion each effect holds one calm frame.
    const fxT = this.reduced ? 0.9 : this.clock;
    // The effects follow its body: where it is in its meditating breath, and how far the slower aura trails behind.
    const motion: OrbFxMotion = {
      rise: clamp((MEDITATE_OY + MEDITATE_FLOAT - this.oy) / (2 * MEDITATE_FLOAT), 0, 1),
      lag: (this.oyLag - this.oy) / ORB_SIZE,
    };
    if (fxOn) {
      x.save();
      x.translate(bc[0] * R, bc[1] * R);
      drawOrbFx(x, R * ORB_SIZE, this.stateFx, fxT, "back", motion);
      x.restore();
    }

    let drawn = false;
    let orbRect: [number, number, number, number] = [0, 0, 0, 0];
    if (live !== null) {
      const m = x.getTransform();
      const px = orbPxPerR(R * (Math.hypot(m.a, m.b) || 1));
      const rect: [number, number, number, number] = [
        Math.round((pose.x - 1.45) * 20) / 20,
        Math.round((pose.y - 1.0) * 20) / 20,
        Math.round((pose.x + 1.45) * 20) / 20,
        Math.round((pose.y + 1.55) * 20) / 20,
      ];
      orbRect = rect;
      const key = orbKey(pose, rect, px);
      if (this.orbSolid?.key !== key) {
        const canvas = this.orbSolid?.canvas ?? document.createElement("canvas");
        // What stands in front of its face (a hand across it) is drawn separately, to go over the face.
        const over = orbFrontNeeded(pose);
        const front = over ? this.orbSolid?.front ?? document.createElement("canvas") : null;
        if (drawOrbSolid(canvas, pose, rect, px, front ?? undefined)) this.orbSolid = { canvas, front, key };
        else this.orbSolid = null;
      }
      if (this.orbSolid) {
        x.drawImage(this.orbSolid.canvas, rect[0] * R, rect[1] * R, (rect[2] - rect[0]) * R, (rect[3] - rect[1]) * R);
        drawn = true;
      }
    }
    if (!drawn) {
      x.save();
      x.translate(pose.x * R, pose.y * R);
      paintOrbFlat(x, R, ORB_SIZE, ORB_FLOOR, pose.armL, pose.armR);
      x.restore();
    }

    // The face, on the ball's curve: two dots, and a mouth only while it talks or is startled.
    const eye = this.currentEye();
    const feature = (u: number, v: number, paint: () => void) => {
      const f = orbFacePoint(pose, u, v);
      if (f.facing < 0.12) return;
      x.save();
      x.translate(f.at[0] * R, f.at[1] * R);
      x.transform(f.ax[0], f.ax[1], f.ay[0], f.ay[1], 0, 0);
      x.globalAlpha = clamp((f.facing - 0.12) * 5, 0, 1);
      paint();
      x.restore();
    };
    for (const sd of [-1, 1]) {
      feature(sd * 0.245, -0.29, () => paintOrbEye(x, R, sd, eye, this.open, this.es, this.yaw, this.pitch, this.clock));
    }
    const talk = this.mouth > 0.05 || this.cfg.mouth === "talk";
    if (talk || eye === "wide") feature(0, -0.08, () => paintOrbMouth(x, R, talk ? this.mouth : 0.5));

    // A hand across its face goes over the dots.
    if (drawn && this.orbSolid?.front) {
      x.drawImage(this.orbSolid.front, orbRect[0] * R, orbRect[1] * R, (orbRect[2] - orbRect[0]) * R, (orbRect[3] - orbRect[1]) * R);
    }

    // What floats round it is sized to the ball and centred on it, not on the stage.
    x.translate(bc[0] * R, bc[1] * R);
    // Its state's effect, the part in front: the near side of its rings and trails, its thought bubble.
    if (fxOn) drawOrbFx(x, R * ORB_SIZE, this.stateFx, fxT, "front", motion);
    this.drawProps(x, R * ORB_SIZE);
    this.drawParticles(x, R * ORB_SIZE);
    x.restore();
  }

  /** The screen head (screen-head): its own shell and face, the same states and timing. */
  private drawScreen(x: Ctx, R: number) {
    const eye = this.currentEye();
    // Thinking has a face of its own on the screen; elsewhere it shares the engine's eyes.
    const glyph: ScreenGlyph =
      this.state === "loading" ? "loading"
      : this.state === "generating" && !this.eyeOverride ? "generating"
      : eye === "pill" && this.state === "thinking" ? "think"
      : eye;
    const t = this.clock;
    drawScreenHead(x, R, {
      yaw: this.yaw,
      pitch: this.pitch,
      tilt: this.tilt,
      roll: this.roll,
      open: this.open,
      es: this.es,
      glyph,
      mouth: this.mouth,
      talking: this.cfg.mouth === "talk",
      t: this.clock,
      rim: {
        spin: this.rimSpin,
        chase: this.state === "loading" ? t * 3.8 : null,
        level: this.rimLevel,
      },
    });
  }

  /**
   * Its body as a solid, turned as its face is, at `pxPerR` device pixels per
   * R. Redrawn only when something it shows changes; where the GPU is a
   * software one, drawn once, facing forward. Null where it can't be drawn.
   */
  /** Turns in steps: real hair is the costliest thing here, so its steps are only as fine as the size can show. */
  private turnStep(px: number): (v: number) => number {
    const fine = this.strandCoat() ? (px < 80 ? 24 : px < 160 ? 50 : 110) : 250;
    return (v) => Math.round(v * fine) / fine;
  }

  /** Whether its coat is drawn as strands: Classic 3D in plush. */
  private strandCoat(): boolean {
    return this.head === "classic3d" && this.fur && this.furStyle === "plush";
  }

  private solidBody(pxPerR: number, pose: AddonPose | null = null): HTMLCanvasElement | null {
    if (typeof document === "undefined") return null;
    const live = solidBodyLive();
    if (live === null) return null;
    const px = solidPxPerR(pxPerR);
    // Turns in steps too small to see, so a settled gaze stops redrawing.
    const step = this.turnStep(px);
    const yaw = live ? step(this.turnYaw) : 0;
    const pitch = live ? step(this.turnPitch) : 0;
    const full = this.head === "classic3d";
    const params = this.fur ? furVector(this.furStyle, this.furTune) : null;
    const ft = faceValues(this.faceTune);
    // The headset it wears, turned as it is drawn: the fur presses, shades and parts round it.
    const hs = pose && this.addons.has("studio") ? headsetTurnFor(pose).map(step) : null;
    const key = poseKey({ full, fur: this.fur, color: this.color, facePlate: this.facePlate, px, yaw, pitch, params, faceTune: this.faceTune, hs, fit: hs ? headsetFit(this.furLength()) : null }, { px: 0, yaw: 0, pitch: 0 });
    if (this.solid?.key === key) return this.solid.canvas;
    const canvas = this.solid?.canvas ?? document.createElement("canvas");
    // Classic 3D in plush wears real hair, strand by strand (strand-gl); else, or without it, the shells.
    if (this.strandCoat()) {
      const fur = furValues(this.furStyle, this.furTune);
      const coat = {
        color: (this.color ? hexRgb(this.color) : [246, 243, 238]) as [number, number, number],
        // The reference's own face: its middle (in R), and its traced outline, a little bigger.
        face: this.facePlate ? { at: [0.033, ft.lift - 0.076] as const, size: [1.09 * ft.width, 1.09 * ft.height] as const } : null,
        length: fur.length / 0.098,
        curl: fur.curl / 0.6,
        width: fur.thickness / 10,
        density: fur.density / 0.8,
        exposure: fur.exposure / 1.12,
        headset: hs ? { turn: hs, fit: headsetFit(this.furLength()) } : null,
      };
      if (drawStrandFur(canvas, Math.round(2 * BODY_EXTENT * px), BODY_EXTENT, headTurn(yaw, pitch, 0), coat)) {
        this.solid = { canvas, key };
        return canvas;
      }
    }
    // With fur, its face plate is a patch of pale fur, placed as drawFace places the plate.
    // On the 3D head it is on the ball itself, in its own x and y, and turns with it.
    const face: [number, number, number, number] | null =
      this.fur && this.facePlate && full
        ? // The reference's own muzzle: its middle (in R), and its traced outline's size (body-gl).
          [0.033, ft.lift - 0.076, ft.width, ft.height]
        : this.fur && this.facePlate
        ? [
            Math.sin(yaw) * FRONT_DEPTH,
            Math.sin(pitch) * FRONT_DEPTH + ft.lift,
            // A little smaller than the plate: a pale muzzle, as plush toys have.
            0.98 * G.plateRx * Math.cos(yaw) * ft.width,
            0.9 * G.plateRy * Math.cos(pitch) * ft.height,
          ]
        : null;
    const look = {
      fur: this.fur,
      color: this.color ? hexRgb(this.color) : null,
      face,
      faceVelvet: [ft.softness, ft.velvet, ft.patchTint] as [number, number, number],
      params,
      face3d: full,
      headset: hs ? { turn: hs, fit: headsetFit(this.furLength()) } : null,
    };
    if (!drawSolidBody(canvas, look, yaw, pitch, px, full ? headTurn(yaw, pitch, 0) : undefined)) return null;
    this.solid = { canvas, key };
    return canvas;
  }

  /**
   * Classic 3D's, as in its reference's studio: a deep navy contact line right under its fluff and a
   * soft blue pool spreading round it.
   */
  private drawStudioShadow(x: Ctx, cx: number, cy: number, R: number, spread: number, fade: number) {
    const layer = (r: number, flat: number, down: number, rgb: string, alpha: number) => {
      x.save();
      x.translate(cx + this.ox * R, cy + down * R);
      x.scale(1, flat);
      const g = x.createRadialGradient(0, 0, 0, 0, 0, r * R * spread);
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        g.addColorStop(t, `rgba(${rgb},${(alpha * fade * Math.max(0, Math.exp(-Math.pow(t * 1.9, 2)) - 0.027)).toFixed(4)})`);
      }
      x.fillStyle = g;
      x.beginPath();
      x.arc(0, 0, r * R * spread, 0, TAU);
      x.fill();
      x.restore();
    };
    layer(1.55, 0.17, 1.1, "22,74,150", 0.5);
    layer(1.0, 0.13, 1.09, "10,52,112", 0.7);
    layer(0.62, 0.085, 1.075, "3,24,60", 0.95);
  }

  /**
   * Its shadow on the floor: a tight dark core where it is closest and a wide
   * soft penumbra round it, both falling off smoothly to nothing (no rim).
   * Floating higher makes it broader, paler and softer, as light does.
   */
  private drawShadow(x: Ctx, cx: number, cy: number, R: number) {
    const lift = clamp(-this.oy, 0, 0.4);
    const spread = 1 + lift * 1.6;
    const fade = 1 - lift * 1.6;
    const half = (this.head === "screen" ? 1.12 : isClassic(this.head) && this.fur ? 1.05 : 0.9) * R;
    const bottom = this.head === "screen" ? SCREEN_HEAD_BOTTOM : BODY_BOTTOM;
    x.save();
    if (this.head === "classic3d" && this.fur) return this.drawStudioShadow(x, cx, cy, R, spread, fade);
    // The classic ball's fluff reaches its floor: the shadow meets it rather than floating under it.
    x.translate(cx + this.ox * R, cy + (bottom + (isClassic(this.head) && this.fur ? 0.045 : 0.2)) * R);
    x.scale(1, 0.13);
    // A gaussian falloff from the centre, as soft shadows have.
    const layer = (r: number, alpha: number) => {
      const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
      for (let i = 0; i <= 10; i++) {
        const t = i / 10;
        g.addColorStop(t, `rgba(18,16,28,${(alpha * Math.exp(-Math.pow(t * 2.1, 2))).toFixed(4)})`);
      }
      x.fillStyle = g;
      x.beginPath();
      x.arc(0, 0, r, 0, TAU);
      x.fill();
    };
    layer(half * 1.3 * spread, 0.16 * fade);
    layer(half * 0.8 * spread, 0.2 * fade);
    layer(half * 0.5, 0.34 * fade);
    x.restore();
  }

  private drawGlow(x: Ctx, R: number) {
    const I = this.glowI;
    const studio = this.studioPose;
    const amt = studio ? 1 : this.glowAmount;
    if (I <= 0.01 || amt <= 0.01) return;
    const r1 = R * (studio ? 1.6 : 1.12 + 0.48 * amt) * (0.85 + 0.15 * I);
    const stops = studio ? STUDIO_GLOW_STOPS : GLOW_STOPS;
    // A soft halo carries more of the state's colour than white.
    const tint = studio ? this.tint : clamp(this.tint * 1.6, 0, 1);
    // Cool light spills from the left, warm from the right. The halo is an
    // ellipse raised 0.125 R and squashed to 0.925: as strong above it as at
    // the sides, fading underneath, as in a studio render.
    for (const [dx, base] of [[-0.06, GLOW_COOL], [0.06, GLOW_WARM]] as const) {
      const col = mix(base, this.glowCol, tint);
      x.save();
      x.translate(dx * R, -0.125 * R);
      x.scale(1, 0.925);
      const g = x.createRadialGradient(0, 0, 0.9 * R, 0, 0, r1);
      for (const [o, a] of stops) g.addColorStop(o, rgba(col, a * amt * Math.min(1, I)));
      x.fillStyle = g;
      x.fillRect(-2 * R, -2 * R, 4 * R, 4.5 * R);
      x.restore();
    }
  }

  private drawBody(x: Ctx, body: Path2D, R: number) {
    x.fillStyle = radial(x, 0.45 * R, -0.42 * R, 0, 1.6 * R, BODY_STOPS);
    x.fill(body);

    x.save();
    x.clip(body);
    // Fur is soft-lit, as plush is: no cool shadow side, a lighter underside.
    if (!this.fur) crescent(x, R, 0.35, -0.1, 0.8, 1.4, COOL_SHADE, 0.6); // cool shadow side
    const ao = x.createLinearGradient(0, 0.15 * R, 0, R);
    ao.addColorStop(0, rgba(AO, 0));
    ao.addColorStop(1, rgba(AO, this.fur ? 0.26 : 0.55));
    x.fillStyle = ao;
    // Generous rectangles, with room to spare.
    x.fillRect(-1.6 * R, 0, 3.2 * R, 1.6 * R);
    if (this.tint > 0.01) {
      // The state's colour pools in the underside, so it reads even when small.
      const tg = x.createLinearGradient(0, R, 0, 0);
      tg.addColorStop(0, rgba(this.glowCol, 0.45 * this.tint));
      tg.addColorStop(1, rgba(this.glowCol, 0));
      x.fillStyle = tg;
      x.fillRect(-1.6 * R, 0, 3.2 * R, 1.6 * R);
    }
    // Glossy rim lights belong to its smooth body; fur has its own soft sheen (body).
    if (!this.fur) {
      crescent(x, R, 0.12, 0, 1.0, 1.16, RIM_COOL, 1); // blue rim, left edge
      crescent(x, R, -0.15, 0.25, 1.0, 1.3, RIM_WARM, 0.7); // white rim, top and right
    }
    if (this.color) {
      // Its colour, multiplied in so every bit of light and shade survives;
      // then a little of the gloss back on top.
      x.globalCompositeOperation = "multiply";
      x.fillStyle = this.color;
      x.fill(body);
      x.globalCompositeOperation = "source-over";
      x.fillStyle = radial(x, 0.4 * R, -0.5 * R, 0, 0.9 * R, [
        [0, [255, 255, 255], 0.28],
        [1, [255, 255, 255], 0],
      ]);
      x.fill(body);
    }
    x.restore();
  }

  /**
   * The 3D head's face: drawn flat, as seen straight on, then wrapped onto its ball as it is
   * turned (face-gl), and laid over the body. False if the GPU can't, for the caller to draw it flat.
   */
  private drawFace3d(x: Ctx, R: number, pose: AddonPose | null): boolean {
    if (typeof document === "undefined") return false;
    const m = x.getTransform();
    const px = solidPxPerR(R * (Math.hypot(m.a, m.b) || 1));
    const size = Math.max(2, Math.round(2 * FACE_EXT * px));
    const c = this.face3d ?? { face: document.createElement("canvas"), layer: document.createElement("canvas") };
    // The same steps the body turns in, so the face and its pale patch never drift apart.
    const step = this.turnStep(px);
    const live = solidBodyLive();
    const yaw = live === false ? 0 : step(this.turnYaw);
    const pitch = live === false ? 0 : step(this.turnPitch);
    const headset = pose && this.addons.has("studio") ? { turn: headsetTurnFor(pose).map(step), fit: headsetFit(this.furLength()) } : null;
    // What the face shows, and how it is turned: unchanged, last frame's layer is still right.
    const eye = this.currentEye();
    const round = (v: number) => Math.round(v * 50);
    const key = [
      size, yaw, pitch, round(this.tilt), round(this.roll), eye, Math.round(this.open * 12), Math.round(this.mouth * 16), this.cfg.mouth,
      eye === "spiral" || eye === "star" ? Math.floor(this.clock * 30) : 0,
      this.color, this.fur, this.facePlate, this.faceRing, JSON.stringify(this.faceTune), [...this.addons].join(), headset?.turn.join(),
    ].join("|");
    if (c.key === key) {
      x.drawImage(c.layer, -BODY_EXTENT * R, -BODY_EXTENT * R, 2 * BODY_EXTENT * R, 2 * BODY_EXTENT * R);
      return true;
    }
    if (c.face.width !== size || c.face.height !== size) {
      c.face.width = size;
      c.face.height = size;
    }
    const fx = c.face.getContext("2d");
    if (!fx) return false;
    fx.setTransform(1, 0, 0, 1, 0, 0);
    fx.clearRect(0, 0, size, size);
    fx.translate(size / 2, size / 2);
    this.drawFace(fx, px, pose, true);
    // It leans as one piece with what it wears (the fur is the same whichever way it leans, so it is not redrawn for it).
    const rot = headTurn(yaw, pitch, this.tilt);
    // Behind a visor or goggles its eyes are on the glass's curve, so they stay framed at any turn.
    const framed = this.addons.has("visor") || this.addons.has("goggles");
    if (!drawFaceLayer(c.layer, c.face, FACE_EXT, rot, BODY_EXTENT, px, headset, framed ? 1.09 : 1)) return false;
    c.key = key;
    this.face3d = c;
    x.drawImage(c.layer, -BODY_EXTENT * R, -BODY_EXTENT * R, 2 * BODY_EXTENT * R, 2 * BODY_EXTENT * R);
    return true;
  }

  /**
   * Its face on the plate: slid across the body as it turns, or, `flat`, as seen straight on with
   * nothing worn over it (the 3D head's face drawing, before it is wrapped onto the ball).
   */
  private drawFace(x: Ctx, R: number, pose: AddonPose | null = null, flat = false) {
    const a = flat ? 0 : this.yaw * G.maxYaw;
    const b = flat ? 0 : this.pitch * G.maxPitch;
    const ca = Math.cos(a);
    const cb = Math.cos(b);
    const ft = faceValues(this.faceTune);
    const fx = Math.sin(a) * this.faceDepth * R;
    const fy = Math.sin(b) * this.faceDepth * R + ft.lift * R;
    const prx = G.plateRx * R * ca * ft.width;
    const pry = G.plateRy * R * cb * ft.height;

    const plate = new Path2D();
    plate.ellipse(fx, fy, prx, pry, 0, 0, TAU);

    if (this.facePlate && !this.plushFace) this.drawPlate(x, R, plate, fx, fy, prx, pry, ft);

    // Features turn about the plate's centre: a tilt, or a full spin when dizzy.
    x.save();
    x.translate(fx, fy);
    // Flat (the 3D head), the lean is in its turn instead; only the features' own spin is drawn here.
    x.rotate((flat ? 0 : this.tilt) + this.roll);
    const shape = this.currentEye();
    // Classic 3D's eyes sit a little higher and closer on its muzzle than the classic's on its plate.
    const c3 = this.head === "classic3d";
    const eyeX = c3 ? 0.33 : G.eyeX;
    const eyeY = c3 ? -0.14 : G.eyeY;
    // Behind the visor its eyes are lit from inside instead of inked.
    const visor = !flat && !!pose && this.addons.has("visor");
    // Flat (the 3D head), the visor is a solid of its own (wear-gl), but the eyes behind it still glow.
    const visorEyes = visor || (flat && !!pose && this.addons.has("visor"));
    const goggles = !flat && !visor && !!pose && this.addons.has("goggles");
    if (visor && pose) drawVisorUnder(x, pose);
    if (goggles && pose) drawGogglesUnder(x, pose);
    for (const sd of [-1, 1]) {
      x.save();
      // At rest the arcs sit as the reference's: a touch to the right, tipped up that way.
      // Under a visor or goggles they sit level and centred, as the glass frames them.
      const framed = flat && !!pose && (this.addons.has("visor") || this.addons.has("goggles"));
      // Framed by a lens, every eye sits at its centre (wear-gl's EYE_Y), whatever its shape.
      if (framed) x.translate(sd * 0.32 * R * ca * ft.eyeSpacing, -0.21 * R * cb);
      else x.translate(sd * eyeX * R * ca * ft.eyeSpacing, eyeY * R * cb);
      this.drawEye(x, shape, G.eyeW * R * this.es * ca * ft.eyeSize, G.eyeH * R * this.es * cb * ft.eyeSize, sd, R, visorEyes);
      x.restore();
    }
    if (visor && pose) drawVisorOver(x, pose);
    // The goggles go round its own eyes: glass under them, reflections and frame over.
    if (goggles && pose) drawGogglesOver(x, pose);
    this.drawMouth(x, R, ca, cb);
    x.restore();
  }

  /** The inset disc its face sits on, and the groove ring round it (each can be switched off). */
  private drawPlate(
    x: Ctx, R: number, plate: Path2D, fx: number, fy: number, prx: number, pry: number,
    ft: ReturnType<typeof faceValues>,
  ) {
    // Soft contact shade where the body meets the plate, on the shadow side only.
    const cs = x.createLinearGradient(fx + 0.5 * R, fy - 0.6 * R, fx - 0.6 * R, fy + 0.7 * R);
    cs.addColorStop(0, "rgba(20,25,40,0)");
    cs.addColorStop(0.45, `rgba(20,25,40,${Math.min(1, 0.02 * ft.shade)})`);
    cs.addColorStop(1, `rgba(20,25,40,${Math.min(1, 0.09 * ft.shade)})`);
    x.strokeStyle = cs;
    for (const w of [0.12, 0.06]) {
      x.lineWidth = w * R;
      x.stroke(plate);
    }

    // The plate is lit in world space, so turning it slides the plate through the light.
    x.fillStyle = radial(x, 0.6 * R, -0.5 * R, 0, 1.5 * R, PLATE_STOPS);
    x.fill(plate);
    x.save();
    x.clip(plate);
    const ao = x.createLinearGradient(0, fy + 0.2 * R, 0, fy + 0.85 * R);
    ao.addColorStop(0, rgba(AO, 0));
    ao.addColorStop(1, rgba(AO, 0.3));
    x.fillStyle = ao;
    x.fillRect(fx - R, fy, 2 * R, R);
    x.restore();

    if (this.color) {
      // A lighter version of its colour on the plate, so its face still reads.
      x.save();
      x.clip(plate);
      x.globalCompositeOperation = "multiply";
      x.fillStyle = rgba(mix([255, 255, 255], hexRgb(this.color), ft.plateTint));
      x.fill(plate);
      x.restore();
    }

    if (!this.faceRing) return;
    // Groove: a dark seam just outside, a bright lip just inside.
    x.lineWidth = 0.011 * R * ft.ringWeight;
    x.strokeStyle = "rgba(35,40,55,0.17)";
    x.beginPath();
    x.ellipse(fx, fy, prx + 0.004 * R, pry + 0.004 * R, 0, 0, TAU);
    x.stroke();
    x.lineWidth = 0.009 * R * ft.ringWeight;
    x.strokeStyle = "rgba(255,255,255,0.7)";
    x.beginPath();
    x.ellipse(fx, fy, Math.max(0, prx - 0.01 * R), Math.max(0, pry - 0.01 * R), 0, 0, TAU);
    x.stroke();
  }

  private drawEye(x: Ctx, shape: Eye, w: number, h: number, sd: number, R: number, led = false) {
    x.fillStyle = led ? LED_CORE : INK;
    x.strokeStyle = led ? LED_CORE : INK;
    if (led) {
      x.shadowColor = LED_GLOW;
      x.shadowBlur = 0.07 * R;
    }
    x.lineCap = "round";
    x.lineJoin = "round";
    if (shape !== "pill" && shape !== "wide") x.scale(1, Math.max(0.1, this.open));
    const t = this.clock;

    switch (shape) {
      case "wide":
        this.drawEye(x, "pill", w * 1.12, h * 1.1, sd, R, led);
        break;
      case "pill": {
        const hh = Math.max(h * this.open, w * 0.3);
        if (led) {
          // A soft light, a touch narrower than the inked eye, no socket or gloss.
          pill(x, -w * 0.42, -hh * 0.46, w * 0.84, hh * 0.92);
          x.fill();
          break;
        }
        const s = 0.012 * R;
        // Socket: the eye sits in a shallow dimple, shadowed above, lit below.
        const sg = x.createLinearGradient(0, -hh / 2 - s, 0, hh / 2 + s);
        sg.addColorStop(0, "rgba(0,0,0,0.05)");
        sg.addColorStop(1, "rgba(255,255,255,0.5)");
        x.fillStyle = sg;
        pill(x, -w / 2 - s, -hh / 2 - s, w + 2 * s, hh + 2 * s);
        x.fill();
        const eg = x.createLinearGradient(0, -hh / 2, 0, hh / 2);
        eg.addColorStop(0, rgba(INK_TOP));
        eg.addColorStop(1, rgba(INK_BOTTOM));
        x.fillStyle = eg;
        pill(x, -w / 2, -hh / 2, w, hh);
        x.fill();
        if (this.open > 0.5) {
          // Gloss: a faint sheen across the top and a sharp catchlight, top right.
          x.fillStyle = "rgba(255,255,255,0.07)";
          x.beginPath();
          x.ellipse(0, -hh * 0.22, w * 0.32, hh * 0.2, 0, 0, TAU);
          x.fill();
          const r = w * 0.15;
          x.fillStyle = radial(x, w * 0.17, -hh * 0.3, 0, r, [
            [0, WHITE, 0.95], [0.6, WHITE, 0.8], [1, WHITE, 0],
          ]);
          x.beginPath();
          x.arc(w * 0.17, -hh * 0.3, r, 0, TAU);
          x.fill();
        }
        break;
      }
      case "happy":
        x.lineWidth = w * 0.34;
        x.beginPath();
        x.arc(0, h * 0.14, w * 0.72, Math.PI * 1.17, Math.PI * 1.83);
        x.stroke();
        break;
      case "closed":
        x.lineWidth = w * 0.3;
        x.beginPath();
        x.arc(0, -h * 0.1, w * 0.7, Math.PI * 0.17, Math.PI * 0.83);
        x.stroke();
        break;
      case "half":
        // Heavy lids, slanting down toward the nose, over half-moons.
        x.save();
        x.rotate(-sd * 0.1);
        pill(x, -w * 0.95, -w * 0.18, w * 1.9, w * 0.34);
        x.fill();
        x.beginPath();
        x.moveTo(-w * 0.5, 0);
        x.lineTo(w * 0.5, 0);
        x.ellipse(0, 0, w * 0.5, h * 0.3, 0, 0, Math.PI);
        x.closePath();
        x.fill();
        x.restore();
        break;
      case "x":
        x.lineWidth = w * 0.36;
        for (const d of [1, -1]) {
          x.beginPath();
          x.moveTo(-w * 0.62, -w * 0.62 * d);
          x.lineTo(w * 0.62, w * 0.62 * d);
          x.stroke();
        }
        break;
      case "spiral":
        x.lineWidth = w * 0.2;
        x.beginPath();
        for (let a = 0; a < 4.4 * Math.PI; a += 0.2) {
          const r = w * 0.06 + a * w * 0.058;
          const aa = a + t * 9 * sd;
          if (a === 0) x.moveTo(Math.cos(aa) * r, Math.sin(aa) * r);
          else x.lineTo(Math.cos(aa) * r, Math.sin(aa) * r);
        }
        x.stroke();
        break;
      case "heart":
        x.fillStyle = "#FF4D6D";
        heartPath(x, w * 1.25);
        x.fill();
        break;
      case "star":
        x.fillStyle = "#F7B32B";
        x.rotate(t * 1.5 * sd);
        starPath(x, w * 1.05, w * 0.46);
        x.fill();
        break;
      case "wink":
        this.drawEye(x, sd < 0 ? "pill" : "happy", w, h, sd, R, led);
        break;
      case "excited":
        // ">" and "<": squeezed shut with glee.
        x.lineWidth = w * 0.34;
        x.beginPath();
        x.moveTo(sd * w * 0.5, -w * 0.62);
        x.lineTo(-sd * w * 0.45, 0);
        x.lineTo(sd * w * 0.5, w * 0.62);
        x.stroke();
        break;
      case "confused":
        if (sd < 0) {
          x.beginPath();
          x.moveTo(-w * 0.55, 0);
          x.lineTo(w * 0.55, 0);
          x.ellipse(0, 0, w * 0.55, h * 0.3, 0, 0, Math.PI);
          x.closePath();
          x.fill();
        } else {
          x.lineWidth = w * 0.3;
          x.beginPath();
          x.arc(0, -h * 0.2, w * 0.45, Math.PI * 1.08, Math.PI * 2.32);
          x.quadraticCurveTo(0, 0, 0, h * 0.1);
          x.stroke();
          x.beginPath();
          x.arc(0, h * 0.34, w * 0.2, 0, TAU);
          x.fill();
        }
        break;
    }
  }

  private drawMouth(x: Ctx, R: number, ca: number, cb: number) {
    const kind = this.cfg.mouth;
    x.fillStyle = INK;
    if (kind === "flat") {
      pill(x, -0.055 * R * ca, 0.21 * R * cb, 0.11 * R * ca, 0.024 * R);
      x.fill();
      return;
    }
    if (kind !== "talk" && this.mouth < 0.02) return;
    // A "D": flat top, round bottom, opening with its voice.
    const m = this.mouth;
    // Classic 3D's sits closer under its arcs and is a touch bigger.
    const c3 = this.head === "classic3d";
    const mw = R * (c3 ? 0.12 + 0.07 * m : 0.1 + 0.06 * m) * ca;
    const mh = R * (c3 ? 0.028 + 0.11 * m : 0.022 + 0.1 * m) * cb;
    const y0 = (c3 ? 0.1 : G.mouthY) * R * cb;
    if (c3) {
      const ig = x.createLinearGradient(0, y0, 0, y0 + mh);
      ig.addColorStop(0, "rgb(6,6,8)");
      ig.addColorStop(1, "rgb(40,26,30)");
      x.fillStyle = ig;
    }
    x.beginPath();
    x.moveTo(-mw / 2, y0);
    x.lineTo(mw / 2, y0);
    x.ellipse(0, y0, mw / 2, mh, 0, 0, Math.PI);
    x.closePath();
    x.fill();
    if (m > 0.35) {
      x.save();
      x.clip();
      x.fillStyle = rgba([196, 72, 92], 0.85 * clamp((m - 0.35) * 3, 0, 1));
      x.beginPath();
      x.ellipse(0, y0 + mh, mw * 0.3, mh * 0.45, 0, 0, TAU);
      x.fill();
      x.restore();
    }
  }

  private drawProps(x: Ctx, R: number) {
    const t = this.clock;
    const P = this.props;
    // The screen head's ear pads, and the classic head's headset (its cups reach 1.28 R, and a little more turned), stand out
    // further: the arcs and bars go round them, clear of the cups.
    const k = this.head === "screen" ? 1.2 : isClassic(this.head) && this.addons.has("studio") ? 1.36 * headsetFit(this.furLength()).scale : 1;
    x.lineCap = "round";

    // Taking notes: a pad held low in front (the classic head draws its own, in its hands).
    if (this.notes > 0 && this.head === "ghost") {
      x.save();
      x.translate(0, (this.head === "ghost" ? 0.85 : 0.78) * R);
      drawNotes(x, R, this.notes, this.clock);
      x.restore();
    }

    if (P.arcs > 0) {
      // Listening: sound arcs either side, rippling outward and lifting with the room.
      for (const side of [-1, 1]) {
        for (let i = 0; i < 3; i++) {
          const r = R * (1.13 * k + i * 0.13);
          const wave = 0.5 + 0.5 * Math.sin(t * 3.2 - i * 0.9);
          const level = clamp(0.35 + 0.65 * Math.max(wave * 0.6, this.room * 1.4 - i * 0.25), 0, 1);
          // Plain white lines, each ring a step fainter than the one inside it.
          const alpha = P.arcs * level * [0.95, 0.6, 0.32][i];
          const span = (0.42 - i * 0.05) * P.arcs;
          const mid = side > 0 ? 0 : Math.PI;
          x.lineWidth = R * 0.034;
          x.strokeStyle = rgba(WHITE, alpha);
          x.beginPath();
          x.arc(0, 0, r, mid - span, mid + span);
          x.stroke();
        }
      }
    }

    if (P.bars > 0) {
      // Speaking: a little level meter to its right, driven by its own voice.
      for (let i = 0; i < 3; i++) {
        const w = R * 0.085;
        const h = R * (0.09 + 0.34 * this.bars[i]) * P.bars;
        const X = R * (1.17 * k + i * 0.15) - w / 2;
        const Y = R * 0.3 - h;
        x.fillStyle = rgba([150, 156, 175], 0.8 * P.bars);
        pill(x, X, Y + R * 0.012, w, h);
        x.fill();
        const g = x.createLinearGradient(X, 0, X + w, 0);
        g.addColorStop(0, rgba([230, 232, 238], P.bars));
        g.addColorStop(1, rgba(WHITE, P.bars));
        x.fillStyle = g;
        pill(x, X, Y, w, h);
        x.fill();
      }
    }

    if (P.bubbles > 0) {
      // Thinking: three bubbles rising up and to the right, one after another.
      const spots: [number, number, number][] = [[0.66, -0.98, 0.065], [0.86, -1.16, 0.095], [1.1, -1.38, 0.135]];
      spots.forEach(([bx, by, br], i) => {
        const p = clamp(P.bubbles * 3 - i, 0, 1);
        if (p <= 0) return;
        const bob = Math.sin(t * 2 + i * 1.3) * 0.02;
        ball(x, bx * R, (by + bob) * R, br * R * Ease.back(p), p);
      });
    }

    // Round the head: wider for the screen head, which is wider than a ball. The orb, which has a
    // body under its head, wears them as a flat halo above it instead, out of the way of its arms.
    const screen = this.head === "screen";
    const halo = this.head === "orb";
    const ringX = (screen ? 1.55 : halo ? 0.62 : 1.32) * R;
    const ringY = (screen ? 1.26 : halo ? 0.17 : 1.3) * R;
    const ringCy = halo ? -1.36 * R : 0;

    if (P.orbit > 0 && halo) {
      // Loading, on the orb, as on the reference: thirteen dots ~16° apart in an arc over its head
      // (a ring 1.39 balls wide, centred just above the ball). One dot is lit, larger and glowing;
      // the trail it leaves is bright (.85 .75 .55 .4 .3 .2), the dots ahead of it softer
      // (.6 .5 .4 .35 .25 .15), and every dot keeps its size. The light sweeps across and back,
      // easing at each end, so one dot is always lit; the bright trail is always where it came from.
      const N = 13;
      const r = 1.39 * R;
      const cy = -0.13 * R;
      const step = 0.285;
      const a0 = Math.PI / 2 - step * 6;
      const w = 2.2;
      const head = ((N - 1) / 2) * (1 - Math.cos(t * w));
      const dir = Math.sin(t * w);
      for (let i = 0; i < N; i++) {
        // Steps behind the light (+) or ahead of it (-), the way it is moving; even at the turn.
        const d = (head - i) * (dir >= 0 ? 1 : -1);
        const near = Math.max(0, 1 - Math.abs(d));
        const level = d >= 0
          ? Math.max(0.15, 0.88 * Math.exp(-Math.max(0, d - 1) / 4.2))
          : Math.max(0.12, 0.62 * Math.exp(-Math.max(0, -d - 1) / 4.5));
        const alpha = level + (1 - level) * near;
        const a = a0 + i * step;
        lightDot(x, Math.cos(a) * r, cy - Math.sin(a) * r, R * (0.107 + 0.026 * near), P.orbit * alpha, 0.35 + 0.65 * near);
      }
    } else if (P.orbit > 0) {
      // Loading: two comets of light chase each other round the head.
      for (const side of [0, Math.PI]) {
        for (let i = 0; i < 11; i++) {
          const a = t * 2.7 - i * 0.2 + side;
          const k = 1 - i / 11;
          ball(x, Math.cos(a) * ringX, Math.sin(a) * ringY, R * (0.016 + 0.062 * k), P.orbit * (0.2 + 0.8 * k));
        }
      }
    }

    if (P.arc > 0) {
      // Processing: a faint track, and a bright arc running round it.
      const lw = halo ? 0.6 : 1;
      x.lineWidth = R * 0.05 * lw;
      x.strokeStyle = rgba([150, 156, 175], 0.18 * P.arc);
      x.beginPath();
      x.ellipse(0, ringCy, ringX, ringY, 0, 0, TAU);
      x.stroke();
      const a0 = t * 3.4;
      const sweep = 1.5 + 0.5 * Math.sin(t * 1.6);
      for (const [w, col, al] of [[0.06, [150, 156, 175], 0.9], [0.036, [252, 252, 255], 1]] as const) {
        x.lineWidth = R * w * lw;
        x.strokeStyle = rgba(col as RGB, al * P.arc);
        x.beginPath();
        x.ellipse(0, ringCy, ringX, ringY, 0, a0, a0 + sweep);
        x.stroke();
      }
    }

    if (P.dots > 0) {
      // Generating: three dots bounce in turn, as a chat does while it writes.
      for (let i = 0; i < 3; i++) {
        const bx = (screen ? 0.95 : 0.8) * R + i * 0.21 * R;
        const by = -(screen ? 1.12 : 1.02) * R - Math.max(0, Math.sin(t * 6.5 - i * 0.9)) * 0.1 * R;
        ball(x, bx, by, 0.065 * R, P.dots);
      }
    }

    if (P.stress > 0) {
      // Error: three red strain marks at the top right, pulsing.
      const pulse = 1 + 0.12 * Math.sin(t * 10);
      x.save();
      x.translate(0.74 * R, -0.74 * R);
      x.rotate(-Math.PI / 4); // local +x now points out from it, up and to the right
      x.shadowColor = rgba([255, 60, 60], 0.8 * P.stress);
      x.shadowBlur = 0.12 * R;
      x.strokeStyle = rgba([255, 92, 82], P.stress);
      x.lineWidth = 0.065 * R;
      for (const [dy, len] of [[-0.19, 0.13], [0, 0.19], [0.19, 0.13]]) {
        x.beginPath();
        x.moveTo(0.12 * R, dy * R);
        x.lineTo((0.12 + len * pulse * P.stress) * R, dy * 1.35 * R);
        x.stroke();
      }
      x.restore();
    }
  }

  private drawParticles(x: Ctx, R: number) {
    for (const p of this.particles) {
      if (p.age < 0) continue;
      const k = p.age / p.life;
      const px = (p.x + p.vx * p.age) * R;
      const py = (p.y + p.vy * p.age) * R;
      const s = p.size * R * (k < 0.15 ? Ease.back(k / 0.15) : 1);
      x.save();
      x.globalAlpha = k > 0.6 ? 1 - (k - 0.6) / 0.4 : 1;
      x.translate(px, py);
      switch (p.type) {
        case "heart":
          x.fillStyle = "#FF4D6D";
          heartPath(x, s);
          x.fill();
          break;
        case "star":
          x.rotate(p.rot + p.age * 2);
          x.fillStyle = "#F7B32B";
          starPath(x, s, s * 0.45);
          x.fill();
          break;
        case "spark":
          x.rotate(p.rot);
          x.fillStyle = "#FFFFFF";
          starPath(x, s * 0.7, s * 0.15);
          x.fill();
          break;
        case "z":
          x.fillStyle = "rgba(220,226,240,0.9)";
          x.font = `700 ${Math.round(s * 1.6)}px system-ui, sans-serif`;
          x.textAlign = "center";
          x.textBaseline = "middle";
          x.fillText("z", 0, 0);
          break;
      }
      x.restore();
    }
  }
}
