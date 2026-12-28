/**
 * 空の帯。雲のてっぺんから地上までの空の色を、太陽の高さと実際の湿度から 1 本の帯として計算する。
 * 背景も、氷の中の色も、文字の白黒も、標本箱の柱も、すべてこの帯から取る。ほかに色の出どころはない。
 */
import { airAt, smooth } from "./sky.ts";
import type { Sky } from "./sky.ts";
import { sunAltitude } from "./sun.ts";

/** 線形の RGB */
export type Rgb = [number, number, number];
export const STRIP = 256;

const mix = (a: Rgb, b: Rgb, u: number): Rgb => [
  a[0] + (b[0] - a[0]) * u,
  a[1] + (b[1] - a[1]) * u,
  a[2] + (b[2] - a[2]) * u,
];
const times = (a: Rgb, k: number): Rgb => [a[0] * k, a[1] * k, a[2] * k];

interface Tone {
  zenith: Rgb;
  horizon: Rgb;
  cloud: Rgb;
  /** 朝夕に、低い雲が地平の光で染まる度合い */
  blush: number;
}
// 氷は光を通すので、うしろの空が暗いほどよく見える。昼も、高い空の深い青までしか明るくしない
const NIGHT: Tone = {
  zenith: [0.0018, 0.005, 0.018],
  horizon: [0.01, 0.028, 0.078],
  cloud: [0.012, 0.024, 0.056],
  blush: 0,
};
const DUSK: Tone = { zenith: [0.01, 0.03, 0.135], horizon: [0.31, 0.078, 0.125], cloud: [0.05, 0.042, 0.13], blush: 1 };
const DAY: Tone = { zenith: [0.004, 0.03, 0.165], horizon: [0.036, 0.15, 0.4], cloud: [0.076, 0.134, 0.225], blush: 0 };

function toneFor(sun: number): Tone {
  const dawn = smooth(-13, -3.5, sun);
  const noon = smooth(-2, 9, sun);
  const blend = (k: "zenith" | "horizon" | "cloud"): Rgb => mix(mix(NIGHT[k], DUSK[k], dawn), DAY[k], noon);
  return { zenith: blend("zenith"), horizon: blend("horizon"), cloud: blend("cloud"), blush: dawn * (1 - noon) };
}

export interface Strip {
  /** 上端から地上まで、STRIP 個の線形 RGB */
  colours: Array<Rgb>;
  /** 雲の濃さ 0..1 */
  cloud: Float32Array;
  /** 太陽（なければ月）の光の色 */
  light: Rgb;
  /** 0 = 夜, 1 = 昼 */
  day: number;
  /** 積もった雪の、光の当たる所と陰 */
  snow: { lit: Rgb; shade: Rgb };
}

/** 地面の雪。上に黒か白の字を置くので、どちらの字も読みにくい中間の明るさにはしない */
function snowFor(sun: number): Strip["snow"] {
  if (sun > 4) {
    // 低い日の光は、雪を赤く照らす
    const high = smooth(5, 14, sun);
    return {
      lit: mix([0.92, 0.72, 0.66], [0.78, 0.88, 0.97], high),
      shade: mix([0.42, 0.38, 0.6], [0.3, 0.45, 0.66], high),
    };
  }
  const dawn = smooth(-12, -4, sun);
  return {
    lit: mix([0.07, 0.105, 0.19], [0.3, 0.17, 0.2], dawn),
    shade: mix([0.026, 0.042, 0.088], [0.075, 0.07, 0.155], dawn),
  };
}

export function stripOf(sky: Pick<Sky, "levels" | "ground" | "time" | "lat" | "lon">, top: number): Strip {
  const sun = sunAltitude(sky.time, sky.lat, sky.lon);
  const tone = toneFor(sun);
  const day = smooth(-7, 6, sun);
  const span = Math.max(1, top - sky.ground);
  const cloud = new Float32Array(STRIP);
  const colours: Array<Rgb> = [];
  // 上端より上にある雲も、光をさえぎる
  let depth = 0;
  for (let h = 12_000; h > top; h -= 200) {
    depth += (smooth(84, 99, airAt(sky.levels, h).rh) * 200) / 1500;
  }
  depth = Math.min(depth, 1);
  for (let i = 0; i < STRIP; i++) {
    const u = i / (STRIP - 1);
    const h = top - u * span;
    const wet = smooth(80, 99, airAt(sky.levels, h).rh);
    cloud[i] = wet;
    depth += (wet * span) / STRIP / 1500;
    const under = 1 - Math.exp(-depth * 1.1);
    const clear = mix(tone.horizon, tone.zenith, smooth(-600, 7600, h) ** (0.8 - 0.5 * tone.blush));
    const cover = mix(tone.cloud, tone.horizon, 0.5 * tone.blush * smooth(3200, 0, h - sky.ground));
    const veiled = mix(clear, cover, Math.max(wet * 0.86, under * 0.62));
    colours.push(times(veiled, 1 - 0.36 * (1 - Math.exp(-depth * 0.55))));
  }
  // 隣り合う高さの段差をならす
  for (let pass = 0; pass < 48; pass++) {
    for (let i = 1; i < STRIP - 1; i++) {
      colours[i] = mix(colours[i], mix(colours[i - 1], colours[i + 1], 0.5), 0.66);
    }
  }
  const moon: Rgb = [0.5, 0.64, 0.92];
  const low: Rgb = [1, 0.62, 0.36];
  const high: Rgb = [1, 0.97, 0.92];
  return {
    colours,
    cloud,
    light: mix(mix(moon, low, smooth(-10, -4, sun)), high, smooth(-1, 12, sun)),
    day,
    snow: snowFor(sun),
  };
}

/** 気象データがまだ、または届かないときの空。太陽の高さだけで決まる、薄曇りの空 */
export function bareStrip(time: number, lat: number, lon: number): Strip {
  const levels = [0, 12_000].map((h) => ({ p: 0, h, t: 0, rh: 91 })).toReversed();
  return stripOf({ levels, ground: 0, time, lat, lon }, 7000);
}

/** 画面の縦の位置に、帯のどこが見えているか。画面の上端から下端までで、帯のおよそ 3 分の 1 を見渡す */
export const VIEW = 0.34;
export function colourAt(strip: Strip, u: number, y = 0.5): Rgb {
  const x = Math.min(1, Math.max(0, u + (y - 0.5) * VIEW)) * (STRIP - 1);
  const i = Math.min(STRIP - 2, Math.floor(x));
  return mix(strip.colours[i], strip.colours[i + 1], x - i);
}

export const luminance = (c: Rgb): number => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];

export const DARK = "#0a1826";
export const PALE = "#f4f8fc";
/** 地の明るさに合わせた字の色。濃い字と淡い字の境目に近いほど、真っ黒と真っ白に寄せて、読みやすさを保つ */
export function inkOn(back: number): string {
  if (back > 0.179) {
    return back > 0.24 ? DARK : "#000000";
  }
  return back < 0.14 ? PALE : "#ffffff";
}

const byte = (x: number): number => {
  const c = Math.min(1, Math.max(0, x));
  return Math.round(255 * (c <= 0.0031308 ? c * 12.92 : 1.055 * c ** (1 / 2.4) - 0.055));
};
export const css = (c: Rgb): string => `rgb(${byte(c[0])} ${byte(c[1])} ${byte(c[2])})`;

/** 標本箱の柱に使う、帯そのもののグラデーション */
export function gradient(strip: Strip): string {
  const stops = Array.from({ length: 12 }, (_, i) => css(strip.colours[Math.round((i / 11) * (STRIP - 1))]));
  return `linear-gradient(${stops.join(",")})`;
}

/** 一週間の帯に敷く、昼と夜の色。雪の白が主役なので、色の差は抑える */
export function hourColour(time: number, lat: number, lon: number): Rgb {
  return mix([0.05, 0.08, 0.15], [0.2, 0.31, 0.47], smooth(-7, 3, sunAltitude(time, lat, lon)));
}
