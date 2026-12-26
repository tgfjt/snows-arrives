import { lines, t } from "../text/index.ts";

/** その場所の時差（分） */
export function offsetOf(tz: string, unix: number): number {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: tz,
    hourCycle: "h23",
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
  }).formatToParts(unix * 1000);
  const n = (type: string): number => Number(parts.find((p) => p.type === type)?.value);
  return Math.round((Date.UTC(n("year"), n("month") - 1, n("day"), n("hour"), n("minute")) / 1000 - unix) / 60);
}

export interface Local {
  year: number;
  month: number;
  day: number;
  hour: number;
  week: string;
}
export function local(unix: number, offset: number): Local {
  const d = new Date((unix + offset * 60) * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    week: lines("date.weekdays")[d.getUTCDay()],
  };
}

/** 画面の日時は算用数字で書く。漢数字は手紙の中だけ */
export function hourWord(h: number): string {
  if (h % 12 === 0) {
    return t(h === 0 ? "date.midnight" : "date.noon");
  }
  return t(h < 12 ? "date.morning" : "date.afternoon", { hour: h % 12 });
}

export const yearWord = (l: Local): string => t("date.year", { year: l.year });
export const dateWord = (l: Local): string => t("date.date", { month: l.month, day: l.day });

/** 今日・あす・きのう。それ以外は日付 */
export function dayWord(l: Local, today: Local): string {
  const n = (x: Local): number => Date.UTC(x.year, x.month - 1, x.day) / 864e5;
  const d = n(l) - n(today);
  if (d === 0) {
    return t("date.today");
  }
  if (d === 1) {
    return t("date.tomorrow");
  }
  if (d === -1) {
    return t("date.yesterday");
  }
  return t("date.otherDay", { day: l.day });
}

/** 日付と時刻をつないだ言いかた */
export const momentWord = (l: Local): string => t("date.moment", { date: dateWord(l), hour: hourWord(l.hour) });
export const fullMomentWord = (l: Local): string =>
  t("date.momentWithYear", { year: yearWord(l), date: dateWord(l), hour: hourWord(l.hour) });
