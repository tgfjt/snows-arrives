import { fateOf } from "../core/fate.ts";
import { grow, RADIUS } from "../core/grow.ts";
import type { Sky } from "../core/sky.ts";
import { unfold } from "./plate.ts";

export interface Ask {
  id: number;
  sky: Pick<Sky, "levels" | "ground">;
  seed: number;
  /** 前に育てた結果。あれば、育てずにそのまま開く */
  life?: Float32Array<ArrayBuffer>;
}
export interface Grown {
  id: number;
  grid: Float32Array<ArrayBuffer>;
  done: boolean;
  /** 育ち終えた結果。保存して、次に開くときに使う */
  life?: Float32Array<ArrayBuffer>;
}

declare const self: DedicatedWorkerGlobalScope;

self.addEventListener("message", ({ data }: MessageEvent<Ask>) => {
  if (data.life) {
    const grid = unfold({ radius: RADIUS, life: data.life });
    self.postMessage({ id: data.id, grid, done: true, life: data.life } satisfies Grown, [grid.buffer]);
    return;
  }
  const fate = fateOf(data.sky);
  let last = performance.now();
  const send = (c: Parameters<typeof unfold>[0], done: boolean): void => {
    const grid = unfold(c);
    self.postMessage(
      { id: data.id, grid, done, ...(done ? { life: new Float32Array(c.life) } : null) } satisfies Grown,
      [grid.buffer],
    );
  };
  // 育つそばから少しずつ渡す。待たせずに落ち始められる
  const crystal = grow(fate, data.seed, (c) => {
    if (performance.now() - last < 160) {
      return;
    }
    last = performance.now();
    send(c, false);
  });
  send(crystal, true);
});
