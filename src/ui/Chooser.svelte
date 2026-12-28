<script lang="ts">
  import { locatePlace, locateTrouble, searchPlaces, SNOWLANDS } from "../data/places.ts";
  import type { Place } from "../data/places.ts";
  import type { Fate } from "../core/fate.ts";
  import { pieces, t } from "../text/index.ts";
  import Week from "./Week.svelte";

  interface Props {
    open: boolean;
    /** 場所を選ぶ面か、日時を選ぶ面か */
    aim: "place" | "time";
    place: Place | null;
    date: string;
    /** いま見ている空の日 */
    shown: string;
    min: string;
    max: string;
    fates: Array<Fate | null>;
    /** 一週間の始まり。届いた雪を見ているときは null */
    start: number | null;
    offset: number;
    now: number;
    index: number;
    panel: { bg: string; ink: string };
    onhour: (i: number) => void;
    onplace: (p: Place) => void;
    ondate: (d: string) => void;
    onclose: () => void;
  }
  let {
    open,
    aim,
    place,
    date,
    shown,
    min,
    max,
    fates,
    start,
    offset,
    now,
    index,
    panel,
    onhour,
    onplace,
    ondate,
    onclose,
  }: Props = $props();

  /** 出典の文の中の <名> が指す先 */
  const LINKS: Record<string, string> = {
    openMeteo: "https://open-meteo.com/",
    license: "https://creativecommons.org/licenses/by/4.0/deed.ja",
    naturalEarth: "https://www.naturalearthdata.com/",
    isj: "https://nlftp.mlit.go.jp/isj/",
  };

  let dialog: HTMLDialogElement;
  let text = $state("");
  let found = $state<Array<Place>>([]);
  let searched = $state(false);
  let trouble = $state("");
  let locating = $state(false);
  let dateNote = $state("");
  let turn = 0;
  /** 場所の名を打ちこんでいるか。狭い画面では、面を広げて結果の場所をつくる */
  let typing = $state(false);

  $effect(() => {
    if (open && !dialog.open) {
      text = "";
      found = [];
      searched = false;
      trouble = "";
      dateNote = "";
      typing = false;
      dialog.showModal();
    } else if (!open && dialog.open) {
      dialog.close();
    }
  });

  async function search(value: string) {
    text = value;
    const mine = ++turn;
    trouble = "";
    try {
      const hits = await searchPlaces(value);
      if (mine !== turn) {
        return;
      }
      found = hits;
      searched = value.trim() !== "";
    } catch {
      if (mine === turn) {
        trouble = t("places.listFailed");
      }
    }
  }

  async function locate() {
    trouble = "";
    locating = true;
    try {
      onplace(await locatePlace());
    } catch (error) {
      trouble = locateTrouble(error);
    } finally {
      locating = false;
    }
  }

  function pickDate(value: string) {
    if (value === "") {
      return;
    }
    if (value < min || value > max) {
      dateNote = t("places.dateOutOfRange");
      return;
    }
    dateNote = "";
    ondate(value);
  }
</script>

<!-- 空を選ぶ面。後ろの空は隠さず、時刻を動かすとその場で変わる -->
<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_noninteractive_element_interactions -->
<dialog
  bind:this={dialog}
  aria-labelledby="places-title"
  style:--panel={panel.bg}
  style:--panel-ink={panel.ink}
  {onclose}
  onclick={(e) => e.target === dialog && dialog.close()}
>
  <!-- 面の高さは、指を離したあとで戻す。押しているあいだに動くと、別の所を押したことになる -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div
    class={["sheet", { tall: typing || searched }]}
    onclick={(e) => {
      if (!(e.target as Element).closest("form")) typing = false;
    }}
  >
    <header>
      <h2 id="places-title" class={{ sole: aim === "place" }}>
        {t(aim === "place" ? "places.placeTitle" : "places.timeTitle")}
      </h2>
      <button
        class={["shut", { done: aim === "time" }]}
        onclick={() => dialog.close()}
        aria-label={t(aim === "time" ? "places.done" : "places.close")}
      >
        {#if aim === "time"}
          {t("places.done")}
        {:else}
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="m7 7 10 10M17 7 7 17" /></svg>
        {/if}
      </button>
      {#if aim === "place"}
        <form
          onsubmit={(e) => {
            e.preventDefault();
            if (found[0]) onplace(found[0]);
          }}
        >
          <label class="sr" for="place-search">{t("places.search")}</label>
          <input
            id="place-search"
            type="search"
            autocomplete="off"
            placeholder={t("places.searchExample")}
            onfocus={() => (typing = true)}
            value={text}
            oninput={(e) => void search(e.currentTarget.value)}
          />
        </form>
      {:else}
        <input
          id="sky-date"
          type="date"
          aria-label={t("places.date")}
          {min}
          {max}
          value={date || shown}
          onchange={(e) => pickDate(e.currentTarget.value)}
        />
      {/if}
    </header>

    {#if trouble}<p class="note" role="alert">{trouble}</p>{/if}

    {#if aim === "time"}
      {#if start !== null && place}
        <Week {fates} {start} {offset} lat={place.lat} lon={place.lon} {now} {index} onpick={onhour} />
      {/if}
      {#if date}<button class="reset" onclick={() => ondate("")}>{t("places.dateReset")}</button>{/if}
      {#if dateNote}<p class="note" role="alert">{dateNote}</p>{/if}
    {:else if searched}
      {#if found.length > 0}
        <ul>
          {#each found as p (`${p.name}${p.lat}${p.lon}`)}
            <li>
              <button onclick={() => onplace(p)}>
                <b>{p.name}</b>
                {#if p.note}<span>{p.note}</span>{/if}
                {@render go()}
              </button>
            </li>
          {/each}
        </ul>
      {:else if !trouble}
        <p class="note">{t("places.notFound")}</p>
      {/if}
    {:else}
      <div class="locate">
        <button class="here" onclick={() => void locate()} disabled={locating}>
          <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M19.5 4.5 4.5 11l6.6 1.9L13 19.5z" /></svg>
          {t(locating ? "places.locating" : "places.locate")}
        </button>
        <p>{t("places.locatePrivacy")}</p>
      </div>

      <h3>{t("places.snowlandsTitle")}</h3>
      <ul>
        {#each SNOWLANDS as p (p.name)}
          <li>
            <button aria-current={p.name === place?.name} onclick={() => onplace(p)}>
              <b>{p.name}</b><span>{p.note}</span>
              {@render go()}
            </button>
          </li>
        {/each}
      </ul>
    {/if}
    {#if aim === "place"}
      <p class="source">
        {#each pieces("places.source") as p, i (i)}
          {#if p.tag && p.tag in LINKS}
            <a href={LINKS[p.tag]} target="_blank" rel="noreferrer">{p.text}</a>
          {:else}
            {p.text}
          {/if}
        {/each}
      </p>
    {/if}
  </div>
</dialog>

{#snippet go()}
  <svg class="go" viewBox="0 0 24 24" aria-hidden="true"><path d="m9.5 6 6 6-6 6" /></svg>
{/snippet}

<style>
  dialog {
    position: fixed;
    inset: 12px auto 12px 12px;
    width: min(440px, calc(100vw - 24px));
    max-width: none;
    height: auto;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    border-radius: 20px;
    color: var(--panel-ink);
    background: var(--panel);
    box-shadow: 0 24px 80px rgb(4 12 28 / 0.28);
    overflow: auto;
    overscroll-behavior: contain;
  }
  dialog::backdrop {
    background: transparent;
  }
  dialog[open] {
    animation: come 0.42s cubic-bezier(0.2, 0.9, 0.25, 1);
  }
  @keyframes come {
    from {
      transform: translateX(-28px);
      opacity: 0;
    }
  }
  .sheet {
    --side: 28px;
    grid-template-columns: minmax(0, 1fr);
    display: grid;
    align-content: start;
    gap: 28px;
    padding: 0 28px 28px;
  }
  header {
    position: sticky;
    z-index: 1;
    top: 0;
    display: grid;
    grid-template-columns: 1fr auto auto;
    align-items: center;
    gap: 8px 6px;
    margin: 0 -28px -12px;
    padding: 14px 28px 10px;
    background: var(--panel);
  }
  h2 {
    white-space: nowrap;
    margin: 0;
    font-size: 18px;
    font-weight: 500;
  }
  h3 {
    margin: 0 0 -20px;
    font-size: 15px;
    font-weight: 500;
  }
  svg {
    width: 24px;
    height: 24px;
    fill: none;
    stroke: currentColor;
    stroke-width: 1.6;
    stroke-linecap: round;
    stroke-linejoin: round;
  }
  #sky-date {
    grid-column: 2;
    grid-row: 1;
    width: auto;
    font-size: 16px;
  }
  .shut {
    grid-column: 3;
    grid-row: 1;
    width: 44px;
    height: 44px;
    margin-right: -10px;
    display: grid;
    place-items: center;
    border-radius: 50%;
  }
  /* 選び終えたことを決めるボタン */
  .done {
    white-space: nowrap;
    width: auto;
    margin: 0 0 0 6px;
    padding: 0 18px;
    border-radius: 22px;
    color: #0a1826;
    background: #f4f8fc;
    font-weight: 500;
  }
  .done:hover {
    background: #fff;
  }
  .reset {
    font-weight: 500;
  }
  form {
    grid-column: 1 / -1;
  }
  .sole {
    grid-column: 1 / 3;
  }
  label {
    font-size: 16px;
  }
  input:not([type="range"]) {
    font: inherit;
    font-size: 17px;
    font-weight: 500;
    color: inherit;
    background: color-mix(in srgb, var(--panel-ink) 9%, transparent);
    border: 0;
    border-radius: 10px;
    padding: 0 14px;
    width: 100%;
    height: 44px;
    appearance: none;
  }
  input::-webkit-search-cancel-button {
    appearance: none;
  }
  input::placeholder {
    color: inherit;
    opacity: 0.86;
  }
  .here {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-height: 44px;
    font-size: 17px;
    font-weight: 500;
  }
  .locate {
    margin-top: -12px;
  }
  .locate p,
  .note,
  .source {
    margin: 0;
    font-weight: 500;
    font-size: 15px;
    line-height: 1.7;
  }
  .locate p,
  .source {
    text-wrap: pretty;
  }
  .source a {
    color: inherit;
    text-underline-offset: 3px;
  }
  .reset {
    min-height: 44px;
    justify-self: start;
  }
  ul {
    list-style: none;
    margin: 0;
    padding: 0;
  }
  li button {
    display: grid;
    grid-template-columns: 1fr auto;
    column-gap: 12px;
    align-items: center;
    width: calc(100% + 24px);
    margin: 0 -12px;
    min-height: 56px;
    align-content: center;
    padding: 8px 12px;
    text-align: left;
    border-radius: 10px;
  }
  li button:hover,
  li button[aria-current="true"],
  .shut:hover {
    background: color-mix(in srgb, var(--panel-ink) 7%, transparent);
  }
  li span {
    grid-column: 1;
  }
  li .go {
    grid-column: 2;
    grid-row: 1 / span 2;
    width: 18px;
    height: 18px;
    opacity: 0.8;
  }
  li button:not(:has(span)) .go {
    grid-row: 1;
  }
  li b {
    font-weight: 500;
    font-size: 17px;
  }
  li span {
    font-size: 15px;
    font-weight: 500;
  }
  @media (max-width: 359px) {
    h2 {
      font-size: 16px;
    }
    .done {
      padding: 0 12px;
      margin-left: 0;
    }
    #sky-date {
      padding: 0 6px;
      font-size: 15px;
      letter-spacing: -0.03em;
    }
  }
  /* 狭い画面では、下から出る面にして、上に空を残す */
  @media (max-width: 767px), (max-width: 900px) and (orientation: portrait) {
    dialog {
      inset: auto 0 0;
      width: 100%;
      max-height: 62svh;
      border-radius: 20px 20px 0 0;
    }
    /* 探しているあいだは上まで広げ、キーボードが出ても結果が見えるようにする */
    dialog:has(.tall) {
      height: 100svh;
      max-height: 100svh;
      border-radius: 0;
    }
    .sheet {
      --side: 20px;
      padding: 0 20px max(24px, env(safe-area-inset-bottom));
    }
    header {
      margin: 0 -20px -12px;
      padding: 10px 20px 10px;
    }
    @keyframes come {
      from {
        transform: translateY(40px);
        opacity: 0;
      }
    }
  }
  @media (min-width: 768px) and (max-width: 900px) and (orientation: portrait) {
    dialog {
      max-height: 56svh;
    }
    dialog:has(.tall) {
      height: 80svh;
      max-height: 80svh;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    dialog[open] {
      animation: none;
    }
  }
</style>
