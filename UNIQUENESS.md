# 似たアプリがあるかを調べた記録

作り始める前の 2026 年 12 月 26 日に、同じものがすでにないかをインターネットで調べました。**その場所の、その時刻の空から雪の結晶を育て、一緒に地上まで落ちるアプリは、見つかりませんでした。**

ただし、存在しないと言い切ることはできません。使ったのはアメリカ向けの検索エンジンなので、日本語の個人サイトや、公開されたばかりのアプリは見落としているかもしれません。

## 近かったもの

雪の結晶を扱うアプリや作品は、いくつも見つかりました。違いは、結晶の形を何が決めるかにあります。

- [Rikka 六花](https://apps.apple.com/us/app/id6736791492) は、1 日に 1 つ、タップで結晶を育てて集める iPhone アプリです。形は、天気ではなくタップで決まります
- [Flake Maker](https://jutier.itch.io/flake-maker) は、気温と湿度を矢印キーで動かして結晶を育てます。気温と湿度は、使う人が決めます
- [necocen/snowflake](https://github.com/necocen/snowflake) は、このアプリがもとにしたのと同じ計算方法を、ブラウザで試せるようにしたものです。形は、使う人が入れる数値で決まります
- [NOAA SciJinks の Snowflake Simulator](https://scijinks.gov/about/k-12-education/ice-snow/snowflake-simulator) は、気温と湿度からどんな形の結晶になるかを示す教材です。実際の天気は使っていません
- アラスカ大学の [Letters from the Sky](https://uaf.edu/news/archives/news-archives-2010-2021/animated-snowflakes-tell-the-story-of-creation.php) は、結晶の一生を描いた映像作品です。写真をもとに手で描いています
- [Windy のコミュニティの記事](https://community.windy.com/topic/43315/winter-weather-from-water-vapour-to-a-unique-snowflake) は、気温によって結晶の形が変わることを説明しています。結晶を作る機能はありません

「頭上の雪」では、結晶の形を決めるのは、人の操作ではなく実際の空の予報です。だから、どの枝についても、高度何メートル、何度の空気の中で伸びたのかを示せます。

## ほかに考えた案

全部で 38 の案を出し、そのうち 6 つを詳しく調べました。「頭上の雪」以外の 5 つをやめた理由は、次のとおりです。

**ソラリグラフィ。** 半年間シャッターを開けたままの写真に写る太陽の軌跡を、実際の天気から描く案です。[tlohde/solarigraphy](https://codeberg.org/tlohde/solarigraphy) が、同じ気象データを使ってほとんど同じ絵を描いていました。

**同い年の木の年輪。** 自分が生まれた場所の気象で育った木の年輪を描く案です。同じものは見つかりませんでした。けれど、年輪は 1 年に 1 本しか増えないので、一度見たら、また開く理由がありません。近いものに [UCAR の Tree Rings Simulation](https://scied.ucar.edu/interactive/tree-ring) と [generative-tree-rings](https://awesome.ecosyste.ms/projects/github.com%2Fdavidhampgonsalves%2Fgenerative-tree-rings) がありました。

**この息はどこから来たか。** いま吸った空気が、3 日前にどこにあったかをたどる案です。[Air Tracker](https://edf.org/air-tracker-mapping-local-air-pollution)、[HYSPLIT](https://www.ready.noaa.gov/READYtransp.php)、[国立環境研究所の METEX](https://db.cger.nies.go.jp/ged/metex/ja/trajectory.html) で、すでに調べられます。

**この波が生まれた場所。** いま浜に着いた波が、どこの嵐で生まれたかを計算する案です。近いものは [Stormsurf の計算表](https://stormsurf.com/page2/papers/calculator/about.shtml) くらいだったので、試作しました。ところが、相模湾の沖の予報データで計算すると、同じ波のはずなのに、嵐までの距離が 2,671km から 20,073km までばらつきました。これでは「この波はここで生まれた」と正直に言えません。

**夜明けにだけ開く手紙。** 受け取った人の場所で夜が明けると読めるようになる手紙です。[Moon Post Service](https://hunted.space/product/moon-post-service)、[Sunset Messages](https://www.producthunt.com/products/sunset-messages/launches)、ホイットニー美術館の [Sunrise/Sunset](https://whitney.org/media/44016) など、似た考えのものがありました。

## 「頭上の雪」に決めた理由

いちばん心配だったのは、実際の空のデータを入れたとき、場所や日によって違う、美しい結晶が本当にできるかでした。そこで、9 か所の 8 日分の予報データを使って試作しました。

- 同じ場所でも、6 時間違うと別の形になりました
- 北海道の十勝岳では、8 日間ずっと雪が地上に届きました
- 東京では、雪が届く日、雨になる日、途中で消える日、雪のできない時間がありました
- シンガポールでは、高さ 12km で雪が生まれ、5km で雨になりました

空が変われば結晶も変わり、触れた枝がどこで育ったかも答えられます。毎日開く理由があり、リンクで空をそのまま渡せるので、ブラウザで動くアプリにする意味もあります。この案を選びました。

## 出した案のすべて

初めの 10 個は、だれでも思いつくものとして外しました。

1. 世界の鳥の声の地図
2. 月齢
3. 七十二候の暦
4. 星図
5. 雨音ジェネレーター
6. 植物の同定
7. 育てる庭
8. 夕焼け予報
9. 潮時計
10. 風の地図
11. 富士山の影がいま落ちている場所
12. 地球を一周する夜明けの鳥の声を追いかける
13. URL が種になり、人から人へ渡るたびに花が変わる
14. 現実の日照で少しずつ日焼けしていくページ(日光写真)
15. 好きな場所・期間に「半年露光のピンホール缶」を仕掛け、実際の天気で太陽の軌跡を焼く(ソラリグラフィ)
16. 落ち葉を川に流して海まで追う
17. いま浜に着いた波が、いつどこの嵐で生まれたかを逆算する
18. 掌の日光が太陽を出たときの話
19. 複数の画面が蛍のように同期する
20. 17年に一度しか開かない蝉のページ
21. 虫の声から気温を読む
22. 誕生日の星の光
23. 遠い町の風で鳴る風鈴
24. 地面の向こう側の空
25. 生まれた場所の実際の気象で育った、自分と同い年の木の年輪
26. 頭上の実際の空で育つ雪の結晶
27. 草木染めの色が季節で変わる配色帳
28. 開いていないタブに苔が生える
29. 超音波(コウモリ)を聞こえる高さに下ろす
30. 地磁気で鳴る弦
31. 空の青さの尺度(シアノメーター)
32. 地面越しの夕日
33. 今夜、頭上を渡る鳥
34. 手を叩いて谷の広さを測る
35. 木漏れ日(太陽の像)を机に落とす
36. 大気散乱から決まる、この瞬間の空の色の名前
37. いま吸った息が3日前にいた場所
38. 夜明けにだけ開く手紙(リンク)

## 検索に使った言葉

記録のため、検索したときの言葉をそのまま残します。「…」は、長いので省いた部分です。

### 頭上の雪

- `snowflake simulator real weather data your location atmosphere temperature humidity crystal grows`
- `what snow crystal is forming above you right now app upper air sounding Nakaya diagram`
- `雪の結晶 シミュレーション 上空の気温 湿度 リアルタイム 中谷ダイヤグラム Webアプリ`
- `「雪は天から送られた手紙」 アプリ 結晶 生成 天気 データ インタラクティブ`
- `github Gravner Griffeath snowflake simulator webgl temperature supersaturation interactive`
- `Show HN snowflake generator physics weather data`
- `Product Hunt snowflake generator live weather data personalized snowflake`
- `art installation snowflake generated from live atmospheric data forecast`
- `scroll down through the atmosphere interactive website altitude snowflake grows as you fall`
- `"snowflake" "atmospheric sounding" generate crystal shape from sounding radiosonde github`
- `today's snowflake daily snowflake from local forecast app`
- `Letters from the sky snowflake Nakaya digital artwork weather data`
- `reddit snowflake that would fall at your house simulated from temperature and humidity aloft`
- `Setapp OR "Mac App Store" snow crystal growth simulator live atmosphere`

### ソラリグラフィ

- `solargraphy simulator web app sun trails pinhole can virtual`
- `generate solargraph from historical weather data cloud cover any location`
- `ソラリグラフィ シミュレーター 太陽の軌跡 半年 …`
- `github solargraphy simulation python …`
- `"solargraph" OR "solargraphy" app iOS Mac App Store`
- `Product Hunt sun trails poster your birthday place`
- `Hacker News Show HN solargraphy …`
- `reddit solargraphy simulate …`
- `Campbell-Stokes sunshine recorder digital simulation website …`

### 同い年の木の年輪

- `tree rings of your life generated from climate data birthplace birthday`
- `virtual tree growth ring simulator real weather data …`
- `自分と同い年の木 年輪 生成 気象データ …`
- `github tree ring generator climate data …`
- `Product Hunt tree rings life visualization poster birthday`
- `reddit dataisbeautiful tree rings weather data …`
- `App Store tree rings app grows with your days journal …`
- `Hacker News "tree rings" generator …`
- `Vaganov-Shashkin model online interactive …`

### この息はどこから来たか

- `where did the air you are breathing come from interactive back trajectory`
- `HYSPLIT back trajectory consumer app`
- `この空気はどこから来た 後方流跡線 Webアプリ`
- `github back trajectory wind web app …`
- `Show HN trace the wind backwards …`
- `Product Hunt wind journey app follow air parcel …`
- `reddit website shows where your air was days ago`
- `where does this rain come from moisture source tracking interactive …`

### この波が生まれた場所

- `where was this wave born swell origin storm interactive website from beach`
- `swell tracker backtrack storm source app`
- `この波はどこから来た うねり 発生源 …`
- `github swell origin great circle dispersion …`
- `wave period distance to storm calculator online ridge line method`
- `Product Hunt real-time ocean waves art swell app …`
- `Hacker News wave traveled across Pacific visualization …`
- `App Store wave origin swell travel storm distance …`

### 夜明けにだけ開く手紙

- `website that only opens at sunrise your location`
- `message unlocks at sunset or moonrise app …`
- `website only available at night when sun is down web art`
- `夜明け だけ 開く Webサイト …`
- `Product Hunt time capsule message unlocks by weather or celestial event`
- `Show HN website only open during golden hour …`
- `github time-locked link sunrise unlock …`
- `App Store letter delivered with rain or snow …`
