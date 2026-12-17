/**
 * The classic head's headset, drawn on the GPU: a small 3D model ray-marched
 * on the shared context (gl-core), like the orb and the ghost, so it is lit
 * and turned per pixel and its matte finish stays smooth at any size.
 *
 * On a furry head drawn on the GPU it is drawn whole, under the fur, and the
 * fur (body-gl), given its shape (HEADSET_LIB), does the rest: it is pressed
 * flat and shaded under and round the headset, takes its soft shadow, and gives
 * way where the headset is in front of it, strand by strand, so tufts still
 * curl over a cushion's edge. Elsewhere (a smooth head, drawn in 2D) it comes in
 * layers instead: `back` (what the head hides), `front` (the rest, over the
 * face) and `contact` (a soft shade on the fur where it touches).
 *
 * Its shape is HEADSET_LIB's, below. One material all over: warm white with a
 * hint of lavender, matte, picking up the fur's colour where it faces it.
 */

import { LIGHT_LIB, SDF_LIB } from "./gl-lib";
import { glCore, gpuQuality, headTurn, poseKey, renderSolid, solidPrograms, type GlProgram } from "./gl-core";

/** Largest drawing, in device pixels per R; bigger draws scale it up. */
const MAX_PX_PER_R = 260;

/**
 * The headset's shape, for any shader that needs it: this one draws it, and the fur (body-gl) and
 * the 3D head's face (face-gl) read it, so the fur presses, shades and parts round it, and the face
 * stays under it. Everything in R; in its own frame x is to the viewer's
 * right, y down, z out of the face, and uHsRot turns that frame into the view.
 *
 * Measured pixel by pixel off the reference turnaround's front view: each cup sits on its ear a little
 * below the equator, a tall soft housing block (radius 0.455 R) whose inner face sinks into the fluff,
 * and on it a smaller domed oval plate (radius 0.41 R) reaching 1.275 R out, a soft crease between.
 * A short rounded stalk rises from the top of each cup into the band's rounded end; the band is a
 * padded strip (0.19 R thick, 0.38 R wide, a soft round section) on an oval round the head, 1.09 R out at the sides and
 * 1.165 R up at the crown, so its sides fall nearly straight. Self-contained: it brings its own helpers.
 */
export const HEADSET_LIB = `
uniform mat3 uHsRot;    // its frame -> the view
uniform vec4 uHsFit;    // scale, then the offset x, y, z

// Measured pixel by pixel off the reference's front view, in R (the head's radius; its fluff reaches about 1.06 R).
const float HS_CUP_Y = 0.035;    // the cups sit a little below the equator
const vec2 HS_ARC = vec2(1.09, 1.197); // the band's centre line: an oval, a touch taller than wide...
const float HS_ARC_Y = -0.05;    // ...centred just above the head's centre, so its sides fall nearly straight
const float HS_BAND_END = -0.6; // where the band ends in a rounded cap

float hsSmin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float hsEll(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}
float hsBox2(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float hsBox3(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
// A disc on the x axis from x0 to x1, radius rad, its edges rounded by bev.
float hsDisc(vec3 p, float x0, float x1, float rad, float bev) {
  vec2 q = vec2(length(p.yz), abs(p.x - (x0 + x1) * 0.5));
  vec2 d = vec2(q.x - rad + bev, q.y - (x1 - x0) * 0.5 + bev);
  return min(max(d.x, d.y), 0.0) + length(max(d, 0.0)) - bev;
}
// One cup, on the +x side, built as the reference's: a rounded housing whose inner face sinks into
// the fluff, on it a domed oval plate, and one crisp seam where they meet.
float hsCup(vec3 p) {
  vec3 c = p - vec3(0.0, HS_CUP_Y, 0.0);
  float housing = hsDisc(c, 0.86, 1.13, 0.44, 0.13);
  float plate = max(hsEll(c - vec3(1.11, 0.0, 0.0), vec3(0.22, 0.425, 0.425)), 1.11 - c.x);
  float d = min(housing, plate);
  float seam = length(vec2(length(c.yz) - 0.43, c.x - 1.128)) - 0.016;
  return max(d, -seam);
}
// The band: a padded strip on an oval round the head, its section a soft rounded rectangle, its ends
// rounded caps just below the cups' tops.
float hsBand(vec3 p) {
  vec2 q = (p.xy - vec2(0.0, HS_ARC_Y)) / HS_ARC;
  float k0 = length(q);
  float k1 = length(q / HS_ARC);
  float off = k0 * (k0 - 1.0) / max(k1, 1e-5);
  float d = hsBox2(vec2(off, p.z), vec2(0.083, 0.185), 0.078); // padded, a soft round section
  return -hsSmin(-d, HS_BAND_END - p.y, 0.06); // its ends soft, rounded caps
}
// A stalk: a narrower post, from inside the band's end down and a little out into the top of the
// housing, so the band ends in a clear step.
float hsConnector(vec3 p) {
  vec3 c = p - vec3(1.015, -0.49, 0.0);
  float lean = clamp(c.y * 0.38, -0.05, 0.05);
  return hsBox3(c - vec3(lean, 0.0, 0.0), vec3(0.052, 0.15, 0.1), 0.048);
}
float hsCupAndStalk(vec3 p) {
  return hsSmin(hsCup(p), hsConnector(p), 0.022);
}
// Distance to it from a point in its own frame.
float hsField(vec3 p) {
  vec3 m = vec3(abs(p.x), p.y, p.z);
  return min(hsCupAndStalk(m), hsBand(p));
}
// Distance to the band and stalks alone (no cups), from a point in the view.
float hsBandDist(vec3 v) {
  vec3 p = (transpose(uHsRot) * v - uHsFit.yzw) / uHsFit.x;
  return min(hsBand(p), hsConnector(vec3(abs(p.x), p.y, p.z))) * uHsFit.x;
}
// Distance to the cups alone (no band or stalks), from a point in the view.
float hsCupsDist(vec3 v) {
  vec3 p = (transpose(uHsRot) * v - uHsFit.yzw) / uHsFit.x;
  return hsCup(vec3(abs(p.x), p.y, p.z)) * uHsFit.x;
}
// Distance to it from a point in the view.
float hsDist(vec3 v) {
  vec3 p = (transpose(uHsRot) * v - uHsFit.yzw) / uHsFit.x;
  return hsField(p) * uHsFit.x;
}
`;

const FIELD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
${SDF_LIB}

uniform vec4 uRect;   // the drawing covers x uRect.x..z, y uRect.y..w, in R
uniform float uPxPerR;

vec2 pixel() {
  return vec2(mix(uRect.x, uRect.z, vUv.x), mix(uRect.w, uRect.y, vUv.y));
}

${HEADSET_LIB}

vec2 scene(vec3 w) { return vec2(hsDist(w), 1.0); }

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(
    scene(p + e.xyy).x - scene(p - e.xyy).x,
    scene(p + e.yxy).x - scene(p - e.yxy).x,
    scene(p + e.yyx).x - scene(p - e.yyx).x));
}
`;

/** Pass 1: what each pixel sees: the point, or how close it came. */
const GBUF = `${FIELD}
void main() {
  vec2 p = pixel();
  float t = 0.0;
  float best = 1e9;
  vec3 bestP = vec3(0.0);
  bool hit = false;
  for (int i = 0; i < 120; i++) {
    vec3 o = vec3(p, 2.0 - t);
    float s = scene(o).x;
    if (s < best) { best = s; bestP = o; }
    if (s < 0.0005) { hit = true; break; }
    t += max(s * 0.85, 0.001);
    if (t > 4.0) break;
  }
  outColor = hit ? vec4(bestP, 1.0) : vec4(bestP, -max(best, 1e-4));
}`;

/** Pass 2: satin warm white, lit by the body's own key from the upper right; one layer of it (uSide). */
const SHADE = `${FIELD}
${LIGHT_LIB}
uniform sampler2D uG;
uniform float uSide;   // 0: the parts the head hides, 1: the rest, 2: the shade it lays on the fur, 3: all of it
uniform vec3 uBounce;  // the fur's colour, for the light it bounces onto the headset (sRGB 0..1)

const vec3 KEY = normalize(vec3(0.45, -0.72, 0.5));
const vec3 FILL = normalize(vec3(-0.6, 0.1, 0.7));
// A warm off-white with a breath of pink where the light falls, a soft mauve grey in the shade:
// matte, soft-touch.
const vec3 BASE = vec3(0.945, 0.915, 0.975);
const vec3 SHADE_COL = vec3(0.68, 0.645, 0.785);
const Mat MAT_MATTE = Mat(0.9, 0.03, 0.1, 0.25, vec3(1.0, 0.95, 1.0));

float occlusion(vec3 p, vec3 n) {
  float o = 0.0;
  float w = 1.0;
  for (int i = 1; i <= 5; i++) {
    float h = 0.035 * float(i);
    vec3 q = p + n * h;
    // The head is there too: the headset darkens where it meets the fur.
    o += (h - min(scene(q).x, length(q) - 1.02)) * w;
    w *= 0.6;
  }
  return clamp(1.0 - o * 2.4, 0.0, 1.0);
}
float keyShadow(vec3 p, vec3 n) {
  float res = 1.0;
  float t = 0.03;
  vec3 o = p + n * 0.015;
  for (int i = 0; i < 24; i++) {
    float h = scene(o + KEY * t).x;
    res = min(res, 4.0 * h / t);
    t += clamp(h, 0.015, 0.12);
    if (res < 0.02 || t > 1.4) break;
  }
  return clamp(res, 0.0, 1.0);
}

// The reference's light on it, point by point: its gain over the rig's at its own (x, y) in R, fitted against
// the turnaround's front view.
vec3 refGain(vec2 p) {
  vec2 q = clamp(p, -1.4, 1.4);
  return vec3(0.601, 0.610, 0.763) + vec3(-0.060, -0.053, -0.015) * q.x + vec3(-0.162, -0.104, -0.068) * q.y
    + vec3(0.305, 0.305, 0.170) * q.x * q.x + vec3(0.134, 0.175, 0.093) * q.y * q.y + vec3(-0.031, -0.028, -0.014) * q.x * q.y;
}

vec3 shade(vec3 p, vec3 n, bool full) {
  float ao = full ? occlusion(p, n) : 1.0;
  float sh = full ? keyShadow(p, n) : 1.0;
  // Matte: a broad wrapped light and a soft sky from above, no highlight to speak of.
  float lit = clamp((dot(n, KEY) + 0.55) / 1.55, 0.0, 1.0) * mix(0.55, 1.0, sh);
  lit = mix(lit, 1.0, 0.18 * max(-n.y, 0.0));
  vec3 col = mix(SHADE_COL, BASE, smoothstep(0.0, 1.0, lit));
  // Deeper in the creases: under the band, round the connectors, where cushion meets housing.
  col *= mix(0.78, 1.0, ao);
  col += vec3(0.02, 0.02, 0.04) * max(dot(n, FILL), 0.0);
  // The fur bounces its colour onto whatever faces it nearby: the cushions, the housings' undersides.
  float toHead = max(dot(n, -normalize(p)), 0.0) * (1.0 - smoothstep(0.0, 0.35, length(p) - 1.0));
  col = mix(col, col * mix(vec3(1.0), uBounce * 1.2, 0.35), toHead);
  if (uLit > 0.0) col += uLit * 0.25 * studioLight(MAT_MATTE, n, p, col, KEY, ao, sh, 0.2, full);
  // Read in its own frame, so a part keeps its tone as the head turns (from the front, the two are one).
  return clamp(col * refGain((transpose(uHsRot) * p).xy), 0.0, 1.0);
}

// Whether the head hides this point: behind its middle inside its fluffy outline, or behind its firm
// core (the fur squashes to about 0.85 R where a cushion presses in). The rest sits over the fur, as
// the cushions do in the reference: pressed into it, not sunk.
bool hidden(vec3 p) {
  float r2 = dot(p.xy, p.xy);
  // Behind the fur's dense surface (0.95 R): what presses into it is under it, and the fur closes round its edge.
  return (p.z < -0.02 && r2 < 1.25) || (r2 < 0.9 && p.z < sqrt(0.9 - r2));
}

void main() {
  vec4 g = texelFetch(uG, ivec2(gl_FragCoord.xy), 0);
  if (uSide > 1.5 && uSide < 2.5) {
    // Contact: on the fur, a soft shade close round wherever the headset touches or nearly touches it.
    vec2 q = pixel();
    float r2 = dot(q, q);
    if (r2 >= 1.0) { outColor = vec4(0.0); return; }
    vec3 s = vec3(q, sqrt(1.0 - r2)) * 1.02;
    float d = scene(s).x;
    float k = (1.0 - smoothstep(0.0, 0.12, d)) * smoothstep(0.0, 0.35, s.z);
    float a = 0.3 * k * k;
    outColor = vec4(vec3(0.02, 0.03, 0.09) * a, a);
    return;
  }
  if (uSide < 2.5 && hidden(g.xyz) != (uSide < 0.5)) { outColor = vec4(0.0); return; }
  if (g.w <= 0.0) {
    // Just off its edge: a soft, antialiased fringe of its own colour.
    float cover = clamp(1.0 + g.w * uPxPerR, 0.0, 1.0);
    if (cover <= 0.0) { outColor = vec4(0.0); return; }
    vec3 col = shade(g.xyz, sceneNormal(g.xyz), false);
    outColor = vec4(col * cover, cover);
    return;
  }
  outColor = vec4(shade(g.xyz, sceneNormal(g.xyz), true), 1.0);
}`;

const UNIFORMS = ["uRect", "uPxPerR", "uHsRot", "uHsFit", "uG", "uSide", "uBounce"];

/** The fit the model is drawn with: scale, and its offset in R. */
export interface HeadsetFitGl {
  scale: number;
  offset: { x: number; y: number; z: number };
}

/** A drawing's resolution: what the canvas needs, eased off when frames run slow, in steps so it is reused. */
export function headsetPxPerR(pxPerR: number): number {
  pxPerR *= gpuQuality();
  const step = pxPerR < 64 ? 8 : 20;
  return Math.min(MAX_PX_PER_R, Math.max(8, Math.round(pxPerR / step) * step));
}

/** The area a drawing covers, in R: room for the cups and the band at any turn it makes. */
export function headsetRect(fit: HeadsetFitGl): [number, number, number, number] {
  const s = fit.scale;
  return [-1.52 * s + fit.offset.x, -1.62 * s + fit.offset.y, 1.52 * s + fit.offset.x, 0.92 * s + fit.offset.y];
}

/** The key a drawing is reused by. */
export function headsetKey(yaw: number, pitch: number, roll: number, fit: HeadsetFitGl, pxPerR: number): string {
  return poseKey({ yaw, pitch, roll, s: fit.scale, ox: fit.offset.x, oy: fit.offset.y, oz: fit.offset.z }, { yaw: 400, pitch: 400, roll: 400 }, [], pxPerR);
}

/** The headset's turn, row-major, its frame to the view: as a neck turns the head (gl-core's headTurn). */
export function headsetTurn(yaw: number, pitch: number, roll: number): number[] {
  return headTurn(yaw, pitch, roll);
}

/** The uniforms HEADSET_LIB reads, for another program that includes it (the fur's, the face's). */
export function headsetUniforms(gl: WebGL2RenderingContext, p: GlProgram, turn: readonly number[], fit: HeadsetFitGl): void {
  const m = turn;
  gl.uniformMatrix3fv(p.u.uHsRot, false, new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]));
  gl.uniform4f(p.u.uHsFit, fit.scale, fit.offset.x, fit.offset.y, fit.offset.z);
}

/** The layers a drawing makes: each one is drawn only if given. */
export interface HeadsetLayers {
  /** All of it, for a furry head whose fur takes care of what is in front (body-gl). */
  all?: HTMLCanvasElement;
  /** What the head hides, to go under it; the rest, over its face; the shade it lays on the fur. */
  back?: HTMLCanvasElement;
  front?: HTMLCanvasElement;
  contact?: HTMLCanvasElement;
}

/**
 * Draws the headset for a head turned by `turn` (headsetTurn) into `layers`, each resized to fit,
 * covering `rect` in R at `pxPerR`. `bounce` is the fur's colour (sRGB 0..1). False if it can't
 * (no WebGL2), for the caller to draw it another way.
 */
export function drawHeadsetSolid(
  layers: HeadsetLayers,
  turn: readonly number[],
  fit: HeadsetFitGl,
  bounce: readonly [number, number, number],
  rect: [number, number, number, number],
  pxPerR: number,
): boolean {
  const g = glCore();
  if (!g) return false;
  const programs = solidPrograms(g, "headset", GBUF, SHADE, UNIFORMS);
  if (!programs) return false;
  const { gl } = g;
  const w = Math.max(2, Math.round((rect[2] - rect[0]) * pxPerR));
  const h = Math.max(2, Math.round((rect[3] - rect[1]) * pxPerR));
  const common = (p: GlProgram) => {
    gl.uniform4f(p.u.uRect, rect[0], rect[1], rect[2], rect[3]);
    gl.uniform1f(p.u.uPxPerR, pxPerR);
    headsetUniforms(gl, p, turn, fit);
  };
  const side = (s: number) => (p: GlProgram) => {
    gl.uniform1f(p.u.uSide, s);
    gl.uniform3f(p.u.uBounce, bounce[0], bounce[1], bounce[2]);
  };
  let first = true;
  for (const [name, s] of [["all", 3], ["back", 0], ["front", 1], ["contact", 2]] as const) {
    const target = layers[name];
    if (!target) continue;
    if (!renderSolid(g, programs, target, w, h, common, side(s), !first)) return false;
    first = false;
  }
  return true;
}
