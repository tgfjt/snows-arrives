# 頭上の雪

**実際の気温と湿度から、いまこの空に降る雪の結晶をたどる。**

![長岡の空で育った結晶。触れた高さまで巻き戻り、いちばん大きかったときの輪郭が残る](docs/reading.jpg)

雪の結晶の形は、落ちてくるあいだに通った空の気温と湿り気で決まる。中谷宇吉郎は、これを「雪は天から送られた手紙」と言った。このアプリは、頭上の空の気温と湿度を高さごとに取り寄せ、その空のとおりに結晶を育てる。スクロールすると、その結晶と一緒に落ちる。地上に着くと、結晶がどこで何を経たのかが縦書きの手紙になる。

[落ちる様子の動画（音つき、30 秒）](docs/fall.mp4) / [ブラウザをどう使ったか](PITCH.md)

| 夜明けの札幌 | 途中で消えた雪 | 電話 |
|---|---|---|
| ![](docs/dawn.jpg) | ![](docs/gone.jpg) | ![](docs/phone.jpg) |

## 使い方

- **落ちる**: スクロールする。手を離しているあいだは、本物の雪と同じ秒速 0.6m で落ちつづける
- **読む**: 着いた結晶に触れる。その枝ができた高さまで結晶が巻き戻り、手紙の中の、その高さの行だけが濃く残る
- **場所と日付を選ぶ**: 左上の地名を押す。帯は一週間ぶんの空で、白い所は雪のまま届く時刻
- **標本箱に収める**: 結晶を、そのときの空の記録ごと残す。標本箱は `/box` という別のページにある
- **送る**: 空の記録をまるごと入れたリンクを渡す。受け取った人は、同じ空を同じ結晶と落ちる
- **音**: 右上の印。通りすぎた高さの気温と湿り気で、鳴る音が決まる。初めは鳴らない
- **印刷**: 結晶の図と手紙が A5 一枚になる

キーボードだけでも使える。動きを減らす設定では、手を止めれば完全に止まる。一度開けば、通信がなくても動く。

アカウントも API キーも要らない。標本と選んだ場所は、このブラウザの中にだけ残る。位置情報は「いまいる場所の空」を押したときだけ求め、およそ 1km に丸めて気象データの問い合わせにだけ使う。

## ビルド

Node 24.22 以上（または 26.12 以上）と pnpm が要る。

```sh
pnpm install
pnpm run build     # dist/client に静的なファイルができる
pnpm run preview   # ビルドしたものを手元で開く
pnpm run dev       # 開発用
```

確かめるとき:

```sh
pnpm run check                          # 書式・静的検査・型。警告も失敗にする
pnpm run test                           # 空の計算、結晶、手紙、色、音の試験（35 件）
pnpm run build && node tests/walk.mjs   # 本物のブラウザで 35 項目を操作する
```

`tests/walk.mjs` は Playwright の Chromium を使う。なければ `pnpm exec playwright install chromium` で入る。`node tests/walk.mjs 標本箱 送る` のように項目を選べ、`LANES=3` を付けると三つずつ並べて走る。

## 文言を変える

画面に出る文言は、読み上げ用の名前、ページの題と説明、ホーム画面に置いたときの名前も含めて、すべて `src/text/ja.json` にある。ほかのファイルに直す所はない。地名だけは別で、`src/data/zones.json` と `public/places.json` にある。

- `{height}` のような波かっこは、アプリが値を入れる所。名前は変えず、位置は自由に動かしてよく、要らなければ消してもよい。文ごとに使える名前は `src/text/index.ts` の `SLOTS` にあり、知らない名前を書くと `pnpm run test` が失敗する
- `[ ]` で囲んだ文は、一つの要素が画面の一行になる。行は増やしても減らしてもよい。ただし `number.digits`（〇から九）と `date.weekdays`（日曜から土曜）は、数と順番を変えない
- `places.source` の `<openMeteo>…</openMeteo>` などは、囲んだ所がリンクになる
- `date.*` は漢数字と組み合わせて、`measure.*` は手紙や高度の文に入れて使う部品

変えたあとは、`python3 scripts/subset-font.py`（fonttools と brotli が要る）で書体を作り直す。作り直さなくても表示はされるが、新しい字だけ遅れて書体が当たる。`node tests/walk.mjs 大きさ` で、長くなった文が画面からはみ出さないかを確かめられる。

## しくみ

- **Void**（VoidZero の `void` 1.20）と Vite+、Svelte 5、TypeScript。静的な出力で、サーバーはない
- 空は NOAA の GFS モデル。Open-Meteo の API を先に試し、だめなら Open-Meteo が AWS に公開している同じデータをブラウザが直接読む
- 結晶は Gravner–Griffeath の模型を Web Worker で計算し、WebGL2 で描く
- 色は `src/core/strip.ts` が、太陽の高さと雲から計算する。決め打ちの配色はない
- 動きは `src/ui/descent.ts` のひとつの速度から決まる。結晶、背景の雪、雲、音は、すべてこの速度に従う
- 標本は IndexedDB、通信のないときの控えは Service Worker

`src/text` が文言、`src/core` が計算、`src/data` が空と地名、`src/render` が絵、`src/sound` が音、`src/ui` が画面。

## 強みと弱み（正直な見解）

**強いところ**

- 絵が飾りではない。気温と湿度が変われば、枝の形も、空の色も、音も、手紙の文も変わる
- 毎日空が違うので、来週開けば別の結晶になる。夏や南の土地でも、上空では雪が生まれて雨になる
- リンクに空そのものが入るので、配信が終わっても同じ結晶が育つ

**弱いところ**

- 観測ではなく予報モデルの空。升目はおよそ 25km で、山や谷ひとつの違いは映らない
- 結晶の成長は単純化している。一粒がひとつの結晶のまま落ちると見なし、結晶どうしの絡まりや、風で横に流されることは入れていない
- 雪のほとんど生まれない日や土地では、見るものが少ない。その場合は、次の雪か、雪の降る土地へ案内する
- 高さが 600px に満たない電話では、着いた結晶が小さく、指で枝を狙いにくい
- 縦書きの日本語だけ。英語版はない
- 同じものを探したが見つからなかった（[UNIQUENESS.md](UNIQUENESS.md)）。ただし、存在しないことの証明ではない

## まだ人の手が要ること

作業した環境では確かめられなかったこと。確かめ方は [NEEDS_HUMAN.md](NEEDS_HUMAN.md) にある。

1. Open-Meteo の API との実通信（二つ目の経路は、実通信で動いた）
2. 過去の日付を選んだときの実通信
3. Safari（macOS・iOS）と Firefox。試したのは Chromium だけ
4. GPU のある実機での滑らかさ
5. VoiceOver の実際の読み上げ
6. 音の聞こえ方
7. 本物の位置情報の許可と、電話の共有の画面
8. 公開。どこにも公開していない

## 文書

[PITCH.md](PITCH.md) ブラウザの使い方 / [DESIGN.md](DESIGN.md) デザインの方針 / [DECISIONS.md](DECISIONS.md) 決めたこと / [ISSUES.md](ISSUES.md) 見つけた問題と直し方 / [UNIQUENESS.md](UNIQUENESS.md) 似たものの調査 / [WORDING.md](WORDING.md) 前の版から変わった文言 / [PROGRESS.md](PROGRESS.md) 進み具合

## 出典

気象データ: NOAA NCEP GFS、配信 [Open-Meteo](https://open-meteo.com/)（CC BY 4.0）。地名: [Natural Earth](https://www.naturalearthdata.com/)（公有）。書体: Zen Kaku Gothic New と Zen Old Mincho（SIL Open Font License 1.1、全文は [public/fonts/OFL.txt](public/fonts/OFL.txt)）。
