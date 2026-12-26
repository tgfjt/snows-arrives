/** ひとつぶの雪が、生まれた高さから地上までにたどる運命。 */
import { airAt, smooth } from "./sky.ts";
import type { Air, Level, Sky } from "./sky.ts";

export type Ending = "snow" | "sleet" | "rain" | "gone" | "none";

export interface Step {
  h: number;
  air: Air;
  /** 結晶の半径 mm（融ける前の、氷としての大きさ） */
  r: number;
  /** 融けた割合 0..1 */
  melt: number;
}

export interface Fate {
  ending: Ending;
  /** 画面が始まる高度 m。結晶が生まれる、すぐ上 */
  top: number;
  birth: number;
  /** 融け始める高度（融けないなら null） */
  meltAt: number | null;
  /** 完全に水になる高度 */
  rainAt: number | null;
  /** 消えた高度 */
  goneAt: number | null;
  /** 最大になったときの直径 mm */
  size: number;
  steps: Array<Step>;
}

export const DZ = 25;
/** 落下速度 m/s。板状・樹枝状の単結晶の代表値 */
export const FALL = 0.6;
/** 融けきるまでに要る (湿球温度 × 距離) K·m。気温減率 6.5K/km で約 300 m に相当 */
const MELT = 290;

const bell = (x: number, c: number, w: number): number => Math.exp(-(((x - c) / w) ** 2));

/** 面内（六角の広がり）の伸び µm/s。−15℃ で最大、−4〜−9℃ は柱に回り面内は遅い。 */
export function widening(t: number, sigma: number): number {
  if (sigma <= 0) {
    return sigma < -0.03 ? Math.max(-0.35, sigma * 0.5) : 0;
  }
  const habit = 0.09 + 0.95 * bell(t, -14.8, 3.4) + 0.3 * bell(t, -2.2, 1.6);
  return habit * smooth(0, 0.17, sigma) * 0.62;
}

export function fall(levels: Array<Level>, from: number, ground: number): Array<Step> {
  const steps: Array<Step> = [];
  let r = 0.02;
  let heat = 0;
  for (let h = from; ; h -= DZ) {
    const at = Math.max(h, ground);
    const air = airAt(levels, at);
    steps.push({ h: at, air, r: Math.max(r, 0), melt: Math.min(1, heat / MELT) });
    if (h <= ground) {
      return steps;
    }
    if (r <= 0) {
      continue;
    }
    if (air.wet > 0) {
      heat += air.wet * DZ;
    } else {
      r += (widening(air.t, air.sigma) * 1e-3 * DZ) / FALL;
    }
  }
}

/** 湿った氷点下の層の上端を、結晶が生まれうる高さとして拾う。 */
export function nurseries(levels: Array<Level>, ground: number): Array<number> {
  const tops: Array<number> = [];
  let inside = false;
  const start = Math.floor(Math.min(levels[0].h, 12_500) / DZ) * DZ;
  for (let h = start; h > ground; h -= DZ) {
    const a = airAt(levels, h);
    const moist = a.sigma > 0.015 && a.t < -5 && a.t > -62;
    if (moist && !inside) {
      tops.push(h);
    }
    inside = moist;
  }
  return tops;
}

export function fateOf(sky: Pick<Sky, "levels" | "ground">): Fate {
  const { levels, ground } = sky;
  let best: Fate | null = null;
  let bestScore = -1;
  for (const birth of nurseries(levels, ground)) {
    const steps = fall(levels, birth, ground);
    const end = steps.at(-1);
    const size = 2 * Math.max(...steps.map((s) => s.r));
    const gone = steps.find((s) => s.r <= 0);
    const melt = steps.find((s) => s.melt > 0);
    const rain = steps.find((s) => s.melt >= 1);
    const ending: Ending = gone ? "gone" : rain ? "rain" : (end?.melt ?? 0) > 0.15 ? "sleet" : "snow";
    // 地上へ届く手紙を、途中で消える手紙より優先する
    const score = size + (gone ? 0 : 1.2);
    if (score > bestScore) {
      bestScore = score;
      best = {
        ending,
        top: birth + DZ,
        birth,
        meltAt: gone ? null : (melt?.h ?? null),
        rainAt: gone ? null : (rain?.h ?? null),
        goneAt: gone?.h ?? null,
        size,
        steps,
      };
    }
  }
  if (best) {
    return best;
  }
  const steps = fall(levels, Math.max(ground + 6000, 6000), ground).map((s) => ({ ...s, r: 0, melt: 0 }));
  return { ending: "none", top: steps[0].h, birth: 0, meltAt: null, rainAt: null, goneAt: null, size: 0, steps };
}
