// @ts-check
// A queue of changes made while offline, kept in IndexedDB so it survives a reload.
// Falls back to memory where IndexedDB is not available (private windows in some browsers).

const DB = "job-board";
const STORE = "queue";

/** @returns {Promise<import("./controller.js").Queue>} */
export async function openQueue() {
  if (!("indexedDB" in globalThis)) return memoryQueue();
  try {
    const db = await new Promise((resolve, reject) => {
      const req = indexedDB.open(DB, 1);
      req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: "id", autoIncrement: true });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    /** @param {IDBTransactionMode} mode @param {(s: IDBObjectStore) => IDBRequest} fn */
    const run = (mode, fn) =>
      new Promise((resolve, reject) => {
        const tx = /** @type {IDBDatabase} */ (db).transaction(STORE, mode);
        const req = fn(tx.objectStore(STORE));
        tx.oncomplete = () => resolve(req.result);
        tx.onerror = () => reject(tx.error);
      });
    return {
      add: async (op) => void (await run("readwrite", (s) => s.add(op))),
      all: async () => /** @type {any[]} */ (await run("readonly", (s) => s.getAll())),
      remove: async (id) => void (await run("readwrite", (s) => s.delete(id))),
      size: async () => /** @type {number} */ (await run("readonly", (s) => s.count())),
    };
  } catch {
    return memoryQueue();
  }
}

/** @returns {import("./controller.js").Queue} */
export function memoryQueue() {
  /** @type {any[]} */
  let items = [];
  let next = 1;
  return {
    add: async (op) => void items.push({ ...op, id: next++ }),
    all: async () => [...items],
    remove: async (id) => void (items = items.filter((i) => i.id !== id)),
    size: async () => items.length,
  };
}
