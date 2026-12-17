/**
 * The 3D classic head's face, wrapped onto its ball on the GPU.
 *
 * The face (its eyes, mouth, every expression, and the plate on a smooth body)
 * is drawn flat, as if seen straight on, by the same 2D code as the classic
 * head's, into a canvas: `face`. Here that drawing is laid onto the front of
 * the ball, in the ball's own coordinates, and seen through the head's turn:
 * each pixel finds the point of the ball it sees, and if that point is on the
 * front, reads the face drawing at its x and y. So the face turns with the
 * head, foreshortens as it wraps round, and goes out of sight round the back,
 * as a face on a ball does, at any angle; the fur's own lights fall across it.
 *
 * It is one cheap layer, laid over the fur's drawing, so the fur (the costly
 * part) is only redrawn when the head turns, not every time it blinks.
 */

import { glCore, renderSolid, solidPrograms, type GlProgram } from "./gl-core";
import { HEADSET_LIB, headsetUniforms, type HeadsetFitGl } from "./headset-gl";

const FIELD = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 outColor;
uniform float uExtent;   // the drawing covers [-uExtent, uExtent]^2 in R, as the body's does
uniform float uPxPerR;
uniform mat3 uRot;       // the ball's own frame -> the view
uniform float uLift;     // how far off the ball the face rides: 1, or out to the glass it is seen through

vec2 pixel() {
  return vec2(vUv.x * 2.0 - 1.0, 1.0 - vUv.y * 2.0) * uExtent;
}
// Where it rides: the ball's own shape (a touch wider than tall), as the body draws it.
`;

/** Pass 1: nothing to find that pass 2 can't work out exactly; it is here because the pipeline has two. */
const GBUF = `${FIELD}
void main() { outColor = vec4(0.0); }`;

const SHADE = `${FIELD}
${HEADSET_LIB}
uniform float uHs;       // 1: it wears the headset, and the face stays under it where it is in front
uniform sampler2D uG;
uniform float uLit;
uniform sampler2D uFaceTex;
uniform float uFaceExt;  // the face drawing covers [-uFaceExt, uFaceExt]^2 of the ball's front, in R

// The fur's key light (body-gl's rig at its default angle), for a little modelling across the face.
const vec3 KEY = normalize(vec3(0.40, -0.47, 0.66));

void main() {
  vec2 p = pixel();
  mat3 toBall = transpose(uRot);
  // Where it rides: the ball's own shape (a touch wider than tall), as the body draws it, or a lens's.
  vec3 BALL = vec3(1.03, 1.0, 1.0) * uLift;
  // The ray through this pixel, toward the viewer's back, in the ball's frame, scaled to a unit sphere.
  vec3 ro = toBall * vec3(p, 3.0) / BALL;
  vec3 rd = toBall * vec3(0.0, 0.0, -1.0) / BALL;
  float a = dot(rd, rd);
  float b = dot(ro, rd);
  float c = dot(ro, ro) - 1.0;
  float h = b * b - a * c;
  if (h <= 0.0) { outColor = vec4(0.0); return; }
  vec3 o = (ro + rd * ((-b - sqrt(h)) / a)) * BALL;
  if (o.z <= 0.0) { outColor = vec4(0.0); return; }
  vec2 uv = o.xy / uFaceExt * 0.5 + 0.5; // the same x and y, so seen straight on it lands where drawn
  if (any(lessThan(uv, vec2(0.0))) || any(greaterThan(uv, vec2(1.0)))) { outColor = vec4(0.0); return; }
  vec4 ink = texture(uFaceTex, uv);
  vec3 n = normalize(uRot * (o / (BALL * BALL)));
  // Turned toward the light it lifts a touch, away from it it dims: the face is on the ball, in its light.
  ink.rgb *= 0.86 + 0.2 * max(dot(n, KEY), 0.0);
  // Wrapping round the edge it thins out under the fringe of fur there, rather than ending in a hard line.
  ink *= smoothstep(0.04, 0.22, n.z);
  // Under the headset where it comes in front of the face (a cup, with the head turned well round).
  if (uHs > 0.5 && ink.a > 0.0) {
    float zf = (uRot * o).z;
    float t = 0.0;
    float best = 1e9;
    for (int i = 0; i < 64; i++) {
      vec3 q = vec3(p, 2.0 - t);
      if (q.z < zf) break;
      float d = hsDist(q);
      best = min(best, d);
      if (d < 0.0006) { best = 0.0; break; }
      t += max(d * 0.85, 0.002);
    }
    ink *= 1.0 - clamp(1.0 - best * uPxPerR, 0.0, 1.0);
  }
  outColor = ink;
}`;

const UNIFORMS = ["uExtent", "uPxPerR", "uRot", "uG", "uFaceTex", "uFaceExt", "uHs", "uHsRot", "uHsFit", "uLift"];

let tex: WebGLTexture | null = null;
let texFor: WebGL2RenderingContext | null = null;

/**
 * Lays `face` (a flat drawing of the face covering ±`faceExt` R of the ball's
 * front, y down) onto the ball turned by `rot` (row-major, ball to view:
 * gl-core's headMatrix) and draws it into `target`, covering ±`extent` R at
 * `pxPerR`. Premultiplied, to go over the body's drawing. False if it can't.
 */
export function drawFaceLayer(
  target: HTMLCanvasElement,
  face: HTMLCanvasElement,
  faceExt: number,
  rot: readonly number[],
  extent: number,
  pxPerR: number,
  headset: { turn: readonly number[]; fit: HeadsetFitGl } | null = null,
  lift = 1,
): boolean {
  const g = glCore();
  if (!g) return false;
  const programs = solidPrograms(g, "face3d", GBUF, SHADE, UNIFORMS);
  if (!programs) return false;
  const { gl } = g;
  if (!tex || texFor !== gl) {
    tex = gl.createTexture();
    texFor = gl;
    if (!tex) return false;
  }
  const size = Math.round(2 * extent * pxPerR);
  const m = new Float32Array([rot[0], rot[3], rot[6], rot[1], rot[4], rot[7], rot[2], rot[5], rot[8]]);
  const common = (p: GlProgram) => {
    gl.uniform1f(p.u.uExtent, extent);
    gl.uniform1f(p.u.uPxPerR, pxPerR);
    gl.uniformMatrix3fv(p.u.uRot, false, m);
    gl.uniform1f(p.u.uLift, lift);
  };
  const shade = (p: GlProgram) => {
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, face);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    // The face is drawn about as large as it is shown: no mipmaps to rebuild every time it blinks.
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.uniform1i(p.u.uFaceTex, 2);
    gl.uniform1f(p.u.uFaceExt, faceExt);
    gl.uniform1f(p.u.uHs, headset ? 1 : 0);
    if (headset) headsetUniforms(gl, p, headset.turn, headset.fit);
  };
  return renderSolid(g, programs, target, size, size, common, shade);
}
