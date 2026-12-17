/**
 * How the engine moves, as numbers: the same seed gives the same animation, nothing snaps,
 * nothing blows up, the frame rate does not change the motion, and the clock is the engine's
 * own. Plus a golden file of poses, so a change that alters how anything feels shows up as a
 * diff you have to look at (`npm run golden` rewrites it once you have).
 */
import { readFileSync, writeFileSync } from "node:fs";
import { afterEach, beforeAll, describe, expect, test, vi } from "vitest";
import { DEFAULT_LOOK, HEAD_STYLES, MASCOT_STATES, Zoro, type HeadStyle, type MascotEmote, type MascotState, type ZoroBeat } from "../src";
import { installFakeDocument, limbsOf, springsOf } from "./helpers";

beforeAll(() => installFakeDocument());
afterEach(() => vi.restoreAllMocks());

const STATES = Object.keys(MASCOT_STATES) as MascotState[];
const PLAIN = ["yaw", "pitch", "open", "es", "sx", "sy", "ox", "oy", "tilt", "mouth", "glowI"] as const;
const num = (zoro: Zoro, key: string) => (zoro as unknown as Record<string, number>)[key];

const make = (head: HeadStyle, seed = 0.3) => new Zoro({ seed, look: { ...DEFAULT_LOOK, head } });

/** Runs a script frame by frame; `each` sees the engine and the time after every update. */
function run(zoro: Zoro, seconds: number, fps = 60, each?: (t: number, i: number) => void, before?: (t: number, i: number) => void) {
  const frames = Math.round(seconds * fps);
  for (let i = 0; i < frames; i++) {
    const t = i / fps;
    before?.(t, i);
    zoro.update(1 / fps);
    each?.(t + 1 / fps, i);
  }
}

const voice = (zoro: Zoro) => (t: number) => {
  zoro.voice = 0.5 + 0.5 * Math.sin(t * 9);
};

describe("determinism", () => {
  /** Everything it does over a busy script, as one string. */
  function trajectory(head: HeadStyle, seed: number, fps = 60) {
    const zoro = make(head, seed);
    const out: number[] = [];
    run(zoro, 12, fps, () => {
      for (const s of Object.values(springsOf(zoro))) out.push(s.x);
      for (const l of limbsOf(zoro)) out.push(l.swing, l.bend);
      for (const k of PLAIN) out.push(num(zoro, k));
    }, (t, i) => {
      if (i % (fps * 1) === 0) zoro.setState(STATES[Math.floor(t) % STATES.length], true);
      if (i === fps * 5) zoro.poke();
      voice(zoro)(t);
    });
    return out.map((v) => v.toFixed(9)).join(",");
  }

  test.each(HEAD_STYLES)("%s: the same seed gives the same animation, down to the last digit", (head) => {
    expect(trajectory(head, 0.37)).toBe(trajectory(head, 0.37));
  });

  test.each(HEAD_STYLES)("%s: a different seed gives a different one", (head) => {
    expect(trajectory(head, 0.37)).not.toBe(trajectory(head, 0.81));
  });

  test("two avatars made without a seed do not move in step", () => {
    const a = new Zoro();
    const b = new Zoro();
    run(a, 3);
    run(b, 3);
    expect(num(a, "yaw")).not.toBe(num(b, "yaw"));
  });

  test("with a seed it never asks the browser for randomness or the time", () => {
    const random = vi.spyOn(Math, "random");
    const now = vi.spyOn(performance, "now");
    const zoro = make("orb", 0.5);
    run(zoro, 3, 60, undefined, (t) => {
      if (t === 1) zoro.setState("happy", true);
      if (t === 2) zoro.emote("love", 1);
    });
    zoro.draw((document.createElement("canvas").getContext("2d")) as never, 50, 50, 30);
    expect(random).not.toHaveBeenCalled();
    expect(now).not.toHaveBeenCalled();
  });
});

describe("it stays well-behaved", () => {
  test.each(HEAD_STYLES)("%s: every spring and value stays finite and in range through every state, switched quickly", (head) => {
    const zoro = make(head);
    run(zoro, STATES.length * 0.7, 60, (_t) => {
      for (const [name, s] of Object.entries(springsOf(zoro))) {
        expect(Number.isFinite(s.x) && Number.isFinite(s.v), `${name} finite`).toBe(true);
        if (name !== "oSpin") expect(Math.abs(s.x), `${name} in range`).toBeLessThan(10);
      }
      for (const k of PLAIN) expect(Number.isFinite(num(zoro, k)), `${k} finite`).toBe(true);
    }, (t, i) => {
      if (i % 42 === 0) zoro.setState(STATES[Math.floor(t / 0.7) % STATES.length], true);
      voice(zoro)(t);
    });
  });

  test.each(HEAD_STYLES)("%s: no spring ever jumps, whatever the state does to its target", (head) => {
    const zoro = make(head);
    const last: Record<string, number> = {};
    let worst = 0;
    let worstSwing = 0;
    let worstBend = 0;
    run(zoro, 40, 60, () => {
      for (const [name, s] of Object.entries(springsOf(zoro))) {
        if (name in last) {
          // The dizzy spin is the one that turns without limit; compare it round the circle.
          let d = Math.abs(s.x - last[name]);
          if (name === "oSpin") d = Math.min(d, Math.abs(d - Math.PI * 2));
          worst = Math.max(worst, d);
        }
        last[name] = s.x;
      }
      limbsOf(zoro).forEach((l, k) => {
        if (`limb${k}` in last) {
          worstSwing = Math.max(worstSwing, Math.abs(l.swing - last[`limb${k}`]));
          worstBend = Math.max(worstBend, Math.abs(l.bend - last[`bend${k}`]));
        }
        last[`limb${k}`] = l.swing;
        last[`bend${k}`] = l.bend;
      });
    }, (t, i) => {
      if (i % 40 === 0) zoro.setState(STATES[(i / 40) % STATES.length], true);
      if (i % 170 === 0) zoro.poke();
      voice(zoro)(t);
    });
    // Measured worst is a few tenths a frame, from an arm swinging a long way to its next pose
    // (thinking to happy is nearly five radians); a snap would be far more.
    expect(worst).toBeLessThan(0.42);
    // A limb whipping back as its pose changes is fast, but it is always the same limb carried round,
    // never a jump: that would be a half turn or more.
    expect(worstSwing).toBeLessThan(0.8);
    expect(worstBend).toBeLessThan(0.35);
  });

  test.each(HEAD_STYLES)("%s: held still in idle with its idle motion off, every spring settles", (head) => {
    const zoro = make(head);
    zoro.studioPose = true;
    zoro.setState("idle", true);
    zoro.poke();
    run(zoro, 6);
    for (const [name, s] of Object.entries(springsOf(zoro))) expect(Math.abs(s.v), `${name} at rest`).toBeLessThan(0.02);
  });

  test("a tab that comes back after a long gap moves it no further than a tenth of a second would", () => {
    const a = make("orb");
    const b = make("orb");
    a.setState("dizzy", true);
    b.setState("dizzy", true);
    a.update(60);
    b.update(0.1);
    expect(num(a, "yaw")).toBe(num(b, "yaw"));
    for (const [name, s] of Object.entries(springsOf(a))) expect(s.x, name).toBeCloseTo(springsOf(b)[name].x, 12);
  });

  test("paused (a frame of zero time) nothing moves", () => {
    const zoro = make("ghost");
    run(zoro, 1);
    const before = JSON.stringify([...Object.values(springsOf(zoro)).map((s) => [s.x, s.v]), PLAIN.map((k) => num(zoro, k))]);
    for (let i = 0; i < 30; i++) zoro.update(0);
    expect(JSON.stringify([...Object.values(springsOf(zoro)).map((s) => [s.x, s.v]), PLAIN.map((k) => num(zoro, k))])).toBe(before);
  });
});

describe("the orb's limbs hang from its body and follow its motion", () => {
  const orb = () => make("orb", 0.4);

  test("standing still, nothing bends: each limb hangs where its state holds it", () => {
    const zoro = orb();
    zoro.setState("listening", true);
    run(zoro, 3);
    const sp = springsOf(zoro);
    const held = [sp.oArmL.x, sp.oArmR.x, sp.oLegL.x, sp.oLegR.x];
    limbsOf(zoro).forEach((l, i) => {
      expect(Math.abs(l.swing - held[i]), `limb ${i} swing`).toBeLessThan(0.12);
      expect(Math.abs(l.bend), `limb ${i} bend`).toBeLessThan(0.05);
    });
  });

  test("moving from pose to pose, they trail and curl: every limb bends, within limits, and nothing goes wild", () => {
    const zoro = orb();
    const most = [0, 0, 0, 0];
    run(zoro, 6, 60, (t) => {
      if (Math.abs(t - 0.5) < 1e-6) zoro.setState("generating", true);
      if (Math.abs(t - 2.5) < 1e-6) zoro.setState("happy", true);
      if (Math.abs(t - 4) < 1e-6) zoro.setState("meditating", true);
      limbsOf(zoro).forEach((l, i) => {
        expect(Number.isFinite(l.swing) && Number.isFinite(l.bend)).toBe(true);
        expect(Math.abs(l.bend)).toBeLessThanOrEqual(0.7 + 1e-9);
        most[i] = Math.max(most[i], Math.abs(l.bend));
      });
    });
    for (const [i, m] of most.entries()) expect(m, `limb ${i} bends`).toBeGreaterThan(0.02);
  });

  test("they are not the same as each other: no two limbs move in step", () => {
    const zoro = orb();
    const bends: number[][] = [[], [], [], []];
    run(zoro, 6, 60, (t) => {
      if (Math.abs(t - 0.5) < 1e-6) zoro.setState("generating", true);
      if (Math.abs(t - 2.5) < 1e-6) zoro.setState("happy", true);
      if (Math.abs(t - 4) < 1e-6) zoro.setState("meditating", true);
      limbsOf(zoro).forEach((l, i) => bends[i].push(l.bend));
    });
    for (const [a, b] of [[0, 1], [2, 3], [0, 2]]) {
      const diff = bends[a].reduce((sum, v, k) => sum + Math.abs(v - bends[b][k]), 0) / bends[a].length;
      expect(diff, `limbs ${a} and ${b}`).toBeGreaterThan(0.01);
    }
  });

  test("a hop leaves the legs behind, and they settle again", () => {
    const zoro = orb();
    run(zoro, 1);
    zoro.setState("happy", true);
    let most = 0;
    run(zoro, 0.6, 60, () => (most = Math.max(most, Math.abs(limbsOf(zoro)[2].bend), Math.abs(limbsOf(zoro)[3].bend))));
    expect(most).toBeGreaterThan(0.02);
    zoro.setState("sleeping", true);
    run(zoro, 5);
    expect(Math.abs(limbsOf(zoro)[2].bend)).toBeLessThan(0.03);
  });

  test("with reduced motion every limb is straight and at rest", () => {
    const zoro = new Zoro({ seed: 0.4, reduced: true, look: { ...DEFAULT_LOOK, head: "orb" } });
    zoro.setState("dizzy", true);
    run(zoro, 2);
    const sp = springsOf(zoro);
    const held = [sp.oArmL.x, sp.oArmR.x, sp.oLegL.x, sp.oLegR.x];
    limbsOf(zoro).forEach((l, i) => {
      expect(l.bend).toBe(0);
      expect(l.swing).toBeCloseTo(held[i], 12);
    });
  });
});

describe("the notes emote", () => {
  test.each(["classic", "ghost"] as const)("%s: a notepad comes in while it writes, its gaze drops, and it all goes again", (head) => {
    const zoro = make(head);
    run(zoro, 1);
    const z = zoro as unknown as { notes: number; pitch: number };
    expect(z.notes).toBe(0);
    zoro.emote("notes");
    run(zoro, 1.5);
    expect(z.notes).toBeGreaterThan(0.95);
    expect(z.pitch).toBeGreaterThan(0.4);
    run(zoro, 4);
    expect(z.notes).toBe(0);
  });

  test.each(["orb", "screen"] as const)("%s: has no notepad, so notes does nothing", (head) => {
    const zoro = make(head);
    run(zoro, 1);
    const z = zoro as unknown as { notes: number; notesUntil: number };
    zoro.emote("notes");
    run(zoro, 1.5);
    expect(z.notes).toBe(0);
    expect(z.notesUntil).toBe(0);
  });
});

describe("the orb's states", () => {
  test("dizzy: only its eyes spin; the body stays on its feet and upright", () => {
    const zoro = make("orb");
    zoro.setState("dizzy", true);
    const z = zoro as unknown as { oRoll: { x: number }; oy: number; eye: string };
    run(zoro, 3);
    expect(z.eye).toBe("spiral");
    expect(Math.abs(z.oRoll.x)).toBeLessThan(0.05);
    expect(Math.abs(z.oy)).toBeLessThan(0.02);
  });

  test("generating: arms raised out and up, happy focused eyes, a light bounce, and its energy trail", () => {
    const zoro = make("orb");
    zoro.setState("generating", true);
    const z = zoro as unknown as { oArmL: { x: number }; oArmR: { x: number }; oy: number; eye: string; stateFx: Record<string, number>; props: Record<string, number> };
    let low = 0;
    run(zoro, 3, 60, () => (low = Math.min(low, z.oy)));
    expect(z.eye).toBe("happy");
    expect(z.oArmL.x).toBeGreaterThan(2.2);
    expect(z.oArmR.x).toBeGreaterThan(2.2);
    expect(low).toBeLessThan(-0.005);
    expect(low).toBeGreaterThan(-0.03);
    expect(z.stateFx.trail).toBeGreaterThan(0.95);
    // No floating icons: the shared typing dots stay off on the orb.
    expect(z.props.dots).toBe(0);
  });

  test("meditating: it floats, centred on the stage, with its legs tucked away, hands ringed, eyes closed, in its aura", () => {
    const zoro = make("orb");
    zoro.setState("meditating", true);
    const z = zoro as unknown as { oLegFold: number; oMudra: number; oy: number; eye: string; stateFx: Record<string, number> };
    let low = Infinity;
    let high = -Infinity;
    run(zoro, 4);
    run(zoro, 5, 60, () => {
      low = Math.min(low, z.oy);
      high = Math.max(high, z.oy);
    });
    expect(z.eye).toBe("closed");
    expect(z.oLegFold).toBeGreaterThan(0.8);
    expect(z.oMudra).toBeGreaterThan(0.9);
    // Its ball (centred at oy - 0.32) breathes up and down about the stage's middle.
    expect(low - 0.32).toBeGreaterThan(-0.1);
    expect(high - 0.32).toBeLessThan(0.05);
    expect(high - low).toBeGreaterThan(0.03);
    expect(z.stateFx.aura).toBeGreaterThan(0.95);
  });

  test("thinking: the right arm folds and its hand rests on its cheek, with a thought bubble", () => {
    const zoro = make("orb");
    zoro.setState("thinking", true);
    const z = zoro as unknown as { oFoldR: number; oReachR: { x: number }; stateFx: Record<string, number>; props: Record<string, number> };
    run(zoro, 3);
    expect(z.oFoldR).toBeGreaterThan(0.6);
    expect(z.oReachR.x).toBeGreaterThan(0.8);
    expect(z.stateFx.bubble).toBeGreaterThan(0.95);
    expect(z.props.bubbles).toBe(0);
  });

  test("processing: arms at rest, eyes ahead, and its rings", () => {
    const zoro = make("orb");
    zoro.setState("processing", true);
    const z = zoro as unknown as { oArmL: { x: number }; oArmR: { x: number }; stateFx: Record<string, number>; props: Record<string, number> };
    run(zoro, 3);
    expect(Math.max(z.oArmL.x, z.oArmR.x)).toBeLessThan(0.4);
    expect(z.stateFx.rings).toBeGreaterThan(0.95);
    expect(z.props.arc).toBe(0);
  });

  test("its effects crossfade: changing state fades one out while the next fades in, never a cut", () => {
    const zoro = make("orb");
    zoro.setState("processing", true);
    run(zoro, 3);
    const z = zoro as unknown as { stateFx: Record<string, number> };
    zoro.setState("generating");
    run(zoro, 0.15);
    expect(z.stateFx.rings).toBeGreaterThan(0.05);
    expect(z.stateFx.rings).toBeLessThan(1);
    expect(z.stateFx.trail).toBeGreaterThan(0);
    expect(z.stateFx.trail).toBeLessThan(0.95);
    run(zoro, 3);
    expect(z.stateFx.rings).toBe(0);
    expect(z.stateFx.trail).toBeGreaterThan(0.95);
  });

  test("with reduced motion it still takes each pose, but nothing moves", () => {
    const zoro = new Zoro({ seed: 0.4, reduced: true, look: { ...DEFAULT_LOOK, head: "orb" } });
    const z = zoro as unknown as { oy: number; oLegFold: number };
    for (const s of ["thinking", "loading", "generating", "processing"] as MascotState[]) {
      zoro.setState(s, true);
      run(zoro, 3);
      expect(Math.abs(z.oy), s).toBeLessThan(1e-3);
    }
    zoro.setState("meditating", true);
    run(zoro, 3);
    expect(z.oLegFold).toBeGreaterThan(0.8);
    expect(Math.abs(z.oy)).toBeLessThan(1e-3);
  });

  test("the classic head generates with the orb's trail and happy eyes, not its typing dots or sparks", () => {
    const zoro = make("classic");
    zoro.setState("generating", true);
    const z = zoro as unknown as { eye: string; stateFx: Record<string, number>; props: Record<string, number>; particles: unknown[] };
    run(zoro, 3);
    expect(z.eye).toBe("happy");
    expect(z.stateFx.trail).toBeGreaterThan(0.95);
    expect(z.props.dots).toBe(0);
  });

  test("meditating is the orb's alone: the other heads stay as they are", () => {
    for (const head of ["classic", "screen", "ghost"] as const) {
      const zoro = make(head);
      zoro.setState("thinking", true);
      zoro.setState("meditating", true);
      run(zoro, 2);
      const z = zoro as unknown as { stateFx: Record<string, number> };
      expect(zoro.state, head).toBe("thinking");
      expect(z.stateFx.aura, head).toBe(0);
    }
  });

  test("switching away from the orb while it meditates brings the new head back to idle", () => {
    const zoro = make("orb");
    zoro.setState("meditating", true);
    run(zoro, 1);
    zoro.setLook({ ...DEFAULT_LOOK, head: "classic" });
    expect(zoro.state).toBe("idle");
  });
});

describe("the frame rate does not change the motion", () => {
  test.each(["classic", "ghost", "orb"] as const)("%s at 30, 60 and 144 fps ends up in the same place", (head) => {
    for (const state of ["idle", "speaking", "happy", "dizzy"] as MascotState[]) {
      const end = (fps: number) => {
        const zoro = make(head, 0.3);
        zoro.setState(state, true);
        run(zoro, 2, fps, undefined, (t) => voice(zoro)(t));
        return Object.fromEntries(Object.entries(springsOf(zoro)).map(([k, s]) => [k, s.x]));
      };
      const ref = end(60);
      for (const fps of [30, 144]) {
        const other = end(fps);
        for (const k of Object.keys(ref)) expect(Math.abs(other[k] - ref[k]), `${head}/${state} ${k} @${fps}`).toBeLessThan(0.08);
      }
    }
  });
});

describe("its clock is its own", () => {
  test("a timed effect fires after the engine has been stepped that long, and not a moment of real time earlier", () => {
    vi.useFakeTimers();
    try {
      const zoro = make("classic");
      zoro.setState("happy", true);
      const particles = () => (zoro as unknown as { particles: unknown[] }).particles.length;
      zoro.update(0.1);
      expect(particles()).toBe(0);
      vi.advanceTimersByTime(5000); // real time passing does nothing
      expect(particles()).toBe(0);
      zoro.update(0.1);
      expect(particles()).toBeGreaterThan(0);
    } finally {
      vi.useRealTimers();
    }
  });

  test("an emote lasts as many seconds as it was given, on the engine's clock", () => {
    const zoro = make("classic");
    zoro.emote("love", 1);
    const eye = () => (zoro as unknown as { eyeOverride: string | null }).eyeOverride;
    run(zoro, 0.9);
    expect(eye()).toBe("heart");
    run(zoro, 0.3);
    expect(eye()).toBeNull();
  });

  test("a keyframed gesture takes the same time at any frame rate", () => {
    const duration = (fps: number) => {
      const zoro = make("classic");
      zoro.setState("nodding", true); // a nod is six keyframes: 170+160+170+160+160+260 ms
      let frames = 0;
      const tweens = zoro as unknown as { tweens: Map<string, unknown> };
      zoro.update(1 / fps);
      while (tweens.tweens.has("pitch") && frames < 10 * fps) {
        zoro.update(1 / fps);
        frames++;
      }
      return frames / fps;
    };
    // The nod's own length is 1.08 s; a frame here or there is all that may differ.
    for (const fps of [30, 60, 144]) expect(duration(fps)).toBeGreaterThan(1.0);
    for (const fps of [30, 60, 144]) expect(duration(fps)).toBeLessThan(1.15);
  });
});

describe("the beats of its animation", () => {
  function listen(zoro: Zoro) {
    const beats: ZoroBeat[] = [];
    const cues: string[] = [];
    const states: string[] = [];
    zoro.events.on("beat", (b) => beats.push(b));
    zoro.events.on("cue", (c) => cues.push(c));
    zoro.events.on("state", (s) => states.push(s));
    return { beats, cues, states };
  }

  test("a hop lands once", () => {
    const zoro = make("classic");
    const { beats } = listen(zoro);
    zoro.setState("happy", true);
    run(zoro, 0.8);
    expect(beats.filter((b) => b === "land")).toHaveLength(1);
  });

  test("it blinks now and then", () => {
    const zoro = make("classic");
    const { beats } = listen(zoro);
    run(zoro, 12);
    expect(beats.filter((b) => b === "blink").length).toBeGreaterThanOrEqual(2);
  });

  test("speech comes as syllables: one beat per opening of the mouth", () => {
    const zoro = make("classic");
    const { beats } = listen(zoro);
    zoro.setState("speaking", true);
    // A voice that opens and closes twice a second for three seconds.
    run(zoro, 3, 60, undefined, (t) => {
      zoro.voice = Math.sin(t * Math.PI * 2 * 2) > 0 ? 0.9 : 0;
    });
    const syllables = beats.filter((b) => b === "syllable").length;
    expect(syllables).toBeGreaterThanOrEqual(5);
    expect(syllables).toBeLessThanOrEqual(7);
  });

  test("a steady voice is one syllable, not a stutter", () => {
    const zoro = make("classic");
    const { beats } = listen(zoro);
    zoro.setState("speaking", true);
    zoro.voice = 0.9;
    run(zoro, 3);
    expect(beats.filter((b) => b === "syllable")).toHaveLength(1);
  });

  test("states, emotes and pokes are announced as cues, and the old callbacks still fire", () => {
    const zoro = make("classic");
    const { cues, states } = listen(zoro);
    const old: string[] = [];
    zoro.onCue = (c) => old.push(c);
    zoro.setState("thinking");
    zoro.emote("wink" as MascotEmote, 1);
    zoro.poke();
    expect(cues).toEqual(["thinking", "wink", "poke"]);
    expect(old).toEqual(cues);
    expect(states).toEqual(["thinking"]);
  });

  test("setting the state it is already in announces nothing", () => {
    const zoro = make("classic");
    const { states } = listen(zoro);
    zoro.setState("idle");
    expect(states).toEqual([]);
  });

  test("an unsubscribed listener hears nothing more", () => {
    const zoro = make("classic");
    let n = 0;
    const off = zoro.events.on("state", () => n++);
    zoro.setState("thinking");
    off();
    zoro.setState("listening");
    expect(n).toBe(1);
  });
});

/*
 * Golden poses. For each head, a few scripted scenes sampled every half second.
 * They are the engine's feel written down: if a spring is retuned or a state's
 * target moves, this fails and shows which number changed and where.
 */
const GOLDEN = new URL("./golden/motion.json", import.meta.url);
const FAMILIES: Record<HeadStyle, string[]> = {
  classic: ["physDx", "physDy", "tailDx"],
  classic3d: ["physDx", "physDy", "tailDx"],
  screen: ["physDx", "physDy", "tailDx"],
  ghost: ["armL", "armR", "gBend", "gLean", "gStretch", "sYaw", "bYaw", "hPitch", "hRoll"],
  orb: ["oArmL", "oArmR", "oYaw", "oRoll", "oStretch", "oFaceYaw", "limb0swing", "limb0bend", "limb1swing", "limb1bend", "limb2swing", "limb2bend", "limb3swing", "limb3bend"],
};
const SCENES: Array<[string, (zoro: Zoro, t: number, i: number) => void]> = [
  ["idle", () => undefined],
  ["thinking", (zoro, _t, i) => i === 0 && zoro.setState("thinking", true)],
  ["speaking", (zoro, t, i) => {
    if (i === 0) zoro.setState("speaking", true);
    zoro.voice = 0.5 + 0.5 * Math.sin(t * 9);
  }],
  ["dizzy", (zoro, _t, i) => i === 0 && zoro.setState("dizzy", true)],
  ["poked", (zoro, t) => t === 0.5 && zoro.poke()],
  ["love", (zoro, _t, i) => i === 0 && zoro.emote("love", 1)],
];

function goldenPoses() {
  const out: Record<string, Record<string, number[]>> = {};
  for (const head of HEAD_STYLES) {
    for (const [name, script] of SCENES) {
      const zoro = make(head, 0.5);
      const rows: Record<string, number[]> = {};
      const keys = [...PLAIN.filter((k) => k !== "glowI" && k !== "ox"), ...FAMILIES[head]];
      const all = () => ({
        ...Object.fromEntries(PLAIN.map((k) => [k, num(zoro, k)])),
        ...Object.fromEntries(Object.entries(springsOf(zoro)).map(([k, s]) => [k, s.x])),
        ...Object.fromEntries(limbsOf(zoro).flatMap((l, i) => [[`limb${i}swing`, l.swing], [`limb${i}bend`, l.bend]])),
      });
      for (const k of keys) rows[k] = [];
      run(zoro, 3, 60, (t, i) => {
        if ((i + 1) % 30 === 0) {
          const a = all();
          for (const k of keys) rows[k].push(Math.round(a[k] * 1e4) / 1e4);
        }
      }, (t, i) => script(zoro, Math.round(t * 60) / 60, i));
      out[`${head}/${name}`] = rows;
    }
  }
  return out;
}

describe("golden poses", () => {
  test("the engine still moves the way the golden file says", () => {
    const now = goldenPoses();
    if (process.env.UPDATE_GOLDEN) {
      writeFileSync(GOLDEN, JSON.stringify(now));
      return;
    }
    const then = JSON.parse(readFileSync(GOLDEN, "utf8")) as typeof now;
    expect(Object.keys(now)).toEqual(Object.keys(then));
    for (const scene of Object.keys(then)) {
      for (const key of Object.keys(then[scene])) {
        expect(now[scene][key], `${scene} ${key}`).toBeDefined();
        then[scene][key].forEach((v, i) => expect(Math.abs(now[scene][key][i] - v), `${scene} ${key}[${i}]`).toBeLessThan(2e-4));
      }
    }
  });
});
