"use client";

/**
 * The orb: a round blue ball on thin legs, one arm hanging, one waving,
 * rendered on the GPU as a real solid of soft matte plastic, the way
 * ghost-gl renders the ghost.
 *
 * One signed distance field, in the orb's own units (its ball's radius is
 * 1), y down, z toward the viewer, origin at the ball's centre:
 *
 *  - the ball;
 *  - two thin legs from under it to the floor, each on a rounded foot;
 *  - two thin arms coming out of its sides, each a tube curving out to a
 *    round hand, swung from hanging down (0) to raised over its head (~2.6).
 *
 * The whole orb turns and tips about its feet, so they stay planted, and
 * squashes and stretches over them.
 *
 * Pass 1 ray-marches the field. Pass 2 shades it as soft-touch plastic: a
 * wrapped key from the upper right, the shade falling into a deep saturated
 * blue rather than grey, the blue room it stands in lifting its rims,
 * ambient occlusion and a soft shadow from the field. Its limbs are paler
 * than its ball.
 *
 * The face is not drawn here: the engine paints it onto the ball in 2D, at
 * points this module locates (`orbFacePoint`).
 */

import { LIGHT_LIB, SDF_LIB } from "./gl-lib";
import { glCore, gpuQuality, poseKey, renderSolid, solidPrograms, warmPrograms, type GlProgram, headMatrix } from "./gl-core";

/** Largest drawing, in device pixels per R; bigger draws scale it up. */
const MAX_PX_PER_R = 240;

/** The ball's radius, in R. */
export const ORB_SIZE = 0.78;
/** How far below the ball's centre its soles are, in the ball's radius. */
export const ORB_FLOOR = 1.82;
/** Its face looks a little to our right at rest, as on the reference. */
export const ORB_FACE_YAW = 0.26;

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const FIELD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
${SDF_LIB}

uniform vec4 uRect;     // the drawing covers x uRect.x..z, y uRect.y..w, in R
uniform float uPxPerR;
uniform mat3 uRot;      // orb space -> world, about its feet
uniform vec3 uPos;      // where the ball's centre is, in R
uniform vec4 uArms;     // left arm's swing and elbow, right arm's swing and elbow
uniform float uStretch; // 1 at rest; more is taller and thinner, less squashed
uniform vec4 uLegs;    // left leg's swing and bow, right leg's swing and bow
uniform vec2 uSweep;   // how far each arm bows sideways across its length (left, right)
uniform vec2 uReach;   // how far each hand reaches forward, toward the viewer (left, right)
uniform vec4 uFold;    // how far each arm folds in on itself (left, right), how far the legs tuck up
uniform vec4 uHandL;   // the left hand's curl, spread, palm turn and mudra
uniform vec4 uHandR;   // the right hand's
uniform vec2 uWrist;   // how far each wrist bends the hand up (+) or down from the line of the forearm (left, right)
uniform float uPivot;   // the height it turns and leans about, in the ball's radius: its feet, or its middle in the air

const float S = ${ORB_SIZE};
const float FLOOR = ${ORB_FLOOR};
const float M_BALL = 1.0;
const float M_LIMB = 2.0;

vec2 pixel() {
  return vec2(mix(uRect.x, uRect.z, vUv.x), mix(uRect.w, uRect.y, vUv.y));
}

// World to its own space (orbToWorld in JS does it the other way, for the face).
vec3 toOrb(vec3 p) {
  vec3 q = (p - uPos) / S;
  vec3 feet = vec3(0.0, FLOOR, 0.0);
  vec3 pivot = vec3(0.0, uPivot, 0.0);
  q = transpose(uRot) * (q - pivot) + pivot;
  float s = uStretch;
  q = vec3(q.x * sqrt(s), (q.y - FLOOR) / s + FLOOR, q.z * sqrt(s));
  return q;
}



// A tube along a curve, safe where it is nearly straight (the curve's maths is not).
float sdTube(vec3 p, vec3 A, vec3 B, vec3 C, float bend) {
  return abs(bend) < 0.015 ? sdCapsule(p, A, C, 0.0) : sdBezier(p, A, B, C).x;
}

// A finger: two stubby segments from its knuckle, splayed sideways by sp and curling toward the
// palm by c at each joint (stacked rounded cylinders, as cartoon fingers are drawn). Returns the
// distance, and its tip in tip.
float finger(vec3 p, vec3 base, float sp, float c, float l1, float l2, float r, out vec3 tip) {
  vec3 d1 = vec3(sin(sp), cos(sp) * cos(c), cos(sp) * sin(c));
  vec3 J = base + d1 * l1;
  vec3 d2 = vec3(sin(sp), cos(sp) * cos(2.0 * c), cos(sp) * sin(2.0 * c));
  tip = J + d2 * l2;
  return min(sdCapsule(p, base, J, r), sdCapsule(p, J, tip, r * 0.94));
}

// The hand, in its own frame: x across the palm toward the thumb, y along the fingers, z out of the
// palm. A rounded palm, three stubby fingers and a thumb set lower and to the side: a friendly
// cartoon hand. h is its curl (0 open, 1 a loose fist), spread, palm turn and mudra: in the
// mudra (gyan, the knowledge seal) the index fingertip meets the thumb tip in a gentle ring while
// the other fingers stay long and relaxed.
float handShape(vec3 p, vec4 h) {
  float curl = h.x;
  float spread = h.y;
  float mudra = h.w;
  float d = sdEll(p - vec3(0.0, 0.075, 0.0), vec3(0.092, 0.085, 0.052));
  vec3 tip;
  // Index (toward the thumb), middle, and the last finger, a little shorter. In the mudra the two
  // free fingers stay long but rise in a gentle fan, the last a little more, so with the palm up
  // both show beside the ring rather than hiding behind each other.
  float fi = finger(p, vec3(0.05 * (1.0 + 0.4 * spread), 0.145, 0.0), 0.12 + 0.28 * spread, curl * 0.55, 0.06, 0.05, 0.029, tip);
  float fm = finger(p, vec3(0.0, 0.155, 0.0), 0.0, mix(curl * 0.55, 0.14, mudra), mix(0.062, 0.074, mudra), mix(0.05, 0.06, mudra), 0.03, tip);
  float fr = finger(p, vec3(-0.05 * (1.0 + 0.4 * spread), 0.145, 0.0), -0.12 - 0.28 * spread, mix(curl * 0.6, 0.36, mudra), mix(0.056, 0.066, mudra), mix(0.046, 0.054, mudra), 0.028, tip);
  // The thumb: low on the side, angled out and a little across the palm.
  vec3 tb = vec3(0.078, 0.045, 0.018);
  vec3 tJ = tb + normalize(vec3(0.62 - 0.5 * curl, 0.7, 0.28 + 0.5 * curl)) * 0.055;
  vec3 tTip = tJ + normalize(vec3(0.2 - 0.6 * curl, 0.9, 0.35 + 0.4 * curl)) * 0.05;
  float thumb = min(sdCapsule(p, tb, tJ, 0.033), sdCapsule(p, tJ, tTip, 0.031));
  // The mudra: index fingertip and thumb tip meet in a round ring standing up off the palm on the
  // thumb side, in the plane of the fingers and the palm's normal (so with the palm up, it faces us).
  if (mudra > 0.001) {
    vec3 rc = p - vec3(0.035, 0.12, 0.055);
    float ring = length(vec2(length(rc.yz) - 0.045, rc.x)) - 0.024;
    // Index and thumb become the ring as the mudra closes.
    fi = mix(fi, ring, mudra);
    thumb = mix(thumb, min(ring, sdCapsule(p, tb, vec3(0.045, 0.09, 0.03), 0.03)), mudra);
  }
  float fingers = min(fi, min(fm, fr));
  d = smin(d, fingers, 0.03);
  return smin(d, thumb, 0.025);
}

// One arm on the side sd: from inside the ball's side, a thin tube curving
// out to a round mitten (a hand with fingers while it meditates). It swings from hanging (0) through straight out
// (pi/2) to raised (~2.6), reaching further as it rises, its elbow bowed
// away from the body. hand is the hand's curl, spread, palm turn and mudra.
float arm(vec3 q, float sd, float swing, float elbow, float sweep, float reach, float fold, vec4 hand, float wrist) {
  vec3 A = vec3(sd * 0.72, 0.3, -0.18);
  // Reaching forward, it stretches a little further across; folded, the hand comes back near the
  // shoulder (a hand to its cheek), the elbow bowing out to make room.
  float len = mix(0.6, 0.84, smoothstep(0.8, 2.4, swing)) * (1.0 + 0.3 * max(reach, 0.0) / 1.3) * (1.0 - fold);
  vec3 dir = vec3(sd * sin(swing), cos(swing), 0.0);
  vec3 C = A + dir * len + vec3(0.0, 0.0, 0.14 * smoothstep(1.2, 2.4, swing) + reach);
  vec3 M = (A + C) * 0.5;
  // The elbow bows away from the body; folded, it drops down beside it as well, the way a bent arm hangs.
  vec2 out2 = normalize(mix(normalize(M.xy - vec2(0.0, 0.1)), vec2(sd * 0.22, 1.0), fold));
  vec2 across = vec2(dir.y, -dir.x);
  // Folded, the elbow also comes forward, so the forearm rises in front of the body instead of skimming through it.
  vec3 B = M + vec3(out2, 0.0) * elbow + vec3(across, 0.0) * sweep + vec3(0.0, 0.0, 0.55 * fold);
  float d = sdTube(q, A, B, C, abs(elbow) + abs(sweep)) - 0.088;
  // The hand: a soft round mitten, a little longer along the arm, as it has always been.
  vec3 hq = q - (C + dir * 0.04);
  float mitten = length(hq * vec3(1.0, 0.94, 1.04)) - 0.125;
  float mudra = hand.w;
  if (mudra < 0.001) return smin(d, mitten, 0.05);
  // Meditating only, the mitten opens into a hand with fingers in the gyan mudra. It carries on the
  // way the forearm ends, bent at the wrist; far from it, a rough bound is enough.
  vec3 f = C - B;
  f = length(f) > 1e-3 ? normalize(f) : dir;
  float wa = -sd * wrist;
  f = vec3(f.x * cos(wa) - f.y * sin(wa), f.x * sin(wa) + f.y * cos(wa), f.z);
  vec3 W = C - f * 0.02;
  vec3 rel = q - W;
  // Cartoon hands are chunky: the hand is drawn a third larger than life against its arm.
  const float HS = 1.32;
  float bound = length(rel - f * 0.16) - 0.36;
  float fingered;
  if (bound > 0.35) {
    fingered = bound;
  } else {
    // Its frame: across the palm in the arm's plane, out of the palm toward us, turned about the arm
    // by the palm angle; mirrored on the other side so both hands are a pair.
    vec3 s0 = abs(f.z) > 0.97 ? vec3(1.0, 0.0, 0.0) : normalize(vec3(-f.y, f.x, 0.0));
    vec3 n0 = cross(f, s0);
    float phi = sd * hand.z;
    vec3 sx = cos(phi) * s0 + sin(phi) * n0;
    vec3 nz = cos(phi) * n0 - sin(phi) * s0;
    // Handedness: the hand on our right is its left hand, so with the palm toward us its thumb points in toward its body.
    vec3 lp = vec3(-sd * dot(rel, sx), dot(rel, f), dot(rel, nz));
    fingered = handShape(lp / HS, hand) * HS;
  }
  return smin(d, mix(mitten, fingered, mudra), mix(0.05, 0.04, mudra));
}

// One leg on the side sd: a thin tube down to a rounded foot that points a
// little forward. It swings from the hip (0 hanging, + toward +x) and bows
// to one side, so in the air it can trail and whip like a ribbon.
float leg(vec3 q, float sd, float swing, float bow) {
  float x = sd * 0.225;
  vec3 A = vec3(x, 0.7, 0.0);
  vec2 dir = vec2(sin(swing), cos(swing));
  // Tucked up (floating), the legs draw up into the ball, feet and all.
  vec3 C = A + vec3(dir * (FLOOR - 0.12 - 0.7) * (1.0 - uFold.z), 0.0);
  vec2 perp = vec2(dir.y, -dir.x);
  vec3 B = (A + C) * 0.5 + vec3(perp * bow, 0.0);
  float d = sdTube(q, A, B, C, bow) - 0.08;
  // The foot sits along the end of the leg, its sole flat across it.
  vec2 t = normalize(C.xy - B.xy + (abs(bow) < 0.015 ? dir * 0.01 : vec2(0.0)));
  vec3 f = q - C;
  f = vec3(f.x * t.y - f.y * t.x, f.x * t.x + f.y * t.y, f.z) - vec3(sd * 0.01, 0.035, 0.07);
  float foot = sdEll(f, vec3(0.135, 0.09, 0.17));
  foot = smax(foot, f.y - 0.085, 0.03);
  return smin(d, foot, 0.06);
}

// The orb: distance, and which part (its ball or a limb).
vec2 orb(vec3 q) {
  float ball = length(q) - 1.0;
  float limbs = min(leg(q, -1.0, uLegs.x, uLegs.y), leg(q, 1.0, uLegs.z, uLegs.w));
  limbs = min(limbs, arm(q, -1.0, uArms.x, uArms.y, uSweep.x, uReach.x, uFold.x, uHandL, uWrist.x));
  limbs = min(limbs, arm(q, 1.0, uArms.z, uArms.w, uSweep.y, uReach.y, uFold.y, uHandR, uWrist.y));
  // Limbs come out of it cleanly, with only the smallest fillet.
  float d = smin(ball, limbs, 0.025);
  return vec2(d, ball < limbs ? M_BALL : M_LIMB);
}

// In R, so it marches in world units.
vec2 scene(vec3 p) {
  vec2 o = orb(toOrb(p));
  return vec2(o.x * S * min(uStretch, 1.0 / sqrt(uStretch)), o.y);
}

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(
    scene(p + e.xyy).x - scene(p - e.xyy).x,
    scene(p + e.yxy).x - scene(p - e.yxy).x,
    scene(p + e.yyx).x - scene(p - e.yyx).x));
}
`;

/** Pass 1: what each pixel sees: the point and which part, or how close it came. */
const GBUF = `${FIELD}
void main() {
  vec2 p = pixel();
  float t = 0.0;
  float best = 1e9;
  vec3 bestP = vec3(0.0);
  float bestM = 0.0;
  bool hit = false;
  for (int i = 0; i < 140; i++) {
    vec3 o = vec3(p, 2.0 - t);
    vec2 s = scene(o);
    if (s.x < best) { best = s.x; bestP = o; bestM = s.y; }
    if (s.x < 0.0005) { hit = true; break; }
    t += max(s.x * 0.85, 0.001);
    if (t > 4.0) break;
  }
  outColor = hit ? vec4(bestP, bestM) : vec4(bestP, -max(best, 1e-4));
}`;

/** Pass 2: shade it as soft, slightly translucent matte blue. */
const SHADE = `${FIELD}
${LIGHT_LIB}
uniform sampler2D uG;
uniform vec2 uSize;
uniform float uOccl;    // 1: draw only what stands in front of the ball, for painting over its face

// Measured off the reference. Its whole surface lies on one ramp of blue,
// from a deep saturated azure where it turns from the light to a pale cyan
// where the light falls, with blue always full: shading changes only how
// much red and green there is. Where it lies on the ramp is nearly linear in
// the normal, the light from the upper right and in front.
const vec3 LIGHT = vec3(0.39, -0.52, 0.55);
const vec3 KEY = normalize(LIGHT);
vec3 ramp(float t) {
  // Eased into its ends rather than cut off, so there is no crease where the shade bottoms out.
  t = log(1.0 + exp(10.0 * t)) / 10.0;
  t = 1.0 - log(1.0 + exp(10.0 * (1.0 - t))) / 10.0;
  t = clamp(t, 0.0, 1.0);
  return vec3(38.0 + 165.0 * t, 130.0 + 108.0 * pow(t, 0.75), 253.0) / 255.0;
}
// Soft and a little translucent, it lifts toward a bright cyan at every edge
// that turns away, except underneath, where it stays deep.
const vec3 RIM = vec3(178.0, 255.0, 255.0) / 255.0;
// A bounce from the floor and the room at its lower right, narrow, so it only lifts that side.
const vec3 BOUNCE = vec3(0.71, 0.67, 0.2);

float occlusion(vec3 p, vec3 n) {
  float o = 0.0;
  float w = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.03 * float(i);
    o += (h - scene(p + n * h).x) * w;
    w *= 0.6;
  }
  return clamp(1.0 - o * 2.6, 0.0, 1.0);
}
float keyShadow(vec3 p, vec3 n) {
  float res = 1.0;
  float t = 0.03;
  vec3 o = p + n * 0.015;
  for (int i = 0; i < 24; i++) {
    float h = scene(o + KEY * t).x;
    res = min(res, 4.0 * h / t);
    t += clamp(h, 0.015, 0.12);
    if (res < 0.02 || t > 1.6) break;
  }
  return clamp(res, 0.0, 1.0);
}

vec3 shade(vec3 p, vec3 n, float m, bool full) {
  float ao = full ? occlusion(p, n) : 1.0;
  // Only shadows cast by another part: its own turn from the light is already in the ramp,
  // so the ball never shows a hard terminator.
  float sh = full ? mix(1.0, keyShadow(p, n), smoothstep(0.0, 0.3, dot(n, KEY))) : 1.0;
  float t = 0.05 + dot(n, LIGHT) - (m < 1.5 ? 0.0 : 0.03);
  t += pow(max(dot(n, BOUNCE), 0.0), 8.0) * 0.3;
  // The light grazes round its right side.
  t += 0.4 * pow(max(n.x, 0.0), 3.0) * (1.0 - max(n.z, 0.0));
  // The ball's shadow over its legs, and contact shade where limbs meet it.
  t -= (1.0 - sh) * 0.45 + (1.0 - ao) * 0.45;
  vec3 col = ramp(t);
  // On the ball it hugs the very edge; thin limbs catch it across more of their width.
  float f = (m < 1.5 ? 0.85 * smoothstep(0.75, 0.15, n.z) : pow(1.0 - clamp(n.z, 0.0, 1.0), 0.7))
    * (1.0 - smoothstep(0.15, 0.9, n.y));
  col = mix(col, RIM, f * 0.95 * mix(0.4, 1.0, ao));
  // Studio: a soft mirrored room, and the strips behind shining through its thin limbs.
  // Added in its own blue, so it brightens the ramp instead of bleaching it.
  if (uLit > 0.0) col += uLit * vec3(0.5, 0.8, 1.0) * 0.65 * studioLight(MAT_SOFT, n, p, col, KEY, ao, sh, 0.3, full);
  return col;
}

// Is the ball behind this point, along the view? (A limb pixel with the ball behind it is in front of the face.)
bool ballBehind(vec3 p) {
  float t = 0.02;
  for (int i = 0; i < 24; i++) {
    float d = (length(toOrb(vec3(p.xy, p.z - t))) - 1.0) * S * min(uStretch, 1.0 / sqrt(uStretch));
    if (d < 0.003) return true;
    t += max(d * 0.9, 0.01);
    if (t > 2.5) break;
  }
  return false;
}

void main() {
  vec4 g = texelFetch(uG, ivec2(gl_FragCoord.xy), 0);
  if (uOccl > 0.5 && !(g.w > 1.5 && ballBehind(g.xyz))) { outColor = vec4(0.0); return; }
  if (g.w <= 0.0) {
    // Just off its edge: a soft, antialiased fringe of its own colour.
    float cover = clamp(1.0 + g.w * uPxPerR, 0.0, 1.0);
    if (cover <= 0.0) { outColor = vec4(0.0); return; }
    vec3 n = sceneNormal(g.xyz);
    vec3 col = shade(g.xyz, n, scene(g.xyz).y, false);
    outColor = vec4(col * cover, cover);
    return;
  }
  vec3 p = g.xyz;
  vec3 n = sceneNormal(p);
  outColor = vec4(shade(p, n, g.w, true), 1.0);
}`;

const UNIFORMS = ["uRect", "uPxPerR", "uRot", "uPos", "uArms", "uStretch", "uLegs", "uSweep", "uReach", "uFold", "uHandL", "uHandR", "uWrist", "uPivot", "uG", "uSize", "uOccl"];

/** Starts building the orb's programs in the background, so the first drawing does not wait on the driver. */
export function warmOrb(): void {
  warmPrograms("orb", GBUF, SHADE, UNIFORMS);
}

/** Null without WebGL2; false on a software renderer (draw it once, at rest); true where it can follow every move. */
export function orbLive(): boolean | null {
  const g = glCore();
  return g ? g.live : null;
}

export function orbPxPerR(pxPerR: number): number {
  // Resolution is what gives way when frames run slow (see gpuQuality).
  pxPerR *= gpuQuality();
  const step = pxPerR < 64 ? 8 : 20;
  return Math.min(MAX_PX_PER_R, Math.max(8, Math.round(pxPerR / step) * step));
}

/** How the orb stands: everything the drawing depends on. */
export interface OrbPose {
  /** Its body's turn (radians, + to the viewer's right) and lean over its feet (+ clockwise). */
  yaw: number;
  roll: number;
  /** Where the ball's centre is, in R from the stage's centre. */
  x: number;
  y: number;
  /** Each arm's swing (radians: 0 hanging, pi/2 out, ~2.6 raised) and how far its elbow bows (in the ball's radius). */
  armL: number;
  elbowL: number;
  armR: number;
  elbowR: number;
  /** How far each arm bows sideways across its length (in the ball's radius, + toward the viewer's right as it hangs). */
  sweepL: number;
  sweepR: number;
  /** How far each hand reaches forward off the body, in the ball's radius (0 beside it; ~1.3 is out in front of its face). */
  reachL: number;
  reachR: number;
  /** How far each arm folds in on itself, 0..1 (0 its full length; ~0.75 brings the hand back to its cheek). */
  foldL: number;
  foldR: number;
  /** How far its legs tuck up into the ball, 0..1 (1 out of sight). */
  legFold: number;
  /**
   * The hands are round mittens until `mudra` (0..1) opens both into hands with fingers in the gyan
   * mudra, index fingertip to thumb tip in a ring (meditating). Then each one's curl (0 open, 1 a
   * loose fist), spread, and palm turn about the arm (pi/2 up when held out) shape it.
   */
  curlL: number;
  curlR: number;
  spreadL: number;
  spreadR: number;
  palmL: number;
  palmR: number;
  /** How far each wrist bends the hand up (+) or down off the forearm's line, radians. */
  wristL: number;
  wristR: number;
  mudra: number;
  /** Each leg's swing from the hip (radians, + toward +x) and how far it bows (in the ball's radius). */
  legL: number;
  bowL: number;
  legR: number;
  bowR: number;
  /** 1 at rest, more taller and thinner, less squashed. */
  stretch: number;
  /** The height it turns and leans about, in the ball's radius: its feet (ORB_FLOOR) on the ground, its middle in the air. */
  pivot: number;
  /** Where its face looks, over and above its body's turn: yaw (+ right), pitch (+ down), roll. */
  faceYaw: number;
  facePitch: number;
  faceRoll: number;
}

/** Its body's turn and lean as a matrix, row-major. */
export function orbMatrix(pose: OrbPose): number[] {
  return headMatrix(pose.yaw, 0, pose.roll);
}

/** A point in the orb's own space, as seen, in R: the shader's toOrb, the other way round. */
export function orbToWorld(pose: OrbPose, m: number[], q: [number, number, number]): [number, number, number] {
  const s = pose.stretch;
  const x = q[0] / Math.sqrt(s);
  const y = (q[1] - ORB_FLOOR) * s + ORB_FLOOR - pose.pivot;
  const z = q[2] / Math.sqrt(s);
  return [
    (m[0] * x + m[1] * y + m[2] * z) * ORB_SIZE + pose.x,
    (m[3] * x + m[4] * y + m[5] * z + pose.pivot) * ORB_SIZE + pose.y,
    (m[6] * x + m[7] * y + m[8] * z) * ORB_SIZE,
  ];
}

/** Where each limb hangs from, in the orb's own space (as the shader's arm() and leg() place them); x is mirrored by side. */
export const ORB_ARM_ROOT: readonly [number, number] = [0.72, 0.3];
export const ORB_LEG_ROOT: readonly [number, number] = [0.225, 0.7];
/** A leg's length, hip to ankle. */
export const ORB_LEG_LENGTH = ORB_FLOOR - 0.12 - 0.7;
/** An arm's reach from its shoulder at a swing: longer as it rises (the shader's arm()). */
export function orbArmLength(swing: number): number {
  const t = Math.min(1, Math.max(0, (swing - 0.8) / 1.6));
  return 0.6 + 0.24 * t * t * (3 - 2 * t);
}

/**
 * A point on screen, in R, back to the orb's own space (the other way from `orbToWorld`,
 * for a point in the ball's plane): how the physics of a limb, which runs in world space,
 * comes back to the swing and bow the shader draws.
 */
export function orbFromWorld(pose: OrbPose, m: number[], wx: number, wy: number): [number, number] {
  const sx = (wx - pose.x) / ORB_SIZE;
  const sy = (wy - pose.y) / ORB_SIZE - pose.pivot;
  const det = m[0] * m[4] - m[1] * m[3] || 1e-9;
  const x = (m[4] * sx - m[1] * sy) / det;
  const y = (m[0] * sy - m[3] * sx) / det;
  const s = pose.stretch;
  return [x * Math.sqrt(s), (y + pose.pivot - ORB_FLOOR) / s + ORB_FLOOR];
}

/**
 * A point on its ball, at (u, v) on the front of a face that is itself
 * turned by the pose's face angles: where it lands (R), the surface's own
 * across and down directions on screen (so a feature drawn in R units lands
 * on the ball, wrapped and foreshortened as it turns), and how squarely it
 * faces the viewer.
 */
export function orbFacePoint(pose: OrbPose, u: number, v: number): {
  at: [number, number];
  ax: [number, number];
  ay: [number, number];
  facing: number;
} {
  const F = headMatrix(pose.faceYaw, pose.facePitch, pose.faceRoll);
  const onBall = (a: number, b: number): [number, number, number] => {
    const z = Math.sqrt(Math.max(0, 1 - a * a - b * b));
    return [F[0] * a + F[1] * b + F[2] * z, F[3] * a + F[4] * b + F[5] * z, F[6] * a + F[7] * b + F[8] * z];
  };
  const m = orbMatrix(pose);
  const e = 0.01;
  const q0 = onBall(u, v);
  const p0 = orbToWorld(pose, m, q0);
  const px = orbToWorld(pose, m, onBall(u + e, v));
  const py = orbToWorld(pose, m, onBall(u, v + e));
  const pn = orbToWorld(pose, m, [q0[0] * (1 + e), q0[1] * (1 + e), q0[2] * (1 + e)]);
  const nz = (pn[2] - p0[2]) / Math.hypot(pn[0] - p0[0], pn[1] - p0[1], pn[2] - p0[2]);
  // R units per R drawn: the ball's units are ORB_SIZE R.
  const k = 1 / (e * ORB_SIZE);
  return {
    at: [p0[0], p0[1]],
    ax: [(px[0] - p0[0]) * k, (px[1] - p0[1]) * k],
    ay: [(py[0] - p0[0]) * k, (py[1] - p0[1]) * k],
    facing: nz,
  };
}

const KEY_STEPS: Record<string, number> = {
  pivot: 100, yaw: 300, roll: 300, armL: 150, elbowL: 150, sweepL: 150, armR: 150, elbowR: 150, sweepR: 150,
  foldL: 200, foldR: 200, legFold: 200, mudra: 100, curlL: 100, curlR: 100, spreadL: 100, spreadR: 100, palmL: 100, palmR: 100, wristL: 100, wristR: 100,
  legL: 150, bowL: 150, legR: 150, bowR: 150, stretch: 400, x: 400, y: 400,
};
/** The key a drawing of the orb is reused by: every pose field but the three that turn its face, which is painted on afterwards. */
export function orbKey(pose: OrbPose, rect: [number, number, number, number], pxPerR: number): string {
  return poseKey(pose, KEY_STEPS, ["faceYaw", "facePitch", "faceRoll"], pxPerR, rect);
}

/**
 * Whether a hand could be over its face: a hand, or the middle of an arm, that
 * lands inside the ball's outline. Only then is a front layer worth drawing.
 */
export function orbFrontNeeded(pose: OrbPose): boolean {
  const m = orbMatrix(pose);
  const c = orbToWorld(pose, m, [0, 0, 0]);
  for (const [sd, swing, sweep, reach, fold] of [[-1, pose.armL, pose.sweepL, pose.reachL, pose.foldL], [1, pose.armR, pose.sweepR, pose.reachR, pose.foldR]] as const) {
    const A = [sd * ORB_ARM_ROOT[0], ORB_ARM_ROOT[1], -0.18];
    const len = orbArmLength(swing) * (1 + (0.3 * Math.max(reach, 0)) / 1.3) * (1 - fold);
    const dx = sd * Math.sin(swing);
    const dy = Math.cos(swing);
    const lift = 0.14 * Math.min(1, Math.max(0, (swing - 1.2) / 1.2)) + reach;
    const C: [number, number, number] = [A[0] + dx * len, A[1] + dy * len, A[2] + lift];
    const M: [number, number, number] = [(A[0] + C[0]) / 2 + dy * sweep, (A[1] + C[1]) / 2 - dx * sweep, (A[2] + C[2]) / 2];
    for (const q of [C, M]) {
      const w = orbToWorld(pose, m, q);
      if (Math.hypot(w[0] - c[0], w[1] - c[1]) < ORB_SIZE * 0.95) return true;
    }
  }
  return false;
}

/**
 * Draws the orb into `target` (resized to fit), covering `rect` in R at `pxPerR`. False if it can't.
 * With `front` and a hand over its face, also draws into `front` only what stands in front of the
 * ball, to be painted over the face (see `orbFrontNeeded`).
 */
export function drawOrbSolid(
  target: HTMLCanvasElement,
  pose: OrbPose,
  rect: [number, number, number, number],
  pxPerR: number,
  front?: HTMLCanvasElement,
): boolean {
  const g = glCore();
  if (!g) return false;
  const programs = solidPrograms(g, "orb", GBUF, SHADE, UNIFORMS);
  if (!programs) return false;
  const { gl } = g;
  const w = Math.max(2, Math.round((rect[2] - rect[0]) * pxPerR));
  const h = Math.max(2, Math.round((rect[3] - rect[1]) * pxPerR));
  const m = orbMatrix(pose);
  const rot = new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
  const common = (p: GlProgram) => {
    gl.uniform4f(p.u.uRect, rect[0], rect[1], rect[2], rect[3]);
    gl.uniform1f(p.u.uPxPerR, pxPerR);
    gl.uniformMatrix3fv(p.u.uRot, false, rot);
    gl.uniform3f(p.u.uPos, pose.x, pose.y, 0);
    gl.uniform4f(p.u.uArms, pose.armL, pose.elbowL, pose.armR, pose.elbowR);
    gl.uniform1f(p.u.uStretch, pose.stretch);
    gl.uniform1f(p.u.uPivot, pose.pivot);
    gl.uniform4f(p.u.uLegs, pose.legL, pose.bowL, pose.legR, pose.bowR);
    gl.uniform2f(p.u.uSweep, pose.sweepL, pose.sweepR);
    gl.uniform2f(p.u.uReach, pose.reachL, pose.reachR);
    gl.uniform4f(p.u.uFold, pose.foldL, pose.foldR, pose.legFold, 0);
    gl.uniform4f(p.u.uHandL, pose.curlL, pose.spreadL, pose.palmL, pose.mudra);
    gl.uniform4f(p.u.uHandR, pose.curlR, pose.spreadR, pose.palmR, pose.mudra);
    gl.uniform2f(p.u.uWrist, pose.wristL, pose.wristR);
  };
  const shade = (occl: number) => (p: GlProgram) => {
    gl.uniform2f(p.u.uSize, w, h);
    gl.uniform1f(p.u.uOccl, occl);
  };
  if (!renderSolid(g, programs, target, w, h, common, shade(0))) return false;
  if (front && orbFrontNeeded(pose)) return renderSolid(g, programs, front, w, h, common, shade(1), true);
  return true;
}
