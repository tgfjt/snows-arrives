<script lang="ts">
  import type { Fate } from "../core/fate.ts";
  import { css, hourColour } from "../core/strip.ts";
  import { ending } from "../core/letter.ts";
  import { dateWord, hourWord, local, yearWord } from "./time.ts";
  import { t } from "../text/index.ts";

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
  const days = $derived(fates.map((_, i) => ({ i, l: at(i) })).filter(({ l }) => l.hour === 0));
  /** 夜と昼が、そのまま帯の色になる */
  const sky = $derived(
    `linear-gradient(90deg,${fates.map((_, i) => css(hourColour((start + i) * 3600, lat, lon))).join(",")})`,
  );
  /** 地上まで届く雪の量を、下から積もったひと続きの形にする */
  const heap = (keep: (f: Fate) => boolean) =>
    fates.map((f, i) => (f && keep(f) ? `M${i - 0.02} 56V${(56 - tall(f)).toFixed(1)}H${i + 1.02}V56z` : "")).join("");
  const snow = $derived(heap((f) => f.ending === "snow"));
  const sleet = $derived(heap((f) => f.ending === "sleet"));
  const tall = (f: Fate) => 6 + Math.min(1, f.size / 3.6) * 34;
  const said = $derived.by(() => {
    const f = fates[index];
    const l = at(index);
    // now は時刻ではなく、この一週間の何番目がいまか
    const date = `${l.year === at(now).year ? "" : yearWord(l)}${dateWord(l)}`;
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
    <svg viewBox="0 0 {fates.length} 56" preserveAspectRatio="none" aria-hidden="true">
      <path d={snow} />
      <path d={sleet} opacity="0.55" />
    </svg>
    {#if Math.abs(now - index) > 3 && now >= 0 && now < fates.length}
      <i class="now" style:left="{((now + 0.5) / fates.length) * 100}%"></i>
    {/if}
    <i class="here" style:left="{((index + 0.5) / fates.length) * 100}%"></i>
    <input
      type="range"
      min="0"
      max={fates.length - 1}
      step="1"
      value={index}
      aria-label={t("calendar.label")}
      aria-valuetext={said.spoken}
      oninput={(e) => onpick(Number(e.currentTarget.value))}
    />
  </div>
  <div class="days" aria-hidden="true">
    {#each days as d (d.i)}
      {#if fates.length - d.i > 15}
        <span style:left="{(d.i / fates.length) * 100}%">
          {t("calendar.day", { day: d.l.day })}
          <small>{d.l.week}</small>
        </span>
      {/if}
    {/each}
  </div>
  <p class="key">
    {#if snow || sleet}
      {t("calendar.key")}
      {#if sleet}
        <span class="kinds">
          <span><i></i>{t("calendar.snowKey")}</span>
          <span><i class="wet"></i>{t("calendar.sleetKey")}</span>
        </span>
      {/if}
    {:else}
      {t("calendar.noSnow")}
    {/if}
  </p>
</div>

<style>
  .hour {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin: -8px -10px 10px;
  }
  .hour p {
    margin: 0;
    display: grid;
    text-align: center;
    font-size: 16px;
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
  .here {
    top: -7px;
    bottom: -7px;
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
    bottom: -12px;
    width: 22px;
    height: 22px;
    translate: -50% 0;
    border-radius: 50%;
    background: var(--panel-ink);
    box-shadow: 0 0 0 2px var(--panel);
  }
  /* いま。帯の上の小さな三角 */
  .now {
    top: -9px;
    width: 10px;
    height: 6px;
    margin-left: -5px;
    clip-path: polygon(0 0, 100% 0, 50% 100%);
    background: var(--panel-ink);
  }
  .key {
    margin: 14px 0 0;
    font-size: 15px;
    line-height: 1.7;
    word-break: auto-phrase;
  }
  .key .kinds {
    display: flex;
    gap: 18px;
    margin-top: 4px;
  }
  .key span {
    display: inline-flex;
    align-items: center;
    gap: 6px;
  }
  .key i {
    position: static;
    width: 4px;
    height: 14px;
    background: #fff;
  }
  .key .wet {
    opacity: 0.55;
  }
  .days {
    position: relative;
    height: 36px;
    font-size: 15px;
    font-variant-numeric: tabular-nums;
  }
  .days span {
    position: absolute;
    top: 19px;
    line-height: 16px;
    white-space: nowrap;
  }
  small {
    font-size: 13px;
    opacity: 0.8;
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
  @media (max-width: 480px) {
    small {
      display: none;
    }
  }
</style>
