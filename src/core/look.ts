/** 空と氷と雪の色。太陽の高さだけで決まり、夜、朝夕、昼の三つの色を混ぜて作る。 */
import { smooth } from "./sky.ts";

/** 線形の RGB */
export type Rgb = [number, number, number];

export interface Look {
  /** 真上、地平の上、地平の光 */
  zen: Rgb;
  mid: Rgb;
  glow: Rgb;
  /** 雲の、光の当たる所、陰、手前の底 */
  top: Rgb;
  side: Rgb;
  deep: Rgb;
  /** 地平の光の強さ */
  glowing: number;
  /** 氷を照らす光 */
  lamp: Rgb;
  /** 0 = 昼、1 = 夜 */
  dark: number;
  /** 積もった雪の、光の当たる所と陰 */
  lit: Rgb;
  shade: Rgb;
}

const lin = (hex: string): Rgb => {
  const one = (i: number): number => {
    const c = Number.parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  return [one(1), one(3), one(5)];
};

const DAY: Look = {
  zen: lin("#26496f"),
  mid: lin("#6f97ba"),
  glow: lin("#eef0ea"),
  top: lin("#e9f0f5"),
  side: lin("#7b9cba"),
  deep: lin("#3f668b"),
  glowing: 1,
  lamp: [1, 0.99, 0.97],
  dark: 0,
  lit: lin("#f2f6fa"),
  shade: lin("#93acc6"),
};
const DUSK: Look = {
  zen: lin("#1f3050"),
  mid: lin("#7a7484"),
  glow: lin("#f3c090"),
  top: lin("#f3c3a0"),
  side: lin("#76728a"),
  deep: lin("#36405a"),
  glowing: 1,
  lamp: [1, 0.86, 0.74],
  dark: 0.45,
  lit: lin("#f6dccb"),
  shade: lin("#8f8ba6"),
};
const NIGHT: Look = {
  zen: lin("#060c18"),
  mid: lin("#1b3150"),
  glow: lin("#6484a8"),
  top: lin("#6886a8"),
  side: lin("#1c3250"),
  deep: lin("#0b1626"),
  glowing: 0.6,
  lamp: [0.62, 0.82, 1],
  dark: 1,
  lit: lin("#5d7796"),
  shade: lin("#22364f"),
};

const mixed = (a: Look, b: Look, u: number): Look => {
  const one = (x: number, y: number): number => x + (y - x) * u;
  const all = (x: Rgb, y: Rgb): Rgb => [one(x[0], y[0]), one(x[1], y[1]), one(x[2], y[2])];
  return {
    zen: all(a.zen, b.zen),
    mid: all(a.mid, b.mid),
    glow: all(a.glow, b.glow),
    top: all(a.top, b.top),
    side: all(a.side, b.side),
    deep: all(a.deep, b.deep),
    glowing: one(a.glowing, b.glowing),
    lamp: all(a.lamp, b.lamp),
    dark: one(a.dark, b.dark),
    lit: all(a.lit, b.lit),
    shade: all(a.shade, b.shade),
  };
};
/** 前の空から、次の空へ移る途中の色 */
export const between = mixed;

/** 太陽の高さ（度）から、空の色を決める */
export const lookAt = (sun: number): Look =>
  sun < 0 ? mixed(NIGHT, DUSK, smooth(-10, -3, sun)) : mixed(DUSK, DAY, smooth(2, 10, sun));

/** 画面の下の字を濃い色にするか。空の下側が、字より明るい時刻だけ */
export const inkIsDark = (sun: number): boolean => sun > -5;

export const luminance = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

const byte = (x: number): number => {
  const c = Math.min(1, Math.max(0, x));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};
export const css = (c: Rgb): string => `rgb(${byte(c[0])} ${byte(c[1])} ${byte(c[2])})`;

/** 空を描く前と、描けない端末で見せる空。下の字が読めるように、濃い字を載せる時刻（inkIsDark）だけ、地平から下を明るくする */
export const backdrop = (l: Look): string => {
  const low = l.dark > 0.56 ? l.mid : mixed(l, { ...l, mid: l.top }, 0.72).mid;
  return `linear-gradient(${css(l.zen)}, ${css(l.mid)} 26%, ${css(low)} 42%)`;
};
/** 上に淡い字を載せる一枚の背景。下まで、字が読める暗さに保つ */
export const deepdrop = (l: Look): string =>
  `linear-gradient(${css(l.zen)}, ${css(mixed(l, { ...l, mid: l.zen }, 0.62).mid)})`;
