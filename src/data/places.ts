import zones from "./zones.json";
import type { Sky } from "../core/sky.ts";
import { SNOWLAND_TEXT, t } from "../text/index.ts";

export interface Place {
  name: string;
  lat: number;
  lon: number;
  tz: string;
  /** 海抜 m。わからなければ空のデータ側の値を使う */
  ground?: number;
  /** 検索に使う読み（カタカナ） */
  kana?: string;
  /** なぜここか */
  note?: string;
}

const jp = "Asia/Tokyo";

/** 雪と縁の深い場所。名とひとことは言葉の JSON にある */
export const SNOWLANDS: Array<Place> = [
  { ...SNOWLAND_TEXT.tokachi, kana: "トカチダケハクギンソウ", lat: 43.43, lon: 142.65, tz: jp, ground: 1010 },
  { ...SNOWLAND_TEXT.sukayu, kana: "スカユ", lat: 40.65, lon: 140.85, tz: jp, ground: 890 },
  { ...SNOWLAND_TEXT.zao, kana: "ザオウ", lat: 38.15, lon: 140.4, tz: jp, ground: 1660 },
  { ...SNOWLAND_TEXT.tokamachi, kana: "トオカマチ", lat: 37.13, lon: 138.76, tz: jp, ground: 170 },
  { ...SNOWLAND_TEXT.shirakawago, kana: "シラカワゴウ", lat: 36.26, lon: 136.91, tz: jp, ground: 500 },
  { ...SNOWLAND_TEXT.katayamazu, kana: "カガカタヤマヅ", lat: 36.35, lon: 136.36, tz: jp, ground: 5 },
  { ...SNOWLAND_TEXT.koga, kana: "コガ", lat: 36.19, lon: 139.7, tz: jp, ground: 20 },
  { ...SNOWLAND_TEXT.fuji, kana: "フジサンチョウ", lat: 35.36, lon: 138.73, tz: jp, ground: 3776 },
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
  /** 名、英語の名、緯度、経度、時間帯の番号。日本の町には、読みと都道府県もある */
  places: Array<[string, string, number, number, number, string?, string?]>;
}
let gazetteer: Promise<Gazetteer> | null = null;

async function load(): Promise<Gazetteer> {
  const res = await fetch(`${import.meta.env.BASE_URL}places.json`);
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

/** いちばん近い町と、そこまでの距離 km */
export function nearestTown(
  { places, zones: names }: Gazetteer,
  lat: number,
  lon: number,
): { name: string; tz: string; km: number } | null {
  const rad = Math.PI / 180;
  let best = -2;
  let hit: Gazetteer["places"][number] | null = null;
  for (const town of places) {
    const [, , a, o] = town;
    const near =
      Math.sin(a * rad) * Math.sin(lat * rad) + Math.cos(a * rad) * Math.cos(lat * rad) * Math.cos((o - lon) * rad);
    if (near > best) {
      best = near;
      hit = town;
    }
  }
  return hit && { name: hit[0], tz: names[hit[4]], km: Math.acos(Math.min(1, best)) * 6371 };
}

/** 位置情報の許可を求め、およそ 1km に丸めた場所を返す。名は近くの町から取り、離れていれば緯度と経度にする */
export async function locatePlace(): Promise<Place> {
  const { coords } = await new Promise<GeolocationPosition>((done, fail) => {
    navigator.geolocation.getCurrentPosition(done, fail, { timeout: 10_000, maximumAge: 600_000 });
  });
  const lat = Math.round(coords.latitude * 100) / 100;
  const lon = Math.round(coords.longitude * 100) / 100;
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  try {
    gazetteer ??= load();
    const town = nearestTown(await gazetteer, lat, lon);
    return { name: town && town.km < 20 ? t("places.near", { name: town.name }) : bearing(lat, lon), lat, lon, tz };
  } catch {
    gazetteer = null;
    return { name: bearing(lat, lon), lat, lon, tz };
  }
}
/** 届いた空や見本の空の場所。時刻は、いちばん近い町の時計で読む */
export async function placeOf(sky: Pick<Sky, "name" | "lat" | "lon" | "ground">): Promise<Place> {
  const { name, lat, lon, ground } = sky;
  // 南極点のように町から遠い土地は、決めてある時間帯を使う
  const known = SNOWLANDS.find((p) => Math.abs(p.lat - lat) < 0.01 && Math.abs(p.lon - lon) < 0.01);
  if (known) {
    return { ...known, name };
  }
  try {
    gazetteer ??= load();
    const tz = nearestTown(await gazetteer, lat, lon)?.tz;
    return { name, lat, lon, ground, tz: tz ?? "UTC" };
  } catch {
    gazetteer = null;
    return { name, lat, lon, ground, tz: Intl.DateTimeFormat().resolvedOptions().timeZone };
  }
}
/** 位置がわからなかった理由を、言葉にする */
export function locateTrouble(error: unknown): string {
  if (!("geolocation" in navigator)) {
    return t("places.locateUnavailable");
  }
  const denied = error instanceof GeolocationPositionError && error.code === error.PERMISSION_DENIED;
  return t(denied ? "places.locateDenied" : "places.locateFailed");
}

export async function searchPlaces(text: string, limit = 8): Promise<Array<Place>> {
  const coords = parseCoords(text);
  if (coords) {
    // 時刻は、いちばん近い町の時計で読む。一覧が読めなければ端末の時計のまま
    try {
      gazetteer ??= load();
      return [{ ...coords, tz: nearestTown(await gazetteer, coords.lat, coords.lon)?.tz ?? coords.tz }];
    } catch {
      gazetteer = null;
      return [coords];
    }
  }
  const key = plain(text);
  if (key === "") {
    return [];
  }
  const own = SNOWLANDS.filter((p) => plain(p.name).includes(key) || (p.kana ?? "").includes(key));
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
  const near: Array<Place> = [];
  const head: Array<Place> = [];
  const rest: Array<Place> = [];
  for (const [ja, en, lat, lon, z, kana = "", pref] of data.places) {
    const names = [plain(ja), plain(en), kana];
    if (!names.some((s) => s.includes(key))) {
      continue;
    }
    (names.some((s) => s.startsWith(key)) ? (pref ? near : head) : rest).push({
      name: ja,
      lat,
      lon,
      tz: data.zones[z],
      note: pref ?? (en === ja ? bearing(lat, lon) : t("places.hit", { name: en, coordinates: bearing(lat, lon) })),
    });
  }
  return [...own, ...near, ...head, ...rest].slice(0, limit);
}
