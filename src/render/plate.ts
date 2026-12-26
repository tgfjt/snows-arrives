import { cellAt } from "../core/lattice.ts";
import { depths, wedge } from "../core/grow.ts";
import type { Crystal } from "../core/grow.ts";

export const GRID = 501;
const HALF = 250;
const ROW = 0.8660254;

/** くさびを 501×501 の正方形に開く。シェーダーがそのまま引ける形。 */
export function unfold(c: Crystal): Float32Array<ArrayBuffer> {
  const w = wedge();
  const depth = depths(w, c.life);
  const R = c.radius;
  const out = new Float32Array(GRID * GRID * 4);
  for (let r = -R; r <= R; r++) {
    for (let q = -R; q <= R; q++) {
      const o = ((r + R) * GRID + q + R) * 4;
      const i = cellAt(w, q, r);
      out[o] = i < 0 ? 9 : c.life[i * 4];
      out[o + 1] = i < 0 ? 9 : c.life[i * 4 + 1];
      out[o + 2] = i < 0 ? 9 : c.life[i * 4 + 2];
      out[o + 3] = i < 0 ? 0 : depth[i];
    }
  }
  return out;
}

/** 平面の点（セル単位）が凍った時刻。氷でなければ null */
export function frozenAt(grid: Float32Array, x: number, y: number): number | null {
  const r = y / ROW;
  const q = x - r / 2;
  let a = Math.round(q);
  let b = Math.round(r);
  const c = Math.round(-q - r);
  const da = Math.abs(a - q);
  const db = Math.abs(b - r);
  const dc = Math.abs(c + q + r);
  if (da > db && da > dc) {
    a = -b - c;
  } else if (db > dc) {
    b = -a - c;
  }
  if (Math.abs(a) > HALF || Math.abs(b) > HALF) {
    return null;
  }
  const t = grid[((b + HALF) * GRID + a + HALF) * 4];
  return t <= 1 ? t : null;
}

/** 時刻 now に氷があるか。null は、いちばん大きかったときの形 */
const iceAt = (g: Float32Array, o: number, now: number | null): boolean =>
  now === null ? g[o] <= 1 : (g[o] <= now && g[o + 1] > now) || (g[o + 2] <= now && now < 2);

/** 氷の半径（セル） */
export function extent(grid: Float32Array, now: number | null): number {
  let far = 0;
  for (let r = -HALF; r <= HALF; r++) {
    for (let q = -HALF; q <= HALF; q++) {
      if (iceAt(grid, ((r + HALF) * GRID + q + HALF) * 4, now)) {
        far = Math.max(far, q * q + q * r + r * r);
      }
    }
  }
  return Math.sqrt(far);
}

/** 単色の小さな影絵。タブのアイコンと、WebGL の使えない環境の代わりに使う。 */
export function drawFlat(
  canvas: HTMLCanvasElement,
  grid: Float32Array,
  reach: number,
  now: number | null,
  ink: [number, number, number] = [255, 255, 255],
): void {
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    return;
  }
  const n = canvas.width;
  const img = ctx.createImageData(n, n);
  const scale = (reach * 2.08) / n;
  const sub = n < 100 ? 4 : 2;
  for (let y = 0; y < n; y++) {
    for (let x = 0; x < n; x++) {
      let on = 0;
      for (let k = 0; k < sub * sub; k++) {
        const px = (x + ((k % sub) + 0.5) / sub - n / 2) * scale;
        const py = (y + (Math.floor(k / sub) + 0.5) / sub - n / 2) * scale;
        const r = Math.round(py / ROW);
        const q = Math.round(px - py / ROW / 2);
        if (Math.abs(q) <= HALF && Math.abs(r) <= HALF && iceAt(grid, ((r + HALF) * GRID + q + HALF) * 4, now)) {
          on++;
        }
      }
      img.data.set([...ink, (255 * on) / (sub * sub)], (y * n + x) * 4);
    }
  }
  ctx.putImageData(img, 0, 0);
}
