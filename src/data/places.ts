import zones from "./zones.json";
import { SNOWLAND_TEXT, t } from "../text/index.ts";

export interface Place {
  name: string;
  lat: number;
  lon: number;
  tz: string;
  /** 海抜 m。わからなければ空のデータ側の値を使う */
  ground?: number;
  /** なぜここか */
  note?: string;
}

const jp = "Asia/Tokyo";

/** 雪と縁の深い場所。名とひとことは言葉の JSON にある */
export const SNOWLANDS: Array<Place> = [
  { ...SNOWLAND_TEXT.tokachi, lat: 43.43, lon: 142.65, tz: jp, ground: 1010 },
  { ...SNOWLAND_TEXT.sukayu, lat: 40.65, lon: 140.85, tz: jp, ground: 890 },
  { ...SNOWLAND_TEXT.zao, lat: 38.15, lon: 140.4, tz: jp, ground: 1660 },
  { ...SNOWLAND_TEXT.tokamachi, lat: 37.13, lon: 138.76, tz: jp, ground: 170 },
  { ...SNOWLAND_TEXT.shirakawago, lat: 36.26, lon: 136.91, tz: jp, ground: 500 },
  { ...SNOWLAND_TEXT.katayamazu, lat: 36.35, lon: 136.36, tz: jp, ground: 5 },
  { ...SNOWLAND_TEXT.koga, lat: 36.19, lon: 139.7, tz: jp, ground: 20 },
  { ...SNOWLAND_TEXT.fuji, lat: 35.36, lon: 138.73, tz: jp, ground: 3776 },
  { ...SNOWLAND_TEXT.jericho, lat: 44.5, lon: -72.99, tz: "America/New_York", ground: 270 },
  { ...SNOWLAND_TEXT.southPole, lat: -89.99, lon: 0, tz: "Antarctica/McMurdo", ground: 2835 },
];

const ALIAS: Record<string, string> = {
  "Asia/Calcutta": "Asia/Kolkata",
  "Asia/Saigon": "Asia/Ho_Chi_Minh",
  "Asia/Katmandu": "Asia/Kathmandu",
  "Asia/Rangoon": "Asia/Yangon",
  "Europe/Kiev": "Europe/Kyiv",
  "America/Buenos_Aires": "America/Argentina/Buenos_Aires",
};

/** 許可を求めずにわかる範囲で、いる場所のあたりをつける。 */
export function placeFromClock(tz = Intl.DateTimeFormat().resolvedOptions().timeZone): Place {
  const table: Record<string, Array<string | number>> = zones;
  const flip = Object.entries(ALIAS).find(([, v]) => v === tz)?.[0];
  const hit = table[tz] ?? table[ALIAS[tz] ?? ""] ?? table[flip ?? ""];
  if (!hit) {
    return { ...SNOWLANDS[0] };
  }
  return { name: String(hit[0]), lat: Number(hit[1]), lon: Number(hit[2]), tz };
}

export interface Gazetteer {
  zones: Array<string>;
  places: Array<[string, string, number, number, number]>;
}
let gazetteer: Promise<Gazetteer> | null = null;

async function load(): Promise<Gazetteer> {
  const res = await fetch("/places.json");
  if (!res.ok) {
    throw new Error(`places ${res.status}`);
  }
  return res.json<Gazetteer>();
}

/** ひらがな・大文字の違いを吸収して比べるための形 */
export const plain = (s: string): string =>
  s
    .normalize("NFKC")
    .toLowerCase()
    .replaceAll(/[ぁ-ゖ]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60))
    .replaceAll(/[\s　'’・-]/g, "");

const bearing = (lat: number, lon: number): string =>
  t("measure.coordinates", {
    latitude: t(lat < 0 ? "measure.south" : "measure.north", { n: Math.abs(lat).toFixed(1) }),
    longitude: t(lon < 0 ? "measure.west" : "measure.east", { n: Math.abs(lon).toFixed(1) }),
  });

/** 「43.42, 142.65」のような座標も受けつける */
export function parseCoords(text: string): Place | null {
  const m = /^\s*(-?\d{1,2}(?:\.\d+)?)\s*[,、 ]\s*(-?\d{1,3}(?:\.\d+)?)\s*$/.exec(text.normalize("NFKC"));
  if (!m) {
    return null;
  }
  const lat = Number(m[1]);
  const lon = Number(m[2]);
  if (Math.abs(lat) > 90 || Math.abs(lon) > 180) {
    return null;
  }
  return {
    name: bearing(lat, lon),
    lat,
    lon,
    tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
  };
}

export function nearestZone({ places, zones: names }: Gazetteer, lat: number, lon: number): string | undefined {
  const rad = Math.PI / 180;
  let best = -2;
  let zone = -1;
  for (const [, , a, o, z] of places) {
    const near =
      Math.sin(a * rad) * Math.sin(lat * rad) + Math.cos(a * rad) * Math.cos(lat * rad) * Math.cos((o - lon) * rad);
    if (near > best) {
      best = near;
      zone = z;
    }
  }
  return names[zone];
}

export async function searchPlaces(text: string, limit = 8): Promise<Array<Place>> {
  const coords = parseCoords(text);
  if (coords) {
    // 時刻は、いちばん近い町の時計で読む。一覧が読めなければ端末の時計のまま
    try {
      gazetteer ??= load();
      return [{ ...coords, tz: nearestZone(await gazetteer, coords.lat, coords.lon) ?? coords.tz }];
    } catch {
      gazetteer = null;
      return [coords];
    }
  }
  const key = plain(text);
  if (key === "") {
    return [];
  }
  const own = SNOWLANDS.filter((p) => plain(p.name).includes(key));
  gazetteer ??= load();
  let data: Gazetteer;
  try {
    data = await gazetteer;
  } catch (error) {
    gazetteer = null;
    if (own.length > 0) {
      return own;
    }
    throw error;
  }
  const head: Array<Place> = [];
  const rest: Array<Place> = [];
  for (const [ja, en, lat, lon, z] of data.places) {
    const a = plain(ja);
    const b = plain(en);
    const at = Math.min(a.includes(key) ? a.indexOf(key) : 99, b.includes(key) ? b.indexOf(key) : 99);
    if (at === 99) {
      continue;
    }
    (at === 0 ? head : rest).push({
      name: ja,
      lat,
      lon,
      tz: data.zones[z],
      note: en === ja ? bearing(lat, lon) : t("places.hit", { name: en, coordinates: bearing(lat, lon) }),
    });
  }
  return [...own, ...head, ...rest].slice(0, limit);
}
