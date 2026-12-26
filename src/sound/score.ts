/**
 * 結晶の楽譜。結晶が伸びた分だけ音符を置き、その高さの気温と湿り気で音を決める。
 * 音符は時間ではなく高さに並ぶ。だから速く落ちれば駆け足に、戻れば逆さに、止まれば静かになる。
 */
import type { Fate, Step } from "../core/fate.ts";
import { kindOf } from "../core/letter.ts";
import type { Kind } from "../core/letter.ts";

export type Voice = Kind | "drop" | "land";
export interface Note {
  /** 落ちる道のりの中の位置。0 = 上端、1 = 地上 */
  u: number;
  voice: Voice;
  /** 高さ Hz */
  f: number;
  /** 強さ 0..1 */
  v: number;
  /** 左右 −1..1 */
  pan: number;
}

/** 純正律の五音。どの二つが重なっても濁らない */
const SCALE = [1, 9 / 8, 5 / 4, 3 / 2, 5 / 3];
const ROOT = 146.83;

/** 寒いほど高い。0℃ で D4、−60℃ でその 3 オクターブ上 */
export function pitch(t: number, step = 0): number {
  const cold = Math.min(60, Math.max(0, -t));
  const degree = Math.round((cold / 60) * 15) + step;
  const octave = Math.floor(degree / 5);
  return ROOT * 2 * 2 ** octave * SCALE[degree - octave * 5];
}

export function scoreOf(fate: Fate): Array<Note> {
  const { steps } = fate;
  const last = steps.at(-1);
  if (fate.ending === "none" || !last) {
    return [];
  }
  const span = fate.top - last.h;
  const at = (h: number): number => (fate.top - h) / span;
  const notes: Array<Note> = [];
  const peak = Math.max(fate.size / 2, 0.03);
  const add = (s: Step, h: number, voice: Voice, v: number, step = 0): void => {
    const n = notes.length;
    // 六つの枝を順にめぐるように、左右へ振る
    notes.push({ u: at(h), voice, f: pitch(s.air.t, step), v, pan: Math.sin((n * Math.PI) / 3 + 0.4) * 0.6 });
  };
  let grown = 0;
  let quiet = 0;
  const contour = [0, 2, 1, 4, 3, 1, 2, 0];
  for (let i = 1; i < steps.length; i++) {
    const s = steps[i];
    if (s.melt >= 1) {
      if (i % 3 === 0) {
        add(s, s.h, "drop", 0.32 + 0.18 * Math.sin(i * 1.7), contour[i % 8] - 5);
      }
      continue;
    }
    if (s.melt > 0 || s.r <= 0) {
      continue;
    }
    const change = Math.abs(s.r - steps[i - 1].r) / peak;
    grown += change;
    quiet += steps[i - 1].h - s.h;
    // 半径が 1/44 伸びるごとにひとつ。伸びない層でも、300m にひとつは鳴らす
    while (grown >= 1 / 44) {
      grown -= 1 / 44;
      quiet = 0;
      const sub = Math.min(1, grown / Math.max(change, 1e-6));
      add(s, s.h + sub * (steps[i - 1].h - s.h), kindOf(s), 0.55 + 0.35 * (s.r / peak), contour[notes.length % 8]);
    }
    if (quiet >= 300) {
      quiet = 0;
      add(s, s.h, kindOf(s), 0.4, contour[notes.length % 8] - 5);
    }
  }
  if (fate.ending !== "gone") {
    notes.push({ u: 1, voice: "land", f: ROOT, v: 0.8, pan: 0 });
  }
  return notes.toSorted((a, b) => a.u - b.u);
}

/** 音色。倍音の比・強さ・減りかたと、立ち上がり */
interface Timbre {
  parts: Array<[ratio: number, gain: number, decay: number]>;
  attack: number;
  /** 音の終わりに向けて下がる割合 */
  bend: number;
}
// 細い氷の針を打ったときの、割り切れない倍音
const NEEDLE: Array<[number, number, number]> = [
  [1, 1, 0.42],
  [2.756, 0.3, 0.2],
  [5.404, 0.11, 0.08],
];
export const TIMBRE: Record<Voice, Timbre> = {
  fern: { parts: NEEDLE, attack: 0.003, bend: 0 },
  sector: { parts: [[0.5, 0.35, 0.8], ...NEEDLE], attack: 0.006, bend: 0 },
  plate: {
    parts: [
      [0.5, 0.5, 0.9],
      [1, 1, 0.8],
      [2.01, 0.16, 0.5],
    ],
    attack: 0.05,
    bend: 0,
  },
  column: {
    parts: [
      [0.5, 0.9, 0.7],
      [1.0, 0.5, 0.5],
      [2.756, 0.08, 0.15],
    ],
    attack: 0.012,
    bend: 0,
  },
  dry: { parts: [[1, 0.6, 0.35]], attack: 0.02, bend: 0 },
  still: { parts: [[1, 0.5, 0.6]], attack: 0.06, bend: 0 },
  drop: {
    parts: [
      [1, 0.9, 0.09],
      [2.1, 0.2, 0.04],
    ],
    attack: 0.002,
    bend: -0.32,
  },
  land: {
    parts: [
      [0.5, 0.8, 0.9],
      [1, 1, 1.3],
      [1.5, 0.55, 1.2],
      [2.5, 0.22, 1],
    ],
    attack: 0.09,
    bend: 0,
  },
};
