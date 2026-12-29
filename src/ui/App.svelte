<script lang="ts">
  import { onMount, tick, untrack } from "svelte";
  import { airAt, smooth } from "../core/sky.ts";
  import type { Sky } from "../core/sky.ts";
  import { DZ, fateOf } from "../core/fate.ts";
  import type { Fate } from "../core/fate.ts";
  import { cellsFor } from "../core/grow.ts";
  import { pack, unpack } from "../core/code.ts";
  import { degrees, layerLine, metres, round, stepAt, story } from "../core/letter.ts";
  import { backdrop, between, css, inkIsDark, lookAt } from "../core/look.ts";
  import type { Look } from "../core/look.ts";
  import { nextPeriod, periodsOf, reaches } from "../core/periods.ts";
  import { locatePlace, locateTrouble, placeFromClock, SNOWLANDS } from "../data/places.ts";
  import type { Place } from "../data/places.ts";
  import { askSky } from "../data/source.ts";
  import type { SkyWeek } from "../data/source.ts";
  import { SAMPLE_ART, SAMPLES } from "../data/samples.ts";
  import { specimens } from "../data/store.ts";
  import type { Specimen } from "../data/store.ts";
  import { drawFlat, extent, fullAt, fullness, ringsOf } from "../render/plate.ts";
  import { makeStage } from "../render/stage.ts";
  import type { Frame, Stage } from "../render/stage.ts";
  import type { Ask, Grown } from "../render/grow.worker.ts";
  import { openBell } from "../sound/bell.ts";
  import type { Bell } from "../sound/bell.ts";
  import { scoreOf } from "../sound/score.ts";
  import Chooser from "./Chooser.svelte";
  import { falling, isWide, resting } from "./spot.ts";
  import Toast from "./Toast.svelte";
  import type { Note } from "./Toast.svelte";
  import { Descent, pace, pixelsPerMetre, restSpeed } from "./descent.ts";
  import { locale, soft, t } from "../text/index.ts";
  import { sunAltitude } from "../core/sun.ts";
  import { fullMomentWord, inSentence, local, momentIn, momentWord, offsetOf } from "./time.ts";
  import { CARD, postcard } from "./postcard.ts";

  type Phase = "asking" | "ready" | "failed";

  // ---- 空 ----
  let phase = $state<Phase>("asking");
  let progress = $state(0);
  let place = $state<Place | null>(null);
  let week = $state.raw<SkyWeek | null>(null);
  let stale = $state(false);
  /** 読み込みなおしても、また失敗したか */
  let again = $state(false);
  let index = $state(0);
  /** 人から届いた、または保存した結晶の空 */
  let parcel = $state.raw<Sky | null>(null);
  /** その空の出どころ。人のリンクか、自分が保存したものか、アプリに入っている見本か */
  let origin = $state<"link" | "box" | "app">("link");
  let box = $state.raw<Array<Specimen>>([]);
  let boxRead = $state(false);
  let locating = $state(false);
  let clock = $state(0);
  /** 同じ空から育つ結晶の、枝の細部を決める数。リンクに入っている */
  let seed = $state(1);

  const fates = $derived.by((): Array<Fate | null> => {
    if (!week) {
      return [];
    }
    const ground = place?.ground ?? week.ground;
    return week.hours.map((levels) => (levels ? fateOf({ levels, ground }) : null));
  });
  const sky = $derived.by((): Sky | null => {
    if (parcel) {
      return parcel;
    }
    const levels = week?.hours[index];
    if (!week || !place || !levels) {
      return null;
    }
    const time = (week.start + index) * 3600;
    return {
      name: place.name,
      lat: place.lat,
      lon: place.lon,
      ground: place.ground ?? week.ground,
      time,
      offset: offsetOf(place.tz, time),
      levels,
    };
  });
  const fate = $derived(sky ? fateOf(sky) : null);
  const ground = $derived(sky?.ground ?? 0);
  const nowIndex = $derived(week ? Math.floor(clock / 3600) - week.start : -1);
  const at = $derived(sky ? local(sky.time, sky.offset) : null);
  const placeName = $derived(parcel?.name ?? place?.name ?? "");
  const thisYear = $derived(local(clock, 0).year);
  /** 予報の何番目かの、その場所の時計での時刻 */
  const localAt = (i: number) => {
    const unix = ((week?.start ?? 0) + i) * 3600;
    return local(unix, place ? offsetOf(place.tz, unix) : 0);
  };
  const days = $derived(week && place ? periodsOf(fates, nowIndex, (i) => localAt(i).hour) : []);
  /** 予報の最後の時刻 */
  const lastDay = $derived(localAt(Math.max(0, (week?.hours.length ?? 0) - 1)));
  const snowing = $derived(days.some((d) => d.periods.length > 0));
  const next = $derived(parcel ? null : nextPeriod(days, index));
  const moment = $derived.by(() => {
    if (!at || !sky) {
      return "";
    }
    const words = parcel ? fullMomentWord(at) : momentIn(at, thisYear);
    // まだ来ていない時刻なら、予報だと添える
    return sky.time > clock ? t("header.forecast", { moment: words }) : words;
  });
  const status = $derived.by(() => {
    if (parcel) {
      return origin === "link" && boxRead ? t("status.received") : "";
    }
    return phase === "ready" && stale ? t("status.stale") : "";
  });
  const code = $derived(sky ? pack({ sky, seed }) : "");
  /** 落ちた割合ごとの、結晶の詰まり具合。文を、見えている形に合わせる */
  let full = $state.raw<Array<number>>([]);
  /** いまの空が、保存した結晶のものなら、その控え */
  const saved = $derived(box.find((s) => s.code === code));
  const said = $derived(fate ? story(fate, full.at(-1) ?? saved?.full) : null);
  $effect(() => {
    document.title = placeName ? t("header.title", { place: placeName }) : t("app.title");
  });

  /** 通信がなくても見られる、前に取り寄せた実際の空 */
  const samples = SAMPLES.flatMap((s, i) => {
    const got = unpack(s);
    return got ? [{ ...got, art: SAMPLE_ART[i] }] : [];
  });

  // ---- 画面 ----
  let canvas: HTMLCanvasElement;
  let flat = $state<HTMLCanvasElement>();
  let block = $state<HTMLDivElement>();
  let letter = $state<HTMLElement>();
  let noGl = $state(false);
  /** 最初の一枚を描き終えたか。それまで画面は黒いので見せない */
  let painted = $state(false);
  let W = $state(393);
  let H = $state(659);
  let altitude = $state(0);
  let landed = $state(0);
  let grown = $state(false);
  let spoken = $state("");
  let toast = $state<Note | null>(null);
  let choosing = $state(false);
  /** 選ぶ面で選ぶもの */
  let aim = $state<"place" | "time">("place");
  let sound = $state(false);
  /** 「止める」を押して、すべてを止めているか */
  let paused = $state(false);
  let still = $state(false);

  /** 背の低い横長の画面では、文を左に、結晶を右に置く */
  const wide = $derived(isWide(W, H));
  const span = $derived(fate ? fate.top - ground : 1);
  const lost = $derived(fate?.ending === "rain" || fate?.ending === "gone");
  const whole = $derived(fate?.ending === "snow" || fate?.ending === "sleet");
  /** 雪のない空には落ちるものがない。はじめから地上の空を見せる */
  const empty = $derived(fate?.ending === "none");
  /** 落ちる道のりのうち、画面で落ちる割合。途中で消える結晶は、消えた高さのすぐ下で終わる */
  const reach = $derived(
    fate?.ending === "gone" && fate.goneAt !== null ? Math.min(1, (fate.top - fate.goneAt) / span + 0.03) : 1,
  );
  const perMetre = $derived(pixelsPerMetre(span * reach, H));
  const fallPx = $derived(fate && !empty ? Math.round(span * reach * perMetre) : 0);
  /** 落ちはじめから着きおわるまでの、スクロールの長さ px */
  const run = $derived(empty ? 0 : fallPx + H);
  const zoneAt = (y: number): number => (empty ? 1 : fallPx ? smooth(0, 1, (y - fallPx) / H) : 0);
  /** 結晶が大きさを変えおわる、道のりの割合。その先は、見るものが少ないので早く過ぎる */
  const busyUntil = $derived.by(() => {
    if (!fate || empty) {
      return 1;
    }
    const most = Math.max(...fate.steps.map((s) => s.r));
    const done =
      fate.goneAt ?? fate.rainAt ?? fate.steps.find((s) => s.r >= most * 0.985)?.h ?? fate.steps.at(-1)?.h ?? 0;
    return Math.min(1, Math.max(0.2, (fate.top - done) / span / reach));
  });
  /** 日の高さ（度）。データを待つあいだは、その場所のいまの空 */
  const sun = $derived(
    sky
      ? sunAltitude(sky.time, sky.lat, sky.lon)
      : sunAltitude(clock || 1_798_239_600, place?.lat ?? 36, place?.lon ?? 138),
  );
  const look = $derived(lookAt(sun));
  /** 開いたとき、最初の描画の前に決めた日の高さ。描いた空がすっかり覆うまで、この色を下に見せておく */
  let firstSun = $state<number | null>(null);
  const veil = $derived(backdrop(firstSun === null || noGl ? look : lookAt(firstSun)));
  /** 下に置く字が濃いか。雨にぬれた地面は昼でも暗いので、淡い字にする */
  const darkInk = $derived(inkIsDark(sun) && !(fate?.ending === "rain" && landed > 0.5) && !empty);
  const ink = $derived(painted || noGl || firstSun === null ? darkInk : inkIsDark(firstSun));
  const here = $derived(sky ? airAt(sky.levels, altitude) : null);
  const kept = $derived(saved !== undefined);
  const lineAt = (h: number): string =>
    fate ? layerLine(fate, h, full.length > 0 ? fullAt(full, (fate.top - h) / span) : undefined, full.at(-1)) : "";
  const layer = $derived(lineAt(altitude));
  /** 落ちているあいだ出しておく文。境目でちらつかないように、少し続いてから替える */
  let told = $state("");
  let tellTimer: ReturnType<typeof setTimeout> | undefined;
  let toldAt = 0;
  $effect(() => {
    const text = phase === "ready" && grown && !empty ? layer : "";
    clearTimeout(tellTimer);
    if (!text || !untrack(() => told)) {
      told = text;
      toldAt = performance.now();
      return;
    }
    // 早送りで文が次々に変わるときも、前の文を残さない
    tellTimer = setTimeout(
      () => {
        told = text;
        toldAt = performance.now();
      },
      Math.max(0, Math.min(450, toldAt + 450 - performance.now())),
    );
  });
  /** 雪のある所まで、あと何 m か。途中で消える空では言わない */
  const signed = (n: number, places: number): string =>
    (Number(n.toFixed(places)) || 0).toFixed(places).replace("-", t("number.minus"));

  // 毎フレーム動くものは、反応の外に置く
  const fall = new Descent();
  let stage: Stage | null = null;
  let bell: Bell | null = null;
  let worker: Worker | null = null;
  let busy = false;
  let askId = 0;
  let grid: Float32Array | null = null;
  /** 育ち終えた結果。保存するときに添える */
  let life: Float32Array<ArrayBuffer> | undefined;
  let maxCells: Array<number> = [];
  let fullCells = 3;
  let landedCells = 3;
  let rings: [number, number] = [0, 0];
  /** 着いた結晶の置き場所と、雪の縁 */
  let rest = { x: 196, y: 300, r: 140, ground: 180 };
  /** 字のある所の、上の縁 */
  let textTop = { low: 0, end: 0 };
  /** 落ちているあいだの結晶が避ける字。low は、止めて文が増えたときに、結晶が急に跳ばないようにならした値 */
  let words = { from: 90, low: 9e4, right: 0 };
  let landAt = 0;
  let raf = 0;
  let last = 0;
  let alive = 0;
  let quality = 1;
  let slow = 0;
  /** 描かずに見送ったコマの数 */
  let passedOver = 0;
  let heavy = false;
  /** 手を離している時刻の起点 */
  let lastInput = 0;
  let touching = false;
  /** 自分で動かしたスクロール位置。これと違えば、人が動かした */
  let mine = 0;
  /** ひとりでに落ちた分 px。人が触れるまでページそのものは動かさず、空と結晶だけを進める */
  let carry = 0;
  /** 開いたあと、または「続ける」を押したあとの、ひとりでに進む落下 */
  let auto: { start: number; rush: number } | null = null;
  let glide: { from: number; start: number; ms: number } | null = null;
  let shownLook: Look | null = null;
  let hiddenAt = 0;
  let speakTimer: ReturnType<typeof setTimeout> | undefined;
  let askTimer: ReturnType<typeof setTimeout> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let introTimer: ReturnType<typeof setTimeout> | undefined;

  function wake() {
    if (!raf && !document.hidden) {
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }
  }
  function jumpTo(y: number) {
    glide = null;
    auto = null;
    carry = 0;
    scrollTo({ top: y, behavior: "instant" });
    mine = scrollY;
    fall.place(scrollY);
    // 次のコマを待たずに文も動かす。替えた空の結末を、落ちる前に見せない
    landed = zoneAt(scrollY);
    wake();
  }
  /** 端数を持ち越しながら、スクロール位置を動かす */
  function nudge(y: number) {
    const to = Math.round(y);
    carry = y - to;
    if (to !== Math.round(scrollY)) {
      scrollTo({ top: to, behavior: "instant" });
      mine = scrollY;
    }
  }

  /** 着地した結晶の置き場所を、組み上がった文の上に残った所から決める */
  function settle() {
    const low = document.querySelector(".low")?.getBoundingClientRect();
    textTop = { low: low ? low.top - 14 : H, end: H };
    const from = document.querySelector(".sky > header")?.getBoundingClientRect().bottom ?? 90;
    words = { ...words, from, right: low?.right ?? words.right };
    if (!block) {
      return;
    }
    const area = block.getBoundingClientRect();
    textTop.end = area.top - 14;
    rest = resting(W, H, from, area);
  }

  /** 高さ h まで落ちたときの、結晶のいちばん大きかった半径（格子の目の数） */
  const cellsAt = (h: number): number =>
    fate ? (maxCells[Math.min(maxCells.length - 1, Math.max(0, Math.round((fate.steps[0].h - h) / DZ)))] ?? 3) : 3;

  interface View {
    u: number;
    land: number;
    height: number;
    cx: number;
    cy: number;
    radius: number;
    cells: number;
    worn: number;
    /** 結晶の姿の時刻 0..1。融けるにつれて、枝の先から戻る */
    now: number;
    drop: [number, number, number];
    alive: number;
  }
  function view(): View {
    const land = zoneAt(fall.pos);
    const u = empty ? 1 : (fallPx ? Math.min(1, Math.max(0, fall.pos / fallPx)) : 0) * reach;
    const { x, y, r: most } = falling(W, H, words);
    const height = fate ? fate.top - u * span : 0;
    const v: View = {
      u,
      land,
      height,
      cx: x,
      cy: y,
      radius: most,
      cells: 60,
      worn: 0,
      now: u,
      drop: [0, 0, 0],
      alive: 1,
    };
    if (!fate || empty) {
      return { ...v, alive: 0 };
    }
    v.cells = cellsAt(height);
    v.radius = most * (0.13 + 0.87 * (v.cells / fullCells) ** 0.62);
    const step = stepAt(fate, height);
    const size = step ? step.r / Math.max(fate.size / 2, 0.01) : 1;
    const passed = v.cells >= fullCells * 0.99;
    const melt = step?.melt ?? 0;
    // 融けるときは、細い枝の先から失われる。育った順を戻った姿に、丸みを足す
    const back = (much: number): void => {
      const from = fate.meltAt ?? height;
      const want = fullCells * (1 - 0.86 * much);
      // いまの大きさから少しずつ小さくなるように、その大きさだった高さまで戻る
      let h = from;
      while (h < fate.birth && cellsAt(h + DZ) >= want) {
        h += DZ;
      }
      const [big, small] = [cellsAt(h), cellsAt(h + DZ)];
      h += DZ * Math.min(1, Math.max(0, (big - want) / Math.max(big - small, 0.01)));
      v.cells = Math.max(3, Math.min(big, want));
      v.now = (fate.top - h) / span;
      v.radius = most * (0.13 + 0.87 * (v.cells / fullCells) ** 0.62);
    };
    if (whole) {
      // みぞれは、枝の先が融けて、ぬれた姿で着く
      const wet = fate.ending === "sleet" && melt > 0;
      if (wet) {
        back(0.22 * smooth(0, 0.8, melt));
        v.worn = 0.25 * smooth(0, 0.4, melt);
      }
      v.radius += (rest.r * (wet ? 0.86 : 1) - v.radius) * land;
      v.cx += (rest.x - v.cx) * land;
      v.cy += (rest.y - v.cy) * land;
      if (!wet) {
        v.cells += (landedCells * 1.01 - v.cells) * land;
        v.now = land > 0.98 ? 1 : v.now;
      }
      // 雪に触れて、わずかに沈んで止まる
      const s = (performance.now() - landAt) / 1000;
      v.cy += !still && land > 0.97 && s < 1.6 ? 7 * Math.exp(-4 * s) * Math.sin(9 * s) : 0;
      return v;
    }
    if (fate.ending === "gone") {
      v.worn = passed ? 0.6 * smooth(0.95, 0.15, size) : 0;
      if (passed) {
        // 最後の小さな粒まで見せる。氷の形は半分の大きさまでにして、その先は全体を縮める
        const widest = fate.size / 2;
        const halved = fate.steps.findLast((s) => s.r > widest * 0.5);
        v.now = Math.min(v.now, halved ? (fate.top - halved.h) / span : 1);
      }
      v.radius *= passed ? 0.2 + 0.8 * smooth(0, 0.6, size) : 1;
      v.alive = smooth(0, 40, height - (fate.goneAt ?? 0));
      return v;
    }
    // 融けるにつれて縮み、丸い雫になって、ぬれた地面へ落ちる
    const drop = Math.max(5, W * 0.032);
    if (melt > 0) {
      back(smooth(0, 0.8, melt));
    }
    v.worn = 0.25 * smooth(0, 0.35, melt) + 0.5 * smooth(0.6, 0.9, melt);
    v.radius += (drop * 1.3 - v.radius) * smooth(0.55, 0.95, melt);
    v.alive = 1 - smooth(0.86, 0.97, melt);
    const go = smooth(0.15, 0.8, land) ** 2;
    v.drop = [v.cx, v.cy + (rest.ground + 60 - v.cy) * go, go < 0.995 ? drop * smooth(0.84, 0.96, melt) : 0];
    return v;
  }
  /** 高さごとの、雲の中にいる度合いと、下に雲海が見える度合い */
  const cloudAt = (h: number): { fog: number; banks: number; under: number } => {
    if (!sky || !fate) {
      return { fog: 0, banks: 1, under: 0 };
    }
    const wet = (z: number): number => smooth(78, 91, airAt(sky.levels, z).rh);
    // 雲の上の端から落ちはじめ、すぐに雲へ入る
    const away = smooth(60, 420, fate.top - h);
    let below = 0;
    for (let z = h - 200; z > ground + 200; z -= 250) {
      below = Math.max(below, wet(z));
    }
    const low = smooth(1500, 100, h - ground);
    // 地上に近づくと雲の底を抜け、頭の上に雲が広がる
    const under = Math.max(smooth(1500, 800, h - ground), (1 - below) * (1 - wet(h))) * away;
    const fog = Math.max(wet(h) * 0.94, 0.42) * away * (1 - 0.86 * under);
    return { fog, banks: Math.max(1 - away, below * (1 - wet(h)) * (1 - low)) * (1 - under), under };
  };

  const easeBoth = (p: number): number => p * p * p * (p * (p * 6 - 15) + 10);

  function frame(now: number) {
    raf = 0;
    if (stage?.busy) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const idle = now - lastInput > 260 && !touching;
    const settling = now - landAt < 2000;
    // 静かに降っているあいだは、描く回数を減らして電力を抑える
    if (idle && !glide && !settling && !auto && Math.abs(fall.v) < 12 && passedOver < (heavy ? 8 : 1)) {
      passedOver++;
      raf = requestAnimationFrame(frame);
      return;
    }
    const raw = now - last;
    // 1 枚描くのに時間のかかる端末では、さらに間をあけて、操作の反応を守る
    heavy = raw - passedOver * 17 > 45;
    const rested = passedOver > 0;
    passedOver = 0;
    const dt = Math.min(0.05, Math.max(0.001, raw / 1000));
    last = now;
    advance(now, Math.min(0.5, raw / 1000), idle);
    // 前のコマで描いた一枚が、もう画面に出ている
    painted ||= shot !== null;

    const before = fallPx ? (fall.pos / fallPx) * reach : 0;
    const quiet = still || paused || phase !== "ready";
    // 描くのが遅い端末でも、同じ時間で同じだけ進める
    fall.calm = still;
    fall.step(
      Math.min(0.4, Math.max(0.001, raw / 1000)),
      scrollY + carry,
      zoneAt(scrollY + carry),
      quiet ? 0 : restSpeed(perMetre),
    );
    // 着く途中は下の字がないので、直前の場所のままにする
    const roof = landed > 0.02 ? words.low : textTop.low;
    words.low =
      Math.abs(roof - words.low) < 0.5 || still || words.low > H
        ? roof
        : words.low + (roof - words.low) * (1 - Math.exp(-dt / 0.12));
    const v = view();
    const there = grid !== null && (grown || v.land < 0.5);
    alive += ((there ? 1 : 0) - alive) * (1 - Math.exp(-dt / (still ? 0.001 : 0.18)));
    altitude = fate ? Math.round(v.height) : 0;
    if (landed < 0.97 && v.land >= 0.97) {
      landAt = now;
    }
    landed = v.land;
    draw(v, dt);
    if (bell && fallPx) {
      bell.pass(before, (fall.pos / fallPx) * reach);
    }

    // 重い端末では解像度を下げて滑らかさを守る
    slow = raw > 26 && raw < 2000 && !rested ? slow + raw / 26 : Math.max(0, slow - 0.5);
    if (slow > 28 && quality > 0.6) {
      quality = Math.max(0.6, quality * 0.8);
      slow = 0;
    }
    const settled =
      Math.abs(fall.v) < 0.01 &&
      Math.abs(fall.pos - scrollY - carry) < 0.01 &&
      now - landAt > 2000 &&
      (alive > 0.995 || !there) &&
      shownLook === look &&
      words.low === roof;
    const moving = glide || auto || (!quiet && !empty) || (empty && !still);
    if (moving || !settled || phase === "asking") {
      raf = requestAnimationFrame(frame);
    }
  }

  /** 人が触れていないあいだの、ひとりでに進む分 */
  function advance(now: number, dt: number, idle: boolean) {
    if (glide) {
      const p = Math.min(1, (now - glide.start) / glide.ms);
      nudge(glide.from + (run - glide.from) * easeBoth(p));
      if (p >= 1) {
        glide = null;
      }
      return;
    }
    const pos = scrollY + carry;
    if (phase !== "ready" || choosing || empty || !grown || pos >= run) {
      return;
    }
    if (pos > fallPx + 1) {
      paused = false;
    }
    if (paused) {
      return;
    }
    if (pos > fallPx + 1 && idle) {
      if (still) {
        arrive();
        return;
      }
      // 着きはじめたら、着きおわるまで止まらない
      carry += H * 0.42 * dt;
    } else if (auto) {
      const s = (now - auto.start) / 1000;
      const u = pos / fallPx;
      carry +=
        (fallPx * pace(u, busyUntil) * smooth(0, 1.6, s) + auto.rush * smooth(0, 1.8, s) * (1 - smooth(3.4, 8, s))) *
        dt;
    } else if (idle && now - lastInput > 1500) {
      // 開いた直後のほかは、止めていないかぎり落ちつづける
      auto = { start: now, rush: 0 };
    }
    carry = Math.min(carry, run - scrollY);
  }

  /** 動きを減らす設定では、着地の動きの代わりに、画面をなじませて結末に替える */
  let fading = $state(false);
  function arrive() {
    if (fading) {
      return;
    }
    fading = true;
    setTimeout(() => {
      jumpTo(run);
      fading = false;
    }, 320);
  }

  function shotOf(v: View): Frame {
    const cloud = cloudAt(v.height);
    const wet = !whole && !empty && fate?.ending === "rain";
    // 地面は、着く直前にだけ、下から現れる
    const rise = smooth(0.02, 0.9, v.land);
    const lands = whole || wet;
    const day = shownLook ?? look;
    const sleet = fate?.ending === "sleet";
    const melting = wet || sleet ? smooth(-DZ * 4, DZ * 30, (fate?.meltAt ?? -9e9) - v.height) * (sleet ? 0.6 : 1) : 0;
    const top = document.querySelector(".sky > header")?.clientHeight ?? 90;
    return {
      width: W,
      height: H,
      dpr: Math.min(2, devicePixelRatio) * quality,
      look: day,
      centre: [v.cx, v.cy],
      radius: v.radius,
      cells: v.cells,
      spin: fall.spin,
      now: Math.min(1, Math.max(v.now, (DZ / span) * 1.2)),
      rings,
      worn: v.worn,
      alive: alive * v.alive,
      land: whole ? smooth(0.25, 1, v.land) : 0,
      drop: v.drop,
      flow: fall.flow,
      sway: fall.sway,
      seed: ((sky?.time ?? 0) / 3600) % 17,
      fog: empty ? 0 : cloud.fog,
      banks: empty ? 0 : cloud.banks,
      under: empty ? 0 : cloud.under,
      clear: empty ? 1 : 0,
      horizon: lands ? 0.62 + (rest.ground / H + 0.02 - 0.62) * rise : 0.62,
      ground: lands ? H + 60 + (rest.ground - H - 60) * rise : 9e4,
      wet: wet ? 1 : sleet ? 0.5 : 0,
      snow: empty ? 0 : (1 - melting) * (fate?.ending === "gone" ? 1 - 0.8 * smooth(0.5, 1, v.u / reach) : 1),
      rain: melting,
      text: [top - 6, landed > 0.5 ? textTop.end : textTop.low, 0, darkInk ? 1 : 0],
    };
  }
  let shot: Frame | null = null;
  function draw(v: View, dt: number) {
    // 空を替えたときは、色を短い時間でなじませる
    const k = shownLook && !still ? 1 - Math.exp(-dt / 0.22) : 1;
    shownLook =
      shownLook && k < 1 && Math.abs(shownLook.dark - look.dark) + Math.abs(shownLook.mid[2] - look.mid[2]) > 0.003
        ? between(shownLook, look, k)
        : look;
    shot = shotOf(v);
    if (stage) {
      stage.draw(shot);
    } else if (flat && grid) {
      flat.style.cssText = `left:${v.cx - v.radius}px;top:${v.cy - v.radius}px;width:${v.radius * 2}px;height:${v.radius * 2}px;opacity:${shot.alive}`;
      drawFlat(flat, grid, v.cells, shot.now);
    }
  }

  // ---- 結晶を育てる ----
  function plant(s: Sky, f: Fate, n: number) {
    const scale = cellsFor(f.size) / Math.max(f.size / 2, 0.03);
    let m = 3;
    maxCells = f.steps.map((x) => (m = Math.max(m, x.r * scale)));
    fullCells = m;
    landedCells = m;
    bell?.load(scoreOf(f));
    grown = false;
    full = [];
    grid = null;
    alive = 0;
    rings = [0, 0];
    clearTimeout(askTimer);
    const id = ++askId;
    if (f.ending === "none") {
      grown = true;
      wake();
      return;
    }
    askTimer = setTimeout(async () => {
      // 保存した結晶なら、保存したときの結果を使い、待たせない
      const old = parcel ? (await specimens.all().catch(() => [])).find((x) => x.code === planted) : undefined;
      if (id !== askId) {
        return;
      }
      if (busy) {
        worker?.terminate();
        worker = null;
      }
      worker ??= new Worker(new URL("../render/grow.worker.ts", import.meta.url), { type: "module" });
      busy = true;
      worker.onmessage = ({ data }: MessageEvent<Grown>) => {
        if (data.id !== askId) {
          return;
        }
        ({ grid } = data);
        stage?.setCrystal(data.grid);
        if (data.done) {
          busy = false;
          ({ life } = data);
          grown = true;
          if (landed > 0.5) {
            // 文だけが先に出ないように、着いた結晶はすぐに見せる
            alive = 1;
          }
          landedCells = Math.max(3, extent(data.grid, 1));
          full = fullness(data.grid);
          rings = ringsOf(data.grid, full.at(-1) ?? 1);
        }
        wake();
      };
      worker.onerror = () => {
        busy = false;
        say(t("notice.growFailed"));
      };
      worker.postMessage({
        id,
        sky: { levels: s.levels.map((l) => ({ ...l })), ground: s.ground },
        seed: n,
        life: old?.life,
      } satisfies Ask);
    }, 60);
    wake();
  }
  let planted = "";
  $effect(() => {
    if (sky && fate && code !== planted) {
      planted = code;
      plant(sky, fate, seed);
    }
  });
  $effect(() => {
    void [said, W, H, block, wide, paused, told, toast, box.length, moment, next, goal, kept, phase];
    void tick().then(() => {
      settle();
      wake();
    });
    void document.fonts.ready.then(() => {
      settle();
      wake();
    });
  });

  // ---- 落下 ----
  /** 開いた直後だけ、結晶の枝が出るところまで早めに進め、そのまま静かな速さに落ち着く */
  function begin() {
    clearTimeout(introTimer);
    lastInput = performance.now();
    introTimer = setTimeout(() => {
      if (scrollY > 4 || choosing || paused || document.hidden || phase !== "ready" || !fate) {
        return;
      }
      const most = Math.max(...fate.steps.map((x) => x.r), 0.01);
      const step = fate.steps.find((x) => x.r >= most * 0.3);
      const to = step ? Math.min(0.3, (fate.top - step.h) / span / reach) : 0.2;
      auto = { start: performance.now(), rush: (to * fallPx) / 5.2 };
      wake();
    }, 1200);
  }
  function touched() {
    clearTimeout(introTimer);
    lastInput = performance.now();
    if (carry > 1) {
      nudge(scrollY + carry);
    }
    glide = null;
    auto = null;
    wake();
  }
  /** 人が送ったら、離した所で止めて、その高さの空気を見せる */
  function grabbed() {
    if (choosing) {
      return;
    }
    touched();
    if (phase === "ready" && grown && !empty) {
      paused = scrollY < fallPx;
    }
  }
  function toggle() {
    touched();
    paused = !paused;
    if (!paused) {
      auto = { start: performance.now(), rush: 0 };
    }
  }
  /** 残りの道のりを早送りして、着いたところまで見せる */
  function finish() {
    touched();
    paused = false;
    if (still) {
      jumpTo(run);
      return;
    }
    const from = scrollY + carry;
    glide = { from, start: performance.now(), ms: 2600 + 6400 * Math.max(0, 1 - from / run) };
    wake();
  }
  function onScroll() {
    if (Math.abs(scrollY - mine) < 2) {
      return;
    }
    // 結晶だけを先に進めていたら、その続きから落ちる
    const lead = carry;
    carry = 0;
    if (lead > 1) {
      scrollTo({ top: scrollY + lead, behavior: "instant" });
    }
    mine = scrollY;
    grabbed();
  }

  // ---- 空を取り寄せる ----
  let asking = 0;
  /** ended なら、落ちおわったところから見せる */
  function start(ended = false) {
    planted = "";
    paused = false;
    if (toast?.link) {
      toast = null;
    }
    clock = Date.now() / 1000;
    jumpTo(0);
    if (ended || empty) {
      void tick().then(() => jumpTo(run));
      return;
    }
    // 高さが分かった瞬間から正しい値を出す。最初のコマまで 0m と書かない
    altitude = fate?.top ?? 0;
    begin();
  }
  /** 保存した結晶のページから戻ったとき、見ていた場面に戻るための控え */
  interface Return {
    hash: string;
    place: Place | null;
    hour: number;
    u: number;
  }
  function leave() {
    const u = run ? Math.min(1, (scrollY + carry) / run) : 0;
    const back: Return = {
      hash: parcel ? `#${origin === "box" ? "k" : "s"}=${code}` : "",
      place,
      hour: (week?.start ?? 0) + index,
      u,
    };
    try {
      if (phase === "ready") {
        sessionStorage.setItem("return", JSON.stringify(back));
      }
    } catch {
      // 控えられなければ、上空から始まる
    }
  }
  function comeBack(): Return | null {
    try {
      const got = JSON.parse(sessionStorage.getItem("return") ?? "null") as Return | null;
      sessionStorage.removeItem("return");
      return got;
    } catch {
      return null;
    }
  }
  /** 見ていた高さへ戻る */
  function resume(back: Return) {
    clearTimeout(introTimer);
    jumpTo(back.u * run);
    paused = back.u < 0.99;
  }
  async function openSky(p: Place, back: Return | null = null) {
    const retry = phase === "failed";
    const ask = ++asking;
    goal = null;
    sought = false;
    parcel = null;
    place = p;
    phase = "asking";
    progress = 0;
    week = null;
    seed = 1;
    grid = null;
    grown = false;
    paused = false;
    jumpTo(0);
    clock = Date.now() / 1000;
    if (location.hash) {
      history.replaceState(null, "", location.pathname);
    }
    try {
      const got = await askSky(p, (u) => {
        if (ask === asking) {
          progress = u;
        }
      });
      if (ask !== asking) {
        return;
      }
      ({ week, stale } = got);
      again = false;
      const hour = back ? back.hour - got.week.start : -1;
      const known = back !== null && hour >= 0 && hour < got.week.hours.length;
      const from = firstSnow();
      index = known ? hour : from;
      phase = "ready";
      try {
        // 次に開いたとき、最初の一枚から同じ空の色を見せるための控え
        const { lat, lon } = p;
        localStorage.setItem("opened", JSON.stringify({ lat, lon, time: (got.week.start + from) * 3600 }));
      } catch {
        // 控えられなければ、いまの空の色から始まる
      }
      start();
      if (back && known && back.u > 0) {
        await tick();
        resume(back);
      }
    } catch {
      // すぐに失敗しても、試したことが分かるだけの間を置く
      await new Promise((done) => {
        setTimeout(done, retry ? 900 : 0);
      });
      if (ask === asking) {
        again = retry;
        phase = "failed";
      }
    }
  }
  /** いまの空に雪があればいま。なければ、次に雪の降る時間帯から始める */
  function firstSnow(): number {
    const now = Math.min(fates.length - 1, Math.max(0, nowIndex));
    const f = fates[now];
    if (f && f.ending !== "none" && f.size > 0.45) {
      return now;
    }
    return days.find((d) => d.periods.length > 0)?.periods[0].open ?? now;
  }
  function openCode(text: string, from: "link" | "box" | "app" = "link"): boolean {
    const got = unpack(text);
    if (got) {
      origin = from === "link" && box.some((s) => s.code === text) ? "box" : from;
      ++asking;
      parcel = got.sky;
      ({ seed } = got);
      phase = "ready";
      start(from === "box");
    }
    return got !== null;
  }
  function remembered(): Place | null {
    try {
      const p = JSON.parse(localStorage.getItem("place") ?? "null") as Place | null;
      return p && Number.isFinite(p.lat) && Number.isFinite(p.lon) && p.name && p.tz ? p : null;
    } catch {
      // 覚えた場所が壊れていたら、時間帯から推定し直す
      return null;
    }
  }
  /** 前に選んだ場所へ。なければ、端末の時間帯から推した街へ */
  const first = () => void openSky(remembered() ?? placeFromClock());
  /** 「現在地の空を見る」。許されなければ、わけを伝えて、時間帯からの推定へ */
  async function home() {
    const was = asking;
    locating = true;
    try {
      const p = await locatePlace();
      if (was === asking) {
        choose(p);
      }
    } catch (error) {
      if (was === asking) {
        say(locateTrouble(error));
        void openSky(placeFromClock());
      }
    } finally {
      locating = false;
    }
  }
  function choose(p: Place) {
    choosing = false;
    try {
      localStorage.setItem("place", JSON.stringify(p));
    } catch {
      // 覚えられないだけで、落ちることはできる
    }
    void openSky(p);
  }
  function openChooser(what: "place" | "time") {
    aim = what;
    choosing = true;
  }
  function jump(i: number) {
    choosing = false;
    seed = 1;
    index = i;
    start();
  }
  /** 雪と縁の深い場所のうち、いま雪が地上まで届いている所。行き先として、名前をボタンに出す */
  let goal = $state.raw<Place | null>(null);
  let sought = $state(false);
  let seeking = false;
  async function seek() {
    const was = asking;
    seeking = true;
    try {
      for (const p of SNOWLANDS) {
        if (p.name === place?.name) {
          continue;
        }
        // 一か所の失敗で、探すのをやめない
        const got = await askSky(p).catch(() => null);
        if (was !== asking) {
          return;
        }
        const levels = got?.week.hours[Math.floor(Date.now() / 3600e3) - got.week.start];
        if (levels && reaches(fateOf({ levels, ground: p.ground ?? got?.week.ground ?? 0 }))) {
          goal = p;
          return;
        }
      }
      sought = true;
    } finally {
      seeking = false;
    }
  }
  // この場所の予報に雪がなければ、勧める行き先を先に探しておく
  $effect(() => {
    if (phase === "ready" && !parcel && !next && !goal && !sought && !seeking) {
      void seek();
    }
  });
  /** 行き先の名前。どこにも見つからなければ、アプリに入っている、雪の届いた空へ案内する */
  const goalName = $derived(goal?.name ?? (sought ? (samples[2]?.sky.name ?? "") : ""));
  function visit() {
    choosing = false;
    if (goal) {
      void openSky(goal);
    } else {
      openCode(pack(samples[2]), "app");
    }
  }

  // ---- 残す・送る ----
  function say(text: string) {
    clearTimeout(toastTimer);
    toast = { text, at: Date.now() };
    toastTimer = setTimeout(() => (toast = null), 4200);
  }
  function plateOf(size: number): HTMLCanvasElement {
    const cells = landedCells;
    if (stage) {
      return stage.plate({ cells, now: 1, rings, worn: fate?.ending === "sleet" ? 0.2 : 0 }, lookAt(40), size);
    }
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    if (grid) {
      drawFlat(c, grid, cells * 1.12, 1);
    }
    return c;
  }
  /** いま消したばかりで、まだ元に戻せる結晶 */
  let removed = $state.raw<Specimen | null>(null);
  let removedTimer: ReturnType<typeof setTimeout> | undefined;
  const undoable = $derived(removed !== null && removed.code === code);
  const tell = (text: string) => {
    clearTimeout(speakTimer);
    spoken = text;
  };
  async function keepIt() {
    if (!sky || !fate || !grid || !grown) {
      return;
    }
    const back = undoable ? removed : null;
    const old = saved;
    try {
      if (old) {
        await specimens.remove(old.id);
        box = box.filter((x) => x.id !== old.id);
        // 消したことと取り消しは、押したボタンのある所で伝える
        removed = old;
        clearTimeout(removedTimer);
        removedTimer = setTimeout(() => (removed = null), 8000);
        tell(t("notice.removed"));
        return;
      }
      const item: Specimen = back ?? {
        id: crypto.randomUUID?.() ?? `${Date.now()}`,
        code,
        name: sky.name,
        plate: plateOf(560).toDataURL("image/webp", 0.9),
        size: fate.size,
        full: full.at(-1),
        life,
        saved: Date.now(),
      };
      await specimens.put(item);
      removed = null;
      box = [item, ...box].toSorted((a, b) => b.saved - a.saved);
      tell(t("notice.saved"));
    } catch {
      say(t(old ? "notice.removeFailed" : "notice.saveFailed"));
    }
    if (shot) {
      draw(view(), 1);
    }
  }
  /** 共有のリンクをコピーした直後か */
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  /** 共有する絵。いま見ている空と雪に、結晶を置きなおして描く */
  async function cardOf(): Promise<File | null> {
    if (!stage || !shot) {
      return null;
    }
    const { width, height } = CARD;
    const picture = stage.scene({
      ...shot,
      ...CARD,
      centre: [width / 2, 285],
      radius: 210,
      ground: 90,
      alive: 1,
      text: [-9e3, 455, 0, darkInk ? 1 : 0],
    });
    draw(view(), 1);
    return postcard(
      picture,
      darkInk ? "#0a1826" : "#f4f8fc",
      placeName,
      at ? fullMomentWord(at) : "",
      said?.body ?? [],
    );
  }
  async function send() {
    if (!code) {
      return;
    }
    const url = `${location.origin}${import.meta.env.BASE_URL}#s=${code}`;
    const title = t("share.title", { place: placeName, moment: at ? fullMomentWord(at) : "" });
    if (navigator.share && matchMedia("(pointer: coarse)").matches) {
      try {
        const file = await cardOf().catch(() => null);
        const card = file && navigator.canShare?.({ files: [file] }) ? { files: [file] } : {};
        await navigator.share({ title, url, ...card });
        return;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          return;
        }
      }
    }
    try {
      await navigator.clipboard.writeText(url).catch(() => {
        if (!copyOld(url)) {
          throw new Error("copy");
        }
      });
      // コピーできたことは、押したボタンの字で伝える
      copied = true;
      tell(t("notice.copied"));
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => (copied = false), 4000);
    } catch {
      clearTimeout(toastTimer);
      toast = { text: t("notice.copyByHand"), link: url, at: Date.now() };
    }
  }
  /** 新しいコピーの仕組みが許されていないとき */
  function copyOld(text: string): boolean {
    const area = document.createElement("textarea");
    area.value = text;
    area.readOnly = true;
    area.className = "sr";
    (document.body as ParentNode).append(area);
    area.select();
    // 古いブラウザのための、ほかに代わりのない呼び出し
    const done = document.execCommand("copy");
    area.remove();
    return done;
  }
  async function toggleSound() {
    if (bell) {
      bell.close();
      bell = null;
      sound = false;
      return;
    }
    try {
      bell = await openBell();
      sound = true;
      if (fate) {
        bell.load(scoreOf(fate));
        // 鳴ることが分かるように、いまの高さの音をひとつ
        bell.touch(Math.min(1, fall.pos / Math.max(1, fallPx)) * reach);
      }
    } catch {
      say(t("notice.soundFailed"));
    }
  }

  // ---- 始まり ----
  onMount(() => {
    history.scrollRestoration = "manual";
    clock = Date.now() / 1000;
    const { sun: early } = document.documentElement.dataset;
    firstSun = early ? Number(early) : null;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const adapt = () => {
      still = reduce.matches;
      glide = null;
      wake();
    };
    adapt();
    const build = () => {
      try {
        stage = makeStage(canvas);
      } catch {
        stage = null;
      }
      noGl = stage === null;
    };
    build();
    // 地名に出てくる字のための書体。宣言だけで大きいので、最初の表示を待たせない
    void import("./faces.ts").catch(() => undefined);

    const measure = () => {
      const old = run;
      const u = old > 0 ? (scrollY + carry) / old : 0;
      const r = canvas.getBoundingClientRect();
      const changed = Math.abs(r.height - H) > 1 || Math.abs(r.width - W) > 1;
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      if (changed && u > 0) {
        void tick().then(() => jumpTo(u * run));
      }
      wake();
    };
    const watcher = new ResizeObserver(measure);
    watcher.observe(canvas);
    measure();

    const onHide = () => {
      if (document.hidden) {
        hiddenAt = Date.now();
        cancelAnimationFrame(raf);
        raf = 0;
        return;
      }
      clock = Date.now() / 1000;
      // 見ていないあいだも、雪は落ちていた
      const pos = scrollY + carry;
      if (hiddenAt && phase === "ready" && !still && !paused && !choosing && grown && pos > 0 && pos < fallPx) {
        // 続きから落ちはじめる
        jumpTo(Math.min(fallPx, pos + ((Date.now() - hiddenAt) / 1000) * restSpeed(perMetre)));
      }
      hiddenAt = 0;
      wake();
    };
    // 開いたまま時がたっても、「いま」を古くしない
    const ticking = setInterval(() => {
      if (!document.hidden) {
        clock = Date.now() / 1000;
      }
    }, 30_000);
    const onHash = () => {
      const m = /^#([sk])=(.+)$/.exec(location.hash);
      if (m && !openCode(m[2], m[1] === "k" ? "box" : "link")) {
        say(t("notice.brokenLink"));
      }
    };
    const onLost = (e: Event) => {
      e.preventDefault();
      stage = null;
    };
    const onBack = () => {
      build();
      if (sky && fate) {
        plant(sky, fate, seed);
      }
    };
    const finger = (down: boolean) => () => {
      // ボタンを押した指では、落下を止めない
      if (down || touching) {
        touching = down;
        grabbed();
      }
    };
    const [down, up] = [finger(true), finger(false)];
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onBack);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("wheel", grabbed, { passive: true });
    canvas.addEventListener("touchstart", down, { passive: true });
    addEventListener("touchend", up, { passive: true });
    addEventListener("touchcancel", up, { passive: true });
    addEventListener("hashchange", onHash);
    document.addEventListener("visibilitychange", onHide);
    reduce.addEventListener("change", adapt);

    const refill = () =>
      void specimens.all().then(
        (list) => {
          box = list;
          boxRead = true;
          if (parcel && list.some((s) => s.code === code)) {
            origin = "box";
          }
        },
        () => (boxRead = true),
      );
    refill();
    // 保存した結晶のページから「戻る」で帰ってきたときも、数を合わせる
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted) {
        refill();
        wake();
      }
    };
    addEventListener("pageshow", onShow);
    // s は人から届いたリンク、k は自分が保存した結晶
    const m = /^#([sk])=(.+)$/.exec(location.hash);
    const back = comeBack();
    if (m) {
      if (!openCode(m[2], m[1] === "k" ? "box" : "link")) {
        first();
        say(t("notice.brokenLinkAtOpen"));
      }
    } else if (back && openCode(back.hash.slice(3), back.hash[1] === "k" ? "box" : "link")) {
      history.replaceState(null, "", `${location.pathname}${back.hash}`);
      void tick().then(() => resume(back));
    } else if (back?.place) {
      void openSky(back.place, back);
    } else {
      first();
    }
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      void shelter();
    }

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(ticking);
      watcher.disconnect();
      worker?.terminate();
      bell?.close();
      stage?.destroy();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onBack);
      removeEventListener("scroll", onScroll);
      removeEventListener("wheel", grabbed);
      canvas.removeEventListener("touchstart", down);
      removeEventListener("touchend", up);
      removeEventListener("touchcancel", up);
      removeEventListener("hashchange", onHash);
      removeEventListener("pageshow", onShow);
      document.removeEventListener("visibilitychange", onHide);
      reduce.removeEventListener("change", adapt);
    };
  });

  // 読み上げは、層が変わって落ち着いたときだけ
  $effect(() => {
    if (!fate || phase !== "ready") {
      return;
    }
    const text = landed > 0.5 ? "" : layer;
    clearTimeout(speakTimer);
    speakTimer = setTimeout(() => {
      spoken =
        text && here ? t("falling.spoken", { height: metres(altitude), temp: degrees(here.t), layer: text }) : "";
    }, 900);
  });

  /** 通信がなくても開けるように、使った部品を端末に控える */
  async function shelter() {
    try {
      await navigator.serviceWorker.register(`${import.meta.env.BASE_URL}sw.js`);
      const { active } = await navigator.serviceWorker.ready;
      new PerformanceObserver((list) => active?.postMessage(list.getEntries().map((r) => r.name))).observe({
        type: "resource",
        buffered: true,
      });
    } catch {
      // 控えられなくても、通信があれば使える
    }
  }
  const nextTime = $derived(next ? inSentence(localAt(next.open), thisYear) : "");
</script>

<svelte:window
  onkeydown={(e) => {
    if (
      ["ArrowDown", "ArrowUp", "PageDown", "PageUp", "Home", "End", " "].includes(e.key) &&
      !(e.target as Element).closest(e.key === " " ? "button, a, input" : "input")
    )
      grabbed();
  }}
/>

<main class={{ sky: true, raw: clock === 0, landed: landed > 0.5, bright: ink }} style:--veil={veil}>
  <canvas
    bind:this={canvas}
    class={["view", { fading, blank: !painted }]}
    ontransitionend={() => (firstSun = null)}
    aria-hidden="true"
  ></canvas>
  {#if noGl}
    <canvas class="flat" bind:this={flat} width="600" height="600" aria-hidden="true"></canvas>
  {/if}

  <header>
    <h1>
      <button
        class="where"
        onclick={() => openChooser("place")}
        aria-haspopup="dialog"
        aria-label={t("header.placeLabel", { place: placeName })}
      >
        <span>{placeName || t("app.title")}</span>{@render down()}
      </button>
    </h1>
    {#if moment && parcel}
      <!-- 保存した結晶や共有された結晶は、その日時のもの。ほかの日時は選べない -->
      <p class="time">{moment}</p>
    {:else if moment}
      <button
        class="time"
        onclick={() => openChooser("time")}
        aria-haspopup="dialog"
        aria-label={t("header.momentLabel", { moment })}
      >
        <span>{moment}</span>{@render down()}
      </button>
    {/if}
    {#if status}<p class="status">{status}</p>{/if}
    <button
      class="sound"
      aria-pressed={sound}
      aria-label={t(sound ? "tools.soundOff" : "tools.soundOn")}
      onclick={() => void toggleSound()}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M4 9.6v4.8h3.4l4.6 4V5.6l-4.6 4z" />
        <path
          d={sound ? "M15.4 9.2a4 4 0 0 1 0 5.6M18 6.6a7.7 7.7 0 0 1 0 10.8" : "m15.6 9.4 5.2 5.2M20.8 9.4l-5.2 5.2"}
        />
      </svg>
    </button>
  </header>

  {#if phase === "asking"}
    <div class="low" role="status">
      {@render notice()}
      <i class="bar" style:--p={progress}></i>
      <p class="say">{t("loading.message")}</p>
    </div>
  {:else if phase === "failed"}
    <div class="low failed" role="alert">
      {@render notice()}
      <h2>{soft(t(again ? "failed.again" : "failed.title"))}</h2>
      <p>{soft(t("failed.body"))}</p>
      <button class="main" onclick={() => place && void openSky(place)}>{t("failed.retry")}</button>
      <ul class="shelf">
        {#each samples as p (p.sky.name)}
          <li>
            <button onclick={() => openCode(pack(p), "app")}>
              <img src={p.art} alt="" width="240" height="240" />
              <b>{p.sky.name}</b>
              <span>{momentWord(local(p.sky.time, p.sky.offset)).replace(" ", "\n")}</span>
            </button>
          </li>
        {/each}
      </ul>
    </div>
  {:else if fate && here && !empty && landed <= 0.02}
    <div class="low">
      {#if paused}
        <div class="swap">
          {@render notice()}
          <div class="words">
            <p class="say">{soft(layer)}</p>
            <p class="facts">{t("meter.air", { temp: signed(here.t, 0), humidity: Math.round(here.rh) })}</p>
          </div>
        </div>
        <div class="more both">
          {@render boxLink()}
          <button class="hold" onclick={finish} disabled={!grown}>
            <svg viewBox="0 0 14 14" aria-hidden="true"><path d="M1 1.8v10.4L8.6 7zM10 1.8h2.6v10.4H10z" /></svg>
            {t("falling.finish")}
          </button>
        </div>
      {:else if toast}
        {@render notice()}
      {:else if told}
        <p class="say told">{soft(told)}</p>
      {/if}
      <div class="row">
        <p class="number">
          <span class="sr">{t("meter.label")}</span><b>{altitude.toLocaleString(locale)}</b><span>
            {t("meter.unit")}
          </span>
        </p>
        <button class="hold" onclick={toggle} disabled={!grown}>
          <svg viewBox="0 0 14 14" aria-hidden="true">
            <path d={paused ? "M3.4 1.8v10.4L12 7z" : "M2.6 1.6h3v10.8h-3zM8.4 1.6h3v10.8h-3z"} />
          </svg>
          {t(paused ? "falling.resume" : "falling.stop")}
        </button>
      </div>
    </div>
  {/if}
  {#if phase === "ready" && landed > 0.5 && !empty && (!grown || !painted)}
    <!-- 保存した結晶は、形を計算し終えてから結末の文を出す -->
    <div class="low" role="status">
      <i class="bar wait"></i>
      <p class="say">{t("loading.crystal")}</p>
    </div>
  {/if}
  <p class="sr" aria-live="polite">{spoken}</p>
  <p class="sr" role="status">{choosing ? "" : (toast?.text ?? "")}</p>

  <!-- 落ちる道のり。ふつうのスクロールが、そのまま高度になる -->
  <div class="fall" style:height="calc({run}px + 100lvh)"></div>
  {#if phase === "ready" && fate && said}
    <section
      class="end"
      aria-label={t("letter.label")}
      bind:this={letter}
      style:opacity={smooth(0.72, 0.98, landed)}
      style:visibility={landed > 0.7 && painted && (grown || empty) ? "visible" : "hidden"}
    >
      <div class={["block", { asking: toast?.link }]} bind:this={block}>
        <div class="swap">
          {#if landed > 0.5 && !toast?.link}{@render notice()}{/if}
          <div class="words">
            <h2>
              {soft(
                empty
                  ? t("letter.title.none", { place: placeName, month: lastDay.month, day: lastDay.day })
                  : said.title,
              )}
            </h2>
            {#if whole && said.body[0]}<p class="why">{soft(said.body[0])}</p>{/if}
          </div>
        </div>
        {#if whole}
          <div class="two">
            <button aria-pressed={kept} disabled={!grown} onclick={() => void keepIt()}>
              {t(undoable ? "notice.undo" : !kept ? "tools.keep" : origin === "box" ? "tools.remove" : "tools.kept")}
            </button>
            <button onclick={() => void send()}>{t(copied ? "tools.copied" : "tools.send")}</button>
          </div>
        {/if}
        {#if parcel}
          <button class="main" disabled={locating} onclick={() => void home()}>
            {t(locating ? "places.locating" : "letter.home")}
          </button>
        {:else if next}
          <button class="main" onclick={() => next && jump(next.open)}>
            {t("letter.nextSnow")}<span>{nextTime}</span>
          </button>
        {:else if goalName}
          <button class="main" onclick={visit}>{t("letter.seek", { place: goalName })}</button>
        {:else}
          <p class="seeking" role="status">{t("letter.seeking")}</p>
        {/if}
        <p class="more">{@render boxLink()}</p>
      </div>
      {#if toast?.link}{@render notice()}{/if}
    </section>
  {/if}
</main>

{#snippet boxLink()}
  <a href="{import.meta.env.BASE_URL}box" onclick={leave}>
    {box.length ? t("tools.boxWithCount", { count: box.length }) : t("tools.box")}
  </a>
{/snippet}
{#snippet down()}
  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="M2 4.2 6 8.2 10 4.2" /></svg>
{/snippet}

<!-- 通知は、説明の文のある所に、その文と入れ替えて出す。結晶にもボタンにも重ならない -->
{#snippet notice()}
  {#if toast && !choosing}<Toast note={toast} onclose={() => (toast = null)} />{/if}
{/snippet}

<Chooser
  open={choosing}
  {aim}
  place={parcel ? null : place}
  {days}
  {fates}
  {snowing}
  {localAt}
  index={parcel ? -1 : index}
  hours={week?.hours ?? []}
  ground={place?.ground ?? week?.ground ?? 0}
  panel={css([look.zen[0] * 0.45 + 0.008, look.zen[1] * 0.45 + 0.014, look.zen[2] * 0.45 + 0.03])}
  goal={goalName}
  onhour={(i) => {
    parcel = null;
    jump(i);
  }}
  onvisit={visit}
  onplace={choose}
  onclose={() => (choosing = false)}
/>
