/** 空の記録を、人が読む言葉に直す。すべて計算した値からだけ書く。 */
import type { Fate, Step } from "./fate.ts";
import { DZ, FALL } from "./fate.ts";
import { branching } from "./grow.ts";
import { lines, t } from "../text/index.ts";

const DIGIT = lines("number.digits");

/** 2150 → 二千百五十 */
export function kanji(n: number): string {
  const x = Math.round(Math.abs(n));
  if (x === 0) {
    return t("number.zero");
  }
  if (x >= 10_000) {
    return `${kanji(Math.floor(x / 10_000))}${t("number.tenThousand")}${x % 10_000 === 0 ? "" : kanji(x % 10_000)}`;
  }
  let out = "";
  for (const [unit, name] of [
    [1000, t("number.thousand")],
    [100, t("number.hundred")],
    [10, t("number.ten")],
  ] as const) {
    const d = Math.floor(x / unit) % 10;
    if (d > 0) {
      out += (d > 1 ? DIGIT[d] : "") + name;
    }
  }
  return out + (x % 10 > 0 ? DIGIT[x % 10] : "");
}

export function metres(h: number): string {
  const step = h >= 1000 ? 50 : 10;
  return t("measure.metres", { n: kanji(Math.round(h / step) * step) });
}

export function degrees(c: number): string {
  const r = Math.round(c);
  if (r === 0) {
    return t("measure.zeroDegrees");
  }
  return t(r < 0 ? "measure.degreesBelow" : "measure.degreesAbove", { n: kanji(r) });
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
  return s !== null && s.r > 0 && s.melt < 1 && s.air.sigma >= 0.02 && s.air.wet <= 0;
}

/** いま落ちている層をひとことで */
export function layerLine(fate: Fate, h: number): string {
  if (fate.ending === "none") {
    return t("falling.layer.noSnow");
  }
  const s = stepAt(fate, h);
  if (!s) {
    return t("falling.layer.beforeBirth");
  }
  if (fate.goneAt !== null && h <= fate.goneAt) {
    return t("falling.layer.gone");
  }
  if (s.melt >= 1) {
    return t("falling.layer.melted");
  }
  // 途中でまた凍る空気に入れば、融けるのは止まる
  if (s.melt > 0 && s.air.wet > 0) {
    return t("falling.layer.melting");
  }
  return t(`falling.layer.${shapeOf(fate, fate.steps.indexOf(s))}`);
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

/** 所要時間の言いかた。num で数字の書きかたを変えられる */
export function duration(seconds: number, num: (n: number) => string = kanji): string {
  const min = Math.round(seconds / 600) * 10;
  if (seconds < 600) {
    return t("measure.underTenMinutes");
  }
  const h = num(Math.floor(min / 60));
  const m = num(min % 60);
  if (min < 60) {
    return t("measure.minutes", { minutes: m });
  }
  return min % 60 === 0 ? t("measure.hours", { hours: h }) : t("measure.hoursAndMinutes", { hours: h, minutes: m });
}

export interface Line {
  text: string;
  /** この行の話が当てはまる高さの、上と下。触れて読むとき、どの行の話かを示す */
  from: number;
  to: number;
}

const told = (from: number, to: number, texts: Array<string>): Array<Line> => texts.map((text) => ({ text, from, to }));
/** 行に書いた高さと、触れた高さがこれより離れたら、その行の話とはみなさない */
const NEAR = 400;

/** 着いたあとに読む手紙。1 要素が 1 行（縦書きの 1 列）。 */
export function letter(fate: Fate): Array<Line> {
  if (fate.ending === "none") {
    return told(-1, 0, lines("letter.noSnow"));
  }
  const out = told(
    fate.birth,
    fate.birth - 200,
    lines("letter.birth", { height: metres(fate.birth), temp: degrees(fate.steps[0].air.t) }),
  );
  const chosen = spans(fate)
    .toSorted((a, b) => b.weight - a.weight)
    .slice(0, 2)
    .filter((s) => s.weight > 0.12);
  const said = new Set<Kind | "tip">();
  for (const s of chosen.toSorted((a, b) => b.from.h - a.from.h)) {
    // 前の行で枝の話をしたら、次の行で「六角のまま」とは言わない
    const kind = s.kind === "plate" && (said.has("fern") || said.has("sector")) ? "tip" : s.kind;
    if (said.has(kind) || kind === "still") {
      continue;
    }
    said.add(kind);
    // 痩せる層は始まりの高さ、伸びる層はまんなかの高さで言う
    const at = s.kind === "dry" ? s.from : s.mid;
    const from = s.kind === "dry" ? s.from.h : Math.min(s.from.h, at.h + NEAR);
    const to = s.kind === "dry" ? s.to.h : Math.max(s.to.h, at.h - NEAR);
    out.push(...told(from, to, lines(`letter.layer.${kind}`, { height: metres(at.h), temp: degrees(at.air.t) })));
  }
  const end = (fate.ending === "rain" ? fate.rainAt : fate.goneAt) ?? fate.steps.at(-1)?.h ?? 0;
  const took = duration((fate.birth - (fate.goneAt ?? fate.steps.at(-1)?.h ?? 0)) / FALL);
  out.push(...told(end, end, lines(`letter.ending.${fate.ending}`, { duration: took, height: metres(end) })));
  return out;
}

export const ending = (e: Fate["ending"]): string => t(`ending.${e}`);
