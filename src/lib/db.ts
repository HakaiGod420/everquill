/** Minimal IndexedDB key-value stores: `cards`, `chats`, `kv`. All data stays on this device. */

const DB_NAME = 'everquill';
const DB_VERSION = 1;

export type StoreName = 'cards' | 'chats' | 'kv';

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('This browser does not support IndexedDB. Try Chrome, Firefox, Safari or Edge.'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains('cards')) db.createObjectStore('cards', { keyPath: 'id' });
      if (!db.objectStoreNames.contains('chats')) {
        const s = db.createObjectStore('chats', { keyPath: 'id' });
        s.createIndex('characterId', 'characterId', { unique: false });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    req.onsuccess = () => {
      const db = req.result;
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error ?? new Error('Could not open local database'));
    req.onblocked = () => reject(new Error('Local database is blocked by another tab. Close other tabs and reload.'));
  });
  dbPromise.catch(() => {
    dbPromise = null;
  });
  return dbPromise;
}

function run<T>(store: StoreName, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const tx = db.transaction(store, mode);
        const req = fn(tx.objectStore(store));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error(`IndexedDB ${store} error`));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB transaction aborted'));
      }),
  );
}

export async function dbGetAll<T>(store: 'cards' | 'chats'): Promise<T[]> {
  return (await run<T[]>(store, 'readonly', (s) => s.getAll())) ?? [];
}

export async function dbPut<T>(store: StoreName, value: T, key?: string): Promise<void> {
  await run(store, 'readwrite', (s) => (key !== undefined ? s.put(value, key) : s.put(value)));
}

export async function dbGet<T>(store: StoreName, key: string): Promise<T | undefined> {
  return (await run<T | undefined>(store, 'readonly', (s) => s.get(key))) ?? undefined;
}

export async function dbDelete(store: StoreName, key: string): Promise<void> {
  await run(store, 'readwrite', (s) => s.delete(key));
}

export async function dbClear(store: StoreName): Promise<void> {
  await run(store, 'readwrite', (s) => s.clear());
}

export async function dbDeleteMany(store: StoreName, keys: string[]): Promise<void> {
  if (keys.length === 0) return;
  await openDb().then(
    (db) =>
      new Promise<void>((resolve, reject) => {
        const tx = db.transaction(store, 'readwrite');
        const s = tx.objectStore(store);
        for (const k of keys) s.delete(k);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error ?? new Error('IndexedDB delete failed'));
        tx.onabort = () => reject(tx.error ?? new Error('IndexedDB delete aborted'));
      }),
  );
}
