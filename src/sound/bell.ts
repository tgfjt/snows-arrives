/** 楽譜を鳴らす。録音も雑音も使わず、氷の倍音を足し合わせて作る。 */
import { TIMBRE } from "./score.ts";
import type { Note } from "./score.ts";

export interface Bell {
  /** 楽譜を差し替える */
  load(notes: Array<Note>): void;
  /** a から b まで動いたあいだに通りすぎた音符を鳴らす */
  pass(a: number, b: number): void;
  /** 触れて読んでいる高さの音を鳴らす */
  touch(u: number): void;
  close(): void;
}

/** 音の部品一式。OfflineAudioContext でも同じ音になる */
export function rig(ctx: BaseAudioContext): (n: Note, when: number, gain: number) => void {
  const out = new DynamicsCompressorNode(ctx, { threshold: -18, ratio: 5, attack: 0.004, release: 0.25 });
  const master = new GainNode(ctx, { gain: 1.5 });
  out.connect(master).connect(ctx.destination);
  const dry = new GainNode(ctx, { gain: 0.55 });
  const wet = new GainNode(ctx, { gain: 0.6 });
  dry.connect(out);
  const seconds = 4.2;
  const room = ctx.createBuffer(2, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  // 残響。反射をまばらな粒として置くので、鳴らしていないあいだは何も聞こえない
  for (let c = 0; c < 2; c++) {
    const data = room.getChannelData(c);
    let smooth = 0;
    for (let i = 0; i < data.length; i++) {
      const t = i / ctx.sampleRate;
      const x = Math.random() * 2 - 1;
      // 遠い反射ほど高い音を失う
      smooth += (x - smooth) * Math.max(0.06, 0.55 * Math.exp(-t * 1.3));
      data[i] = smooth * Math.exp(-t * 1.55) * Math.min(1, t / 0.03);
    }
  }
  const hall = new ConvolverNode(ctx, { buffer: room });
  // 雪は音を吸う。響きの低い側を細らせて、軽く残す
  const air = new BiquadFilterNode(ctx, { type: "highpass", frequency: 260 });
  hall.connect(air).connect(wet).connect(out);

  return (n, when, gain) => {
    const { parts, attack, bend } = TIMBRE[n.voice];
    const pan = new StereoPannerNode(ctx, { pan: n.pan });
    pan.connect(dry);
    pan.connect(hall);
    for (const [ratio, g, decay] of parts) {
      const f = n.f * ratio;
      if (f > 9000) {
        continue;
      }
      // 高い音は耳に立つので、少し引く
      const level = 0.2 * gain * n.v * g * Math.min(1, (900 / f) ** 0.35);
      const osc = new OscillatorNode(ctx, { frequency: f });
      const env = new GainNode(ctx, { gain: 0 });
      env.gain.setValueAtTime(0, when);
      env.gain.linearRampToValueAtTime(level, when + attack);
      env.gain.setTargetAtTime(0, when + attack, decay);
      if (bend) {
        osc.frequency.setValueAtTime(f, when);
        osc.frequency.exponentialRampToValueAtTime(f * (1 + bend), when + 0.12);
      }
      osc.connect(env).connect(pan);
      osc.start(when);
      // すっかり消えてから止める。途中で切ると、ぷつりと鳴る
      osc.stop(when + attack + decay * 8);
    }
  };
}

export async function openBell(): Promise<Bell> {
  const ctx = new AudioContext({ latencyHint: "interactive" });
  await ctx.resume();
  const strike = rig(ctx);
  let notes: Array<Note> = [];
  let recent: Array<number> = [];
  let touched = -1;
  const ring = (n: Note, gain: number, spread = 0): void => {
    const now = ctx.currentTime;
    recent = recent.filter((t) => now - t < 1);
    // 1 秒に 11 まで。速く落ちても、せき立てる音にしない
    if (recent.length >= 11 && n.voice !== "land") {
      return;
    }
    recent.push(now);
    strike(n, now + 0.005 + spread, gain * (1 - 0.045 * recent.length));
  };
  return {
    load(next) {
      notes = next;
      touched = -1;
    },
    pass(a, b) {
      if (a === b || Math.abs(b - a) > 0.3) {
        return;
      }
      const [lo, hi] = a < b ? [a, b] : [b, a];
      const hit = notes.filter((n) => n.u > lo && n.u <= hi && (a < b || n.voice !== "land"));
      // 一度に通りすぎた分は、間を置いて選ぶ
      const step = Math.max(1, Math.ceil(hit.length / 2));
      hit.filter((n, i) => i % step === 0 || n.voice === "land").forEach((n, i) => ring(n, 1, i * 0.04));
    },
    touch(u) {
      let best = -1;
      notes.forEach((n, i) => {
        if (n.voice !== "land" && (best < 0 || Math.abs(n.u - u) < Math.abs(notes[best].u - u))) {
          best = i;
        }
      });
      if (best >= 0 && best !== touched) {
        touched = best;
        ring(notes[best], 0.9);
      }
    },
    close() {
      void ctx.close();
    },
  };
}
