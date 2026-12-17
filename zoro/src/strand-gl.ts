/**
 * Classic 3D's coat as real hair: thousands of curved strands on the ball, grown in small tufts,
 * over a smooth soft undercoat, as the reference turnaround's plush is. Everything in R, in the
 * body's own frame (x right, y down, z out of its face), turned by `rot` and seen straight on.
 */

import { HEADSET_LIB, type HeadsetFitGl } from "./headset-gl";

/** Tufts round the whole ball, and the strands in each. */
const TUFTS = 2300;
const PER_TUFT = 9;
/** Short, fine hairs under them, that give the coat its soft body. */
const UNDER = 26000;

/** The face, traced off the reference: its edge's distance from its middle every 5 degrees, from its right, going down. */
const FACE_EDGE = [
  0.726, 0.727, 0.728, 0.734, 0.73, 0.728, 0.733, 0.703, 0.696, 0.698, 0.677, 0.655,
  0.647, 0.626, 0.609, 0.631, 0.631, 0.621, 0.611, 0.614, 0.615, 0.617, 0.598, 0.619,
  0.647, 0.666, 0.63, 0.68, 0.678, 0.672, 0.693, 0.688, 0.69, 0.694, 0.698, 0.702,
  0.707, 0.711, 0.715, 0.719, 0.697, 0.68, 0.714, 0.683, 0.695, 0.669, 0.697, 0.681,
  0.645, 0.671, 0.67, 0.65, 0.623, 0.659, 0.685, 0.665, 0.639, 0.665, 0.69, 0.654,
  0.689, 0.724, 0.69, 0.702, 0.73, 0.713, 0.712, 0.722, 0.731, 0.715, 0.74, 0.721,
];

const COMMON = `#version 300 es
precision highp float;
uniform mat3 uRot;
uniform float uExtent;
uniform vec2 uFaceAt;      // the face's middle, in R
uniform vec2 uFaceSize;    // its width and height against the traced face; 0 without a face
uniform vec3 uCoat;        // the coat's colour, sRGB 0..1
uniform float uFace[72];

float hash(float n) { return fract(sin(n * 12.9898 + 4.1414) * 43758.5453); }

// How far inside its face a point of the ball is: 1 well inside, 0 well outside.
float faceAt(vec3 o, float soft) {
  if (uFaceSize.x <= 0.0) return 0.0;
  vec2 q = (o.xy - uFaceAt) / uFaceSize;
  float t = fract(atan(q.y, q.x) / 6.2831853) * 72.0;
  int i = int(t) % 72;
  float edge = mix(uFace[i], uFace[(i + 1) % 72], fract(t));
  return (1.0 - smoothstep(1.0 - soft, 1.0 + soft, length(q) / edge)) * step(0.0, o.z);
}

// The reference's colours and light, measured off its front view at these heights (-1 the crown,
// 1 the underside): each material's deep tone (between the hairs) and its lit one (their tips).
const float BLUE_Y[6] = float[6](-0.85, -0.45, 0.0, 0.45, 0.75, 0.95);
const vec3 BLUE_DEEP[6] = vec3[6](vec3(80, 172, 248), vec3(70, 154, 236), vec3(36, 112, 200), vec3(27, 101, 186), vec3(13, 79, 152), vec3(14, 66, 130));
const vec3 BLUE_LIT[6] = vec3[6](vec3(146, 214, 253), vec3(138, 206, 255), vec3(102, 162, 222), vec3(60, 133, 212), vec3(40, 108, 186), vec3(30, 92, 165));
const float FACE_Y[6] = float[6](-0.5, -0.05, 0.2, 0.45, 0.65, 0.95);
const vec3 FACE_DEEP[6] = vec3[6](vec3(244, 227, 227), vec3(234, 213, 211), vec3(221, 198, 198), vec3(194, 179, 187), vec3(172, 159, 176), vec3(150, 141, 168));
const vec3 FACE_LIT[6] = vec3[6](vec3(255, 250, 247), vec3(255, 244, 240), vec3(251, 234, 230), vec3(226, 212, 216), vec3(204, 192, 207), vec3(184, 175, 198));

vec3 ramp(float y, float at[6], vec3 c[6]) {
  vec3 out_ = c[0];
  for (int i = 1; i < 6; i++) out_ = mix(out_, c[i], clamp((y - at[i - 1]) / (at[i] - at[i - 1]), 0.0, 1.0));
  return out_ / 255.0;
}

vec3 coatColor(vec3 nv, float face, float tip) {
  float y = nv.y;
  float rim = pow(1.0 - clamp(nv.z, 0.0, 1.0), 1.6) * (1.0 - smoothstep(-0.3, 0.6, y));
  // In the reference's blue, its own measured tones; in any other colour, that colour under the same light.
  float ref = 1.0 - smoothstep(0.02, 0.25, distance(uCoat, vec3(0.412, 0.737, 1.0)));
  vec3 lightDeep = ramp(y, BLUE_Y, BLUE_DEEP) / vec3(0.141, 0.439, 0.784);   // against its tone at the middle
  vec3 root = mix(clamp(uCoat * 0.72 * mix(vec3(1.0), lightDeep, 0.45), 0.0, 1.0), ramp(y, BLUE_Y, BLUE_DEEP), ref);
  vec3 end = mix(mix(root, vec3(1.0), 0.3), ramp(y, BLUE_Y, BLUE_LIT), ref);
  vec3 blue = mix(root, end, tip);
  blue = mix(blue, end, rim * 0.6);
  return mix(blue, mix(ramp(y, FACE_Y, FACE_DEEP), ramp(y, FACE_Y, FACE_LIT), tip), face);
}

`;

const BASE_VERT = `#version 300 es
void main() {
  vec2 p = vec2(float((gl_VertexID << 1) & 2), float(gl_VertexID & 2));
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`;

const BASE_FRAG = `${COMMON}
uniform float uSize;
uniform float uOrigin;
uniform float uLight;
out vec4 outColor;
void main() {
  vec2 p = ((gl_FragCoord.xy - vec2(0.0, uOrigin)) / uSize * 2.0 - 1.0) * vec2(uExtent, -uExtent);
  float r2 = dot(p, p);
  if (r2 > 0.985) discard;
  vec3 nv = vec3(p, sqrt(max(0.985 - r2, 0.0)));
  vec3 o = transpose(uRot) * nv;
  float face = faceAt(o, 0.09);
  outColor = vec4(coatColor(normalize(nv), face, 0.12) * uLight, 1.0);
  gl_FragDepth = 0.5 - nv.z * 0.125;
}`;

const HAIR_VERT = `${COMMON}
uniform float uTufts;
uniform float uPerTuft;
uniform float uLength;
uniform float uWidth;
uniform float uCurl;
uniform float uUnder;      // 1: the short undercoat
uniform float uSegments;   // joints along a strand: fewer when drawn small
uniform float uHs;         // 1: it wears the headset, which casts its shadow on the coat
${HEADSET_LIB}
out vec3 vColor;
out float vAlpha;

vec3 onBall(float i, float n) {
  float y = 1.0 - 2.0 * (i + 0.5) / n;
  float r = sqrt(max(1.0 - y * y, 0.0));
  float a = i * 2.3999632;
  return vec3(cos(a) * r, y, sin(a) * r);
}

// Which way the coat lies at a root: out from its face, and down.
vec3 flowAt(vec3 n) {
  vec3 from = n - normalize(vec3(uFaceAt, 1.0));
  vec3 d = normalize(from + vec3(0.0, 1.0e-4, 0.0)) * 0.75 + vec3(0.0, 0.85, 0.0);
  d -= n * dot(d, n);
  return normalize(d + vec3(1.0e-4, 0.0, 0.0));
}

void main() {
  float id = float(gl_InstanceID);
  float seg = float(gl_VertexID / 2);
  float side = float(gl_VertexID % 2) * 2.0 - 1.0;
  float per = uUnder > 0.5 ? 1.0 : uPerTuft;
  float tuft = floor(id / per);
  float ts = tuft * 1.37 + uUnder * 911.0;
  // The tuft's middle, a little off the even spread; its strands scattered round it.
  vec3 centre = normalize(onBall(tuft, uTufts) + (vec3(hash(ts), hash(ts + 1.0), hash(ts + 2.0)) - 0.5) * 0.05);
  float s = id * 3.71 + uUnder * 57.0;
  vec3 root = normalize(centre + (vec3(hash(s), hash(s + 1.0), hash(s + 2.0)) - 0.5) * (uUnder > 0.5 ? 0.0 : 0.09));
  // Its hairs reach past the edge they grow within, so the face is rooted a little inside it.
  // A strand rooted well round the back is never seen: skip its work.
  if ((uRot * centre).z < -0.45) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
  float face = faceAt(uFaceSize.x > 0.0 ? vec3(uFaceAt + (root.xy - uFaceAt) * 1.06, root.z) : root, 0.035 + 0.02 * hash(s + 3.0));
  vec3 T = flowAt(centre);
  vec3 B = cross(centre, T);
  // Each tuft leans and curls its own way; each strand in it, a little its own.
  float lean = (hash(ts + 5.0) - 0.5) * 1.7 + (hash(s + 6.0) - 0.5) * 0.5;
  vec3 dir = normalize(T * cos(lean) + B * sin(lean));
  vec3 across = cross(root, dir);
  float len = uLength * (0.7 + 0.65 * hash(s + 7.0)) * mix(0.82, 1.15, hash(ts + 8.0)) * mix(1.0, 0.72, face); // its face's hair is shorter
  float curl = uCurl * (hash(ts + 9.0) > 0.5 ? 1.0 : -1.0) * (0.45 + hash(ts + 10.0));

  float t = seg / uSegments;
  vec3 pos[3];
  for (int k = 0; k < 3; k++) {
    float u = clamp(t + float(k - 1) * 0.08, 0.0, 1.16);
    float lift = len * (0.75 * u - 0.28 * u * u);       // out from the ball, then lying over
    // It curls as it grows: loops that open out along its length, and a hook at its end. A tuft
    // curls roughly together, each strand a little out of step.
    float ph = hash(ts + 11.0) * 6.2831853 + (hash(s + 14.0) - 0.5) * 2.2;
    float f = 7.0 + 4.0 * hash(s + 15.0);
    float amp = uCurl * len * 0.23 * u * (uUnder > 0.5 ? 0.6 : 1.0);
    float wave = curl * len * u * u * u * 0.6;
    vec3 q = root * (0.975 + lift) + dir * (len * u + (cos(u * f + ph) - cos(ph)) * amp * 0.7)
      + across * (wave + (sin(u * f + ph) - sin(ph)) * amp * (curl > 0.0 ? 1.0 : -1.0));
    // The tuft's strands draw together toward its tip.
    if (uUnder < 0.5) {
      vec3 tip = centre * (0.975 + len * 0.42) + T * (len * 0.95) + B * curl * len * 0.7;
      q = mix(q, tip + (q - tip) * 0.45, u * u * 0.8);
    }
    pos[k] = uRot * q;
  }
  vec3 p = pos[1];
  vec2 tang = pos[2].xy - pos[0].xy;
  vec2 nrm = normalize(vec2(-tang.y, tang.x) + vec2(1.0e-5, 0.0));
  float w = uWidth * (1.0 - 0.6 * t * t) * (0.8 + 0.4 * hash(s + 12.0));
  p.xy += nrm * side * w * 0.5;
  gl_Position = vec4(p.x / uExtent, -p.y / uExtent, -p.z * 0.25, 1.0);

  vec3 nv = normalize(uRot * root);
  // Deeper at the root, paler toward the tip; some strands catch more light than others.
  float tip = uUnder > 0.5 ? 0.05 + 0.3 * t * hash(s + 13.0) : smoothstep(0.0, 0.85, t) * (0.28 + 0.66 * hash(s + 13.0));
  // The pale face shows its strands less: each is shaded more at its root and caught more at its tip,
  // and each tuft has a tone of its own.
  if (uUnder < 0.5 && face > 0.5) tip = smoothstep(0.05, 0.8, t) * (0.45 + 0.55 * hash(s + 13.0)) - 0.12 * (1.0 - t) * hash(ts + 16.0);
  vColor = coatColor(nv, face, tip);
  if (uUnder < 0.5) vColor *= mix(1.0, 0.98 + 0.035 * hash(ts + 17.0), face);
  if (uHs > 0.5) {
    // The key comes from above and a little to the left: a hair is shaded where the headset is up there.
    float d = hsDist(uRot * root * 1.05 + vec3(-0.06, -0.11, 0.05));
    float near = smoothstep(-0.02, 0.24, d);
    vColor *= mix(mix(vec3(0.6, 0.66, 0.82), vec3(0.8, 0.74, 0.8), face), vec3(1.0), near);
  }
  // The long hairs are a little sheer, so they melt into one another, the more toward their tips.
  vAlpha = uUnder > 0.5 ? 1.0 : mix(mix(0.85, 0.55, face), mix(0.3, 0.2, face), t * t);
}`;

const HAIR_FRAG = `#version 300 es
precision highp float;
in vec3 vColor;
in float vAlpha;
uniform float uLight;      // the exposure slider
out vec4 outColor;
void main() { outColor = vec4(vColor * uLight * vAlpha, vAlpha); }`;

interface Programs {
  gl: WebGL2RenderingContext;
  canvas: HTMLCanvasElement;
  base: WebGLProgram;
  hair: WebGLProgram;
  vao: WebGLVertexArrayObject;
}

let made: Programs | null | undefined;

function compile(gl: WebGL2RenderingContext, vert: string, frag: string): WebGLProgram | null {
  const program = gl.createProgram();
  if (!program) return null;
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, src);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.warn("strand fur:", gl.getShaderInfoLog(shader));
      return null;
    }
    gl.attachShader(program, shader);
  }
  gl.linkProgram(program);
  return gl.getProgramParameter(program, gl.LINK_STATUS) ? program : null;
}

function programs(): Programs | null {
  if (made !== undefined) return made;
  made = null;
  if (typeof document === "undefined") return null;
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: true });
  if (!gl) return null;
  const base = compile(gl, BASE_VERT, BASE_FRAG);
  const hair = compile(gl, HAIR_VERT, HAIR_FRAG);
  const vao = gl.createVertexArray();
  if (base && hair && vao) made = { gl, canvas, base, hair, vao };
  return made;
}

export interface StrandLook {
  /** The coat's colour, sRGB 0..255. */
  color: readonly [number, number, number];
  /** The face's middle, in R, and its width and height against the traced one; null without a face. */
  face: { at: readonly [number, number]; size: readonly [number, number] } | null;
  /** The strands' length and curl against the reference's (1). */
  length: number;
  curl: number;
  /** Strands' thickness and number, and the light, against the preset's (1). */
  width: number;
  density: number;
  exposure: number;
  /** The headset it wears, turned as drawn, for the shadow it casts; null without one. */
  headset: { turn: readonly number[]; fit: HeadsetFitGl } | null;
}

/** Draws the coat into `target` (square, spanning -extent..extent R), turned by `rot` (row-major). False without WebGL2. */
export function drawStrandFur(target: HTMLCanvasElement, size: number, extent: number, rot: readonly number[], look: StrandLook): boolean {
  const p = programs();
  if (!p) return false;
  const { gl, canvas } = p;
  // The shared canvas only ever grows: resizing it for each avatar's size would reallocate it every draw.
  if (canvas.width < size) canvas.width = canvas.height = size;
  gl.viewport(0, canvas.height - size, size, size);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.bindVertexArray(p.vao);
  const m = rot;
  const columns = new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
  const use = (program: WebGLProgram) => {
    gl.useProgram(program);
    const at = (name: string) => gl.getUniformLocation(program, name);
    gl.uniformMatrix3fv(at("uRot"), false, columns);
    gl.uniform1f(at("uExtent"), extent);
    gl.uniform2f(at("uFaceAt"), look.face?.at[0] ?? 0, look.face?.at[1] ?? 0);
    gl.uniform2f(at("uFaceSize"), look.face?.size[0] ?? 0, look.face?.size[1] ?? 0);
    gl.uniform3f(at("uCoat"), look.color[0] / 255, look.color[1] / 255, look.color[2] / 255);
    gl.uniform1fv(at("uFace"), new Float32Array(FACE_EDGE));
    gl.uniform1f(at("uLight"), look.exposure);
    return at;
  };
  let at = use(p.base);
  gl.uniform1f(at("uSize"), size);
  gl.uniform1f(at("uOrigin"), canvas.height - size);
  gl.drawArrays(gl.TRIANGLES, 0, 3);

  at = use(p.hair);
  const hs = look.headset;
  gl.uniform1f(at("uHs"), hs ? 1 : 0);
  if (hs) {
    const t = hs.turn;
    gl.uniformMatrix3fv(at("uHsRot"), false, new Float32Array([t[0], t[3], t[6], t[1], t[4], t[7], t[2], t[5], t[8]]));
    gl.uniform4f(at("uHsFit"), hs.fit.scale, hs.fit.offset.x, hs.fit.offset.y, hs.fit.offset.z);
  }
  // Drawn small, it needs fewer, thicker hairs to look the same.
  // Hair goes by the area it covers: a thumbnail needs a small share of the stage's, thicker.
  const pxR = size / (2 * extent);
  const few = Math.min(1, Math.max(0.06, (pxR / 250) ** 1.6));
  const segments = pxR < 60 ? 4 : pxR < 130 ? 7 : 11;
  gl.uniform1f(at("uSegments"), segments);
  const draw = (under: boolean, all: number, per: number, length: number, width: number, curl: number) => {
    const tufts = Math.round(all * few * look.density);
    width *= look.width / Math.sqrt(few);
    gl.uniform1f(at("uUnder"), under ? 1 : 0);
    gl.uniform1f(at("uTufts"), tufts);
    gl.uniform1f(at("uPerTuft"), per);
    gl.uniform1f(at("uLength"), length * look.length);
    gl.uniform1f(at("uWidth"), Math.max(width, (2 * extent * 0.9) / size)); // never under a pixel
    gl.uniform1f(at("uCurl"), curl * look.curl);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, (segments + 1) * 2, tufts * per);
  };
  draw(true, UNDER, 1, 0.055, 0.011, 0.35);
  // Over the undercoat, which hides what is behind the ball, the long hairs blend.
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.depthMask(false);
  draw(false, TUFTS, PER_TUFT, 0.14, 0.0105, 0.8);
  gl.depthMask(true);
  gl.disable(gl.BLEND);

  if (target.width !== size) target.width = target.height = size;
  const x = target.getContext("2d");
  if (!x) return false;
  x.clearRect(0, 0, size, size);
  x.drawImage(canvas, 0, 0, size, size, 0, 0, size, size);
  return true;
}
