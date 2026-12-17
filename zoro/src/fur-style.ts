/**
 * Zoro's fur, as art-directable settings: a few presets, each modelled on a
 * real plush fabric, and every number behind them, which the playground's fur
 * settings can tune one by one.
 *
 * The presets come out of research into real plush fabrics: Plush is a plush toy's soft pile, curving
 * fibres gathered into small fluffy tufts with light tips; Shaggy is a long, coarse, curly shag,
 * its strands like loose yarn; Silky is long short-pile faux fur, combed away from its face, with
 * locks and a sparse layer of longer guard hairs; Minky is the short, dense,
 * directional pile of minky fabric; Pompom is faux mink, soft and radial
 * with a glowing edge. A look stores its preset and only the settings that
 * differ from it, so a preset can be improved later without losing anyone's
 * tweaks.
 */

export type FurStyle = "plush" | "shaggy" | "silky" | "minky" | "pompom";

export const FUR_STYLES: readonly FurStyle[] = ["plush", "shaggy", "silky", "minky", "pompom"];

export const FUR_STYLE_LABEL: Record<FurStyle, string> = {
  plush: "Plush",
  shaggy: "Shaggy",
  silky: "Silky",
  minky: "Minky",
  pompom: "Pompom",
};

export const FUR_STYLE_HINT: Record<FurStyle, string> = {
  plush: "Soft, fluffy tufts, like a plush toy's",
  shaggy: "Long, coarse, curly shag",
  silky: "Long short-pile faux fur, combed from its face",
  minky: "Short, dense, directional minky pile",
  pompom: "Faux mink: radial, soft, glowing edge",
};

export type FurGroup = "Groom" | "Shading" | "Edge" | "Light";

interface Spec {
  label: string;
  group: FurGroup;
  /** A range, a choice between named options, or on/off. */
  kind: "range" | "choice" | "toggle";
  min: number;
  max: number;
  step: number;
  options?: readonly string[];
  /** Shown as a percentage, in degrees, in R, or as is. */
  unit?: "%" | "°" | "R" | "×" | "±";
  hint: string;
  presets: Record<FurStyle, number>;
}

/**
 * Every setting, in the order the settings show them. The order is also each
 * setting's slot in the shader's parameter array (body-gl), so
 * only ever add to the end.
 */
export const FUR_PARAMS = {
  length: {
    label: "Pile length", group: "Groom", kind: "range", min: 0.02, max: 0.14, step: 0.005, unit: "R",
    hint: "How long the hairs are, as a share of its radius.",
    presets: { plush: 0.098, shaggy: 0.14, silky: 0.08, minky: 0.035, pompom: 0.11 },
  },
  density: {
    label: "Density", group: "Groom", kind: "range", min: 0.5, max: 1.6, step: 0.05, unit: "×",
    hint: "Hairs per area. Denser reads finer and more opaque.",
    presets: { plush: 0.8, shaggy: 0.6, silky: 1.6, minky: 1.3, pompom: 1.1 },
  },
  flow: {
    label: "Flow", group: "Groom", kind: "choice", min: 0, max: 2, step: 1, options: ["From face", "Downward", "Whorl"],
    hint: "Which way the hair is combed.",
    presets: { plush: 1, shaggy: 0, silky: 0, minky: 1, pompom: 2 },
  },
  spread: {
    label: "Flow spread", group: "Groom", kind: "range", min: 0, max: 45, step: 1, unit: "°",
    hint: "How far single hairs stray from the combed direction.",
    presets: { plush: 8, shaggy: 28, silky: 10, minky: 6, pompom: 16 },
  },
  wave: {
    label: "Wave", group: "Groom", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "A gentle curve along each strand.",
    presets: { plush: 0.65, shaggy: 0.75, silky: 0.35, minky: 0.1, pompom: 0.25 },
  },
  locks: {
    label: "Locks", group: "Groom", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "How strongly hair gathers into locks, and those into smaller clumps.",
    presets: { plush: 0.8, shaggy: 1, silky: 0.55, minky: 0.15, pompom: 0.25 },
  },
  lockSize: {
    label: "Lock size", group: "Groom", kind: "range", min: 0.04, max: 0.16, step: 0.005, unit: "R",
    hint: "The size of the big locks; the smaller clumps are a third of it.",
    presets: { plush: 0.11, shaggy: 0.14, silky: 0.08, minky: 0.05, pompom: 0.1 },
  },
  guard: {
    label: "Guard hairs", group: "Groom", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "A sparse layer of longer, finer strands over the pile: what reads as fluffy.",
    presets: { plush: 0.3, shaggy: 0.5, silky: 0.35, minky: 0.15, pompom: 0.2 },
  },
  guardLength: {
    label: "Guard length", group: "Groom", kind: "range", min: 1, max: 3, step: 0.05, unit: "×",
    hint: "Guard hairs' length against the pile's.",
    presets: { plush: 1.25, shaggy: 1.25, silky: 1.15, minky: 1.2, pompom: 1.3 },
  },
  strays: {
    label: "Strays", group: "Edge", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "Loose hairs standing out of its silhouette.",
    presets: { plush: 0.05, shaggy: 0.15, silky: 0.15, minky: 0.15, pompom: 0.35 },
  },
  softEdge: {
    label: "Soft edge", group: "Edge", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "How gradually its outline melts into the background.",
    presets: { plush: 0.25, shaggy: 0.1, silky: 0.4, minky: 0.25, pompom: 0.8 },
  },
  depth: {
    label: "Root depth", group: "Shading", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "Shade down at the roots, between the hairs.",
    presets: { plush: 0.32, shaggy: 0.9, silky: 0.5, minky: 0.35, pompom: 0.3 },
  },
  richness: {
    label: "Rich shadows", group: "Shading", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "Shadows deepen and warm in colour instead of going grey.",
    presets: { plush: 0.85, shaggy: 1, silky: 0.6, minky: 0.5, pompom: 0.4 },
  },
  tips: {
    label: "Light tips", group: "Shading", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "Hair tips paler and more translucent than their roots.",
    presets: { plush: 0.55, shaggy: 0.45, silky: 0.5, minky: 0.35, pompom: 0.45 },
  },
  sheen: {
    label: "Sheen", group: "Shading", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "The soft fabric glow of the pile where it turns from the light.",
    presets: { plush: 0.45, shaggy: 0.3, silky: 0.35, minky: 0.6, pompom: 0.5 },
  },
  shine: {
    label: "Strand shine", group: "Shading", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "A highlight along each visible strand.",
    presets: { plush: 0.2, shaggy: 0.4, silky: 0.5, minky: 0.2, pompom: 0.25 },
  },
  variation: {
    label: "Colour variation", group: "Shading", kind: "range", min: 0, max: 0.15, step: 0.01, unit: "±",
    hint: "Each strand a touch lighter or darker than its neighbours.",
    presets: { plush: 0.1, shaggy: 0.12, silky: 0.1, minky: 0.06, pompom: 0.07 },
  },
  keyAngle: {
    label: "Key light", group: "Light", kind: "range", min: -150, max: 150, step: 5, unit: "°",
    hint: "Where the main light comes from, round it: 0 is overhead, 90 the right.",
    presets: { plush: 40, shaggy: 40, silky: 40, minky: 40, pompom: 40 },
  },
  fill: {
    label: "Fill light", group: "Light", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "A cool light from the other side, softening the shadows.",
    presets: { plush: 0.55, shaggy: 0.5, silky: 0.45, minky: 0.45, pompom: 0.45 },
  },
  backlight: {
    label: "Back light", group: "Light", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "Light from behind shining through the edge fibres: the glowing halo.",
    presets: { plush: 0.6, shaggy: 0.5, silky: 0.5, minky: 0.3, pompom: 0.7 },
  },
  exposure: {
    label: "Exposure", group: "Light", kind: "range", min: 0.6, max: 1.6, step: 0.05, unit: "×",
    hint: "Overall brightness.",
    presets: { plush: 1.12, shaggy: 1.15, silky: 1, minky: 1, pompom: 1.05 },
  },
  filmic: {
    label: "Filmic tone", group: "Light", kind: "toggle", min: 0, max: 1, step: 1,
    hint: "Roll bright light off softly, as a camera does (Khronos PBR Neutral).",
    presets: { plush: 1, shaggy: 1, silky: 1, minky: 1, pompom: 1 },
  },
  curl: {
    label: "Curl", group: "Groom", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "How much the long strands kink and curl along their length.",
    presets: { plush: 0.6, shaggy: 1, silky: 0, minky: 0, pompom: 0 },
  },
  thickness: {
    label: "Strand thickness", group: "Groom", kind: "range", min: 1, max: 14, step: 0.25, unit: "×",
    hint: "How thick the long strands are: fine hair at 1, yarn-like shag toward 14.",
    presets: { plush: 10, shaggy: 8, silky: 1, minky: 1, pompom: 1 },
  },
  lockShade: {
    label: "Lock shade", group: "Shading", kind: "range", min: 0, max: 1, step: 0.05, unit: "%",
    hint: "How deep the creases between locks fall and how bright their crests catch: a shag's clumps read from afar.",
    presets: { plush: 0.4, shaggy: 0.8, silky: 0.3, minky: 0.3, pompom: 0.3 },
  },
} satisfies Record<string, Spec>;

export type FurParam = keyof typeof FUR_PARAMS;

export const FUR_PARAM_KEYS = Object.keys(FUR_PARAMS) as FurParam[];

export const FUR_GROUPS: readonly FurGroup[] = ["Groom", "Shading", "Edge", "Light"];

export function furSpec(key: FurParam): Spec {
  return FUR_PARAMS[key];
}

/** Only the settings that differ from the preset. */
export type FurTune = Partial<Record<FurParam, number>>;

export function furStyleOf(value: unknown, fallback: FurStyle = "silky"): FurStyle {
  return FUR_STYLES.includes(value as FurStyle) ? (value as FurStyle) : fallback;
}

/** Tweaks from untrusted input: known settings only, each clamped to its range and step. */
export function furTuneOf(value: unknown): FurTune {
  const out: FurTune = {};
  if (!value || typeof value !== "object" || Array.isArray(value)) return out;
  for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
    if (!(k in FUR_PARAMS) || typeof v !== "number" || !Number.isFinite(v)) continue;
    const s = FUR_PARAMS[k as FurParam] as Spec;
    const snapped = Math.round((Math.min(s.max, Math.max(s.min, v)) - s.min) / s.step) * s.step + s.min;
    out[k as FurParam] = Number(snapped.toFixed(4));
  }
  return out;
}

/** Every setting's value: the preset's, with the tweaks on top. */
export function furValues(style: FurStyle, tune: FurTune): Record<FurParam, number> {
  const out = {} as Record<FurParam, number>;
  for (const k of FUR_PARAM_KEYS) out[k] = tune?.[k] ?? (FUR_PARAMS[k] as Spec).presets[style];
  return out;
}

/** The values in slot order, for the shader. */
export function furVector(style: FurStyle, tune: FurTune): number[] {
  const v = furValues(style, tune);
  return FUR_PARAM_KEYS.map((k) => v[k]);
}

/** A tweak that equals the preset is no tweak: drop it, so the look stays small. */
export function withTweak(style: FurStyle, tune: FurTune, key: FurParam, value: number): FurTune {
  const next = furTuneOf({ ...tune, [key]: value });
  if (next[key] === (FUR_PARAMS[key] as Spec).presets[style]) delete next[key];
  return next;
}

export function sameTune(a: FurTune, b: FurTune): boolean {
  return FUR_PARAM_KEYS.every((k) => a[k] === b[k]);
}
