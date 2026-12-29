/** 結晶の置き場所。画面の大きさと、字の置かれた所から決める */

export interface Spot {
  x: number;
  y: number;
  /** 中心から枝の先まで */
  r: number;
}

/** 背の低い横長の画面では、文を左に、結晶を右に置く */
export const isWide = (w: number, h: number): boolean => w > h * 1.15;

/** 字の置かれた所。上の字の下の端、下の字の上の端、下の字とボタンの右の端 */
export interface Words {
  from: number;
  low: number;
  right: number;
}
const GAP = 12;

/** 落ちているあいだの場所と、いちばん大きいときの半径。字にかかるときだけ、残った所へ寄せて小さくする */
export function falling(w: number, h: number, { from, low, right }: Words): Spot {
  if (isWide(w, h)) {
    const r = Math.min(h * 0.38, Math.max(40, (w - right) / 2 - GAP));
    return { x: Math.max(w * 0.62, right + GAP + r), y: h * 0.48, r };
  }
  const r = Math.min(w * 0.4, h * 0.27, Math.max(24, (low - from) / 2));
  return { x: w / 2, y: Math.max(from + r, Math.min(h * 0.4, low - r)), r };
}

/**
 * 着いたところの場所と、雪面の上の端
 * @param from 上の字の下の端
 * @param area 結末の文とボタンのある所
 */
export function resting(
  w: number,
  h: number,
  from: number,
  area: { top: number; right: number },
): Spot & { ground: number } {
  if (isWide(w, h)) {
    const r = Math.min((w - area.right) * 0.42, h * 0.46);
    return { x: (area.right + w) / 2, y: h * 0.62, r, ground: h * 0.62 - r * 0.78 };
  }
  const room = area.top - 14 - from;
  const r = Math.max(36, Math.min(w * 0.4, room * 0.62));
  const y = area.top - 14 - Math.max(r * 0.6, room * 0.42);
  return { x: w / 2, y, r, ground: Math.max(from + 8, y - r * 0.95) };
}
