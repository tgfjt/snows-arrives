/** 予報のなかで、雪やみぞれが地上に届く時間帯を拾う。 */
import type { Fate } from "./fate.ts";

export interface Period {
  /** 時間帯の始まりと、終わりの次の時刻（一週間の何番目か） */
  from: number;
  to: number;
  /** 押したときに開く時刻 */
  open: number;
}
export interface Day {
  /** その日の最初の時刻 */
  from: number;
  periods: Array<Period>;
}

/** これより小さな結晶は、画面で形が見えない */
const VISIBLE = 0.4;
export const reaches = (f: Fate | null | undefined): f is Fate =>
  Boolean(f && (f.ending === "snow" || f.ending === "sleet") && f.size > VISIBLE);

/** 一日のうち、これだけの時間の予報がなければ「降らない」とは言わない */
const ENOUGH = 12;

/**
 * @param fates 1 時間ごとの結晶の運命
 * @param now いまが何番目か。過ぎた時刻は並べない
 * @param hourOf 何番目かの時刻が、その場所の何時か
 */
export function periodsOf(fates: Array<Fate | null>, now: number, hourOf: (i: number) => number): Array<Day> {
  const days: Array<Day> = [];
  let periods: Array<Period> = [];
  let last = 0;
  const begin = Math.max(0, now);
  for (let i = begin; i < fates.length; i++) {
    const hour = hourOf(i);
    if (days.length === 0 || hour < hourOf(i - 1)) {
      periods = [];
      days.push({ from: i, periods });
    }
    last = i;
    const f = fates[i];
    if (!reaches(f)) {
      continue;
    }
    const run = periods.at(-1);
    // 1 時間だけの切れ目では分けない
    if (run && i - run.to <= 1) {
      run.to = i + 1;
      // いま降っているなら、いまの空を開く。ほかの時間帯は、結晶がいちばん大きく育つ時刻を開く
      if (run.open !== now && f.size > (fates[run.open]?.size ?? 0)) {
        run.open = i;
      }
    } else {
      periods.push({ from: i, to: i + 1, open: i });
    }
  }
  return days.filter((d, k) => {
    const end = days[k + 1]?.from ?? last + 1;
    return d.periods.length > 0 || k === 0 || end - d.from >= ENOUGH;
  });
}

/** 時刻 i のあとに来る、次の時間帯。同じ時間帯のなかでは、空気の変わる 6 時間あとを勧める */
export function nextPeriod(days: Array<Day>, i: number): Period | null {
  return days.flatMap((d) => d.periods).find((p) => p.from > i && p.open >= i + 6) ?? null;
}
