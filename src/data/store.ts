/** 端末の中だけの保管庫（IndexedDB）。使えない環境では黙って覚えないだけにする。 */

export interface Specimen {
  id: string;
  /** 空をまるごと入れた符号。これだけで同じ結晶が育つ */
  code: string;
  name: string;
  /** 背景のない結晶だけの絵と、その実際の直径 mm */
  plate: string;
  size: number;
  /** 結晶の詰まり具合。前の版で保存したものには無い */
  full?: number;
  /** 育てた結果。開くときに計算し直さずにすむ。前の版で保存したものには無い */
  life?: Float32Array<ArrayBuffer>;
  saved: number;
}

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise((resolve, reject) => {
    const req = indexedDB.open("snows-arrives", 1);
    req.addEventListener("upgradeneeded", () => {
      req.result.createObjectStore("skies");
      req.result.createObjectStore("specimens", { keyPath: "id" });
    });
    req.addEventListener("success", () => resolve(req.result));
    req.addEventListener("error", () => reject(req.error ?? new Error("indexedDB")));
    req.addEventListener("blocked", () => reject(new Error("indexedDB blocked")));
  });
  // 失敗を覚えたままにせず、次に頼まれたら開き直す
  opening.catch(() => (opening = null));
  return opening;
}

async function run<T>(
  store: "skies" | "specimens",
  mode: IDBTransactionMode,
  act: (s: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const req = act(tx.objectStore(store));
    tx.addEventListener("complete", () => resolve(req.result));
    tx.addEventListener("error", () => reject(tx.error ?? new Error("indexedDB")));
    tx.addEventListener("abort", () => reject(tx.error ?? new Error("indexedDB")));
  });
}

export async function recall<T>(key: string): Promise<T | undefined> {
  try {
    return await run("skies", "readonly", (s): IDBRequest<T | undefined> => s.get(key));
  } catch {
    return undefined;
  }
}

/** 取り寄せた空は新しいもの 12 件だけ残す */
export async function remember(key: string, value: { fetched: number }): Promise<void> {
  try {
    await run("skies", "readwrite", (s) => s.put(value, key));
    const keys = await run("skies", "readonly", (s) => s.getAllKeys());
    if (keys.length <= 12) {
      return;
    }
    const all = await run("skies", "readonly", (s): IDBRequest<Array<{ fetched: number }>> => s.getAll());
    const order = keys.map((k, i) => ({ k, at: all[i].fetched })).toSorted((a, b) => a.at - b.at);
    for (const { k } of order.slice(0, keys.length - 12)) {
      await run("skies", "readwrite", (s) => s.delete(k));
    }
  } catch {
    // 覚えられなくても、いま見る分には困らない
  }
}

export const specimens = {
  all: async (): Promise<Array<Specimen>> => {
    const list = await run("specimens", "readonly", (s): IDBRequest<Array<Specimen>> => s.getAll());
    return list.toSorted((a, b) => b.saved - a.saved);
  },
  put: async (s: Specimen): Promise<void> => {
    await run("specimens", "readwrite", (o) => o.put({ ...s }));
  },
  remove: async (id: string): Promise<void> => {
    await run("specimens", "readwrite", (o) => o.delete(id));
  },
};
