/** 計算した結果を、人が読む文に直す。すべて計算した値からだけ書く。 */
import type { Fate, Step } from "./fate.ts";
import { DZ, FALL } from "./fate.ts";
import { branching, cellsFor } from "./grow.ts";
import { airAt } from "./sky.ts";
import type { Sky } from "./sky.ts";
import { locale, t } from "../text/index.ts";

/** 高さは、1,000m より上では 50m、下では 10m の単位で言う */
export function round(h: number): number {
  const step = h >= 1000 ? 50 : 10;
  return Math.round(h / step) * step;
}

/** 読み上げのための高さと気温。記号は読み飛ばされることがあるので、言葉で書く */
export const metres = (h: number): string => t("measure.metres", { n: round(h).toLocaleString(locale) });

export function degrees(c: number): string {
  const r = Math.round(c);
  if (r === 0) {
    return t("measure.zeroDegrees");
  }
  return t(r < 0 ? "measure.degreesBelow" : "measure.degreesAbove", { n: Math.abs(r) });
}

export type Kind = "fern" | "sector" | "plate" | "column" | "dry" | "still";

export function kindOf(s: Step): Kind {
  const { t, sigma } = s.air;
  if (sigma < -0.03) {
    return "dry";
  }
  if (sigma < 0.02) {
    return "still";
  }
  if (t > -10 && t < -4) {
    return "column";
  }
  const b = branching(t, sigma);
  if (b > 1.5) {
    return "fern";
  }
  return b > 0.45 ? "sector" : "plate";
}

/** 六角のまま広がったのか、先に伸びた枝の先が広がったのか。その空気だけでは決まらない */
export function shapeOf(fate: Fate, i: number): Kind | "tip" {
  const kind = kindOf(fate.steps[i]);
  if (kind !== "plate") {
    return kind;
  }
  // 角板の空気に入ったときに、もう枝で広がっていたか
  let from = i;
  while (from > 0 && kindOf(fate.steps[from - 1]) === "plate") {
    from--;
  }
  let branched = 0;
  for (let k = 0; k < from; k++) {
    const k0 = kindOf(fate.steps[k]);
    if (k0 === "fern" || k0 === "sector") {
      branched += Math.max(0, fate.steps[k + 1].r - fate.steps[k].r);
    }
  }
  return branched > fate.steps[from].r * 0.45 ? "tip" : "plate";
}

export function stepAt(fate: Fate, h: number): Step | null {
  const { steps } = fate;
  if (h > steps[0].h) {
    return null;
  }
  const i = Math.min(steps.length - 1, Math.round((steps[0].h - h) / DZ));
  return steps[i];
}

/** その高さで、結晶が伸びていたか。痩せる層や融ける層なら false */
export function growsAt(fate: Fate, h: number): boolean {
  const s = stepAt(fate, h);
  return s !== null && s.r > 0 && s.melt < 1 && s.air.sigma >= 0.02 && s.air.t <= 0 && s.air.wet <= 0;
}

/** すきまがこれより少なければ、見た目は六角の板。これより多ければ、枝は細かく見える */
const SOLID = 0.93;
/** ここまで詰まっていれば、枝というより、縁に切れこみのある大きな形に見える */
const BROAD = 0.76;
const LACY = 0.6;
/** 空気から決まる形の名前を、実際に育って見えている形に合わせる。full は六角形に対する氷の詰まり具合 */
function seen<K extends Kind | "tip">(kind: K, full: number): K | "plate" | "wide" | "sector" {
  if (kind === "plate") {
    return full > 0 && full <= SOLID ? "wide" : kind;
  }
  if (kind !== "fern" && kind !== "sector" && kind !== "tip") {
    return kind;
  }
  if (full > SOLID) {
    return "plate";
  }
  if (full > BROAD) {
    return "wide";
  }
  return kind === "fern" && full > LACY ? "sector" : kind;
}

/** いま落ちている層をひとことで。full は、いま見えている結晶の詰まり具合 */
export function layerLine(fate: Fate, h: number, full?: number, last = full): string {
  if (fate.ending === "none") {
    return t("falling.layer.noSnow");
  }
  const s = stepAt(fate, h);
  if (!s) {
    return t("falling.layer.beforeBirth");
  }
  // 目に見えないほど小さくなったら、もう消えたと言う
  if (fate.goneAt !== null && (h <= fate.goneAt || (h < fate.birth - 500 && s.r < fate.size * 0.04))) {
    return t("falling.layer.gone");
  }
  if (s.melt >= 1) {
    return t("falling.layer.melted");
  }
  // 途中でまた凍る空気に入れば、融けるのは止まる
  if (s.melt > 0 && s.air.wet > 0) {
    return t("falling.layer.melting");
  }
  // 0℃より暖かい空気では、融けはじめる前でも「伸びている」とは言わない
  const own = s.air.t > 0 ? "still" : shapeOf(fate, fate.steps.indexOf(s));
  // 枝の細かさは、落ちおわったときの姿で言う。途中と結果とで、同じ枝の呼び名が変わらない
  const kind = full === undefined ? own : seen(own, full > BROAD ? full : Math.min(BROAD, last ?? full));
  // 角が枝に伸びて見えるまでは、六角の板。そのあとは、板とは言わない
  const early =
    full === undefined
      ? (s.r / Math.max(fate.size / 2, 0.03)) * cellsFor(fate.size) < 26
      : full > SOLID || (s.r / Math.max(fate.size / 2, 0.03)) * cellsFor(fate.size) < 5;
  // 乾いた空気でも、目に見えて痩せるまでは「小さくなる」とは言わない
  if ((kind === "dry" && s.r > (fate.size / 2) * 0.86) || (kind === "still" && s.air.rh < 90)) {
    return t("falling.layer.dryAir");
  }
  if (kind === "wide") {
    return t(early ? "falling.layer.plate" : "falling.layer.wide");
  }
  if (kind === "plate" || ((kind === "fern" || kind === "sector") && early)) {
    return t(early ? "falling.layer.plate" : "falling.layer.wide");
  }
  return t(`falling.layer.${kind}`, { temp: cold(s.air.t) });
}

interface Span {
  kind: Kind | "tip";
  from: Step;
  mid: Step;
  to: Step;
  weight: number;
}

function spans(fate: Fate): Array<Span> {
  const out: Array<Span> = [];
  let run: Array<Step> = [];
  let kind: Kind | "tip" | null = null;
  const close = (): void => {
    if (kind === null || run.length < 4) {
      return;
    }
    const gain = Math.abs((run.at(-1)?.r ?? 0) - run[0].r) / Math.max(fate.size / 2, 0.02);
    const depth = (run.length * DZ) / 4000;
    const weight = kind === "column" ? depth * 0.6 : kind === "still" ? 0 : gain;
    out.push({ kind, from: run[0], mid: run[run.length >> 1], to: run.at(-1) ?? run[0], weight });
  };
  for (const [i, s] of fate.steps.entries()) {
    if (s.melt > 0 || s.r <= 0) {
      break;
    }
    const k = shapeOf(fate, i);
    if (k !== kind) {
      close();
      run = [];
      kind = k;
    }
    run.push(s);
  }
  close();
  return out;
}

/** 所要時間の言いかた。10 分の単位で言う */
export function duration(seconds: number): string {
  const min = Math.round(seconds / 600) * 10;
  if (seconds < 600) {
    return t("measure.underTenMinutes");
  }
  const hours = Math.floor(min / 60);
  const minutes = min % 60;
  if (min < 60) {
    return t("measure.minutes", { minutes });
  }
  return minutes === 0 ? t("measure.hours", { hours }) : t("measure.hoursAndMinutes", { hours, minutes });
}

/** 結晶の形をいちばん大きく決めた層。枝の目立つ結晶は、角板の層のほうが厚くても枝で言う */
function shaping(fate: Fate): Span | null {
  const all = spans(fate).filter((s) => s.weight > 0.12 && s.kind !== "still" && s.kind !== "dry");
  const branched = all.filter((s) => (s.kind === "fern" || s.kind === "sector") && s.weight > 0.25);
  const [top] = (branched.length > 0 ? branched : all).toSorted((a, b) => b.weight - a.weight);
  return top ?? null;
}
/** 保存した結晶の一覧に添える、形のひとこと */
export function shapeWord(fate: Fate, full = 0): string {
  const top = shaping(fate);
  return top && top.kind !== "still" && top.kind !== "dry" ? t(`box.shape.${seen(top.kind, full)}`) : "";
}

export interface Story {
  /** どうなったか */
  title: string;
  /** どこで生まれ、どんな空気で形が決まったか */
  body: Array<string>;
}

const plain = (h: number): string => round(h).toLocaleString(locale);
const cold = (c: number): string => (Math.round(c) || 0).toFixed(0).replace("-", t("number.minus"));

/** 0℃より冷たい空気の中で、いちばん高い湿度 % */
function dampest(levels: Sky["levels"]): number {
  let most = 0;
  for (let h = 0; levels.length > 0 && h <= 12_000; h += 200) {
    const a = airAt(levels, h);
    most = a.t < 0 ? Math.max(most, a.rh) : most;
  }
  return most;
}

/** 落ちおわったあとに読む文 */
export function story(fate: Fate, levels: Sky["levels"] = [], full = 0): Story {
  if (fate.ending === "none") {
    const most = dampest(levels);
    const dry = most > 0 && most < 90;
    return {
      title: t("letter.title.none"),
      body: [dry ? t("letter.dry") : t("letter.why")],
    };
  }
  const end = (fate.ending === "rain" ? fate.rainAt : fate.goneAt) ?? fate.steps.at(-1)?.h ?? 0;
  const values = { height: plain(end), birth: plain(fate.birth), duration: duration((fate.birth - end) / FALL) };
  const body = [t(`letter.body.${fate.ending}`, values)];
  if (fate.ending === "gone" || fate.ending === "rain") {
    return { title: t(`letter.title.${fate.ending}`), body };
  }
  // いちばん大きく形を変えた高さを、ひとつだけ言う
  const top = shaping(fate);
  if (top && top.kind !== "still" && top.kind !== "dry") {
    body.push(t(`letter.shape.${seen(top.kind, full)}`, { temp: cold(top.mid.air.t) }));
  }
  if (fate.ending === "snow" && (fate.steps.at(-1)?.melt ?? 0) > 0.02) {
    body.push(t("letter.body.melted"));
  }
  return { title: t(`letter.title.${fate.ending}`), body };
}

export const ending = (e: Fate["ending"]): string => t(`ending.${e}`);
