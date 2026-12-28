<script lang="ts">
  import type { Fate } from "../core/fate.ts";
  import { css, hourColour } from "../core/strip.ts";
  import { ending } from "../core/letter.ts";
  import { dateWord, hourWord, local, plainYear, yearWord } from "./time.ts";
  import { soft, t } from "../text/index.ts";

  interface Props {
    fates: Array<Fate | null>;
    start: number;
    offset: number;
    lat: number;
    lon: number;
    now: number;
    index: number;
    onpick: (i: number) => void;
  }
  let { fates, start, offset, lat, lon, now, index, onpick }: Props = $props();

  const at = (i: number) => local((start + i) * 3600, offset);
  interface Day {
    from: number;
    count: number;
    date: number;
    week: string;
  }
  /** この場所の時計で、日ごとに分ける */
  const days = $derived.by(() => {
    const out: Array<Day> = [];
    for (let i = 0; i < fates.length; i++) {
      const l = at(i);
      const last = out.at(-1);
      if (last?.date === l.day) {
        last.count++;
      } else {
        out.push({ from: i, count: 1, date: l.day, week: l.week });
      }
    }
    return out;
  });
  const day = $derived(days.findLast((d) => d.from <= index) ?? days[0] ?? { from: 0, count: 0, date: 0, week: "" });
  /** 選んだ日の、いちばん左の時刻。データが途中から始まる日も、0 時の位置を左の端にする */
  const zero = $derived(day.from - at(day.from).hour);
  const hours = Array.from({ length: 24 }, (_, i) => i);
  /** 夜と昼が、そのまま帯の色になる */
  const sky = $derived(
    `linear-gradient(90deg,${hours.map((i) => css(hourColour((start + zero + i) * 3600, lat, lon))).join(",")})`,
  );
  /** 地上まで届く雪の大きさを、1 時間ずつの柱にする */
  const heap = (from: number, to: number, base: number, keep: (f: Fate) => boolean) =>
    Array.from({ length: to - from }, (_, k) => {
      const f = fates[from + k];
      return f && keep(f) ? `M${k - 0.02} ${base}V${(base * (1 - tall(f))).toFixed(1)}H${k + 1.02}V${base}z` : "";
    }).join("");
  const isSnow = (f: Fate) => f.ending === "snow";
  const isLost = (f: Fate) => f.ending === "gone" || f.ending === "rain";
  const isSleet = (f: Fate) => f.ending === "sleet";
  const tall = (f: Fate) => 0.14 + Math.min(1, f.size / 3.6) * 0.72;
  const sleet = $derived(fates.some((f) => f !== null && isSleet(f)));
  const snow = $derived(fates.some((f) => f !== null && isSnow(f)));
  const lost = $derived(fates.some((f) => f !== null && isLost(f)));
  /** データの無い時間帯。帯の左と右の端に、選べない所として示す */
  const missing = $derived(
    [
      { from: 0, to: day.from - zero },
      { from: day.from + day.count - zero, to: 24 },
    ].filter((m) => m.to > m.from && day.count > 0),
  );
  const inside = (i: number) => Math.min(fates.length - 1, Math.max(0, i));
  let row: HTMLDivElement;
  /** 選んだ日が、横に送った先に隠れないようにする */
  $effect(() => {
    const on = day && row.querySelector<HTMLElement>("[aria-current]");
    if (on) {
      row.scrollLeft = on.offsetLeft - row.offsetLeft - (row.clientWidth - on.offsetWidth) / 2;
    }
  });
  /** 日を替えても、時刻は変えない */
  function toDay(d: Day) {
    const same = d.from + at(index).hour - at(d.from).hour;
    onpick(inside(Math.max(d.from, Math.min(d.from + d.count - 1, same))));
  }
  /** その日にできる結晶の種類。地上に届くものを先に選ぶ */
  function best(d: Day): string {
    const all = fates.slice(d.from, d.from + d.count).filter((f) => f !== null);
    for (const [kind, test] of [
      ["snow", isSnow],
      ["wet", isSleet],
      ["lost", isLost],
    ] as const) {
      if (all.some(test)) {
        return kind;
      }
    }
    return "none";
  }
  const said = $derived.by(() => {
    const f = fates[index];
    const l = at(index);
    // now は時刻ではなく、この一週間の何番目がいまか
    const date = `${plainYear(l, at(now).year) ? "" : yearWord(l)}${dateWord(l)}`;
    return {
      moment: t("date.momentWithWeekday", {
        date,
        weekday: l.week,
        hour: hourWord(l),
      }),
      ending: f ? ending(f.ending) : t("status.noRecord"),
      spoken: t("calendar.value", {
        date,
        hour: hourWord(l),
        ending: f ? ending(f.ending) : t("calendar.noRecord"),
      }),
    };
  });
</script>

<div class="week">
  <div class="days" bind:this={row} role="group" aria-label={t("calendar.days")}>
    {#each days as d (d.from)}
      {#if d.count > 5}
        <button aria-current={d === day ? "date" : undefined} onclick={() => toDay(d)}>
          <small>{d.week}</small>
          <b>{d.date}</b><span class="sr">{t("calendar.day")}</span>
          <i class={best(d)}></i>
        </button>
      {/if}
    {/each}
  </div>
  <div class="hour">
    <button aria-label={t("calendar.earlier")} disabled={index <= 0} onclick={() => onpick(index - 1)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>
    </button>
    <p><b>{said.moment}</b><span>{said.ending}</span></p>
    <button aria-label={t("calendar.later")} disabled={index >= fates.length - 1} onclick={() => onpick(index + 1)}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
    </button>
  </div>
  <div class="strip" style:background={sky}>
    <svg viewBox="0 0 24 56" preserveAspectRatio="none" aria-hidden="true">
      <path d={heap(zero, zero + 24, 56, isSnow)} />
      <path d={heap(zero, zero + 24, 56, isSleet)} class="wet" />
      <path d={heap(zero, zero + 24, 56, isLost)} class="lost" />
    </svg>
    {#each missing as m (m.from)}
      <i class="missing" style:left="{(m.from / 24) * 100}%" style:width="{((m.to - m.from) / 24) * 100}%"></i>
    {/each}
    <i class="here" style:left="{((index - zero + 0.5) / 24) * 100}%"></i>
    <input
      type="range"
      min="0"
      max="23"
      step="1"
      value={index - zero}
      aria-label={t("calendar.label")}
      aria-valuetext={said.spoken}
      oninput={(e) => onpick(inside(zero + Number(e.currentTarget.value)))}
    />
  </div>
  <div class="ticks" aria-hidden="true">
    {#each [0, 6, 12, 18] as h (h)}
      <span style:left="{((h + 0.5) / 24) * 100}%">{t("calendar.tick", { hour: h })}</span>
    {/each}
  </div>
  <p class="key">
    {#if snow || sleet || lost}
      <span class="kinds">
        {#if snow}
          <span><i></i>{t("calendar.snowKey")}</span>
        {/if}
        {#if sleet}
          <span><i class="wet"></i>{t("calendar.sleetKey")}</span>
        {/if}
        {#if lost}
          <span><i class="lost"></i>{t("calendar.lostKey")}</span>
        {/if}
        <span><i class="noon"></i>{t("calendar.dayKey")}</span>
      </span>
      {soft(t("calendar.key"))}
    {:else}
      {soft(t("calendar.noSnow"))}
    {/if}
  </p>
</div>

<style>
  .week {
    margin-top: -14px;
  }
  .hour {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: 20px -10px 14px;
  }
  .hour p {
    margin: 0;
    white-space: nowrap;
    display: grid;
    text-align: center;
    font-size: 16px;
    font-weight: 500;
    line-height: 1.5;
    font-variant-numeric: tabular-nums;
  }
  .hour b {
    font-size: 17px;
    font-weight: 500;
  }
  .hour button {
    width: 48px;
    height: 48px;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }
  .hour button:hover {
    background: color-mix(in srgb, var(--panel-ink) 7%, transparent);
  }
  .hour svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  .strip {
    position: relative;
    height: 56px;
    border-radius: 6px;
  }
  .strip svg {
    position: absolute;
    inset: 0;
    width: 100%;
    height: 100%;
    fill: #fff;
  }
  i {
    position: absolute;
    pointer-events: none;
  }
  /* 地色で抜いて、帯がそこには無いことを見せる */
  .missing {
    top: 0;
    bottom: 0;
    background: var(--panel);
    border-bottom: 1px dashed color-mix(in srgb, var(--panel-ink) 40%, transparent);
  }
  .here {
    top: 0;
    bottom: 0;
    width: 3px;
    margin-left: -1.5px;
    border-radius: 1.5px;
    background: var(--panel-ink);
    box-shadow: 0 0 0 2px var(--panel);
  }
  /* 指でつまんで動かせる */
  .here::after {
    content: "";
    position: absolute;
    left: 50%;
    bottom: -13px;
    width: 22px;
    height: 22px;
    translate: -50% 0;
    border-radius: 50%;
    background: var(--panel-ink);
    box-shadow: 0 0 0 2px var(--panel);
  }
  .key {
    font-weight: 500;
    margin: 14px 0 0;
    font-size: 15px;
    line-height: 1.7;
    word-break: keep-all;
  }
  .key .kinds {
    display: flex;
    flex-wrap: wrap;
    gap: 0 14px;
  }
  .key span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .key i {
    position: static;
    width: 6px;
    height: 14px;
    background: #fff;
  }
  .key .wet {
    background: #7fb4ea;
  }
  path.wet {
    fill: #7fb4ea;
  }
  .key .lost {
    background: #a9b6c6;
  }
  path.lost {
    fill: #a9b6c6;
  }
  .key .noon {
    width: 14px;
    border-radius: 2px;
    background: rgb(85 115 149);
  }
  .days {
    display: grid;
    grid-auto-flow: column;
    /* 指で押し分けられる幅を保ち、右の端の日を半分だけ見せて、続きがあることを示す */
    grid-auto-columns: minmax(13.3%, 1fr);
    margin: 0 calc(var(--side) * -1) 6px;
    padding: 0 calc(var(--side) - 8px);
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scrollbar-width: none;
  }
  .days button {
    display: grid;
    justify-items: center;
    padding: 8px 3px 10px;
    border-radius: 10px;
    line-height: 1.3;
    font-variant-numeric: tabular-nums;
  }
  .days button:hover {
    background: color-mix(in srgb, var(--panel-ink) 7%, transparent);
  }
  .days button[aria-current] {
    background: color-mix(in srgb, var(--panel-ink) 20%, transparent);
  }
  .days b {
    font-size: 18px;
    font-weight: 500;
  }
  .days button {
    grid-template-rows: auto auto 14px;
  }
  .days i {
    position: static;
    align-self: end;
    width: 8px;
    height: 8px;
    border-radius: 2px;
    background: currentColor;
  }
  .days .wet {
    background: #7fb4ea;
  }
  .days .none {
    background: transparent;
  }
  .days .lost {
    background: #a9b6c6;
  }
  .ticks {
    position: relative;
    height: 22px;
    margin-top: 23px;
    font-size: 14px;
    font-weight: 500;
    line-height: 22px;
  }
  .ticks span {
    position: absolute;
    white-space: nowrap;
    translate: -50% 0;
  }
  /* 左の端の数字は、帯の端に揃える */
  .ticks span:first-child {
    left: 0 !important;
    translate: none;
  }
  small {
    font-size: 14px;
    font-weight: 500;
  }
  input {
    position: absolute;
    inset: -8px 0;
    width: 100%;
    height: 80px;
    margin: 0;
    opacity: 0;
    cursor: ew-resize;
    touch-action: pan-y;
  }
  .strip:has(input:focus-visible) {
    outline: 2px solid var(--panel-ink);
    outline-offset: 9px;
  }
  /* 小さなスマートフォンでも、色の説明までを一度に見せる */
  @media (max-width: 767px) and (max-height: 700px) {
    .days {
      margin-bottom: 0;
    }
    .days button {
      padding: 2px 3px 6px;
      grid-template-rows: auto auto 13px;
      line-height: 1.2;
    }
    .hour {
      margin: 0 -10px 6px;
    }
    .strip,
    .strip svg {
      height: 44px;
    }
    .ticks {
      margin-top: 16px;
    }
    .key {
      margin-top: 2px;
      font-size: 14px;
      line-height: 1.55;
    }
  }
  @media (max-width: 359px) {
    .ticks {
      font-size: 13px;
      letter-spacing: -0.06em;
    }
  }
</style>
