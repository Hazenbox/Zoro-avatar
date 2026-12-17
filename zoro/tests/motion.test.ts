import { describe, expect, test } from "vitest";
import { Chain, Emitter, SUBSTEP, Spring, Timers, damp, rng, substeps } from "../src";

/** Steps a spring toward `target` for `seconds` at `fps`, returning every position. */
function trace(spring: Spring, target: number, seconds: number, freq: number, damping: number, fps = 60) {
  const out: number[] = [];
  for (let i = 0; i < seconds * fps; i++) {
    substeps(1 / fps, (h) => spring.step(target, h, freq, damping));
    out.push(spring.x);
  }
  return out;
}

describe("Spring", () => {
  test("critically damped: arrives without overshooting", () => {
    const xs = trace(new Spring(0), 1, 3, 2, 1);
    expect(Math.max(...xs)).toBeLessThanOrEqual(1 + 1e-9);
    expect(xs[xs.length - 1]).toBeCloseTo(1, 3);
  });

  test("under-damped: overshoots, rings, then settles", () => {
    const xs = trace(new Spring(0), 1, 6, 2, 0.25);
    expect(Math.max(...xs)).toBeGreaterThan(1.3);
    expect(xs[xs.length - 1]).toBeCloseTo(1, 2);
  });

  test("over-damped: slower than critical, still no overshoot", () => {
    const slow = trace(new Spring(0), 1, 1, 2, 2);
    const critical = trace(new Spring(0), 1, 1, 2, 1);
    expect(slow[slow.length - 1]).toBeLessThan(critical[critical.length - 1]);
    expect(Math.max(...slow)).toBeLessThanOrEqual(1);
  });

  test("undamped, it swings at the frequency you gave it", () => {
    const fps = 240;
    const xs = trace(new Spring(1), 0, 2, 2, 0, fps);
    // Released from rest it first crosses zero a quarter of a period in (0.125 s at 2 Hz), then every half period.
    const crossings = xs.flatMap((x, i) => (i && xs[i - 1] > 0 !== x > 0 ? [i / fps] : []));
    expect(crossings[0]).toBeCloseTo(0.125, 1);
    expect(crossings[1] - crossings[0]).toBeCloseTo(0.25, 1);
  });

  test("a kick keeps its momentum: the motion bends instead of cutting", () => {
    const s = new Spring(0);
    trace(s, 1, 0.2, 2, 0.6);
    const before = s.v;
    const x = s.x;
    s.kick(3);
    expect(s.v).toBeCloseTo(before + 3, 9);
    expect(s.x).toBe(x);
    // Moving the target is not a jump either: position and velocity carry over.
    substeps(1 / 60, (h) => s.step(-5, h, 2, 0.6));
    expect(Math.abs(s.x - x)).toBeLessThan(0.15);
  });

  test("set jumps and stops", () => {
    const s = new Spring(2);
    s.kick(5);
    s.set(0.5);
    expect(s.x).toBe(0.5);
    expect(s.v).toBe(0);
  });

  test("stays finite and settles at stiff settings and at a slow frame rate", () => {
    const s = new Spring(0);
    const xs = trace(s, 1, 10, 6, 0.3, 10);
    expect(xs.every(Number.isFinite)).toBe(true);
    expect(xs[xs.length - 1]).toBeCloseTo(1, 3);
  });

  test("the result barely depends on the frame rate", () => {
    const a = trace(new Spring(0), 1, 1, 1.5, 0.5, 30);
    const b = trace(new Spring(0), 1, 1, 1.5, 0.5, 144);
    expect(a[a.length - 1]).toBeCloseTo(b[b.length - 1], 2);
  });
});

describe("substeps", () => {
  test("cuts a frame into steps no longer than SUBSTEP that add up to it", () => {
    for (const dt of [1 / 240, 1 / 120, 1 / 60, 1 / 30, 0.1]) {
      const hs: number[] = [];
      substeps(dt, (h) => hs.push(h));
      expect(hs.length).toBe(Math.max(1, Math.ceil(dt / SUBSTEP)));
      expect(hs.reduce((a, b) => a + b, 0)).toBeCloseTo(dt, 12);
      expect(Math.max(...hs)).toBeLessThanOrEqual(SUBSTEP + 1e-12);
    }
  });

  test("a zero-length frame still runs once, with a zero step", () => {
    const hs: number[] = [];
    substeps(0, (h) => hs.push(h));
    expect(hs).toEqual([0]);
  });
});

describe("damp", () => {
  test("covers half the gap in one half-life, and half the rest in the next", () => {
    expect(damp(0, 1, 0.2, 0.2)).toBeCloseTo(0.5, 12);
    expect(damp(0, 1, 0.4, 0.2)).toBeCloseTo(0.75, 12);
  });

  test("one long step equals many short ones", () => {
    let x = 0;
    for (let i = 0; i < 60; i++) x = damp(x, 1, 1 / 60, 0.3);
    expect(x).toBeCloseTo(damp(0, 1, 1, 0.3), 9);
  });

  test("never overshoots, and a zero step changes nothing", () => {
    expect(damp(0, 1, 100, 0.1)).toBeLessThanOrEqual(1);
    expect(damp(0.3, 1, 0, 0.1)).toBeCloseTo(0.3, 12);
  });
});

describe("rng", () => {
  test("the same seed gives the same stream", () => {
    const a = rng(0.42);
    const b = rng(0.42);
    for (let i = 0; i < 100; i++) expect(a()).toBe(b());
  });

  test("different seeds give different streams", () => {
    const a = Array.from({ length: 8 }, rng(0.1));
    const b = Array.from({ length: 8 }, rng(0.2));
    expect(a).not.toEqual(b);
  });

  test("values are in [0, 1) and spread evenly", () => {
    const r = rng(0.7);
    const xs = Array.from({ length: 5000 }, r);
    expect(xs.every((x) => x >= 0 && x < 1)).toBe(true);
    expect(xs.reduce((a, b) => a + b, 0) / xs.length).toBeGreaterThan(0.47);
    expect(xs.reduce((a, b) => a + b, 0) / xs.length).toBeLessThan(0.53);
    // Ten buckets, none empty or hugely over-full.
    const buckets = Array(10).fill(0);
    for (const x of xs) buckets[Math.floor(x * 10)]++;
    expect(Math.min(...buckets)).toBeGreaterThan(400);
    expect(Math.max(...buckets)).toBeLessThan(600);
  });

  test("seed 0 and a negative seed work", () => {
    expect(Number.isFinite(rng(0)())).toBe(true);
    expect(Number.isFinite(rng(-3.5)())).toBe(true);
  });
});

describe("Timers", () => {
  test("fires when due, not before, in time order", () => {
    const t = new Timers();
    const log: string[] = [];
    t.after(0.3, () => log.push("c"));
    t.after(0.1, () => log.push("a"));
    t.after(0.2, () => log.push("b"));
    t.advance(0.05);
    expect(log).toEqual([]);
    t.advance(0.2);
    expect(log).toEqual(["a", "b"]);
    t.advance(0.1);
    expect(log).toEqual(["a", "b", "c"]);
    expect(t.size).toBe(0);
  });

  test("a big step runs everything due, earliest first", () => {
    const t = new Timers();
    const log: number[] = [];
    for (const s of [0.5, 0.1, 0.3]) t.after(s, () => log.push(s));
    t.advance(1);
    expect(log).toEqual([0.1, 0.3, 0.5]);
  });

  test("a paused clock fires nothing", () => {
    const t = new Timers();
    let fired = 0;
    t.after(0.1, () => fired++);
    for (let i = 0; i < 100; i++) t.advance(0);
    expect(fired).toBe(0);
  });

  test("can be cancelled, and cleared", () => {
    const t = new Timers();
    let fired = 0;
    const cancel = t.after(0.1, () => fired++);
    t.after(0.1, () => fired++);
    cancel();
    t.advance(0.2);
    expect(fired).toBe(1);
    t.after(0.1, () => fired++);
    t.clear();
    t.advance(1);
    expect(fired).toBe(1);
  });

  test("one scheduled from inside a callback waits for a later step", () => {
    const t = new Timers();
    const log: string[] = [];
    t.after(0.1, () => {
      log.push("first");
      t.after(0, () => log.push("second"));
    });
    t.advance(0.1);
    expect(log).toEqual(["first"]);
    t.advance(0.01);
    expect(log).toEqual(["first", "second"]);
  });
});

describe("Emitter", () => {
  type E = { beat: string; n: number };

  test("delivers to every listener, with the value", () => {
    const e = new Emitter<E>();
    const got: string[] = [];
    e.on("beat", (v) => got.push(`a:${v}`));
    e.on("beat", (v) => got.push(`b:${v}`));
    e.emit("beat", "land");
    expect(got).toEqual(["a:land", "b:land"]);
  });

  test("events are separate, and unsubscribing stops delivery", () => {
    const e = new Emitter<E>();
    let beats = 0;
    let ns = 0;
    const off = e.on("beat", () => beats++);
    e.on("n", () => ns++);
    e.emit("beat", "x");
    off();
    e.emit("beat", "x");
    e.emit("n", 1);
    expect([beats, ns]).toEqual([1, 1]);
  });

  test("a listener may unsubscribe itself while it is called", () => {
    const e = new Emitter<E>();
    const log: number[] = [];
    const off = e.on("n", () => {
      log.push(1);
      off();
    });
    e.on("n", () => log.push(2));
    e.emit("n", 0);
    e.emit("n", 0);
    expect(log).toEqual([1, 2, 2]);
  });
});

describe("Chain", () => {
  const F = [2.2, 3];
  const Z = [0.3, 0.2];
  /** Hangs a two-node chain from (ax, ay), pointing down, and runs `seconds` with the anchor given by `anchor(t)`. */
  function hang(seconds: number, anchor: (t: number) => [number, number], fps = 120) {
    const c = new Chain(2);
    const seg = 0.5;
    const out: { tip: [number, number]; mid: [number, number]; at: [number, number] }[] = [];
    const [ax0, ay0] = anchor(0);
    c.reset(ax0, ay0, 0, 1, seg);
    for (let i = 1; i <= seconds * fps; i++) {
      const [ax, ay] = anchor(i / fps);
      substeps(1 / fps, (h) => c.step(ax, ay, 0, 1, seg, h, F, Z));
      out.push({ tip: [c.x[1], c.y[1]], mid: [c.x[0], c.y[0]], at: [ax, ay] });
    }
    return { c, out, seg };
  }

  test("hung from an anchor that is not moving, it does not move", () => {
    const { c, out } = hang(2, () => [1, 2]);
    expect(out.every((o) => Math.abs(o.tip[0] - 1) < 1e-9 && Math.abs(o.tip[1] - 3) < 1e-9)).toBe(true);
    expect(Math.hypot(...c.vx, ...c.vy)).toBeLessThan(1e-9);
  });

  test("every segment keeps its length through any motion", () => {
    const { out, seg } = hang(4, (t) => [Math.sin(t * 9) * 0.6, Math.cos(t * 5) * 0.3]);
    for (const o of out) {
      expect(Math.hypot(o.mid[0] - o.at[0], o.mid[1] - o.at[1])).toBeCloseTo(seg, 9);
      expect(Math.hypot(o.tip[0] - o.mid[0], o.tip[1] - o.mid[1])).toBeCloseTo(seg, 9);
    }
  });

  test("when the anchor jumps sideways the tip trails behind it, then swings back to hang", () => {
    const { out } = hang(3, (t) => [t > 0.5 ? 0.8 : 0, 0]);
    const justAfter = out[Math.round(0.55 * 120)];
    // The anchor is 0.8 along; the tip is still back toward where it was.
    expect(justAfter.tip[0]).toBeLessThan(justAfter.at[0] - 0.2);
    const end = out[out.length - 1];
    expect(end.tip[0]).toBeCloseTo(0.8, 2);
    expect(end.tip[1]).toBeCloseTo(1, 2);
  });

  test("the tip lags further than the middle, and swings past it", () => {
    const { out } = hang(4, (t) => [t > 0.5 ? 0.8 : 0, 0]);
    const trail = (o: (typeof out)[number], k: "tip" | "mid") => o.at[0] - o[k][0];
    const early = out[Math.round(0.6 * 120)];
    expect(trail(early, "tip")).toBeGreaterThan(trail(early, "mid"));
    // After the lag it overshoots the anchor's side at some point.
    expect(Math.min(...out.slice(Math.round(0.6 * 120)).map((o) => trail(o, "tip")))).toBeLessThan(-0.02);
  });

  test("on a body that turns, the limb trails behind the turn, and trails more the faster it turns", () => {
    // The anchor is the centre of a body turning at `w` rad/s; the limb's rest direction turns with it.
    const lag = (w: number) => {
      const c = new Chain(2);
      const seg = 0.5;
      c.reset(0, 0, 0, 1, seg);
      let t = 0;
      let worst = 0;
      for (let i = 0; i < 240; i++) {
        t += 1 / 120;
        const a = w * t;
        const d: [number, number] = [-Math.sin(a), Math.cos(a)];
        substeps(1 / 120, (h) => c.step(0, 0, d[0], d[1], seg, h, F, Z));
        // How far round the tip is, signed against the turn.
        const tipAngle = Math.atan2(-c.x[1], c.y[1]);
        worst = Math.max(worst, Math.sign(w) * (a - tipAngle));
      }
      return worst;
    };
    expect(lag(6)).toBeGreaterThan(0.3);
    expect(lag(-6)).toBeGreaterThan(0.3);
    expect(lag(6)).toBeGreaterThan(lag(2));
  });

  test("a joint never folds further than it is allowed, even when the anchor is thrown about", () => {
    const c = new Chain(2);
    const seg = 0.5;
    c.reset(0, 0, 0, 1, seg);
    let worst = 0;
    let shortest = Infinity;
    for (let i = 1; i <= 120 * 6; i++) {
      const t = i / 120;
      const ax = Math.sin(t * 17) * 1.5;
      const ay = Math.cos(t * 13) * 1.5;
      substeps(1 / 120, (h) => c.step(ax, ay, 0, 1, seg, h, F, Z, 1.1));
      const u = [c.x[0] - ax, c.y[0] - ay];
      const v = [c.x[1] - c.x[0], c.y[1] - c.y[0]];
      worst = Math.max(worst, Math.abs(Math.atan2(u[0] * v[1] - u[1] * v[0], u[0] * v[0] + u[1] * v[1])));
      shortest = Math.min(shortest, Math.hypot(c.x[1] - ax, c.y[1] - ay));
    }
    expect(worst).toBeLessThanOrEqual(1.1 + 1e-6);
    // So the root-to-tip chord can never close up to nothing and flip.
    expect(shortest).toBeGreaterThan(2 * seg * Math.cos(1.1 / 2) - 1e-6);
  });

  test("stays finite when the anchor is thrown around", () => {
    const { out } = hang(6, (t) => [Math.sin(t * 40) * 3, Math.cos(t * 33) * 3]);
    expect(out.every((o) => o.tip.every(Number.isFinite))).toBe(true);
  });
});
