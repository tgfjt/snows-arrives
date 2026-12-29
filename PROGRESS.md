# 進み具合

## 完了したこと

アプリは完成しています。2026 年 12 月 29 日に、作り直した画面を公開しました。デザインの審査では、2 名の審査役（Claude）が全 10 項目に 4 点以上を付けました。

## 次にすること

- [NEEDS_HUMAN.md](NEEDS_HUMAN.md) の項目を人が確認します。

## 公開のしかた

GitHub の「Actions」で「GitHub Pages に公開する」を実行すると、テストとビルドのあとに公開されます。設定は `.github/workflows/pages.yml` にあります。公開先は https://tgfjt.github.io/snows-arrives/ です。

ドメインの直下以外に置くときは、`SITE_BASE=/snows-arrives/ pnpm run build` のように、置く場所を指定してビルドします。

## 既知の問題

[ISSUES.md](ISSUES.md) の「残っている問題」にあります。

## 作業を再開するとき

`pnpm run dev` で開発用の画面が開きます。変更したあとは、次のテストを実行します。

```sh
pnpm run check
pnpm run test
pnpm run build && node tests/walk.mjs
```

最後のテストは Chromium を使います。初回だけ `pnpm exec playwright install chromium` を先に実行します。

画面の文は `src/text/ja.json` にあります。文を変えたら `python3 scripts/subset-font.py` を実行し、画面用のフォントを作り直します。Python の fonttools と brotli が必要です。
