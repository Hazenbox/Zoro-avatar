/**
 * What the 3D classic head wears, other than its headset (headset-gl), built
 * as small 3D models and ray-marched on the shared context (gl-core): the
 * visor, the goggles and the knitted scarf. The same designs as the classic
 * head's 2D ones (addons), now solid, so they turn with it to any angle.
 *
 * - Visor: one sweep of smoked glass across both eyes, a shell standing just
 *   proud of the fur, with no strap. Its eyes
 *   glow through: the shader reads them from the face drawing (face-gl's).
 * - Goggles: clear blue-grey glass in a glossy white frame, with a cut-out
 *   for the bridge of the nose, with no strap. The glass is see-through, so the
 *   eyes under it, and every expression, still read.
 * - Scarf: two slim knitted wraps round the lower half of the ball, every
 *   stitch a V of two strands raised in the surface, and a tail hanging from
 *   a knot at the front right, swinging as it moves, with a fringe.
 *
 * Like the headset it comes in two layers, `back` (what the head hides, to go
 * under the body) and `front` (the rest, over the face).
 */

import { SDF_LIB } from "./gl-lib";
import { glCore, headTurn, renderSolid, solidPrograms, type GlProgram } from "./gl-core";

const FIELD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
${SDF_LIB}

uniform vec4 uRect;      // the drawing covers x uRect.x..z, y uRect.y..w, in R
uniform float uPxPerR;
uniform mat3 uRotFace;   // the face's frame -> the view: the head's turn and the face's roll
uniform mat3 uRotBody;   // the scarf's frame -> the view: a share of the turn
uniform vec4 uWear;      // visor, goggles, scarf: 1 when worn
uniform vec4 uTail;      // the tail's swing (radians), bend, length (R), the fringe's trail

vec2 pixel() {
  return vec2(mix(uRect.x, uRect.z, vUv.x), mix(uRect.w, uRect.y, vUv.y));
}

const vec3 BALL = vec3(1.03, 1.0, 1.0);
const float M_VISOR = 1.0;
const float M_FRAME = 3.0;
const float M_GLASS = 4.0;
const float M_WOOL = 5.0;
const float M_SEAL = 6.0;

float hash2(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }

float sdRoundBox2(vec2 p, vec2 b, float r) {
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}
float sdRoundBox3(vec3 p, vec3 b, float r) {
  vec3 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r;
}
// How far out a point is, in the ball's radii (it is a touch wider than tall).
float radial(vec3 p) { return length(p / BALL); }

// ── Visor ───────────────────────────────────────────────────────────────────
// Its outline as seen straight on (u across, v down, R), as the 2D visor's: a pill across both
// eyes, lifting a little toward the middle, centred on the eye line.
const float EYE_Y = -0.21;
float visorOutline(vec2 q) {
  q.y += 0.17 + 0.04 * (1.0 - min(1.0, q.x * q.x / 0.49));
  return sdRoundBox2(q, vec2(0.74, 0.245), 0.23);
}
float visor(vec3 p) {
  float d = smax(abs(radial(p) - 1.085) - 0.026, visorOutline(p.xy), 0.02);
  return smax(d, 0.15 - p.z, 0.03);
}

// ── Goggles ─────────────────────────────────────────────────────────────────
// One big, soft ski goggle: a tall, softly squared lens centred on the eye line, with an arch cut
// for the nose.
float squircle(vec2 q, float W, float H, float n) {
  vec2 v = vec2(abs(q.x) / W, abs(q.y) / H);
  return (pow(pow(v.x, n) + pow(v.y, n), 1.0 / n) - 1.0) * min(W, H);
}
float goggleOutline(vec2 q, float inset) {
  vec2 c = vec2(q.x, q.y - EYE_Y);
  float d = squircle(c, 0.76 - inset, 0.35 - inset, 3.6);
  float nose = length(vec2(c.x, (c.y - 0.43) * 1.1)) - (0.17 + inset);
  return smax(d, -nose, 0.08);
}
float frame(vec3 p) {
  float ring = max(goggleOutline(p.xy, 0.0), -goggleOutline(p.xy, 0.042));
  float d = smax(abs(radial(p) - 1.092) - 0.028, ring, 0.018);
  return smax(d, 0.1 - p.z, 0.03);
}
// The soft foam seal under the frame, resting on the fur.
float seal(vec3 p) {
  float ring = max(goggleOutline(p.xy, -0.022), -goggleOutline(p.xy, 0.05));
  float d = smax(abs(radial(p) - 1.058) - 0.018, ring, 0.014);
  return smax(d, 0.1 - p.z, 0.03);
}
float glass(vec3 p) {
  float d = max(abs(radial(p) - 1.095) - 0.007, goggleOutline(p.xy, 0.03));
  return max(d, 0.1 - p.z);
}

// ── Scarf ───────────────────────────────────────────────────────────────────
// A knitted surface's relief at (u, v) in stitches: each stitch a V of two plump strands.
float knit(vec2 uv) {
  vec2 c = vec2(fract(uv.x) - 0.5, fract(uv.y));
  // Each leg a soft, rounded loop of yarn: high along its middle, falling away smoothly to either side
  // and toward the ends of the stitch, so neighbouring stitches meet in a gentle valley, not a crease.
  float off = (abs(c.x) - 0.22 * (1.0 - c.y) - 0.1) / 0.13;
  float leg = exp(-off * off);
  return leg * sqrt(max(sin(3.14159 * c.y), 0.0));
}
// The wraps' plane is tipped forward, so they dip at the front, as a scarf sits; in that frame:
const float TIP = 0.18;
vec3 tipped(vec3 p) {
  float c = cos(TIP), s = sin(TIP);
  return vec3(p.x, c * p.y - s * p.z, s * p.y + c * p.z);
}
vec3 untipped(vec3 q) {
  float c = cos(TIP), s = sin(TIP);
  return vec3(q.x, c * q.y + s * q.z, -s * q.y + c * q.z);
}
// One wrap: a plump tube round the ball at height y0, pressed into its fur, with chunky stitches:
// columns round the ball, rows round the tube.
float wrap(vec3 p, float y0, float minor, float twist) {
  vec3 q = tipped(p);
  float major = sqrt(max(0.0, 1.0 - y0 * y0)) * 0.955 + minor * 0.28;
  vec2 t = vec2(length(q.xz / vec2(1.03, 1.0)) - major, (q.y - y0) * 0.92);
  float d = length(t) - minor;
  float around = atan(q.x, q.z) / 6.28318 * 46.0 + twist;
  float across = atan(t.y, t.x) / 6.28318 * 11.0;
  // Soft folds, as knit bunches when it is wound.
  d += 0.012 * sin(atan(q.x, q.z) * 5.0 + twist * 7.0 + q.y * 9.0) + 0.007 * sin(atan(q.x, q.z) * 11.0 - twist * 3.0);
  return d - 0.011 * knit(vec2(around, across));
}
// The tail, from a knot on the front right of the upper wrap: a soft knitted strip hanging down,
// swinging about its top, with a fringe of strands at its end.
float tail(vec3 p) {
  vec3 k = untipped(vec3(sin(0.42) * 0.83, 0.65, cos(0.42) * 0.83 + 0.06));
  vec3 q = p - k;
  float sw = uTail.x;
  q.xy = vec2(cos(sw) * q.x + sin(sw) * q.y, -sin(sw) * q.x + cos(sw) * q.y);
  float L = uTail.z;
  float f = clamp(q.y / L, 0.0, 1.0);
  q.x -= uTail.y * L * f * f * 0.55;
  q.z += 0.12 * f * f; // it falls back a little, along the ball's curve
  float w = mix(0.105, 0.098, f);
  float d = sdRoundBox3(q - vec3(0.0, L * 0.5, 0.0), vec3(w, L * 0.5, 0.028), 0.026);
  d -= 0.008 * knit(vec2(q.x / (2.0 * w) * 8.0 + 0.5, q.y / L * 15.0));
  // The fringe.
  for (int i = 0; i < 7; i++) {
    float x = -w * 0.84 + float(i) * w * 0.28;
    float tr = uTail.w * (0.6 + 0.4 * fract(float(i) * 0.37));
    d = min(d, sdCapsule(q, vec3(x, L - 0.01, 0.0), vec3(x + tr, L + 0.09 + 0.025 * fract(float(i) * 0.61), 0.0), 0.012));
  }
  // The knot it hangs from.
  d = smin(d, sdEll(p - k - vec3(0.0, 0.0, 0.02), vec3(0.085, 0.072, 0.06)) - 0.012 * knit(p.xy * 22.0), 0.03);
  return d;
}

vec2 pick(vec2 a, vec2 b) { return a.x < b.x ? a : b; }

vec2 scene(vec3 w) {
  vec2 r = vec2(1e3, 0.0);
  if (uWear.x + uWear.y > 0.0) {
    vec3 p = transpose(uRotFace) * w;
    if (uWear.x > 0.5) {
      r = pick(r, vec2(visor(p), M_VISOR));
    }
    if (uWear.y > 0.5) {
      r = pick(r, vec2(frame(p), M_FRAME));
      r = pick(r, vec2(seal(p), M_SEAL));
      r = pick(r, vec2(glass(p), M_GLASS));
    }
  }
  if (uWear.z > 0.5) {
    vec3 p = transpose(uRotBody) * w;
    float d = smin(wrap(p, 0.64, 0.088, 0.0), wrap(p, 0.78, 0.082, 0.5), 0.025);
    d = min(d, tail(p));
    r = pick(r, vec2(d, M_WOOL));
  }
  return r;
}

vec3 sceneNormal(vec3 p) {
  vec2 e = vec2(0.0015, 0.0);
  return normalize(vec3(
    scene(p + e.xyy).x - scene(p - e.xyy).x,
    scene(p + e.yxy).x - scene(p - e.yxy).x,
    scene(p + e.yyx).x - scene(p - e.yyx).x));
}
`;

const GBUF = `${FIELD}
void main() {
  vec2 p = pixel();
  float t = 0.0;
  float best = 1e9;
  vec3 bestP = vec3(0.0);
  float bestM = 0.0;
  bool hit = false;
  for (int i = 0; i < 160; i++) {
    vec3 o = vec3(p, 2.0 - t);
    vec2 s = scene(o);
    if (s.x < best) { best = s.x; bestP = o; bestM = s.y; }
    if (s.x < 0.0005) { hit = true; break; }
    t += max(s.x * 0.7, 0.001);
    if (t > 4.0) break;
  }
  outColor = hit ? vec4(bestP, bestM) : vec4(bestP, -max(best, 1e-4));
}`;

const SHADE = `${FIELD}
uniform sampler2D uG;
uniform float uLit;
uniform float uSide;     // 0: the parts the head hides, 1: the rest
uniform sampler2D uFaceTex;
uniform float uFaceExt;
uniform float uHasFace;

const vec3 KEY = normalize(vec3(0.40, -0.47, 0.66));
const vec3 VIEW = vec3(0.0, 0.0, 1.0);

float occlusion(vec3 p, vec3 n) {
  float o = 0.0;
  float w = 1.0;
  for (int i = 1; i <= 4; i++) {
    float h = 0.03 * float(i);
    o += (h - scene(p + n * h).x) * w;
    w *= 0.6;
  }
  return clamp(1.0 - o * 2.4, 0.0, 1.0);
}

vec3 srgb(vec3 c) { return c / 255.0; }

// A glossy surface's reflection of the room: a soft sky above, a dark floor, the key as a highlight.
vec3 room(vec3 n, float sharp) {
  vec3 r = reflect(-VIEW, n);
  vec3 env = mix(vec3(0.05, 0.05, 0.08), vec3(0.75, 0.8, 0.95), smoothstep(0.3, -0.6, r.y));
  return env + vec3(1.0, 0.97, 0.92) * pow(max(dot(r, KEY), 0.0), sharp) * 1.5;
}

// What it shows at a point: colour (premultiplied) and coverage.
vec4 shade(vec3 w, float m, bool full) {
  vec3 n = sceneNormal(w);
  float ao = full ? occlusion(w, n) : 1.0;
  float lit = clamp((dot(n, KEY) + 0.4) / 1.4, 0.0, 1.0);
  float fres = 0.04 + 0.96 * pow(1.0 - clamp(n.z, 0.0, 1.0), 5.0);
  if (m == M_WOOL) {
    // Heathered wool in a soft, dusty violet: matte, its fibres flecked lighter and darker, its
    // stitches shaded in their valleys, with the fuzz of yarn catching light at grazing angles.
    vec3 b = transpose(uRotBody) * w;
    vec2 uv = vec2(atan(b.x, b.z) * 46.0 / 6.28318, b.y * 34.0);
    float stitch = knit(uv);
    float fleck = hash2(floor(vec2(atan(b.x, b.z) * 190.0, b.y * 190.0))) - 0.5;
    float soft = clamp((dot(n, KEY) + 0.75) / 1.75, 0.0, 1.0);
    vec3 c = mix(srgb(vec3(82.0, 68.0, 128.0)), srgb(vec3(134.0, 116.0, 186.0)), smoothstep(0.15, 0.65, soft));
    c = mix(c, srgb(vec3(182.0, 168.0, 222.0)), smoothstep(0.65, 1.0, soft));
    c *= 0.9 + 0.16 * stitch + 0.13 * fleck;
    c += srgb(vec3(190.0, 180.0, 235.0)) * 0.28 * pow(1.0 - clamp(n.z, 0.0, 1.0), 2.0);
    return vec4(c * mix(0.62, 1.0, ao), 1.0);
  }
  if (m == M_FRAME) {
    // The headset's own matte, warm off-white.
    float soft = clamp((dot(n, KEY) + 0.55) / 1.55, 0.0, 1.0);
    vec3 c = mix(srgb(vec3(172.0, 166.0, 196.0)), srgb(vec3(250.0, 244.0, 248.0)), smoothstep(0.0, 1.0, soft));
    c = mix(c, room(n, 24.0), fres * 0.18);
    return vec4(c * mix(0.66, 1.0, ao), 1.0);
  }
  if (m == M_SEAL) {
    vec3 c = mix(srgb(vec3(58.0, 62.0, 88.0)), srgb(vec3(120.0, 126.0, 158.0)), lit);
    return vec4(c * mix(0.6, 1.0, ao), 1.0);
  }
  vec3 p = transpose(uRotFace) * w;
  if (m == M_VISOR) {
    // Smoked glass: dark, lighter toward the top, a breath of violet to cyan across it.
    vec3 c = mix(srgb(vec3(10.0, 11.0, 20.0)), srgb(vec3(44.0, 46.0, 72.0)), smoothstep(0.15, -0.25, p.y));
    c += mix(srgb(vec3(106.0, 74.0, 240.0)) * 0.22, srgb(vec3(96.0, 226.0, 255.0)) * 0.14, smoothstep(-0.6, 0.6, p.x));
    // Its eyes glow through it, from the face beneath.
    if (uHasFace > 0.5) {
      vec2 uv = p.xy / uFaceExt * 0.5 + 0.5;
      vec4 ink = texture(uFaceTex, uv);
      c += ink.rgb * 1.1;
    }
    c += room(n, 90.0) * (0.06 + 0.5 * fres);
    // The one accent: a thin cyan line along the lower edge.
    float e = visorOutline(p.xy);
    float lower = smoothstep(-0.05, 0.05, p.y - EYE_Y);
    c += srgb(vec3(96.0, 226.0, 255.0)) * 0.9 * (1.0 - smoothstep(0.004, 0.016, abs(e + 0.02))) * lower;
    return vec4(c, 1.0);
  }
  // Goggle glass: nearly clear, so the eyes read through it, with a cool tint toward the top and the
  // room's window across it in two soft slanting streaks.
  vec3 tint = srgb(vec3(132.0, 170.0, 220.0));
  float top = smoothstep(0.05, -0.45, p.y);
  float a = 0.07 + 0.16 * top + 0.55 * fres;
  vec3 c = tint * a * mix(0.75, 1.0, lit) + room(n, 120.0) * (0.015 + 0.45 * fres);
  float slant = p.x * 0.8 + p.y * 1.25;
  float streak = 0.3 * (1.0 - smoothstep(0.02, 0.09, abs(slant + 0.55))) + 0.16 * (1.0 - smoothstep(0.005, 0.035, abs(slant + 0.36)));
  c += vec3(streak);
  return vec4(c, clamp(a + streak + 0.2 * pow(max(dot(reflect(-VIEW, n), KEY), 0.0), 120.0), 0.0, 1.0));
}

bool hidden(vec3 p) {
  float r2 = dot(p.xy, p.xy);
  return (p.z < -0.02 && r2 < 1.25) || (r2 < 0.72 && p.z < sqrt(0.72 - r2));
}

void main() {
  vec4 g = texelFetch(uG, ivec2(gl_FragCoord.xy), 0);
  if (hidden(g.xyz) != (uSide < 0.5)) { outColor = vec4(0.0); return; }
  float m = g.w > 0.0 ? g.w : scene(g.xyz).y;
  // Wool's edge is fuzzy; everything else is clean.
  float soft = m == M_WOOL ? 0.35 : 1.0;
  float cover = g.w > 0.0 ? 1.0 : clamp(1.0 + g.w * uPxPerR * soft, 0.0, 1.0);
  if (cover <= 0.0) { outColor = vec4(0.0); return; }
  vec4 c = shade(g.xyz, m, g.w > 0.0);
  // Premultiplied: glass carries its own coverage.
  outColor = m == M_GLASS ? vec4(c.rgb, c.a) * cover : vec4(c.rgb * cover, cover);
}`;

const UNIFORMS = ["uRect", "uPxPerR", "uRotFace", "uRotBody", "uWear", "uTail", "uG", "uSide", "uFaceTex", "uFaceExt", "uHasFace"];

export interface WearPose {
  yaw: number;
  pitch: number;
  /** The whole head's lean in the picture, radians. */
  tilt: number;
  /** The face's own roll in its plane (its features' spin, when dizzy), radians. */
  roll: number;
  visor: boolean;
  goggles: boolean;
  scarf: boolean;
  /** The tail's swing, bend, length (R) and the fringe's trail. */
  tail: [number, number, number, number];
}

/** The area a drawing covers, in R: the face's things and the scarf with its hanging tail. */
export const WEAR_RECT: [number, number, number, number] = [-1.42, -1.3, 1.42, 1.62];

let tex: WebGLTexture | null = null;
let texFor: WebGL2RenderingContext | null = null;

const colMajor = (m: number[]) => new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);

/**
 * Draws what the 3D head wears into `back` and `front` (resized to fit), covering `rect` in R at
 * `pxPerR`. `face`, if given, is the face drawing (covering ±`faceExt` R of the ball's front) the
 * visor's glowing eyes are read from. False if it can't.
 */
export function drawWearSolid(
  back: HTMLCanvasElement,
  front: HTMLCanvasElement,
  pose: WearPose,
  rect: [number, number, number, number],
  pxPerR: number,
  face: HTMLCanvasElement | null,
  faceExt: number,
): boolean {
  const g = glCore();
  if (!g) return false;
  const programs = solidPrograms(g, "wear3d", GBUF, SHADE, UNIFORMS);
  if (!programs) return false;
  const { gl } = g;
  if (!tex || texFor !== gl) {
    tex = gl.createTexture();
    texFor = gl;
    if (!tex) return false;
  }
  const w = Math.max(2, Math.round((rect[2] - rect[0]) * pxPerR));
  const h = Math.max(2, Math.round((rect[3] - rect[1]) * pxPerR));
  // The face's frame: the head's turn (as a neck turns it) after the face's own roll in its plane,
  // as the face drawing is rolled.
  const H = headTurn(pose.yaw, pose.pitch, pose.tilt);
  const cr = Math.cos(pose.roll);
  const sr = Math.sin(pose.roll);
  const Rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const face3 = [0, 1, 2].flatMap((r) => [0, 1, 2].map((c) => H[r * 3] * Rz[c] + H[r * 3 + 1] * Rz[3 + c] + H[r * 3 + 2] * Rz[6 + c]));
  const rotFace = colMajor(face3);
  // The scarf goes round with the head, lagging a little behind it, as a loose thing does.
  const rotBody = colMajor(headTurn(pose.yaw * 0.8, pose.pitch * 0.35, pose.tilt));
  const common = (p: GlProgram) => {
    gl.uniform4f(p.u.uRect, rect[0], rect[1], rect[2], rect[3]);
    gl.uniform1f(p.u.uPxPerR, pxPerR);
    gl.uniformMatrix3fv(p.u.uRotFace, false, rotFace);
    gl.uniformMatrix3fv(p.u.uRotBody, false, rotBody);
    gl.uniform4f(p.u.uWear, pose.visor ? 1 : 0, pose.goggles ? 1 : 0, pose.scarf ? 1 : 0, 0);
    gl.uniform4f(p.u.uTail, pose.tail[0], pose.tail[1], pose.tail[2], pose.tail[3]);
  };
  let uploaded = false;
  const side = (s: number) => (p: GlProgram) => {
    gl.uniform1f(p.u.uSide, s);
    gl.uniform1f(p.u.uFaceExt, faceExt);
    gl.uniform1f(p.u.uHasFace, face && pose.visor ? 1 : 0);
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    if (face && pose.visor && !uploaded) {
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, face);
      gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      uploaded = true;
    } else if (!uploaded) {
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4));
      uploaded = true;
    }
    gl.uniform1i(p.u.uFaceTex, 2);
  };
  return renderSolid(g, programs, back, w, h, common, side(0)) && renderSolid(g, programs, front, w, h, common, side(1), true);
}
