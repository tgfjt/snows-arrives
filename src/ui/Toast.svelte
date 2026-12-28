<script lang="ts">
  import { soft, t } from "../text/index.ts";

  // 開いている dialog の外は操作できなくなるので、呼ぶ側はいま前面にある場所へこれを置く
  export interface Note {
    text: string;
    undo?: () => void;
    /** 自動で写せなかったとき、手で写すためのリンク */
    link?: string;
  }
  interface Props {
    note: Note | null;
    onclose: () => void;
  }
  let { note, onclose }: Props = $props();
</script>

<div class="stand" role="status">
  {#if note}
    <div class="toast">
      {#if note.link}
        <label>
          {note.text}
          <input readonly value={note.link} onfocus={(e) => e.currentTarget.select()} />
        </label>
        <button class="capsule" onclick={onclose}>{t("notice.close")}</button>
      {:else}
        <span>{soft(note.text)}</span>
        {#if note.undo}<button onclick={note.undo}>{t("notice.undo")}</button>{/if}
      {/if}
    </div>
  {/if}
</div>
