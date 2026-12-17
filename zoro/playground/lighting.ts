import { DEFAULT_LOOK, HEAD_STYLES, Zoro, setLighting, type MascotState } from "zoro-avatar";

const params = new URLSearchParams(location.search);
const amount = Number(params.get("lit") ?? 1);
const heads = (params.get("heads") ?? "classic,ghost,orb").split(",");
const cases: { name: string; state: MascotState; look: [number, number] }[] = [
  { name: "idle", state: "idle", look: [0, 0] },
  { name: "turned", state: "idle", look: [0.8, -0.3] },
];
const SIZE = 480;
const sheet = document.getElementById("sheet")!;
const saves: Promise<void>[] = [];

function cell(label: string): { canvas: HTMLCanvasElement; box: HTMLElement } {
  const box = document.createElement("figure");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const cap = document.createElement("figcaption");
  cap.textContent = label;
  box.append(canvas, cap);
  return { canvas, box };
}

for (const head of heads) {
  if (!(HEAD_STYLES as readonly string[]).includes(head)) continue;
  const row = document.createElement("div");
  row.className = "row";
  const title = document.createElement("b");
  title.textContent = head;
  row.append(title);
  const panels: HTMLCanvasElement[] = [];
  for (const c of cases) {
    const z = new Zoro({ reduced: false, glowAmount: 0.3, shadow: true, look: { ...DEFAULT_LOOK, head: head as never }, seed: 7 });
    z.setState(c.state, true);
    z.lookX = c.look[0];
    z.lookY = c.look[1];
    z.lookActiveUntil = 1e9;
    for (let i = 0; i < 240; i++) z.update(1 / 60);
    for (const [label, lit] of [["before", 0], ["after", amount]] as const) {
      const { canvas, box } = cell(`${head} ${c.name} ${label}`);
      const ctx = canvas.getContext("2d")!;
      setLighting(lit);
      z.draw(ctx, SIZE / 2, SIZE / 2, SIZE * 0.3);
      row.append(box);
      panels.push(canvas);
    }
  }
  sheet.append(row);
  // ?save=1 posts a 2x2 sheet per head (idle, turned; before left, after right) to the dev sink.
  if (params.get("save") && panels.length === 4) {
    const out = document.createElement("canvas");
    out.width = SIZE * 2;
    out.height = SIZE * 2;
    const o = out.getContext("2d")!;
    o.fillStyle = "#0e0e12";
    o.fillRect(0, 0, out.width, out.height);
    panels.forEach((c, i) => o.drawImage(c, (i % 2) * SIZE, Math.floor(i / 2) * SIZE));
    o.fillStyle = "#8a8c96";
    o.font = "16px system-ui";
    o.fillText(`${head}: before`, 12, 22);
    o.fillText(`${head}: after`, SIZE + 12, 22);
    saves.push(new Promise<void>((done) => out.toBlob((b) => void fetch(`http://localhost:5190/lighting/${head}-${amount}.png`, { method: "POST", body: b }).then(() => done()), "image/png")));
  }
}
await Promise.all(saves);
setLighting(0);
(window as unknown as { sheetDone: boolean }).sheetDone = true;
