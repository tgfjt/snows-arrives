/**
 * 落下。画面で動くものの速さは、ここにある 1 つの速さだけで決まる。
 * 結晶も、まわりの雪も、霧も、傾きも、音も、この速さから計算し、それぞれの勢いは持たせない。
 * だから手を止めると、すべてが同時に、本物の雪の落ちる速さまで静まる。
 */
import { FALL } from "../core/fate.ts";

/** スクロールの刻みをならす時間（秒）。すべてのものが同じだけならされる */
const EASE = 0.085;

/** 1m を何 px で落ちるか。急かさないように、画面 14 枚から 30 枚ぶんの道のりにする */
export function pixelsPerMetre(span: number, height: number): number {
  const px = Math.min(30 * height, Math.max(14 * height, span * 4));
  return px / Math.max(span, 1);
}

/** 速さ v (px/s) のとき、まわりの雪が流れる速さ。速くなるほど抑えて、吹雪にしない */
export function drift(v: number): number {
  return 26 * Math.asinh(v / 7);
}

export class Descent {
  /** いまの位置 px。スクロール位置を、わずかにならしたもの */
  pos = 0;
  /** いまの速さ px/s。下向きが正 */
  v = 0;
  /** まわりの雪が流れた量 px */
  flow = 0;
  /** 揺れの位相。流れた分だけ進む */
  sway = 0;

  /** その場に置く。速さは生まれない */
  place(pos: number): void {
    this.pos = pos;
    this.v = 0;
  }

  /**
   * dt 秒進める。
   * @param target 行き先 px
   * @param landed 着地の度合い 0..1。着いたあとは、まわりの雪のほうが同じ遅さで降りてくる
   * @param snow 着いたあとに降りつづける速さ px/s
   */
  step(dt: number, target: number, landed = 0, snow = 0): void {
    const before = this.pos;
    this.pos += (target - this.pos) * (1 - Math.exp(-dt / EASE));
    if (Math.abs(target - this.pos) < 0.01) {
      this.pos = target;
    }
    this.v = (this.pos - before) / dt;
    const rate = drift(this.v) * (1 - landed) - drift(snow) * landed;
    this.flow += rate * dt;
    this.sway += Math.abs(rate) * dt * 0.07;
  }

  /** 結晶の傾き。速いほど傾き、止まれば戻る */
  get spin(): number {
    return 0.2 + 0.16 * Math.tanh(this.v / 2600) + 0.045 * Math.sin(this.sway * 0.8);
  }
}

/** 実際の雪の速さ px/s */
export const trueSpeed = (perMetre: number): number => FALL * perMetre;
