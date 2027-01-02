// Photos, voice notes and files waiting to be sent are kept in the phone's database (P-048).
// The small store used before (localStorage) was full after about twenty photos.
const DB = "bos-outbox", STORE = "media";

function open(): Promise<IDBDatabase> {
  return new Promise((ok, no) => {
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  });
}
async function run<T>(mode: IDBTransactionMode, f: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open();
  try {
    return await new Promise<T>((ok, no) => {
      const t = db.transaction(STORE, mode), r = f(t.objectStore(STORE));
      t.oncomplete = () => ok(r.result); t.onerror = () => no(t.error); t.onabort = () => no(t.error);
    });
  } finally { db.close(); }
}
export const putMedia = (id: string, dataUrl: string) => run("readwrite", (s) => s.put(dataUrl, id));
export const getMedia = (id: string) => run<string | undefined>("readonly", (s) => s.get(id)).catch(() => undefined);
export const dropMedia = (id: string) => run("readwrite", (s) => s.delete(id)).catch(() => undefined);
export const clearMedia = () => run("readwrite", (s) => s.clear()).catch(() => undefined);
