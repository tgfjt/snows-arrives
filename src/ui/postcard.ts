import { css } from "../core/strip.ts";
import type { Strip } from "../core/strip.ts";

const WIDE = 1080;
const TALL = 1350;

/** 共有するときに渡す絵。その空の色の上に、結晶と、場所と、日時を置く */
export async function postcard(
  crystal: HTMLCanvasElement,
  strip: Strip,
  heading: string,
  moment: string,
): Promise<File | null> {
  const c = document.createElement("canvas");
  c.width = WIDE;
  c.height = TALL;
  const ctx = c.getContext("2d");
  if (!ctx) {
    return null;
  }
  const sky = ctx.createLinearGradient(0, 0, 0, TALL);
  for (let i = 0; i <= 12; i++) {
    // 地上に近いところの明るい色まで使うと、結晶が沈む
    sky.addColorStop(i / 12, css(strip.colours[Math.round((i / 12) * (strip.colours.length - 1) * 0.8)]));
  }
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, WIDE, TALL);
  ctx.drawImage(crystal, 30, 50, WIDE - 60, WIDE - 60);
  ctx.fillStyle = "#f4f8fc";
  const { fontFamily } = getComputedStyle(document.body);
  ctx.font = `500 52px ${fontFamily}`;
  ctx.fillText(heading, 80, 1204);
  ctx.font = `400 34px ${fontFamily}`;
  ctx.fillText(moment, 80, 1264);
  const blob = await new Promise<Blob | null>((done) => {
    c.toBlob(done, "image/jpeg", 0.9);
  });
  return blob && new File([blob], "snow.jpg", { type: "image/jpeg" });
}
