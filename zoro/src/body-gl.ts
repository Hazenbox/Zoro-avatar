"use client";

/**
 * Zoro's body as a solid that turns with it, rendered on the GPU.
 *
 * Its face turns by sliding across the body (the original bot's yaw and pitch). On
 * its own smooth, round body that is all a turn needs -- a plain ball looks
 * the same from every side -- and that body is still drawn in 2D, exactly as
 * it always was. A coat of fur has to turn with it too, or it reads as a flat
 * cutout with a face sliding over it. So a furry body is drawn here, in two
 * passes:
 *
 *  1. Ray-march the body as a solid: a ball. The solid is turned so its front
 *     point lands exactly where its face does. Each pixel keeps the point of
 *     the body it sees, in the body's own coordinates.
 *  2. Shade it, lights fixed in the room, with the same light and rims as its
 *     2D body, worked out from the surface's direction (on a ball that is
 *     exactly the 2D drawing). Fur is shell texturing (Lengyel,
 *     Praun, Finkelstein and Hoppe, "Real-time fur over arbitrary surfaces",
 *     I3D 2001; the same idea as Babylon.js's FurMaterial and
 *     keaukraine/webgl-fur): 32 stacked shells of tapering hairs, gathered
 *     into irregular tufts. Hairs are laid out in the body's own coordinates
 *     (projected along whichever axis the surface faces, blended where that
 *     changes), so the pile turns with it instead of swimming.
 *
 * Software renderers (headless browsers and virtual machines without a GPU) are too
 * slow to redraw as it turns; there the body is drawn once, facing forward.
 * Returns false where WebGL2 or float render targets are missing; the caller
 * falls back to the 2D body and fur in body.
 */

import { glCore, gpuQuality, renderSolid, solidPrograms, warmPrograms } from "./gl-core";
import { LIGHT_LIB } from "./gl-lib";
import { HEADSET_LIB, headsetUniforms, type HeadsetFitGl } from "./headset-gl";
import { FUR_PARAM_KEYS, furVector } from "./fur-style";

/** Where the mittens of the notes emote sit, as seen, in R from its middle. Everything held in them is placed to match (notes.ts). */
export const NOTES_HANDS = { left: [-0.25, 0.61], right: [0.63, 0.81] };
/** A drawing covers [-EXTENT, EXTENT]² in R: room for the body, turned, plus the fur. */
export const BODY_EXTENT = 1.5;
/** How many settings the coat has: the shader's parameter array. */
const FUR_SLOTS = FUR_PARAM_KEYS.length;
/** Largest drawing, in device pixels per R; bigger draws scale it up. */
const MAX_PX_PER_R = 300;

/** How far out its face rides on the body's front, in R. */
export const FRONT_DEPTH = 0.62;

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

/** The solid, shared by both passes. Positions are in R, y down, z toward the viewer. */
const SOLID = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;

uniform float uExtent;     // the drawing covers [-uExtent, uExtent]^2 in R
uniform float uPxPerR;     // device pixels per R in this drawing
uniform mat3 uRot;         // body -> view
uniform float uHands;      // 1: draw its two mittens (the notes emote) in place of its body

// This pixel's position in R, y down like the canvas.
vec2 pixel() {
  return vec2(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0) * uExtent;
}

// Distance to the body's surface (negative inside), in R.
float ellipsoid(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}
const vec2 HAND_L = vec2(${NOTES_HANDS.left[0]}, ${NOTES_HANDS.left[1]});
const vec2 HAND_R = vec2(${NOTES_HANDS.right[0]}, ${NOTES_HANDS.right[1]});
float blend(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float ball(vec3 o) {
  return length(o / vec3(1.03, 1.0, 1.0)) - 1.0;
}
// Its mittens are swellings of its own body, not things laid on it: the ball's surface, blended up
// into each one. Each sinks back into the ball on the side it grows from (the left one's far end, the
// right one's upper right), and stands clear on its free side.
float swellings(vec3 o) {
  vec3 l = o - vec3(HAND_L, 0.78);
  l.z -= 0.6 * l.x;
  l.xy = vec2(0.995 * l.x + 0.1 * l.y, -0.1 * l.x + 0.995 * l.y);
  vec3 r = o - vec3(HAND_R, 0.35);
  r.z -= (r.y - r.x) * 0.707;
  return min(ellipsoid(l, vec3(0.31, 0.2, 0.22)), ellipsoid(r, vec3(0.2, 0.19, 0.2)));
}
float mittens(vec3 o) {
  return blend(ball(o), swellings(o), 0.09);
}
${HEADSET_LIB}
uniform float uHs;         // 1: it wears the headset: its fur is pressed in under it and gives way to it

float body(vec3 o) {
  if (uHands > 0.5) return mittens(o);
  float b = ball(o);
  // Where the headset's cushions (and, lightly, its band) press on it, the fur's surface gives way:
  // a shallow dent that wraps round them, so they sit in the fluff without squashing the head.
  if (uHs > 0.5) {
    vec3 v = uRot * o;
    // The cups' housings tuck into it, the fluff parting round them (the reference shows them in
    // front of the fur, its tufts closing round their edges); the band only rests on it.
    // Only toward the front, where it would hide them: its outline stays round.
    float tuck = 0.02 - hsCupsDist(v) - 0.3 * (1.0 - smoothstep(0.05, 0.35, v.z));
    // ...and only for a cup turned toward the viewer: one turned away stays behind the face's fur.
    float side = sign(dot(transpose(uHsRot) * v - uHsFit.yzw, vec3(1.0, 0.0, 0.0)) + 1e-5);
    tuck -= 0.4 * (1.0 - smoothstep(-0.35, 0.0, side * uHsRot[0].z));
    b = -hsSmin(-b, -tuck, 0.06);
    // Under the cups the fluff stays whole, its tufts lapping over their edges; only the band and
    // stalks, where they touch it, part it a little.
    b = -hsSmin(-b, hsBandDist(v) - 0.02, 0.05);
  }
  return b;
}

vec3 bodyNormal(vec3 o) {
  vec2 e = vec2(0.004, 0.0);
  return normalize(vec3(
    body(o + e.xyy) - body(o - e.xyy),
    body(o + e.yxy) - body(o - e.yxy),
    body(o + e.yyx) - body(o - e.yyx)));
}
`;

/**
 * Pass 1: where on the body each pixel looks. Writes the body point (in body
 * coordinates) and 1 where the ray hits; where it misses, the closest point
 * it passed and minus how far off it was, which gives the silhouette's
 * antialiasing and lets the fur's fringe reach past it.
 */
const GBUF = `${SOLID}
void main() {
  vec2 p = pixel();
  mat3 toBody = transpose(uRot);
  float t = 0.0;
  float best = 1e9;
  vec3 bestO = vec3(0.0);
  bool hit = false;
  for (int i = 0; i < 112; i++) {
    vec3 o = toBody * vec3(p, 2.0 - t);
    float d = body(o);
    if (d < best) { best = d; bestO = o; }
    if (d < 0.0006) { hit = true; break; }
    // The distance to an ellipsoid is only an estimate: step short.
    t += max(d * 0.7, 0.0015);
    if (t > 4.0) break;
  }
  outColor = hit ? vec4(bestO, 1.0) : vec4(bestO, -best);
}`;

/** Pass 2: shade the body, smooth or furry. */
const SHADE = `${SOLID}
// The studio probes the field as seen (the body's own coordinates turned by uRot).
vec2 scene(vec3 v) { return vec2(body(transpose(uRot) * v), 0.0); }
${LIGHT_LIB}

// Where its fur meets the headset (set in main, read by the pile): how far its hairs are pressed
// flat (1 free, toward 0 flattened), and how much of each hair's length the headset is in front of.
float gPress = 1.0;
float gHsZ = -9.0; // how near the headset is at this pixel, if it covers it

// The headset's front along this pixel's ray: its depth (view z), and how much of the pixel it covers.
vec2 hsFront(vec2 p) {
  float t = 0.0;
  float best = 1e9;
  float bz = -9.0;
  for (int i = 0; i < 72; i++) {
    vec3 o = vec3(p, 2.0 - t);
    float d = hsDist(o);
    if (d < best) { best = d; bz = o.z; }
    if (d < 0.0006) return vec2(o.z, 1.0);
    t += max(d * 0.85, 0.002);
    if (t > 3.6) break;
  }
  return vec2(bz, clamp(1.0 - best * uPxPerR, 0.0, 1.0));
}
// How much of the light from l reaches o past the headset: a soft shadow.
float hsShadow(vec3 o, vec3 l) {
  float res = 1.0;
  float t = 0.02;
  for (int i = 0; i < 14; i++) {
    float h = hsDist(o + l * t);
    res = min(res, 5.0 * h / t);
    t += clamp(h, 0.02, 0.15);
    if (res < 0.02 || t > 1.2) break;
  }
  return clamp(res, 0.0, 1.0);
}
uniform sampler2D uG;      // pass 1
uniform float uSize;       // drawing size in pixels
uniform vec3 uColor;       // its body colour: sRGB for smooth bodies, linear for fur
uniform int uTinted;       // 1 when it has a colour (smooth bodies multiply it in)
uniform int uFur;
uniform int uHasFace;      // 1: its face is a patch of pale fur
uniform vec4 uFace;        // the patch, as seen: centre and radii, in R
uniform vec3 uFaceColor;   // linear
uniform vec2 uFaceVelvet;  // the patch's edge softness, and its pile against the coat's
uniform int uFace3D;       // 1: the patch is on the body itself (uFace in its own x, y), turning with it
uniform float uF[${FUR_SLOTS}]; // the coat's settings (fur-style), in slot order

#define F_LENGTH uF[0]
#define F_DENSITY uF[1]
#define F_FLOW uF[2]
#define F_SPREAD uF[3]
#define F_WAVE uF[4]
#define F_LOCKS uF[5]
#define F_LOCKSIZE uF[6]
#define F_GUARD uF[7]
#define F_GUARDLEN uF[8]
#define F_STRAYS uF[9]
#define F_SOFTEDGE uF[10]
#define F_DEPTH uF[11]
#define F_RICH uF[12]
#define F_TIPS uF[13]
#define F_SHEEN uF[14]
#define F_SHINE uF[15]
#define F_VARIATION uF[16]
#define F_KEY uF[17]
#define F_FILL uF[18]
#define F_BACK uF[19]
#define F_EXPOSURE uF[20]
#define F_FILMIC uF[21]
#define F_CURL uF[22]
#define F_THICK uF[23]
#define F_LOCKSHADE uF[24]

const int SHELLS = 32;
const vec3 LUMA = vec3(0.2126, 0.7152, 0.0722);

// Pass 1 at a position in R, bilinear.
vec4 gAt(vec2 p) {
  vec2 st = vec2(p.x / uExtent * 0.5 + 0.5, 0.5 - p.y / uExtent * 0.5) * uSize - 0.5;
  vec2 i = floor(st);
  vec2 f = st - i;
  vec2 top = vec2(uSize - 1.0);
  ivec2 lo = ivec2(clamp(i, vec2(0.0), top));
  ivec2 hi = ivec2(clamp(i + 1.0, vec2(0.0), top));
  vec4 a = texelFetch(uG, ivec2(lo.x, lo.y), 0);
  vec4 b = texelFetch(uG, ivec2(hi.x, lo.y), 0);
  vec4 c = texelFetch(uG, ivec2(lo.x, hi.y), 0);
  vec4 d = texelFetch(uG, ivec2(hi.x, hi.y), 0);
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

float hash(vec2 p) {
  p = fract(p * vec2(123.34, 456.21));
  p += dot(p, p + 45.32);
  return fract(p.x * p.y);
}

float noise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  float a = hash(i);
  float b = hash(i + vec2(1.0, 0.0));
  float c = hash(i + vec2(0.0, 1.0));
  float d = hash(i + vec2(1.0, 1.0));
  return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
}

// The nearest clump centre to p, on a jittered grid of clumps size apart.
vec2 tuftCentre(vec2 p, float size) {
  vec2 g = p / size;
  vec2 cell = floor(g);
  vec2 best = vec2(0.0);
  float bd = 1e9;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = cell + vec2(float(x), float(y));
      vec2 o = c + 0.5 + (vec2(hash(c + 7.1), hash(c + 19.3)) - 0.5) * 0.95;
      float d = dot(o - g, o - g);
      if (d < bd) { bd = d; best = o; }
    }
  }
  return best * size;
}

// A body point flattened along one axis: the coordinates hairs are laid out in.
vec2 chart(vec3 o, int axis) {
  if (axis == 0) return o.zy + vec2(3.1, 0.0);
  if (axis == 1) return o.xz + vec2(0.0, 5.3);
  return o.xy;
}

vec2 chartDir(vec3 v, int axis) {
  if (axis == 0) return v.zy;
  if (axis == 1) return v.xz;
  return v.xy;
}

vec3 unchart(vec2 d, int axis) {
  if (axis == 0) return vec3(0.0, d.y, d.x);
  if (axis == 1) return vec3(d.x, 0.0, d.y);
  return vec3(d, 0.0);
}

// A radial gradient's 0..1 position, like the 2D body's.
float ring(vec2 s, vec2 c, float r0, float r1) {
  return clamp((length(s - c) - r0) / (r1 - r0), 0.0, 1.0);
}

vec3 bodyStops(float t) {
  vec3 c = vec3(250.0, 249.0, 247.0);
  c = mix(c, vec3(243.0, 242.0, 241.0), clamp(t / 0.3, 0.0, 1.0));
  c = mix(c, vec3(228.0, 228.0, 229.0), clamp((t - 0.3) / 0.15, 0.0, 1.0));
  c = mix(c, vec3(204.0, 205.0, 210.0), clamp((t - 0.45) / 0.17, 0.0, 1.0));
  c = mix(c, vec3(165.0, 168.0, 180.0), clamp((t - 0.62) / 0.28, 0.0, 1.0));
  c = mix(c, vec3(135.0, 138.0, 150.0), clamp((t - 0.9) / 0.1, 0.0, 1.0));
  return c / 255.0;
}

// Its smooth body's light, rims and shade (the original bot drawBody), read off the
// surface's direction instead of the canvas: on a ball, n.xy is the position.
vec3 smoothShade(vec3 n, vec2 p) {
  vec2 s = n.xy;
  vec3 col = bodyStops(length(s - vec2(0.45, -0.42)) / 1.6);
  col = mix(col, vec3(150.0, 175.0, 230.0) / 255.0, ring(s, vec2(0.35, -0.1), 0.8, 1.4) * 0.6);
  col = mix(col, vec3(15.0, 15.0, 25.0) / 255.0, clamp((p.y - 0.15) / 0.85, 0.0, 1.0) * 0.55);
  col = mix(col, vec3(205.0, 224.0, 255.0) / 255.0, ring(s, vec2(0.12, 0.0), 1.0, 1.16));
  col = mix(col, vec3(255.0, 252.0, 246.0) / 255.0, ring(s, vec2(-0.15, 0.25), 1.0, 1.3) * 0.7);
  if (uTinted == 1) {
    col *= uColor;
    col = mix(col, vec3(1.0), (1.0 - clamp(length(s - vec2(0.4, -0.5)) / 0.9, 0.0, 1.0)) * 0.28);
  }
  return col;
}

// ── The coat ─────────────────────────────────────────────────────────────
// Lit in linear light by a small studio rig, fixed in the room: a large warm
// key, a cool fill from the other side, a back light behind it that shines
// through the edge fibres, a warm bounce from the floor, and a little sky.

vec3 gKey; vec3 gKeyCol; vec3 gFill; vec3 gFillCol; vec2 gBackDir; vec3 gBackCol;

void setupRig() {
  float a = radians(F_KEY);
  gKey = normalize(vec3(sin(a) * 0.62, -cos(a) * 0.62, 0.66));
  gKeyCol = vec3(1.0, 0.95, 0.88) * 1.3;
  gFill = normalize(vec3(-sin(a) * 0.7, 0.2, 0.68));
  gFillCol = vec3(0.8, 0.87, 1.0) * F_FILL * 0.6;
  // The back light sits behind it, opposite the key and a little above.
  gBackDir = normalize(vec2(-sin(a) * 0.6, -0.8));
  gBackCol = vec3(1.0, 0.94, 0.86) * F_BACK;
}

// Light falling on the pile. Fur scatters light well round the turn, so the
// key wraps (Filament's cloth model); the floor bounces warm light back up.
vec3 lightAt(vec3 n) {
  vec3 e = gKeyCol * max((dot(n, gKey) + 0.3) / 1.3, 0.0);
  e += gFillCol * max((dot(n, gFill) + 0.6) / 1.6, 0.0);
  e += vec3(0.16, 0.16, 0.17) + vec3(0.12, 0.09, 0.06) * max(n.y, 0.0);
  return e;
}

// Light that has scattered n times through dyed fibres comes out with the
// fibre colour multiplied in n more times: darker, and more saturated, never
// grey (dual scattering, Zinke 2008). This is what makes shadows rich.
vec3 scattered(vec3 c, float n) {
  return pow(max(c, vec3(1e-4)), vec3(1.0 + n));
}

// Charlie sheen (Estevez & Kulla 2017): the soft fabric glow of a pile where
// it turns from the viewer.
float sheen(vec3 n, vec3 l) {
  vec3 h = normalize(l + vec3(0.0, 0.0, 1.0));
  float NL = max(dot(n, l), 0.0);
  float NV = max(n.z, 0.02);
  float a = 0.2;                                   // roughness 0.45, squared
  float s2 = max(1.0 - pow(dot(n, h), 2.0), 0.0);
  float D = (2.0 + 1.0 / a) * pow(s2, 0.5 / a) / 6.2831853;
  return min(D / (4.0 * (NL + NV - NL * NV)) * NL, 1.5);
}

// The coat's flow at a body point: which way its hair is combed.
vec3 flowAt(vec3 o, vec3 no) {
  vec3 away = o - vec3(0.0, 0.0, 1.0);
  away -= no * dot(away, no);
  vec3 d = away;
  if (F_FLOW > 1.5) {
    // A whorl: away from its front, turning as it goes.
    vec3 aw = normalize(away + vec3(1e-5));
    d = aw * 0.75 + cross(no, aw) * 0.65;
  } else if (F_FLOW > 0.5) {
    vec3 down = vec3(0.0, 1.0, 0.0) - no * no.y;
    d = length(down) > 0.05 ? down : away;
  }
  d -= no * dot(d, no);
  return normalize(d + vec3(1e-5, 0.0, 0.0));
}

// How much of its face patch is at q, as seen: soft-edged, like fur dyed in.
float facePatch(vec2 q) {
  if (uHasFace == 0) return 0.0;
  float e = 0.04 + 0.68 * uFaceVelvet.x;
  return 1.0 - smoothstep(0.95 - e * 0.5, 0.95 + e * 0.5, length((q - uFace.xy) / uFace.zw));
}

// The 3D head's face, traced off the reference turnaround: its edge's distance from its middle, in R,
// every 5 degrees from its right, going down (y is down). Its own dips and bulges are the plush's.
const float FACE_EDGE[72] = float[72](
  0.726, 0.727, 0.728, 0.734, 0.730, 0.728, 0.733, 0.703, 0.696, 0.698, 0.677, 0.655,
  0.647, 0.626, 0.609, 0.631, 0.631, 0.621, 0.611, 0.614, 0.615, 0.617, 0.598, 0.619,
  0.647, 0.666, 0.630, 0.680, 0.678, 0.672, 0.693, 0.688, 0.690, 0.702, 0.693, 0.692,
  0.690, 0.688, 0.690, 0.719, 0.697, 0.680, 0.714, 0.683, 0.695, 0.669, 0.697, 0.681,
  0.645, 0.671, 0.670, 0.650, 0.623, 0.659, 0.685, 0.665, 0.639, 0.665, 0.690, 0.654,
  0.689, 0.724, 0.690, 0.702, 0.730, 0.713, 0.712, 0.722, 0.731, 0.715, 0.740, 0.721);
float faceEdge(float ang) {
  float t = fract(ang / 6.2831853) * 72.0;
  int i = int(t) % 72;
  return mix(FACE_EDGE[i], FACE_EDGE[(i + 1) % 72], fract(t));
}

// The same, for the body point o under q: on the body itself when it is built in 3D, where the patch
// sits on its front and turns with it, and goes round the back out of sight.
float facePatchAt(vec2 q, vec3 o) {
  if (uFace3D == 0) return facePatch(q);
  if (uHasFace == 0) return 0.0;
  // On the 3D head the muzzle is a crisper patch of its own, as on a plush toy.
  float e = 0.03 + 0.2 * uFaceVelvet.x;
  // Its edge is the traced outline (uFace: its middle, and its width and height against the traced
  // one), broken into the finest tufts.
  vec2 fq = (o.xy - uFace.xy) / uFace.zw;
  float d = length(fq) / faceEdge(atan(fq.y, fq.x)) * 0.95 + (noise(fq * 24.0) - 0.5) * 0.035;
  return (1.0 - smoothstep(0.95 - e * 0.5, 0.95 + e * 0.5, d)) * smoothstep(-0.05, 0.2, o.z);
}

// Hair colour where it's rooted: its colour, or the pale velvet of its face.
vec3 hairColor(float fp) {
  return mix(uColor, uFaceColor, fp);
}

// The undercoat: a dense pile, as 32 soft shells, with hairs laid out along
// one axis of the body (so the pile turns with it), combed along its flow,
// gathered into locks and smaller clumps.
vec4 pile(int axis, vec2 p, vec3 o, vec3 n, vec2 comb, float edge, float past) {
  vec2 m = chart(o, axis);
  float spacing = max(0.0105 / F_DENSITY, 1.6 / uPxPerR); // never under ~1.6 px, which would only alias
  float clump = noise(m * 7.0);
  // Two levels of clumps: locks, and smaller clumps inside them.
  float s1 = max(F_LOCKSIZE, 12.0 / uPxPerR);
  float s2 = max(F_LOCKSIZE / 3.0, 5.0 / uPxPerR);
  vec2 w1 = (vec2(noise(m * 4.0 + 1.7), noise(m * 4.0 + 8.3)) - 0.5) * s1 * 1.5;
  vec2 c1 = tuftCentre(m + w1, s1) - w1;
  vec2 c2 = tuftCentre(m + w1 * 0.4, s2) - w1 * 0.4;
  float g1 = F_LOCKS * mix(0.45, 1.2, hash(floor(c1 * 97.0)));
  float g2 = F_LOCKS * 0.6 * mix(0.45, 1.2, hash(floor(c2 * 97.0) + 3.0));
  // Its grain is the body's own, not the screen's, so it turns with it rather than standing still.
  float jit = (hash(floor(m * 240.0)) - 0.5) * (1.0 - 0.7 * edge); // breaks up the shells' steps, less where they would speckle the outline
  // Some locks grow longer than others: an organic, tufted outline rather than a perfect ball.
  float lockLen = mix(1.0, mix(0.7, 1.3, hash(floor(c1 * 97.0) + 7.0)), F_LOCKSHADE);
  vec2 curlSide = vec2(-comb.y, comb.x);
  float curlPh = noise(m * 4.0 + 11.0) * 12.566;
  float curlFreq = 2.2 + 2.0 * noise(m * 3.0 + 4.0);
  float curlAmt = F_CURL * F_LENGTH * 0.3 * (1.0 - 0.75 * facePatchAt(p, o)); // its face's velvet falls straighter

  vec4 acc = vec4(0.0);
  for (int i = SHELLS - 1; i >= 0; i--) {
    float t = clamp((float(i) + 0.5 + jit * 0.6) / float(SHELLS), 0.0, 1.0); // 0 root, 1 tip
    vec2 q = p - comb * t * F_LENGTH * (0.85 + 0.3 * clump) * lockLen;
    // A shag's hairs curl along their length, neighbours together, so they read as curly threads.
    q += curlSide * sin(t * curlFreq + curlPh) * curlAmt * t;
    vec4 g = gAt(q);
    if (g.w <= 0.0) continue;                    // rooted off it: no hair here
    // Behind the headset: a hair shows over it only if it grows from in front of it (tufts close
    // round a cup's edge), judged by its own root, not this pixel's.
    if (gHsZ > -8.0 && (uRot * g.xyz).z + t * F_LENGTH * 0.6 < gHsZ) continue;
    float fp = facePatchAt(q, g.xyz);
    // On it, drawn in toward its lock and clump, more toward the tips.
    float k = t * (1.0 - edge * 0.6) * (1.0 - fp * 0.7);
    float p1 = min(g1 * k * 0.7, 0.6);
    float p2 = min(g2 * k * 0.6, 0.3);
    vec2 r = (chart(g.xyz, axis) - c1 * p1 - c2 * p2) / (1.0 - p1 - p2);

    // Two interleaved grids of tapering hairs.
    float hit = 0.0;
    float tone = 0.5;
    for (int kk = 0; kk < 2; kk++) {
      vec2 gg = r / spacing + float(kk) * vec2(0.37, 0.61);
      vec2 cell = floor(gg);
      float h1 = hash(cell + float(kk) * 13.7);
      float h2 = hash(cell + float(kk) * 13.7 + 31.1);
      vec2 f = fract(gg) - 0.5 - (vec2(h1, h2) - 0.5) * 0.7;
      float len = 0.45 + 0.55 * h1;
      if (t > len * gPress) continue;
      float radius = 0.42 * (1.0 - t / len) * mix(0.8, 1.15, noise(r * 28.0));
      float a = 1.0 - smoothstep(radius * 0.6, radius, length(f));
      if (a > hit) { hit = a; tone = h2; }
    }
    if (hit <= 0.0) continue;

    vec3 hc = hairColor(fp);
    // Where it is pressed the hairs lie down, shorter as seen but still lit to their tips.
    float tc = clamp(t / max(gPress, 0.05), 0.0, 1.0);
    // Down in the pile, light has passed through more hairs: deeper, richer.
    float depth = (1.0 - tc) * F_DEPTH * mix(1.0, 0.35, fp);
    // Toward the silhouette hairs are seen side-on, along their length, not
    // down into the pile: far less of that depth shows.
    float side = 1.0 - edge * 0.75;
    float nIn = F_RICH * (acc.a * 0.5 + depth * 1.1 * side) * mix(1.0, 0.3, fp);
    // Light reaches down between the hairs less and less.
    float ao = mix(1.0, pow(tc, 1.2), clamp(F_DEPTH * 1.3 * mix(1.0, 0.35, fp) * side, 0.0, 1.0));
    // The gaps between locks sit in shade; their crests catch the light.
    float gap = smoothstep(0.2, 0.75, length(r - c1) / s1);
    float ls = F_LOCKSHADE * (1.0 - fp); // its face's velvet stays clean
    float tuft = mix(1.0 + 0.15 * ls, 1.0 - 0.75 * ls, gap * F_LOCKS * (1.0 - t * 0.5));
    vec3 col = scattered(hc, nIn) * lightAt(n) * ao * tuft;
    col *= 1.0 + (tone - 0.5) * 2.0 * F_VARIATION;
    // Fine tips: paler, a little less saturated.
    vec3 tip = mix(col, vec3(dot(col, LUMA)), 0.2 * (1.0 - F_RICH * 0.85)) * 1.35; // a rich dye keeps its colour to the tip
    col = mix(col, tip, tc * tc * F_TIPS);
    // Past its outline the pile thins out gradually; the fringe takes over.
    // A tufted coat's outline is made of its edge hairs (the fringe), not of the shells' grain.
    float tufted = smoothstep(1.5, 4.0, F_THICK);
    float alpha = hit * 0.9 * (1.0 - smoothstep(-0.02 * tufted, F_LENGTH * mix(1.2, 0.8, tufted), past) * mix(0.75 * F_SOFTEDGE, 0.85, tufted));
    acc.rgb += (1.0 - acc.a) * col * alpha;
    acc.a += (1.0 - acc.a) * alpha;
    if (acc.a > 0.985) break;
  }
  return acc;
}

// The coat's small curled tufts, as light: overlapping locks laid along its flow, each shaded at
// its root, lit toward its tip, and curling one way or the other. Returns the light's factor.
float tuftLight(int axis, vec3 o, vec3 no) {
  vec2 m = chart(o, axis);
  vec2 g = normalize(chartDir(flowAt(o, no), axis) + vec2(1e-5, 0.0));
  float T = max(F_LOCKSIZE, 11.0 / uPxPerR);
  m += (vec2(noise(m * 23.0), noise(m * 23.0 + 5.0)) - 0.5) * T * 0.3;
  vec2 base = floor(m / T);
  float light = 0.8;                               // the gaps between locks
  float top = -1e9;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = base + vec2(float(x), float(y));
      float h = hash(c + 3.7);
      vec2 d = m / T - (c + 0.5 + (vec2(h, hash(c + 9.2)) - 0.5) * 0.9);
      float a = dot(d, g);                          // along the flow: the tip at 0, the root behind
      float b = dot(d, vec2(-g.y, g.x));
      b -= (h > 0.5 ? 0.55 : -0.55) * (a + 0.5) * (a + 0.5) * F_CURL * 1.6; // the curl
      float width = 0.42 * (1.0 - smoothstep(-0.2, 0.75, a) * 0.85); // full at its root, pointed at its tip
      float across = abs(b) / width;
      float mask = (1.0 - smoothstep(0.72, 1.0, across)) * smoothstep(-1.15, -0.75, a) * (1.0 - smoothstep(0.55, 0.8, a));
      // The lock lying on top is the one rooted furthest along the flow.
      float order = dot(c, g) + h * 0.5;
      if (mask > 0.02 && order > top) {
        top = order;
        float tone = mix(0.8, 1.42, smoothstep(-0.8, 0.6, a)) + (h - 0.5) * 0.16;
        tone *= mix(1.06, 0.74, across * across);    // rounded: lit along its spine, shaded at its sides
        light = mix(light, tone, mask);
      }
    }
  }
  return light;
}

// Guard hairs: a sparse layer of longer strands over the pile, each its own
// curved hair, combed along its flow and drawn into its lock, with a highlight
// along it (Kajiya-Kay, two lobes, nearly unshifted, as synthetic fibre has).
// shadow returns how much they shade the pile under them.
vec4 strands(int axis, vec3 o, vec3 no, vec3 nv, float fp, out float shadow) {
  vec2 m = chart(o, axis);
  vec2 gdir = normalize(chartDir(flowAt(o, no), axis) + vec2(1e-5, 0.0));
  float C = max(0.026 * sqrt(sqrt(F_THICK)), 5.0 / uPxPerR); // up to two strands rooted per cell; a coarse shag's a little sparser
  float L = F_LENGTH * F_GUARDLEN * mix(1.0, 0.25 + 0.6 * uFaceVelvet.y, fp); // its face's as long as its velvet
  float w = max(0.75 / uPxPerR, 0.0011 * F_THICK); // about a pixel wide, or yarn-thick for a shag
  vec2 cell0 = floor(m / C);
  int K = int(ceil(L / C));
  float s1 = max(F_LOCKSIZE, 12.0 / uPxPerR);
  vec2 lw = (vec2(noise(m * 4.0 + 1.7), noise(m * 4.0 + 8.3)) - 0.5) * s1 * 1.5;
  vec2 lock = tuftCentre(m + lw, s1) - lw;
  vec2 tipAt = lock + gdir * L * 0.9;
  float crest = 1.0 - smoothstep(0.15, 0.7, length(m - lock) / s1);
  vec3 h = normalize(gKey + vec3(0.0, 0.0, 1.0));
  vec3 hc = hairColor(fp);
  vec3 lit = scattered(hc, F_RICH * 0.3) * lightAt(nv);
  vec4 acc = vec4(0.0);
  shadow = 0.0;
  float spread = radians(F_SPREAD) * 2.0;
  for (int y = -4; y <= 4; y++) {
    if (abs(y) > K) continue;
    for (int x = -4; x <= 4; x++) {
      if (abs(x) > K) continue;
      vec2 cell = cell0 + vec2(float(x), float(y));
      // Strands grow along the flow, so only roots behind this point, within
      // a strand's length, can reach it.
      vec2 rc = (cell + 0.5) * C - m;
      float along = dot(rc, gdir);
      if (along > C * 1.2 || along < -L * 1.6 - C * 1.2 || abs(dot(rc, vec2(-gdir.y, gdir.x))) > L * 0.8 + C) continue;
      for (int e = 0; e < 2; e++) {
        float h1 = hash(cell * 1.31 + 2.1 + float(e) * 17.3);
        if (hash(cell + 9.9 + float(e) * 4.4) > F_GUARD) continue; // a sparse layer
        float h2 = hash(cell + 7.7 + float(e) * 11.1);
        float h3 = hash(cell + 3.3 + float(e) * 5.9);
        float h4 = hash(cell + 5.5 + float(e) * 2.3);
        vec2 root = (cell + vec2(h1, h2)) * C;
        float ang = (h3 - 0.5) * spread;
        vec2 own = vec2(gdir.x * cos(ang) - gdir.y * sin(ang), gdir.x * sin(ang) + gdir.y * cos(ang));
        vec2 dir = normalize(mix(own, normalize(tipAt - root + vec2(1e-5, 0.0)), F_LOCKS * 0.6 * (1.0 - fp)));
        vec2 side = vec2(-dir.y, dir.x);
        float len = L * (0.6 + 0.8 * h4);
        // A plush's strands grow in small tufts: each gathers toward its tuft's tip and hooks the
        // same way, so the tuft curls as one.
        float T = max(F_LOCKSIZE * 0.75, 9.0 / uPxPerR);
        vec2 tid = floor(root / T + vec2(0.0, 0.5 * mod(floor(root.x / T), 2.0)));
        float th = hash(tid + 41.7);
        vec2 tt = (tid + vec2(0.5, 0.5 - 0.5 * mod(tid.x, 2.0)) + (vec2(th, hash(tid + 13.1)) - 0.5) * 0.6) * T;
        float tufting = F_CURL * F_LOCKS * (1.0 - 0.6 * fp);
        dir = normalize(mix(dir, normalize(tt + gdir * len * 0.7 - root + vec2(1e-5, 0.0)), min(1.0, tufting * 1.8)));
        side = vec2(-dir.y, dir.x);
        float hook = tufting * len * 0.55 * (th > 0.5 ? 1.0 : -1.0);
        float bend = (h1 - 0.5) * F_WAVE * 2.5 / len;
        float u = clamp(dot(m - root, dir), 0.0, len);
        // A shag's strands kink and curl along their length, each its own way.
        float cf = 6.2831853 * (0.45 + h2 * 0.4) / len;
        float ca = F_CURL * len * 0.16 * (h4 > 0.5 ? 1.0 : -1.0);
        float cph = h3 * 6.2831853;
        float wob = ca * (sin(u * cf + cph) - sin(cph));
        float un = u / len;
        vec2 c = root + dir * u + side * (u * u * bend + wob + hook * un * un * un);
        float taper = max(1.0 - u / len, 0.0);
        float wr = w * (0.7 + 0.8 * taper);
        float across = length(m - c) / wr;     // 0 on its axis, 1 at its edge
        float a = 1.0 - smoothstep(0.35 * w / wr, 1.0, across);
        a *= smoothstep(0.0, 0.3, u / len) * pow(taper, 0.6); // root buried in the pile, tip fine
        if (a <= 0.0) continue;
        shadow = max(shadow, a * 0.5 * F_DEPTH * (1.0 - fp));
        // The strand's direction as seen, for its highlight.
        vec3 tg = normalize(uRot * unchart(dir + side * (2.0 * u * bend + ca * cf * cos(u * cf + cph) + 3.0 * hook * un * un / len), axis) + vec3(1e-5));
        tg = normalize(tg - nv * dot(tg, nv) + vec3(1e-5));
        float th1 = dot(normalize(tg - nv * 0.03), h);
        float th2 = dot(normalize(tg + nv * 0.1), h);
        float spec1 = pow(sqrt(max(1.0 - th1 * th1, 0.0)), 70.0);
        float spec2 = pow(sqrt(max(1.0 - th2 * th2, 0.0)), 18.0);
        // Guard hairs stand proud of the pile: lit more fully, paler toward the tip.
        vec3 col = lit * 1.15 * (1.0 + (h2 - 0.5) * 2.0 * F_VARIATION) * mix(1.0 - 0.4 * F_LOCKSHADE * (1.0 - fp), 1.0 + 0.4 * F_LOCKSHADE * (1.0 - fp), crest);
        // A thick strand is a round thread: lit along its middle, falling into shade at its sides.
        col *= mix(1.0, mix(1.18, 0.55, across * across), smoothstep(1.5, 5.0, F_THICK) * (1.0 - 0.85 * fp)); // the face's soft fur, barely
        col = mix(col, mix(col, vec3(dot(col, LUMA)), 0.25 * (1.0 - F_RICH * 0.85)) * 1.45, (1.0 - taper * 0.6) * F_TIPS);
        // Each tuft a shade of its own, so they read apart.
        col *= 1.0 + (th - 0.5) * 0.2 * tufting;
        col += F_SHINE * (gKeyCol * 0.6 * spec1 + hc * gKeyCol * 0.8 * spec2) * (1.0 - fp * 0.6);
        a *= mix(0.85, 0.15 + 0.25 * uFaceVelvet.y, fp);
        acc.rgb += (1.0 - acc.a) * col * a;
        acc.a += (1.0 - acc.a) * a;
      }
    }
  }
  return acc;
}

// How much of a mitten's drawing shows at a surface point: none where the surface is still the ball's
// (the body underneath has that already), all of it once it has risen off the ball, so hair runs
// into hair and there is no join to see. The line wanders, so it is never a clean gradient.
float risen(vec3 o, vec2 q) {
  // (And only near a mitten: the rest of the ball's outline in this drawing belongs to the body.)
  return smoothstep(0.012, 0.075, ball(o) + (noise(q * 34.0) - 0.5) * 0.02) * smoothstep(0.16, 0.08, swellings(o));
}

// Its silhouette's hair, drawn as strands on screen, in slots round it so each
// keeps its place: a dense fringe rooted inside the pile and combed out past
// the outline, and sparse long strays. Together with the thinning pile this
// is the soft edge. d: distance past the silhouette, in R (negative inside).
vec4 fringe(vec2 p, float d, vec2 outward, vec3 lit) {
  vec4 acc = vec4(0.0);
  float reach = F_LENGTH * F_GUARDLEN * 2.2;
  if (d < -F_LENGTH * 0.8 - 0.02 || d > reach + 0.02) return acc;
  vec2 ps = p - outward * d;                  // the nearest point of the silhouette
  // Slots run round whatever it grows on: its body, or the nearer mitten.
  vec2 hub = uHands > 0.5 ? (distance(p, HAND_L) < distance(p, HAND_R) ? HAND_L : HAND_R) : vec2(0.0);
  float rs = max(length(ps - hub), uHands > 0.5 ? 0.08 : 0.2);
  vec2 tang = vec2(-outward.y, outward.x);
  float theta = atan(p.y - hub.y, p.x - hub.x);
  float w = max(0.75 / uPxPerR, 0.0011 * F_THICK); // a shag's edge strands are as thick as its coat's
  float spread = radians(F_SPREAD) * 2.0 + 0.3;
  for (int pass = 0; pass < 2; pass++) {
    bool dense = pass == 0;
    float SLOTS = floor((dense ? 2600.0 : 1100.0) / sqrt(F_THICK)); // fewer, if thicker
    float keep = dense ? clamp(max(0.2 + 0.7 * F_SOFTEDGE, 0.8 * smoothstep(1.5, 4.0, F_THICK)), 0.0, 0.92) : F_STRAYS * 0.8;
    if (keep <= 0.0) continue;
    float dTheta = 6.2831853 / SLOTS;
    float slot = theta / dTheta;
    float k0 = floor(slot);
    for (int j = -18; j <= 18; j++) {
      float k = k0 + float(j);
      float id = mod(k, SLOTS) + (dense ? 0.0 : 5000.0);
      if (hash(vec2(id, 6.6)) > keep) continue;
      float h1 = hash(vec2(id, 1.7));
      float h2 = hash(vec2(id, 8.3));
      float h3 = hash(vec2(id, 4.1));
      float len = dense ? F_LENGTH * (0.7 + 0.7 * h2) * (1.0 + 0.6 * F_SOFTEDGE) : F_LENGTH * F_GUARDLEN * (0.8 + 1.2 * h2);
      float inset = dense ? F_LENGTH * (0.35 + 0.35 * h1) : 0.012;
      vec2 root = ps + tang * ((k + h1 - slot) * dTheta * rs) - outward * inset;
      // A tufted coat's outline hairs gather into points, tuft by tuft.
      float gather = F_CURL * F_LOCKS;
      float ta = max(F_LOCKSIZE, 11.0 / uPxPerR) / rs;            // one tuft's share of the outline
      float rootA = atan(root.y - hub.y, root.x - hub.x);
      float tn = floor(rootA / ta);
      float toTip = ((tn + 0.5) * ta - rootA) * rs;
      float th = hash(vec2(tn, 29.0));
      float tilt = (h3 - 0.5) * spread;
      vec2 dir = outward * cos(tilt) + tang * sin(tilt);
      len *= mix(1.0, 0.65 + 0.8 * th, gather);
      dir = normalize(dir + tang * clamp(toTip / max(len, 1e-4), -0.8, 0.8) * min(1.0, gather * 1.8));
      float u = clamp(dot(p - root, dir), 0.0, len);
      float cf = 6.2831853 * (1.1 + h2 * 0.9) / len;
      float wob = F_CURL * len * 0.14 * (sin(u * cf + h3 * 6.2831853) - sin(h3 * 6.2831853));
      vec2 c = root + dir * u + tang * ((u * u / len) * (h1 - 0.5) * (0.3 + F_WAVE) + wob);
      float taper = max(1.0 - u / len, 0.0);
      float a = (1.0 - smoothstep(w * 0.35, w * (dense ? 1.2 : 1.0), length(p - c))) * pow(taper, 0.7);
      a *= dense ? mix(0.6, 0.95, smoothstep(1.5, 4.0, F_THICK)) * smoothstep(0.0, 0.25, u / len) : 0.5;
      if (a <= 0.0) continue;
      vec3 col = lit * (0.95 + 0.35 * (1.0 - taper)) * (1.0 + (h2 - 0.5) * 2.0 * F_VARIATION);
      acc.rgb += (1.0 - acc.a) * col * a;
      acc.a += (1.0 - acc.a) * a;
    }
  }
  return acc;
}

vec3 neutralTone(vec3 color) {
  // Khronos PBR Neutral: colours in the 0.08..0.8 range come through unchanged.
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
  c *= F_EXPOSURE;
  c = F_FILMIC > 0.5 ? neutralTone(c) : clamp(c, 0.0, 1.0);
  return mix(12.92 * c, 1.055 * pow(max(c, vec3(0.0)), vec3(1.0 / 2.4)) - 0.055, step(0.0031308, c));
}

void main() {
  vec2 p = pixel();
  vec4 g = texelFetch(uG, ivec2(gl_FragCoord.xy), 0);
  bool on = g.w > 0.0;
  // Antialiasing: pixels just off the silhouette are partly covered.
  float cover = on ? 1.0 : clamp(1.0 + g.w * uPxPerR, 0.0, 1.0);
  if (uFur == 0 && cover <= 0.0) { outColor = vec4(0.0); return; }
  float shown = uHands > 0.5 ? risen(g.xyz, p) : 1.0;
  if (shown <= 0.0) { outColor = vec4(0.0); return; }
  float reach = F_LENGTH * F_GUARDLEN * 2.4 + 0.08 * F_SOFTEDGE;
  if (uFur == 1 && !on && -g.w > reach) { outColor = vec4(0.0); return; }

  vec3 no = bodyNormal(g.xyz);       // in the body's coordinates
  vec3 n = normalize(uRot * no);     // as seen

  if (uFur == 0) {
    outColor = vec4(smoothShade(n, p) * cover, cover) * shown; // premultiplied
    return;
  }

  setupRig();
  // The headset: the fur under and round it is pressed flat and shaded, and gives way where it is in front.
  float hsShade = 1.0;
  float hsOver = 0.0;
  if (uHs > 0.5) {
    vec3 root = uRot * g.xyz;
    // Past the outline the fur grows from the silhouette, which lies across the middle (where a ray
    // slips past a cup, the closest point it passed can be far in front: not where its fur is).
    if (!on) root = vec3(p, 0.0);
    float dh = hsDist(root);
    gPress = mix(0.62, 1.0, smoothstep(0.0, 0.1, dh));
    // Round the cups the shag is tucked in under their housings, lying close: they sit in front of
    // it, its tufts closing round their edges, as in the reference.
    gPress = min(gPress, mix(0.7, 1.0, smoothstep(0.0, 0.2, hsCupsDist(root))));
    float near = smoothstep(-0.03, 0.18, dh);
    hsShade = mix(0.72, 1.0, near) * mix(0.8, 1.0, hsShadow(root + n * 0.03, gKey));
    // Where the shag is tucked under a cup its wall faces the cup, not the light: lift it, so it reads
    // as fur in the cup's soft shade, not a dark gap.
    hsShade = max(hsShade, 0.9 - 0.9 * smoothstep(0.03, 0.12, hsCupsDist(root)) + 0.0);
    vec2 hf = hsFront(p);
    float zr = root.z;
    hsOver = hf.y * smoothstep(zr - 0.006, zr + 0.006, hf.x);
    gHsZ = hf.y > 0.5 ? hf.x : -9.0;
  }
  vec2 outward = normalize(n.xy + 1e-6);
  // Hairs stand out of the surface and lie down along its flow. Seen head-on
  // they read as fine strands; toward the silhouette they comb outward into
  // the fringe.
  float edge = on ? 1.0 - smoothstep(0.05, 0.6, n.z) : 1.0;
  vec2 m = chart(g.xyz, 2);
  vec2 lean = (vec2(noise(m * 9.0 + 3.0), noise(m * 9.0 + 9.0)) - 0.5) * (0.1 + radians(F_SPREAD) * 0.8);
  vec2 flow = (uRot * flowAt(g.xyz, no)).xy;
  float lie = mix(0.35, 0.95, smoothstep(0.025, 0.11, F_LENGTH));
  float fpHere = facePatchAt(p, g.xyz);
  vec2 comb = mix(n.xy * (1.0 - lie * 0.45) + flow * lie, outward * 1.35 * (1.0 + 0.9 * F_SOFTEDGE), edge) + lean;
  comb *= mix(1.0, uFaceVelvet.y, fpHere); // its face's velvet is short
  comb *= mix(0.7, 1.0, gPress);            // pressed hairs lie down
  // Past the silhouette, light the fringe as the edge it grows from.
  // Light scatters through the thin fibres at its edge, so the edge doesn't
  // fall into darkness the way a smooth ball's would.
  vec3 nl = normalize(mix(n, vec3(n.xy * 0.6, 0.8), edge * 0.55));

  // Lay hairs out along the axis the surface faces most; where two are close,
  // blend both, so there is no seam.
  vec3 w = pow(abs(no), vec3(12.0));
  w /= w.x + w.y + w.z;
  int a1 = w.z >= w.x && w.z >= w.y ? 2 : (w.x >= w.y ? 0 : 1);
  float w1 = a1 == 0 ? w.x : (a1 == 1 ? w.y : w.z);
  int a2 = a1 == 0 ? (w.y >= w.z ? 1 : 2) : (a1 == 1 ? (w.x >= w.z ? 0 : 2) : (w.x >= w.y ? 0 : 1));
  float w2 = a2 == 0 ? w.x : (a2 == 1 ? w.y : w.z);
  float k12 = w1 / (w1 + w2);
  float past = on ? -0.5 * n.z * n.z : -g.w;  // distance past the silhouette, in R (inside: an estimate)
  vec4 acc = pile(a1, p, g.xyz, nl, comb, edge, past);
  if (w1 < 0.95) acc = mix(pile(a2, p, g.xyz, nl, comb, edge, past), acc, k12);

  // Under the pile: the dense base, deep like the roots.
  vec3 hcHere = hairColor(fpHere);
  if (cover > 0.0 && acc.a < 1.0) {
    vec3 base = scattered(hcHere, F_RICH * 0.9 * mix(1.0, 0.3, fpHere)) * lightAt(nl) * (1.0 - F_DEPTH * 0.55 * (1.0 - fpHere));
    float under = cover * (1.0 - hsOver);
    acc.rgb += (1.0 - acc.a) * base * under;
    acc.a += (1.0 - acc.a) * under;
  }

  // The pile's soft fabric sheen, and light from behind glowing through the
  // thin fibres at its edge (the TT lobe of hair shading).
  float rimG = pow(1.0 - clamp(nl.z, 0.0, 1.0), 2.0);
  float toward = 0.55 + 0.45 * dot(outward, gBackDir);
  vec3 through = pow(max(hcHere, vec3(1e-4)), vec3(0.6)) * gBackCol * rimG * toward;
  vec3 sheenCol = mix(hcHere, vec3(1.0), 0.35) * gKeyCol * sheen(nl, gKey) * F_SHEEN * 0.55;
  acc.rgb += (sheenCol + through * 0.9) * acc.a;
  // Studio: the room on the coat's grazing edges.
  if (uLit > 0.0 && on) acc.rgb += uLit * studioLight(MAT_FUR, nl, uRot * g.xyz, hcHere, gKey, 1.0, 1.0, 0.25, true) * acc.a;

  // Guard hairs over the pile, where they are big enough to read as hairs.
  float detail = smoothstep(70.0, 200.0, uPxPerR);
  if (on && detail > 0.0 && F_GUARD > 0.0) {
    float sh;
    vec4 top = strands(a1, g.xyz, no, n, fpHere, sh);
    if (w1 < 0.8) {
      float sh2;
      vec4 top2 = strands(a2, g.xyz, no, n, fpHere, sh2);
      top = mix(top2, top, k12);
      sh = mix(sh2, sh, k12);
    }
    top *= gPress * (1.0 - hsOver);
    acc.rgb *= 1.0 - sh * detail * gPress;
    top.rgb += through * 0.6 * top.a;
    acc = top * detail + acc * (1.0 - top.a * detail);
  }

  // Tufted coats (curl and locks together): the locks' own light and shade, where big enough to see.
  float tufted = F_CURL * F_LOCKS * (1.0 - 0.3 * fpHere) * smoothstep(60.0, 130.0, uPxPerR);
  if (tufted > 0.0) {
    float tl = tuftLight(a1, g.xyz, no);
    if (w1 < 0.95) tl = mix(tuftLight(a2, g.xyz, no), tl, k12);
    // Its coat's own speckle would drown the locks, on a deep colour most: even it out under them,
    // and let their light and shade carry further there than on the pale face.
    float deep = (1.0 - fpHere) * min(1.0, tufted * 2.6);
    if (fpHere > 0.5) tl = 1.0 + (tl - 1.0) * 0.65; // pale fur's locks, a little softer
    vec3 even = scattered(hcHere, F_RICH * 0.15) * lightAt(nl) * 1.12;
    acc.rgb = mix(acc.rgb, even * acc.a, 0.6 * deep);
    acc.rgb *= mix(1.0, pow(tl, 1.0 + 0.5 * deep) * (1.0 + 0.1 * deep), min(1.0, tufted * 2.6));
  }

  // The fringe, strays and a soft glow past its outline.
  vec3 edgeLit = scattered(hcHere, F_RICH * 0.2) * lightAt(nl) + through * 1.2;
  if (!on || n.z < 0.45) {
    vec4 fly = fringe(p, past, outward, edgeLit) * smoothstep(60.0, 180.0, uPxPerR) * (1.0 - hsOver) * gPress;
    acc = fly + acc * (1.0 - fly.a);
  }
  if (!on && F_SOFTEDGE > 0.0) {
    float halo = F_SOFTEDGE * 0.45 * exp(-max(past, 0.0) / (0.02 + 0.05 * F_SOFTEDGE));
    acc += vec4(edgeLit * halo, halo) * (1.0 - acc.a) * (1.0 - hsOver);
  }
  acc.rgb *= hsShade;
  // The 3D head's muzzle is a raised, fluffy cushion: its middle catches a little more light.
  if (uFace3D == 1 && uHasFace == 1 && on)
    acc.rgb *= 1.0 + 0.08 * fpHere * (1.0 - smoothstep(0.0, 0.95, length((g.xy - uFace.xy) / uFace.zw)));

  // Linear light in, display out.
  // The body falls into shade toward its underside, and whatever grows from it with it.
  acc.rgb *= mix(1.0, 0.76, smoothstep(0.05, 1.05, p.y));
  if (acc.a > 0.0) acc.rgb = toDisplay(acc.rgb / acc.a) * acc.a;
  outColor = acc * shown; // premultiplied
}`;

const UNIFORMS = [
  "uExtent", "uPxPerR", "uRot", "uHands",
  "uG", "uSize", "uColor", "uTinted", "uFur", "uF", "uHasFace", "uFace", "uFaceColor", "uFaceVelvet", "uFace3D", "uHs", "uHsRot", "uHsFit",
];

/** Starts building the body's programs in the background, so the first drawing does not wait on the driver. */
export function warmSolidBody(): void {
  warmPrograms("body", GBUF, SHADE, UNIFORMS);
}

/**
 * The turn that carries its front, (0, 0, 1), to where its face is: sin(yaw)
 * across, sin(pitch) down, as the original bot slides the face. Column-major.
 */
function turn(yaw: number, pitch: number): Float32Array {
  const fx = Math.sin(yaw);
  const fy = Math.sin(pitch);
  const s = Math.hypot(fx, fy);
  if (s < 1e-6) return new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const c = Math.sqrt(Math.max(0, 1 - s * s));
  // Rodrigues, about (0, 0, 1) × front.
  const kx = -fy / s;
  const ky = fx / s;
  const v = 1 - c;
  const r = [
    [c + kx * kx * v, kx * ky * v, ky * s],
    [kx * ky * v, c + ky * ky * v, -kx * s],
    [-ky * s, kx * s, c],
  ];
  return new Float32Array([r[0][0], r[1][0], r[2][0], r[0][1], r[1][1], r[2][1], r[0][2], r[1][2], r[2][2]]);
}

/**
 * Whether its solid body can be drawn here: null without WebGL2; false on a
 * software renderer, where it should be drawn once, facing forward; true
 * where it can be redrawn as it turns.
 */
export function solidBodyLive(): boolean | null {
  const g = glCore();
  return g ? g.live : null;
}

/** The drawing's resolution for `pxPerR`, in steps, so a breathing mascot reuses one drawing. */
export function solidPxPerR(pxPerR: number): number {
  // Resolution is what gives way when frames run slow (see gpuQuality).
  pxPerR *= gpuQuality();
  const step = pxPerR < 64 ? 8 : 24;
  return Math.min(MAX_PX_PER_R, Math.max(8, Math.round(pxPerR / step) * step));
}

export interface SolidLook {
  fur: boolean;
  /** Its colour as RGB, or null for its own white. */
  color: [number, number, number] | null;
  /**
   * With fur, its face plate is a patch of pale fur instead: its centre and
   * radii as seen, in R. Null for none.
   */
  face?: [number, number, number, number] | null;
  /** The patch's edge softness, pile against the coat's, and how much body colour it takes. */
  faceVelvet?: [number, number, number];
  /** The patch is on the body itself (face given in its own x and y), turning with it: the 3D head. */
  face3d?: boolean;
  /** The headset it wears, turned as it is drawn (headset-gl's headsetTurn): its fur presses, shades and gives way round it. */
  headset?: { turn: readonly number[]; fit: HeadsetFitGl } | null;
  /** The coat's settings in slot order (fur-style's furVector); the Silky preset if missing. */
  params?: number[] | null;
}

/** sRGB 0..1 to linear light. */
function linear(v: number): number {
  return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
}

/** Original white, as fur: a warm off-white plush. */
const NATURAL_FUR: [number, number, number] = [246, 243, 238];

/**
 * Draws its body into `target` (resized to fit), turned by `yaw` and `pitch`
 * (radians, as the original bot turns its face), at `pxPerR` device pixels per R
 * (see solidPxPerR). The drawing covers ±BODY_EXTENT R. False if it can't.
 */
export function drawSolidBody(
  target: HTMLCanvasElement,
  look: SolidLook,
  yaw: number,
  pitch: number,
  pxPerR: number,
  rot?: readonly number[],
): boolean {
  return draw(target, look, yaw, pitch, pxPerR, 0, rot);
}

/**
 * Draws only its two mittens (the notes emote) into `target`, in the same frame and coat as its
 * body, never turned: they stay where they hold the pad. A plain drawing to keep and lay over the
 * body, so writing never has to redraw the fur. False if it can't.
 */
export function drawSolidHands(target: HTMLCanvasElement, look: SolidLook, pxPerR: number): boolean {
  // The same coat, shorter at the edge.
  const params = (look.params && look.params.length === FUR_SLOTS ? look.params : furVector("silky", {})).slice();
  // No strays or long guard hairs: past their outline they would stand off them as a halo.
  params[FUR_PARAM_KEYS.indexOf("length")] *= 0.7;
  params[FUR_PARAM_KEYS.indexOf("guardLength")] *= 0.45;
  params[FUR_PARAM_KEYS.indexOf("strays")] = 0;
  params[FUR_PARAM_KEYS.indexOf("softEdge")] *= 0.15;
  params[FUR_PARAM_KEYS.indexOf("guard")] *= 0.6;
  return draw(target, { ...look, face: null, params, headset: null }, 0, 0, pxPerR, 1);
}

/**
 * `rot`, if given, is the body's whole turn (row-major, body to view: gl-core's headMatrix), for
 * the 3D head; otherwise it turns as the original bot slides its face.
 */
function draw(target: HTMLCanvasElement, look: SolidLook, yaw: number, pitch: number, pxPerR: number, hands: number, rot3?: readonly number[]): boolean {
  const g = glCore();
  if (!g) return false;
  const programs = solidPrograms(g, "body", GBUF, SHADE, UNIFORMS);
  if (!programs) return false;
  const { gl } = g;
  const size = Math.round(2 * BODY_EXTENT * pxPerR);
  const rot = rot3
    ? new Float32Array([rot3[0], rot3[3], rot3[6], rot3[1], rot3[4], rot3[7], rot3[2], rot3[5], rot3[8]])
    : turn(yaw, pitch);
  return renderSolid(
    g,
    programs,
    target,
    size,
    size,
    (p) => {
      gl.uniform1f(p.u.uExtent, BODY_EXTENT);
      gl.uniform1f(p.u.uPxPerR, pxPerR);
      gl.uniformMatrix3fv(p.u.uRot, false, rot);
      gl.uniform1f(p.u.uHands, hands);
      gl.uniform1f(p.u.uHs, look.headset ? 1 : 0);
      if (look.headset) headsetUniforms(gl, p, look.headset.turn, look.headset.fit);
    },
    (p) => {
      gl.uniform1f(p.u.uSize, size);
      const c = look.color ?? (look.fur ? NATURAL_FUR : [255, 255, 255]);
      // Fur is lit in linear light; smooth bodies keep the 2D body's sRGB maths.
      const put = (v: number) => (look.fur ? linear(v / 255) : v / 255);
      gl.uniform3f(p.u.uColor, put(c[0]), put(c[1]), put(c[2]));
      gl.uniform1i(p.u.uTinted, look.color ? 1 : 0);
      gl.uniform1i(p.u.uFur, look.fur ? 1 : 0);
      const params = look.params && look.params.length === FUR_SLOTS ? look.params : furVector("silky", {});
      gl.uniform1fv(p.u.uF, new Float32Array(params));
      const face = look.fur ? look.face : null;
      gl.uniform1i(p.u.uHasFace, face ? 1 : 0);
      gl.uniform1i(p.u.uFace3D, look.face3d ? 1 : 0);
      if (face) gl.uniform4f(p.u.uFace, face[0], face[1], face[2], face[3]);
      // Cream, with a breath of its colour.
      const [soft, velvet, tint] = look.faceVelvet ?? [0.5, 0.55, 0.1];
      gl.uniform2f(p.u.uFaceVelvet, soft, velvet);
      const fc = [218, 200, 202].map((v, i) => v + (c[i] - v) * tint);
      gl.uniform3f(p.u.uFaceColor, put(fc[0]), put(fc[1]), put(fc[2]));
    },
  );
}
