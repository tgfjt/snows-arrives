<script lang="ts">
  import "./style.css";
  import Box from "../src/ui/Box.svelte";
</script>

<svelte:head>
  <!-- 読み込む CSS に書くと、次のページの最初の一枚に間に合わないことがある -->
  <style>
    @media (prefers-reduced-motion: no-preference) {
      @view-transition {
        navigation: auto;
      }
    }
  </style>
</svelte:head>

<Box />
