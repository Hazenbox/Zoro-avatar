import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ZoroAvatar } from "zoro-avatar/react";
import {
  ADDON_LABEL,
  COLOR_SWATCHES,
  DEFAULT_LOOK,
  HEAD_LABEL,
  isClassic,
  MASCOT_ADDONS,
  MASCOT_STATES,
  colorOf,
  setLighting,
  takesNotes,
  takesState,
  sameLook,
  createZoroMediaStream,
  toggleAddon,
  type MascotEmote,
  type MascotLook,
  type MascotState,
  type ZoroHandle,
  type ZoroStreamHandle,
} from "zoro-avatar";
import { FaceSettings, FurSettings, Group, Pill, Section, Tabs, Tile, ToggleRow } from "./parts";
import { PICKER_HEADS, initialLook, reactSnippet, saveLook } from "./share";
import { Social } from "./social";
import { UpenIcon } from "./icon";
import { createSynth } from "./voice";

const STATES = Object.keys(MASCOT_STATES) as MascotState[];
const STATE_LABEL: Record<MascotState, string> = {
  idle: "Idle",
  listening: "Listening",
  speaking: "Speaking",
  thinking: "Thinking",
  happy: "Happy",
  unimpressed: "Unimpressed",
  error: "Error",
  sleeping: "Sleeping",
  dizzy: "Dizzy",
  nodding: "Nodding",
  loading: "Loading",
  processing: "Processing",
  generating: "Generating",
  meditating: "Meditating",
};
const EMOTES: { key: MascotEmote; label: string; hotkey: string }[] = [
  { key: "love", label: "Love", hotkey: "L" },
  { key: "proud", label: "Proud", hotkey: "P" },
  { key: "surprised", label: "Surprised", hotkey: "S" },
  { key: "wink", label: "Wink", hotkey: "W" },
  { key: "excited", label: "Excited", hotkey: "E" },
  { key: "confused", label: "Confused", hotkey: "C" },
  { key: "notes", label: "Notes", hotkey: "N" },
];
const SIZES = [32, 48, 96, 160];

/** The orb's own backdrop, the reference's sky blue: its Studio background, until one is picked. */
const ORB_STAGE = "#75c5fc";

/** Plain backdrops for streaming: a key colour such as green or blue screen keys out cleanly in OBS and similar tools. */
const STAGE_BACKGROUNDS: { label: string; value: string | null }[] = [
  { label: "Studio", value: null },
  { label: "White", value: "#ffffff" },
  { label: "Black", value: "#000000" },
  { label: "Green screen", value: "#00b140" },
  { label: "Blue screen", value: "#0047bb" },
  { label: "Sky", value: ORB_STAGE },
  { label: "Magenta", value: "#ff00ff" },
];

/** The named expressions, as on the reference sheet: each is a state, or a state with an emote held on it. */
const EXPRESSIONS: { label: string; state: MascotState; emote?: MascotEmote }[] = [
  { label: "Happy", state: "happy" },
  { label: "Excited", state: "idle", emote: "excited" },
  { label: "Curious", state: "idle" },
  { label: "Sad", state: "unimpressed" },
  { label: "Surprised", state: "idle", emote: "surprised" },
  { label: "Thinking", state: "thinking" },
  { label: "Confused", state: "idle", emote: "confused" },
  { label: "Error", state: "error" },
];

/** One expression, held: its emote is played once on mount and never lets go. */
function ExpressionCell({ label, state, emote, look, glow, reduced, onPick, register }: {
  label: string;
  state: MascotState;
  emote?: MascotEmote;
  look: MascotLook;
  glow: number;
  reduced: boolean;
  onPick: () => void;
  register: (h: ZoroHandle | null) => void;
}) {
  const handle = useRef<ZoroHandle | null>(null);
  useEffect(() => {
    if (emote) handle.current?.emote(emote, Infinity);
  }, [emote]);
  return (
    <button type="button" className="cell" onClick={onPick} aria-label={label}>
      <ZoroAvatar
        ref={(h) => {
          handle.current = h;
          register(h);
        }}
        className="cellCanvas"
        state={state}
        look={look}
        glow={glow}
        shadow={false}
        followPointer={false}
        pokeOnClick={false}
        reducedMotion={reduced ? true : "auto"}
        radius={0.28}
      />
      <span>{label}</span>
    </button>
  );
}
const EMOTE_MS = 1800;

type SetLook = (change: Partial<MascotLook> | ((look: MascotLook) => MascotLook)) => void;

const LINKEDIN = "https://www.linkedin.com/in/upen-design/";
const X_PROFILE = "https://x.com/upen_design";

/** X's mark (from Simple Icons, CC0): a brand logo, so not from Upen Icons. */
function XIcon() {
  return (
    <svg viewBox="0 0 24 24" width="15" height="15" fill="currentColor" aria-hidden="true">
      <path d="M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z" />
    </svg>
  );
}

/** LinkedIn's mark (from Simple Icons, CC0): a brand logo, so not from Upen Icons. */
function LinkedInIcon() {
  return (
    <svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true">
      <path d="M20.447 20.452h-3.554v-5.569c0-1.328-.027-3.037-1.852-3.037-1.853 0-2.136 1.445-2.136 2.939v5.667H9.351V9h3.414v1.561h.046c.477-.9 1.637-1.85 3.37-1.85 3.601 0 4.267 2.37 4.267 5.455v6.286zM5.337 7.433a2.062 2.062 0 0 1-2.063-2.065 2.064 2.064 0 1 1 2.063 2.065zm1.782 13.019H3.555V9h3.564v11.452zM22.225 0H1.771C.792 0 0 .774 0 1.729v20.542C0 23.227.792 24 1.771 24h20.451C23.2 24 24 23.227 24 22.271V1.729C24 .774 23.2 0 22.222 0h.003z" />
    </svg>
  );
}

function GitHubIcon() {
  return (
    <svg viewBox="0 0 16 16" width="20" height="20" fill="currentColor" aria-hidden="true">
      <path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z" />
    </svg>
  );
}




const THEME_KEY = "zoro-avatar:theme";
const SOUND_KEY = "zoro-avatar:sound";

interface SoundPrefs {
  on: boolean;
  ambient: boolean;
  volume: number;
}

/** Sound in the playground: on with its quiet bed until the visitor says otherwise, and remembered. */
function useSoundPrefs() {
  const [prefs, setPrefsState] = useState<SoundPrefs>(() => {
    const fallback = { on: true, ambient: true, volume: 50 };
    try {
      const saved = JSON.parse(localStorage.getItem(SOUND_KEY) ?? "null") as Partial<SoundPrefs> | null;
      return saved ? { ...fallback, ...saved } : fallback;
    } catch {
      return fallback;
    }
  });
  const setPrefs = (change: Partial<SoundPrefs>) =>
    setPrefsState((p) => {
      const next = { ...p, ...change };
      try {
        localStorage.setItem(SOUND_KEY, JSON.stringify(next));
      } catch {
        // Not saved; nothing breaks.
      }
      return next;
    });
  return [prefs, setPrefs] as const;
}

/** The page's theme: dark until the visitor picks one, and then theirs. */
function useTheme() {
  const [theme, setThemeState] = useState<"light" | "dark">(() => {
    try {
      const saved = localStorage.getItem(THEME_KEY);
      if (saved === "light" || saved === "dark") return saved;
    } catch {
      // Storage can be blocked; start dark.
    }
    return "dark";
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);
  const setTheme = (t: "light" | "dark") => {
    setThemeState(t);
    try {
      localStorage.setItem(THEME_KEY, t);
    } catch {
      // Not saved; nothing breaks.
    }
  };
  return [theme, setTheme] as const;
}

export default function App() {
  const [theme, setTheme] = useTheme();
  const [sound, setSound] = useSoundPrefs();
  const soundOpts = useMemo(() => (sound.on ? { volume: sound.volume / 100, ambient: sound.ambient } : false), [sound]);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 0);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);
  const [section, setSection] = useState<string | null>(null);
  useEffect(() => {
    const ids = ["expressions", "states", "sizes"];
    const pick = () => {
      const line = window.innerHeight * 0.4;
      let current: string | null = null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el && el.getBoundingClientRect().top <= line) current = id;
      }
      setSection(current);
    };
    pick();
    window.addEventListener("scroll", pick, { passive: true });
    window.addEventListener("resize", pick);
    return () => {
      window.removeEventListener("scroll", pick);
      window.removeEventListener("resize", pick);
    };
  }, []);
  const [look, setLookState] = useState<MascotLook>(initialLook);
  // The states this head takes (meditating is the orb's alone), for the chips, the sheet and the keys.
  const headStates = useMemo(() => STATES.filter((s) => takesState(look.head, s)), [look.head]);
  const keyStates = useRef(headStates);
  keyStates.current = headStates;
  const [state, setState] = useState<MascotState>("idle");
  const [playing, setPlaying] = useState<MascotEmote | null>(null);
  const [glow, setGlow] = useState(30);
  const [studio, setStudio] = useState(0);
  const [shadow, setShadow] = useState(true);
  const [reduced, setReduced] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const [feedError, setFeedError] = useState<string | null>(null);
  const [tab, setTab] = useState<"character" | "scene" | "code">("character");
  const [stageBg, setStageBg] = useState<string | null>(null);
  useEffect(() => {
    setLighting(studio / 100);
    return () => setLighting(0);
  }, [studio]);
  const customBg = stageBg !== null && !STAGE_BACKGROUNDS.some((b) => b.value === stageBg);

  const setLook: SetLook = useCallback((change) => setLookState((l) => (typeof change === "function" ? change(l) : { ...l, ...change })), []);
  useEffect(() => saveLook(look), [look]);

  const stage = useRef<ZoroHandle | null>(null);
  const handles = useRef(new Map<string, ZoroHandle>());
  const reg = (id: string) => (h: ZoroHandle | null) => {
    if (h) handles.current.set(id, h);
    else handles.current.delete(id);
  };
  const video = useRef<HTMLVideoElement | null>(null);
  const feed = useRef<ZoroStreamHandle | null>(null);
  const live = useRef({ state });
  live.current = { state };
  const playTimer = useRef<number | undefined>(undefined);

  const choose = useCallback((s: MascotState) => {
    setState(s);
    feed.current?.setState(s === "speaking" ? "idle" : s);
  }, []);

  // Switching to a head that does not take the current state (meditating) comes back to idle.
  useEffect(() => {
    if (!takesState(look.head, state)) choose("idle");
  }, [look.head, state, choose]);

  const emote = useCallback((e: MascotEmote) => {
    stage.current?.emote(e);
    feed.current?.emote(e);
    setPlaying(e);
    window.clearTimeout(playTimer.current);
    playTimer.current = window.setTimeout(() => setPlaying(null), EMOTE_MS);
  }, []);

  // Three quick pokes on Zoro make it dizzy; the engine tells us, and we put it back after a moment.
  useEffect(() => {
    const zoro = stage.current?.zoro;
    if (!zoro) return;
    zoro.onDizzy = () => {
      choose("dizzy");
      window.setTimeout(() => {
        if (live.current.state === "dizzy") choose("idle");
      }, 2600);
    };
    return () => {
      zoro.onDizzy = null;
    };
  }, [choose]);

  // One loop feeds a made-up voice level to every Zoro on the page, so Speaking and Listening move.
  useEffect(() => {
    const synth = createSynth();
    let raf = 0;
    let lastPulse = 0;
    const frame = (ms: number) => {
      raf = requestAnimationFrame(frame);
      const level = synth(ms / 1000);
      for (const h of handles.current.values()) {
        h.setVoice(level);
        h.setRoom(level * 0.8);
      }
      if (level > 0.3 && ms - lastPulse > 250) {
        feed.current?.pulseRoom();
        lastPulse = ms;
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  // The video-call stream: the same Zoro, as a MediaStream.
  useEffect(() => {
    let f: ZoroStreamHandle;
    try {
      f = createZoroMediaStream({ look });
    } catch (e) {
      setFeedError(e instanceof Error ? e.message : "This browser cannot make a video stream");
      return;
    }
    f.setSpeakingSource(() => live.current.state === "speaking");
    f.setState(live.current.state === "speaking" ? "idle" : live.current.state);
    feed.current = f;
    const v = video.current;
    if (v) {
      v.srcObject = f.stream;
      void v.play().catch(() => undefined);
    }
    return () => {
      f.stop();
      feed.current = null;
      if (v) v.srcObject = null;
    };
    // Made once; the look is pushed to it by the effect below.
  }, []);
  useEffect(() => feed.current?.setLook(look), [look]);

  // Keys: 1 to 9 pick a state; L, P, S, W play an emote.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target as HTMLElement | null;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < keyStates.current.length) choose(keyStates.current[i]);
      const em = EMOTES.find((x) => x.hotkey === e.key.toUpperCase());
      if (em) emote(em.key);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [choose, emote]);

  const copy = async (what: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(what);
      window.setTimeout(() => setCopied((c) => (c === what ? null : c)), 1500);
    } catch {
      setCopied("Copy failed: select the text instead");
    }
  };
  const snippet = useMemo(() => reactSnippet(look), [look]);
  const classic = isClassic(look.head);
  // Thumbnails show whichever classic head is on: what it would look like wearing it, in its colours.
  const thumb = (change: Partial<MascotLook>): MascotLook => ({ ...DEFAULT_LOOK, head: classic ? look.head : "classic", ...change });
  const customColor = !!look.color && !COLOR_SWATCHES.some((c) => c.value === look.color);

  return (
    <>
      <div id="top" className="topWrap" data-scrolled={scrolled || undefined}>
        <header className="top">
          <div className="brand">
            <ZoroAvatar size={40} look={look} glow={0.2} shadow={false} label="Zoro" />
            <h1 className="title">
              <a href="#top" aria-label="Zoro avatar, back to the top">
                Zoro <span>avatar</span>
              </a>
            </h1>
          </div>
          <nav className="nav" aria-label="Sections">
            <a href="#top" aria-current={section === null && tab === "code" ? "true" : undefined} onClick={() => setTab("code")}>Code</a>
            <a href="#expressions" aria-current={section === "expressions" ? "true" : undefined}>Expressions</a>
            <a href="#states" aria-current={section === "states" ? "true" : undefined}>States</a>
            <a href="#sizes" aria-current={section === "sizes" ? "true" : undefined}>Sizes</a>
          </nav>
          <div className="actions">
          <button type="button" className="iconBtn" onClick={() => setSound({ on: !sound.on })} aria-pressed={sound.on} aria-label={sound.on ? "Turn sound off" : "Turn sound on"} title={sound.on ? "Sound off" : "Sound on"}>
            <UpenIcon name={sound.on ? "volume_up" : "volume_off"} />
          </button>
          <button type="button" className="iconBtn" onClick={() => setTheme(theme === "dark" ? "light" : "dark")} aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"} title={theme === "dark" ? "Light mode" : "Dark mode"}>
            <UpenIcon name={theme === "dark" ? "light_mode" : "dark_mode"} />
          </button>
          <a className="iconBtn" href="https://github.com/Hazenbox/Zoro-avatar" aria-label="Zoro avatar on GitHub" title="GitHub">
            <GitHubIcon />
          </a>
          </div>
        </header>
      </div>

      <main className="page">
        <div className="layout">
          <section className="stageColumn" aria-label="Stage">
            <div className={look.head === "classic3d" && !stageBg ? "stageBox studio" : "stageBox"} style={stageBg ?? (look.head === "orb" ? ORB_STAGE : null) ? { background: stageBg ?? ORB_STAGE } : undefined}>
              <ZoroAvatar
                ref={(h) => {
                  stage.current = h;
                  reg("stage")(h);
                }}
                className="stage"
                look={look}
                state={state}
                glow={look.head === "classic3d" ? 0 : glow / 100}
                shadow={shadow}
                reducedMotion={reduced ? true : "auto"}
                sound={soundOpts}
                label="Zoro, the animated mascot. Click it to poke it."
              />
            </div>
            <Social onReact={emote} />
            <div className="deck">
              <Group title="State" className="states">
                {headStates.map((s, i) => (
                  <Pill key={s} on={state === s} onClick={() => choose(s)} label={`${STATE_LABEL[s]} (key ${i + 1})`}>
                    {STATE_LABEL[s]}
                  </Pill>
                ))}
              </Group>
              <Group title="Emote">
                {EMOTES.filter((e) => e.key !== "notes" || takesNotes(look.head)).map((e) => (
                  <Pill key={e.key} on={playing === e.key} onClick={() => emote(e.key)} label={`${e.label} (key ${e.hotkey})`}>
                    {e.label}
                  </Pill>
                ))}
              </Group>
            </div>
            <p className="keys">Keys 1–9 pick a state · L P S W E C N play an emote · click Zoro to poke it, three times to make it dizzy</p>
          </section>

          <aside className="side" aria-label="Controls">
            <Tabs
              label="Controls"
              value={tab}
              onChange={setTab}
              tabs={[
                { id: "character", label: "Character" },
                { id: "scene", label: "Scene" },
                { id: "code", label: "Code" },
              ]}
            />

            <div className="panel" role="tabpanel" id={`panel-${tab}`} aria-labelledby={`tab-${tab}`}>
              {tab === "character" && (
                <>
                  <Section
                    title="Head"
                    action={
                      <button type="button" className="btn sm" disabled={sameLook(look, DEFAULT_LOOK)} onClick={() => setLook({ ...DEFAULT_LOOK })}>
                        Reset look
                      </button>
                    }
                    hint={classic ? undefined : "Colour, wear, fur and face apply to the Classic heads only."}
                  >
                    <div className="tileGrid">
                      {PICKER_HEADS.map((h) => (
                        <Tile key={h} label={HEAD_LABEL[h]} on={look.head === h} look={thumb({ head: h, color: look.color })} onClick={() => setLook({ head: h })} />
                      ))}
                    </div>
                  </Section>

                  {classic && (
                    <>
                      <Section title="Colour">
                        <div className="swatches">
                          {COLOR_SWATCHES.map((c) => (
                            <button key={c.label} type="button" className="swatch" aria-pressed={look.color === c.value} aria-label={c.label} title={c.label} onClick={() => setLook({ color: c.value })}>
                              <span style={{ background: c.value ?? "#f3f3f6" }} />
                            </button>
                          ))}
                          <label className="swatch" data-custom aria-pressed={customColor} title="Any colour">
                            <span style={{ background: look.color ?? undefined }} />
                            <input type="color" aria-label="Any colour" value={look.color ?? "#8b6cff"} onChange={(e) => setLook({ color: colorOf(e.target.value) })} />
                          </label>
                        </div>
                      </Section>

                      <Section title="Wear">
                        <div className="tileGrid">
                          {MASCOT_ADDONS.map((a) => (
                            <Tile key={a} label={ADDON_LABEL[a]} on={look.addons.includes(a)} look={thumb({ addons: [a] })} onClick={() => setLook({ addons: toggleAddon(look.addons, a, !look.addons.includes(a)) })} />
                          ))}
                        </div>
                      </Section>

                      <FurSettings look={look} setLook={setLook} />
                      <FaceSettings look={look} setLook={setLook} />
                    </>
                  )}
                </>
              )}

              {tab === "scene" && (
                <>
                  <Section title="Background" hint="Green or blue keys out cleanly in OBS.">
                    <div className="swatches">
                      {STAGE_BACKGROUNDS.map((b) => (
                        <button key={b.label} type="button" className="swatch" aria-pressed={stageBg === b.value} aria-label={b.label} title={b.label} onClick={() => setStageBg(b.value)}>
                          <span style={{ background: b.value ?? "var(--stage-a)" }} />
                        </button>
                      ))}
                      <label className="swatch" data-custom aria-pressed={customBg} title="Any colour">
                        <span style={{ background: customBg ? (stageBg ?? undefined) : undefined }} />
                        <input type="color" aria-label="Any background colour" value={stageBg ?? "#222222"} onChange={(e) => setStageBg(e.target.value)} />
                      </label>
                    </div>
                  </Section>

                  <Section title="Light and motion">
                    {classic && (
                      <label className="slider">
                        <span>Glow</span>
                        <input type="range" min={0} max={100} value={glow} onChange={(e) => setGlow(Number(e.target.value))} aria-label="Glow" />
                      </label>
                    )}
                    {look.head !== "screen" && (
                      <label className="slider">
                        <span>Studio light</span>
                        <input type="range" min={0} max={100} value={studio} onChange={(e) => setStudio(Number(e.target.value))} aria-label="Studio light" />
                      </label>
                    )}
                    <ToggleRow label="Floor shadow" on={shadow} onChange={setShadow} />
                    <ToggleRow label="Reduced motion" on={reduced} onChange={setReduced} />
                  </Section>

                  <Section title="Sound">
                    <ToggleRow label="Sound" on={sound.on} onChange={(on) => setSound({ on })} />
                    <ToggleRow label="Background sounds" on={sound.on && sound.ambient} disabled={!sound.on} onChange={(ambient) => setSound({ ambient })} />
                    {sound.on && (
                      <label className="slider">
                        <span>Volume</span>
                        <input type="range" min={0} max={100} value={sound.volume} onChange={(e) => setSound({ volume: Number(e.target.value) })} aria-label="Volume" />
                      </label>
                    )}
                  </Section>
                </>
              )}

              {tab === "code" && (
                <Section title="Use this look" hint={copied && !["snippet", "json", "link"].includes(copied) ? <span role="status">{copied}</span> : undefined}>
                  <pre className="code" tabIndex={0}>
                    {snippet}
                  </pre>
                  <div className="pills">
                    <button type="button" className="btn primary" onClick={() => void copy("snippet", snippet)}>
                      {copied === "snippet" ? "Copied" : "Copy React code"}
                    </button>
                    <button type="button" className="btn" onClick={() => void copy("json", JSON.stringify(look, null, 2))}>
                      {copied === "json" ? "Copied" : "Copy as JSON"}
                    </button>
                    <button type="button" className="btn" onClick={() => void copy("link", location.href)}>
                      {copied === "link" ? "Copied" : "Copy link"}
                    </button>
                  </div>
                </Section>
              )}
            </div>
          </aside>
        </div>

        <section className="section" id="expressions" aria-label="Expressions">
          <h2>Expressions</h2>
          <div className="sheet four">
            {EXPRESSIONS.map((e) => (
              <ExpressionCell
                key={e.label}
                {...e}
                look={look}
                glow={glow / 100}
                reduced={reduced}
                register={reg(`expr-${e.label}`)}
                onPick={() => {
                  choose(e.state);
                  if (e.emote) emote(e.emote);
                }}
              />
            ))}
          </div>
        </section>

        <section className="section" id="states" aria-label="Every state">
          <h2>Every state</h2>
          <div className="sheet">
            {headStates.map((s) => (
              <button key={s} type="button" className="cell" aria-pressed={state === s} onClick={() => choose(s)}>
                <ZoroAvatar ref={reg(`sheet-${s}`)} className="cellCanvas" state={s} look={look} glow={glow / 100} shadow={false} followPointer={false} pokeOnClick={false} reducedMotion={reduced ? true : "auto"} radius={0.28} />
                <span>{STATE_LABEL[s]}</span>
              </button>
            ))}
          </div>
        </section>

        <section className="section" id="sizes" aria-label="Sizes and video stream">
          <h2>Sizes and video stream</h2>
          <div className="sizes">
            {SIZES.map((sz) => (
              <figure key={sz}>
                <ZoroAvatar ref={reg(`size-${sz}`)} size={sz} look={look} state={state} shadow={false} followPointer={false} pokeOnClick={false} reducedMotion={reduced ? true : "auto"} />
                <figcaption>{sz} px</figcaption>
              </figure>
            ))}
            <figure className="tile16x9">
              <video ref={video} muted playsInline aria-label="Zoro as a live video stream" />
              <figcaption>{feedError ?? <><code>createZoroMediaStream()</code>: a MediaStream for a virtual camera or a call tile</>}</figcaption>
            </figure>
          </div>
        </section>

      </main>

      <footer className="foot">
        <div className="footCard">
          <div className="byline">
            <ZoroAvatar size={40} look={look} glow={0.15} shadow={false} followPointer pokeOnClick={false} reducedMotion={reduced ? true : "auto"} />
            <p>
              <span className="lead">Designed and built by </span>
              <a href={LINKEDIN} target="_blank" rel="noopener noreferrer">Upen</a>
            </p>
          </div>
          <nav className="footLinks" aria-label="Contact">
            <a className="contact" href="mailto:hazenbox@gmail.com">
              <UpenIcon name="mail" size={18} />
              Email
            </a>
            <a className="contact" href={LINKEDIN} target="_blank" rel="noopener noreferrer">
              <LinkedInIcon />
              LinkedIn
            </a>
            <a className="contact" href={X_PROFILE} target="_blank" rel="noopener noreferrer" aria-label="Twitter (X)">
              <XIcon />
              Twitter
            </a>
          </nav>
        </div>
      </footer>
    </>
  );
}
