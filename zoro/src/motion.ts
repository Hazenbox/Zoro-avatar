/**
 * The motion core: the few primitives every animated number in the engine is
 * built from, so a value moves the same way wherever it lives.
 *
 * - `Spring`: a damped spring in the units you tune by ear, frequency in Hz and
 *   a damping ratio. It keeps its velocity, so anything that interrupts it
 *   (a new state, a poke) bends the motion instead of cutting it.
 * - `damp`: ease a value toward a target by a half-life, for things that
 *   should glide and never overshoot (glow, tint, gaze).
 * - `substeps`: the fixed fine steps a frame is cut into, so springs stay
 *   stable through a slow frame.
 * - `rng`: a seeded random stream. The same seed gives the same blinks,
 *   glances and flicks, and two avatars on one page can be told apart.
 * - `Timers`: "in 0.2 s, do this", counted on the engine's own clock rather
 *   than the browser's, so a paused avatar is paused and a test can run a
 *   minute of animation in a millisecond.
 * - `Emitter`: a small typed event bus for the beats of an animation.
 *
 * Nothing in here touches the DOM, the wall clock or `Math.random`.
 */

/** The longest a spring is stepped in one go, seconds. */
export const SUBSTEP = 1 / 120;

const TAU = Math.PI * 2;

/**
 * A damped harmonic spring. `freq` is how many times a second it would swing
 * with no damping; `damping` is a ratio: 0 never settles, below 1 overshoots
 * and rings, 1 settles as fast as it can without overshoot, above 1 is
 * sluggish. Stepped with semi-implicit Euler, which is stable for the fine
 * steps `substeps` gives.
 */
export class Spring {
  /** How fast it is moving, units per second. */
  v = 0;
  constructor(public x = 0) {}

  step(target: number, dt: number, freq: number, damping: number): number {
    const w = freq * TAU;
    this.v += (w * w * (target - this.x) - 2 * damping * w * this.v) * dt;
    this.x += this.v * dt;
    return this.x;
  }

  /** A push: adds to the velocity and lets the spring carry on from there. */
  kick(v: number) {
    this.v += v;
  }

  /** Jumps to a value and stops there. */
  set(x: number) {
    this.x = x;
    this.v = 0;
  }
}

/**
 * Calls `fn` once for each fine step of a frame of `dt` seconds, with the
 * step's length. Springs that depend on one another go in the same call, so
 * each sees the other's latest value.
 */
export function substeps(dt: number, fn: (h: number) => void) {
  const n = Math.max(1, Math.ceil(dt / SUBSTEP));
  const h = dt / n;
  for (let i = 0; i < n; i++) fn(h);
}

/**
 * Eases `x` toward `target` and returns the new value. After `halfLife`
 * seconds it has covered half the gap, after two half the rest, and so on;
 * the result does not depend on the frame rate.
 */
export function damp(x: number, target: number, dt: number, halfLife: number): number {
  return target + (x - target) * Math.pow(0.5, dt / halfLife);
}

/** A seeded random stream, 0 up to 1 (mulberry32). The same seed always gives the same numbers. */
export function rng(seed: number): () => number {
  let a = (seed * 4294967296) >>> 0 || 0x9e3779b9;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * A soft limb: a short chain of point masses hung from an anchor that moves.
 * Each node is pulled toward where it would hang if nothing were moving (one
 * segment further along the rest direction from the node before it), by a
 * spring of its own, and is then held its segment's length from that node.
 * The anchor carries the chain with it at once, but the nodes lag and swing
 * past, the tip most, so the limb trails behind the body and whips back like
 * a ribbon. Nothing is keyframed; how it moves comes from how the body does.
 *
 * Everything is in one plane, in the units of the caller's choosing (the same
 * for positions and `seg`). Step it in the small steps `substeps` gives.
 */
export class Chain {
  readonly x: number[];
  readonly y: number[];
  readonly vx: number[];
  readonly vy: number[];
  private placed = false;

  constructor(readonly nodes: number) {
    this.x = Array(nodes).fill(0);
    this.y = Array(nodes).fill(0);
    this.vx = Array(nodes).fill(0);
    this.vy = Array(nodes).fill(0);
  }

  /** Lets go of where it was: the next step starts it hanging at rest again. */
  forget() {
    this.placed = false;
  }

  /** Puts every node where it hangs at rest, and stops it. */
  reset(ax: number, ay: number, dx: number, dy: number, seg: number) {
    for (let i = 0; i < this.nodes; i++) {
      this.x[i] = ax + dx * seg * (i + 1);
      this.y[i] = ay + dy * seg * (i + 1);
      this.vx[i] = this.vy[i] = 0;
    }
    this.placed = true;
  }

  /**
   * Moves the chain on by `h` seconds. `(ax, ay)` is where it hangs from now,
   * `(dx, dy)` the unit direction it points at rest, `seg` each segment's
   * length; `freq` and `damping` give every node its spring (one entry each). A joint
   * never folds further than `maxBend` radians from straight, so a limb whips into a
   * curve and never doubles back on itself.
   */
  step(
    ax: number, ay: number, dx: number, dy: number, seg: number, h: number,
    freq: readonly number[], damping: readonly number[], maxBend = Math.PI,
  ) {
    if (!this.placed) this.reset(ax, ay, dx, dy, seg);
    let px = ax;
    let py = ay;
    let qx = ax; // the point before the one before: what a joint is bent against
    let qy = ay;
    for (let i = 0; i < this.nodes; i++) {
      const w = (freq[i] ?? freq[freq.length - 1]) * TAU;
      const z = damping[i] ?? damping[damping.length - 1];
      const rx = px + dx * seg;
      const ry = py + dy * seg;
      this.vx[i] += (w * w * (rx - this.x[i]) - 2 * z * w * this.vx[i]) * h;
      this.vy[i] += (w * w * (ry - this.y[i]) - 2 * z * w * this.vy[i]) * h;
      this.x[i] += this.vx[i] * h;
      this.y[i] += this.vy[i] * h;
      // Held its length from the node before, and not moving any further away from it.
      let ox = this.x[i] - px;
      let oy = this.y[i] - py;
      const len = Math.hypot(ox, oy) || 1e-9;
      ox /= len;
      oy /= len;
      // Not folded further than the joint allows, measured against the segment before it.
      if (i > 0 && maxBend < Math.PI) {
        const bx = px - qx;
        const by = py - qy;
        const bl = Math.hypot(bx, by) || 1e-9;
        const ux = bx / bl;
        const uy = by / bl;
        const turn = Math.atan2(ux * oy - uy * ox, ux * ox + uy * oy);
        if (Math.abs(turn) > maxBend) {
          const a = Math.atan2(uy, ux) + Math.sign(turn) * maxBend;
          ox = Math.cos(a);
          oy = Math.sin(a);
        }
      }
      this.x[i] = px + ox * seg;
      this.y[i] = py + oy * seg;
      const out = this.vx[i] * ox + this.vy[i] * oy;
      if (out > 0) {
        this.vx[i] -= out * ox;
        this.vy[i] -= out * oy;
      }
      qx = px;
      qy = py;
      px = this.x[i];
      py = this.y[i];
    }
  }
}

interface Timer {
  at: number;
  fn: () => void;
}

/** Things to do later, counted in the seconds the engine is stepped by. */
export class Timers {
  private now = 0;
  private pending: Timer[] = [];

  /** Runs `fn` after `seconds` of engine time. Returns a function that cancels it. */
  after(seconds: number, fn: () => void): () => void {
    const timer = { at: this.now + Math.max(0, seconds), fn };
    this.pending.push(timer);
    return () => {
      const i = this.pending.indexOf(timer);
      if (i >= 0) this.pending.splice(i, 1);
    };
  }

  /** Moves time on by `dt` and runs whatever has come due, earliest first. */
  advance(dt: number) {
    this.now += dt;
    if (!this.pending.length) return;
    const due = this.pending.filter((t) => t.at <= this.now).sort((a, b) => a.at - b.at);
    if (!due.length) return;
    this.pending = this.pending.filter((t) => t.at > this.now);
    for (const t of due) t.fn();
  }

  clear() {
    this.pending = [];
  }

  get size() {
    return this.pending.length;
  }
}

/** A small typed event bus. `Events` maps each event's name to what it carries. */
export class Emitter<Events extends object> {
  private listeners = new Map<keyof Events, Set<(value: never) => void>>();

  /** Subscribes to an event. Returns the function that unsubscribes. */
  on<K extends keyof Events>(event: K, fn: (value: Events[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(fn as (value: never) => void);
    return () => set.delete(fn as (value: never) => void);
  }

  emit<K extends keyof Events>(event: K, value: Events[K]) {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const fn of [...set]) (fn as (value: Events[K]) => void)(value);
  }

  clear() {
    this.listeners.clear();
  }
}
