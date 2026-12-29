import { describe, expect, it, vi } from "vite-plus/test";
import { airAt, esIce, esWater, supersaturation, wetBulb } from "./sky.ts";
import type { Level, Sky } from "./sky.ts";
import { fateOf, nurseries, widening } from "./fate.ts";
import { cellsFor, grow, NEVER, RADIUS, wedge } from "./grow.ts";
import type { Crystal } from "./grow.ts";
import { cellAt, fold } from "./lattice.ts";
import { growsAt, metres, degrees, layerLine, round, shapeOf, story } from "./letter.ts";
import { pack, unpack } from "./code.ts";
import { sunAltitude } from "./sun.ts";
import { backdrop, inkIsDark, lookAt, luminance } from "./look.ts";
import { opening } from "./opening.ts";
import { nextPeriod, periodsOf } from "./periods.ts";
import { Descent, drift, facing, pace, pixelsPerMetre, restSpeed } from "../ui/descent.ts";
import { pitch, scoreOf } from "../sound/score.ts";
import nagaoka from "../../tests/skies/nagaoka.json";
import paris from "../../tests/skies/paris.json";
import gazetteer from "../../public/places.json";
import ja from "../text/ja.json";
import { SLOTS } from "../text/index.ts";
import { nearestTown, parseCoords, placeFromClock, plain } from "../data/places.ts";
import { fromApi, HOURS, PRESSURES, toHours } from "../data/source.ts";
import { FIELD, SCENE, SKY } from "../render/glsl.ts";
import { hourWord } from "../ui/time.ts";

/** 高度 0〜10km、気温減率 6.5K/km の空。humid の高さだけ湿っている */
function sky(surface: number, humid: (h: number) => boolean): Sky {
  const levels: Array<Level> = Array.from({ length: 21 }, (_, i) => {
    const h = 10_000 - i * 500;
    return { p: 0, h, t: surface - 0.0065 * h, rh: humid(h) ? 100 : 20 };
  });
  levels.forEach((l, i) => (l.p = 200 + i * 40));
  return { name: "試験の空", lat: 43.4, lon: 142.65, ground: 0, time: 1_798_239_600, offset: 540, levels };
}
const cold = sky(-5, (h) => h < 4000);
const warm = sky(15, (h) => h < 6000);
const dryBelow = sky(-5, (h) => h > 3000 && h < 4000);
const clear = sky(-5, () => false);

/** 言葉の JSON の行を、差しこみの所だけ何でもよい形で探す */
const like = (texts: Array<string>): RegExp =>
  new RegExp(
    texts
      .join("")
      .replaceAll(/[.*+?^$()|[\]\\]/g, String.raw`\$&`)
      .replaceAll(/\{[^}]*\}/g, ".+"),
  );

const said = (s: Sky): string => {
  const { title, body } = story(fateOf(s));
  return [title, ...body].join("");
};

describe("空の物理", () => {
  it("氷点下では氷の飽和水蒸気圧が水より低く、0℃で一致する", () => {
    expect(esIce(-15)).toBeLessThan(esWater(-15));
    expect(esIce(0)).toBeCloseTo(esWater(0), 5);
    expect(esWater(-15) / esIce(-15) - 1).toBeCloseTo(0.157, 1);
  });
  it("雲の中は過飽和、乾いた層は未飽和", () => {
    expect(supersaturation(-15, 100)).toBeGreaterThan(0.1);
    expect(supersaturation(-15, 40)).toBeLessThan(-0.3);
  });
  it("湿球温度は気温以下で、飽和に近いほど気温に近い", () => {
    expect(wetBulb(10, 50)).toBeLessThan(10);
    expect(Math.abs(wetBulb(10, 99) - 10)).toBeLessThan(0.4);
  });
  it("層のあいだを補間し、範囲の外は端の値にする", () => {
    expect(airAt(cold.levels, 750).t).toBeCloseTo(-5 - 4.875, 3);
    expect(airAt(cold.levels, 99_999).t).toBe(cold.levels[0].t);
    expect(airAt(cold.levels, -500).t).toBeCloseTo(-5, 5);
  });
});

describe("雪の運命", () => {
  it("寒く湿った空では雪のまま届く", () => {
    const f = fateOf(cold);
    expect(f.ending).toBe("snow");
    expect(f.size).toBeGreaterThan(0.5);
  });
  it("地上が暖かければ、0℃ の下で雨になる", () => {
    const f = fateOf(warm);
    expect(f.ending).toBe("rain");
    expect(f.meltAt).toBeLessThan(2500);
    expect(f.rainAt).toBeLessThan(f.meltAt ?? 0);
  });
  it("雲の下が乾いていれば途中で消え、雲がなければ生まれない", () => {
    expect(fateOf(dryBelow).ending).toBe("gone");
    expect(fateOf(clear).ending).toBe("none");
    expect(nurseries(clear.levels, 0)).toEqual([]);
  });
  it("−15℃ 付近でいちばん広がり、−7℃ では広がらない", () => {
    expect(widening(-15, 0.15)).toBeGreaterThan(5 * widening(-7, 0.07));
  });
  it("地面が雲より高くても壊れない", () => {
    const f = fateOf({ levels: cold.levels, ground: 5000 });
    expect(f.steps.at(-1)?.h).toBeGreaterThanOrEqual(5000);
  });
});

describe("結晶", () => {
  it("くさびは六回対称と鏡映で全体を覆う", () => {
    expect(fold(-3, 5)).toEqual(fold(5, -3));
    const w = wedge();
    for (const [q, r] of [
      [10, 3],
      [-3, 13],
      [-13, 10],
      [3, 10],
    ]) {
      expect(cellAt(w, q, r)).toBe(cellAt(w, 10, 3));
    }
    expect(cellAt(w, RADIUS, RADIUS)).toBe(-1);
  });
  it("同じ空と種からは同じ結晶、種が違えば違う結晶", () => {
    const f = fateOf(cold);
    const a = grow(f, 1);
    expect(grow(f, 1).life).toEqual(a.life);
    expect(grow(f, 2).life).not.toEqual(a.life);
  });
  it("見込みの大きさまで育ち、凍った順は中心から始まる", () => {
    const f = fateOf(cold);
    const c = grow(f, 1);
    expect(Math.abs(c.reach - cellsFor(f.size))).toBeLessThan(12);
    let first = 9;
    for (let i = 0; i < c.life.length; i += 4) {
      first = Math.min(first, c.life[i]);
    }
    expect(c.life[0]).toBe(first);
  });
  it("消える雪は、消えた高さより下にひとかけらも残らない", () => {
    const f = fateOf(dryBelow);
    const c = grow(f, 1);
    const at = (f.top - (f.goneAt ?? 0)) / (f.top - 0) + 1e-6;
    let left = 0;
    for (let i = 0; i < c.life.length; i += 4) {
      if ((c.life[i] <= at && c.life[i + 1] > at) || (c.life[i + 2] <= at && c.life[i + 3] > at)) {
        left++;
      }
    }
    expect(left).toBe(0);
  });
  it("雪の生まれない空では何も育たない", () => {
    expect(grow(fateOf(clear), 1).life.every((x) => x === NEVER)).toBe(true);
  });
});

/** ある時刻に氷のある所 */
const iceAt = ({ life }: Crystal, now: number): Array<number> =>
  Array.from({ length: life.length / 4 }, (_, i) => i).filter(
    (i) => (life[i * 4] <= now && life[i * 4 + 1] > now) || (life[i * 4 + 2] <= now && life[i * 4 + 3] > now),
  );
const skies = [nagaoka, paris].flatMap((body) =>
  toHours(body.hourly, body.hourly.time.length).flatMap((levels, i) => (levels && i % 24 === 0 ? [levels] : [])),
);
describe("実際の予報から育つ結晶", () => {
  const w = wedge();
  it("痩せても消えかけても、中心から離れた氷が宙に残らない", () => {
    for (const levels of skies) {
      const c = grow(fateOf({ levels, ground: 30 }), 1);
      for (const now of [0.3, 0.6, 0.8, 0.9, 1]) {
        const ice = new Set(iceAt(c, now));
        const held = [0].filter((i) => ice.has(i));
        const seen = new Set(held);
        for (let i = held.pop(); i !== undefined; i = held.pop()) {
          for (const j of w.near.subarray(i * 6, i * 6 + 6)) {
            if (ice.has(j) && !seen.has(j)) {
              seen.add(j);
              held.push(j);
            }
          }
        }
        expect(seen.size).toBe(ice.size);
      }
    }
  });
  it("平らな縁が、六つの角より先へふくらまない", () => {
    for (const levels of skies) {
      const c = grow(fateOf({ levels, ground: 30 }), 1);
      const ever = Array.from({ length: w.count }, (_, i) => i).filter((i) => c.life[i * 4] <= 1);
      const corner = Math.max(0, ...ever.filter((i) => w.r[i] === 0).map((i) => w.q[i]));
      const edge = Math.max(0, ...ever.map((i) => w.q[i] + w.r[i]));
      expect(edge - corner).toBeLessThan(12);
    }
  });
});

describe("結果の文", () => {
  it("高さは、1,000m より上では 50m、下では 10m の単位で言う", () => {
    expect(round(2163)).toBe(2150);
    expect(round(643)).toBe(640);
    expect(metres(2163)).toBe(ja.measure.metres.replace("{n}", "2,150"));
    expect(degrees(-15.2)).toBe(ja.measure.degreesBelow.replace("{n}", "15"));
    expect(degrees(-0.3)).toBe(ja.measure.zeroDegrees);
  });
  it("結末が文と食い違わない", () => {
    expect(said(cold)).toContain(ja.letter.title.snow);
    for (const [s, end] of [
      [warm, "rain"],
      [dryBelow, "gone"],
    ] as const) {
      expect(said(s)).toMatch(like([ja.letter.title[end]]));
    }
    for (const s of [cold, warm, dryBelow]) {
      for (let h = 9000; h >= 0; h -= 100) {
        expect(layerLine(fateOf(s), h).length).toBeGreaterThan(3);
      }
    }
  });
});

describe("リンクの符号", () => {
  it("往復しても同じ空", () => {
    const got = unpack(pack({ sky: cold, seed: 41 }));
    expect(got?.seed).toBe(41);
    expect(got?.sky.name).toBe("試験の空");
    expect(got?.sky.levels.map((l) => l.h)).toEqual(cold.levels.map((l) => l.h));
    expect(pack(got ?? { sky: warm, seed: 0 })).toBe(pack({ sky: cold, seed: 41 }));
  });
  it("壊れた符号・短すぎる符号・でたらめを拒む", () => {
    const good = pack({ sky: cold, seed: 1 });
    for (const bad of [
      "",
      "A",
      "こんにちは",
      good.slice(0, -3),
      `${good}AA`,
      good.replace(/.(?=.{9}$)/, (c) => (c === "A" ? "B" : "A")),
    ]) {
      expect(unpack(bad)).toBeNull();
    }
  });
});

describe("場所と太陽", () => {
  it("座標の入力", () => {
    expect(parseCoords("43.42, 142.65")).toMatchObject({ lat: 43.42, lon: 142.65 });
    expect(parseCoords("９１, 0")).toBeNull();
    expect(parseCoords("東京")).toBeNull();
  });
  it("時間帯から場所、知らない時間帯でも必ずどこか", () => {
    expect(placeFromClock("Asia/Tokyo").name).toBe("東京");
    expect(placeFromClock("Mars/Olympus").name).toBe(ja.places.snowlands.tokachi.name);
    expect(plain("さっぽろ")).toBe(plain("サッポロ"));
  });
  it("冬至の東京、正午の太陽はおよそ 31 度", () => {
    expect(sunAltitude(Date.UTC(2026, 11, 22, 2, 40) / 1000, 35.69, 139.69)).toBeCloseTo(30.9, 0);
    expect(sunAltitude(Date.UTC(2026, 11, 22, 15) / 1000, 35.69, 139.69)).toBeLessThan(-60);
  });
  it("欠けた観測は飛ばし、足りなければ null", () => {
    expect(toHours({}, 2)).toEqual([null, null]);
  });
});

describe("取り寄せる時刻", () => {
  it("API が UTC の 0 時から返しても、頼んだ時刻から始まる", async () => {
    // 東京の 2024 年 1 月 20 日 0 時
    const start = Date.UTC(2024, 0, 19, 15) / 3600e3;
    const time = Array.from({ length: HOURS + 24 }, (_, i) => (start - 15 + i) * 3600);
    const hourly: Record<string, Array<number>> = { time };
    PRESSURES.forEach((p, k) => {
      hourly[`temperature_${p}hPa`] = time.map((_, i) => i);
      hourly[`relative_humidity_${p}hPa`] = time.map(() => 50);
      hourly[`geopotential_height_${p}hPa`] = time.map(() => 12_000 - k * 600);
    });
    vi.stubGlobal("fetch", () => Promise.resolve(Response.json({ elevation: 5, hourly })));
    const place = { name: "東京", lat: 35.69, lon: 139.75, tz: "Asia/Tokyo" };
    const week = await fromApi(place, start, new AbortController().signal).finally(() => vi.unstubAllGlobals());
    expect(week.start).toBe(start);
    expect(week.hours).toHaveLength(HOURS);
    expect(week.hours[0]?.[0].t).toBe(15);
  });
  it("時差に 30 分や 45 分のつく土地では、分も言う", () => {
    expect(hourWord({ hour: 0, minute: 30 })).toBe("0時30分");
    expect(hourWord({ hour: 17, minute: 45 })).toBe("17時45分");
    expect(hourWord({ hour: 12, minute: 0 })).toBe("12時");
  });
});

describe("座標の時計", () => {
  it("いちばん近い町の時間帯を使う。日付変更線もまたぐ", () => {
    const list = {
      zones: ["Asia/Tokyo", "Pacific/Fiji", "America/Denver"],
      places: [
        ["東京", "Tokyo", 35.69, 139.75, 0],
        ["スバ", "Suva", -18.13, 178.44, 1],
        ["デンバー", "Denver", 39.74, -104.98, 2],
      ] satisfies Array<[string, string, number, number, number]>,
    };
    expect(nearestTown(list, 43.4, 142.6)?.tz).toBe("Asia/Tokyo");
    expect(nearestTown(list, -17, -179)?.tz).toBe("Pacific/Fiji");
  });
});

describe("街の一覧", () => {
  it("大きな街が、それぞれの時間帯で入っている。同じ名の別の街があっても、大きいほうが先に出る", () => {
    const { zones, places } = gazetteer;
    for (const [name, zone] of [
      ["モスクワ", "Europe/Moscow"],
      ["シドニー", "Australia/Sydney"],
      ["メルボルン", "Australia/Melbourne"],
      ["デンバー", "America/Denver"],
      ["プラハ", "Europe/Prague"],
      ["松山", "Asia/Tokyo"],
    ]) {
      const hit = places.find((p) => p[0] === name);
      expect(hit && zones[Number(hit[4])], name).toBe(zone);
    }
    expect(placeFromClock("Europe/Moscow").name).toBe("モスクワ");
  });
});

describe("端の空", () => {
  it("標高 4500m の土地でも、地面より下へは落ちない", () => {
    const high = { ...cold, levels: sky(20, (h) => h < 8000).levels, ground: 4500 };
    const f = fateOf(high);
    expect(f.steps.at(-1)?.h).toBe(4500);
    expect(Math.min(...f.steps.map((s) => s.h))).toBe(4500);
    expect(unpack(pack({ sky: high, seed: 1 }))?.sky.ground).toBe(4500);
  });
  it("南極・日付変更線・時差が 45 分の土地も、リンクで往復する", () => {
    for (const [lat, lon, offset] of [
      [-77.85, 166.67, 780],
      [0.1, 179.99, 720],
      [27.7, 85.3, 345],
      [21.3, -157.86, -600],
    ]) {
      const got = unpack(pack({ sky: { ...cold, lat, lon, offset }, seed: 60_000 }));
      expect(got?.sky).toMatchObject({ lat, lon, offset });
      expect(got?.seed).toBe(60_000);
    }
  });
  it("同じ空と種からは、何度でも同じ結晶が育つ", () => {
    const f = fateOf(cold);
    expect(grow(f, 7).life).toEqual(grow(f, 7).life);
    expect(grow(f, 7).life).not.toEqual(grow(f, 8).life);
  });
});

describe("高さごとの言葉", () => {
  const upper = fateOf(cold);
  it("伸びている高さでだけ「伸びた」と言う", () => {
    expect(growsAt(upper, 3000)).toBe(true);
    const f = fateOf(dryBelow);
    expect(growsAt(f, 3500)).toBe(true);
    expect(growsAt(f, 2500)).toBe(false);
    const rain = fateOf(warm);
    expect(growsAt(rain, 100)).toBe(false);
  });
  it("枝が伸びたあとの角板の空気では、「六角のまま」と言わない", () => {
    const fern = { t: -15, wet: -15, rh: 100, sigma: 0.15 };
    const plate = { t: -20, wet: -20, rh: 100, sigma: 0.05 };
    const with_ = (first: typeof fern): ReturnType<typeof fateOf> => ({
      ...upper,
      size: 2,
      steps: [first, first, first, plate, plate].map((air, i) => ({
        h: 3000 - i * 50,
        air,
        r: 0.2 + i * 0.2,
        melt: 0,
      })),
    });
    expect(shapeOf(with_(fern), 4)).toBe("tip");
    expect(shapeOf(with_(plate), 4)).toBe("plate");
    expect(layerLine(with_(fern), 2800)).toBe(ja.falling.layer.tip);
  });
  it("融けかけても、また凍る空気に入れば「融けはじめる」とは言わない", () => {
    const h = upper.steps[20].h;
    const air = upper.steps[20].air;
    const at = (wet: number): string =>
      layerLine({ ...upper, steps: upper.steps.map((s) => ({ ...s, melt: 0.2, air: { ...air, wet } })) }, h);
    expect(at(1)).toBe(ja.falling.layer.melting);
    expect(at(-3)).not.toBe(ja.falling.layer.melting);
  });
});

describe("言葉の JSON", () => {
  const slots: Record<string, ReadonlyArray<string>> = SLOTS;
  type Branch = { [key: string]: string | Array<string> | Branch };
  const all: Array<[string, Array<string>]> = [];
  const walk = (b: Branch, path: string): void => {
    for (const [k, v] of Object.entries(b)) {
      if (typeof v === "object" && !Array.isArray(v)) {
        walk(v, `${path}${k}.`);
      } else {
        all.push([path + k, [v].flat()]);
      }
    }
  };
  walk(ja, "");
  it("空の言葉がなく、差しこみの名はコードが知っているものだけ", () => {
    for (const [key, texts] of all) {
      expect(texts.length, key).toBeGreaterThan(0);
      for (const text of texts) {
        expect(text.trim(), key).not.toBe("");
        const used = Array.from(text.matchAll(/\{([^}]*)\}/g), (m) => m[1]);
        expect(
          used.filter((name) => !(slots[key] ?? []).includes(name)),
          `${key}: ${text}`,
        ).toEqual([]);
      }
    }
  });
  it("曜日の並びが欠けていない。出典のリンクが残っている", () => {
    expect(ja.date.weekdays).toHaveLength(7);
    for (const tag of ["openMeteo", "license", "naturalEarth"]) {
      expect(ja.places.source).toMatch(new RegExp(`<${tag}>.+</${tag}>`));
    }
  });
});

describe("空と氷の色", () => {
  it("夜から昼まで途切れずに変わる。字の色と、シェーダーが保つ背景の明るさは 4.5:1 より離れる", () => {
    let before = luminance(lookAt(-90).mid);
    for (let sun = -30; sun <= 60; sun += 0.25) {
      const now = luminance(lookAt(sun).mid);
      expect(Math.abs(now - before), `${sun}`).toBeLessThan(0.03);
      before = now;
      const ink = inkIsDark(sun) ? 0.0085 : 0.93;
      const back = inkIsDark(sun) ? 0.36 : 0.135;
      expect((Math.max(ink, back) + 0.05) / (Math.min(ink, back) + 0.05), `${sun}`).toBeGreaterThan(4.5);
    }
  });
});

const hourOf = (i: number): number => i % 24;

describe("雪の降る時間帯", () => {
  const snow = { ...fateOf(cold), size: 1 };
  const none = fateOf(clear);
  const plan = (text: string): Array<ReturnType<typeof fateOf>> =>
    Array.from(text, (c) => (c === "." ? none : { ...snow, size: Number(c) }));
  it("1 時間の切れ目はつなぎ、日の変わり目で分け、いちばん大きな結晶の時刻を開く", () => {
    const fates = plan(`${".".repeat(5)}12.31${".".repeat(12)}22${"3".repeat(3)}${".".repeat(21)}`);
    const days = periodsOf(fates, 0, hourOf);
    expect(days.map((d) => d.periods)).toEqual([
      [
        { from: 5, to: 10, open: 8 },
        { from: 22, to: 24, open: 22 },
      ],
      [{ from: 24, to: 27, open: 24 }],
    ]);
    expect(nextPeriod(days, 8)?.open).toBe(22);
    expect(nextPeriod(days, 24)).toBeNull();
  });
  it("過ぎた時刻は並べない。いま降っていれば、いまを開く", () => {
    const days = periodsOf(plan(`11123${".".repeat(19)}`), 2, hourOf);
    expect(days[0].periods).toEqual([{ from: 2, to: 5, open: 2 }]);
  });
  it("雪のない日も並べる。予報が半日に満たない最後の日は、降らないとは言わない", () => {
    expect(periodsOf(plan(".".repeat(52)), 0, hourOf)).toHaveLength(2);
    expect(periodsOf(plan(".".repeat(62)), 0, hourOf)).toHaveLength(3);
  });
});

describe("落下", () => {
  it("手を止めると、結晶も雪も向きも、同じ瞬間に同じ割合で静まる", () => {
    const d = new Descent();
    for (let i = 0; i < 60; i++) {
      d.step(1 / 60, d.pos + 400);
    }
    expect(d.v).toBeGreaterThan(1000);
    const target = d.pos + 200;
    for (let i = 0; i < 90; i++) {
      d.step(1 / 60, target);
    }
    const before = { flow: d.flow, sway: d.sway, spin: d.spin };
    d.step(1 / 60, target);
    expect(d.v).toBe(0);
    expect({ flow: d.flow, sway: d.sway, spin: d.spin }).toEqual(before);
  });
  it("結晶は、同じ幅で往復しない。むらのある速さで、一方へ回っていく", () => {
    // 折り返す点の間隔と幅が、そろっていないこと
    const turns: Array<number> = [];
    for (let x = 1; x < 20_000; x++) {
      const [a, b, c] = [facing(x - 1), facing(x), facing(x + 1)];
      if ((b - a) * (c - b) < 0) {
        turns.push(x);
      }
    }
    const gaps = turns.slice(1).map((x, i) => x - turns[i]);
    const mean = gaps.reduce((a, b) => a + b, 0) / gaps.length;
    const spread = Math.sqrt(gaps.reduce((a, b) => a + (b - mean) ** 2, 0) / gaps.length);
    expect(spread / mean).toBeGreaterThan(0.4);
    expect(facing(20_000) - facing(0)).toBeGreaterThan(10);
  });
  it("着くときは、近いほうの決まった向きへ、飛ばずに落ち着く", () => {
    const d = new Descent();
    let last = d.spin;
    for (let i = 0; i < 1400; i++) {
      d.step(1 / 60, d.pos + 4, Math.min(1, Math.max(0, (i - 900) / 120)), 1);
      expect(Math.abs(d.spin - last)).toBeLessThan(0.02);
      last = d.spin;
    }
    const sixth = Math.PI / 3;
    const off = (d.spin - 0.11) / sixth;
    expect(off).toBeCloseTo(Math.round(off), 9);
  });
  it("まわりの雪の速さは、落ちる速さだけで決まる", () => {
    expect(drift(0)).toBe(0);
    expect(drift(-300)).toBe(-drift(300));
    expect(drift(3000)).toBeLessThan(drift(300) * 2);
  });
  it("結晶が変わりおわったあとの道のりは、短い時間で過ぎる", () => {
    for (const until of [0.2, 0.5, 1]) {
      let seconds = 0;
      for (let u = 0; u < 1; u += pace(u, until) / 60) {
        seconds += 1 / 60;
      }
      expect(seconds).toBeGreaterThan(10);
      expect(seconds).toBeLessThan(60);
    }
  });
  it("道のりは画面 10 枚から 18 枚。手を離すと、ごくゆっくり落ちる", () => {
    for (const [span, h] of [
      [800, 900],
      [3000, 640],
      [11_000, 1200],
    ]) {
      const screens = (pixelsPerMetre(span, h) * span) / h;
      expect(screens).toBeGreaterThanOrEqual(9.99);
      expect(screens).toBeLessThanOrEqual(18.01);
    }
    expect(restSpeed(4)).toBeLessThan(20);
  });
});

describe("楽譜", () => {
  it("寒いほど高く、溶けたら雫になり、着いて終わる", () => {
    expect(pitch(-40)).toBeGreaterThan(pitch(-5));
    const notes = scoreOf(fateOf(warm));
    expect(notes.at(-1)?.voice).toBe("land");
    expect(notes.some((n) => n.voice === "drop")).toBe(true);
    expect(notes.every((n) => n.u >= 0 && n.u <= 1 && n.f > 60 && n.f < 6000)).toBe(true);
    expect(notes.length).toBeLessThan(400);
  });
  it("雪の生まれない空は無音", () => {
    expect(scoreOf(fateOf(clear))).toEqual([]);
  });
});

const store = (key: string, v?: string) => ({ getItem: (k: string) => (k === key ? (v ?? null) : null) });
const nums = (s: string) => (s.match(/\d+/g) ?? []).map(Number);
const near = (got: number, unix: number, lat: number, lon: number) =>
  expect(Math.abs(got - Math.min(11, Math.max(-11, sunAltitude(unix, lat, lon))))).toBeLessThanOrEqual(0.26);
/** HTML の先頭の処理を、ブラウザーの代わりの物を渡して動かす */
const run = (o: { hash?: string; local?: string; opened?: string; session?: string; now: number }) => {
  const data: Record<string, string> = {};
  let open = "";
  class Fixed extends Date {
    static override now() {
      return o.now * 1000;
    }
    override getTimezoneOffset() {
      return -540;
    }
  }
  // eslint-disable-next-line typescript/no-unsafe-call -- HTML に書く処理そのものを試す
  new Function("document", "location", "localStorage", "sessionStorage", "Date", opening())(
    { documentElement: { dataset: data, style: { setProperty: (_: string, v: string) => (open = v) } } },
    { hash: o.hash ?? "" },
    { getItem: (k: string) => (k === "place" ? o.local : k === "opened" ? o.opened : null) ?? null },
    store("return", o.session),
    Fixed,
  );
  return { sun: Number(data.sun), light: data.ink === "light", open };
};
describe("開いた直後の空", () => {
  const day = Date.UTC(2026, 11, 25) / 1000;

  it("どの時刻でも、アプリと同じ太陽の高さになる", () => {
    for (let h = 0; h < 24; h += 0.25) {
      const now = day + h * 3600;
      const got = run({ now });
      near(got.sun, now, 35.69, 139.75);
      expect(got.light).toBe(!inkIsDark(got.sun));
      // 読み込み中の字が、下の空の上で読める
      const [r, g, b] = nums(got.open)
        .slice(-4, -1)
        .map((v) => (v / 255) ** 2.2);
      const back = luminance([r, g, b]);
      expect(got.light ? 1 / (back + 0.05) : (back + 0.05) / 0.06).toBeGreaterThan(4.5);
      expect(nums(got.open)).toEqual(nums(backdrop(lookAt(got.sun))));
      const paris = { name: "パリ", lat: 48.86, lon: 2.35, tz: "Europe/Paris" };
      near(run({ now, local: JSON.stringify(paris) }).sun, now, 48.86, 2.35);
    }
  });
  it("前に始まった時刻がまだ来ていなければ、その時刻の色になる", () => {
    const now = day + 3 * 3600;
    const spot = { lat: 35.69, lon: 139.75 };
    const opened = (time: number) => JSON.stringify({ ...spot, time });
    near(run({ now, opened: opened(now + 9 * 3600) }).sun, now + 9 * 3600, 35.69, 139.75);
    near(run({ now, opened: opened(now - 7 * 3600) }).sun, now, 35.69, 139.75);
    const other = JSON.stringify({ lat: 43.06, lon: 141.35 });
    near(run({ now, opened: opened(now + 9 * 3600), local: other }).sun, now, 43.06, 141.35);
  });
  it("リンクと、一覧へ移る前の空では、その日時の色になる", () => {
    const sky = { name: "札幌", lat: 43.06, lon: 141.35, ground: 20, offset: 540, time: day + 7.5 * 3600 };
    const levels = [
      { p: 500, h: 5000, t: -30, rh: 80 },
      { p: 900, h: 900, t: -5, rh: 90 },
    ];
    const code = pack({ sky: { ...sky, levels }, seed: 3 });
    const now = day + 15 * 3600;
    near(run({ now, hash: `#s=${code}` }).sun, sky.time, 43.06, 141.35);
    near(run({ now, hash: `#k=${code}` }).sun, sky.time, 43.06, 141.35);
    near(run({ now, session: JSON.stringify({ hash: `#k=${code}` }) }).sun, sky.time, 43.06, 141.35);
    const back = { hash: "", place: { lat: 43.06, lon: 141.35 }, hour: day / 3600 + 2 };
    near(run({ now, session: JSON.stringify(back) }).sun, day + 7200, 43.06, 141.35);
    near(run({ now, hash: "#s=こわれた", local: "{" }).sun, now, 35.69, 139.75);
  });
});

describe("シェーダー", () => {
  // GPU ごとに結果が違う書きかたをすると、空や山に区画の境界線が出る
  it("GPU まかせの計算を使わない", () => {
    for (const source of [FIELD, SKY, SCENE]) {
      expect(source).toContain("precision highp int;");
      expect(source).not.toMatch(/smoothstep\(/);
      expect(source).not.toMatch(/pow\([^(),]*,2\.\)/);
    }
  });
  it("模様の元の値は整数で計算する", () => {
    for (const source of [SKY, SCENE]) {
      expect(source).toMatch(/float at\(ivec2 p\)\{uvec2/);
      expect(source).toContain("float h1(vec2 p){return at(");
    }
  });
});
