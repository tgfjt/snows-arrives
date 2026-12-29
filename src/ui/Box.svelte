<script lang="ts">
  import { onMount } from "svelte";
  import { fateOf } from "../core/fate.ts";
  import { unpack } from "../core/code.ts";
  import { shapeWord } from "../core/letter.ts";
  import { deepdrop, lookAt } from "../core/look.ts";
  import { sunAltitude } from "../core/sun.ts";
  import { specimens } from "../data/store.ts";
  import type { Specimen } from "../data/store.ts";
  import { lines, soft, t } from "../text/index.ts";
  import { dateWord, hourWord, local, momentIn } from "./time.ts";

  /** 一枚ずつの背景は、その結晶が落ちてきた時刻の空の色 */
  interface Tile {
    s: Specimen;
    sky: string;
    when: string;
    kept: string;
    shape: string;
    size: string;
  }
  let tiles = $state.raw<Array<Tile> | null>(null);
  let failed = $state(false);

  function keptAt(ms: number): { date: string; time: string } {
    const l = local(ms / 1000, -new Date(ms).getTimezoneOffset());
    // 同じ空の結晶を 2 つ残したときに見分けられるよう、時刻まで書く
    return { date: dateWord(l), time: hourWord(l) };
  }
  function tileOf(s: Specimen): Array<Tile> {
    const got = unpack(s.code);
    if (!got) {
      return [];
    }
    const l = local(got.sky.time, got.sky.offset);
    const fate = fateOf(got.sky);
    return [
      {
        s,
        sky: deepdrop(lookAt(sunAltitude(got.sky.time, got.sky.lat, got.sky.lon))),
        when: momentIn(l, new Date().getFullYear()),
        shape: shapeWord(fate, s.full),
        size: t("box.size", { size: fate.size.toFixed(1) }),
        kept: t("box.saved", keptAt(s.saved)),
      },
    ];
  }
  const load = () =>
    void specimens.all().then(
      (list) => {
        tiles = list.flatMap(tileOf);
        failed = false;
      },
      () => (failed = true),
    );
  onMount(() => {
    load();
    addEventListener("pageshow", load);
    return () => removeEventListener("pageshow", load);
  });
</script>

<main class={{ none: failed || tiles?.length === 0 }}>
  <header>
    <a href={import.meta.env.BASE_URL}>
      <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m14.5 6-6 6 6 6" /></svg>{t("box.back")}
    </a>
    <h1>{t("box.title")}</h1>
  </header>
  {#if failed}
    <div class="empty">
      <p role="alert">{t("box.failed")}</p>
      <button class="capsule" onclick={load}>{t("failed.retry")}</button>
    </div>
  {:else if tiles?.length === 0}
    <div class="empty">
      <svg viewBox="-60 -60 120 120" aria-hidden="true">
        {#each [0, 60, 120, 180, 240, 300] as turn (turn)}
          <path d="M0 0V-50M0-20l-9-9M0-20l9-9M0-32l-7-7M0-32l7-7M-5.8-10 0-13.4 5.8-10" transform="rotate({turn})" />
        {/each}
      </svg>
      <div>
        <h2>{lines("box.empty")[0]}</h2>
        <p>{soft(lines("box.empty")[1])}</p>
      </div>
    </div>
  {:else if tiles}
    <p class="guide">{soft(t("box.lead"))}</p>
    <ul class={{ few: tiles.length < 3 }}>
      {#each tiles as c (c.s.id)}
        <li style:background={c.sky}>
          <a href="{import.meta.env.BASE_URL}#k={c.s.code}">
            <img src={c.s.plate} alt="" width="560" height="560" />
            <p>
              <b>{c.s.name}</b><span>{c.when}</span>{#if c.shape}<span>{soft(c.shape)}</span>{/if}<span>
                {c.size}
              </span><small>
                {c.kept}
              </small>
            </p>
          </a>
        </li>
      {/each}
    </ul>
  {/if}
</main>

<style>
  main {
    min-height: 100svh;
    display: grid;
    grid-template-rows: auto auto 1fr;
    align-items: start;
    background: linear-gradient(#16294a, #33537c);
    background-attachment: fixed;
    color: #f4f8fc;
  }
  header {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    padding: 12px 40px;
  }
  header a {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-height: 44px;
    margin-left: -8px;
    justify-self: start;
    color: inherit;
    text-decoration: none;
    font-size: 16px;
  }
  header svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  h1 {
    view-transition-name: box;
    margin: 0;
    font-size: 18px;
    font-weight: 500;
  }
  .guide {
    margin: 0;
    padding: 4px 40px 18px;
    font-weight: 500;
    word-break: keep-all;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0 40px 40px;
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 260px), 1fr));
    gap: 12px;
  }
  li {
    border-radius: 14px;
    overflow: hidden;
  }
  li a {
    display: block;
    color: inherit;
    text-decoration: none;
    padding: 14px 14px 16px;
  }
  li a:focus-visible {
    outline-offset: -6px;
    border-radius: 12px;
  }
  img {
    display: block;
    width: 100%;
    height: auto;
    transition: scale 0.7s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  li:hover img {
    scale: 1.04;
  }
  li p {
    margin: 10px 0 0;
    display: grid;
    font-size: 14px;
    line-height: 1.6;
    font-variant-numeric: tabular-nums;
    word-break: keep-all;
    overflow-wrap: anywhere;
  }
  li small,
  li span {
    font-weight: 500;
  }
  li small {
    font-size: 14px;
  }
  li b {
    font-size: 17px;
    font-weight: 500;
  }
  .empty {
    grid-row: 2 / 4;
    align-self: center;
    display: grid;
    justify-items: center;
    gap: 28px;
    padding: 0 24px 14vh;
    text-align: center;
  }
  .empty svg {
    width: 168px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    stroke-linecap: round;
    opacity: 0.6;
  }
  h2 {
    margin: 0 0 8px;
    font-size: 20px;
    font-weight: 500;
  }
  .empty p {
    margin: 0;
    font-size: 16px;
    line-height: 1.8;
    word-break: keep-all;
  }
  .few {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 420px), 1fr));
  }
  /* 背の低い画面で、1 枚か 2 枚のときは、文を結晶の右に置く。幅が狭ければ、1 枚のときだけ */
  @media (max-height: 480px) and (min-width: 768px) {
    .few {
      grid-template-columns: repeat(auto-fill, minmax(360px, 1fr));
    }
    .few a {
      display: grid;
      grid-template-columns: minmax(0, 200px) minmax(0, 1fr);
      gap: 18px;
      align-items: center;
    }
  }
  @media (max-height: 480px) and (min-width: 480px) and (max-width: 767px) {
    .few li:only-child a {
      display: grid;
      grid-template-columns: minmax(0, 200px) minmax(0, 1fr);
      gap: 18px;
      align-items: center;
    }
  }
  @media (max-width: 767px) {
    header {
      padding: 8px 20px;
    }
    .guide {
      padding: 4px 20px 16px;
    }
    ul {
      padding: 0 20px 24px;
      gap: 10px;
      grid-template-columns: 1fr 1fr;
    }
    /* 数が奇数のときは、いちばん新しい結晶を画面の幅いっぱいに見せて、余りを出さない */
    li:first-child:nth-last-child(odd) {
      grid-column: 1 / -1;
    }
    li:first-child:nth-last-child(odd) img {
      margin: -4% 0;
    }
    .few {
      grid-template-columns: 1fr 1fr;
    }
    li a {
      padding: 10px 12px 14px;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    img {
      transition: none;
    }
  }
</style>
