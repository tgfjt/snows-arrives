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
  minute: number;
  week: string;
}
export function local(unix: number, offset: number): Local {
  const d = new Date((unix + offset * 60) * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
    week: lines("date.weekdays")[d.getUTCDay()],
  };
}

export function hourWord({ hour: h, minute }: Pick<Local, "hour" | "minute">): string {
  const plain = t(h < 12 ? "date.morning" : "date.afternoon", { hour: h % 12 });
  // 時差に 30 分や 45 分のつく土地では、正時の空が半端な時刻になる
  if (minute > 0) {
    return t("date.withMinutes", { hour: plain, minutes: minute });
  }
  return h % 12 === 0 ? t(h === 0 ? "date.midnight" : "date.noon") : plain;
}

export const yearWord = (l: Local): string => t("date.year", { year: l.year });
export const dateWord = (l: Local): string => t("date.date", { month: l.month, day: l.day });

/** 日付と時刻をつないだ言いかた */
export const momentWord = (l: Local): string => t("date.moment", { date: dateWord(l), hour: hourWord(l) });
export const fullMomentWord = (l: Local): string =>
  t("date.momentWithYear", { year: yearWord(l), date: dateWord(l), hour: hourWord(l) });
/** 年を言わなくても、どの年か分かるか。年末に見る 1 月は、すぐ先の 1 月 */
export const plainYear = (l: Local, year: number): boolean => l.year === year || (l.year === year + 1 && l.month === 1);
/** 今年でなければ、年も言う */
export const momentIn = (l: Local, year: number): string => (plainYear(l, year) ? momentWord(l) : fullMomentWord(l));
/** 文の中に置く日時。空白をはさまない */
export const inSentence = (l: Local, year: number): string =>
  `${plainYear(l, year) ? "" : yearWord(l)}${dateWord(l)}${hourWord(l)}`;
