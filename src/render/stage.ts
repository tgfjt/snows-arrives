import { STRIP, VIEW as SEE } from "../core/strip.ts";
import type { Rgb, Strip } from "../core/strip.ts";
import { GRID } from "./plate.ts";
import { FIELD, FOG, QUAD, RINGS, VIEW } from "./shaders.ts";

type Box = [number, number, number, number];
export interface Frame {
  width: number;
  height: number;
  dpr: number;
  centre: [number, number];
  /** 結晶の画面上の半径 px と、その半径が何セルにあたるか */
  radius: number;
  cells: number;
  spin: number;
  /** 背景に見えている空の位置 0..1（0 = 雲のてっぺん、1 = 地上） */
  at: number;
  /** 結晶の時刻 0..1 */
  now: number;
  /** まわりの雪と霧が流れた量 px */
  flow: number;
  /** 雲の形を空ごとに変える数 */
  seed: number;
  /** 速く落ちるときの、雪の伸び */
  streak: number;
  /** 揺れの位相 */
  sway: number;
  /** 触れて読んでいる高さ 0..1 と、その効きぐあい */
  read: number;
  reading: number;
  /** 段の数（250m ごと） */
  steps: number;
  melt: number;
  /** 積もった雪の縁がある、画面の縦の位置 px。雪が見えないときは画面より下 */
  ground: number;
  /** 晴れた日の日の位置 px と明るさ */
  sun: [number, number, number];
  /** 低い日が地平を焼く度合い 0..1 */
  warm: number;
  /** 低い日の色が雲を染める度合い 0..1 */
  dawn: number;
  /** 結晶が消えたあとの、光の粒の進みぐあい 0..1 */
  spark: number;
  /** 遠くの山がせり上がった度合い 0..1 */
  hill: number;
  /** 着いたときに舞う粉雪の進みぐあい 0..1 */
  puff: number;
  /** 空を暗く静かにしておく、字のある場所（左・上・右・下 px） */
  text: [Box, Box, Box];
  alive: number;
  light: [number, number];
}

const NOWHERE: Box = [-9e3, -9e3, -9e3, -9e3];
/** 結晶のまわりに残す余白 */
const MARGIN = 1.16;

export interface Stage {
  setCrystal(data: Float32Array): void;
  /** 空を替える。ms をかけて、前の空から移り変わる */
  setSky(strip: Strip, air: Uint8Array, ms: number): void;
  /** 空が移り変わっている途中か */
  readonly fading: boolean;
  /** 前に頼んだ絵を、まだ描いている途中か。描くのが遅い端末で、仕事をためこまないために見る */
  readonly busy: boolean;
  draw(f: Frame): void;
  /** 空も雪も入った一枚を、好きな大きさで描いて写す。画面のほうは、続けて描き直すこと */
  scene(f: Frame): HTMLCanvasElement;
  /** 背景のない結晶だけの絵 */
  plate(f: Pick<Frame, "cells" | "now" | "steps" | "melt">, size: number, spin?: number): HTMLCanvasElement;
  /** 紙に刷るための線の絵 */
  rings(f: Pick<Frame, "cells" | "now" | "steps">, size: number): HTMLCanvasElement;
  destroy(): void;
}

type Uniforms = (name: string) => WebGLUniformLocation | null;

function program(gl: WebGL2RenderingContext, source: string): { use: () => void; at: Uniforms } {
  const p = gl.createProgram();
  for (const [kind, text] of [
    [gl.VERTEX_SHADER, QUAD],
    [gl.FRAGMENT_SHADER, source],
  ] as const) {
    const s = gl.createShader(kind);
    if (!s) {
      throw new Error("shader");
    }
    gl.shaderSource(s, text);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) {
      throw new Error(gl.getShaderInfoLog(s) ?? "shader");
    }
    gl.attachShader(p, s);
  }
  gl.linkProgram(p);
  const seen = new Map<string, WebGLUniformLocation | null>();
  return {
    use: () => gl.useProgram(p),
    at: (name) => {
      if (!seen.has(name)) {
        seen.set(name, gl.getUniformLocation(p, name));
      }
      return seen.get(name) ?? null;
    },
  };
}

function texture(gl: WebGL2RenderingContext, filter: number, min = filter): WebGLTexture {
  const t = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, min);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

/** 画面での大きさに見合う、場の細かさ */
const fine = (wide: number): number => (wide > 640 ? 1024 : 512);

/** WebGL2 が使えなければ null */
export function makeStage(canvas: HTMLCanvasElement): Stage | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) {
    return null;
  }
  const half = gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float");
  const [inner, kind] = half ? ([gl.RGBA16F, gl.HALF_FLOAT] as const) : ([gl.RGBA8, gl.UNSIGNED_BYTE] as const);
  const field = program(gl, FIELD);
  const mist = program(gl, FOG);
  const view = program(gl, VIEW);
  const life = texture(gl, gl.NEAREST);
  const nothing = new Float32Array(GRID * GRID * 4).fill(9);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA32F, GRID, GRID, 0, gl.RGBA, gl.FLOAT, nothing);
  const colours = texture(gl, gl.LINEAR);
  const air = texture(gl, gl.LINEAR);
  const target = texture(gl, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
  const fog = texture(gl, gl.LINEAR);
  const buffer = gl.createFramebuffer();
  let glow: Rgb = [1, 1, 1];
  let day = 1;
  let snow: Strip["snow"] = { lit: [1, 1, 1], shade: [1, 1, 1] };
  /** 空の色と、光と、雪の色をひと続きに並べたもの。移り変わりは、この数の並びを混ぜるだけ */
  let from: Float32Array | null = null;
  let to: Float32Array | null = null;
  let shown: Float32Array | null = null;
  let began = 0;
  let lasts = 0;

  let fence: WebGLSync | null = null;

  const paintSky = (): void => {
    if (!to || lasts < 0) {
      return;
    }
    const p = lasts > 0 && from ? Math.min(1, (performance.now() - began) / lasts) : 1;
    const k = p * p * (3 - 2 * p);
    const [a, b] = [from ?? to, to];
    const now = b.map((x, i) => a[i] + (x - a[i]) * k);
    shown = now;
    if (p >= 1) {
      lasts = -1;
    }
    const n = STRIP * 4;
    const rgb = (i: number): Rgb => [now[n + i], now[n + i + 1], now[n + i + 2]];
    glow = rgb(0);
    snow = { lit: rgb(3), shade: rgb(6) };
    day = now[n + 9];
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, colours);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, STRIP, 1, 0, gl.RGBA, gl.FLOAT, now.subarray(0, n));
  };
  let size = 0;
  let fogged = "";
  /** いま target にある場: 何番目の結晶を、どの時刻で、中心から何セルまで描いたか */
  let drawn = { version: -1, now: 0, span: 1 };
  let version = 0;

  const paintField = (cells: number, now: number, want: number): void => {
    const span = cells * MARGIN;
    gl.activeTexture(gl.TEXTURE0);
    // 見分けのつかない違いでは描き直さない
    const same = drawn.version === version && want === size && Math.abs(now - drawn.now) < 1 / 3000;
    if (same && Math.abs(span / drawn.span - 1) < 0.004) {
      return;
    }
    drawn = { version, now, span };
    gl.bindTexture(gl.TEXTURE_2D, target);
    if (want !== size) {
      size = want;
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, size, size, 0, gl.RGBA, kind, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target, 0);
    gl.viewport(0, 0, size, size);
    field.use();
    gl.bindTexture(gl.TEXTURE_2D, life);
    gl.uniform1i(field.at("uLife"), 0);
    gl.uniform1f(field.at("uSize"), size);
    gl.uniform1f(field.at("uSpan"), span);
    gl.uniform1f(field.at("uNow"), now);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.bindTexture(gl.TEXTURE_2D, target);
    gl.generateMipmap(gl.TEXTURE_2D);
  };

  const paintFog = (f: Frame): void => {
    const w = Math.ceil(f.width / 6);
    const h = Math.ceil(f.height / 6);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, fog);
    if (fogged !== `${w}x${h}`) {
      fogged = `${w}x${h}`;
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, gl.RGBA, kind, null);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, fog, 0);
    gl.viewport(0, 0, w, h);
    mist.use();
    gl.uniform2f(mist.at("uView"), f.width, f.height);
    gl.uniform2f(mist.at("uGrid"), w, h);
    gl.uniform2f(mist.at("uLight"), ...f.light);
    gl.uniform1f(mist.at("uFlow"), f.flow);
    gl.uniform1f(mist.at("uSeed"), f.seed);
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  };

  const paint = (f: Frame, plate: boolean): void => {
    if (!plate) {
      paintFog(f);
    }
    paintField(f.cells, f.now, fine(f.radius * MARGIN * 2 * f.dpr));
    gl.viewport(0, 0, Math.round(f.width * f.dpr), Math.round(f.height * f.dpr));
    view.use();
    for (const [i, name, tex] of [
      [0, "uField", target],
      [1, "uStrip", colours],
      [2, "uAir", air],
      [3, "uFog", fog],
    ] as const) {
      gl.activeTexture(gl.TEXTURE0 + i);
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.uniform1i(view.at(name), i);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform2f(view.at("uView"), f.width, f.height);
    gl.uniform2f(view.at("uCentre"), ...f.centre);
    gl.uniform2f(view.at("uLight"), ...f.light);
    gl.uniform3f(view.at("uGlow"), ...glow);
    gl.uniform3f(view.at("uLit"), ...snow.lit);
    gl.uniform3f(view.at("uShade"), ...snow.shade);
    gl.uniform3f(view.at("uSun"), ...f.sun);
    gl.uniform4fv(view.at("uText"), f.text.flat());
    const ones: Record<string, number> = {
      uDpr: f.dpr,
      uHalf: (drawn.span * f.radius) / f.cells,
      uCell: f.radius / f.cells,
      uSize: size,
      uCells: f.cells,
      uSpin: f.spin,
      uAt: f.at,
      uSee: SEE,
      uFlow: f.flow,
      uStreak: f.streak,
      uSway: f.sway,
      uDay: day,
      uRead: f.read,
      uReading: f.reading,
      uSteps: f.steps,
      uMelt: f.melt,
      uGround: f.ground,
      uHill: f.hill,
      uWarm: f.warm,
      uDawn: f.dawn,
      uSpark: f.spark,
      uPuff: f.puff,
      uAlive: f.alive,
      uPlate: plate ? 1 : 0,
    };
    for (const [name, v] of Object.entries(ones)) {
      gl.uniform1f(view.at(name), v);
    }
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  /** 画面の外に描いて、ふつうの canvas に写す */
  const aside = (n: number, f: Pick<Frame, "cells" | "now">, act: () => void): HTMLCanvasElement => {
    // 結晶の場は先に描いておく。act の中では控えが使われ、描き先は変わらない
    paintField(f.cells, f.now, fine(n));
    const sheet = texture(gl, gl.NEAREST);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0);
    act();
    const pixels = new Uint8ClampedArray(n * n * 4);
    gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(sheet);
    const out = document.createElement("canvas");
    out.width = n;
    out.height = n;
    const flipped = new ImageData(n, n);
    for (let y = 0; y < n; y++) {
      for (let x = 0; x < n; x++) {
        const from = ((n - 1 - y) * n + x) * 4;
        const alpha = pixels[from + 3];
        const k = alpha > 0 ? 255 / alpha : 0;
        flipped.data.set([pixels[from] * k, pixels[from + 1] * k, pixels[from + 2] * k, alpha], (y * n + x) * 4);
      }
    }
    out.getContext("2d")?.putImageData(flipped, 0, 0);
    return out;
  };

  return {
    setCrystal(data) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, life);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID, GRID, gl.RGBA, gl.FLOAT, data);
      version++;
    },
    setSky(strip, bands, ms) {
      from = shown;
      to = new Float32Array([
        ...strip.colours.flatMap((c, i) => [...c, strip.cloud[i]]),
        ...strip.light,
        ...strip.snow.lit,
        ...strip.snow.shade,
        strip.day,
      ]);
      began = performance.now();
      lasts = ms;
      paintSky();
      gl.bindTexture(gl.TEXTURE_2D, air);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, STRIP, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, bands);
    },
    get busy() {
      return fence !== null && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED && !gl.isContextLost();
    },
    get fading() {
      return lasts >= 0;
    },
    draw(f) {
      const w = Math.round(f.width * f.dpr);
      const h = Math.round(f.height * f.dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      paintSky();
      paint(f, false);
      gl.deleteSync(fence);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    },
    scene(f) {
      canvas.width = Math.round(f.width * f.dpr);
      canvas.height = Math.round(f.height * f.dpr);
      paintSky();
      paint(f, false);
      const out = document.createElement("canvas");
      out.width = canvas.width;
      out.height = canvas.height;
      out.getContext("2d")?.drawImage(canvas, 0, 0);
      return out;
    },
    plate(f, n, spin = Math.PI / 6) {
      const whole: Frame = {
        ...f,
        width: n,
        height: n,
        dpr: 1,
        centre: [n / 2, n / 2],
        radius: n / 2 / MARGIN,
        spin,
        at: 1,
        flow: 0,
        seed: 0,
        text: [NOWHERE, NOWHERE, NOWHERE],
        ground: 9e4,
        hill: 0,
        warm: 0,
        dawn: 0,
        spark: 0,
        sun: [0, 0, 0],
        puff: 0,
        streak: 0,
        sway: 0,
        read: 1,
        reading: 0,
        alive: 1,
        light: [-0.5, 0.75],
      };
      return aside(n, whole, () => paint(whole, true));
    },
    rings(f, n) {
      const lines = program(gl, RINGS);
      return aside(n, f, () => {
        gl.activeTexture(gl.TEXTURE0);
        gl.viewport(0, 0, n, n);
        lines.use();
        gl.bindTexture(gl.TEXTURE_2D, target);
        gl.uniform1i(lines.at("uField"), 0);
        gl.uniform2f(lines.at("uView"), n, n);
        gl.uniform1f(lines.at("uSteps"), f.steps);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      });
    },
    destroy() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
