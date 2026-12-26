/**
 * 空をまるごとリンクに入れる符号。受け取った人は通信なしで、同じ空を落ち、同じ結晶に出会う。
 * 並び: 版(1) 種(2) 緯度(2) 経度(2) 地表(2) 時刻(4) 時差(1, 15分単位) 名前長(1) 名前 層数(1) [気圧÷5(1) 高度(2) 気温×10(2) 湿度(1)]… 検査(1)
 */
import type { Sky } from "./sky.ts";

export interface Parcel {
  sky: Sky;
  seed: number;
}

const VERSION = 1;

const check = (bytes: Uint8Array): number => bytes.reduce((s, b) => (s * 31 + b) & 255, 7);

export function pack({ sky, seed }: Parcel): string {
  let name = new TextEncoder().encode(sky.name);
  if (name.length > 60) {
    name = new TextEncoder().encode(Array.from(sky.name).slice(0, 15).join(""));
  }
  const buf = new Uint8Array(17 + name.length + sky.levels.length * 6 + 1);
  const v = new DataView(buf.buffer);
  v.setUint8(0, VERSION);
  v.setUint16(1, seed & 65_535);
  v.setInt16(3, Math.round(sky.lat * 100));
  v.setInt16(5, Math.round(sky.lon * 100));
  v.setInt16(7, Math.round(sky.ground));
  v.setUint32(9, sky.time);
  v.setInt8(13, Math.round(sky.offset / 15));
  v.setUint8(14, name.length);
  buf.set(name, 15);
  let o = 15 + name.length;
  v.setUint8(o++, sky.levels.length);
  for (const l of sky.levels) {
    v.setUint8(o, Math.round(l.p / 5));
    v.setInt16(o + 1, l.h);
    v.setInt16(o + 3, Math.round(l.t * 10));
    v.setUint8(o + 5, l.rh);
    o += 6;
  }
  buf[o] = check(buf.subarray(0, o));
  return btoa(String.fromCharCode(...buf.subarray(0, o + 1)))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

/** 壊れた符号には null を返す */
export function unpack(code: string): Parcel | null {
  try {
    const raw = atob(code.replaceAll("-", "+").replaceAll("_", "/"));
    const buf = Uint8Array.from(raw, (c) => c.charCodeAt(0));
    if (buf.length < 17 || buf[0] !== VERSION) {
      return null;
    }
    if (buf.at(-1) !== check(buf.subarray(0, -1))) {
      return null;
    }
    const v = new DataView(buf.buffer);
    const size = v.getUint8(14);
    const name = new TextDecoder("utf-8", { fatal: true }).decode(buf.subarray(15, 15 + size));
    let o = 15 + size;
    const n = v.getUint8(o++);
    if (n < 2 || buf.length !== o + n * 6 + 1) {
      return null;
    }
    const levels = Array.from({ length: n }, (_, i) => ({
      p: v.getUint8(o + i * 6) * 5,
      h: v.getInt16(o + i * 6 + 1),
      t: v.getInt16(o + i * 6 + 3) / 10,
      rh: v.getUint8(o + i * 6 + 5),
    }));
    if (levels.some((l, i) => i > 0 && l.h >= levels[i - 1].h)) {
      return null;
    }
    return {
      seed: v.getUint16(1),
      sky: {
        name,
        lat: v.getInt16(3) / 100,
        lon: v.getInt16(5) / 100,
        ground: v.getInt16(7),
        time: v.getUint32(9),
        offset: v.getInt8(13) * 15,
        levels,
      },
    };
  } catch {
    return null;
  }
}
