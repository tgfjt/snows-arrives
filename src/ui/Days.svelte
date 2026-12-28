<script lang="ts">
  import { onMount } from "svelte";
  import type { Fate } from "../core/fate.ts";
  import type { Day, Period } from "../core/periods.ts";
  import type { Level } from "../core/sky.ts";
  import type { Ask, Grown } from "../render/grow.worker.ts";
  import { drawFlat, extent } from "../render/plate.ts";
  import { hourWord } from "./time.ts";
  import type { Local } from "./time.ts";
  import { soft, t } from "../text/index.ts";

  interface Props {
    days: Array<Day>;
    fates: Array<Fate | null>;
    hours: Array<Array<Level> | null>;
    ground: number;
    index: number;
    localAt: (i: number) => Local;
    onpick: (i: number) => void;
  }
  let { days, fates, hours, ground, index, localAt, onpick }: Props = $props();

  /** 時間帯の終わり。日の変わり目は 24 時と言う */
  const until = (i: number): string => {
    const l = localAt(i);
    return hourWord(l.hour === 0 && l.minute === 0 ? { ...l, hour: 24 } : l);
  };
  const kind = (p: Period): string => (fates[p.open]?.ending === "sleet" ? t("dates.sleet") : t("dates.snow"));

  // その時間帯に開く結晶を、上の行から順に育てて、小さな絵にする
  let list: HTMLUListElement;
  onMount(() => {
    const queue = days.flatMap((d) => d.periods.map((p) => p.open)).filter((i) => hours[i]);
    const feed = (worker: Worker) => {
      const id = queue.shift();
      const levels = id === undefined ? null : hours[id];
      if (id !== undefined && levels) {
        worker.postMessage({ id, seed: 1, sky: { ground, levels: levels.map((l) => ({ ...l })) } } satisfies Ask);
      }
    };
    const count = Math.min(queue.length, 3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1));
    const workers = Array.from({ length: count }, () => {
      const worker = new Worker(new URL("../render/grow.worker.ts", import.meta.url), { type: "module" });
      worker.onmessage = ({ data }: MessageEvent<Grown>) => {
        if (data.done) {
          const canvas = list.querySelector<HTMLCanvasElement>(`[data-hour="${data.id}"]`);
          if (canvas) {
            drawFlat(canvas, data.grid, extent(data.grid, 1), 1);
            canvas.classList.add("ready");
          }
          feed(worker);
        }
      };
      feed(worker);
      return worker;
    });
    return () => workers.forEach((w) => w.terminate());
  });
</script>

<ul bind:this={list}>
  {#each days as d (d.from)}
    <li>
      <p class="day">
        {t("dates.day", { day: localAt(d.from).day })}<small>
          {t("dates.weekday", { weekday: localAt(d.from).week })}
        </small>
      </p>
      {#each d.periods as p (p.from)}
        <button aria-current={index >= p.from && index < p.to ? "true" : undefined} onclick={() => onpick(p.open)}>
          <b>{t("dates.range", { from: hourWord(localAt(p.from)), to: until(p.to) })}</b>
          <span>{t("dates.open", { hour: hourWord(localAt(p.open)), kind: kind(p) })}</span>
          <i>
            <canvas width="112" height="112" data-hour={p.open} aria-hidden="true"></canvas>
            <svg viewBox="0 0 48 48" aria-hidden="true"><path d="m24 12 10.4 6v12L24 36l-10.4-6V18z" /></svg>
          </i>
        </button>
      {:else}
        <p class="none">{soft(t("dates.none"))}</p>
      {/each}
    </li>
  {/each}
</ul>

<style>
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    align-items: start;
    border-top: 1px solid rgb(244 248 252 / 0.16);
    padding: 4px 0;
  }
  .day {
    margin: 0;
    line-height: 56px;
    font-size: 17px;
    font-weight: 500;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .day small {
    font-size: 14px;
    margin-left: 4px;
  }
  button {
    grid-column: 2;
    display: grid;
    grid-template-columns: minmax(0, 1fr) 56px;
    align-items: center;
    width: calc(100% + 12px);
    margin-left: -12px;
    padding: 6px 4px 6px 12px;
    min-height: 64px;
    border-radius: 12px;
    text-align: left;
    line-height: 1.45;
    font-variant-numeric: tabular-nums;
  }
  button:hover {
    background: rgb(244 248 252 / 0.07);
  }
  button[aria-current] {
    background: rgb(244 248 252 / 0.15);
  }
  b {
    align-self: end;
    font-size: 18px;
    font-weight: 500;
  }
  span {
    grid-row: 2;
    align-self: start;
    font-size: 14px;
  }
  i {
    grid-column: 2;
    grid-row: 1 / 3;
    justify-self: end;
    display: grid;
  }
  i > * {
    grid-area: 1 / 1;
    width: 48px;
    height: 48px;
    transition: opacity 0.4s;
  }
  canvas {
    opacity: 0;
  }
  canvas:global(.ready) {
    opacity: 0.92;
  }
  /* 結晶を計算しているあいだの、六角形の印 */
  svg {
    fill: none;
    stroke: currentColor;
    stroke-width: 1.4;
    animation: wait 1.6s ease-in-out infinite alternate;
  }
  canvas:global(.ready) + svg {
    animation: none;
    opacity: 0;
  }
  @keyframes wait {
    from {
      opacity: 0.18;
    }
    to {
      opacity: 0.55;
    }
  }
  .none {
    margin: 0;
    line-height: 56px;
    font-size: 15px;
    color: #c0ccd8;
  }
  @media (prefers-reduced-motion: reduce) {
    i > * {
      transition: none;
    }
    svg {
      animation: none;
      opacity: 0.4;
    }
  }
</style>
