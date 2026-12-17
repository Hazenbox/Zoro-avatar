import { describe, expect, test } from "vitest";
import { MASCOT_STATES, add, solvePose, wave, type MascotState, type PoseTable } from "../src";
import { GHOST_POSE, ORB_POSE } from "../src/poses";

const STATES = Object.keys(MASCOT_STATES) as MascotState[];

type Ctx = { t: number; level: number };
type Ch = "a" | "b" | "c";

const table: PoseTable<Ch, Ctx> = {
  rest: { a: 1, b: (c) => c.level, c: 0 },
  states: {
    happy: { a: 10, c: add(5) },
    thinking: { a: 20, b: (_c, soFar) => soFar * 2 },
    sleeping: { c: add(-1) },
  },
  standIn: { heart: "happy" },
  emotes: { wide: { a: 99 } },
  always: { c: add((c) => c.t) },
};
const ctx: Ctx = { t: 0.5, level: 3 };

describe("solvePose", () => {
  test("with nothing asked, every channel is at rest (numbers held, functions worked out)", () => {
    expect(solvePose(table, "idle", null, ctx)).toEqual({ a: 1, b: 3, c: 0.5 });
  });

  test("a state's layer replaces the channels it names, and leaves the others", () => {
    const p = solvePose(table, "happy", null, ctx);
    expect(p.a).toBe(10);
    expect(p.b).toBe(3);
  });

  test("a value can add to what is there, or build on it", () => {
    expect(solvePose(table, "happy", null, ctx).c).toBeCloseTo(5.5, 12);
    expect(solvePose(table, "sleeping", null, ctx).c).toBeCloseTo(-0.5, 12);
    expect(solvePose(table, "thinking", null, ctx).b).toBe(6);
  });

  test("an emote lays its own layer over the state's", () => {
    expect(solvePose(table, "thinking", "wide", ctx).a).toBe(99);
    expect(solvePose(table, "thinking", "wide", ctx).b).toBe(6);
  });

  test("a stand-in emote shows its state's pose over the real one: where it speaks it wins, where it is silent the real state shows", () => {
    const p = solvePose(table, "thinking", "heart", ctx);
    expect(p.a).toBe(10); // happy speaks for a
    expect(p.b).toBe(6); // happy is silent on b, so thinking's doubling shows
  });

  test("`always` goes last, whatever the state", () => {
    for (const s of ["idle", "happy", "thinking"] as MascotState[]) {
      expect(solvePose(table, s, null, { t: 2, level: 0 }).c).toBeGreaterThanOrEqual(2 - 1e-12);
    }
  });

  test("an emote nobody has a row for changes nothing", () => {
    expect(solvePose(table, "idle", "wink", ctx)).toEqual(solvePose(table, "idle", null, ctx));
  });

  test("wave is base + amp · sin(rate · t + phase)", () => {
    expect(wave(1, 2, 3, 0.5)({ t: 0.7 })).toBeCloseTo(1 + 2 * Math.sin(0.7 * 3 + 0.5), 12);
  });
});

describe("the figures' tables", () => {
  const tables = [
    ["orb", ORB_POSE, (t: number, still: boolean) => ({ t, still, mouth: 0.5, burst: 0.5, tilt: 0.1, face: 0.26 })],
    ["ghost", GHOST_POSE, (t: number, still: boolean) => ({ t, still, mouth: 0.5, vy: 0.2, tilt: 0.1, pitch: 0.3 })],
  ] as const;

  test.each(tables)("%s: every row is for a real state, and names only channels the table has", (_name, tbl) => {
    const channels = Object.keys(tbl.rest);
    for (const s of Object.keys(tbl.states)) expect(STATES).toContain(s);
    for (const layer of [...Object.values(tbl.states), ...Object.values(tbl.emotes ?? {}), tbl.always ?? {}]) {
      for (const k of Object.keys(layer ?? {})) expect(channels).toContain(k);
    }
    for (const s of Object.values(tbl.standIn ?? {})) expect(STATES).toContain(s);
  });

  test.each(tables)("%s: every state and emote gives finite numbers, moving or still", (_name, tbl, make) => {
    for (const s of STATES) {
      for (const e of [null, "heart", "star", "excited", "wide", "confused", "wink"]) {
        for (const still of [false, true]) {
          for (const t of [0, 0.4, 3.3, 9.9]) {
            for (const v of Object.values(solvePose(tbl as never, s, e, make(t, still) as never))) expect(Number.isFinite(v)).toBe(true);
          }
        }
      }
    }
  });

  test("the orb: arms hang when it sleeps, go up when it is happy, and one waves while it idles", () => {
    const c = { t: 0, still: true, mouth: 0, burst: 0, tilt: 0, face: 0.26 };
    const idle = solvePose(ORB_POSE, "idle", null, c);
    expect(idle.armL).toBeLessThan(0.5);
    expect(idle.armR).toBeGreaterThan(2);
    const sleep = solvePose(ORB_POSE, "sleeping", null, c);
    expect(Math.max(sleep.armL, sleep.armR)).toBeLessThan(0.2);
    const happy = solvePose(ORB_POSE, "happy", null, c);
    expect(Math.min(happy.armL, happy.armR)).toBeGreaterThan(2);
  });

  test("the orb: thinking, the right arm folds back so its hand rests on its cheek", () => {
    const th = solvePose(ORB_POSE, "thinking", null, { t: 0, still: true, mouth: 0, burst: 0, tilt: 0, face: 0.26 });
    expect(th.foldR).toBeGreaterThan(0.6);
    expect(th.reachR).toBeGreaterThan(0.8);
    expect(th.foldL).toBe(0);
  });

  test("the orb: meditating, legs tucked, arms out with elbows dropped, hands ringed", () => {
    const m = solvePose(ORB_POSE, "meditating", null, { t: 0, still: true, mouth: 0, burst: 0, tilt: 0, face: 0.26 });
    expect(m.legFold).toBeGreaterThan(0.8);
    expect(m.mudra).toBe(1);
    expect(m.armL).toBeCloseTo(m.armR, 12);
    expect(m.bowArmL).toBeCloseTo(-m.bowArmR, 12);
  });

  test("the orb: its hands are round mittens in every state but meditating, which opens them into the gyan mudra", () => {
    const states = ["idle", "listening", "speaking", "thinking", "happy", "unimpressed", "error", "sleeping", "dizzy", "nodding", "loading", "processing", "generating"] as const;
    for (const st of states) {
      const p = solvePose(ORB_POSE, st, null, { t: 0, still: true, mouth: 0, burst: 0, tilt: 0, face: 0.26 });
      expect(p.mudra, st).toBe(0);
    }
    const m = solvePose(ORB_POSE, "meditating", null, { t: 0, still: true, mouth: 0, burst: 0, tilt: 0, face: 0.26 });
    expect(m.mudra).toBe(1);
    // Palm up, held out level by the wrist, the free fingers relaxed and long.
    expect(m.palmL).toBeGreaterThan(1.2);
    expect(m.wristL).toBeLessThan(0);
    expect(m.curlL).toBeLessThan(0.3);
  });

  test("the orb: it talks with its hands, more the wider its mouth", () => {
    const at = (mouth: number) => solvePose(ORB_POSE, "speaking", null, { t: 0, still: true, mouth, burst: 0, tilt: 0, face: 0.26 });
    expect(at(1).armL).toBeGreaterThan(at(0).armL);
    expect(at(1).armR).toBeGreaterThan(at(0).armR);
  });

  test("the ghost: arms dip as it rises and float up as it sinks", () => {
    const at = (vy: number) => solvePose(GHOST_POSE, "idle", null, { t: 0, still: false, mouth: 0, vy, tilt: 0, pitch: 0 });
    expect(at(-0.3).armL).toBeLessThan(at(0.3).armL);
  });
});
