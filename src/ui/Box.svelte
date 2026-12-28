<script lang="ts">
  import { onMount } from "svelte";
  import { fateOf } from "../core/fate.ts";
  import { ending } from "../core/letter.ts";
  import { unpack } from "../core/code.ts";
  import { inkOn, colourAt, gradient, luminance, stripOf } from "../core/strip.ts";
  import { specimens } from "../data/store.ts";
  import type { Specimen } from "../data/store.ts";
  import { lines, t } from "../text/index.ts";
  import { dateWord, hourWord, local, yearWord } from "./time.ts";

  /** 一ひらが一本の柱。色は、その雪が落ちてきた空を上から下まで写したもの */
  interface Column {
    s: Specimen;
    sky: string;
    ink: string;
    date: string;
    hour: string;
    ending: string;
    scale: number;
  }
  let columns = $state.raw<Array<Column> | null>(null);
  let failed = $state(false);

  function columnOf(s: Specimen): Array<Column> {
    const got = unpack(s.code);
    if (!got) {
      return [];
    }
    const fate = fateOf(got.sky);
    const strip = stripOf(got.sky, fate.top);
    const l = local(got.sky.time, got.sky.offset);
    const said = ending(fate.ending);
    return [
      {
        s,
        sky: gradient(strip),
        ink: inkOn(luminance(colourAt(strip, 1))),
        date: `${l.year === new Date().getFullYear() ? "" : yearWord(l)}${dateWord(l)}`,
        hour: hourWord(l),
        ending: said,
        // 結晶どうしの大きさの比は、実物のまま
        scale: Math.min(1, 0.3 + s.size / 3.4),
      },
    ];
  }
  const load = () =>
    void specimens.all().then(
      (list) => {
        columns = list.flatMap(columnOf);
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

<main class={{ none: failed || columns?.length === 0 }}>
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
  {:else if columns?.length === 0}
    <div class="empty">
      <i aria-hidden="true"></i>
      <p>
        {#each lines("box.empty") as l, i (i)}
          {#if i > 0}<br />{/if}{l}
        {/each}
      </p>
    </div>
  {:else if columns}
    <ul style:--n={columns.length}>
      {#each columns as c (c.s.id)}
        <li style:background={c.sky} style:color={c.ink}>
          <a href="{import.meta.env.BASE_URL}#s={c.s.code}">
            <img src={c.s.plate} alt="" width="560" height="560" style:--k={c.scale} />
            <p><b>{c.s.name}</b><span>{c.date}</span><span>{c.hour}</span><span>{c.ending}</span></p>
          </a>
        </li>
      {/each}
    </ul>
    <p class="lead">{t("box.lead")}</p>
  {/if}
</main>

<style>
  main {
    min-height: 100svh;
    display: grid;
    grid-template-rows: auto 1fr auto;
    background: #e7ebef;
    color: #0a1826;
  }
  header {
    display: grid;
    grid-template-columns: 1fr auto 1fr;
    align-items: center;
    padding: 20px 40px;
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
    font-size: 15px;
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
    font-size: 20px;
    font-weight: 500;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    overflow-x: auto;
    overscroll-behavior-x: contain;
    scroll-snap-type: x proximity;
  }
  li {
    min-width: 0;
    flex: 1 0 clamp(180px, 16vw, 260px);
    max-width: 480px;
    min-height: 440px;
    scroll-snap-align: start;
    transition: flex-grow 0.5s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  li:hover,
  li:focus-within {
    flex-grow: 1.5;
  }
  li a {
    height: 100%;
    display: grid;
    grid-template-rows: 1fr auto;
    justify-items: center;
    align-items: end;
    color: inherit;
    text-decoration: none;
    padding: 0 40px 26px;
  }
  li a:focus-visible {
    outline-offset: -8px;
  }
  img {
    width: calc(var(--k) * min(100%, 52vh));
    height: auto;
    margin-bottom: 64px;
    transition: transform 0.7s cubic-bezier(0.2, 0.8, 0.2, 1);
  }
  li:hover img {
    transform: rotate(12deg);
  }
  li p {
    justify-self: start;
    margin: 0;
    display: grid;
    font-size: 13px;
    line-height: 1.6;
    font-variant-numeric: tabular-nums;
  }
  li b {
    font-size: 17px;
    font-weight: 500;
  }
  .lead {
    margin: 0;
    padding: 18px 40px 24px;
    font-size: 13px;
  }
  .empty {
    display: grid;
    place-content: center;
    justify-items: center;
    gap: 36px;
    padding: 0 24px 12vh;
    text-align: center;
  }
  /* まだ空のままの柱 */
  .empty i {
    width: 120px;
    height: min(44vh, 380px);
    background: linear-gradient(#c9d5e2, #e7ebef);
  }
  .empty p {
    margin: 0;
    font-size: 17px;
    line-height: 1.9;
  }
  @media (max-width: 767px) {
    header {
      padding: 12px 20px;
    }
    .lead {
      padding: 16px 20px 22px;
    }
    li a {
      padding-inline: 20px;
    }
    li {
      flex-basis: 62vw;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    li,
    img {
      transition: none;
    }
  }
</style>
