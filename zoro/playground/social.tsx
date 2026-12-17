import { useEffect, useState } from "react";
import type { MascotEmote } from "zoro-avatar";
import { UpenIcon } from "./icon";
import type { UpenIconName } from "./upen-icons";

/**
 * Views and reactions for the page, like a post: how many people have seen it, and five
 * reactions anyone can give once (and take back), in Upen Icons: Line until it is yours, Fill once
 * it is (the views eye is always Fill). Each reaction is also one of Zoro's emotes,
 * so giving one makes the character on the stage react too.
 *
 * Counts come from /api/stats (api/stats.ts, a Vercel function; a stand-in in development), and
 * the server keeps them honest: a visitor counts one view a day and gives each reaction once, and
 * it says which reactions are this visitor's, so every browser shows the same. The browser only
 * remembers its reactions for when the server cannot be reached; then the bar works just for it.
 */

export type ReactionKey = "love" | "like" | "wow" | "yay" | "rocket";

interface Stats {
  views: number;
  reactions: Record<ReactionKey, number>;
  /** Which reactions are this visitor's, as the server knows them. */
  mine?: ReactionKey[];
}

const REACTIONS: { key: ReactionKey; label: string; emote: MascotEmote; color: string; icon: UpenIconName }[] = [
  { key: "love", label: "Love", emote: "love", color: "#e5484d", icon: "favorite" },
  { key: "like", label: "Like", emote: "wink", color: "#2f6fed", icon: "thumb_up" },
  { key: "wow", label: "Wow", emote: "surprised", color: "#e8a317", icon: "star_shine" },
  { key: "yay", label: "Yay", emote: "proud", color: "#8b5cf6", icon: "celebration" },
  { key: "rocket", label: "Rocket", emote: "excited", color: "#f76b15", icon: "rocket_launch" },
];

const MINE_KEY = "zoro-avatar:reactions";
const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });

function readMine(): Set<ReactionKey> {
  try {
    return new Set(JSON.parse(localStorage.getItem(MINE_KEY) ?? "[]") as ReactionKey[]);
  } catch {
    return new Set();
  }
}

function saveMine(mine: Set<ReactionKey>) {
  try {
    localStorage.setItem(MINE_KEY, JSON.stringify([...mine]));
  } catch {
    // Not saved; the reaction still counts.
  }
}

async function call(body?: object): Promise<Stats | null> {
  try {
    const res = await fetch("/api/stats", body
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }
      : undefined);
    if (!res.ok) return null;
    const data = (await res.json()) as Stats;
    return typeof data.views === "number" ? data : null;
  } catch {
    return null;
  }
}

export function Social({ onReact }: { onReact: (emote: MascotEmote) => void }) {
  const [stats, setStats] = useState<Stats | null>(null);
  const [mine, setMine] = useState<Set<ReactionKey>>(readMine);

  // Take the server's word for the totals and for which reactions are this visitor's.
  const apply = (s: Stats | null) => {
    if (!s) return;
    setStats(s);
    if (s.mine) {
      const next = new Set(s.mine);
      setMine(next);
      saveMine(next);
    }
  };

  // Every visit reports a view; the server counts it only once a day per visitor.
  useEffect(() => {
    let live = true;
    void call({ view: true }).then((s) => live && apply(s));
    return () => {
      live = false;
    };
  }, []);

  const toggle = (r: (typeof REACTIONS)[number]) => {
    const on = !mine.has(r.key);
    const next = new Set(mine);
    if (on) next.add(r.key);
    else next.delete(r.key);
    setMine(next);
    saveMine(next);
    if (on) onReact(r.emote);
    // Show it at once; the server's totals follow.
    setStats((s) => s && { ...s, reactions: { ...s.reactions, [r.key]: Math.max(0, (s.reactions[r.key] ?? 0) + (on ? 1 : -1)) } });
    void call({ reaction: r.key, on }).then(apply);
  };

  return (
    <div className="social" aria-label="Views and reactions">
      <span className="views" title={stats ? `${stats.views.toLocaleString("en")} ${stats.views === 1 ? "view" : "views"}` : undefined}>
        <UpenIcon name="visibility" variant="fill" size={18} />
        {stats ? `${compact.format(stats.views)} ${stats.views === 1 ? "view" : "views"}` : "Views"}
      </span>
      <div className="reactions" role="group" aria-label="React">
        {REACTIONS.map((r) => {
          const on = mine.has(r.key);
          // Without a server, show this browser's own reaction.
          const n = stats ? (stats.reactions[r.key] ?? 0) : on ? 1 : 0;
          return (
            <button
              key={r.key}
              type="button"
              className="reaction"
              aria-pressed={on}
              aria-label={`${r.label}, ${n} ${n === 1 ? "reaction" : "reactions"}`}
              title={r.label}
              onClick={() => toggle(r)}
              style={on ? { color: r.color } : undefined}
            >
              <UpenIcon name={r.icon} variant={on ? "fill" : "line"} size={18} />
              <span className="count">{compact.format(n)}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
