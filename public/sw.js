// 一度開けば、通信がなくても開けるようにする。空のデータはここでは扱わない（IndexedDB 側で持つ）。
const CACHE = "snows-arrives-v1";
// このファイルが置かれたパス。サイトはドメインの直下にないこともある
const HOME = new URL("./", self.location.href).pathname;
const BOX = `${HOME}box`;
const ASSETS = `${HOME}assets/`;
const PAGES = [HOME, BOX];
const own = (list) => list.filter((u) => new URL(u, self.location.href).origin === self.location.origin);

async function hold(urls) {
  const cache = await caches.open(CACHE);
  await Promise.all(
    own(urls).map(async (u) => {
      if (!(await cache.match(u))) {
        await cache.add(u).catch(() => undefined);
      }
    }),
  );
}

/** 最初のページから部品の名前をたどり、画面・計算の部品をひととおり控える（空の代替経路の wasm は大きいので除く） */
async function gather() {
  const cache = await caches.open(CACHE);
  const fonts = ["sans-400", "sans-500", "mincho-400"].map((n) => `${HOME}fonts/snow-${n}.woff2`);
  await cache.addAll([...PAGES, ...["places.json", "icon.svg", "manifest.webmanifest"].map((n) => HOME + n), ...fonts]);
  const seen = new Set();
  let todo = PAGES;
  while (todo.length > 0) {
    const texts = await Promise.all(todo.map(async (u) => (await cache.match(u))?.text() ?? ""));
    const next = texts.flatMap((t) => Array.from(t.matchAll(/[\w.-]+-[\w-]{8}\.(?:js|css)\b/g), (m) => ASSETS + m[0]));
    todo = [...new Set(next)].filter((u) => !seen.has(u));
    for (const u of todo) {
      seen.add(u);
    }
    await hold(todo);
    todo = todo.filter((u) => u.endsWith(".js"));
  }
  return seen;
}

/** 新しい版が出たら、部品をそろえ直し、使わなくなった古い部品を手放す */
async function renew(res) {
  const cache = await caches.open(CACHE);
  const [now, held] = await Promise.all([res.text(), cache.match(HOME).then((r) => r?.text())]);
  if (now === held) {
    return;
  }
  const used = await gather();
  // 古い版を開いたままの窓があるうちは、その部品を残しておく
  if ((await self.clients.matchAll({ type: "window" })).length > 1) {
    return;
  }
  const keys = await cache.keys();
  const stale = keys.filter((k) => {
    const { pathname } = new URL(k.url);
    return pathname.startsWith(ASSETS) && /\.(?:js|css)$/.test(pathname) && !used.has(pathname);
  });
  await Promise.all(stale.map((k) => cache.delete(k)));
}

self.addEventListener("install", (e) => {
  self.skipWaiting();
  e.waitUntil(gather());
});
self.addEventListener("activate", (e) => e.waitUntil(self.clients.claim()));
self.addEventListener("message", (e) => {
  // 最初の訪問で読み終えた書体も、あとから控えておく
  if (Array.isArray(e.data)) {
    e.waitUntil(hold(e.data));
  }
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }
  const keep = (res) => {
    if (res.ok) {
      const copy = res.clone();
      e.waitUntil(caches.open(CACHE).then((c) => c.put(e.request, copy)));
    }
    return res;
  };
  if (url.pathname.startsWith(ASSETS)) {
    // 名前に内容の指紋が入っているので、控えがあればそれでよい
    e.respondWith(caches.match(e.request).then((hit) => hit ?? fetch(e.request).then(keep)));
  } else if (e.request.mode === "navigate") {
    // 開くたびに新しい版を見にいき、届かなければ控えを出す
    e.respondWith(
      fetch(e.request)
        .then((res) => {
          if (res.ok && url.pathname === HOME) {
            e.waitUntil(renew(res.clone()));
          }
          return res;
        })
        .catch(() => caches.match(url.pathname === BOX ? BOX : HOME)),
    );
  } else {
    e.respondWith(
      fetch(e.request)
        .then(keep)
        .catch(() => caches.match(e.request, { ignoreSearch: true }).then((hit) => hit ?? Response.error())),
    );
  }
});
