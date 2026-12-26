/**
 * 六角格子の 1/12（鏡映つきの 30° のくさび）だけを持つ格子。
 * 結晶は六回対称なので、残りは近傍表の折り返しで表せる。
 */
export interface Wedge {
  radius: number;
  count: number;
  /** 6 近傍の添字。外に出るものは -1 */
  near: Int32Array;
  q: Int16Array;
  r: Int16Array;
  index: Int32Array;
  /** ends[n] = 半径 n までのセルの数 */
  ends: Int32Array;
}

const DIR = [
  [1, 0],
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
] as const;

/** 任意の軸座標を、くさび q >= r >= 0 へ折りたたむ。 */
export function fold(q: number, r: number): [number, number] {
  for (let i = 0; i < 6 && !(q >= 0 && r >= 0); i++) {
    [q, r] = [-r, q + r];
  }
  return q >= r ? [q, r] : [r, q];
}

export function makeWedge(radius: number): Wedge {
  const width = radius + 1;
  const index = new Int32Array(width * width).fill(-1);
  const qs: Array<number> = [];
  const rs: Array<number> = [];
  // 中心から外へ、六角の環ごとに並べる。成長中は内側の環だけを見ればよい
  const ends = new Int32Array(radius + 1);
  for (let norm = 0; norm <= radius; norm++) {
    for (let r = 0; r * 2 <= norm; r++) {
      index[(norm - r) * width + r] = qs.length;
      qs.push(norm - r);
      rs.push(r);
    }
    ends[norm] = qs.length;
  }
  const count = qs.length;
  const near = new Int32Array(count * 6);
  for (let i = 0; i < count; i++) {
    DIR.forEach(([dq, dr], k) => {
      const [q, r] = fold(qs[i] + dq, rs[i] + dr);
      near[i * 6 + k] = q + r > radius ? -1 : index[q * width + r];
    });
  }
  return { radius, count, near, q: Int16Array.from(qs), r: Int16Array.from(rs), index, ends };
}

export function cellAt(w: Wedge, q: number, r: number): number {
  const [a, b] = fold(q, r);
  return a + b > w.radius ? -1 : w.index[a * (w.radius + 1) + b];
}
