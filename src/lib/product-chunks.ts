// Almacenamiento del maestro de productos en IndexedDB por BLOQUES.
//
// Antes se guardaba un registro por producto (~511k `put`), lo que tardaba ~45 s en el navegador.
// Ahora cada lote descargado (~20.000 productos) se guarda en bloques de 2.000 productos, cada uno
// en formato columnar (arrays paralelos code/sku/description/type, ordenados por code) más un
// registro chico de metadatos con su rango [minCode, maxCode]. Buscar un código = elegir los bloques cuyo rango lo
// contiene y hacer una búsqueda binaria dentro.
//
// Este módulo usa la API nativa de IndexedDB para poder usarse tanto en la página como en el
// Web Worker que hace la escritura (product-store.worker.ts).

import type { Product } from './data';

export const DB_NAME = 'ZoneScanDB_v2';
export const DB_VERSION = 3; // v3: stores de bloques del maestro
export const PRODUCTS_STORE_NAME = 'products'; // formato viejo (1 registro por producto), solo lectura de respaldo
export const ZONES_STORE_NAME = 'zones';
export const CHUNK_META_STORE = 'productChunkMeta';
export const CHUNK_DATA_STORE = 'productChunkData';

export type ChunkMeta = {
  seq: number;      // único y creciente: un bloque más nuevo pisa a uno más viejo con el mismo código
  minCode: string;
  maxCode: string;
  count: number;
};

export type ChunkData = {
  codes: string[];
  skus: string[];
  descriptions: string[];
  types: Product['type'][];
};

/** Crea/actualiza los stores. Se usa igual desde `idb` (página) y desde el worker. */
export function upgradeDb(db: IDBDatabase) {
  if (!db.objectStoreNames.contains(PRODUCTS_STORE_NAME)) db.createObjectStore(PRODUCTS_STORE_NAME, { keyPath: 'code' });
  if (!db.objectStoreNames.contains(ZONES_STORE_NAME)) db.createObjectStore(ZONES_STORE_NAME, { keyPath: 'id' });
  if (!db.objectStoreNames.contains(CHUNK_META_STORE)) db.createObjectStore(CHUNK_META_STORE, { keyPath: 'seq' });
  if (!db.objectStoreNames.contains(CHUNK_DATA_STORE)) db.createObjectStore(CHUNK_DATA_STORE);
}

export function openRawDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => upgradeDb(req.result);
    req.onsuccess = () => {
      const db = req.result;
      // Si otra pestaña necesita subir de versión, se cierra esta conexión para no bloquearla.
      db.onversionchange = () => db.close();
      resolve(db);
    };
    req.onerror = () => reject(req.error);
    // onblocked: otra pestaña con la versión vieja abierta; la apertura sigue cuando la cierre.
  });
}

function txDone(tx: IDBTransaction): Promise<void> {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Transacción abortada.'));
  });
}

// Comparación por unidades de código (la misma que usa IndexedDB para claves string).
const cmp = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);

let seqCounter = 0;
function nextSeq() {
  // Único entre pestañas y recargas, y creciente en el tiempo.
  seqCounter = (seqCounter + 1) % 1000;
  return Date.now() * 1000 + seqCounter;
}

// Tamaño de cada bloque guardado. Un lote descargado (~20.000) se parte en bloques de este tamaño:
// así una búsqueda en frío solo lee/deserializa ~2.000 productos (unos ms) en vez de 20.000 (~60 ms).
export const STORAGE_BLOCK_SIZE = 2000;

/**
 * Arma bloques columnares ordenados por código (de hasta STORAGE_BLOCK_SIZE cada uno).
 * Si un código viene repetido gana la última aparición (como hacía `put`).
 */
export function buildChunks(products: Product[], blockSize = STORAGE_BLOCK_SIZE): { meta: ChunkMeta; data: ChunkData }[] {
  const idx: number[] = [];
  for (let i = 0; i < products.length; i++) if (products[i] && typeof products[i].code === 'string') idx.push(i);
  if (idx.length === 0) return [];
  // Orden estable por código; ante empate se queda la última aparición.
  idx.sort((a, b) => cmp(products[a].code, products[b].code) || a - b);
  const all: ChunkData = { codes: [], skus: [], descriptions: [], types: [] };
  for (let k = 0; k < idx.length; k++) {
    const p = products[idx[k]];
    const n = all.codes.length;
    if (n > 0 && all.codes[n - 1] === p.code) {
      all.skus[n - 1] = p.sku; all.descriptions[n - 1] = p.description; all.types[n - 1] = p.type;
      continue;
    }
    all.codes.push(p.code); all.skus.push(p.sku); all.descriptions.push(p.description); all.types.push(p.type);
  }
  const chunks: { meta: ChunkMeta; data: ChunkData }[] = [];
  for (let s = 0; s < all.codes.length; s += blockSize) {
    const e = Math.min(s + blockSize, all.codes.length);
    const data: ChunkData = { codes: all.codes.slice(s, e), skus: all.skus.slice(s, e), descriptions: all.descriptions.slice(s, e), types: all.types.slice(s, e) };
    chunks.push({ meta: { seq: nextSeq(), minCode: data.codes[0], maxCode: data.codes[e - s - 1], count: e - s }, data });
  }
  return chunks;
}

/** Guarda los bloques de un lote (metadatos + datos) en una sola transacción. */
export async function writeChunk(db: IDBDatabase, products: Product[]): Promise<ChunkMeta[]> {
  const chunks = buildChunks(products);
  if (chunks.length === 0) return [];
  const tx = db.transaction([CHUNK_META_STORE, CHUNK_DATA_STORE], 'readwrite');
  const dataStore = tx.objectStore(CHUNK_DATA_STORE), metaStore = tx.objectStore(CHUNK_META_STORE);
  for (const c of chunks) { dataStore.put(c.data, c.meta.seq); metaStore.put(c.meta); }
  await txDone(tx);
  notifyChanged();
  return chunks.map(c => c.meta);
}

// Aviso entre pestañas/worker de que el maestro local cambió (para invalidar cachés en memoria).
export const CHANGE_CHANNEL = 'btscinv-product-chunks';
export function notifyChanged() {
  try {
    if (typeof BroadcastChannel === 'undefined') return;
    const ch = new BroadcastChannel(CHANGE_CHANNEL);
    ch.postMessage('changed');
    ch.close();
  } catch { /* sin BroadcastChannel: cada pestaña invalida solo lo propio */ }
}

/** Borra el maestro (bloques y, si quedó, el formato viejo). */
export async function clearAllProducts(db: IDBDatabase): Promise<void> {
  const tx = db.transaction([CHUNK_META_STORE, CHUNK_DATA_STORE, PRODUCTS_STORE_NAME], 'readwrite');
  tx.objectStore(CHUNK_META_STORE).clear();
  tx.objectStore(CHUNK_DATA_STORE).clear();
  tx.objectStore(PRODUCTS_STORE_NAME).clear();
  await txDone(tx);
  notifyChanged();
}

/** Búsqueda binaria dentro de un bloque. Devuelve el producto o undefined. */
export function findInChunk(data: ChunkData, code: string): Product | undefined {
  let lo = 0, hi = data.codes.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >>> 1;
    const c = cmp(data.codes[mid], code);
    if (c === 0) return { code: data.codes[mid], sku: data.skus[mid], description: data.descriptions[mid], type: data.types[mid] };
    if (c < 0) lo = mid + 1; else hi = mid - 1;
  }
  return undefined;
}

/** Bloques cuyo rango contiene el código, del más nuevo al más viejo. */
export function candidateChunks(metas: ChunkMeta[], code: string): ChunkMeta[] {
  return metas
    .filter(m => cmp(m.minCode, code) <= 0 && cmp(code, m.maxCode) <= 0)
    .sort((a, b) => b.seq - a.seq);
}
