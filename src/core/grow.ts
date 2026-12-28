/**
 * 雪の結晶の成長。Gravner & Griffeath (2008) の準結晶・拡散モデルを、
 * 高度ごとに変わる空気に合わせてパラメータを動かしながら走らせる。
 */
import { widening } from "./fate.ts";
import type { Fate, Step } from "./fate.ts";
import { smooth } from "./sky.ts";
import { makeWedge } from "./lattice.ts";
import type { Wedge } from "./lattice.ts";

export const RADIUS = 250;
/** 生まれなかった・消えなかったことを表す時刻 */
export const NEVER = 9;

export interface Crystal {
  radius: number;
  /** くさびの各セルが凍った時刻・消えた時刻（2 回分）。0=画面の上端、1=地上 */
  life: Float32Array;
  /** 結晶が届いた最大半径（セル） */
  reach: number;
}

interface Rule {
  rho: number;
  beta: number;
  alpha: number;
  kappa: number;
  mu: number;
  eps: number;
}
const PLATE: Rule = { rho: 0.44, beta: 2.2, alpha: 0.6, kappa: 0.05, mu: 0.01, eps: 0.002 };
const SECTOR: Rule = { rho: 0.43, beta: 1.6, alpha: 0.1, kappa: 0.005, mu: 0.05, eps: 0.001 };
const FERN: Rule = { rho: 0.56, beta: 1.3, alpha: 0.08, kappa: 0.003, mu: 0.07, eps: 0.0005 };
const THETA = 0.025;
const GAMMA = 5e-5;
/** 乾いた空気で縁が減る速さ。枝は先から短く丸くなるが、形の見分けがつかなくなるほどには削らない */
const WEAR = 0.007;
/** 地上までに縁が減る量の上限。長く乾いた空を落ちても、どんな枝が伸びたかは最後まで見てとれるようにする */
const WORN = 0.13;
/** これより小さい、氷に囲まれた空きは埋める。丸い穴が並ぶと、氷の模様には見えない */
const PORE = 150;

const mix = (a: Rule, b: Rule, u: number): Rule => ({
  rho: a.rho + (b.rho - a.rho) * u,
  beta: a.beta + (b.beta - a.beta) * u,
  alpha: a.alpha + (b.alpha - a.alpha) * u,
  kappa: a.kappa + (b.kappa - a.kappa) * u,
  mu: a.mu + (b.mu - a.mu) * u,
  eps: a.eps + (b.eps - a.eps) * u,
});

/** 中谷ダイヤグラム: 0=角板, 1=扇・広い枝, 2=羊歯のような細い枝 */
export function branching(t: number, sigma: number): number {
  const near15 = Math.exp(-(((t + 14.8) / 4.2) ** 2));
  const warm = 0.45 * Math.exp(-(((t + 2) / 1.8) ** 2));
  return 2 * Math.max(near15, warm) * smooth(0.02, 0.15, sigma);
}

// 指数関数の末尾の桁は実装で違いうるので丸め、どの端末でも同じ結晶にする
const cut = (x: number): number => Math.round(x * 4096) / 4096;

function ruleFor(t: number, sigma: number): Rule {
  const b = branching(t, sigma);
  const rule = b < 1 ? mix(PLATE, SECTOR, b) : mix(SECTOR, FERN, b - 1);
  return {
    rho: cut(rule.rho),
    beta: cut(rule.beta),
    alpha: cut(rule.alpha),
    kappa: cut(rule.kappa),
    mu: cut(rule.mu),
    eps: Math.round(rule.eps * 65_536) / 65_536,
  };
}

export function hash(n: number): number {
  let x = Math.imul(n ^ (n >>> 15), 0x2c_1b_3c_6d);
  x = Math.imul(x ^ (x >>> 12), 0x29_7a_2d_39);
  return ((x ^ (x >>> 15)) >>> 0) / 4_294_967_296;
}
/** 雲の中の小さな揺らぎ。同じ空でも、ひとひらごとに少しずつ違う道をたどる。 */
function flutter(seed: number, i: number): number {
  let sum = 0;
  for (const [span, amp] of [
    [9, 1.1],
    [4, 0.5],
  ]) {
    const k = Math.floor(i / span);
    const u = i / span - k;
    const s = u * u * (3 - 2 * u);
    sum += amp * (hash(seed * 977 + k * 31 + span) * (1 - s) + hash(seed * 977 + (k + 1) * 31 + span) * s - 0.5) * 2;
  }
  return sum;
}

/** 画面上の結晶の大きさ（セル）。小さな雪も顕微鏡で寄って見るので、下限を持たせる。 */
export function cellsFor(size: number): number {
  return Math.round(Math.min(RADIUS - 14, 96 + 150 * smooth(0, 3.2, size)));
}

let shared: Wedge | null = null;
export const wedge = (): Wedge => (shared ??= makeWedge(RADIUS));

export function grow(fate: Fate, seed: number, onProgress?: (c: Crystal) => void): Crystal {
  const w = wedge();
  const { count, near, q, r } = w;
  const life = new Float32Array(count * 4).fill(NEVER);
  const mass = new Float32Array(count);
  const crystal: Crystal = { radius: RADIUS, life, reach: 1 };
  if (fate.ending === "none") {
    return crystal;
  }

  const solid = new Uint8Array(count);
  const touch = new Uint8Array(count);
  const quasi = new Float32Array(count);
  const wear = new Float32Array(count);
  let vapor = new Float32Array(count);
  let next = new Float32Array(count);
  const norm = new Int16Array(count);
  for (let i = 0; i < count; i++) {
    norm[i] = q[i] + r[i];
  }

  const { steps } = fate;
  const peak = fate.size / 2;
  const scale = cellsFor(fate.size) / Math.max(peak, 0.03);
  const span = fate.top - (steps.at(-1)?.h ?? 0);
  const when = (s: Step, sub: number, dh: number): number => (fate.top - (s.h - sub * dh)) / span;

  const freeze = (i: number, at: number): void => {
    solid[i] = 1;
    mass[i] += quasi[i];
    quasi[i] = 0;
    vapor[i] = 0;
    wear[i] = 0;
    const k = life[i * 4] === NEVER ? 0 : 2;
    life[i * 4 + k] = at;
    life[i * 4 + k + 1] = NEVER;
    if (norm[i] > crystal.reach) {
      crystal.reach = norm[i];
    }
  };
  const count6 = (i: number): number => {
    let s = 0;
    for (let k = i * 6; k < i * 6 + 6; k++) {
      if (near[k] >= 0 && solid[near[k]]) {
        s++;
      }
    }
    return s;
  };
  const around = (list: Array<number>): void => {
    for (const i of list) {
      touch[i] = count6(i);
      for (let k = i * 6; k < i * 6 + 6; k++) {
        if (near[k] >= 0) {
          touch[near[k]] = count6(near[k]);
        }
      }
    }
  };

  const born = when(steps[0], 0, 0);
  const seedCells: Array<number> = [];
  for (let i = 0; i < count; i++) {
    if (norm[i] <= 2) {
      seedCells.push(i);
    }
  }
  const first = ruleFor(steps[0].air.t, Math.max(steps[0].air.sigma, 0.05));
  vapor.fill(first.rho);
  for (const i of seedCells) {
    mass[i] = 1.4;
    freeze(i, born);
  }
  around(seedCells);

  let tip = 2;
  /** 六つの角へ向かう軸の上で、いちばん先まで凍った所 */
  let corner = 2;
  // 消える手紙: 最後に乾き始めた高さから先は、縁から順に痩せて消える
  let fadeFrom = steps.length;
  if (fate.goneAt !== null) {
    fadeFrom = 0;
    steps.forEach((s, i) => {
      if (s.r > 0 && s.r >= steps[Math.max(0, i - 1)].r && s.air.sigma > 0) {
        fadeFrom = i + 1;
      }
    });
  }

  const thinning = steps.reduce(
    (sum, s, i) => sum + (i > 0 && s.melt === 0 ? Math.max(0, steps[i - 1].r - s.r) * scale : 0),
    0,
  );
  const pace = Math.min(WEAR, WORN / Math.max(thinning, 1));

  let budget = 15_000;
  for (let n = 0; n < Math.min(steps.length - 1, fadeFrom); n++) {
    const s = steps[n];
    const dh = s.h - steps[n + 1].h;
    if (s.melt > 0) {
      break;
    }
    const target = Math.max(2, steps[n + 1].r * scale);
    if (s.air.sigma <= 0) {
      if (target < tip - 0.5) {
        const worn: Array<number> = [];
        const amount = tip - target;
        for (let i = 0; i < count; i++) {
          if (!solid[i] || touch[i] === 6 || norm[i] < 4) {
            continue;
          }
          // 出っぱった所ほど早く減る。枝は先から短く丸くなり、くぼみは削れない
          wear[i] += ((6 - touch[i]) / 3.4) ** 2 * amount * pace;
          if (wear[i] >= 1) {
            worn.push(i);
          }
        }
        for (const i of worn) {
          solid[i] = 0;
          vapor[i] = 0;
          const k = life[i * 4 + 2] === NEVER ? 1 : 3;
          life[i * 4 + k] = when(s, 0.5, dh);
        }
        around(worn);
        const lost = strays(w, solid, touch);
        for (const i of lost) {
          solid[i] = 0;
          vapor[i] = 0;
          life[i * 4 + (life[i * 4 + 2] === NEVER ? 1 : 3)] = when(s, 0.5, dh);
        }
        around(lost);
        tip = 2;
        corner = 2;
        for (let i = 0; i < count; i++) {
          if (solid[i]) {
            tip = Math.max(tip, norm[i]);
            corner = r[i] === 0 ? Math.max(corner, q[i]) : corner;
          }
        }
      }
      continue;
    }
    const wob = flutter(seed, n);
    const t = s.air.t + wob;
    const sigma = s.air.sigma * (1 + 0.08 * flutter(seed + 7919, n));
    const { rho, beta, alpha, kappa, mu, eps } = ruleFor(t, sigma);
    const quota = Math.min(budget, 420);
    // 平らな縁が角より先へ出ると丸い板になる。本物と同じく、六角の枠の中で育てる
    const edgeOf = Math.max(tip, Math.ceil(target));
    // 面内にほとんど伸びない空気でも、面は少しずつ埋まり厚くなる
    const idle = 14 + Math.round(60 * widening(t, sigma));
    for (let k = 0; k < quota; k++) {
      if (corner >= target - 1 && k >= idle) {
        break;
      }
      budget--;
      // 結晶から離れた蒸気は一様とみなし、近くの環だけを解く
      const limit = Math.min(RADIUS, tip + 64);
      const inner = w.ends[limit - 1];
      const outer = w.ends[limit];
      for (let i = inner; i < outer; i++) {
        vapor[i] = rho;
      }
      for (let i = 0; i < inner; i++) {
        if (solid[i]) {
          continue;
        }
        const here = vapor[i];
        let sum = here;
        for (let j = i * 6, e = j + 6; j < e; j++) {
          const m = near[j];
          sum += m < 0 ? rho : solid[m] ? here : vapor[m];
        }
        sum /= 7;
        next[i] = sum + (rho - sum) * eps;
      }
      [vapor, next] = [next, vapor];
      const frozen: Array<number> = [];
      const edge = w.ends[Math.min(RADIUS, tip + 1)];
      for (let i = 0; i < edge; i++) {
        const m = touch[i];
        if (m === 0 || solid[i]) {
          continue;
        }
        quasi[i] += (1 - kappa) * vapor[i];
        mass[i] += kappa * vapor[i];
        vapor[i] = 0;
        let sets = m > 3;
        if (m <= 2) {
          sets = quasi[i] >= beta;
        } else if (m === 3) {
          sets = quasi[i] >= 1;
          if (!sets && quasi[i] >= alpha) {
            let sum = 0;
            for (let j = i * 6, e = j + 6; j < e; j++) {
              if (near[j] >= 0 && !solid[near[j]]) {
                sum += vapor[near[j]];
              }
            }
            sets = sum < THETA;
          }
        }
        if (sets && norm[i] < RADIUS - 10 && norm[i] <= edgeOf) {
          frozen.push(i);
        } else {
          vapor[i] = mu * quasi[i] + GAMMA * mass[i];
          quasi[i] *= 1 - mu;
          mass[i] *= 1 - GAMMA;
        }
      }
      const at = when(s, Math.min(1, k / Math.max(idle, 60)), dh);
      for (const i of frozen) {
        freeze(i, at);
        if (norm[i] > tip) {
          tip = norm[i];
        }
        if (r[i] === 0 && q[i] > corner) {
          corner = q[i];
        }
      }
      if (frozen.length > 0) {
        around(frozen);
      }
    }
    const shut = pores(w, solid, tip);
    for (const i of shut) {
      freeze(i, when(s, 1, dh));
    }
    around(shut);
    // 埋めた所のあいだに、はしごの段のような細いすきまを残さない
    for (let pass = 0; pass < 4; pass++) {
      const narrow = slits(w, solid, tip);
      for (const i of narrow) {
        freeze(i, when(s, 1, dh));
      }
      around(narrow);
    }
    onProgress?.(crystal);
  }

  if (fate.goneAt !== null) {
    fade(w, solid, life, steps, fadeFrom, when);
  }
  return crystal;
}

/** いちばん大きかったときの形で、縁から何セル内側にあるか。枝の稜線の高さになる。 */
export function depths(w: Wedge, life: Float32Array): Float32Array {
  const out = new Float32Array(w.count);
  const seen = new Uint8Array(w.count);
  let ring: Array<number> = [];
  for (let i = 0; i < w.count; i++) {
    if (life[i * 4] > 1) {
      continue;
    }
    for (let k = i * 6; k < i * 6 + 6; k++) {
      if (w.near[k] >= 0 && life[w.near[k] * 4] > 1) {
        seen[i] = 1;
        ring.push(i);
        break;
      }
    }
  }
  for (let d = 1; ring.length > 0; d++) {
    const inner: Array<number> = [];
    for (const i of ring) {
      for (let k = i * 6; k < i * 6 + 6; k++) {
        const j = w.near[k];
        if (j >= 0 && !seen[j] && life[j * 4] <= 1) {
          seen[j] = 1;
          out[j] = d;
          inner.push(j);
        }
      }
    }
    ring = inner;
  }
  return out;
}

/** 痩せて中心から切り離された氷と、一列だけに細って目に見えない枝を拾う。 */
function strays(w: Wedge, ice: Uint8Array, touch: Uint8Array): Array<number> {
  const solid = ice.map((on, i) => {
    let firm = touch[i] >= 4;
    for (let k = i * 6; !firm && k < i * 6 + 6; k++) {
      firm = w.near[k] >= 0 && ice[w.near[k]] === 1 && touch[w.near[k]] >= 4;
    }
    return on && firm ? 1 : 0;
  });
  const held = new Uint8Array(w.count);
  const stack = [0];
  held[0] = 1;
  while (stack.length > 0) {
    const i = stack.pop() ?? 0;
    for (let k = i * 6; k < i * 6 + 6; k++) {
      const j = w.near[k];
      if (j >= 0 && solid[j] && !held[j]) {
        held[j] = 1;
        stack.push(j);
      }
    }
  }
  const out: Array<number> = [];
  for (let i = 0; i < w.count; i++) {
    if (ice[i] && !held[i]) {
      out.push(i);
    }
  }
  return out;
}

/** 氷に囲まれて外の空気から切り離された、小さな空きを拾う。 */
function pores(w: Wedge, solid: Uint8Array, tip: number): Array<number> {
  const end = w.ends[Math.min(w.radius, tip + 1)];
  const seen = new Uint8Array(end);
  const out: Array<number> = [];
  for (let from = 0; from < end; from++) {
    if (solid[from] || seen[from]) {
      continue;
    }
    const room = [from];
    seen[from] = 1;
    let open = false;
    for (let n = 0; n < room.length; n++) {
      for (let k = room[n] * 6; k < room[n] * 6 + 6; k++) {
        const j = w.near[k];
        if (j < 0 || j >= end) {
          open = true;
        } else if (!solid[j] && !seen[j]) {
          seen[j] = 1;
          room.push(j);
        }
      }
    }
    if (!open && room.length < PORE) {
      out.push(...room);
    }
  }
  return out;
}

/** 向かい合う氷のあいだの、格子の目 2 つまでの細いすきまを拾う。枝の付け根がくびれて、先だけが浮いて見えるのを防ぐ */
function slits(w: Wedge, solid: Uint8Array, tip: number): Array<number> {
  const out: Array<number> = [];
  const reach = (i: number, way: number): number => {
    let at = i;
    for (let n = 1; n <= 3; n++) {
      at = w.near[at * 6 + way];
      if (at < 0) {
        return 9;
      }
      if (solid[at]) {
        return n;
      }
    }
    return 9;
  };
  for (let i = 0; i < w.ends[Math.max(1, tip - 8)]; i++) {
    if (!solid[i] && [0, 1, 2].some((way) => reach(i, way) + reach(i, way + 3) <= 3)) {
      out.push(i);
    }
  }
  return out;
}

/** 縁からの深さの順に、氷の減りに合わせて消える時刻を割り当てる。 */
function fade(
  w: Wedge,
  solid: Uint8Array,
  life: Float32Array,
  steps: Array<Step>,
  from: number,
  when: (s: Step, sub: number, dh: number) => number,
): void {
  const depth = new Int32Array(w.count).fill(-1);
  let ring: Array<number> = [];
  for (let i = 0; i < w.count; i++) {
    if (!solid[i]) {
      continue;
    }
    for (let k = i * 6; k < i * 6 + 6; k++) {
      if (w.near[k] >= 0 && !solid[w.near[k]]) {
        depth[i] = 0;
        ring.push(i);
        break;
      }
    }
  }
  let deepest = 0;
  while (ring.length > 0) {
    const inner: Array<number> = [];
    for (const i of ring) {
      for (let k = i * 6; k < i * 6 + 6; k++) {
        const j = w.near[k];
        if (j >= 0 && solid[j] && depth[j] < 0) {
          depth[j] = depth[i] + 1;
          deepest = Math.max(deepest, depth[j]);
          inner.push(j);
        }
      }
    }
    ring = inner;
  }
  // 深さだけだと中心の一点に向かって一斉に消えるので、外側ほど早く消えるようにも効かせる
  let far = 1;
  for (let i = 0; i < w.count; i++) {
    if (solid[i]) {
      far = Math.max(far, w.q[i] + w.r[i]);
    }
  }
  const hold = new Float32Array(w.count);
  for (let i = 0; i < w.count; i++) {
    if (solid[i]) {
      hold[i] = 0.5 * (depth[i] / (deepest + 1)) + 0.5 * (1 - (w.q[i] + w.r[i]) / (far + 1));
    }
  }
  connect(w, solid, hold);
  const start = steps[Math.min(from, steps.length - 1)].r || 1;
  for (let i = 0; i < w.count; i++) {
    if (!solid[i]) {
      continue;
    }
    let n = from;
    while (n < steps.length - 1 && steps[n].r / start > 1 - hold[i]) {
      n++;
    }
    const a = steps[Math.max(from, n - 1)].r / start;
    const b = Math.max(0, steps[n].r / start);
    const sub = a > b ? (a - (1 - hold[i])) / (a - b) : 0;
    const prev = steps[Math.max(from, n - 1)];
    const at = when(prev, Math.min(1, Math.max(0, sub)), prev.h - steps[n].h);
    life[i * 4 + (life[i * 4 + 2] === NEVER ? 1 : 3)] = at;
  }
}

/** 根もとが先に消えて枝の先だけが宙に残らないように、中心へつながる道より長くは残さない。 */
function connect(w: Wedge, solid: Uint8Array, hold: Float32Array): void {
  const LEVELS = 512;
  const shelf: Array<Array<number>> = Array.from({ length: LEVELS + 1 }, () => []);
  const done = new Uint8Array(w.count);
  shelf[LEVELS].push(0);
  hold[0] = 1;
  for (let level = LEVELS; level >= 0; level--) {
    for (let i = shelf[level].pop(); i !== undefined; i = shelf[level].pop()) {
      if (done[i]) {
        continue;
      }
      done[i] = 1;
      hold[i] = Math.min(hold[i], level / LEVELS);
      for (let k = i * 6; k < i * 6 + 6; k++) {
        const j = w.near[k];
        if (j >= 0 && solid[j] && !done[j]) {
          shelf[Math.min(level, Math.floor(hold[j] * LEVELS))].push(j);
        }
      }
    }
  }
}
