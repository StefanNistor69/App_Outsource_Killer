import { api } from "./api";
import { CLIENT } from "../shared/model";
const SIZE = 512;
const COLOURS = ["#2747d8", "#c2327a", "#00857c", "#e09600", "#7a4fd0", "#c9502b"];
const sheet = (size = SIZE) => { const c = document.createElement("canvas"); c.width = c.height = size; return { c, g: c.getContext("2d", { willReadFrequently: true })! }; };

/** The box around everything that counts as part of the symbol. */
function bounds(g: CanvasRenderingContext2D, counts: (d: Uint8ClampedArray, i: number) => boolean) {
  const S = g.canvas.width, d = g.getImageData(0, 0, S, S).data; let x0 = S, y0 = S, x1 = -1, y1 = -1;
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (counts(d, (y * S + x) * 4)) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  return x1 < 0 ? null : { x: x0, y: y0, w: x1 - x0 + 1, h: y1 - y0 + 1 };
}
/** Draws one part of a picture in the exact middle, with its longer side at the given share of the icon. */
function centre(g: CanvasRenderingContext2D, from: CanvasImageSource, b: { x: number; y: number; w: number; h: number }, share: number) {
  const k = (SIZE * share) / Math.max(b.w, b.h), w = b.w * k, h = b.h * k;
  g.imageSmoothingQuality = "high"; g.drawImage(from, b.x, b.y, b.w, b.h, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
}

/** Draws an app's icon as a PNG: Claude's drawing, or the emoji when there is none. */
async function png(id: string, svg: string | null, emoji: string) {
  const { c, g } = sheet(); let failed = false, done = false;
  if (svg) try {
    const i = new Image(); i.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg); await i.decode();
    g.drawImage(i, 0, 0, SIZE, SIZE); done = true;
    // On a plain background, a symbol that sits off centre or is too small or large is put right.
    const d = g.getImageData(0, 0, SIZE, SIZE).data, at = (x: number, y: number) => (y * SIZE + x) * 4, bg = [d[0], d[1], d[2], d[3]];
    const differs = (e: Uint8ClampedArray, i: number) => Math.abs(e[i] - bg[0]) + Math.abs(e[i + 1] - bg[1]) + Math.abs(e[i + 2] - bg[2]) + Math.abs(e[i + 3] - bg[3]) > 24;
    const plain = bg[3] === 255 && [at(SIZE - 1, 0), at(0, SIZE - 1), at(SIZE - 1, SIZE - 1)].every((i) => !differs(d, i)), b = plain ? bounds(g, differs) : null;
    if (b && b.x > 0 && b.y > 0 && b.x + b.w < SIZE && b.y + b.h < SIZE) {
      const side = Math.max(b.w, b.h) / SIZE, off = Math.max(Math.abs(b.x + b.w / 2 - SIZE / 2), Math.abs(b.y + b.h / 2 - SIZE / 2)) / SIZE;
      if (off > 0.02 || side < 0.45 || side > 0.8) {
        const copy = sheet(); copy.g.drawImage(c, 0, 0);
        g.fillStyle = `rgb(${bg[0]},${bg[1]},${bg[2]})`; g.fillRect(0, 0, SIZE, SIZE); centre(g, copy.c, b, Math.min(0.68, Math.max(0.56, side)));
      }
    }
  } catch { failed = true; }
  if (!done) {
    // iPhones draw emoji well away from where they are asked to. Use a sheet with room on every side,
    // find where the picture really landed, and move it to the middle.
    const e = sheet(1200); e.g.font = "300px system-ui, sans-serif"; e.g.textAlign = "center"; e.g.textBaseline = "middle"; e.g.fillStyle = "#fff"; e.g.fillText(emoji, 600, 600);
    g.fillStyle = COLOURS[[...id].reduce((n, ch) => (n * 31 + ch.charCodeAt(0)) >>> 0, 7) % COLOURS.length]; g.fillRect(0, 0, SIZE, SIZE);
    const b = bounds(e.g, (d, i) => d[i + 3] > 40); if (b) centre(g, e.c, b, 0.6);
  }
  return { png: c.toDataURL("image/png").split(",")[1], failed };
}
const busy = new Set<string>();
export async function finishIcons(apps: { id: string; icon: string; live: string | null; icon_rev: number | null; icon_svg: string | null }[]) {
  let any = false;
  for (const a of apps) {
    const key = `${a.id}:${a.icon_rev}`;
    if (!a.live || (a.icon_rev && a.icon_svg === null) || busy.has(key)) continue;
    busy.add(key); any = true;
    try { await api(`apps/${a.id}/icon`, { ...(await png(a.id, a.icon_svg, a.icon)), rev: a.icon_rev, client: CLIENT }); } catch { /* the emoji stays until next time */ }
  }
  return any;
}
