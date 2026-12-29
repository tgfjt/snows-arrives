<script lang="ts">
  import { t } from "../text/index.ts";

  export interface Note {
    text: string;
    /** 出した時刻 ms。画面が替わって置き場所が変わっても、現れる動きを繰り返さない */
    at: number;
    /** 自動で写せなかったとき、手で写すためのリンク */
    link?: string;
  }
  interface Props {
    note: Note;
    onclose: () => void;
  }
  let { note, onclose }: Props = $props();
  /** 句読点までをひとかたまりにして、語の途中で折れないようにする */
  const parts = $derived(note.text.match(/[^。、]+[。、]?/g) ?? []);
</script>

<div class={["toast", { fresh: Date.now() - note.at < 400 }]}>
  {#if note.link}
    <label>
      <span>
        {#each parts as s (s)}<span>{s}</span>{/each}
      </span>
      <input readonly value={note.link} onfocus={(e) => e.currentTarget.select()} />
    </label>
    <button class="capsule" onclick={onclose}>{t("notice.close")}</button>
  {:else}
    <p>
      {#each parts as s (s)}<span>{s}</span>{/each}
    </p>
  {/if}
</div>
