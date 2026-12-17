/**
 * The playground's views and reactions, as a Vercel function.
 *
 *   GET  /api/stats                    -> { views, reactions: { love, like, wow, yay, rocket }, mine: ["love", ...] }
 *   POST /api/stats { "view": true }   -> counts this visitor's view (once a day), returns the same
 *   POST /api/stats { "reaction": "love", "on": true | false }
 *
 * The server keeps the counts honest, not the browser: clearing site data or opening a private
 * window does not count anyone twice.
 * - A visitor is a salted hash of their address and browser, never the address itself.
 * - Views: each visitor counts once a day. Who has been seen today is kept as a HyperLogLog, which
 *   stores no visitor IDs at all, and expires after two days.
 * - Reactions: each visitor gives each reaction at most once (a set of hashes per reaction), and can
 *   take it back. `mine` says which are theirs, so every device shows the same choices.
 * Visitors behind one shared address and browser (an office, say) count as one.
 *
 * Counts live in Upstash Redis, over its REST API, so there is nothing to install. Without a store
 * configured it answers 503, and the page keeps its counts to itself. Setup: add Upstash for Redis
 * to the Vercel project (Storage), which sets KV_REST_API_URL and KV_REST_API_TOKEN
 * (UPSTASH_REDIS_REST_URL and UPSTASH_REDIS_REST_TOKEN work too).
 */

const REACTIONS = ["love", "like", "wow", "yay", "rocket"] as const;
type Reaction = (typeof REACTIONS)[number];
const VIEWS = "zoro:views";
const SEEN = (day: string) => `zoro:seen:${day}`;
const REACTED = (r: Reaction) => `zoro:reacted:${r}`;
const LIMIT = 30; // posts a minute, per visitor

const env = (globalThis as { process?: { env: Record<string, string | undefined> } }).process?.env ?? {};
const URL_ = env.KV_REST_API_URL ?? env.UPSTASH_REDIS_REST_URL;
const TOKEN = env.KV_REST_API_TOKEN ?? env.UPSTASH_REDIS_REST_TOKEN;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });

async function redis(commands: (string | number)[][]): Promise<unknown[]> {
  const res = await fetch(`${URL_}/pipeline`, {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify(commands),
  });
  if (!res.ok) throw new Error(`store: ${res.status}`);
  const out = (await res.json()) as { result?: unknown; error?: string }[];
  return out.map((r) => {
    if (r.error) throw new Error(r.error);
    return r.result;
  });
}

/** A visitor: a salted hash of their address and browser, never either one itself. */
async function visitor(req: Request): Promise<string> {
  const ip = (req.headers.get("x-forwarded-for") ?? "").split(",")[0].trim() || "unknown";
  const ua = req.headers.get("user-agent") ?? "";
  const data = new TextEncoder().encode(`${TOKEN}:${ip}:${ua}`);
  const hash = await crypto.subtle.digest("SHA-256", data);
  return [...new Uint8Array(hash).slice(0, 16)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** The totals, and which reactions are this visitor's. */
async function totals(who: string) {
  const out = await redis([
    ["GET", VIEWS],
    ...REACTIONS.map((r) => ["SCARD", REACTED(r)]),
    ...REACTIONS.map((r) => ["SISMEMBER", REACTED(r), who]),
  ]);
  const n = REACTIONS.length;
  return {
    views: Math.max(0, Number(out[0]) || 0),
    reactions: Object.fromEntries(REACTIONS.map((r, i) => [r, Number(out[1 + i]) || 0])) as Record<Reaction, number>,
    mine: REACTIONS.filter((_, i) => Number(out[1 + n + i]) === 1),
  };
}

export async function GET(req: Request) {
  if (!URL_ || !TOKEN) return json({ error: "no store" }, 503);
  try {
    return json(await totals(await visitor(req)));
  } catch {
    return json({ error: "store unavailable" }, 502);
  }
}

export async function POST(req: Request) {
  if (!URL_ || !TOKEN) return json({ error: "no store" }, 503);
  let body: { view?: unknown; reaction?: unknown; on?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "bad request" }, 400);
  }
  try {
    const who = await visitor(req);
    const rl = `zoro:rl:${who}`;
    const [count] = await redis([["INCR", rl], ["EXPIRE", rl, 60]]);
    if (Number(count) > LIMIT) return json({ error: "slow down" }, 429);
    if (body.view === true) {
      // Counted only the first time today this visitor is seen.
      const day = new Date().toISOString().slice(0, 10);
      const [isNew] = await redis([["PFADD", SEEN(day), who], ["EXPIRE", SEEN(day), 2 * 86400]]);
      if (Number(isNew) === 1) await redis([["INCR", VIEWS]]);
    } else if (typeof body.reaction === "string" && (REACTIONS as readonly string[]).includes(body.reaction)) {
      const key = REACTED(body.reaction as Reaction);
      await redis([body.on === false ? ["SREM", key, who] : ["SADD", key, who]]);
    } else {
      return json({ error: "bad request" }, 400);
    }
    return json(await totals(who));
  } catch {
    return json({ error: "store unavailable" }, 502);
  }
}
