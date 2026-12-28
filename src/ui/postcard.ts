import { t } from "../text/index.ts";

/** 絵の大きさ。画面と同じ単位で描き、2 倍の細かさで写す */
export const CARD = { width: 540, height: 675, dpr: 2 };

/** 共有するときに渡す絵。落ちてきた場所の空と雪の上に、結晶と、その由来を置く */
export async function postcard(
  scene: HTMLCanvasElement,
  ink: string,
  heading: string,
  moment: string,
  lines: Array<string>,
): Promise<File | null> {
  const ctx = scene.getContext("2d");
  if (!ctx) {
    return null;
  }
  ctx.scale(CARD.dpr, CARD.dpr);
  ctx.fillStyle = ink;
  const { fontFamily } = getComputedStyle(document.body);
  const write = (text: string, size: number, y: number, weight = 500): void => {
    ctx.font = `${weight} ${size}px ${fontFamily}`;
    ctx.fillText(text, 32, y);
  };
  write(heading, 27, 508);
  write(moment, 17, 538);
  for (const [i, line] of lines.entries()) {
    write(line, 17, 580 + i * 27);
  }
  ctx.textAlign = "right";
  ctx.font = `500 15px ${fontFamily}`;
  ctx.fillText(t("share.from"), CARD.width - 32, 508);
  const blob = await new Promise<Blob | null>((done) => {
    scene.toBlob(done, "image/jpeg", 0.92);
  });
  return blob && new File([blob], "snow.jpg", { type: "image/jpeg" });
}
