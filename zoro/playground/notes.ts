import { DEFAULT_LOOK, HEAD_STYLES, Zoro } from "zoro-avatar";

const params = new URLSearchParams(location.search);
const SIZE = Number(params.get("size") ?? 480);
const secs = Number(params.get("t") ?? 1.6);
const sheet = document.getElementById("sheet")!;
const panels: HTMLCanvasElement[] = [];
const only = params.get("head");
const heads = only ? HEAD_STYLES.filter((h) => h === only) : HEAD_STYLES;
const SAVE_KEY = only ?? "all";
for (const head of heads) {
  const z = new Zoro({ reduced: false, glowAmount: 0.3, shadow: true, look: { ...DEFAULT_LOOK, head, fur: params.get("fur") !== "0" }, seed: 7 });
  z.setState("idle", true);
  for (let i = 0; i < 60; i++) z.update(1 / 60);
  z.emote("notes");
  for (let i = 0; i < Math.round(secs * 60); i++) z.update(1 / 60);
  const box = document.createElement("figure");
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  if (only) canvas.style.cssText = "width:480px;height:480px";
  const cap = document.createElement("figcaption");
  cap.textContent = head;
  box.append(canvas, cap);
  z.draw(canvas.getContext("2d")!, SIZE / 2, SIZE / 2, SIZE * 0.3);
  sheet.append(box);
  panels.push(canvas);
}
if (params.get("save") && only) {
  const flat = document.createElement("canvas");
  flat.width = flat.height = SIZE;
  const f = flat.getContext("2d")!;
  f.fillStyle = "#14162a";
  f.fillRect(0, 0, SIZE, SIZE);
  f.drawImage(panels[0], 0, 0);
  const b = await new Promise<Blob | null>((done) => flat.toBlob(done, "image/png"));
  await fetch(`http://localhost:5190/lighting/notes-${SAVE_KEY}.png`, { method: "POST", body: b });
} else if (params.get("save")) {
  const out = document.createElement("canvas");
  out.width = SIZE * 3;
  out.height = SIZE * 2;
  const o = out.getContext("2d")!;
  o.fillStyle = "#0e0e12";
  o.fillRect(0, 0, out.width, out.height);
  panels.forEach((c, i) => {
    o.drawImage(c, (i % 3) * SIZE, Math.floor(i / 3) * SIZE);
    o.fillStyle = "#8a8c96";
    o.font = "16px system-ui";
    o.fillText(HEAD_STYLES[i], (i % 3) * SIZE + 12, Math.floor(i / 3) * SIZE + 22);
  });
  await new Promise<void>((done) => out.toBlob((b) => void fetch("http://localhost:5190/lighting/notes.png", { method: "POST", body: b }).then(() => done()), "image/png"));
}
(window as unknown as { sheetDone: boolean }).sheetDone = true;
