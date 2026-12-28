<script lang="ts">
  import "./style.css";
  import { lines, t } from "../src/text/index.ts";
</script>

<svelte:head>
  <meta name="robots" content="noindex" />
</svelte:head>

<main>
  <!-- 六つの枝の結晶 -->
  <svg viewBox="-60 -60 120 120" aria-hidden="true">
    {#each [0, 60, 120, 180, 240, 300] as turn (turn)}
      <path d="M0 0V-50M0-20l-9-9M0-20l9-9M0-32l-7-7M0-32l7-7M-5.8-10 0-13.4 5.8-10" transform="rotate({turn})" />
    {/each}
  </svg>
  <h1>
    {#each lines("notFound.title") as l, i (i)}
      {l}
    {/each}
  </h1>
  <a class="capsule main" href={import.meta.env.BASE_URL}>{t("notFound.home")}</a>
</main>

<style>
  main {
    min-height: 100svh;
    display: flex;
    flex-direction: column;
    justify-content: center;
    align-items: center;
    gap: 24px;
    padding: 24px;
    text-align: center;
    color: #f4f8fc;
    background: linear-gradient(#0b1730, #1b3354);
  }
  svg {
    width: 168px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1;
    stroke-linecap: round;
    opacity: 0.6;
  }
  h1 {
    margin: 0;
    font-size: 24px;
    font-weight: 500;
  }
</style>
