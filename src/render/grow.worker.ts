import { fateOf } from "../core/fate.ts";
import { grow } from "../core/grow.ts";
import type { Sky } from "../core/sky.ts";
import { unfold } from "./plate.ts";

export interface Ask {
  id: number;
  sky: Pick<Sky, "levels" | "ground">;
  seed: number;
}
export interface Grown {
  id: number;
  grid: Float32Array<ArrayBuffer>;
  done: boolean;
}

declare const self: DedicatedWorkerGlobalScope;

self.addEventListener("message", ({ data }: MessageEvent<Ask>) => {
  const fate = fateOf(data.sky);
  let last = performance.now();
  const send = (c: Parameters<typeof unfold>[0], done: boolean): void => {
    const grid = unfold(c);
    self.postMessage({ id: data.id, grid, done } satisfies Grown, [grid.buffer]);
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
