<script lang="ts">
  import { onMount, tick } from "svelte";
  import { fade } from "svelte/transition";
  import { airAt, smooth } from "../core/sky.ts";
  import type { Sky } from "../core/sky.ts";
  import { DZ, FALL, fateOf } from "../core/fate.ts";
  import type { Fate } from "../core/fate.ts";
  import { cellsFor } from "../core/grow.ts";
  import { pack, unpack } from "../core/code.ts";
  import { degrees, duration, ending, growsAt, layerLine, metres, round, stepAt, story } from "../core/letter.ts";
  import { bareStrip, colourAt, css, inkOn, luminance, PALE, STRIP, stripOf } from "../core/strip.ts";
  import type { Rgb } from "../core/strip.ts";
  import { locatePlace, locateTrouble, placeFromClock, placeOf, SNOWLANDS } from "../data/places.ts";
  import type { Place } from "../data/places.ts";
  import { askSky, HOURS } from "../data/source.ts";
  import type { SkyWeek } from "../data/source.ts";
  import { SAMPLE_ART, SAMPLES } from "../data/samples.ts";
  import { specimens } from "../data/store.ts";
  import type { Specimen } from "../data/store.ts";
  import { drawFlat, extent, frozenAt, fullAt, fullness } from "../render/plate.ts";
  import { makeStage } from "../render/stage.ts";
  import type { Frame, Stage } from "../render/stage.ts";
  import type { Ask, Grown } from "../render/grow.worker.ts";
  import { openBell } from "../sound/bell.ts";
  import type { Bell } from "../sound/bell.ts";
  import { scoreOf } from "../sound/score.ts";
  import Chooser from "./Chooser.svelte";
  import Toast from "./Toast.svelte";
  import type { Note } from "./Toast.svelte";
  import { Descent, pixelsPerMetre, restSpeed } from "./descent.ts";
  import { locale, soft, t } from "../text/index.ts";
  import { sunAltitude } from "../core/sun.ts";
  import { fullMomentWord, inSentence, local, momentIn, momentWord, offsetOf } from "./time.ts";
  import { CARD, postcard } from "./postcard.ts";

  type Phase = "asking" | "ready" | "failed";

  // ---- 空 ----
  let phase = $state<Phase>("asking");
  let progress = $state(0);
  let place = $state<Place | null>(null);
  let guessed = $state(false);
  let date = $state("");
  /** 人が時刻を選んだか。選んだなら、場所を替えても同じ日時の空を開く */
  let timed = false;
  let week = $state.raw<SkyWeek | null>(null);
  let stale = $state(false);
  /** 読み込みなおしても、また失敗したか */
  let again = $state(false);
  let index = $state(0);
  /** 人から届いた、または標本箱から開いた空 */
  let parcel = $state.raw<Sky | null>(null);
  /** その空の出どころ。人のリンクか、自分の標本箱か、アプリに入っている見本か */
  let origin = $state<"link" | "box" | "app">("link");
  let box = $state.raw<Array<Specimen>>([]);
  let boxRead = $state(false);
  let locating = $state(false);
  /** 雪の降っている場所を探しているあいだ */
  let seeking = $state(false);
  /** いまの空に雪がないので、次に雪のできる時刻から始めた */
  let skipped = $state(false);
  let seed = $state(1);
  let clock = $state(0);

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
  const strip = $derived(sky && fate ? stripOf(sky, fate.top) : null);
  /** データを待つあいだと届かないときは、その場所のいまの明るさだけの空 */
  const bare = $derived(bareStrip(clock || 1_798_239_600, place?.lat ?? 36, place?.lon ?? 138));
  const shownStrip = $derived(strip ?? bare);
  const ground = $derived(sky?.ground ?? 0);
  const nowIndex = $derived(week && !parcel ? Math.floor(clock / 3600) - week.start : -1);
  const at = $derived(sky ? local(sky.time, sky.offset) : null);
  const today = $derived(sky ? local(clock, sky.offset) : null);
  const placeName = $derived(parcel?.name ?? place?.name ?? "");
  const heading = $derived(placeName ? t("header.heading", { place: placeName }) : t("header.unknownPlace"));
  const thisYear = $derived(local(clock, 0).year);
  /** まだ来ていない時刻なら、予報だと添える */
  const ahead = $derived(sky !== null && sky.time > clock);
  const moment = $derived.by(() => {
    if (!at) {
      return "";
    }
    const words = parcel ? fullMomentWord(at) : momentIn(at, thisYear);
    return ahead ? t("header.forecast", { moment: words }) : words;
  });
  /** 地上の場面へ戻ってきたとき、育ちなおすまで置く絵と、その詰まり具合 */
  let carried = $state<string>();
  let carriedFull = $state<number>();
  /** 落ちた割合ごとの、結晶の詰まり具合。文を、見えている形に合わせる */
  let full = $state.raw<Array<number>>([]);
  /** いまの空が、保存した結晶のものなら、その控え */
  const saved = $derived(box.find((s) => s.code === code));
  const said = $derived(
    fate ? story(fate, sky?.levels, full.at(-1) ?? saved?.full ?? (carried ? carriedFull : undefined)) : null,
  );
  const code = $derived(sky ? pack({ sky, seed }) : "");
  const worth = (f: Fate | null): boolean => f !== null && f.ending !== "none" && f.size > 0.45;
  const nextSnow = $derived.by(() => {
    const from = Math.max(index, nowIndex);
    const good = (f?: Fate | null): boolean =>
      Boolean(f && (f.ending === "snow" || f.ending === "sleet") && f.size > 0.4);
    // 降りつづいているあいだは、空気が変わって違う結晶になる 6 時間あとを指す
    let i = from + (good(fates[from]) ? 6 : 1);
    while (i < fates.length && !good(fates[i])) {
      i++;
    }
    return i < fates.length ? i : -1;
  });
  /** ボタンで勧める時刻。雪のない時刻からは、途中で消える結晶でも、次にできる時刻へ案内する */
  const upcoming = $derived.by(() => {
    if (nextSnow >= 0 || fates[index]?.ending !== "none") {
      return nextSnow;
    }
    return fates.findIndex((f, i) => i > Math.max(index, nowIndex) && worth(f));
  });
  /** 結晶ができたところで出す、いちばんはじめの文。どこの、いつの、何を見ているのかを言う */
  const opening = $derived.by(() => {
    if (!at || !fate || fate.ending === "none") {
      return "";
    }
    const values = { place: placeName, height: round(fate.birth).toLocaleString(locale) };
    if (skipped && !parcel && index > nowIndex) {
      const then = { place: placeName, time: inSentence(at, thisYear) };
      return t(fates[nowIndex]?.ending === "none" ? "opening.noSnowNow" : "opening.tinySnowNow", then);
    }
    if (index === nowIndex && !parcel) {
      return t("opening.now", values);
    }
    return t(ahead ? "opening.forecast" : "opening.past", values);
  });
  /** いまの空にも雪があり、しばらくあとの、違う結晶になる時刻を勧めているか */
  const following = $derived(
    (fate?.ending === "snow" || fate?.ending === "sleet") && nextSnow >= 0 && nextSnow - index < 24,
  );
  const nextTime = $derived.by(() => {
    if (!week || !place || upcoming < 0) {
      return "";
    }
    const unix = (week.start + upcoming) * 3600;
    return inSentence(local(unix, offsetOf(place.tz, unix)), thisYear);
  });
  /** 題の下に添える、この空の素性 */
  const status = $derived.by(() => {
    if (parcel) {
      return origin !== "link" || !boxRead ? "" : t("status.received");
    }
    if (phase !== "ready") {
      return "";
    }
    if (stale) {
      return t("status.stale");
    }
    return "";
  });
  // 新しい空を待つあいだに、タブに前の場所の高度を残さない
  $effect(() => {
    if (!fate && place) {
      document.title = heading;
    }
  });
  const signed = (n: number, places: number): string =>
    (Number(n.toFixed(places)) || 0).toFixed(places).replace("-", t("number.minus"));

  /** 通信がなくても落ちられる、前に取り寄せた実際の空 */
  const samples = SAMPLES.flatMap((s, i) => {
    const got = unpack(s);
    return got ? [{ ...got, art: SAMPLE_ART[i] }] : [];
  });

  // ---- 画面 ----
  let canvas: HTMLCanvasElement;
  let flat = $state<HTMLCanvasElement>();
  let block = $state<HTMLDivElement>();
  let boxLink = $state<HTMLAnchorElement>();
  let letter = $state<HTMLElement>();
  let print = $state("");
  let noGl = $state(false);
  let W = $state(1280);
  let H = $state(800);
  let small = $state(false);
  /** 選ぶ面が下から出る画面で、それが占める高さの割合。横に出る画面では 0。Chooser.svelte の max-height と揃える */
  let sheet = $state(0);
  let altitude = $state(0);
  let landed = $state(0);
  let grown = $state(false);
  let held = $state(false);
  let spoken = $state("");
  let hinting = $state(false);
  let toast = $state<Note | null>(null);
  let choosing = $state(false);
  /** 選ぶ面で選ぶもの */
  let aim = $state<"place" | "time">("place");
  /** 面を開いているあいだに、時刻を替えたか */
  let picked = false;
  /** 雪の降る場所を探して、見つからなかったか */
  let sought = $state(false);
  let sound = $state(false);
  /** 触れて読んでいる高さ。0 = 雲のてっぺん、1 = 地上 */
  let reading = $state<number | null>(null);
  let spot = $state({ x: 640, y: 400, r: 200 });
  /** 触れた所。札と細い線で結ぶ。キーボードで読むときは無い */
  let touchedAt = $state<{ x: number; y: number } | null>(null);

  const span = $derived(fate ? fate.top - ground : 1);
  /** 落ちる道のりのうち、画面で落ちる割合。結晶が消えるか雨粒になれば、そのすぐ下で終わる */
  const reach = $derived.by(() => {
    const end = fate?.goneAt ?? fate?.rainAt ?? null;
    return fate && end !== null && lost() ? Math.min(1, (fate.top - end) / span + 0.035) : 1;
  });
  /** 雪のない空には落ちるものがない。はじめから地上の空を見せる */
  const empty = $derived(fate?.ending === "none");
  const perMetre = $derived(pixelsPerMetre(span * reach, H));
  const fallPx = $derived(fate && !empty ? Math.round(span * reach * perMetre) : 0);
  /** 落ちはじめから着きおわるまでの、スクロールの長さ px */
  const run = $derived(empty ? 0 : fallPx + H);
  const zoneAt = (y: number): number => (empty ? 1 : fallPx ? smooth(0, 1, (y - fallPx) / H) : 0);
  /** 日の高さ（度） */
  const sun = $derived(sky ? sunAltitude(sky.time, sky.lat, sky.lon) : -90);
  /** 低い日が、地平を焼く度合い */
  const warm = $derived(smooth(-10, -2, sun) * (1 - smooth(9, 17, sun)));
  /** 低い日の色が雲を染める度合い */
  const dawn = $derived(smooth(-9, -2, sun) * (1 - smooth(5, 14, sun)));
  /** 保存した結晶を開いて、育つのを待つあいだに置く、保存してある絵 */
  const proxy = $derived(grown ? undefined : ((origin === "box" && parcel ? saved?.plate : undefined) ?? carried));
  const kept = $derived(saved !== undefined);
  const readHeight = $derived(reading === null || !fate ? null : fate.top - reading * span);
  const shownHeight = $derived(readHeight ?? altitude);
  const air = $derived(sky ? airAt(sky.levels, shownHeight) : null);
  /** 左下に出す、いまいる高さの空気 */
  const here = $derived(sky ? airAt(sky.levels, altitude) : null);
  const growing = $derived(fate !== null && growsAt(fate, shownHeight));
  const lineAt = (f: Fate, h: number): string =>
    layerLine(f, h, full.length > 0 ? fullAt(full, (f.top - h) / span) : undefined, full.at(-1));
  const layer = $derived(fate ? lineAt(fate, altitude) : "");
  /** はじめの文を出しているか。人が動かすか、はじめの落下が終わるまで */
  let greeting = $state(false);
  /** 途中で消えたか融けた結晶の、いちばん大きかったときの姿を見せているか */
  let peak = $state(false);
  /** いちばん大きかったときの姿が現れた割合。時間に比例する値と、動きに使う値 */
  let rewound = 0;
  let peakGlow = 0;
  const intro = $derived(fate !== null && fate.ending !== "none" && (greeting || altitude > fate.birth - span * 0.02));
  /** 共有のリンクをコピーした直後か */
  let copied = $state(false);
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;
  /** 雪として地上に着くときだけ、着くまでの時間を言う */
  const arriving = $derived(fate !== null && (fate.ending === "snow" || fate.ending === "sleet") && altitude > ground);
  const remaining = $derived.by(() => {
    const s = (altitude - ground) / FALL;
    return s < 600 ? t("measure.minutes", { minutes: Math.max(1, Math.round(s / 60)) }) : duration(s);
  });
  /** 結晶のつまみが指す高さを、読み上げる言葉。伸びていない高さで「伸びた」とは言わない */
  const heightWords = $derived.by(() => {
    if (!fate || !air) {
      return "";
    }
    const values = { height: metres(shownHeight), temp: degrees(air.t) };
    return growing || reading !== null
      ? t("reading.spoken", values)
      : t("falling.spoken", { ...values, layer: lineAt(fate, shownHeight) });
  });
  /** 消えも雨粒にもならずに地上に着くか */
  const whole = $derived(fate?.ending === "snow" || fate?.ending === "sleet");
  const readable = $derived(fate !== null && fate.ending !== "none" && grown && (whole || peak || landed < 0.3));
  /** 触れた高さの札を置く所。札の右上の角 */
  const tagAt = $derived({
    x: Math.min(W - 14, spot.x + spot.r * 1.04),
    y: Math.max(small ? 84 : 92, spot.y - spot.r * 0.98),
  });
  /** 着いたあとに触れて読む高さの説明。触れていなければ、読みかた。押した結果があれば、それを先に言う */
  const readWords = $derived.by(() => {
    if (reading === null && (copied || undoable)) {
      return t(undoable ? "notice.removed" : "notice.copied");
    }
    if (readHeight === null || !fate || !air) {
      return peak || whole ? t("letter.hint") : "";
    }
    const values = { height: round(readHeight).toLocaleString(locale), temp: signed(air.t, 0) };
    return t("letter.reading", values);
  });
  /** 字が雪の上に載るか。背の低い画面では、結晶の横の空に載る */
  const beside = $derived(H <= 560 && W > H);
  const snowy = $derived(fate !== null && (fate.ending === "snow" || fate.ending === "sleet"));
  const inkLetter = $derived.by(() => {
    // 雪の地面を描けないときは、空の上の字になる
    if (!snowy || beside || noGl) {
      return PALE;
    }
    const { lit, shade } = shownStrip.snow;
    return inkOn(luminance(shade) * 0.75 + luminance(lit) * 0.25);
  });

  // 毎フレーム動くものは、反応の外に置く
  const fall = new Descent();
  let stage: Stage | null = null;
  let bell: Bell | null = null;
  let worker: Worker | null = null;
  let busy = false;
  let askId = 0;
  let grid: Float32Array | null = null;
  let maxCells: Array<number> = [];
  let fullCells = 3;
  let landedCells = 3;
  let rest = { x: 0, y: 0, r: 1 };
  /** 着いて、雪に沈んで静まったか。文と操作は、それから出す */
  let calmed = $state(false);
  /** 着いた時刻。跳ねと粉雪はここから数える */
  /** 融けかけて着く結晶の、融けた度合い。枝の形は残り、角だけが取れる */
  const WET = 0.3;
  let landAt = 0;
  /** 結晶が消えた時刻。光の粒はここから数える */
  let vanished = -9e9;
  let wasThere = false;
  let ink = { x: 0, y: 0, w: 0, h: 0 };
  /** 選ぶ面を開いているあいだ、結晶が右へよける度合い（0〜1） */
  const PANEL = 452;
  let aside = 0;
  let raf = 0;
  let last = 0;
  /** 描かずに見送ったコマの数 */
  let passedOver = 0;
  let heavy = false;
  let alive = 0;
  let readU = 0;
  let readGlow = 0;
  /** 触れて読めることを見せる光が、走りはじめた時刻と、もう見せたか */
  let demo = -9e9;
  let demoed = false;
  let quality = 1;
  /** 手を離して、ゆっくり動いているか。このときは解像度を下げない */
  let calm = false;
  let slow = 0;
  let still = false;
  /** 手を離している時刻の起点 */
  let lastInput = 0;
  let touching = false;
  /** 自分で動かしたスクロール位置。これと違えば、人が動かした */
  let mine = 0;
  /** ひとりでに落ちた分 px。人が触れるまでページそのものは動かさず、空と結晶だけを進める */
  let carry = 0;
  let bound = 1;
  let glide: {
    from: number;
    to: number;
    start: number;
    ms: number;
    ease: (p: number) => number;
  } | null = null;
  /** 開いたあと、人が触れるまでの落下。はじめの数秒で枝が出る所まで進み、そのまま地上へ向かう */
  let auto: { start: number; rush: number } | null = null;
  /** 触れずに見ているとき、落ちる道のりにかける秒数 */
  const VOYAGE = 75;
  const autoSpeed = (s: number, rush: number): number =>
    (fallPx / VOYAGE) * smooth(0, 1.6, s) + rush * smooth(0, 1.8, s) * (1 - smooth(3.6, 9, s));
  let light: [number, number] = [-0.5, 0.72];
  let light2: [number, number] = [-0.5, 0.72];
  let hiddenAt = 0;
  let tabCells = -1;
  let speakTimer: ReturnType<typeof setTimeout> | undefined;
  let askTimer: ReturnType<typeof setTimeout> | undefined;
  let toastTimer: ReturnType<typeof setTimeout> | undefined;
  let introTimer: ReturnType<typeof setTimeout> | undefined;
  let keep: number | null = null;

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
    if (letter) {
      letter.style.transform = `translateY(${run - scrollY}px)`;
    }
    wake();
  }
  /** 端数を持ち越しながら、スクロール位置を動かす */
  function nudge(y: number) {
    const whole = Math.round(y);
    carry = y - whole;
    if (whole !== Math.round(scrollY)) {
      scrollTo({ top: whole, behavior: "instant" });
      mine = scrollY;
    }
  }

  /** 着地した結晶の置き場所を、組み上がった文の上に残った所から決める */
  function settle() {
    if (!block) {
      return;
    }
    const area = block.getBoundingClientRect();
    const top = area.top - (block.closest("section")?.getBoundingClientRect().top ?? 0);
    ink = { x: area.left, y: top, w: area.width, h: area.height };
    if (beside) {
      const r = Math.max(60, Math.min((W - area.right) * 0.42, (H - 64 - 18) * 0.5));
      rest = { x: (area.right + W) / 2, y: H - 12 - r * 0.8, r };
      return;
    }
    const when = document.querySelector(".sky > header .moment")?.getBoundingClientRect();
    const from = small ? Math.max(84, (when?.top ?? 0) + 36) : 92;
    const room = top - from - (snowy ? 34 : 22);
    const r = Math.max(60, Math.min(W * 0.42, room * 0.5));
    rest = { x: W * 0.5, y: from + room * 0.5, r };
  }
  /** 着いたとき、積もった雪の縁がある縦の位置。結晶の下の端が、少しだけ沈む */
  const crest = (): number => (beside ? H - 12 : rest.y + rest.r * 0.7);

  /** 高さ h まで落ちたときの、結晶のいちばん大きかった半径（格子の目の数） */
  const cellsAt = (h: number): number =>
    fate ? (maxCells[Math.min(maxCells.length - 1, Math.max(0, Math.round((fate.steps[0].h - h) / DZ)))] ?? 3) : 3;

  interface View {
    u: number;
    land: number;
    cx: number;
    cy: number;
    radius: number;
    cells: number;
    melt: number;
  }
  /** 空を替えるとき、消えていく結晶を、最後に見えていた姿のまま描くための控え */
  let farewell: (View & { now: number }) | null = null;
  function view(): View {
    if (!fate && farewell) {
      return farewell;
    }
    // 狭い画面では、題と計器のあいだに収める
    const room = H - 84 - 236;
    const full = small ? Math.min(W * 0.335, room * 0.48) : Math.min(W * 0.36, H * 0.38);
    const u = empty ? 1 : (fallPx ? Math.min(1, Math.max(0, fall.pos / fallPx)) : 0) * reach;
    const land = zoneAt(fall.pos);
    const cy = small ? 84 + room * 0.5 : H * 0.48;
    let radius = full + (rest.r - full) * land;
    let cells = 60;
    let melt = 0;
    if (fate && fate.ending !== "none") {
      const h = fate.top - u * span;
      cells = cellsAt(h);
      const part = 0.13 + 0.87 * (cells / fullCells) ** 0.62;
      radius *= part + (1 - part) * land;
      // 融けはじめから雨粒になるまでを、落ちた距離に合わせて同じ調子で見せる
      melt =
        fate.meltAt !== null && fate.rainAt !== null
          ? Math.min(1, Math.max(0, (fate.meltAt + DZ - h) / (fate.meltAt + DZ - fate.rainAt)))
          : (stepAt(fate, h)?.melt ?? 0);
      if (lost()) {
        // 消えたか融けた結晶は、いちばん大きかったときの姿を、同じ場所に浮かび上がらせる
        const back = land > 0.16;
        cells = back ? fullCells * 1.01 : cells;
        radius *= back ? 1 - 0.12 * (1 - peakGlow) : 1;
        melt = back && peakGlow > 0.4 ? 0 : melt;
      } else {
        // 触れて読むあいだは、あとで痩せて消えた枝まで収まるように引く
        // みぞれは、角の取れたぬれた姿で着く
        const wet = fate.ending === "sleet";
        melt = wet ? melt + (WET - melt) * land : melt;
        const whole = landedCells + (fullCells - landedCells) * readGlow;
        cells += (whole * 1.01 - cells) * land;
      }
    }
    const cx0 = beside ? W * 0.66 : W * 0.5;
    let cx = cx0 + (rest.x - cx0) * land;
    let y = cy + (rest.y - cy) * land + bounce(land);
    if (aside > 0.001 && sheet) {
      // 下から出る紙の上に残った所へ収める。時刻を変えた結果が、その場で見える
      const left = H * (1 - sheet) - 84;
      y += (84 + left / 2 - y) * aside;
      radius += (Math.min(radius, left / 2 - 10) - radius) * aside;
    } else if (aside > 0.001) {
      // 選ぶ面と手紙のあいだに収める
      const open = (PANEL + W) / 2;
      cx += (open - cx) * aside;
      radius += (Math.min(radius, (W - PANEL) / 2 - 20) - radius) * land * aside;
    }
    return {
      u,
      land,
      cx,
      cy: y,
      radius,
      cells,
      melt,
    };
  }
  /** 雪に着いた結晶が、少しだけ沈んで落ち着く動き px */
  function bounce(land: number): number {
    const s = (performance.now() - landAt) / 1000;
    return snowy && !still && land > 0.9 && s < 2 ? 24 * Math.exp(-2.9 * s) * Math.sin(7 * s) : 0;
  }
  const NOWHERE: [number, number, number, number] = [-9e3, -9e3, -9e3, -9e3];
  /** いま字のある場所。手紙と、左下の計器 */
  const words = (): Frame["text"] => {
    const y = run - fall.pos;
    return [
      [0, 0, W, 70],
      landed < 0.3 ? [0, H - 220, small ? W : 420, H] : NOWHERE,
      landed > 0.02 && !(snowy && !beside) ? [ink.x, ink.y + y, ink.x + ink.w, H * 2] : NOWHERE,
    ];
  };
  /** 結晶のままでは地上に着かなかったか */
  const lost = (): boolean => fate?.ending === "rain" || fate?.ending === "gone";

  const speedUp = (p: number): number => (p < 0.3 ? (p * p) / 0.6 : p - 0.15) / 0.85;
  const easeOut = (p: number): number => 1 - (1 - speedUp(p)) ** 2.1;
  const easeBoth = (p: number): number => p * p * p * (p * (p * 6 - 15) + 10);

  function frame(now: number) {
    raf = 0;
    if (stage?.busy) {
      raf = requestAnimationFrame(frame);
      return;
    }
    const idle = now - lastInput > 260 && !touching;
    const settling = now - landAt < 2000;
    // 静かに降っているあいだは、描く回数を半分にして電力を抑える
    if (
      idle &&
      !glide &&
      !settling &&
      !auto &&
      Math.abs(fall.v) < 12 &&
      Math.abs(readGlow - (reading === null ? 0 : 1)) < 0.01
    ) {
      if (passedOver < (heavy ? 8 : 1)) {
        passedOver++;
        raf = requestAnimationFrame(frame);
        return;
      }
    }
    const raw = now - last;
    // 1 枚描くのに時間のかかる端末では、さらに間をあけて、操作の反応を守る
    heavy = raw - passedOver * 17 > 45;
    const rested = passedOver > 0;
    passedOver = 0;
    const dt = Math.min(0.05, Math.max(0.001, raw / 1000));
    last = now;
    advance(now, Math.min(0.5, raw / 1000), idle);

    const before = fallPx ? (fall.pos / fallPx) * reach : 0;
    const zone = zoneAt(scrollY + carry);
    // 描くのが遅い端末でも、同じ時間で同じだけ進める
    fall.step(
      Math.min(0.4, Math.max(0.001, raw / 1000)),
      scrollY + carry,
      zone,
      still || phase !== "ready" ? 0 : restSpeed(perMetre),
    );
    const v = view();

    // はじめて着いたときに一度だけ、中心から外へ光を走らせて、部分ごとに触れて読めることを見せる
    if (!demoed && snowy && !still && grown && !choosing && landed > 0.97 && now - landAt > 2800) {
      demoed = true;
      demo = now;
    }
    const shown = (now - demo) / 2600;
    const showing = reading === null && landed > 0.97 && shown < 1;
    // 手本のあいだは、結晶の姿を保ったまま、光だけを走らせる
    const target = reading === null ? (showing ? 0.5 : 0) : 1;
    readGlow += (target - readGlow) * (1 - Math.exp(-dt / (still ? 0.001 : target ? 0.07 : 0.16)));
    if (showing && fate) {
      const born = (fate.top - fate.birth) / span;
      readU = born + (lastWhole() - born) * (0.25 + 0.75 * easeBoth(shown));
    } else if (reading !== null) {
      readU += (reading - readU) * (1 - Math.exp(-dt / (readGlow < 0.2 ? 0.001 : 0.06)));
    }
    const push = choosing && (sheet || W > 900) ? 1 : 0;
    rewound = peak ? Math.min(1, rewound + (still ? 1 : Math.min(0.4, raw / 1000) / 1.1)) : 0;
    peakGlow = easeBoth(rewound);
    aside += (push - aside) * (1 - Math.exp(-dt / (still ? 0.001 : 0.16)));
    // 着いた姿から見せるときは、育ちきるまで待つ。途中の小さな結晶を見せない
    const there0 = empty || (grid !== null && (grown || v.land < 0.5));
    alive += ((there0 ? 1 : 0) - alive) * (1 - Math.exp(-dt / (still ? 0.001 : 0.18)));
    light = [light[0] + (light2[0] - light[0]) * dt * 5, light[1] + (light2[1] - light[1]) * dt * 5];

    altitude = fate ? Math.round(fate.top - v.u * span) : 0;
    if (letter) {
      letter.style.transform = `translateY(${run - fall.pos}px)`;
    }
    drawScale(v);
    if (landed < 0.97 && v.land >= 0.97) {
      landAt = now;
    }
    landed = v.land;
    calmed = landed > 0.5 && (calmed || (landed >= 0.97 && (still || empty || !snowy || now - landAt > 220)));
    const there = fate?.goneAt === null || fate === null || altitude > fate.goneAt + 24;
    if (wasThere && !there && fall.v >= 0) {
      vanished = now;
    }
    wasThere = there;
    if (lost() && !peak && landed >= 0.9) {
      // 消えたところ、雨粒になったところを見せてから、いちばん大きかったときの姿に戻す
      peak = true;
    }
    if (Math.abs(spot.x - v.cx) + Math.abs(spot.y - v.cy) + Math.abs(spot.r - v.radius) > 0.5) {
      spot = { x: v.cx, y: v.cy, r: v.radius };
    }
    calm = !glide && (reading !== null || landed > 0.97 || (idle && !(auto && now - auto.start < 4500)));
    colourText(v);
    draw(v);
    if (bell && fallPx) {
      if (reading !== null) {
        bell.touch(readU);
      } else {
        bell.pass(before, (fall.pos / fallPx) * reach);
      }
    }
    tab(v);

    // 重い端末では解像度を下げて滑らかさを守る
    slow = raw > 26 && raw < 2000 && !rested && !calm ? slow + raw / 26 : Math.max(0, slow - 0.5);
    if (slow > 28 && quality > 0.6) {
      quality = Math.max(0.6, quality * 0.8);
      slow = 0;
    }

    const settled =
      Math.abs(fall.v) < 0.01 &&
      !glide &&
      !settling &&
      alive > 0.995 &&
      !stage?.fading &&
      Math.abs(aside - push) < 0.004 &&
      Math.abs(peakGlow - (peak ? 1 : 0)) < 0.004 &&
      Math.abs(readGlow - target) < 0.004 &&
      grown;
    // 動きを減らす設定では、手を止めれば完全に止まり、描くのもやめる
    // 途中の処理がもう次を頼んでいることがある。重ねて頼むと、描く回数が増えつづける
    if (!raf && (!still || !settled)) {
      raf = requestAnimationFrame(frame);
    }
  }

  /** 手を離しているあいだの動き: 決まった滑り、着地、本物の速さでの落下 */
  function advance(now: number, passed: number, idle: boolean) {
    // スクロールバーや検索で、知らせより先に場所が変わっていたら、人の操作を優先する
    if (Math.abs(scrollY - mine) >= 2) {
      onScroll();
      return;
    }
    if (glide) {
      const p = Math.min(1, (now - glide.start) / glide.ms);
      const to = glide.from + (glide.to - glide.from) * glide.ease(p);
      // 人が触れるまで、ページそのものは動かさない。空も結晶も文も、同じ 1 つの位置から描く
      carry = to - scrollY;
      if (p >= 1) {
        gliding = false;
        glide = null;
      }
      return;
    }
    if (!idle || still || !fate || empty || phase !== "ready" || choosing || !grown) {
      return;
    }
    const y = scrollY + carry;
    if (y > fallPx + 1 && y < fallPx + H - 1) {
      // 落下と着地のあいだで止まったら、向かっていたほうへ静かに着ける
      const to = bound >= 0 ? fallPx + H : fallPx;
      glide = { from: y, to, start: now, ms: 900 + 900 * Math.abs((to - y) / H), ease: easeBoth };
      return;
    }
    if (y < fallPx + 2 && reading === null && !held) {
      // 描くのが遅い端末でも、落ちる速さは変えない
      const since = auto ? (now - auto.start) / 1000 : 0;
      greeting &&= !(auto && since > 1.8);
      const speed = auto ? Math.max(restSpeed(perMetre), autoSpeed(since, auto.rush)) : restSpeed(perMetre);
      const next = Math.min(fallPx + 2, y + speed * passed);
      if (next > fallPx) {
        nudge(next);
      } else {
        carry = next - scrollY;
      }
    }
  }

  // ---- 高さの目盛り ----
  let scale = $state<HTMLElement>();
  /** 数字を付ける高さの間隔 m。となりの数字と 72px は離す */
  const stride = $derived([20, 50, 100, 200, 500].find((m) => m * perMetre >= 72) ?? 500);
  const marks = $derived.by(() => {
    const reachM = H / 2 / perMetre + stride;
    const from = Math.ceil(Math.max(ground, altitude - reachM) / stride);
    const to = Math.floor(Math.min(fate?.top ?? 0, altitude + reachM) / stride);
    return Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => (to - i) * stride);
  });
  function drawScale(v: View) {
    if (!scale || !fate) {
      return;
    }
    const h = fate.top - v.u * span;
    scale.style.setProperty("--y", `${v.cy + h * perMetre}px`);
    scale.style.setProperty("--m", `${perMetre}px`);
    scale.style.setProperty("--gap", `${stride * perMetre}px`);
    scale.style.opacity = String(Math.max(0, 1 - v.land * 6));
    // 結晶の枝が届いている高さの数字は消す
    for (const p of scale.children as HTMLCollectionOf<HTMLElement>) {
      const dy = Number(p.dataset.h) * -perMetre + h * perMetre - 10;
      const wide = Math.sqrt(Math.max(0, (v.radius * 1.06) ** 2 - Math.max(0, Math.abs(dy) - 10) ** 2));
      p.classList.toggle("behind", v.cx + wide > W - 70);
      // 上と下の端では、薄れた数字を残さず、はっきり消す
      const y = v.cy + dy;
      p.classList.toggle("off", y < 100 || y > H - (small ? 336 : 130));
    }
  }

  /** 画面のまわりも、いまの空の色にする */
  let painted = "";
  function colourText(v: View) {
    const u = v.u + (readU - v.u) * readGlow * (1 - v.land);
    // ブラウザの枠と、端まで引いたときに見える下地も、いまの空の色にする
    const now = css(colourAt(shownStrip, u, 0.06));
    if (now !== painted) {
      painted = now;
      document.documentElement.style.background = now;
      for (const m of document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')) {
        m.content = now;
      }
    }
  }

  /** いちばん最後に描いた場面 */
  let shot: Frame | null = null;
  function draw(v: View) {
    if (!stage) {
      if (flat && grid && fate) {
        flat.style.transform = `translate(${v.cx}px, ${v.cy}px) translate(-50%, -50%) scale(${v.radius / 200})`;
        drawFlat(flat, grid, v.cells, lost() && v.land > 0.2 ? null : v.u);
      }
      return;
    }
    // 消えた結晶も、雨粒になった結晶も、その場でいちばん大きかったときの姿に入れ替わる
    const biggest = lastWhole();
    const born = lost() && v.land > 0.16 ? biggest : Math.min(Math.max(v.u, (DZ / span) * 1.6), 1);
    // 触れたら、触れた高さより後にできた部分だけを薄くする。着いたあとは、痩せて消えた枝も戻す
    const until = !fate && farewell ? farewell.now : v.land > 0.5 ? born + (biggest - born) * readGlow : born;
    farewell = fate ? { ...v, now: until } : farewell;
    shot = {
      width: W,
      height: H,
      dpr: Math.min(2, devicePixelRatio || 1) * (calm ? 1 : quality),
      centre: [v.cx, v.cy],
      radius: v.radius,
      cells: v.cells,
      spin: fall.spin,
      // 途中で消えたあとは、地上のほうへ目を移す
      at: lost() ? v.u + (1 - v.u) * v.land : v.u + (readU - v.u) * readGlow * (1 - v.land),
      now: until,
      flow: fall.flow,
      seed: sky ? Math.abs(sky.lat * 7.3 + sky.lon * 3.1 + sky.time / 5400) % 61 : 7,
      streak: Math.min(1.4, Math.abs(fall.v) / 2400),
      sway: fall.sway,
      read: readU,
      reading: readGlow,
      steps: span / 250,
      melt: v.melt,
      warm,
      dawn,
      spark: still ? 0 : (performance.now() - vanished) / 1900,
      ground: snowy ? crest() + run - fall.pos : 9e4,
      sun: [W * 0.76, Math.min(H * 0.27, (72 + ink.y) / 2), empty && ink.y > 170 ? smooth(-7, 2, sun) * clear : 0],
      hill: empty ? 2.05 : reach < 1 ? 1.62 * smooth(0.1, 1, v.land) : 1.42 * smooth(0.55, 1, v.u) + 0.24 * v.land,
      puff: still || !snowy ? 0 : (performance.now() - landAt) / 2400,
      text: words(),
      alive: fate?.ending === "none" ? 0 : alive * lasting(v.land),
      light,
    };
    stage.draw(shot);
  }
  /** 途中で終わる結晶の濃さ。消えるか雨粒が薄れてから、いちばん大きかったときの姿が現れる */
  function lasting(land: number): number {
    if (!lost()) {
      return 1;
    }
    const before = fate?.ending === "gone" ? 1 - land * 7 : 1 - peakGlow / 0.4;
    return Math.max(0, Math.min(1, before), land > 0.16 ? smooth(0.4, 1, peakGlow) : 0);
  }
  /** 雲に隠されていない割合 */
  const clear = $derived(strip ? 1 - 0.85 * (strip.cloud.reduce((a, b) => a + b, 0) / STRIP) : 0);
  /** いちばん最後に凍った氷の時刻。これより下では育っていない */
  function lastIce(): number {
    const until = lost() ? lastWhole() : 1;
    let t = 0;
    for (let i = 0; grid && i < grid.length; i += 4) {
      if (grid[i] <= until && grid[i] > t) {
        t = grid[i];
      }
    }
    return t;
  }
  /** 融けだす、または消えだす直前の時刻 */
  function lastWhole(): number {
    if (!fate) {
      return 1;
    }
    if (fate.meltAt !== null) {
      return (fate.top - fate.meltAt) / span;
    }
    let best = fate.steps[0];
    for (const s of fate.steps) {
      if (s.r > best.r) {
        best = s;
      }
    }
    return (fate.top - best.h) / span;
  }

  // ---- タブ: 題とアイコンも一緒に落ちて育つ ----
  let tabAt = 0;
  function tab(v: Pick<View, "u" | "land" | "cells">, height = altitude) {
    const now = performance.now();
    if (now - tabAt < 1000 || !fate) {
      return;
    }
    tabAt = now;
    const title =
      v.land > 0.5 || phase !== "ready"
        ? heading
        : t("falling.tab", { height: height.toLocaleString(locale), heading });
    if (document.title !== title) {
      document.title = title;
    }
    const step = Math.round(v.cells / 6) + (v.land > 0.5 ? 1000 : 0);
    if (grid && fate.ending !== "none" && step !== tabCells) {
      tabCells = step;
      const face = document.createElement("canvas");
      face.width = 64;
      face.height = 64;
      const pale = matchMedia("(prefers-color-scheme: dark)").matches;
      drawFlat(
        face,
        grid,
        v.cells,
        lost() && v.land > 0.5 ? null : Math.max(v.u, (DZ / span) * 1.6),
        pale ? undefined : [30, 74, 122],
      );
      const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
      if (link) {
        link.type = "image/png";
        link.href = face.toDataURL("image/png");
      }
    }
  }

  // ---- 結晶を育てる ----
  function plant(s: Sky, f: Fate, n: number) {
    const scale = cellsFor(f.size) / Math.max(f.size / 2, 0.03);
    let m = 3;
    maxCells = f.steps.map((x) => (m = Math.max(m, x.r * scale)));
    fullCells = m;
    landedCells = m;
    const bands = new Uint8Array(STRIP * 4);
    for (let i = 0; i < STRIP; i++) {
      const h = f.top - (i / (STRIP - 1)) * (f.top - s.ground);
      const step = stepAt(f, h);
      const melt = step?.melt ?? 0;
      const here = step && step.r > 0 ? smooth(0, 0.5, step.r / Math.max(f.size / 2, 0.05) + 0.3) : 0;
      bands[i * 4] = 255 * here * (1 - melt) * (0.4 + 0.6 * smooth(0, 1.6, f.size));
      bands[i * 4 + 1] = 255 * smooth(0.55, 1, melt);
      bands[i * 4 + 3] = 255;
    }
    stage?.setSky(stripOf(s, f.top), bands, still || carried || scrollY > 4 ? 0 : 900);
    bell?.load(scoreOf(f));

    grown = false;
    full = [];
    grid = null;
    alive = 0;
    reading = null;
    readGlow = 0;
    print = "";
    tabCells = -1;
    clearTimeout(askTimer);
    const id = ++askId;
    if (f.ending === "none") {
      grown = true;
      wake();
      return;
    }
    askTimer = setTimeout(() => {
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
          grown = true;
          carried = undefined;
          landedCells = Math.max(3, extent(data.grid, 1));
          full = fullness(data.grid);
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
      } satisfies Ask);
    }, 90);
    wake();
  }

  /** データが来るまでの空を塗る */
  function paintBare() {
    if (!strip) {
      stage?.setSky(bare, new Uint8Array(STRIP * 4), still ? 0 : 500);
      wake();
    }
  }
  $effect(paintBare);
  let planted = "";
  $effect(() => {
    if (!sky || !fate || code === planted) {
      return;
    }
    planted = code;
    plant(sky, fate, seed);
    const u = keep;
    keep = null;
    if (u !== null) {
      void tick().then(() => jumpTo(u * run));
    }
  });

  $effect(() => {
    void [said, W, H, small, block, beside, snowy];
    settle();
    void document.fonts.ready.then(() => {
      settle();
      wake();
    });
  });

  // ---- はじめの落下 ----
  /** 開いた直後だけ、結晶の枝が出るところまで早送りで見せ、そのまま本物の速さに落ち着く */
  function begin() {
    clearTimeout(introTimer);
    hinting = true;
    greeting = !still;
    if (still) {
      return;
    }
    introTimer = setTimeout(() => {
      if (scrollY > 4 || choosing || document.hidden || phase !== "ready" || !fate) {
        return;
      }
      const peak = Math.max(...fate.steps.map((x) => x.r), 0.01);
      const step = fate.steps.find((x) => x.r >= peak * 0.6);
      const to = step ? Math.min(0.72, (fate.top - step.h) / span / reach) : 0.3;
      auto = { start: performance.now(), rush: (to * fallPx) / 5.2 };
      wake();
    }, 1500);
  }
  function touched() {
    gliding = false;
    clearTimeout(introTimer);
    lastInput = performance.now();
    if (carry > 1) {
      nudge(scrollY + carry);
    }
    glide = null;
    auto = null;
    wake();
  }
  /** 落ちる道のりを早送りして、着いたところまで見せる */
  let gliding = $state(false);
  /** 早送りのあいだに「止める」へ触れたか。触れた時点で止まるので、続く click では字が元に戻っている */
  let stopping = false;
  function finish() {
    auto = null;
    greeting = false;
    hinting = false;
    if (still) {
      jumpTo(run);
      return;
    }
    const from = scrollY + carry;
    glide = { from, to: run, start: performance.now(), ms: 2600 + 6400 * Math.max(0, 1 - from / run), ease: easeBoth };
    gliding = true;
    wake();
  }

  function onScroll() {
    const moved = scrollY - mine;
    if (Math.abs(moved) < 2) {
      return;
    }
    bound = moved;
    // 結晶だけを先に進めていたら、その続きから落ちる
    const lead = carry;
    glide = null;
    carry = 0;
    if (lead > 1) {
      scrollTo({ top: scrollY + lead, behavior: "instant" });
    }
    mine = scrollY;
    hinting = false;
    greeting = false;
    reading = null;
    held = false;
    touched();
  }

  // ---- 空を取り寄せる ----
  let asking = 0;
  /** ended なら、落ちおわったところから見せる */
  function start(ended = false) {
    planted = "";
    hinting = false;
    peak = false;
    rewound = 0;
    peakGlow = 0;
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
    date: string;
    hour: number;
    seed: number;
    u: number;
    skipped: boolean;
    plate?: string;
    full?: number;
  }
  function leave() {
    const u = run ? Math.min(1, (scrollY + carry) / run) : 0;
    const hash = parcel ? `#${origin === "box" ? "k" : "s"}=${code}` : "";
    const back: Return = { hash, place, date, hour: (week?.start ?? 0) + index, seed, u, skipped };
    if (u > 0.99 && grown && !empty) {
      back.plate = plateOf(560).toDataURL("image/webp", 0.85);
      back.full = full.at(-1);
    }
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
  /** exact なら、雪がなくても、本当のいまの空を開く */
  let asked = false;
  /** 見ていた高さへ戻る。もう落ちはじめているので、はじめの文は出さない */
  function resume(back: Return) {
    clearTimeout(introTimer);
    greeting = false;
    hinting = false;
    carried = back.plate;
    carriedFull = back.full;
    jumpTo(back.u * run);
  }
  async function openSky(p: Place, day: string, exact = false, back: Return | null = null) {
    const retry = phase === "failed";
    asked = exact;
    const ask = ++asking;
    sought = false;
    goal = null;
    parcel = null;
    place = p;
    date = day;
    phase = "asking";
    progress = 0;
    week = null;
    seed = 1;
    grid = null;
    grown = false;
    hinting = false;
    jumpTo(0);
    clock = Date.now() / 1000;
    if (location.hash) {
      history.replaceState(null, "", location.pathname);
    }
    let from: number | null = null;
    if (day) {
      const noon = Date.parse(`${day}T00:00:00Z`) / 1000;
      from = Math.ceil(noon / 3600 - offsetOf(p.tz, noon) / 60);
    }
    try {
      const got = await askSky(p, from, (u) => {
        if (ask === asking) {
          progress = u;
        }
      });
      if (ask !== asking) {
        return;
      }
      ({ week, stale } = got);
      const hour = back ? back.hour - got.week.start : -1;
      if (back && hour >= 0 && hour < got.week.hours.length) {
        index = hour;
        seed = back.seed;
        phase = "ready";
        start();
        again = false;
        ({ skipped } = back);
        if (back.u > 0) {
          await tick();
          resume(back);
        }
        return;
      }
      index = day ? firstOf(0, 24) : exact ? nowIndex : firstSnow(got.week);
      skipped = !day && !exact && index !== nowIndex;
      phase = "ready";
      start();
      again = false;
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
  function firstOf(from: number, to: number): number {
    for (let i = from; i < Math.min(to, fates.length); i++) {
      if (worth(fates[i])) {
        return i;
      }
    }
    return Math.min(from, HOURS - 1);
  }
  /** いまの空に雪があればいま。なければ、次に雪の生まれる時刻から始める。 */
  function firstSnow(w: SkyWeek): number {
    const n = Math.min(w.hours.length - 1, Math.max(0, Math.floor(Date.now() / 3600e3) - w.start));
    if (worth(fates[n])) {
      return n;
    }
    // 地上に届く雪を先に探し、なければ途中で消える結晶でもよい
    const reaches = fates.findIndex((f, i) => i > n && worth(f) && (f?.ending === "snow" || f?.ending === "sleet"));
    return reaches >= 0 ? reaches : firstOf(n, w.hours.length);
  }
  function openCode(text: string, from: "link" | "box" | "app" = "link"): boolean {
    const got = unpack(text);
    if (got) {
      origin = from === "link" && box.some((s) => s.code === text) ? "box" : from;
      ++asking;
      parcel = got.sky;
      date = "";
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
  function first() {
    const p = remembered();
    if (p) {
      guessed = false;
      void openSky(p, "");
    } else {
      guess();
    }
  }
  /** 端末の時間帯から推した街へ。見当のつかない時間帯なら、雪ゆかりの地から始める */
  function guess() {
    const p = placeFromClock();
    guessed = p.note === undefined;
    void openSky(p, "");
  }
  /** 「現在地の空を見る」。許されなければ、わけを伝えて、時間帯からの推定へ */
  async function home() {
    const was = asking;
    locating = true;
    try {
      const p = await locatePlace();
      if (was === asking) {
        date = "";
        timed = false;
        choose(p);
      }
    } catch (error) {
      if (was === asking) {
        say(locateTrouble(error));
        guess();
      }
    } finally {
      locating = false;
    }
  }
  /** 日付を選びなおす。届いた空や見本を見ているなら、その場所の別の日へ行く */
  async function openDay(day: string) {
    timed = false;
    const from = parcel;
    const p = from ? await placeOf(from) : place;
    if (p && parcel === from) {
      guessed &&= from === null;
      void openSky(p, day, day === "");
    }
  }
  function choose(p: Place) {
    choosing = false;
    picked = false;
    guessed = false;
    try {
      localStorage.setItem("place", JSON.stringify(p));
    } catch {
      // 覚えられないだけで、落ちることはできる
    }
    const hour = timed && week ? week.start + index : null;
    void openSky(
      p,
      date,
      false,
      hour === null ? null : { hash: "", place: p, date, hour, seed: 1, u: 0, skipped: false },
    );
  }
  /** 時刻を替えるときに引きつぐ、落ちた割合。雪のない空では、その前の値を覚えておく */
  let fallen = 0;
  function openChooser(what: "place" | "time") {
    reading = null;
    aim = what;
    picked = false;
    choosing = true;
  }
  function closeChooser() {
    choosing = false;
    // 落ちる途中で時刻を替えたら、その結晶ができた高さから見せる
    if (picked && !empty && fallen < 0.6) {
      start();
    }
    picked = false;
  }
  function pick(i: number) {
    touched();
    skipped = false;
    if (!empty) {
      fallen = Math.min(1, (scrollY + carry) / Math.max(1, run));
    }
    keep = fallen;
    index = i;
    timed = true;
    picked = true;
  }
  function jump(i: number) {
    seed = 1;
    index = i;
    skipped = false;
    start();
  }
  /** 雪と縁の深い場所のうち、いま結晶が地上まで届いている所。行き先として、名前をボタンに出す */
  let goal = $state.raw<Place | null>(null);
  async function seek() {
    const was = asking;
    seeking = true;
    try {
      for (const p of SNOWLANDS) {
        if (p.name === place?.name) {
          continue;
        }
        // 一か所の失敗で、探すのをやめない
        const got = await askSky(p, null).catch(() => null);
        if (was !== asking) {
          return;
        }
        const levels = got?.week.hours[Math.floor(Date.now() / 3600e3) - got.week.start];
        const f = levels ? fateOf({ levels, ground: p.ground ?? got?.week.ground ?? 0 }) : null;
        if (f?.ending === "snow" && f.size > 0.3) {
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
    if (phase === "ready" && fate && !parcel && nextSnow < 0 && landed > 0.5 && !goal && !sought && !seeking) {
      void seek();
    }
  });
  /** 行き先の名前。どこにも見つからなければ、アプリに入っている、雪の届いた空へ案内する */
  const goalName = $derived(goal?.name ?? samples[2]?.sky.name ?? "");
  function visit() {
    if (goal) {
      guessed = false;
      void openSky(goal, "");
    } else {
      openCode(pack(samples[2]), "app");
    }
  }
  function another() {
    seed = (seed % 60_000) + 1;
    start();
  }

  // ---- 読む ----
  /** 画面の点に凍っている氷の時刻。氷でなければ null */
  function frozen(x: number, y: number): number | null {
    if (!fate || !grid || !grown) {
      return null;
    }
    const v = view();
    const s = v.cells / v.radius;
    const dx = (x - v.cx) * s;
    const dy = (v.cy - y) * s;
    const turn = fall.spin;
    const c = Math.cos(turn);
    const n = Math.sin(turn);
    const at = frozenAt(grid, c * dx + n * dy, -n * dx + c * dy);
    const hidden = v.land < 0.5 ? at !== null && at > v.u : lost() && !peak;
    return hidden || v.melt > 0.4 ? null : at;
  }
  /** 枝のすき間に触れたときは、指の届く近さの枝を選ぶ */
  function nearest(x: number, y: number): number | null {
    for (const r of [0, 7, 14, 20]) {
      for (let i = 0; i < (r ? 12 : 1); i++) {
        const at = frozen(x + r * Math.cos(i * 0.5236), y + r * Math.sin(i * 0.5236));
        if (at !== null) {
          return at;
        }
      }
    }
    return null;
  }
  let pointer = { x: -1, y: -1 };
  /** 指しただけで読めるのは、着いてから。落ちる途中で止めたいときは、押す */
  function hover(e: PointerEvent) {
    // スクロールで画面のほうが動いたときの知らせは、手の動きではない
    const same = e.clientX === pointer.x && e.clientY === pointer.y;
    pointer = { x: e.clientX, y: e.clientY };
    if (!same && (e.pointerType === "mouse" ? landed > 0.9 || e.buttons > 0 : held)) {
      readAt(e);
    }
  }
  function readAt(e: PointerEvent) {
    const at = nearest(e.clientX, e.clientY);
    if (at === null) {
      reading = null;
      held = false;
      wake();
      return;
    }
    held = true;
    touchedAt = { x: e.clientX, y: e.clientY };
    // まん中のごく小さな所に触れたときも、輪郭が見える大きさまで広げて示す
    const least = maxCells.findIndex((c) => c >= view().cells * 0.13);
    const h = fate && least >= 0 ? fate.steps[least].h : null;
    reading = fate && h !== null ? Math.max(at, Math.min((fate.top - h) / span, view().u)) : at;
    wake();
  }
  function release(e: PointerEvent) {
    held = false;
    // 指で触れた所は、ほかの所に触れるか、スクロールするまで残す
    if (e.pointerType === "mouse") {
      reading = null;
    }
    wake();
  }
  function readKey(e: KeyboardEvent) {
    const move = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 }[e.key];
    if (move === undefined || !fate) {
      if (e.key === "Escape") {
        reading = null;
      }
      return;
    }
    e.preventDefault();
    e.stopPropagation();
    held = true;
    touchedAt = null;
    const born = (fate.top - fate.birth) / span;
    const top = landed > 0.5 ? lastIce() : Math.min(fall.pos / fallPx, 1) * reach;
    const from = reading ?? (move > 0 ? born : top);
    let to = from;
    do {
      to += (move * 100) / span;
      // 伸びていない高さは飛ばす
    } while (to > born && to < top && !growsAt(fate, fate.top - to * span));
    reading = Math.min(top, Math.max(born, to));
    wake();
  }

  // ---- 残す・送る ----
  function say(text: string, undo?: () => void) {
    clearTimeout(toastTimer);
    toast = { text, undo };
    toastTimer = setTimeout(() => (toast = null), undo ? 8000 : 4200);
  }
  const plateOf = (size: number, spin?: number): HTMLCanvasElement => {
    const f = {
      melt: fate?.ending === "sleet" ? WET : 0,
      cells: lost() ? fullCells : landedCells,
      now: lost() ? lastWhole() : 1,
      steps: span / 250,
    };
    if (stage) {
      return stage.plate(f, size, spin);
    }
    const c = document.createElement("canvas");
    c.width = size;
    c.height = size;
    if (grid) {
      drawFlat(c, grid, f.cells * 1.12, f.now);
    }
    return c;
  };
  async function keepIt() {
    if (!sky || !fate || !grid || !grown) {
      return;
    }
    const old = box.find((s) => s.code === code);
    if (old) {
      await letOut(old);
      return;
    }
    peak = true;
    const plate = plateOf(560);
    const item: Specimen = {
      id: crypto.randomUUID?.() ?? `${Date.now()}`,
      code,
      name: sky.name,
      plate: plate.toDataURL("image/webp", 0.9),
      size: fate.size,
      full: full.at(-1),
      saved: Date.now(),
    };
    try {
      await specimens.put(item);
    } catch {
      say(t("notice.saveFailed"));
      return;
    }
    fly();
    box = [item, ...box];
    // 目には、写しが標本箱へ入っていくのが見える。耳には、これで伝える
    clearTimeout(speakTimer);
    spoken = t("notice.saved");
  }
  /** 結晶の写しが、標本箱の字へ吸い込まれる */
  function fly() {
    const goal = boxLink?.getBoundingClientRect();
    if (still || !goal) {
      return;
    }
    const v = view();
    // 画面の結晶と同じ大きさ、同じ向きの写しを重ねるので、二枚には見えない
    const size = v.radius * 2.32;
    const plate = plateOf(560, fall.spin);
    plate.className = "flight";
    plate.style.cssText = `left:${v.cx - size / 2}px;top:${v.cy - size / 2}px;width:${size}px;height:${size}px`;
    plate.setAttribute("aria-hidden", "true");
    (document.body as ParentNode).append(plate);
    const dx = goal.left + goal.width / 2 - v.cx;
    const dy = goal.top + goal.height / 2 - v.cy;
    const move = plate.animate(
      [
        { transform: "none", opacity: 1 },
        { transform: `translate(${dx * 0.62}px, ${dy * 0.8}px) scale(.22)`, opacity: 1, offset: 0.7 },
        { transform: `translate(${dx}px, ${dy}px) scale(.03)`, opacity: 0 },
      ],
      { duration: 820, easing: "cubic-bezier(.5,0,.2,1)" },
    );
    move.addEventListener("finish", () => plate.remove());
    move.addEventListener("cancel", () => plate.remove());
  }
  /** いま消したばかりで、まだ元に戻せる結晶 */
  let removed = $state.raw<Specimen | null>(null);
  let removedTimer: ReturnType<typeof setTimeout> | undefined;
  const undoable = $derived(removed !== null && removed.code === code);
  async function putBack(s: Specimen) {
    removed = null;
    try {
      await specimens.put(s);
      box = [...box, s].toSorted((a, b) => b.saved - a.saved);
    } catch {
      say(t("notice.saveFailed"));
    }
  }
  async function letOut(s: Specimen) {
    try {
      await specimens.remove(s.id);
    } catch {
      say(t("notice.removeFailed"));
      return;
    }
    box = box.filter((x) => x.id !== s.id);
    // 消したことと取り消しは、押したボタンのある所で伝える
    removed = s;
    clearTimeout(removedTimer);
    removedTimer = setTimeout(() => (removed = null), 8000);
    clearTimeout(speakTimer);
    spoken = t("notice.removed");
  }
  /** 共有する絵。いま見ている空と雪に、結晶を置きなおして描く */
  async function cardOf(): Promise<File | null> {
    if (!stage || !shot) {
      return null;
    }
    const { width, height } = CARD;
    const r = 196;
    const y = 238;
    const scene = stage.scene({
      ...shot,
      ...CARD,
      centre: [width / 2, y],
      radius: r,
      ground: snowy ? y + r * 0.7 : 9e4,
      text: [snowy ? NOWHERE : [0, 470, width, height], NOWHERE, NOWHERE],
      sun: [0, 0, 0],
      puff: 0,
      spark: 0,
      reading: 0,
      alive: 1,
    });
    draw(view());
    const { lit, shade } = shownStrip.snow;
    const ink = snowy ? inkOn(luminance(shade) * 0.75 + luminance(lit) * 0.25) : PALE;
    return postcard(scene, ink, heading, at ? fullMomentWord(at) : "", (said?.body ?? []).slice(0, 2));
  }
  async function send() {
    if (!code) {
      return;
    }
    const url = `${location.origin}${import.meta.env.BASE_URL}#s=${code}`;
    const title = t("share.title", { heading, moment: at ? fullMomentWord(at) : "" });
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
      await navigator.clipboard.writeText(url);
      tellCopied();
    } catch {
      if (copyOld(url)) {
        tellCopied();
        return;
      }
      clearTimeout(toastTimer);
      toast = { text: t("notice.copyByHand"), link: url };
    }
  }
  /** コピーできたことは、押したボタンの字で伝える */
  function tellCopied() {
    copied = true;
    // 目には、押したボタンの字で分かる
    clearTimeout(speakTimer);
    spoken = t("notice.copied");
    clearTimeout(copiedTimer);
    copiedTimer = setTimeout(() => (copied = false), 4000);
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
    const reduce = matchMedia("(prefers-reduced-motion: reduce)");
    const adapt = () => {
      still = reduce.matches;
      glide = null;
      wake();
    };
    adapt();
    try {
      stage = makeStage(canvas);
    } catch {
      stage = null;
    }
    noGl = stage === null;
    paintBare();
    // 地名に出てくる字のための書体。宣言だけで大きいので、最初の表示を待たせない
    void import("./faces.ts").catch(() => undefined);

    const measure = () => {
      const old = run;
      const u = old > 0 ? (scrollY + carry) / old : 0;
      const r = canvas.getBoundingClientRect();
      const changed = Math.abs(r.height - H) > 1 || Math.abs(r.width - W) > 1;
      W = Math.max(1, r.width);
      H = Math.max(1, r.height);
      small = matchMedia("(max-width: 767px) and (orientation: portrait)").matches;
      const tall = matchMedia("(orientation: portrait)").matches;
      sheet = tall && W < 768 ? 0.62 : tall && W <= 900 ? 0.56 : 0;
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
      } else {
        clock = Date.now() / 1000;
        // 見ていないあいだも、雪は落ちていた
        if (falling() && hiddenAt) {
          jumpTo(Math.min(fallPx, scrollY + carry + ((Date.now() - hiddenAt) / 1000) * restSpeed(perMetre)));
        }
        hiddenAt = 0;
        wake();
      }
    };
    const falling = () =>
      phase === "ready" && !still && !choosing && grown && scrollY + carry > 0 && scrollY + carry < fallPx;
    const away = setInterval(() => {
      if (!document.hidden || !fate || !falling()) {
        return;
      }
      const u =
        Math.min(1, (scrollY + carry + ((Date.now() - hiddenAt) / 1000) * restSpeed(perMetre)) / fallPx) * reach;
      const h = fate.top - u * span;
      tab({ u, land: 0, cells: cellsAt(h) }, Math.round(h));
    }, 1000);
    // 開いたまま時がたっても、「いま」「きょう」を古くしない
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
      stage = makeStage(canvas);
      paintBare();
      if (sky && fate) {
        plant(sky, fate, seed);
      }
    };
    /** 指した側から光が差す。結晶の面が、手の動きにつれてきらめく */
    const onMove = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") {
        return;
      }
      const v = view();
      const dx = (e.clientX - v.cx) / Math.max(W, H);
      const dy = (v.cy - e.clientY) / Math.max(W, H);
      const l = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, l * 3);
      light2 = [-0.5 * (1 - k) + (dx / l) * 0.88 * k, 0.72 * (1 - k) + (dy / l) * 0.88 * k];
    };
    const finger = (down: boolean) => () => {
      touching = down;
      touched();
    };
    const [down, up] = [finger(true), finger(false)];
    const onPrint = () => {
      if (stage && grid && fate) {
        const f = { cells: lost() ? fullCells : landedCells, now: lost() ? lastWhole() : 1, steps: span / 250 };
        print = stage.rings(f, 1000).toDataURL("image/png");
      }
    };
    canvas.addEventListener("webglcontextlost", onLost);
    canvas.addEventListener("webglcontextrestored", onBack);
    addEventListener("scroll", onScroll, { passive: true });
    addEventListener("wheel", touched, { passive: true });
    addEventListener("touchstart", down, { passive: true });
    addEventListener("touchend", up, { passive: true });
    addEventListener("touchcancel", up, { passive: true });
    addEventListener("pointermove", onMove, { passive: true });
    addEventListener("hashchange", onHash);
    addEventListener("beforeprint", onPrint);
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
    // 標本箱から「戻る」で帰ってきたときも、数を合わせる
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
    if (!m && back) {
      const code = back.hash.slice(3);
      if (code && openCode(code, back.hash[1] === "k" ? "box" : "link")) {
        history.replaceState(null, "", `${location.pathname}${back.hash}`);
        void tick().then(() => resume(back));
      } else if (back.place) {
        guessed = false;
        void openSky(back.place, back.date, true, back);
      } else {
        first();
      }
    } else if (!m) {
      first();
    } else if (!openCode(m[2], m[1] === "k" ? "box" : "link")) {
      first();
      say(t("notice.brokenLinkAtOpen"));
    }
    if (import.meta.env.PROD && "serviceWorker" in navigator) {
      void shelter();
    }

    return () => {
      cancelAnimationFrame(raf);
      clearInterval(away);
      clearInterval(ticking);
      watcher.disconnect();
      worker?.terminate();
      bell?.close();
      stage?.destroy();
      canvas.removeEventListener("webglcontextlost", onLost);
      canvas.removeEventListener("webglcontextrestored", onBack);
      removeEventListener("scroll", onScroll);
      removeEventListener("wheel", touched);
      removeEventListener("touchstart", down);
      removeEventListener("touchend", up);
      removeEventListener("touchcancel", up);
      removeEventListener("pointermove", onMove);
      removeEventListener("hashchange", onHash);
      removeEventListener("beforeprint", onPrint);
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
      spoken = text && air ? t("falling.spoken", { height: metres(altitude), temp: degrees(air.t), layer: text }) : "";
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

  const mixed = (c: Rgb, to: number, k: number): Rgb => [
    c[0] + (to - c[0]) * k,
    c[1] + (to - c[1]) * k,
    c[2] + (to - c[2]) * k,
  ];
  /** 選ぶ面の地色も、この空の色から作る */
  const panel = $derived({ bg: css(mixed(colourAt(shownStrip, 0.3), 0.012, 0.62)), ink: PALE });
  const iso = (d: number) => new Date(d).toISOString().slice(0, 10);
</script>

<svelte:window
  onkeydown={(e) => {
    if (!["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) touched();
  }}
/>

<main
  class={{
    sky: true,
    leaving: landed > 0.14,
    arrived: calmed,
    landed: landed > 0.55,
    choosing: choosing && sheet > 0,
    waiting: landed > 0.5 && !grown && !proxy,
    bright: inkLetter !== PALE && inkLetter !== "#ffffff",
  }}
  style:--ink={PALE}
  style:--ink-letter={inkLetter}
  style:--panel={panel.bg}
  style:--panel-ink={panel.ink}
  style:--veil={css(colourAt(strip ?? bare, 0.5))}
>
  <canvas
    bind:this={canvas}
    class="view"
    aria-hidden="true"
    onpointermove={hover}
    onpointerdown={readAt}
    onpointerup={release}
    onpointercancel={release}
    onpointerleave={release}
  ></canvas>
  {#if reading !== null && readHeight !== null}
    {#if touchedAt}
      <svg class="lead" aria-hidden="true">
        <line x1={touchedAt.x} y1={touchedAt.y} x2={tagAt.x - 34} y2={tagAt.y + 28} />
        <circle cx={touchedAt.x} cy={touchedAt.y} r="4" />
      </svg>
    {/if}
    <p class="tag" aria-hidden="true" style:top="{tagAt.y}px" style:left="{tagAt.x}px">
      {round(readHeight).toLocaleString(locale)}{t("meter.unit")}
    </p>
  {/if}
  {#if noGl}
    <div class="view plain" aria-hidden="true"><canvas bind:this={flat} width="400" height="400"></canvas></div>
  {/if}

  {#if proxy && landed > 0.5}
    <img
      class="proxy"
      src={proxy}
      alt=""
      out:fade={{ duration: 250 }}
      style:left="{spot.x}px"
      style:top="{spot.y}px"
      style:width="{spot.r * 2.32}px"
    />
  {/if}

  <header>
    <button
      class="where"
      onclick={() => openChooser("place")}
      aria-haspopup="dialog"
      aria-label={t("header.headingLabel", { heading })}
    >
      <h1 class={{ long: heading.length > 7 }}>{heading}{@render down()}</h1>
    </button>
    <p class="moment">
      {#if moment}
        <button
          class="time"
          onclick={() => openChooser("time")}
          aria-haspopup="dialog"
          aria-label={t("header.momentLabel", { moment })}
        >
          {moment}{@render down()}
        </button>
      {/if}
      {#if status}<span class="status">{status}</span>{/if}
    </p>
    <nav>
      <button
        class="icon"
        aria-pressed={sound}
        aria-label={t(sound ? "tools.soundOff" : "tools.soundOn")}
        title={t(sound ? "tools.soundOff" : "tools.soundOn")}
        onclick={() => void toggleSound()}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M4 9.6v4.8h3.4l4.6 4V5.6l-4.6 4z" />
          {#if sound}
            <path d="M15.4 9.2a4 4 0 0 1 0 5.6M18 6.6a7.7 7.7 0 0 1 0 10.8" />
          {:else}
            <path d="m15.6 9 6 6M21.6 9l-6 6" />
          {/if}
        </svg>
      </button>
      <a href="{import.meta.env.BASE_URL}box" bind:this={boxLink} onclick={leave}>
        {box.length ? t("tools.boxWithCount", { count: box.length }) : t("tools.box")}
      </a>
    </nav>
  </header>

  {#if phase === "asking"}
    <div class="wait" role="status">
      <i style:--p={progress}></i>
      <p>{t("loading.message")}</p>
    </div>
  {:else if phase === "failed"}
    <div class="failed" role="alert">
      <h2>{soft(t(again ? "failed.again" : "failed.title"))}</h2>
      <p>{t("failed.body")}</p>
      <button class="capsule main" onclick={() => place && void openSky(place, date, asked)}>
        {t("failed.retry")}
      </button>
      {@render shelf()}
    </div>
  {:else if fate && air && !empty}
    <!-- 高さの目盛り。スクロールと同じだけ動くので、どれだけ落ちたかが目で分かる -->
    <div class="scale" bind:this={scale} aria-hidden="true">
      {#each marks as m (m)}
        <p style:--h={m} data-h={m}><span>{m.toLocaleString(locale)}{t("meter.unit")}</span></p>
      {/each}
    </div>
    <!-- 計器: いまの高さ。触れているあいだは、触れた氷が凍った高さ -->
    <div class="gauge" style:transition={carried ? "none" : undefined}>
      <p class="label">{t("meter.label")}</p>
      <p class="number">
        <b>{altitude.toLocaleString(locale)}</b><span>
          {t("meter.unit")}
        </span>
      </p>
      <p class="air">
        {here ? t("meter.air", { temp: signed(here.t, 1), humidity: Math.round(here.rh) }) : ""}
      </p>
      <button
        class="capsule skip"
        onpointerdown={() => (stopping = gliding)}
        onkeydown={() => (stopping = gliding)}
        onclick={() => (stopping || gliding ? touched() : finish())}
        disabled={!grown}
        tabindex={landed > 0.04 ? -1 : 0}
      >
        {t(gliding ? "falling.stop" : "falling.finish")}<svg
          class={["go", { off: gliding }]}
          viewBox="0 0 12 12"
          aria-hidden="true"
        >
          <path d="m2.5 2 3.5 3.5L9.5 2M2.5 6.5 6 10l3.5-3.5" />
        </svg>
      </button>
      <p class="layer">{soft(reading !== null ? readWords : intro ? opening : layer)}</p>
      {#if hinting && !choosing}
        <p class="left hint">
          <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M4 9l4 4 4-4" /></svg>{t("falling.hint")}
        </p>
      {:else}
        <p class="left">
          {arriving
            ? t("falling.remaining", {
                distance: Math.max(0, altitude - ground).toLocaleString(locale),
                duration: remaining,
              })
            : ""}
        </p>
      {/if}
    </div>
  {/if}

  {#if readable}
    <!-- 結晶そのものが、高さをさかのぼるつまみになる -->
    <div
      class="handle"
      role="slider"
      tabindex="0"
      aria-label={t("reading.label")}
      aria-orientation="vertical"
      aria-valuemin={Math.round(ground)}
      aria-valuemax={fate?.birth ?? 0}
      aria-valuenow={Math.round(shownHeight)}
      aria-valuetext={heightWords}
      style:left="{spot.x}px"
      style:top="{spot.y}px"
      style:width="{Math.max(24, spot.r) * 2.1}px"
      onkeydown={readKey}
      onblur={() => {
        held = false;
        reading = null;
        wake();
      }}
    ></div>
  {/if}
  <p class="sr" aria-live="polite">{spoken}</p>

  <!-- 落ちる道のり。ふつうのスクロールが、そのまま高度になる -->
  <div class="fall" style:height="calc({run}px + 100lvh)"></div>
  {#if fate}
    <section
      class="letter"
      aria-label={t("letter.label")}
      bind:this={letter}
      onfocusin={() => landed < 0.5 && !glide && finish()}
    >
      <div class="card" bind:this={block}>
        {#if said}
          <h2>{soft(said.title)}</h2>
          {#each said.body as line (line)}<p>{soft(line)}</p>{/each}
          {#if empty && !parcel && nextSnow < 0}<p>{soft(t("letter.noNext"))}</p>{/if}
        {/if}
        {#if fate.ending !== "none"}
          {#if lost()}<p class={{ record: true, soon: !peak }}>{soft(t("letter.peak"))}</p>{/if}
          <p class={{ touch: true, record: lost(), soon: lost() && !peak }}>{soft(readWords)}</p>
          <div class="acts">
            <button
              class={["capsule", { main: !kept }]}
              aria-pressed={kept}
              disabled={!grown || (lost() && landed > 0.5 && !peak)}
              onclick={() => void (undoable && removed ? putBack(removed) : keepIt())}
            >
              {#if kept && origin !== "box"}
                <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m6 12.5 4 4 8-9" /></svg>
              {/if}
              {t(undoable ? "notice.undo" : !kept ? "tools.keep" : origin === "box" ? "tools.remove" : "tools.kept")}
            </button>
            <button class="capsule" onclick={() => void send()}>
              <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d={copied ? "m6 12.5 4 4 8-9" : "M12 14.5V4M8.4 7.4 12 3.8l3.6 3.6M7 10.5H5.5v9h13v-9H17"} />
              </svg>
              {t(copied ? "tools.copied" : "tools.send")}
            </button>
          </div>
        {/if}
        <div class={["onward", { empty }]}>
          {#if parcel}
            <button disabled={locating} onclick={() => void home()}>
              <b>{t(locating ? "places.locating" : "letter.home")}</b>{@render go()}
            </button>
          {:else}
            {#if upcoming >= 0}
              <button class={{ capsule: empty, main: empty }} onclick={() => jump(upcoming)}>
                <b>
                  {following
                    ? t("letter.laterSnow", { hours: upcoming - index })
                    : t(nextSnow < 0 ? "letter.nextCrystal" : "letter.nextSnow")}
                </b>{@render go()}
                <span>{nextTime}</span>
              </button>
            {/if}
            {#if (empty || nextSnow < 0) && !goal && !sought}
              <p class="seeking" role="status">{soft(t("letter.seeking"))}</p>
            {:else if empty || nextSnow < 0}
              <button class={{ capsule: empty && upcoming < 0, main: empty && upcoming < 0 }} onclick={visit}>
                <b>
                  {empty && upcoming < 0 ? t("letter.seek", { place: goalName }) : t("letter.elsewhere")}
                </b>{@render go()}
                {#if !(empty && upcoming < 0)}
                  <span>{t("letter.seekNote", { place: goalName })}</span>
                {/if}
              </button>
            {/if}
          {/if}
          {#if !empty}
            <button onclick={another}>
              <b>{t("letter.another")}</b>{@render go()}
              <span>{t("letter.anotherNote")}</span>
            </button>
          {/if}
        </div>
        {#if empty}
          <h3>{t("letter.samples")}</h3>
          {@render shelf()}
        {/if}
      </div>
      {#if print}
        <figure class="paper">
          <img src={print} alt="" width="1000" height="1000" />
          <figcaption>{heading}　{at ? fullMomentWord(at) : ""}　{ending(fate.ending)}</figcaption>
        </figure>
      {/if}
    </section>
  {/if}
</main>

{#snippet shelf()}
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
{/snippet}
{#snippet down()}
  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m2.5 4.5 3.5 3.5 3.5-3.5" /></svg>
{/snippet}
{#snippet go()}
  <svg viewBox="0 0 12 12" aria-hidden="true"><path d="m4.5 2.5 3.5 3.5-3.5 3.5" /></svg>
{/snippet}

{#if !choosing}<Toast note={toast} onclose={() => (toast = null)} />{/if}

<Chooser
  open={choosing}
  {aim}
  place={parcel ? null : place}
  {date}
  shown={sky ? iso((sky.time + sky.offset * 60) * 1000) : ""}
  min="2024-01-01"
  max={clock ? iso((clock + (parcel?.offset ?? offsetOf(place?.tz ?? "UTC", clock)) * 60) * 1000) : "2030-01-01"}
  {fates}
  start={week && !parcel ? week.start : null}
  offset={sky?.offset ?? 0}
  now={nowIndex}
  {index}
  {panel}
  onhour={pick}
  onplace={choose}
  ondate={(d) => {
    choosing = false;
    void openDay(d);
  }}
  onclose={closeChooser}
/>
