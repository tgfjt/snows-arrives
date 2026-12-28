import type { Look } from "../core/look.ts";
import { FIELD, QUAD, SCENE, SKY } from "./glsl.ts";
import { GRID } from "./plate.ts";

export interface Frame {
  width: number;
  height: number;
  dpr: number;
  look: Look;
  centre: [number, number];
  /** 結晶の画面上の半径 px と、その半径が何セルにあたるか */
  radius: number;
  cells: number;
  spin: number;
  /** 結晶の時刻 0..1 */
  now: number;
  /** 育つ途中で空気が変わった時刻。その跡が、重なった板の段差になる */
  rings: [number, number];
  /** 小さくなって角の取れた度合い 0..1 */
  worn: number;
  alive: number;
  /** 雪に着いて、斜面に倒れた度合い 0..1 */
  land: number;
  /** 融けきった雫の位置と半径 px。半径 0 なら無い */
  drop: [number, number, number];
  /** まわりの雪と雲が流れた量 px と、揺れの位相 */
  flow: number;
  sway: number;
  /** 雲の形を空ごとに変える数 */
  seed: number;
  /** 雲の中にいる度合い、下に雲海が見える度合い */
  fog: number;
  banks: number;
  /** 雲の底を見上げている度合い */
  under: number;
  /** 雲のない空と、雪のない山を見せる度合い */
  clear: number;
  /** 地平の縦の位置 0..1 */
  horizon: number;
  /** 地面の縁がある、縦の位置 px。見えないときは画面より下 */
  ground: number;
  /** 地面のぬれかた。0 = 雪、0.5 = 水をふくんだ雪、1 = 雨の水 */
  wet: number;
  /** 降っている雪と雨の濃さ 0..1 */
  snow: number;
  rain: number;
  /** 上の字の下端と下の字の上端 px、それぞれの字が濃いか */
  text: [number, number, number, number];
}
type Plate = Pick<Frame, "cells" | "now" | "rings" | "worn">;

export interface Stage {
  setCrystal(data: Float32Array): void;
  /** 前に頼んだ絵を、まだ描いている途中か。描くのが遅い端末で、仕事をためこまないために見る */
  readonly busy: boolean;
  draw(f: Frame): void;
  /** 空も雪も入った一枚を、好きな大きさで描いて写す。画面のほうは、続けて描き直すこと */
  scene(f: Frame): HTMLCanvasElement;
  /** 背景のない結晶だけの絵 */
  plate(f: Plate, look: Look, size: number): HTMLCanvasElement;
  destroy(): void;
}

/** 結晶のまわりに残す余白 */
const MARGIN = 1.16;
/** 氷の見えかた: 面の厚み、面ごとの明暗、縁の幅、縁の強さ */
const ICE: [number, number, number, number] = [0.62, 0.75, 2.4, 0.9];
const LIGHT: [number, number] = [-0.5, 0.85];
/** 空は小さく描いて引き伸ばす。もともとぼけているので、粗さは見えない */
const COARSE = 4;

type Value = number | ReadonlyArray<number>;
interface Program {
  use(textures: Record<string, WebGLTexture>, values: Record<string, Value>): void;
}

function program(gl: WebGL2RenderingContext, source: string): Program {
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
  const at = (name: string): WebGLUniformLocation | null => {
    if (!seen.has(name)) {
      seen.set(name, gl.getUniformLocation(p, name));
    }
    return seen.get(name) ?? null;
  };
  return {
    use(textures, values) {
      gl.useProgram(p);
      for (const [i, [name, t]] of Object.entries(textures).entries()) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, t);
        gl.uniform1i(at(name), i);
      }
      gl.activeTexture(gl.TEXTURE0);
      for (const [name, v] of Object.entries(values)) {
        if (typeof v === "number") {
          gl.uniform1f(at(name), v);
        } else if (v.length === 2) {
          gl.uniform2fv(at(name), [...v]);
        } else if (v.length === 3) {
          gl.uniform3fv(at(name), [...v]);
        } else {
          gl.uniform4fv(at(name), [...v]);
        }
      }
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

/** WebGL2 が使えなければ null */
export function makeStage(canvas: HTMLCanvasElement): Stage | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "low-power" });
  if (!gl) {
    return null;
  }
  const half = gl.getExtension("EXT_color_buffer_float") ?? gl.getExtension("EXT_color_buffer_half_float");
  const [inner, kind] = half ? ([gl.RGBA16F, gl.HALF_FLOAT] as const) : ([gl.RGBA8, gl.UNSIGNED_BYTE] as const);
  const field = program(gl, FIELD);
  const heaven = program(gl, SKY);
  const scene = program(gl, SCENE);
  const life = texture(gl, gl.NEAREST);
  gl.texImage2D(
    gl.TEXTURE_2D,
    0,
    gl.RGBA32F,
    GRID,
    GRID,
    0,
    gl.RGBA,
    gl.FLOAT,
    new Float32Array(GRID * GRID * 4).fill(9),
  );
  const target = texture(gl, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
  const air = texture(gl, gl.LINEAR, gl.LINEAR_MIPMAP_LINEAR);
  const buffer = gl.createFramebuffer();
  let fence: WebGLSync | null = null;
  /** 画面の外へ描いているときの、描き先 */
  let sheetFrame: WebGLFramebuffer | null = null;

  /** テクスチャーの中へ描き、縮めた写しも作る */
  const into = (t: WebGLTexture, w: number, h: number, fresh: boolean, act: () => void): void => {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    if (fresh) {
      gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, gl.RGBA, kind, null);
    }
    gl.bindTexture(gl.TEXTURE_2D, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, buffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.viewport(0, 0, w, h);
    act();
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, sheetFrame);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.generateMipmap(gl.TEXTURE_2D);
  };

  let size = 0;
  let version = 0;
  /** いま target にある場: 何番目の結晶を、どの時刻で、中心から何セルまで描いたか */
  let drawn = { version: -1, now: 0, span: 1 };
  const paintField = (cells: number, now: number, wide: number): void => {
    const want = wide > 640 ? 1024 : 512;
    const span = cells * MARGIN;
    // 見分けのつかない違いでは描き直さない
    const same = drawn.version === version && want === size && Math.abs(now - drawn.now) < 1 / 3000;
    if (same && Math.abs(span / drawn.span - 1) < 0.004) {
      return;
    }
    into(target, want, want, want !== size, () =>
      field.use({ uLife: life }, { uSize: want, uSpan: span, uNow: now, uCells: cells }),
    );
    drawn = { version, now, span };
    size = want;
  };

  let aired = "";
  let airSize = "";
  const paintSky = (f: Frame): void => {
    const w = Math.ceil((f.width * Math.min(2, f.dpr)) / COARSE);
    const h = Math.ceil((f.height * Math.min(2, f.dpr)) / COARSE);
    const { zen, mid, glow, top, side, deep, glowing } = f.look;
    const values = {
      uZen: zen,
      uMid: mid,
      uGlow: glow,
      uTop: top,
      uSide: side,
      uDeep: deep,
      uGlowing: glowing,
      uGrid: [w, h],
      uRatio: f.width / f.height,
      uHor: f.horizon,
      uFog: f.fog,
      uBanks: f.banks,
      uUnder: f.under,
      uSeed: f.seed,
      uSunX: 0.62,
      // 雲は遠いので、手前の雪よりずっと遅く動く
      uFlow: f.flow * 0.0009,
    };
    // 雲がほとんど動いていないあいだは、前の絵を使う
    const key = JSON.stringify(values, (_, v: unknown) => (typeof v === "number" ? Math.round(v * 500) : v));
    if (key === aired) {
      return;
    }
    aired = key;
    const fresh = airSize !== `${w}x${h}`;
    airSize = `${w}x${h}`;
    into(air, w, h, fresh, () => heaven.use({}, values));
  };

  const paint = (f: Frame, plate = 0): void => {
    paintSky(f);
    paintField(f.cells, f.now, f.radius * MARGIN * 2 * f.dpr);
    gl.viewport(0, 0, Math.round(f.width * f.dpr), Math.round(f.height * f.dpr));
    scene.use(
      { uField: target, uSky: air },
      {
        uView: [f.width, f.height],
        uDpr: f.dpr,
        uCentre: f.centre,
        uLight: LIGHT,
        uLamp: f.look.lamp,
        uGlow: f.look.glow,
        uMid: f.look.mid,
        uLit: f.look.lit,
        uShade: f.look.shade,
        uDark: f.look.dark,
        uHalf: (drawn.span * f.radius) / f.cells,
        uCell: f.radius / f.cells,
        uSize: size,
        uSpin: f.spin,
        uAlive: f.alive,
        uWorn: f.worn,
        uLand: f.land,
        uDrop: f.drop,
        uSeed: f.seed,
        uFlow: f.flow,
        uSway: f.sway,
        uSnow: f.snow,
        uRain: f.rain,
        uWet: f.wet,
        uClear: f.clear,
        uBase: f.under,
        uGround: f.ground,
        uText: f.text,
        uRing: [...f.rings, 0],
        uLook: ICE,
        uPlate: plate,
      },
    );
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };

  return {
    setCrystal(data) {
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, life);
      gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, GRID, GRID, gl.RGBA, gl.FLOAT, data);
      version++;
    },
    get busy() {
      return fence !== null && gl.getSyncParameter(fence, gl.SYNC_STATUS) === gl.UNSIGNALED && !gl.isContextLost();
    },
    draw(f) {
      const w = Math.round(f.width * f.dpr);
      const h = Math.round(f.height * f.dpr);
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      paint(f);
      gl.deleteSync(fence);
      fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
    },
    scene(f) {
      canvas.width = Math.round(f.width * f.dpr);
      canvas.height = Math.round(f.height * f.dpr);
      paint(f);
      const out = document.createElement("canvas");
      out.width = canvas.width;
      out.height = canvas.height;
      out.getContext("2d")?.drawImage(canvas, 0, 0);
      return out;
    },
    plate(p, look, n) {
      const f: Frame = {
        ...p,
        // 空の暖かい光が氷に濁って写らないように、青白い光だけで照らす
        look: { ...look, glow: look.mid, lamp: [0.94, 0.98, 1] },
        width: n,
        height: n,
        dpr: 1,
        centre: [n / 2, n / 2],
        radius: n / 2 / MARGIN,
        spin: Math.PI / 6,
        alive: 1,
        land: 0,
        drop: [0, 0, 0],
        flow: 0,
        sway: 0,
        seed: 2.3,
        fog: 0,
        banks: 0,
        under: 0,
        clear: 0,
        horizon: 0.72,
        ground: 9e4,
        wet: 0,
        snow: 0,
        rain: 0,
        text: [-9e3, 9e4, 0, 0],
      };
      const sheet = texture(gl, gl.NEAREST);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, n, n, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      sheetFrame = gl.createFramebuffer();
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheetFrame);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, sheet, 0);
      // 黒い地と白い地の上に描いた差から、どれだけ向こうが透けるかを求める
      const [black, white] = [1, 2].map((ground) => {
        paint(f, ground);
        const pixels = new Uint8Array(n * n * 4);
        gl.readPixels(0, 0, n, n, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels;
      });
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.deleteFramebuffer(sheetFrame);
      sheetFrame = null;
      gl.deleteTexture(sheet);
      const image = new ImageData(n, n);
      for (let y = 0; y < n; y++) {
        for (let x = 0; x < n; x++) {
          const i = ((n - 1 - y) * n + x) * 4;
          const alpha = 255 - Math.max(0, Math.min(255, white[i + 1] - black[i + 1]));
          const k = alpha > 0 ? 255 / alpha : 0;
          image.data.set([black[i] * k, black[i + 1] * k, black[i + 2] * k, alpha < 5 ? 0 : alpha], (y * n + x) * 4);
        }
      }
      const out = document.createElement("canvas");
      out.width = n;
      out.height = n;
      out.getContext("2d")?.putImageData(image, 0, 0);
      return out;
    },
    destroy() {
      gl.getExtension("WEBGL_lose_context")?.loseContext();
    },
  };
}
