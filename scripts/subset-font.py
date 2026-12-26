"""画面の文言に使う字だけを抜き出して、小さな書体を作る。

計器と操作は Zen Kaku Gothic New、手紙は Zen Old Mincho。
地名など、ここに入らない字は @fontsource の分割ファイルから必要な分だけ読む（src/ui/faces.ts）。
文言を変えたら: pip install fonttools brotli && python scripts/subset-font.py
"""

import json
import pathlib

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.merge import Merger

root = pathlib.Path(__file__).resolve().parent.parent
ja = json.loads((root / "src/text/ja.json").read_text())
wide = lambda s: {c for c in s if ord(c) > 0x2000}
everything = wide(json.dumps(ja, ensure_ascii=False)) | {chr(c) for c in range(0x20, 0x7F)} | set("−—℃　東京名大阪札幌市雪")
letter = wide(json.dumps([ja["letter"], ja["measure"], ja["number"], ja["notFound"]], ensure_ascii=False)) | set("−")

css = []
for family, pack, weight, chars in (
    ("Snow Sans", "zen-kaku-gothic-new", 400, everything),
    ("Snow Sans", "zen-kaku-gothic-new", 500, everything),
    ("Snow Mincho", "zen-old-mincho", 400, letter),
):
    files = root / f"node_modules/@fontsource/{pack}/files"
    have = set()
    names = ["latin", "japanese"]
    parts = [f for n in names if (f := files / f"{pack}-{n}-{weight}-normal.woff2").exists()]
    if len(parts) < 2:
        parts += sorted(files.glob(f"{pack}-[0-9]*-{weight}-normal.woff2"))
    out, n = [], 0
    for path in parts:
        font = TTFont(path)
        want = {ord(c) for c in chars} & set(font.getBestCmap()) - have
        if not want:
            continue
        options = subset.Options()
        options.layout_features = ["*"]
        options.notdef_outline = True
        cut = subset.Subsetter(options)
        cut.populate(unicodes=want)
        cut.subset(font)
        tmp = pathlib.Path(f"/tmp/{pack}-{weight}-{n}.ttf")
        n += 1
        font.flavor = None
        font.save(tmp)
        out.append(str(tmp))
        have |= want
    name = f"{family.lower().replace(' ', '-')}-{weight}.woff2"
    font = Merger().merge(out) if len(out) > 1 else TTFont(out[0])
    font.flavor = "woff2"
    font.save(root / "public/fonts" / name)
    ranges = ",".join(f"U+{c:x}" for c in sorted(have))
    css.append(
        f'@font-face {{\n  font-family: "{family}";\n  font-weight: {weight};\n  font-display: swap;\n'
        f'  src: url("/fonts/{name}") format("woff2");\n  unicode-range: {ranges};\n}}\n'
    )
    print(name, len(have), (root / "public/fonts" / name).stat().st_size, "ない字:", "".join(sorted(chars - {chr(c) for c in have})))
(root / "pages/fonts.css").write_text("/* scripts/subset-font.py が書き出す */\n" + "".join(css))
