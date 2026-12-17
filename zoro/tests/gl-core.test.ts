import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, test } from "vitest";
import { getLighting, glCore, gpuQuality, poseKey, reportFrame, resetQuality, setLighting } from "../src/gl-core";
import { SDF_LIB } from "../src/gl-lib";
import { ghostKey, type GhostPose } from "../src/ghost-gl";
import { ORB_FLOOR, drawOrbSolid, orbFrontNeeded, orbKey, orbLive, orbPxPerR, type OrbPose } from "../src/orb-gl";
import { ghostPxPerR } from "../src/ghost-gl";
import { solidPxPerR } from "../src/body-gl";
import { installFakeDocument } from "./helpers";

type Rect = [number, number, number, number];
const RECT: Rect = [-1, -1, 1, 1];

describe("lighting", () => {
  test("is off by default, clamped, and part of every drawing's key", () => {
    expect(getLighting()).toBe(0);
    const off = poseKey({ a: 1 }, {});
    setLighting(7);
    expect(getLighting()).toBe(1);
    expect(poseKey({ a: 1 }, {})).not.toBe(off);
    setLighting(-3);
    expect(getLighting()).toBe(0);
    expect(poseKey({ a: 1 }, {})).toBe(off);
  });
});

describe("poseKey", () => {
  test("rounds each number to its step, so a drawing is reused for a change too small to see", () => {
    const steps = { a: 10 };
    expect(poseKey({ a: 0.51 }, steps)).toBe(poseKey({ a: 0.54 }, steps));
    expect(poseKey({ a: 0.51 }, steps)).not.toBe(poseKey({ a: 0.56 }, steps));
  });

  test("a field with no step is still in the key (at 1/300), so one added later cannot be forgotten", () => {
    expect(poseKey({ extra: 0 }, {})).not.toBe(poseKey({ extra: 0.01 }, {}));
    expect(poseKey({ extra: 0 }, {})).toBe(poseKey({ extra: 0.001 }, {}));
  });

  test("a step of 0 keeps the number exactly", () => {
    expect(poseKey({ a: 0.3 }, { a: 0 })).not.toBe(poseKey({ a: 0.3000001 }, { a: 0 }));
  });

  test("skipped fields are left out, and non-numbers are written as they are", () => {
    expect(poseKey({ a: 1, face: 0 }, {}, ["face"])).toBe(poseKey({ a: 1, face: 9 }, {}, ["face"]));
    expect(poseKey({ flag: true, list: [1, 2] }, {})).not.toBe(poseKey({ flag: false, list: [1, 2] }, {}));
    expect(poseKey({ list: [1, 2] }, {})).not.toBe(poseKey({ list: [1, 3] }, {}));
  });

  test("field order does not matter, and the extras are part of the key", () => {
    expect(poseKey({ a: 1, b: 2 }, {})).toBe(poseKey({ b: 2, a: 1 }, {}));
    expect(poseKey({ a: 1 }, {}, [], 40)).not.toBe(poseKey({ a: 1 }, {}, [], 80));
    expect(poseKey({ a: 1 }, {}, [], [0, 1])).not.toBe(poseKey({ a: 1 }, {}, [], [0, 2]));
  });
});

/** Every numeric field of a pose, moved by `by`, one at a time: which of them change the key? */
function sensitivity<P extends object>(pose: P, key: (p: P) => string, by = 0.5) {
  const changed: string[] = [];
  const same: string[] = [];
  for (const field of Object.keys(pose) as (keyof P & string)[]) {
    const moved = { ...pose, [field]: (pose[field] as number) + by } as P;
    (key(moved) === key(pose) ? same : changed).push(field);
  }
  return { changed, same };
}

const orb: OrbPose = {
  yaw: 0, roll: 0, x: 0, y: 0, pivot: ORB_FLOOR, armL: 0, elbowL: 0, sweepL: 0, armR: 0, elbowR: 0, sweepR: 0, reachL: 0, reachR: 0,
  legL: 0, bowL: 0, legR: 0, bowR: 0, stretch: 1, faceYaw: 0, facePitch: 0, faceRoll: 0,
  foldL: 0, foldR: 0, legFold: 0, mudra: 0, curlL: 0, curlR: 0, spreadL: 0, spreadR: 0, palmL: 0, palmR: 0, wristL: 0, wristR: 0,
};
const ghost: GhostPose = { yaw: 0, pitch: 0, roll: 0, x: 0, y: 0, time: 0, armL: 0, armR: 0, flare: 1, skirt: 0, bend: 0, stretch: 1 };

describe("every head's drawing key follows everything its drawing depends on", () => {
  test("the orb: every pose field, except the three that turn its face (painted on afterwards)", () => {
    const { changed, same } = sensitivity(orb, (p) => orbKey(p, RECT, 100));
    expect(same.sort()).toEqual(["facePitch", "faceRoll", "faceYaw"]);
    expect(changed.length + same.length).toBe(Object.keys(orb).length);
  });

  test("the ghost: every pose field", () => {
    expect(sensitivity(ghost, (p) => ghostKey(p, RECT, 100)).same).toEqual([]);
  });

  test("the size and the rect are in every key", () => {
    for (const key of [(r: Rect, px: number) => orbKey(orb, r, px), (r: Rect, px: number) => ghostKey(ghost, r, px)]) {
      expect(key(RECT, 100)).not.toBe(key(RECT, 120));
      expect(key(RECT, 100)).not.toBe(key([-1, -1, 1, 1.05], 100));
    }
  });

  test("a movement too small to see reuses the drawing; a visible one does not", () => {
    expect(orbKey({ ...orb, armL: 0.001 }, RECT, 100)).toBe(orbKey(orb, RECT, 100));
    expect(orbKey({ ...orb, armL: 0.05 }, RECT, 100)).not.toBe(orbKey(orb, RECT, 100));
  });
});

describe("a hand over the orb's face", () => {
  test("a front layer is only worth drawing when a hand lands inside the ball's outline", () => {
    // Hanging, waving beside it, raised over its head: all clear of the face.
    for (const [l, r] of [[0.22, 2.45], [0.1, 0.1], [2.5, 2.5], [1.75, 0.3]]) expect(orbFrontNeeded({ ...orb, armL: l, armR: r })).toBe(false);
    // A hand across the front of its face.
    expect(orbFrontNeeded({ ...orb, armR: -2.06, reachR: 1.3 })).toBe(true);
    // Reached across, in front of it.
    expect(orbFrontNeeded({ ...orb, armL: -2.46, reachL: 1.3 })).toBe(true);
    expect(orbFrontNeeded({ ...orb, armR: -2.46, reachR: 1.3 })).toBe(true);
    // Its drawing key follows how far a hand reaches.
    expect(orbKey({ ...orb, reachL: 1 }, RECT, 100)).not.toBe(orbKey(orb, RECT, 100));
  });
});

describe("the quality dial", () => {
  beforeEach(resetQuality);

  test("holds at full while frames are quick", () => {
    for (let i = 0; i < 500; i++) reportFrame(16.7);
    expect(gpuQuality()).toBe(1);
  });

  test("drops while frames run slow, and not below its floor", () => {
    for (let i = 0; i < 100; i++) reportFrame(40);
    expect(gpuQuality()).toBeLessThan(1);
    for (let i = 0; i < 5000; i++) reportFrame(40);
    expect(gpuQuality()).toBeCloseTo(0.55, 5);
  });

  test("a gap of a fifth of a second is a hidden tab, not a slow GPU", () => {
    for (let i = 0; i < 500; i++) reportFrame(500);
    expect(gpuQuality()).toBe(1);
  });

  test("every head draws at a lower resolution when it gives way, and back at full when it recovers", () => {
    const at = () => [orbPxPerR(200), ghostPxPerR(200), solidPxPerR(200)];
    const full = at();
    for (let i = 0; i < 100; i++) reportFrame(40, i);
    const low = at();
    low.forEach((v, i) => expect(v).toBeLessThan(full[i]));
    resetQuality();
    expect(at()).toEqual(full);
  });

  test("a frame several avatars report counts once", () => {
    for (let i = 0; i < 100; i++) for (let avatar = 0; avatar < 5; avatar++) reportFrame(40, i);
    const five = gpuQuality();
    resetQuality();
    for (let i = 0; i < 100; i++) reportFrame(40, i);
    expect(five).toBe(gpuQuality());
  });

  test("earns resolution back when frames are quick again, slower than it lost it", () => {
    for (let i = 0; i < 100; i++) reportFrame(40);
    const low = gpuQuality();
    for (let i = 0; i < 100; i++) reportFrame(12);
    expect(gpuQuality()).toBe(low);
    for (let i = 0; i < 2000; i++) reportFrame(12);
    expect(gpuQuality()).toBe(1);
  });
});

describe("without WebGL2", () => {
  test("there is no context, the heads report it and refuse to draw", () => {
    installFakeDocument();
    expect(glCore()).toBeNull();
    expect(orbLive()).toBeNull();
    expect(drawOrbSolid({} as HTMLCanvasElement, orb, RECT, 100)).toBe(false);
  });
});

describe("one copy of the shared shader maths", () => {
  const src = (f: string) => readFileSync(new URL(`../src/${f}.ts`, import.meta.url), "utf8");
  const SHARED = ["sdEll", "smin", "smax", "sdCapsule", "dot2", "sdBezier", "hash", "noise"];

  test("the library defines each function once", () => {
    for (const name of SHARED) expect(SDF_LIB.match(new RegExp(`^(float|vec2|vec3)\\s+${name}\\s*\\(`, "gm")), name).toHaveLength(1);
  });

  test("no head carries its own copy any more", () => {
    for (const file of ["orb-gl", "ghost-gl"]) {
      for (const name of SHARED) expect(src(file).match(new RegExp(`^(float|vec2|vec3)\\s+${name}\\s*\\(`, "gm")), `${file} ${name}`).toBeNull();
      expect(src(file)).toContain("${SDF_LIB}");
    }
  });

  test("no head makes its own WebGL context: they share the core's", () => {
    for (const file of ["body-gl", "orb-gl", "ghost-gl"]) expect(src(file), file).not.toContain("getContext(\"webgl2\"");
    expect(src("gl-core").match(/getContext\("webgl2"/g)).toHaveLength(1);
  });
});
