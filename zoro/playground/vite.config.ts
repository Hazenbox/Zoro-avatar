import react from "@vitejs/plugin-react";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const src = (p: string) => fileURLToPath(new URL(`../src/${p}`, import.meta.url));

/**
 * For the README's animations (capture.html): with ZORO_CAPTURE=1, the dev server takes each frame
 * the capture page renders and writes it to .capture/<scene>/ (gitignored), for ffmpeg to encode.
 * Off unless asked for, and never part of a build.
 */
function captureFrames(): Plugin {
  const out = fileURLToPath(new URL("../../.capture/", import.meta.url));
  return {
    name: "zoro-capture",
    apply: "serve",
    configureServer(server) {
      if (process.env.ZORO_CAPTURE !== "1") return;
      server.middlewares.use("/__capture", (req, res) => {
        const url = new URL(req.url ?? "", "http://x");
        const scene = (url.searchParams.get("scene") ?? "").replace(/[^a-z0-9-]/g, "");
        const name = (url.searchParams.get("name") ?? "").replace(/[^a-z0-9.-]/g, "");
        if (req.method !== "POST" || !scene || !name) {
          res.statusCode = 400;
          res.end();
          return;
        }
        const chunks: Buffer[] = [];
        req.on("data", (c: Buffer) => chunks.push(c));
        req.on("end", () => {
          mkdirSync(`${out}${scene}`, { recursive: true });
          writeFileSync(`${out}${scene}/${name}`, Buffer.concat(chunks));
          res.end("ok");
        });
      });
    },
  };
}

/**
 * In development, a stand-in for the views and reactions API (api/stats.ts at the repository
 * root, a Vercel function), with its rules: a visitor (address and browser) counts one view a
 * day and gives each reaction at most once. Kept in memory until the server stops.
 */
function statsStandIn(): Plugin {
  const kinds = ["love", "like", "wow", "yay", "rocket"];
  let views = 0;
  const seen = new Set<string>();
  const reacted = new Map(kinds.map((k) => [k, new Set<string>()]));
  return {
    name: "zoro-stats-stand-in",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/api/stats", (req, res) => {
        const who = `${req.socket.remoteAddress ?? ""}|${req.headers["user-agent"] ?? ""}`;
        const send = () => {
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({
            views,
            reactions: Object.fromEntries(kinds.map((k) => [k, reacted.get(k)!.size])),
            mine: kinds.filter((k) => reacted.get(k)!.has(who)),
          }));
        };
        if (req.method !== "POST") return send();
        let raw = "";
        req.on("data", (c: Buffer) => (raw += c));
        req.on("end", () => {
          try {
            const body = JSON.parse(raw) as { view?: boolean; reaction?: string; on?: boolean };
            const day = `${new Date().toISOString().slice(0, 10)}|${who}`;
            if (body.view && !seen.has(day)) {
              seen.add(day);
              views += 1;
            } else if (body.reaction && reacted.has(body.reaction)) {
              const set = reacted.get(body.reaction)!;
              if (body.on === false) set.delete(who);
              else set.add(who);
            }
          } catch {
            // A bad body changes nothing.
          }
          send();
        });
      });
    },
  };
}

// The playground runs on the library's own source, so an edit to src/ shows at once.
export default defineConfig({
  root: fileURLToPath(new URL(".", import.meta.url)),
  base: "./",
  plugins: [react(), captureFrames(), statsStandIn()],
  resolve: { alias: [{ find: /^zoro-avatar\/react$/, replacement: src("react.tsx") }, { find: /^zoro-avatar$/, replacement: src("index.ts") }] },
  build: { outDir: "../playground-dist", emptyOutDir: true },
});
