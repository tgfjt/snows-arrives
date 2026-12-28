/**
 * 落下。画面で動くものの速さは、ここにある 1 つの速さだけで決まる。
 * 結晶も、まわりの雪も、霧も、向きも、音も、この速さから計算し、それぞれの勢いは持たせない。
 * だから手を止めると、すべてが同時に、ごくゆっくりした速さまで静まる。
 */
import { FALL } from "../core/fate.ts";
import { smooth } from "../core/sky.ts";

/** スクロールの刻みをならす時間（秒）。すべてのものが同じだけならされる */
const EASE = 0.085;

/** 1m を何 px で落ちるか。急かさず、長すぎもしないように、画面 10 枚から 18 枚ぶんの道のりにする */
export function pixelsPerMetre(span: number, height: number): number {
  const px = Math.min(18 * height, Math.max(10 * height, span * 3));
  return px / Math.max(span, 1);
}

/** 触れずに見ているとき、結晶が変わりつづける所と、そのあとの所にかける秒数 */
const CHANGING = 46;
const REST_OF_WAY = 11;
/**
 * ひとりでに落ちる速さ（1 秒に進む、道のりの割合）。
 * @param u いまいる所 0..1
 * @param until 結晶が大きさを変えおわる所 0..1
 */
export function pace(u: number, until: number): number {
  const early = until / CHANGING;
  const late = Math.max(early, (1 - until) / REST_OF_WAY);
  return early + (late - early) * smooth(until - 0.02, until + 0.06, u);
}

/** 速さ v (px/s) のとき、まわりの雪が流れる速さ。速くなるほど抑えて、吹雪にしない */
export function drift(v: number): number {
  return 26 * Math.asinh(v / 7);
}

/** 整数 i ごとに決まる、-1 から 1 のばらばらな値 */
function scatter(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43_758.5453;
  return (x - Math.floor(x)) * 2 - 1;
}

/** ばらばらな値を滑らかにつないだもの。どこまで行っても、同じ動きを繰り返さない */
function wander(x: number): number {
  const i = Math.floor(x);
  const f = x - i;
  const s = f * f * f * (f * (f * 6 - 15) + 10);
  return scatter(i) * (1 - s) + scatter(i + 1) * s;
}

/** 着いた結晶の向き。二本の枝の先が雪に載り、少しだけ傾く */
const REST = 0.11;
/** 結晶は六回対称なので、これだけ回ると元の姿に重なる */
const SIXTH = Math.PI / 3;

/**
 * 結晶の向き。周期のある往復ではなく、一方へゆっくり回り、その速さがむらに変わる。
 * @param moved 落ちた動きの量 px。戻れば、向きも同じ道を戻る
 */
export function facing(moved: number): number {
  return REST + moved * 0.00062 + 0.13 * wander(moved / 430 + 5) + 0.05 * wander(moved / 170 + 40);
}

export class Descent {
  /** いまの位置 px。スクロール位置を、わずかにならしたもの */
  pos = 0;
  /** いまの速さ px/s。下向きが正 */
  v = 0;
  /** まわりの雪が流れた量 px */
  flow = 0;
  /** まわりの雪の揺れの位相。流れた分だけ進む */
  sway = 0;
  /** 結晶が落ちた動きの量 px。着いたら増えない */
  private moved = 0;
  private landed = 0;
  /** 着くときの向き。元の姿に重なる向きのうち、いちばん近いもの */
  private rest = REST;

  /** 動きを減らす設定か。まわりの雪と結晶の向きを動かさない */
  calm = false;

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
    if (this.calm) {
      this.landed = landed;
      return;
    }
    const rate = drift(this.v) * (1 - landed) - drift(snow) * landed;
    this.flow += rate * dt;
    this.sway += Math.abs(rate) * dt * 0.07;
    this.moved += drift(this.v) * (1 - landed) * dt;
    // 位置と同じだけならす。スクロールの刻みで、向きがかくつかないように
    this.landed += (landed - this.landed) * (1 - Math.exp(-dt / EASE));
    // 着きはじめてから行き先を変えると、向きが飛ぶ
    if (this.landed < 0.001) {
      this.rest = REST + Math.round((facing(this.moved) - REST) / SIXTH) * SIXTH;
    }
  }

  /** 結晶の向き。着くにつれて、決まった向きに落ち着く */
  get spin(): number {
    return facing(this.moved) * (1 - this.landed) + this.rest * this.landed;
  }
}

/** 手を離しているあいだに落ちる速さ px/s。実際の雪の 8 倍で、目盛りが動いて見えるいちばん遅いくらい */
export const restSpeed = (perMetre: number): number => 8 * FALL * perMetre;
