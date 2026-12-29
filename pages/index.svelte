<script lang="ts">
  import "./style.css";
  import App from "../src/ui/App.svelte";
  import { opening } from "../src/core/opening.ts";
</script>

<svelte:head>
  <!-- 最初の描画の前に、開く日時に合う空の色を決める -->
  <!-- eslint-disable-next-line svelte/no-at-html-tags -->
  {@html `<script>${opening()}</` + `script>`}
  <!-- 読み込む CSS に書くと、次のページの最初の一枚に間に合わないことがある -->
  <style>
    @media (prefers-reduced-motion: no-preference) {
      @view-transition {
        navigation: auto;
      }
    }
  </style>
</svelte:head>

<App />
