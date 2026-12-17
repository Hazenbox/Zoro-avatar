/**
 * Pose tables: what each state asks of a figure's joints, as data.
 *
 * A table names the figure's channels (an arm's lift, a lean, how high its ears
 * stand) and says, for each state, where a few of them should be; the rest stay
 * where the table's rest puts them. The figure's springs then chase the numbers
 * `solvePose` gives, so a state is a row here, not a branch of an `if` in every
 * figure that has to know it, and a new state is a new row.
 *
 * Layers are applied in order, each seeing what the one before left:
 *
 *   rest, then the state's layer (and a stand-in emote's state over it), then the
 *   emote's layer, then `always`.
 *
 * A value is a number, or a function of the moment (`t`, how open its mouth is,
 * how fast it is bobbing, whatever the figure's context carries) and of the value
 * so far, so a layer can replace a channel or add to it.
 */

import type { MascotState } from "./zoro";

/** A channel's value: held, or worked out from the moment (and the value so far). */
export type Value<C> = number | ((c: C, soFar: number) => number);

/** One layer of a pose: the channels it speaks for. */
export type Layer<K extends string, C> = Partial<Record<K, Value<C>>>;

export interface PoseTable<K extends string, C> {
  /** Where every channel sits when nothing says otherwise. */
  rest: Record<K, Value<C>>;
  /** What each state asks for. A state left out asks for nothing. */
  states: Partial<Record<MascotState, Layer<K, C>>>;
  /** An emote that shows another state's pose over the real one's: where that state speaks, it wins; where it is silent, the real state's pose still shows. */
  standIn?: Partial<Record<string, MascotState>>;
  /** Poses laid over whatever the state chose, keyed by emote. */
  emotes?: Partial<Record<string, Layer<K, C>>>;
  /** Laid over everything last: the sway that goes with every pose. */
  always?: Layer<K, C>;
}

/** A value that adds to what is there instead of replacing it. */
export const add =
  <C>(v: Value<C>): ((c: C, soFar: number) => number) =>
  (c, soFar) =>
    soFar + (typeof v === "function" ? v(c, soFar) : v);

/** `base + amp · sin(rate · t + phase)`: a sway, its rate in radians a second. */
export const wave =
  <C extends { t: number }>(base: number, amp: number, rate: number, phase = 0): ((c: C) => number) =>
  (c) =>
    base + amp * Math.sin(c.t * rate + phase);

const solve = <C>(v: Value<C>, c: C, soFar: number) => (typeof v === "function" ? v(c, soFar) : v);

/**
 * Every channel's target for a state (and an emote, if one is showing), at the
 * moment `ctx` describes.
 */
export function solvePose<K extends string, C>(table: PoseTable<K, C>, state: MascotState, emote: string | null, ctx: C): Record<K, number> {
  const out = {} as Record<K, number>;
  for (const k of Object.keys(table.rest) as K[]) out[k] = solve(table.rest[k], ctx, 0);
  const apply = (layer: Layer<K, C> | undefined) => {
    if (!layer) return;
    for (const k of Object.keys(layer) as K[]) out[k] = solve(layer[k] as Value<C>, ctx, out[k]);
  };
  const stand = emote ? table.standIn?.[emote] : undefined;
  apply(table.states[state]);
  if (stand) apply(table.states[stand]);
  if (emote) apply(table.emotes?.[emote]);
  apply(table.always);
  return out;
}
