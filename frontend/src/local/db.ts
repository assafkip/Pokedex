/** On-device storage (IndexedDB) for the collection, verified sales and prices.
 *
 * The person's only copy lives here, so the app asks the browser to keep it
 * (`navigator.storage.persist`) and offers a full backup file in Settings.
 */

const NAME = "holofolio";
const VERSION = 1;
export const STORES = ["items", "sales", "prices", "history"] as const;
export type StoreName = (typeof STORES)[number];

let opening: Promise<IDBDatabase> | null = null;

export function openDb(): Promise<IDBDatabase> {
  if (!opening) {
    opening = new Promise((resolve, reject) => {
      const request = indexedDB.open(NAME, VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        db.createObjectStore("items", { keyPath: "id", autoIncrement: true }).createIndex("key", "key", { unique: true });
        db.createObjectStore("sales", { keyPath: "sale_id", autoIncrement: true }).createIndex("variant", "variant");
        db.createObjectStore("prices", { keyPath: "variant" });
        db.createObjectStore("history", { keyPath: "key" }).createIndex("variant", "variant");
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
    void navigator.storage?.persist?.().catch(() => false);
  }
  return opening;
}

/** Forget the cached connection (tests reset the database between cases). */
export function resetDbForTests(): void {
  opening = null;
}

function done<T>(request: IDBRequest<T>): Promise<T> {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

async function store(name: StoreName, mode: IDBTransactionMode): Promise<IDBObjectStore> {
  return (await openDb()).transaction(name, mode).objectStore(name);
}

export async function getAll<T>(name: StoreName): Promise<T[]> {
  return done((await store(name, "readonly")).getAll() as IDBRequest<T[]>);
}

export async function getByIndex<T>(name: StoreName, index: string, value: IDBValidKey): Promise<T[]> {
  return done((await store(name, "readonly")).index(index).getAll(value) as IDBRequest<T[]>);
}

export async function getOne<T>(name: StoreName, key: IDBValidKey): Promise<T | undefined> {
  return done((await store(name, "readonly")).get(key) as IDBRequest<T | undefined>);
}

export async function put<T>(name: StoreName, value: T): Promise<IDBValidKey> {
  return done((await store(name, "readwrite")).put(value));
}

export async function remove(name: StoreName, key: IDBValidKey): Promise<void> {
  await done((await store(name, "readwrite")).delete(key));
}

/** Everything the person owns, as one JSON-serialisable object. */
export async function exportAll(): Promise<Record<StoreName, unknown[]>> {
  const out = {} as Record<StoreName, unknown[]>;
  for (const name of STORES) out[name] = await getAll(name);
  return out;
}

/** Replace the stored data with a backup produced by `exportAll`. */
export async function importAll(backup: Partial<Record<StoreName, unknown[]>>): Promise<void> {
  for (const name of STORES) {
    const rows = backup[name];
    if (!Array.isArray(rows)) continue;
    const target = await store(name, "readwrite");
    await done(target.clear());
    for (const row of rows) await done(target.put(row));
  }
}
