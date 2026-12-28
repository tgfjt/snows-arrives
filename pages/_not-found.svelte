<script lang="ts">
  import "./style.css";
  import { lines, t } from "../src/text/index.ts";
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
</svelte:head>

<main>
  <h1>
    {#each lines("notFound.title") as l, i (i)}
      {#if i > 0}<br />{/if}{l}
    {/each}
  </h1>
  <a href={import.meta.env.BASE_URL}>{t("notFound.home")}</a>
  <!-- 着いたあとに残る、六つの枝の跡 -->
  <svg viewBox="-60 -60 120 120" aria-hidden="true">
    {#each [0, 60, 120, 180, 240, 300] as turn (turn)}
      <path d="M0 0V-50M0-20l-9-9M0-20l9-9M0-32l-7-7M0-32l7-7M-5.8-10 0-13.4 5.8-10" transform="rotate({turn})" />
    {/each}
  </svg>
</main>

<style>
  main {
    min-height: 100svh;
    display: grid;
    grid-template-columns: auto auto;
    grid-template-rows: auto auto;
    place-content: center;
    align-items: center;
    gap: 34px clamp(36px, 9vw, 120px);
    padding: 24px;
    color: #f4f8fc;
    background: linear-gradient(#0d1626, #2a4260);
  }
  svg {
    grid-area: 1 / 1 / 3 / 2;
    width: clamp(120px, 34vw, 300px);
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    stroke-linecap: round;
    opacity: 0.4;
  }
  h1 {
    grid-area: 1 / 2;
    margin: 0;
    writing-mode: vertical-rl;
    font-weight: 400;
    font-family: var(--serif);
    font-size: clamp(22px, 4.4vh, 38px);
    line-height: 2;
    letter-spacing: 0.1em;
  }
  a {
    grid-area: 2 / 2;
    justify-self: end;
    color: inherit;
    padding: 10px 0 6px;
    text-decoration-thickness: 1px;
    text-underline-offset: 8px;
  }
</style>
