import { DEFAULT_LOOK, Zoro } from "zoro-avatar";
import { ORB_POSE } from "../src/poses";

const params = new URLSearchParams(location.search);
const SIZE = 480;
const sheet = document.getElementById("sheet")!;
const saves: Promise<void>[] = [];
const cases: { name: string; state?: "thinking"; always: Record<string, number> }[] = [
  { name: "thinking", state: "thinking", always: {} },
  { name: "left hand over its eye", always: { armL: -2.46, reachL: 1.3 } },
  { name: "both hands over eyes", always: { armL: -2.46, reachL: 1.3, armR: -2.46, reachR: 1.3 } },
  { name: "hand at its chin", always: { armL: -1.9, reachL: 1.3, elbowL: 0 } },
];
const rest = { ...ORB_POSE.always };
const panels: HTMLCanvasElement[] = [];
const row = document.createElement("div");
row.className = "row";
for (const c of cases) {
  ORB_POSE.always = { ...rest, ...c.always } as typeof ORB_POSE.always;
  const z = new Zoro({ reduced: false, glowAmount: 0.3, shadow: true, look: { ...DEFAULT_LOOK, head: "orb" }, seed: 7 });
  z.setState(c.state ?? "idle", true);
  // Looking a little left, its eyes sit square on its face and the hands (set for that) land on them.
  z.lookX = c.state ? 0 : -0.4;
  z.lookActiveUntil = 1e9;
  for (let i = 0; i < 240; i++) z.update(1 / 60);
  for (const [label, keep] of [["face only", false], ["with hand over", true]] as const) {
    const box = document.createElement("figure");
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = SIZE;
    const cap = document.createElement("figcaption");
    cap.textContent = `${c.name}: ${label}`;
    box.append(canvas, cap);
    const z2 = z as unknown as { orbSolid: { front: HTMLCanvasElement | null } | null };
    z.draw(canvas.getContext("2d")!, SIZE / 2, SIZE / 2, SIZE * 0.3); // draws (and caches) with the layer
    if (!keep) {
      const front = z2.orbSolid?.front ?? null;
      if (z2.orbSolid) z2.orbSolid.front = null;
      const ctx = canvas.getContext("2d")!;
      ctx.clearRect(0, 0, SIZE, SIZE);
      z.draw(ctx, SIZE / 2, SIZE / 2, SIZE * 0.3);
      if (z2.orbSolid) z2.orbSolid.front = front;
    }
    row.append(box);
    panels.push(canvas);
  }
}
sheet.append(row);
ORB_POSE.always = rest as typeof ORB_POSE.always;
if (params.get("save")) {
  const out = document.createElement("canvas");
  out.width = SIZE * 2;
  out.height = SIZE * cases.length;
  const o = out.getContext("2d")!;
  o.fillStyle = "#0e0e12";
  o.fillRect(0, 0, out.width, out.height);
  panels.forEach((c, i) => o.drawImage(c, (i % 2) * SIZE, Math.floor(i / 2) * SIZE));
  saves.push(new Promise<void>((done) => out.toBlob((b) => void fetch("http://localhost:5190/lighting/occlusion.png", { method: "POST", body: b }).then(() => done()), "image/png")));
}
await Promise.all(saves);
(window as unknown as { sheetDone: boolean }).sheetDone = true;
