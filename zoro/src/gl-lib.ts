/**
 * Shader maths the GPU-drawn heads share: the distance functions every figure is
 * built from (Inigo Quilez's exact ones, iquilezles.org/articles/distfunctions),
 * their smooth blends, and the hash and noise that give a coat its grain. Each
 * head's field shader includes this ahead of its own scene.
 */

export const SDF_LIB = `
float sdEll(vec3 p, vec3 r) {
  float k0 = length(p / r);
  float k1 = length(p / (r * r));
  return k0 * (k0 - 1.0) / max(k1, 1e-5);
}
float smin(float a, float b, float k) {
  float h = clamp(0.5 + 0.5 * (b - a) / k, 0.0, 1.0);
  return mix(b, a, h) - k * h * (1.0 - h);
}
float smax(float a, float b, float k) { return -smin(-a, -b, k); }
float sdCapsule(vec3 p, vec3 a, vec3 b, float r) {
  vec3 pa = p - a, ba = b - a;
  float h = clamp(dot(pa, ba) / dot(ba, ba), 0.0, 1.0);
  return length(pa - ba * h) - r;
}
float dot2(vec3 v) { return dot(v, v); }
// Distance to a quadratic Bezier curve (Inigo Quilez), and where along it (0..1) is nearest.
vec2 sdBezier(vec3 pos, vec3 A, vec3 B, vec3 C) {
  vec3 a = B - A;
  vec3 b = A - 2.0 * B + C;
  vec3 c = a * 2.0;
  vec3 d = A - pos;
  float kk = 1.0 / max(dot(b, b), 1e-6);
  float kx = kk * dot(a, b);
  float ky = kk * (2.0 * dot(a, a) + dot(d, b)) / 3.0;
  float kz = kk * dot(d, a);
  vec2 res;
  float p = ky - kx * kx;
  float p3 = p * p * p;
  float q = kx * (2.0 * kx * kx - 3.0 * ky) + kz;
  float h = q * q + 4.0 * p3;
  if (h >= 0.0) {
    h = sqrt(h);
    vec2 x = (vec2(h, -h) - q) / 2.0;
    vec2 uv = sign(x) * pow(abs(x), vec2(1.0 / 3.0));
    float t = clamp(uv.x + uv.y - kx, 0.0, 1.0);
    res = vec2(dot2(d + (c + b * t) * t), t);
  } else {
    float z = sqrt(-p);
    float v = acos(q / (p * z * 2.0)) / 3.0;
    float m = cos(v);
    float n = sin(v) * 1.732050808;
    vec3 t = clamp(vec3(m + m, -n - m, n - m) * z - kx, 0.0, 1.0);
    float dis = dot2(d + (c + b * t.x) * t.x);
    res = vec2(dis, t.x);
    dis = dot2(d + (c + b * t.y) * t.y);
    if (dis < res.x) res = vec2(dis, t.y);
  }
  res.x = sqrt(res.x);
  return res;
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
  return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x), mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
}
`;

/**
 * The studio: what the lit solids add to their own lighting. A head's shade
 * shader includes this after its scene (it probes `scene()` for thickness) and
 * mixes the result in by `uLit`, 0 to 1.
 *
 * The room is a dim box with three lights in it, the way a product is shot: a
 * big softbox where the head's key light is, a dimmer fill opposite, and a tall
 * strip down each side behind the subject that draws the bright line along a
 * glossy edge and shines through anything thin. Up is -y, the viewer +z.
 *
 * A material is five numbers (see the MAT_ presets): how rough it is, the
 * share of light it mirrors head-on (f0), how far light travels through it
 * (sss), how much it fuzzes at a grazing angle (sheen), and the colour that
 * light takes on the way through.
 */
export const LIGHT_LIB = `
uniform float uLit;

struct Mat { float rough; float f0; float sss; float sheen; vec3 tint; };
const Mat MAT_SOFT    = Mat(0.70, 0.04, 0.80, 0.30, vec3(0.55, 0.90, 1.00)); // translucent matte: the orb
const Mat MAT_CLOTH   = Mat(0.85, 0.03, 0.28, 0.40, vec3(1.00, 0.80, 0.60)); // thin woven cloth: the ghost
const Mat MAT_FUR     = Mat(0.90, 0.03, 0.45, 0.85, vec3(1.00, 0.85, 0.70)); // a coat: the classic body
const Mat MAT_PLASTIC = Mat(0.22, 0.05, 0.25, 0.00, vec3(1.00, 0.55, 0.40)); // glossy coloured plastic: frames
const Mat MAT_GLOSS   = Mat(0.10, 0.06, 0.00, 0.00, vec3(1.00));             // wet and shiny: a nose
const Mat MAT_VELVET  = Mat(0.95, 0.03, 0.40, 0.80, vec3(1.00, 0.60, 0.55)); // short pile: an ear's lining

float softbox(vec3 r, vec3 dir, float size, float blur) {
  // A blurrier light spreads the same energy over more sky: wider and dimmer.
  float k = size / (size + blur);
  return smoothstep(cos(size + blur), cos(size), dot(r, dir)) * k * k;
}
float strip(vec3 r, float cx, float w, float blur) {
  return smoothstep(w + blur, w, abs(r.x - cx)) * smoothstep(0.35, -0.15, r.z) * smoothstep(-1.0, -0.2, -r.y + 0.6) * w / (w + blur);
}

// What the room shows in direction r, blurred by roughness.
vec3 studioEnv(vec3 r, vec3 key, float rough) {
  float b = 0.06 + rough * 0.95;
  vec3 e = mix(vec3(0.03, 0.028, 0.03), vec3(0.09, 0.11, 0.14), smoothstep(-0.7, 0.9, -r.y));
  e += vec3(1.00, 0.95, 0.88) * 20.0 * softbox(r, key, 0.34, b);
  e += vec3(0.75, 0.85, 1.00) * 3.0 * softbox(r, normalize(vec3(-key.x, 0.3, key.z)), 0.45, b);
  e += vec3(1.00, 0.97, 0.92) * 6.0 * (strip(r, 0.9, 0.08, b * 0.6) + strip(r, -0.9, 0.08, b * 0.6));
  // A rough surface sees the room smeared; keep what it can't resolve from running away.
  return e;
}

// The room mirrored in a surface, as much as its material mirrors.
vec3 studioSpec(Mat m, vec3 n, vec3 key) {
  float ndv = clamp(n.z, 0.0, 1.0);
  vec3 r = reflect(vec3(0.0, 0.0, -1.0), n);
  float f = (m.f0 + (1.0 - m.f0) * pow(1.0 - ndv, 5.0)) * (1.0 - 0.5 * m.rough);
  return studioEnv(r, key, m.rough) * f;
}

// 0 where the solid is thick under this point, 1 where there is hardly any: how much of
// the next \`reach\` (in R) beneath the surface is inside it, from a few probes of the field.
float thinness(vec3 p, vec3 n, float reach) {
  float s = 0.0;
  for (int i = 1; i <= 5; i++) {
    float h = reach * float(i) / 5.0;
    s += clamp(-scene(p - n * h).x, 0.0, h);
  }
  return 1.0 - clamp(s / (reach * 3.0), 0.0, 1.0);
}

// Light from the strips behind, passing through what is thin.
vec3 studioThrough(Mat m, vec3 n, float thin, vec3 base) {
  vec3 H1 = normalize(normalize(vec3(0.75, -0.35, -0.55)) + n * 0.4);
  vec3 H2 = normalize(normalize(vec3(-0.75, -0.3, -0.55)) + n * 0.4);
  float back = pow(clamp(-H1.z, 0.0, 1.0), 2.0) + 0.6 * pow(clamp(-H2.z, 0.0, 1.0), 2.0);
  vec3 c = mix(pow(max(base, vec3(1e-3)), vec3(0.6)), m.tint, 0.55);
  return c * m.sss * back * (0.15 + 0.85 * thin);
}

// A soft fuzz at a grazing angle, lit by the room smeared wide.
vec3 studioSheen(Mat m, vec3 n, vec3 base, vec3 key) {
  float g = pow(1.0 - clamp(n.z, 0.0, 1.0), 2.5);
  return mix(base, vec3(1.0), 0.4) * studioEnv(normalize(n + vec3(0.0, 0.0, 0.3)), key, 1.0) * g * m.sheen;
}

// All of it: what to add to a point's own colour. \`base\` is that colour (it tints what passes through),
// \`probe\` false off the silhouette, where there is nothing under the point to measure.
vec3 studioLight(Mat m, vec3 n, vec3 p, vec3 base, vec3 key, float ao, float sh, float reach, bool probe) {
  float thin = probe ? thinness(p, n, reach) : 0.5;
  vec3 spec = studioSpec(m, n, key) * ao * mix(0.55, 1.0, sh);
  return spec + studioThrough(m, n, thin, base) * mix(0.6, 1.0, ao) + studioSheen(m, n, base, key) * ao;
}
`;
