/** 空の鉛直分布（サウンディング）と、そこから導く湿りの物理。 */

export interface Level {
  /** 気圧 hPa */
  p: number;
  /** 海抜高度 m */
  h: number;
  /** 気温 ℃ */
  t: number;
  /** 相対湿度 %（GFSの定義: 0℃以上は水、−20℃以下は氷、その間は混合に対する値） */
  rh: number;
}

export interface Sky {
  name: string;
  lat: number;
  lon: number;
  /** 地表の海抜 m */
  ground: number;
  /** この空の時刻（UTC, unix 秒） */
  time: number;
  /** 現地時刻の表示に使う UTC からの差（分） */
  offset: number;
  /** 高い順 */
  levels: Array<Level>;
}

export interface Air {
  t: number;
  rh: number;
  /** 氷に対する過飽和度。0.15 なら 15% 過飽和、負なら乾いている */
  sigma: number;
  /** 湿球温度 ℃（雪が融けるかはこちらで決まる） */
  wet: number;
}

const clamp = (x: number, a: number, b: number): number => Math.min(b, Math.max(a, x));
export const smooth = (a: number, b: number, x: number): number => {
  const u = clamp((x - a) / (b - a), 0, 1);
  return u * u * (3 - 2 * u);
};

/** 飽和水蒸気圧 hPa（Magnus 式） */
export const esWater = (t: number): number => 6.112 * Math.exp((17.62 * t) / (243.12 + t));
export const esIce = (t: number): number => 6.112 * Math.exp((22.46 * t) / (272.62 + t));

function esMixed(t: number): number {
  if (t >= 0) {
    return esWater(t);
  }
  if (t <= -20) {
    return esIce(t);
  }
  const w = (t + 20) / 20;
  return w * esWater(t) + (1 - w) * esIce(t);
}

/**
 * 格子平均の湿度から、雲の中で結晶がじかに触れる過飽和度を見積もる。
 * 格子がほぼ飽和していれば雲の中とみなし、過冷却水滴が残る暖かい側ほど
 * 水飽和へ寄せる（中谷ダイヤグラムの縦軸の上限は水飽和）。
 */
export function supersaturation(t: number, rh: number): number {
  const mean = ((rh / 100) * esMixed(t)) / esIce(t) - 1;
  const water = esWater(t) / esIce(t) - 1;
  const cloud = smooth(82, 98, rh);
  const liquid = smooth(-38, -12, t);
  const inCloud = Math.max(mean, 0.035 + water * (0.12 + 0.88 * liquid) * 0.95);
  return mean * (1 - cloud) + inCloud * cloud;
}

/** Stull (2011) の湿球温度近似 */
export function wetBulb(t: number, rh: number): number {
  const r = clamp(rh, 5, 99);
  return (
    t * Math.atan(0.151977 * Math.sqrt(r + 8.313659)) +
    Math.atan(t + r) -
    Math.atan(r - 1.676331) +
    0.00391838 * r ** 1.5 * Math.atan(0.023101 * r) -
    4.686035
  );
}

/** 高度 h の空気。最上層より上・最下層より下は端の値で外挿する。 */
export function airAt(levels: Array<Level>, h: number): Air {
  const last = levels.length - 1;
  let i = 0;
  while (i < last - 1 && levels[i + 1].h > h) {
    i++;
  }
  const a = levels[i];
  const b = levels[i + 1];
  const u = clamp((a.h - h) / (a.h - b.h || 1), 0, 1);
  const t = a.t + (b.t - a.t) * u;
  const rh = a.rh + (b.rh - a.rh) * u;
  return { t, rh, sigma: supersaturation(t, rh), wet: wetBulb(t, rh) };
}
