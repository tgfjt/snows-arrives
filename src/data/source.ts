/**
 * 空のデータ。どちらも NOAA GFS（0.25 度・1 時間ごと）を Open-Meteo が整えて公開しているもの。
 *  1. Open-Meteo の API（1 回の問い合わせで済む）
 *  2. API が使えないとき、AWS の公開バケットにある同じデータを直接読む
 */
import type { Level } from "../core/sky.ts";
import type { Place } from "./places.ts";
import { recall, remember } from "./store.ts";

export const PRESSURES = [
  200, 250, 300, 350, 400, 450, 500, 550, 600, 650, 700, 750, 800, 850, 900, 925, 950, 1000,
] as const;
const KINDS = ["temperature", "relative_humidity", "geopotential_height"] as const;
export const HOURS = 192;

export interface SkyWeek {
  /** 最初の時刻（UTC, 時間単位の通し番号） */
  start: number;
  ground: number;
  /** hours[i] = その時刻の鉛直分布。欠けていれば null */
  hours: Array<Array<Level> | null>;
  via: "api" | "s3";
  fetched: number;
}

type Column = Array<number | null | undefined>;
type Table = Record<string, Column | undefined>;

export function toHours(table: Table, count: number): Array<Array<Level> | null> {
  return Array.from({ length: count }, (_, i) => {
    const levels: Array<Level> = [];
    for (const p of PRESSURES) {
      const [t, rh, h] = KINDS.map((k) => table[`${k}_${p}hPa`]?.[i]);
      if (typeof t !== "number" || typeof rh !== "number" || typeof h !== "number") {
        continue;
      }
      if (!Number.isFinite(t + rh + h)) {
        continue;
      }
      levels.push({ p, h: Math.round(h), t: Math.round(t * 10) / 10, rh: Math.round(rh) });
    }
    return levels.length >= 8 ? levels : null;
  });
}

const vars = (): Array<string> => PRESSURES.flatMap((p) => KINDS.map((k) => `${k}_${p}hPa`));
const day = (hour: number): string => new Date(hour * 3600e3).toISOString().slice(0, 10);

export async function fromApi(place: Place, start: number, now: number, signal: AbortSignal): Promise<SkyWeek> {
  const old = start < now - 24 * 60;
  const host = old ? "historical-forecast-api" : "api";
  const url = new URL(`https://${host}.open-meteo.com/v1/forecast`);
  url.searchParams.set("latitude", String(place.lat));
  url.searchParams.set("longitude", String(place.lon));
  url.searchParams.set("hourly", vars().join(","));
  // 北米だけ別の細かい予報が混ざる gfs_seamless ではなく、S3 と同じ GFS 0.25 度に限る
  url.searchParams.set("models", "gfs025");
  url.searchParams.set("start_date", day(start));
  url.searchParams.set("end_date", day(start + HOURS - 1));
  url.searchParams.set("timeformat", "unixtime");
  const res = await fetch(url, { signal });
  if (!res.ok) {
    throw new Error(`Open-Meteo ${res.status}`);
  }
  const body = await res.json<{ elevation?: number; hourly?: Table }>();
  const time = body.hourly?.time;
  if (!body.hourly || !time || typeof time[0] !== "number") {
    throw new Error("Open-Meteo: 形が違う");
  }
  // API は UTC の日付でしか返さない。頼んだ時刻から始まるように、先の端を落とす
  const early = Math.max(0, start - Math.round(time[0] / 3600));
  const hours = toHours(body.hourly, time.length).slice(early, early + HOURS);
  if (hours.every((h) => h === null)) {
    throw new Error("Open-Meteo: 空が空");
  }
  return {
    start: Math.round(time[0] / 3600) + early,
    ground: Math.max(0, Math.round(body.elevation ?? 0)),
    hours,
    via: "api",
    fetched: Date.now(),
  };
}

const BUCKET = "https://openmeteo.s3.amazonaws.com/data/ncep_gfs025";
const CHUNK = 481;

export async function fromBucket(place: Place, start: number, onProgress?: (u: number) => void): Promise<SkyWeek> {
  const { OmHttpBackend, OmFileReader, OmDataType } = await import("@openmeteo/file-reader");
  const y = Math.min(720, Math.round((place.lat + 90) / 0.25));
  const x = Math.round((place.lon + 180) / 0.25) % 1440;
  const one = async (file: string, range: { start: number; end: number } | null): Promise<Array<number>> => {
    const reader = await OmFileReader.create(new OmHttpBackend({ url: `${BUCKET}/${file}` }));
    const ranges = [{ start: y, end: y + 1 }, { start: x, end: x + 1 }, ...(range ? [range] : [])];
    return Array.from(await reader.read({ type: OmDataType.FloatArray, ranges }));
  };
  const series = async (name: string): Promise<Array<number>> => {
    const out: Array<number> = [];
    for (let h = start; h < start + HOURS;) {
      const c = Math.floor(h / CHUNK);
      const end = Math.min(start + HOURS, (c + 1) * CHUNK);
      out.push(...(await one(`${name}/chunk_${c}.om`, { start: h - c * CHUNK, end: end - c * CHUNK })));
      h = end;
    }
    return out;
  };
  const table: Table = {};
  const queue = vars();
  const total = queue.length;
  let done = 0;
  const worker = async (): Promise<void> => {
    for (let v = queue.shift(); v !== undefined; v = queue.shift()) {
      try {
        table[v] = await series(v);
      } catch {
        table[v] = await series(v);
      }
      onProgress?.(++done / total);
    }
  };
  const [elevation] = await Promise.all([
    one("static/HSURF.om", null).catch(() => [0]),
    ...Array.from({ length: 12 }, worker),
  ]);
  const hours = toHours(table, HOURS);
  if (hours.every((h) => h === null)) {
    throw new Error("GFS: 空が空");
  }
  return { start, ground: Math.max(0, Math.round(elevation[0] || 0)), hours, via: "s3", fetched: Date.now() };
}

export interface Asked {
  week: SkyWeek;
  /** 通信できず、前に見た空を出している */
  stale: boolean;
}

const keyOf = (place: Place, start: number): string => `${place.lat.toFixed(2)},${place.lon.toFixed(2)},${start},2`;

/** ある日（既定は今日）を含む 8 日ぶんの空を取り寄せる。 */
export async function askSky(place: Place, date: number | null, onProgress?: (u: number) => void): Promise<Asked> {
  const now = Math.floor(Date.now() / 3600e3);
  const start = date ?? Math.floor(now / 24) * 24 - 24;
  const key = keyOf(place, start);
  const kept = await recall<SkyWeek>(key);
  const past = start + HOURS < now - 48;
  if (kept && (past || Date.now() - kept.fetched < 3600e3)) {
    return { week: kept, stale: false };
  }
  try {
    let week: SkyWeek;
    try {
      week = await fromApi(place, start, now, AbortSignal.timeout(7000));
    } catch (error) {
      if (!navigator.onLine) {
        throw error;
      }
      week = await fromBucket(place, start, onProgress);
    }
    await remember(key, week);
    return { week, stale: false };
  } catch (error) {
    // きのうまでに取り寄せた空にも、きょうの予報は入っている
    for (let back = 0; back <= (date === null ? 144 : 0); back += 24) {
      const old = back === 0 ? kept : await recall<SkyWeek>(keyOf(place, start - back));
      if (old) {
        return { week: old, stale: true };
      }
    }
    throw error;
  }
}
