# 前の版から変わった文言

精査済みの文言はそのまま使った。機能が変わったために増えた文、消えた文、直した文だけをここに挙げる。場所はどれも `src/text/ja.json`。

## 増えた文（精査がまだのもの）

- `falling.hint`「スクロールで落ちる」: 開いてすぐ、画面の下に出る
- `falling.remaining`「地上まで{duration}」: 左下、高度の下
- `falling.tab`「{height}m　{heading}」: タブの題名
- `meter.label`「高度」: 左下の数字の上
- `tools.soundOn`「音を鳴らす」、`tools.soundOff`「音を消す」: 音の印の読み上げ用の名前
- `tools.kept`「標本箱に収めた」: 収めたあとのボタン
- `reading.label`「結晶の育った高さ」、`reading.spoken`「{height}、{temp}で伸びた」: 結晶に触れたときの読み上げ用

## 直した文

- `reading.line`「{temp}℃ で伸びた」: 二行だった文を、一行にした
- `tools.keep`「標本箱に収める」: 前は「捺す。標本箱に収める」。朱の印をなくしたため
- `box.empty` の二行目「雪が地上に着いたら、「標本箱に収める」で残せる。」: 前は「雪が落ちたあと朱の印を捺すと、ここに収まる。」
- `box.back`「空へ戻る」: 文は同じ。前は `tools.top` にあった
- 残り時間が 10 分を切ると、手紙の「十分足らず」ではなく「8分」のように出す

## 消えた文

- 落ちる、止まる、音、捺す、捺した、外す と、その読み上げ用の名前
- `falling.lines`、高度計の目盛り、`box.close`、`box.when`、`box.openLabel`
