/** 画面に出る言葉はすべて ja.json にある。ここは、それを読み出すだけ。 */
import ja from "./ja.json";

type Leaves<T, V, P extends string = ""> = {
  [K in keyof T & string]: T[K] extends V ? `${P}${K}` : T[K] extends object ? Leaves<T[K], V, `${P}${K}.`> : never;
}[keyof T & string];
/** 一つづきの言葉 */
export type TextKey = Leaves<typeof ja, string>;
/** 行に分けて出す言葉。行の数は変えてよい */
export type LinesKey = Exclude<Leaves<typeof ja, Array<string>>, TextKey>;

/** それぞれの言葉の中で使える差しこみ。ここにない名を書いた JSON は、テストが見つける */
export const SLOTS = {
  "header.heading": ["place"],
  "header.headingLabel": ["heading"],
  "header.momentLabel": ["moment"],
  "box.size": ["size"],
  "header.forecast": ["moment"],
  "opening.now": ["place", "height"],
  "opening.forecast": ["place", "height"],
  "opening.past": ["place", "height"],
  "opening.noSnowNow": ["place", "time"],
  "opening.tinySnowNow": ["place", "time"],
  "falling.remaining": ["distance", "duration"],
  "calendar.tick": ["hour"],
  "letter.seek": ["place"],
  "letter.laterSnow": ["hours"],
  "letter.shape.wide": ["temp"],
  "falling.tab": ["height", "heading"],
  "falling.spoken": ["height", "temp", "layer"],
  "reading.spoken": ["height", "temp"],
  "letter.body.snow": ["birth", "duration"],
  "letter.body.sleet": ["birth", "duration"],
  "letter.body.rain": ["height"],
  "letter.body.gone": ["height"],
  "letter.shape.fern": ["temp"],
  "letter.shape.sector": ["temp"],
  "letter.shape.plate": ["temp"],
  "letter.shape.tip": ["temp"],
  "letter.shape.column": ["temp"],
  "letter.reading": ["height", "temp"],
  "letter.seekNote": ["place"],
  "falling.layer.fern": ["temp"],
  "falling.layer.sector": ["temp"],
  "calendar.value": ["date", "hour", "ending"],
  "box.saved": ["date", "time"],
  "meter.air": ["temp", "humidity"],
  "tools.boxWithCount": ["count"],
  "share.title": ["heading", "moment"],
  "places.hit": ["name", "coordinates"],
  "places.near": ["name"],
  "date.year": ["year"],
  "date.date": ["month", "day"],
  "date.morning": ["hour"],
  "date.afternoon": ["hour"],
  "date.withMinutes": ["hour", "minutes"],
  "date.moment": ["date", "hour"],
  "date.momentWithYear": ["year", "date", "hour"],
  "date.momentWithWeekday": ["date", "weekday", "hour"],
  "measure.metres": ["n"],
  "measure.degreesBelow": ["n"],
  "measure.degreesAbove": ["n"],
  "measure.minutes": ["minutes"],
  "measure.hours": ["hours"],
  "measure.hoursAndMinutes": ["hours", "minutes"],
  "measure.north": ["n"],
  "measure.south": ["n"],
  "measure.east": ["n"],
  "measure.west": ["n"],
  "measure.coordinates": ["latitude", "longitude"],
} as const satisfies Partial<Record<TextKey | LinesKey, ReadonlyArray<string>>>;

type Slots = typeof SLOTS;
type Fill<K> = K extends keyof Slots ? [values: Record<Slots[K][number], string | number>] : [];

interface Branch {
  [key: string]: string | Array<string> | Branch;
}
const one = new Map<string, string>();
const many = new Map<string, Array<string>>();
(function spread(branch: Branch, path: string): void {
  for (const [k, v] of Object.entries(branch)) {
    if (typeof v === "string") {
      one.set(path + k, v);
    } else if (Array.isArray(v)) {
      many.set(path + k, v);
    } else {
      spread(v, `${path}${k}.`);
    }
  }
})(ja, "");

function put(text: string, values: Record<string, string | number> = {}): string {
  return text.replaceAll(/\{(\w+)\}/g, (whole, name: string) => String(values[name] ?? whole));
}

export function t<K extends TextKey>(key: K, ...[values]: Fill<K>): string {
  return put(one.get(key) ?? key, values);
}

/**
 * 文節の切れ目にだけ、改行できる印（幅のない空白）を入れる。CSS の word-break: keep-all と組で使い、
 * 「上空」のような語の途中で行が折れないようにする
 */
export const soft = (text: string): string =>
  text
    .replaceAll(/(から|まで|[はがをでにと]|の(?!広))(?=[\p{Script=Han}\d−])/gu, "$1\u200B")
    // 「0℃より」の途中でも折らない
    .replaceAll(/℃(?=\p{Script=Hiragana})/gu, "℃\u2060");

export const lines = (key: LinesKey): Array<string> => many.get(key) ?? [];

export interface Piece {
  text: string;
  /** `<openMeteo>…</openMeteo>` の名。リンクの先はコードが持つ */
  tag?: string;
}
/** リンクの入った文を、リンクとそれ以外に分ける */
export function pieces(key: "places.source"): Array<Piece> {
  const out: Array<Piece> = [];
  const text = t(key);
  let from = 0;
  for (const m of text.matchAll(/<(\w+)>(.*?)<\/\1>/g)) {
    out.push({ text: text.slice(from, m.index) }, { text: m[2], tag: m[1] });
    from = m.index + m[0].length;
  }
  return [...out, { text: text.slice(from) }].filter((p) => p.text !== "");
}

export const { locale } = ja;
export const SNOWLAND_TEXT = ja.places.snowlands;
