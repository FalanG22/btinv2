
"use client";

import { type DBSchema, type IDBPDatabase, openDB, unwrap } from 'idb';
import type { Product, Zone } from './data';
import {
  DB_NAME, DB_VERSION, PRODUCTS_STORE_NAME, ZONES_STORE_NAME, CHUNK_META_STORE, CHUNK_DATA_STORE,
  upgradeDb, writeChunk, clearAllProducts, findInChunk, candidateChunks, CHANGE_CHANNEL,
  type ChunkMeta, type ChunkData,
} from './product-chunks';

interface ZoneScanDB extends DBSchema {
  [PRODUCTS_STORE_NAME]: { key: string; value: Product };
  [ZONES_STORE_NAME]: { key: string; value: Zone };
  [CHUNK_META_STORE]: { key: number; value: ChunkMeta };
  [CHUNK_DATA_STORE]: { key: number; value: ChunkData };
}

let dbPromise: Promise<IDBPDatabase<ZoneScanDB>> | null = null;

const initDb = () => {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error("IndexedDB can only be used in the browser."));
  }
  if (!dbPromise) {
    dbPromise = openDB<ZoneScanDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        upgradeDb(unwrap(db as any) as unknown as IDBDatabase);
      },
      // Si otra pestaña (o el worker) necesita una versión nueva, se libera la conexión.
      blocking() {
        dbPromise?.then(d => d.close());
        dbPromise = null;
      },
    });
    dbPromise.catch(() => { dbPromise = null; });
  }
  return dbPromise;
};

// --- Escritura del maestro (en un Web Worker si está disponible) ---

let worker: Worker | null = null;
let workerBroken = false;
let reqId = 0;
const pending = new Map<number, { resolve: (v: any) => void; reject: (e: Error) => void }>();

function getWorker(): Worker | null {
  if (workerBroken || typeof Worker === 'undefined') return null;
  if (!worker) {
    try {
      worker = new Worker(new URL('./product-store.worker.ts', import.meta.url));
      worker.onmessage = (e: MessageEvent<{ id: number; ok: boolean; error?: string }>) => {
        const p = pending.get(e.data.id);
        if (!p) return;
        pending.delete(e.data.id);
        if (e.data.ok) p.resolve(undefined); else p.reject(new Error(e.data.error || 'Error en el worker.'));
      };
      worker.onerror = (e) => {
        // Si el worker no pudo arrancar, se sigue escribiendo desde la página.
        workerBroken = true;
        for (const p of pending.values()) p.reject(new Error(e.message || 'El worker falló.'));
        pending.clear();
        worker?.terminate();
        worker = null;
      };
    } catch {
      workerBroken = true;
      return null;
    }
  }
  return worker;
}

function callWorker(w: Worker, msg: { op: 'clear' } | { op: 'save'; products: Product[] }): Promise<void> {
  return new Promise((resolve, reject) => {
    const id = ++reqId;
    pending.set(id, { resolve, reject });
    w.postMessage({ id, ...msg });
  });
}

async function runWrite(msg: { op: 'clear' } | { op: 'save'; products: Product[] }): Promise<void> {
  try {
    const w = getWorker();
    if (w) {
      try {
        return await callWorker(w, msg);
      } catch (e) {
        if (!workerBroken) throw e; // error real de IndexedDB: se informa igual que antes
      }
    }
    const db = unwrap((await initDb()) as any) as unknown as IDBDatabase;
    if (msg.op === 'clear') await clearAllProducts(db);
    else await writeChunk(db, msg.products);
  } finally {
    invalidateCaches();
  }
}

// --- Product Functions ---

/**
 * Guarda (agrega o reemplaza) productos en el maestro local. Cada llamada se guarda como bloques
 * nuevos: si un código ya existía en un bloque anterior, gana el más nuevo.
 */
export const saveProducts = async (products: Product[]) => {
  if (products.length === 0) return;
  await runWrite({ op: 'save', products });
};

export const clearProducts = async () => {
  await runWrite({ op: 'clear' });
};

// --- Lectura: metadatos en memoria + caché LRU de bloques ---

// Bloques de 2.000 productos: 32 en caché son ~64.000 productos (unos pocos MB como máximo).
const CHUNK_CACHE_SIZE = 32;
const chunkCache = new Map<number, ChunkData>();
let metasCache: Promise<ChunkMeta[]> | null = null;

function invalidateCaches() {
  metasCache = null;
  chunkCache.clear();
}

// Si otra pestaña (o el worker) cambia el maestro, se descartan los metadatos/bloques en memoria.
if (typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
  try { new BroadcastChannel(CHANGE_CHANNEL).onmessage = () => invalidateCaches(); } catch { /* ignorar */ }
}

function getMetas(db: IDBPDatabase<ZoneScanDB>): Promise<ChunkMeta[]> {
  if (!metasCache) {
    const p = db.getAll(CHUNK_META_STORE);
    metasCache = p;
    p.catch(() => { if (metasCache === p) metasCache = null; });
  }
  return metasCache;
}

async function loadChunk(db: IDBPDatabase<ZoneScanDB>, seq: number): Promise<ChunkData | undefined> {
  const hit = chunkCache.get(seq);
  if (hit) {
    chunkCache.delete(seq); chunkCache.set(seq, hit); // LRU: pasa al final
    return hit;
  }
  const data = await db.get(CHUNK_DATA_STORE, seq);
  if (!data) return undefined;
  chunkCache.set(seq, data);
  while (chunkCache.size > CHUNK_CACHE_SIZE) chunkCache.delete(chunkCache.keys().next().value as number);
  return data;
}

export const getProductByCode = async (code: string): Promise<Product | undefined> => {
  const db = await initDb();
  for (let attempt = 0; attempt < 2; attempt++) {
    const metas = await getMetas(db);
    if (metas.length === 0) {
      // Maestro guardado con la versión anterior (1 registro por producto) y todavía sin actualizar.
      return db.get(PRODUCTS_STORE_NAME, code);
    }
    let stale = false;
    for (const m of candidateChunks(metas, code)) {
      const data = await loadChunk(db, m.seq);
      if (!data) { stale = true; continue; } // el bloque ya no existe: metadatos viejos
      const p = findInChunk(data, code);
      if (p) return p;
    }
    if (!stale) return undefined;
    invalidateCaches(); // se releen los metadatos una vez
  }
  return undefined;
};

/** Cantidad de productos en el maestro local (para verificación). */
export const countProducts = async (): Promise<number> => {
  const db = await initDb();
  const metas = await db.getAll(CHUNK_META_STORE);
  if (metas.length === 0) return db.count(PRODUCTS_STORE_NAME);
  // Nota: si hubo cargas parciales (CSV) después del último "Actualizar Maestro", un código
  // repetido en dos bloques se cuenta dos veces.
  return metas.reduce((n, m) => n + m.count, 0);
};

// --- Zone Functions ---

export const saveZones = async (zones: Zone[]) => {
  const db = await initDb();
  const tx = db.transaction(ZONES_STORE_NAME, 'readwrite');
  await tx.objectStore(ZONES_STORE_NAME).clear();
  await Promise.all(zones.map(zone => tx.objectStore(ZONES_STORE_NAME).put(zone)));
  return tx.done;
}

export const getAllZones = async (): Promise<Zone[]> => {
    const db = await initDb();
    return db.getAll(ZONES_STORE_NAME);
}
