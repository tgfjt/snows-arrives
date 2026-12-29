# 似たアプリの調査

2026 年 12 月 26 日に調べました。同等のものは見つかりませんでした。見落としている可能性はあります。

## 近いもの

- [Rikka 六花](https://apps.apple.com/us/app/id6736791492) は、1 日に 1 つ、タップで結晶を育てる iPhone アプリです。
- [Flake Maker](https://jutier.itch.io/flake-maker) は、気温と湿度を矢印キーで変えて結晶を育てます。
- [necocen/snowflake](https://github.com/necocen/snowflake) は、入力した数値から結晶を計算します。計算方法は「頭上の雪」と同じです。
- [Snowflake Simulator](https://scijinks.gov/about/k-12-education/ice-snow/snowflake-simulator) は、気温と湿度による結晶の形の違いを学ぶ教材です。
- [Letters from the Sky](https://uaf.edu/news/archives/news-archives-2010-2021/animated-snowflakes-tell-the-story-of-creation.php) は、結晶の一生を描いた映像です。
- [Windy のコミュニティの記事](https://community.windy.com/topic/43315/winter-weather-from-water-vapour-to-a-unique-snowflake) は、気温と結晶の形の関係を説明しています。

「頭上の雪」は、選んだ場所と時刻の気象予報から結晶の形を計算します。上空から地上に届くまでを、1 つの結晶を追って見られます。

## 比べた案

38 の案から 6 つを選んで調べました。

- 雪の結晶: 採用しました。
- 半年分の太陽の軌跡を写真のように描く案: [tlohde/solarigraphy](https://codeberg.org/tlohde/solarigraphy) がほぼ同じものでした。
- 自分と同い年の木の年輪を描く案: 年輪は 1 年に 1 本しか増えないので、また開く理由が弱いと考えました。
- 吸った空気が 3 日前にあった場所を示す案: [Air Tracker](https://edf.org/air-tracker-mapping-local-air-pollution)、[HYSPLIT](https://www.ready.noaa.gov/READYtransp.php)、[METEX](https://db.cger.nies.go.jp/ged/metex/ja/trajectory.html) で調べられます。
- 浜に着いた波が生まれた嵐を示す案: 試作すると、同じ波の計算結果が 2,671km から 20,073km までばらつきました。
- 夜明けに開く手紙の案: [Moon Post Service](https://hunted.space/product/moon-post-service)、[Sunset Messages](https://www.producthunt.com/products/sunset-messages/launches)、[Sunrise/Sunset](https://whitney.org/media/44016) が近いものでした。

## 雪の結晶を選んだ理由

9 か所の 8 日分の予報で試作し、次のことが分かりました。

- 同じ場所でも、6 時間後には別の形になりました。
- 十勝岳では、8 日間ずっと雪が地上に届きました。
- 東京では、雪が届く時間、雨になる時間、途中で消える時間、雪ができない時間がありました。
- シンガポールでは、高度 12km で雪ができ、5km で雨になりました。

開くたびに違う結晶が見られるので、この案を選びました。

## 検索した言葉

「…」は省略した部分です。

### 雪の結晶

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

### 半年分の太陽の軌跡

- `solargraphy simulator web app sun trails pinhole can virtual`
- `generate solargraph from historical weather data cloud cover any location`
- `ソラリグラフィ シミュレーター 太陽の軌跡 半年 …`
- `github solargraphy simulation python …`
- `"solargraph" OR "solargraphy" app iOS Mac App Store`
- `Product Hunt sun trails poster your birthday place`
- `Hacker News Show HN solargraphy …`
- `reddit solargraphy simulate …`
- `Campbell-Stokes sunshine recorder digital simulation website …`

### 自分と同い年の木の年輪

- `tree rings of your life generated from climate data birthplace birthday`
- `virtual tree growth ring simulator real weather data …`
- `自分と同い年の木 年輪 生成 気象データ …`
- `github tree ring generator climate data …`
- `Product Hunt tree rings life visualization poster birthday`
- `reddit dataisbeautiful tree rings weather data …`
- `App Store tree rings app grows with your days journal …`
- `Hacker News "tree rings" generator …`
- `Vaganov-Shashkin model online interactive …`

### 吸った空気が 3 日前にあった場所

- `where did the air you are breathing come from interactive back trajectory`
- `HYSPLIT back trajectory consumer app`
- `この空気はどこから来た 後方流跡線 Webアプリ`
- `github back trajectory wind web app …`
- `Show HN trace the wind backwards …`
- `Product Hunt wind journey app follow air parcel …`
- `reddit website shows where your air was days ago`
- `where does this rain come from moisture source tracking interactive …`

### 浜に着いた波が生まれた嵐

- `where was this wave born swell origin storm interactive website from beach`
- `swell tracker backtrack storm source app`
- `この波はどこから来た うねり 発生源 …`
- `github swell origin great circle dispersion …`
- `wave period distance to storm calculator online ridge line method`
- `Product Hunt real-time ocean waves art swell app …`
- `Hacker News wave traveled across Pacific visualization …`
- `App Store wave origin swell travel storm distance …`

### 夜明けに開く手紙

- `website that only opens at sunrise your location`
- `message unlocks at sunset or moonrise app …`
- `website only available at night when sun is down web art`
- `夜明け だけ 開く Webサイト …`
- `Product Hunt time capsule message unlocks by weather or celestial event`
- `Show HN website only open during golden hour …`
- `github time-locked link sunrise unlock …`
- `App Store letter delivered with rain or snow …`
