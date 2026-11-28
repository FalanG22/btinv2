/// <reference lib="webworker" />
// Web Worker que escribe el maestro en IndexedDB (ordenar el bloque y serializarlo no bloquea la UI).

import { openRawDb, writeChunk, clearAllProducts } from './product-chunks';
import type { Product } from './data';

type Req = { id: number; op: 'clear' } | { id: number; op: 'save'; products: Product[] };

let dbPromise: Promise<IDBDatabase> | null = null;
const getDb = () => (dbPromise ??= openRawDb().catch(e => { dbPromise = null; throw e; }));

// Los pedidos se procesan de a uno, en el orden en que llegan (borrar antes de guardar, etc.).
let queue: Promise<void> = Promise.resolve();
self.onmessage = (e: MessageEvent<Req>) => {
  queue = queue.then(() => handle(e.data));
};

async function handle(msg: Req) {
  try {
    const db = await getDb();
    if (msg.op === 'clear') {
      await clearAllProducts(db);
      self.postMessage({ id: msg.id, ok: true });
    } else {
      const meta = await writeChunk(db, msg.products);
      self.postMessage({ id: msg.id, ok: true, meta });
    }
  } catch (err: any) {
    self.postMessage({ id: msg.id, ok: false, error: err?.message || String(err) });
  }
}
