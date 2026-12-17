/**
 * What each state asks of the orb and the ghost, as pose tables
 * (see pose.ts). The figures' springs chase these numbers; the tables say
 * nothing about how they get there.
 */

import { add, wave, type PoseTable } from "./pose";

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/** What the orb's pose depends on, this moment. */
export interface OrbCtx {
  /** Seconds of its own time. */
  t: number;
  /** Reduced motion, or a studio pose: no idle sway. */
  still: boolean;
  /** How open its mouth is, 0 to 1. */
  mouth: number;
  /** How far into a wave it is, 0 to 1: a short burst every few seconds. */
  burst: number;
  /** How far it is tilted (the engine's `tilt`). */
  tilt: number;
  /** Where its face looks, left or right of straight ahead, radians (the face turns on the ball, so a hand has to aim for it). */
  face: number;
}

/** `reachL` and `reachR` bring a hand forward off the body, in the ball's radius: 0 beside it, ~1.3 out in front of its face. */
/** `bowArmL`/`bowArmR` bow an arm sideways across its length (+ toward the viewer's right as it hangs: for an arm held out, + drops the left elbow, - the right). `foldL` and `foldR` fold an arm in on itself (a hand back to its cheek); `legFold` tucks the legs up. The hands are round mittens; `mudra` opens both into hands with fingers in the gyan mudra (meditating only), shaped by each one's curl, spread, palm turn about the arm (pi/2 up when held out) and wrist bend. */
export type OrbChannel =
  | "armL" | "armR" | "elbowL" | "elbowR" | "bowArmL" | "bowArmR" | "reachL" | "reachR" | "foldL" | "foldR"
  | "curlL" | "curlR" | "spreadL" | "spreadR" | "palmL" | "palmR" | "wristL" | "wristR"
  | "legL" | "legR" | "legFold" | "mudra" | "roll";

/**
 * One arm hangs and the other is raised in a wave, as on the reference; both
 * go up when it is happy or alarmed, hang when it sleeps or sulks, and gesture
 * as it talks. Arms are swing angles (0 hanging, pi/2 out, ~2.6 raised), elbows
 * how far each bows, `roll` its lean over its feet.
 */
export const ORB_POSE: PoseTable<OrbChannel, OrbCtx> = {
  rest: {
    armL: 0.22,
    armR: (c) => 2.45 + (c.still ? 0 : 0.06 * Math.sin(c.t * 1.9) + 0.3 * c.burst * Math.sin(c.t * 11)),
    elbowL: 0.1,
    elbowR: 0.2,
    bowArmL: 0,
    bowArmR: 0,
    reachL: 0,
    reachR: 0,
    foldL: 0,
    foldR: 0,
    // The hands are round mittens; only the meditating pose opens them into fingers.
    curlL: 0,
    curlR: 0,
    spreadL: 0,
    spreadR: 0,
    palmL: 0,
    palmR: 0,
    wristL: 0,
    wristR: 0,
    legL: 0,
    legR: 0,
    legFold: 0,
    mudra: 0,
    roll: (c) => (c.still ? 0 : c.tilt * 0.6 + 0.015 * Math.sin(c.t * 0.8)),
  },
  states: {
    happy: { armL: wave(2.5, 0.15, 9), armR: wave(2.5, -0.15, 9), elbowL: 0.1, elbowR: 0.1 },
    error: { armL: wave(2.7, 0.12, 18), armR: wave(2.7, 0.12, 18) },
    sleeping: { armL: 0.06, armR: 0.06, elbowL: 0.05, elbowR: 0.05, roll: add(0.04) },
    unimpressed: { armL: 0.1, armR: 0.1, elbowL: 0.06, elbowR: 0.06 },
    listening: { armR: 0.3, roll: add(0.06) },
    // Thinking: the right arm folds up and its hand rests on its cheek, the elbow hanging out
    // beside it; the hand eases a little closer and back, and it sways slowly in thought.
    thinking: {
      armR: -2.3, elbowR: 0.75, foldR: 0.7,
      // Far enough forward that the hand rests on the ball's front rather than sinking into it.
      reachR: (c) => (c.still ? 1.2 : 1.2 + 0.04 * Math.sin(c.t * 1.8)),
      roll: add((c) => (c.still ? -0.05 : -0.05 + 0.03 * Math.sin(c.t * 1.8))),
    },
    // Dizzy, only its spiral eyes go round: the body stands still, arms hanging limp.
    dizzy: { armL: 0.18, armR: 0.18, elbowL: 0.08, elbowR: 0.08 },
    // Waiting: standing square, arms hanging still at its sides, under its arc of light.
    loading: { armL: 0.12, armR: 0.12, elbowL: 0.05, elbowR: 0.05, roll: 0 },
    // Processing: arms resting at its sides, centred and still but for the slightest sway; the rings do the work.
    processing: { armL: 0.14, armR: 0.14, elbowL: 0.06, elbowR: 0.06, roll: add((c) => (c.still ? 0 : 0.02 * Math.sin(c.t * 1.9))) },
    // Generating: both arms raised out and up, opening a little wider and back in, together.
    generating: { armL: wave(2.5, 0.09, 2.1), armR: wave(2.5, 0.09, 2.1), elbowL: 0.38, elbowR: 0.38, roll: 0 },
    // Meditating: floating, legs tucked out of sight, arms bent out with the elbows low, and each hand
    // in the gyan mudra: palm up, index fingertip to thumb tip in a ring, the other fingers long and relaxed.
    meditating: {
      armL: 1.42, armR: 1.42, elbowL: 0, elbowR: 0, bowArmL: 0.3, bowArmR: -0.3, reachL: 0.12, reachR: 0.12, legFold: 0.9, roll: 0,
      mudra: 1, curlL: 0.15, curlR: 0.15, spreadL: 0.2, spreadR: 0.2, palmL: 1.4, palmR: 1.4,
      // The wrists level the hands out, fingers reaching outward, as hands resting on the knees.
      wristL: -0.7, wristR: -0.7,
    },
    speaking: { armL: (c) => 0.28 + c.mouth * 0.5, armR: (c) => 1.25 + c.mouth * 0.7 + 0.15 * Math.sin(c.t * 3.1), elbowR: 0.18 },
  },
  standIn: { heart: "happy", excited: "happy", star: "happy" },
  emotes: {
    wide: { armL: 2.3, armR: 2.3 },
    confused: { armL: 0.22, armR: 2.6, elbowR: 0.3 },
  },
};

/** What the ghost's pose depends on, this moment. */
export interface GhostCtx {
  t: number;
  still: boolean;
  mouth: number;
  /** How fast it is rising (+) or sinking, in R a second. */
  vy: number;
  /** How far it is tilted, and where it is looking (the engine's `tilt` and `pitch`). */
  tilt: number;
  pitch: number;
}

export type GhostChannel = "armL" | "armR" | "roll" | "pitch";

/**
 * Its arms held out and up, as on the reference, lifting higher when it is
 * happy or alarmed, drooping when it sleeps or sulks, one raised while it
 * thinks. Head and shoulders are one firm piece: `roll` and `pitch` are how it
 * cocks into a question when it listens or thinks, and nods as it talks.
 */
export const GHOST_POSE: PoseTable<GhostChannel, GhostCtx> = {
  rest: {
    armL: 0.45,
    armR: 0.45,
    roll: (c) => c.tilt * 0.6 + (c.still ? 0 : 0.035 * Math.sin(c.t * 0.55) + 0.012 * Math.sin(c.t * 1.7 + 0.5)),
    pitch: (c) => (c.still ? 0 : clamp(c.pitch * 0.25, -0.08, 0.08) + clamp(c.vy * 0.35, -0.06, 0.06)),
  },
  states: {
    happy: { armL: 0.85, armR: 0.85 },
    error: { armL: wave(0.95, 0.12, 18), armR: wave(0.95, 0.12, 18) },
    sleeping: { armL: -0.4, armR: -0.4, roll: add(0.07), pitch: add(0.1) },
    unimpressed: { armL: -0.15, armR: -0.15 },
    listening: { armL: 0.3, armR: 0.3, roll: add(0.08) },
    thinking: { armL: 0.2, armR: 1.0, roll: add(-0.09) },
    dizzy: { armL: wave(0.4, 0.35, 7), armR: wave(0.4, -0.35, 7) },
    speaking: { armL: (c) => 0.45 + c.mouth * 0.25, armR: (c) => 0.45 + c.mouth * 0.35, pitch: add((c) => c.mouth * 0.05) },
  },
  standIn: { heart: "happy", excited: "happy", star: "happy" },
  emotes: { wide: { armL: 1.05, armR: 1.05 } },
  // Its arms lag the bob: they dip as it rises and float up as it sinks, and bob on their own.
  always: {
    armL: add((c) => (c.still ? 0 : Math.sin(c.t * 2.1) * 0.07 + c.vy * 1.2)),
    armR: add((c) => (c.still ? 0 : Math.sin(c.t * 2.1 + 1.4) * 0.07 + c.vy * 1.2)),
  },
};
