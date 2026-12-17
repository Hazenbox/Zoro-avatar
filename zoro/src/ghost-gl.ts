"use client";

/**
 * The ghost: a little sheet ghost, rendered on the GPU as a real solid of
 * soft cloth, the way body-gl renders the classic body.
 *
 * One signed distance field, in R, y down, z toward the viewer, origin at
 * the ghost's middle:
 *
 *  - a domed head, the sheet draped over it;
 *  - the sheet falling from the head and flaring out toward the hem, in five
 *    soft vertical folds whose ripples travel down it as it floats, trailing
 *    behind when it moves;
 *  - a wavy hem, low where the folds bulge, so it hangs in lobes, the sheet
 *    hollow inside so the hem's openings show its underside;
 *  - two little nub arms, held out and lifting with its mood.
 *
 * The whole ghost turns, tips and leans as one. It is seen a little from
 * below, as in the reference, so the hem's openings show.
 *
 * Pass 1 ray-marches the field. Pass 2 shades it as thin woven cloth: a soft
 * wrapped key and fill, a fabric sheen, a fine weave, light glowing warm
 * through its thinnest parts and edges, its underside in warm shade, ambient
 * occlusion and a soft shadow from the field; and a warm glow round the
 * whole silhouette, as a ghost should have.
 *
 * The face is not drawn here: the engine paints it onto the head's curved
 * front in 2D (ghost-face), at points this module locates (`ghostFacePoint`).
 */

import { LIGHT_LIB, SDF_LIB } from "./gl-lib";
import { glCore, gpuQuality, poseKey, renderSolid, solidPrograms, warmPrograms, headMatrix } from "./gl-core";

/** Largest drawing, in device pixels per R; bigger draws scale it up. */
const MAX_PX_PER_R = 240;

/** The head: an ellipsoid the face sits on, in the ghost's space. */
export const GHOST_HEAD = { c: [0, -0.6, 0] as [number, number, number], r: [0.64, 0.64, 0.58] as [number, number, number] };
/** How far below its middle the hem hangs, for its glow on the floor. */
export const GHOST_HEM = 0.9;
/** Whether it has arms (the sleeves); off, it is a plain sheet. */
export const GHOST_ARMS = false;
/** It is seen a little from below: its own forward tip, in radians. */
export const GHOST_TIP = -0.16;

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
uniform mat3 uRot;      // ghost space -> world
uniform vec3 uPos;      // where its middle is, in R
uniform float uTime;    // seconds, for the folds' ripple
uniform vec2 uArms;     // each arm's lift, radians (0 straight out, + up)
uniform float uFlare;   // the sheet's flare, 1 at rest
uniform float uYaw;     // how far the skirt trails behind its turn, radians
uniform float uBend;    // how far the skirt trails sideways, in R
uniform float uStretch; // 1 at rest; more is taller and thinner (rising), less squashed (settling)

const float M_OUT = 1.0;
const float M_IN = 2.0;

vec2 pixel() {
  return vec2(mix(uRect.x, uRect.z, vUv.x), mix(uRect.w, uRect.y, vUv.y));
}
// Like a soft vinyl toy, its head and shoulders are one firm piece: they
// turn, nod and tilt together (uRot), never bending against each other.
// Only the skirt below the arms is loose cloth: it trails behind a turn and
// sideways behind a drift. It also stretches a little as it rises and
// squashes as it settles. This undoes all of that, world to its own space
// (ghostToWorld in JS does it the other way, for the face).
float skirtAt(float y) { return smoothstep(0.05, 0.95, y); }
float twistAt(float y) { return uYaw * skirtAt(y); }
float bendAt(float y) { float u = skirtAt(y); return uBend * u * u; }

vec3 toGhost(vec3 p) {
  vec3 q = transpose(uRot) * (p - uPos);
  float s = uStretch;
  q = vec3(q.x * sqrt(s), q.y / s, q.z * sqrt(s));
  q.x -= bendAt(q.y);
  float a = -twistAt(q.y);
  float c = cos(a), sn = sin(a);
  q.xz = vec2(c * q.x + sn * q.z, -sn * q.x + c * q.z);
  return q;
}

float sdRoundCone(vec3 p, vec3 a, vec3 b, float r1, float r2) {
  vec3 ba = b - a;
  float l2 = dot(ba, ba);
  float rr = r1 - r2;
  float a2 = l2 - rr * rr;
  float il2 = 1.0 / l2;
  vec3 pa = p - a;
  float y = dot(pa, ba);
  float z = y - l2;
  vec3 xv = pa * l2 - ba * y;
  float x2 = dot(xv, xv);
  float y2 = y * y * l2;
  float z2 = z * z * l2;
  float k = sign(rr) * rr * rr * x2;
  if (sign(z) * a2 * z2 > k) return sqrt(x2 + z2) * il2 - r2;
  if (sign(y) * a2 * y2 < k) return sqrt(x2 + y2) * il2 - r1;
  return (sqrt(x2 * a2 * il2) + y * rr) * il2 - r1;
}


// The folds at angle th round the sheet and height y, -1..1: uneven, fanning
// out from under the arms as they fall, rippling down it over time.
float foldAt(float th, float y) {
  float ph = uTime * 1.2 - y * 2.2;
  float a = th + 0.2 * sin(th * 2.0 + 0.7) * smoothstep(-0.3, 0.9, y) + 0.1 * sin(ph * 0.6 + th);
  float w = sin(4.0 * a + 0.4 + 0.3 * sin(ph)) * 0.7 + sin(3.0 * a - 1.1 + 0.25 * sin(ph * 0.8 + 1.0)) * 0.3
    + sin(7.0 * a + 2.0) * 0.12 * smoothstep(0.4, 1.0, y);
  // Soft broad ridges, a little tighter in the valleys.
  return sign(w) * pow(min(abs(w), 1.0), 0.9) * (w > 0.0 ? 1.0 : 0.85);
}

// The ghost: distance, and which side of the sheet (outside or its underside).
vec2 ghost(vec3 q) {
  // The head: a soft egg, fullest at the cheeks, the crown a little narrower and leaning back.
  vec3 hq = q - vec3(${GHOST_HEAD.c.join(", ")});
  float up = smoothstep(0.0, -0.66, hq.y);
  hq.z += 0.04 * up * up;
  float taper = 1.0;
  hq.xz *= taper;
  float head = sdEll(hq, vec3(${GHOST_HEAD.r.join(", ")})) / taper;
  // A soft torso under it, blended in, so the sides run down from the dome in one curve (no shoulder, no waist).
  head = smin(head, sdEll(q - vec3(0.0, -0.1, 0.0), vec3(0.62, 0.62, 0.56)), 0.55);

  // The sheet: one cloth from the head down, a soft waist under the arms,
  // flaring toward an uneven hem that bells out as it rolls.
  float y = q.y;
  float th = atan(q.x, q.z);
  float fold = foldAt(th, y);
  float hem = ${GHOST_HEM} + 0.11 * fold + 0.045 * sin(2.0 * th + 1.3) + 0.03 * sin(3.0 * th + uTime * 0.9);
  float r = 0.62
    + 0.17 * smoothstep(-0.2, 0.95, y) * uFlare
    + (0.1 * smoothstep(-0.2, 0.4, y) + 0.1 * smoothstep(0.3, 0.8, y)) * fold
    + 0.07 * smoothstep(hem - 0.32, hem, y);
  float f = (length(vec2(q.x, q.z / 0.86)) - r) * 0.75;
  // Thin cloth: a sheet with nothing inside it, so the hem opens onto its underside.
  float t = 0.028;
  float sheet = abs(f + t) - t;
  float side = f + t < 0.0 ? M_IN : M_OUT;
  sheet = smax(sheet, y - hem, 0.035);
  sheet = smax(sheet, -0.62 - y, 0.15);
  // Head and sheet are one cloth: a wide blend, no neck.
  float d = smin(head, sheet, 0.4);
  float m = sheet < head ? side : M_OUT;

  // The arms: the sheet over a raised arm, a sleeve curving out from the
  // shoulder and hooking up at its end, with cloth hanging from its underside
  // back to the body.
  for (int i = 0; i < ${GHOST_ARMS ? 2 : 0}; i++) {
    float sd = i == 0 ? -1.0 : 1.0;
    float lift = i == 0 ? uArms.x : uArms.y;
    vec3 A = vec3(sd * 0.3, -0.2, 0.0);
    vec3 B = vec3(sd * 0.7, -0.1 - 0.18 * lift, 0.05);
    vec3 C = B + vec3(sd * 0.2 * cos(lift * 1.3), -0.3 * sin(lift * 1.3), 0.06);
    vec2 bz = sdBezier(q, A, B, C);
    // Full at the shoulder, slimmer along the sleeve, a soft round end.
    float arm = bz.x - mix(0.17, 0.1, smoothstep(0.0, 1.0, bz.y));
    // The drape under it, falling back into the side of the sheet.
    vec3 under = mix(A, B, 0.55) + vec3(-sd * 0.03, 0.17, 0.0);
    arm = smin(arm, sdEll(q - under, vec3(0.16, 0.2, 0.18)), 0.14);
    if (arm < d) m = M_OUT;
    // A wide fillet: the cloth sweeps from the head out along the sleeve in one curve.
    d = smin(d, arm, 0.2);
  }
  return vec2(d, m);
}

vec2 scene(vec3 p) { return ghost(toGhost(p)); }

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.002, 0.0);
  return normalize(vec3(
    scene(p + e.xyy).x - scene(p - e.xyy).x,
    scene(p + e.yxy).x - scene(p - e.yxy).x,
    scene(p + e.yyx).x - scene(p - e.yyx).x));
}
`;

/** Pass 1: what each pixel sees: the point and which side, or how close it came. */
const GBUF = `${FIELD}
void main() {
  vec2 p = pixel();
  float t = 0.0;
  float best = 1e9;
  vec3 bestP = vec3(0.0);
  float bestM = 0.0;
  bool hit = false;
  for (int i = 0; i < 160; i++) {
    vec3 o = vec3(p, 2.4 - t);
    vec2 s = scene(o);
    if (s.x < best) { best = s.x; bestP = o; bestM = s.y; }
    if (s.x < 0.0006) { hit = true; break; }
    // Folded, displaced cloth only estimates its distance: step short.
    t += max(s.x * 0.6, 0.0012);
    if (t > 4.8) break;
  }
  outColor = hit ? vec4(bestP, bestM) : vec4(bestP, -max(best, 1e-4));
}`;

/** Pass 2: shade it as soft, glowing cloth. */
const SHADE = `${FIELD}
${LIGHT_LIB}
uniform sampler2D uG;
uniform vec2 uSize;

vec3 gKey; vec3 gKeyCol; vec3 gFill; vec3 gFillCol;
void setupRig() {
  gKey = normalize(vec3(-0.45, -0.6, 0.66));
  gKeyCol = vec3(1.0, 0.95, 0.88) * 1.25;
  gFill = normalize(vec3(0.6, 0.15, 0.7));
  gFillCol = vec3(0.82, 0.86, 1.0) * 0.45;
}
vec3 lightAt(vec3 n, float sh) {
  // Cloth scatters light round its turn: the key wraps.
  vec3 e = gKeyCol * max((dot(n, gKey) + 0.2) / 1.2, 0.0) * mix(0.45, 1.0, sh);
  e += gFillCol * max((dot(n, gFill) + 0.6) / 1.6, 0.0);
  e += vec3(0.2, 0.19, 0.18) + vec3(0.16, 0.11, 0.06) * max(n.y, 0.0);
  return e;
}
float sheen(vec3 n, vec3 l) {
  vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
  float NL = max(dot(n, l), 0.0);
  float NV = max(n.z, 0.02);
  float a = 0.25;
  float s2 = max(1.0 - pow(dot(n, h), 2.0), 0.0);
  float D = (2.0 + 1.0 / a) * pow(s2, 0.5 / a) / 6.2831853;
  return min(D / (4.0 * (NL + NV - NL * NV)) * NL, 1.5);
}
float occlusion(vec3 p, vec3 n) {
  float o = 0.0;
  float w = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.035 * float(i);
    o += (h - scene(p + n * h).x) * w;
    w *= 0.6;
  }
  return clamp(1.0 - o * 2.2, 0.0, 1.0);
}
float keyShadow(vec3 p, vec3 n) {
  float res = 1.0;
  float t = 0.04;
  vec3 o = p + n * 0.02;
  for (int i = 0; i < 24; i++) {
    float h = scene(o + gKey * t).x;
    res = min(res, 7.0 * h / t);
    t += clamp(h, 0.02, 0.15);
    if (res < 0.02 || t > 1.8) break;
  }
  return clamp(res, 0.0, 1.0);
}
// A fine woven grain, laid out on the cloth itself so it turns with it; it
// fades out where it would be smaller than a pixel.
float weave(vec3 q, vec3 n) {
  vec2 uv = abs(n.z) > 0.5 ? q.xy : (abs(n.x) > 0.5 ? q.zy : q.xz);
  float k = 260.0;
  float threads = 0.5 + 0.25 * (sin(uv.x * k) * sin(uv.y * k * 0.8)) + 0.25 * noise(uv * 90.0);
  float slub = noise(uv * vec2(20.0, 140.0));
  float show = smoothstep(90.0, 220.0, uPxPerR);
  return mix(0.0, (threads - 0.5) * 0.08 + (slub - 0.5) * 0.05, show);
}
vec3 neutralTone(vec3 color) {
  const float startCompression = 0.76;
  const float desaturation = 0.15;
  float x = min(color.r, min(color.g, color.b));
  float offset = x < 0.08 ? x - 6.25 * x * x : 0.04;
  color -= offset;
  float peak = max(color.r, max(color.g, color.b));
  if (peak < startCompression) return color;
  const float d = 1.0 - startCompression;
  float newPeak = 1.0 - d * d / (peak + d - startCompression);
  color *= newPeak / peak;
  float g = 1.0 - 1.0 / (desaturation * (peak - newPeak) + 1.0);
  return mix(color, newPeak * vec3(1.0), g);
}
vec3 toDisplay(vec3 c) {
  c = neutralTone(c);
  return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

const vec3 CLOTH = vec3(0.86, 0.84, 0.8);
const vec3 GLOW = vec3(1.0, 0.84, 0.64);

void main() {
  setupRig();
  vec4 g = texelFetch(uG, ivec2(gl_FragCoord.xy), 0);
  bool on = g.w > 0.0;
  if (!on) {
    // A warm glow round it, fading out from its silhouette.
    float d = -g.w;
    float glow = exp(-d / 0.06) * 0.3 + exp(-d / 0.2) * 0.1;
    float cover = clamp(1.0 + g.w * uPxPerR, 0.0, 1.0);
    vec3 n = sceneNormal(g.xyz);
    vec3 edge = toDisplay(CLOTH * lightAt(n, 1.0) * 0.55 + GLOW * 0.25);
    vec3 halo = toDisplay(GLOW * 0.9);
    vec3 col = edge * cover + halo * glow * (1.0 - cover);
    float a = cover + glow * (1.0 - cover);
    outColor = vec4(col, a);
    return;
  }
  vec3 p = g.xyz;
  vec3 n = sceneNormal(p);
  vec3 q = toGhost(p);
  float ao = occlusion(p, n);
  float sh = keyShadow(p, n);
  bool inner = g.w > 1.5;
  vec3 base = CLOTH * (1.0 + weave(q, transpose(uRot) * n));
  vec3 col;
  if (inner) {
    // Its underside: in its own warm shade, lit through the cloth.
    // Deeper inside the sheet, further from the opening, it falls into shadow.
    float depth = smoothstep(0.3, ${GHOST_HEM} + 0.1, q.y);
    col = base * vec3(0.9, 0.78, 0.68) * (0.06 + 0.32 * ao * depth) + GLOW * 0.05 * depth;
  } else {
    col = base * lightAt(n, sh) * 0.62 * mix(0.45, 1.0, ao * ao);
    col += mix(base, vec3(1.0), 0.4) * gKeyCol * sheen(n, gKey) * 0.22 * sh;
    // Light glows through the thin cloth where it turns away and at its hem.
    float rim = pow(1.0 - clamp(n.z, 0.0, 1.0), 3.0);
    float hemGlow = smoothstep(0.6, ${GHOST_HEM}, q.y) * 0.18;
    col += GLOW * (rim * 0.32 + hemGlow) * ao;
    // A faint glow from within, as a ghost has.
    col += vec3(1.0, 0.94, 0.88) * 0.035;
    // Studio: a little less of its own light, so the cloth has headroom for the room's reflections;
    // then the room in its folds, and the strips behind shining through the thin cloth.
    col *= 1.0 - 0.14 * uLit;
    if (uLit > 0.0) col += uLit * studioLight(MAT_CLOTH, n, p, base, gKey, ao, sh, 0.3, true);
  }
  outColor = vec4(toDisplay(col), 1.0);
}`;

const UNIFORMS = ["uRect", "uPxPerR", "uRot", "uPos", "uTime", "uArms", "uFlare", "uYaw", "uBend", "uStretch", "uG", "uSize"];

/** Starts building the ghost's programs in the background, so the first drawing does not wait on the driver. */
export function warmGhost(): void {
  warmPrograms("ghost", GBUF, SHADE, UNIFORMS);
}

/** Null without WebGL2; false on a software renderer (draw it once, at rest); true where it can follow every move. */
export function ghostLive(): boolean | null {
  const g = glCore();
  return g ? g.live : null;
}

export function ghostPxPerR(pxPerR: number): number {
  // Resolution is what gives way when frames run slow (see gpuQuality).
  pxPerR *= gpuQuality();
  const step = pxPerR < 64 ? 8 : 20;
  return Math.min(MAX_PX_PER_R, Math.max(8, Math.round(pxPerR / step) * step));
}

/** How the ghost floats: everything the drawing depends on. */
export interface GhostPose {
  /** Its turn (radians, + to the viewer's right), tip (+ forward) and lean (+ clockwise). */
  yaw: number;
  pitch: number;
  roll: number;
  /** Where its middle is, in R from the stage's centre. */
  x: number;
  y: number;
  /** Seconds, for the folds' ripple. */
  time: number;
  /** Each arm's lift, radians: 0 straight out, + up. */
  armL: number;
  armR: number;
  /** The sheet's flare, 1 at rest. */
  flare: number;
  /** How far the skirt trails behind its turn (radians) and sideways (R). */
  skirt: number;
  bend: number;
  /** The stretch: 1 at rest, more taller, less squashed. */
  stretch: number;
}

function smooth(e0: number, e1: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
}

/** Its turn, tip and lean as a matrix, row-major: head and shoulders turn as one, seen a little from below. */
export function ghostMatrix(pose: GhostPose): number[] {
  return headMatrix(pose.yaw, pose.pitch + GHOST_TIP, pose.roll);
}

/** A point in the ghost's own space, as seen: the shader's toGhost, the other way round. */
export function ghostToWorld(pose: GhostPose, m: number[], q: [number, number, number]): [number, number, number] {
  // Only the skirt trails; the head and shoulders are firm.
  const u = smooth(0.05, 0.95, q[1]);
  const a = pose.skirt * u;
  const c = Math.cos(a);
  const sn = Math.sin(a);
  let x = c * q[0] + sn * q[2];
  const y = q[1];
  let z = -sn * q[0] + c * q[2];
  x += pose.bend * u * u;
  const s = pose.stretch;
  const sx = x / Math.sqrt(s);
  const sy = y * s;
  z /= Math.sqrt(s);
  return [
    m[0] * sx + m[1] * sy + m[2] * z + pose.x,
    m[3] * sx + m[4] * sy + m[5] * z + pose.y,
    m[6] * sx + m[7] * sy + m[8] * z,
  ];
}

/**
 * A point on the front of its head, at (u, v) in the ghost's space, as seen:
 * where it lands (R), the surface's own across and down directions on screen
 * (so a feature drawn in R units lands on the head, wrapped and foreshortened
 * as it turns, leans, bends and stretches), and how squarely it faces the viewer.
 */
export function ghostFacePoint(pose: GhostPose, u: number, v: number): {
  at: [number, number];
  ax: [number, number];
  ay: [number, number];
  facing: number;
} {
  const { c, r } = GHOST_HEAD;
  const dx = (u - c[0]) / r[0];
  const dy = (v - c[1]) / r[1];
  const z = c[2] + r[2] * Math.sqrt(Math.max(0, 1 - dx * dx - dy * dy));
  let n = [(u - c[0]) / (r[0] * r[0]), (v - c[1]) / (r[1] * r[1]), (z - c[2]) / (r[2] * r[2])];
  const nl = Math.hypot(n[0], n[1], n[2]) || 1;
  n = n.map((k) => k / nl);
  const txl = Math.hypot(n[2], n[0]) || 1;
  const tx = [n[2] / txl, 0, -n[0] / txl];
  const ty = [n[1] * tx[2] - n[2] * tx[1], n[2] * tx[0] - n[0] * tx[2], n[0] * tx[1] - n[1] * tx[0]];
  const m = ghostMatrix(pose);
  const e = 0.01;
  const p0 = ghostToWorld(pose, m, [u, v, z]);
  const px = ghostToWorld(pose, m, [u + tx[0] * e, v + tx[1] * e, z + tx[2] * e]);
  const py = ghostToWorld(pose, m, [u + ty[0] * e, v + ty[1] * e, z + ty[2] * e]);
  const pn = ghostToWorld(pose, m, [u + n[0] * e, v + n[1] * e, z + n[2] * e]);
  const nz = (pn[2] - p0[2]) / Math.hypot(pn[0] - p0[0], pn[1] - p0[1], pn[2] - p0[2]);
  return {
    at: [p0[0], p0[1]],
    ax: [(px[0] - p0[0]) / e, (px[1] - p0[1]) / e],
    ay: [(py[0] - p0[0]) / e, (py[1] - p0[1]) / e],
    facing: nz,
  };
}

const KEY_STEPS: Record<string, number> = {
  yaw: 300, pitch: 300, roll: 300, x: 400, y: 400, armL: 100, armR: 100, flare: 200, skirt: 300, bend: 200, stretch: 300,
};
/** The key a drawing of the ghost is reused by: every pose field. The folds ripple all the time, so a small drawing follows them at a gentler rate. */
export function ghostKey(pose: GhostPose, rect: [number, number, number, number], pxPerR: number): string {
  return poseKey(pose, { ...KEY_STEPS, time: pxPerR >= 80 ? 30 : 10 }, [], pxPerR, rect);
}

/** Draws the ghost into `target` (resized to fit), covering `rect` in R at `pxPerR`. False if it can't. */
export function drawGhostSolid(target: HTMLCanvasElement, pose: GhostPose, rect: [number, number, number, number], pxPerR: number): boolean {
  const g = glCore();
  if (!g) return false;
  const programs = solidPrograms(g, "ghost", GBUF, SHADE, UNIFORMS);
  if (!programs) return false;
  const { gl } = g;
  const w = Math.max(2, Math.round((rect[2] - rect[0]) * pxPerR));
  const h = Math.max(2, Math.round((rect[3] - rect[1]) * pxPerR));
  const m = ghostMatrix(pose);
  const rot = new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
  return renderSolid(
    g,
    programs,
    target,
    w,
    h,
    (p) => {
      gl.uniform4f(p.u.uRect, rect[0], rect[1], rect[2], rect[3]);
      gl.uniform1f(p.u.uPxPerR, pxPerR);
      gl.uniformMatrix3fv(p.u.uRot, false, rot);
      gl.uniform3f(p.u.uPos, pose.x, pose.y, 0);
      gl.uniform1f(p.u.uTime, pose.time);
      gl.uniform2f(p.u.uArms, pose.armL, pose.armR);
      gl.uniform1f(p.u.uFlare, pose.flare);
      gl.uniform1f(p.u.uYaw, pose.skirt);
      gl.uniform1f(p.u.uBend, pose.bend);
      gl.uniform1f(p.u.uStretch, pose.stretch);
    },
    (p) => {
      gl.uniform2f(p.u.uSize, w, h);
    },
  );
}
