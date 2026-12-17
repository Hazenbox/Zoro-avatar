"use client";

/**
 * What every GPU-drawn head shares: one WebGL2 context for the page, program
 * building that can start early in the background, the two-pass draw (pass 1
 * ray-marches a float G-buffer, pass 2 shades it) with the copy out to a 2D
 * canvas, a quality dial that trades resolution for frame rate, and the cache
 * key a drawing is reused by.
 *
 * Browsers allow a page only a handful of live WebGL contexts and every one
 * keeps its own copy of the buffers, so the body, the ghost and the
 * orb draw on one context between them, each with its own programs and its own
 * pose uniforms. A head supplies its two shaders and how to upload its pose;
 * the rest is here.
 */

/** One triangle's worth of vertex shader: covers the viewport and hands the fragment its 0..1 position. */
export const SOLID_VERT = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

export interface GlProgram {
  program: WebGLProgram;
  u: Record<string, WebGLUniformLocation | null>;
}

/** A head's two programs: pass 1, the G-buffer, and pass 2, the shading. */
export interface SolidPrograms {
  gbuf: GlProgram;
  shade: GlProgram;
}

export interface GlCore {
  canvas: HTMLCanvasElement;
  gl: WebGL2RenderingContext;
  /** Pass 1's float target and what it is attached to, grown as needed. */
  gTex: WebGLTexture;
  fbo: WebGLFramebuffer;
  gW: number;
  gH: number;
  /** Fast enough to redraw every time it moves (false on a software renderer). */
  live: boolean;
  /** `KHR_parallel_shader_compile`, where the browser has it: programs can build off the main thread. */
  parallel: { COMPLETION_STATUS_KHR: number } | null;
}

let core: GlCore | null | undefined;
/** Each context's programs, by the sources they were built from. */
const built = new WeakMap<GlCore, Map<string, Building | SolidPrograms>>();

interface Building {
  gbuf: Pending;
  shade: Pending;
}
interface Pending {
  program: WebGLProgram;
  uniforms: readonly string[];
}

/** The page's one context, made on first use; null without WebGL2 or float render targets. */
export function glCore(): GlCore | null {
  if (core !== undefined) return core;
  core = null;
  if (typeof document === "undefined") return null;
  try {
    const canvas = document.createElement("canvas");
    const gl = canvas.getContext("webgl2", { premultipliedAlpha: true, antialias: false });
    // Pass 1 writes float positions.
    if (!gl || !gl.getExtension("EXT_color_buffer_float")) return null;
    // One triangle covering the whole viewport.
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const gTex = gl.createTexture();
    const fbo = gl.createFramebuffer();
    if (!gTex || !fbo) return null;
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const renderer = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    const live = !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(renderer);
    // A lost context takes every program with it: start again, and the heads build theirs afresh.
    canvas.addEventListener("webglcontextlost", () => {
      core = undefined;
    });
    core = { canvas, gl, gTex, fbo, gW: 0, gH: 0, live, parallel: gl.getExtension("KHR_parallel_shader_compile") };
  } catch {
    core = null;
  }
  return core;
}

/** The error a head's last build ended in, for debugging a blank figure. */
export const glErrors: Record<string, string | null> = {};

function shader(gl: WebGL2RenderingContext, type: number, src: string) {
  const sh = gl.createShader(type);
  if (!sh) throw new Error("shader");
  gl.shaderSource(sh, src);
  gl.compileShader(sh);
  return sh;
}

function start(gl: WebGL2RenderingContext, frag: string, uniforms: readonly string[]): Pending {
  const program = gl.createProgram();
  if (!program) throw new Error("program");
  gl.attachShader(program, shader(gl, gl.VERTEX_SHADER, SOLID_VERT));
  gl.attachShader(program, shader(gl, gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(program, 0, "aPos");
  gl.linkProgram(program);
  return { program, uniforms: [...uniforms, "uLit"] };
}

function finish(gl: WebGL2RenderingContext, p: Pending): GlProgram {
  if (!gl.getProgramParameter(p.program, gl.LINK_STATUS)) {
    const log = gl.getProgramInfoLog(p.program);
    const failed = gl.getAttachedShaders(p.program)?.map((s) => gl.getShaderInfoLog(s)).filter(Boolean).join("\n");
    throw new Error(failed || log || "link");
  }
  const u: GlProgram["u"] = {};
  for (const name of p.uniforms) u[name] = gl.getUniformLocation(p.program, name);
  return { program: p.program, u };
}

/**
 * Starts building a head's programs without waiting for them, so the first
 * drawing does not freeze the page while the driver compiles. Call it as soon
 * as the head is likely to be shown; where the browser cannot compile in the
 * background it simply starts the work now.
 */
export function warmPrograms(name: string, gbuf: string, shade: string, uniforms: readonly string[]): void {
  const g = glCore();
  if (!g) return;
  let mine = built.get(g);
  if (!mine) built.set(g, (mine = new Map()));
  if (mine.has(name)) return;
  try {
    mine.set(name, { gbuf: start(g.gl, gbuf, uniforms), shade: start(g.gl, shade, uniforms) });
  } catch (e) {
    glErrors[name] = e instanceof Error ? e.message : String(e);
  }
}

/**
 * A head's programs, built (or waited for) on the shared context. Null if they
 * cannot be built; the reason is in `glErrors[name]`.
 */
export function solidPrograms(g: GlCore, name: string, gbuf: string, shade: string, uniforms: readonly string[]): SolidPrograms | null {
  let mine = built.get(g);
  if (!mine) built.set(g, (mine = new Map()));
  if (!mine.has(name)) warmPrograms(name, gbuf, shade, uniforms);
  const entry = mine.get(name);
  if (!entry) return null;
  if ("program" in entry.gbuf && !("u" in entry.gbuf)) {
    try {
      const done: SolidPrograms = { gbuf: finish(g.gl, entry.gbuf as Pending), shade: finish(g.gl, (entry as Building).shade) };
      mine.set(name, done);
      return done;
    } catch (e) {
      glErrors[name] = e instanceof Error ? e.message : String(e);
      mine.delete(name);
      return null;
    }
  }
  return entry as SolidPrograms;
}

/** Makes sure the drawing buffer and the G-buffer are at least `w` by `h`. False if the float target is refused. */
function reserve(g: GlCore, w: number, h: number): boolean {
  const { gl, canvas } = g;
  if (canvas.width < w || canvas.height < h) {
    canvas.width = Math.max(canvas.width, w);
    canvas.height = Math.max(canvas.height, h);
  }
  if (g.gW < w || g.gH < h) {
    const gw = Math.max(g.gW, w);
    const gh = Math.max(g.gH, h);
    gl.bindTexture(gl.TEXTURE_2D, g.gTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, gw, gh, 0, gl.RGBA, gl.FLOAT, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, g.gTex, 0);
    if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      return false;
    }
    g.gW = gw;
    g.gH = gh;
  }
  return true;
}

/**
 * Draws a head's solid `w` by `h` into `target` (resized to fit): pass 1 into
 * the float target, pass 2 shading it, then the copy out to the 2D canvas while
 * the drawing buffer is still valid. `common` uploads the pose to a program,
 * `shadeOnly` what only pass 2 needs (colours, the size). With `reuse` it only
 * does pass 2, on the float target as the last call left it. False if it cannot.
 */
export function renderSolid(
  g: GlCore,
  programs: SolidPrograms,
  target: HTMLCanvasElement,
  w: number,
  h: number,
  common: (p: GlProgram) => void,
  shadeOnly?: (p: GlProgram) => void,
  reuse = false,
): boolean {
  const { gl, canvas } = g;
  if (!reserve(g, w, h)) return false;

  // `reuse`: shade what the last call's pass 1 left in the float target, for a second image of the same pose.
  if (!reuse) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, g.fbo);
    gl.viewport(0, 0, w, h);
    gl.useProgram(programs.gbuf.program);
    common(programs.gbuf);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.useProgram(programs.shade.program);
  common(programs.shade);
  gl.uniform1f(programs.shade.u.uLit, lighting);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, g.gTex);
  gl.uniform1i(programs.shade.u.uG, 1);
  shadeOnly?.(programs.shade);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.activeTexture(gl.TEXTURE0);

  if (target.width !== w || target.height !== h) {
    target.width = w;
    target.height = h;
  }
  const out = target.getContext("2d");
  if (!out) return false;
  out.clearRect(0, 0, w, h);
  // The viewport sits at the canvas's bottom left.
  out.drawImage(canvas, 0, canvas.height - h, w, h, 0, 0, w, h);
  return true;
}

// ── Lighting: the head's own, or the studio ──────────────────────────────────

let lighting = 0;

/**
 * How much of the studio lighting (gl-lib's LIGHT_LIB: softbox reflections, light
 * through thin parts, a soft sheen) the solids are drawn with, 0 to 1. 0 is each
 * head's own lighting, as it always was. Drawings made at another setting are
 * not reused (the key follows it).
 */
export function setLighting(amount: number): void {
  lighting = Math.min(1, Math.max(0, Math.round(amount * 20) / 20));
}

export function getLighting(): number {
  return lighting;
}

// ── Quality: resolution for frame rate ───────────────────────────────────────

const MIN_QUALITY = 0.55;
let quality = 1;
let slow = 0;
let fast = 0;
let lastStamp = -1;

/** The share of full resolution to draw at, 0.55 to 1. */
export function gpuQuality(): number {
  return quality;
}

/**
 * Tells the dial how long a frame took, in milliseconds. Below about 45 fps for
 * a while it lowers the resolution; well above 60 for longer it earns it back.
 * Gaps over 200 ms are a hidden tab, not a slow GPU. Pass the frame's own
 * timestamp as `stamp` and a frame reported by several avatars counts once.
 */
export function reportFrame(ms: number, stamp?: number): void {
  // Several avatars on a page report the same frame; it counts once.
  if (stamp !== undefined) {
    if (stamp === lastStamp) return;
    lastStamp = stamp;
  }
  if (ms > 22 && ms < 200) slow++;
  else slow = Math.max(0, slow - 1);
  if (ms < 17.5) fast++;
  else fast = 0;
  if (slow > 20) {
    quality = Math.max(MIN_QUALITY, quality * 0.85);
    slow = 0;
  } else if (fast > 120 && quality < 1) {
    quality = Math.min(1, quality * 1.08);
    fast = 0;
  }
}

/** Test hook: back to full quality. */
export function resetQuality(): void {
  quality = 1;
  slow = 0;
  fast = 0;
  lastStamp = -1;
}

// ── The key a drawing is reused by ───────────────────────────────────────────

/**
 * A key for a drawing: the pose's every field, so a field added later can
 * never be forgotten and leave a stale frame. Numbers are rounded to a step
 * (`steps[field]` in parts of 1 so 300 means 1/300; 0 keeps them exact; 1/300
 * for a field not listed), anything else is written out as it is. `skip` names
 * the fields the drawing does not depend on (a face painted on afterwards).
 * `extra` is what else the drawing depends on: its size, its rect.
 */
export function poseKey(pose: object, steps: Record<string, number>, skip: readonly string[] = [], ...extra: unknown[]): string {
  const parts: string[] = [`lit=${lighting}`, ...extra.map((v) => (Array.isArray(v) ? v.join(",") : String(v)))];
  for (const key of Object.keys(pose).sort()) {
    if (skip.includes(key)) continue;
    const v = (pose as Record<string, unknown>)[key];
    if (typeof v === "number") {
      const s = steps[key] ?? 300;
      parts.push(`${key}=${s ? Math.round(v * s) / s : v}`);
    } else parts.push(`${key}=${JSON.stringify(v)}`);
  }
  return parts.join("|");
}


/** The head's turn as a matrix, head space to world: yaw about y, then pitch about x, then the lean about z. Row-major. */
export function headMatrix(yaw: number, pitch: number, roll: number): number[] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  // Ry: +z toward +x. Rx: +z toward +y (looking down). Rz: +x toward +y (clockwise on screen).
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
  const Rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const mul = (a: number[], b: number[]) => {
    const o: number[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
    return o;
  };
  return mul(Rz, mul(Rx, Ry));
}

/**
 * A head's turn as a neck turns it, as a matrix, head space to world: it nods about its own ear line
 * (pitch, about x), turns about the vertical (yaw, about y), then leans in the picture (roll, about z).
 * Unlike headMatrix, its ears stay level however it is turned and nodded. Row-major.
 */
export function headTurn(yaw: number, pitch: number, roll: number): number[] {
  const cy = Math.cos(yaw), sy = Math.sin(yaw);
  const cp = Math.cos(pitch), sp = Math.sin(pitch);
  const cr = Math.cos(roll), sr = Math.sin(roll);
  const Ry = [cy, 0, sy, 0, 1, 0, -sy, 0, cy];
  const Rx = [1, 0, 0, 0, cp, sp, 0, -sp, cp];
  const Rz = [cr, -sr, 0, sr, cr, 0, 0, 0, 1];
  const mul = (a: number[], b: number[]) => {
    const o: number[] = [];
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) o.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
    return o;
  };
  return mul(Rz, mul(Ry, Rx));
}
