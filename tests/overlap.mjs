// 字、ボタン、通知、結晶が重ならず、画面からはみ出さないかを調べる
import { falling, resting } from "../src/ui/spot.ts";

/** 画面にある字とボタンの場所を測る */
export const measure = (p) =>
  p.evaluate(() => {
    const out = [];
    const add = (sel, kind) => {
      for (const e of document.querySelectorAll(sel)) {
        if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
        let rs;
        if (kind === "text") {
          const g = document.createRange();
          g.selectNodeContents(e);
          rs = [...g.getClientRects()].filter((r) => r.width > 1);
        } else rs = [e.getBoundingClientRect()];
        if (!rs.length) continue;
        const r = {
          l: Math.min(...rs.map((q) => q.left)),
          t: Math.min(...rs.map((q) => q.top)),
          r: Math.max(...rs.map((q) => q.right)),
          b: Math.max(...rs.map((q) => q.bottom)),
        };
        out.push({
          sel,
          text: e.innerText?.slice(0, 14) ?? "",
          rects: rs.map((q) => [q.left, q.top, q.right, q.bottom]),
          ...r,
          over: e.scrollWidth > e.clientWidth + 1 && getComputedStyle(e).display !== "inline",
        });
      }
    };
    for (const s of [".where span", ".time span", "p.time", ".status", ".say", ".facts", ".end h2", ".why", ".seeking"])
      add(s, "text");
    for (const s of [".more a", ".number", ".hold", ".two button", ".end .main", ".toast", ".sound"]) add(s, "box");
    const hb = document.querySelector(".sky > header").getBoundingClientRect().bottom,
      bl = document.querySelector(".end .block")?.getBoundingClientRect();
    const lw = document.querySelector(".low")?.getBoundingClientRect();
    return {
      words: { from: hb, low: lw ? lw.top - 14 : 1e4, right: lw?.right ?? 0 },
      out,
      W: document.querySelector("canvas.view").getBoundingClientRect().width,
      H: document.querySelector("canvas.view").getBoundingClientRect().height,
      hb,
      bl: bl && { top: bl.top, right: bl.right },
      iw: innerWidth,
      ih: innerHeight,
      sw: document.documentElement.scrollWidth,
    };
  });
/** 重なりとはみ出し。end は結末の画面か、big は結晶がいちばん大きくなりうる場面か */
export const faults = (m, end, big) => {
  const f = [];
  if (m.sw > m.iw + 1) f.push("横にはみ出す");
  const c = end ? m.bl && resting(m.W, m.H, m.hb, m.bl) : falling(m.W, m.H, m.words);
  for (const a of m.out) {
    if (a.l < -1 || a.r > m.iw + 1 || a.t < -1 || a.b > m.ih + 1)
      f.push(`${a.sel}「${a.text}」画面の外 ${[a.l, a.t, a.r, a.b].map(Math.round)}`);
    if (a.over) f.push(`${a.sel}「${a.text}」字があふれる`);
    if (c && big)
      for (const [l, t, r, bb] of a.rects) {
        const dx = Math.max(l - c.x, 0, c.x - r),
          dy = Math.max(t - c.y, 0, c.y - bb);
        const d = c.r * (end ? 1 : 1) - Math.hypot(dx, end ? dy / (dy > 0 && t > c.y ? 0.6 : 0.95) : dy);
        if (d > 0) {
          f.push(`${a.sel}「${a.text}」結晶に ${Math.round(d)}`);
          break;
        }
      }
  }
  for (let i = 0; i < m.out.length; i++)
    for (let j = i + 1; j < m.out.length; j++) {
      const a = m.out[i],
        q = m.out[j];
      if (Math.min(a.r, q.r) - Math.max(a.l, q.l) > 1 && Math.min(a.b, q.b) - Math.max(a.t, q.t) > 1)
        f.push(`${a.sel}×${q.sel}`);
    }
  return f;
};

/** 語の途中で行が折れている所。句読点、空白、助詞のあとで折れるのはよい */
export const torn = (p, root = "body") =>
  p.evaluate((root) => {
    const out = new Set();
    const walk = document.createTreeWalker(document.querySelector(root), NodeFilter.SHOW_TEXT);
    const g = document.createRange();
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const e = n.parentElement;
      if (!n.data.trim() || e.closest("script, style, .sr, label.sr")) continue;
      if (!e.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      let before = null;
      for (let i = 0; i < n.data.length; i++) {
        g.setStart(n, i);
        g.setEnd(n, i + 1);
        const r = g.getBoundingClientRect();
        if (!r.width) continue;
        if (before && r.top > before.top + 4) {
          const [a, b] = [n.data.slice(0, i), n.data.slice(i)];
          const good =
            /[\s、。」）・\u200B]$/.test(a) ||
            /^[\s（「]/.test(b) ||
            (/([はがをでにとのへも]|から|まで)$/.test(a) && /^[\p{Script=Han}\p{Script=Katakana}\d−]/u.test(b));
          if (!good) out.add(`「${a.slice(-8)}／${b.slice(0, 8)}」`);
        }
        before = r;
      }
    }
    return [...out];
  }, root);
