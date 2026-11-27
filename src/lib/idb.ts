
"use client";

import { type DBSchema, type IDBPDatabase, openDB, unwrap } from 'idb';
import type { Product, Zone } from './data';

const DB_NAME = 'ZoneScanDB_v2';
const DB_VERSION = 2; // Incremented version to force upgrade
const PRODUCTS_STORE_NAME = 'products';
const ZONES_STORE_NAME = 'zones';


interface ZoneScanDB extends DBSchema {
  [PRODUCTS_STORE_NAME]: {
    key: string;
    value: Product;
  };
  [ZONES_STORE_NAME]: {
    key: string;
    value: Zone;
  };
}

let dbPromise: Promise<IDBPDatabase<ZoneScanDB>> | null = null;

const initDb = () => {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error("IndexedDB can only be used in the browser."));
  }
  if (!dbPromise) {
    dbPromise = openDB<ZoneScanDB>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains(PRODUCTS_STORE_NAME)) {
          db.createObjectStore(PRODUCTS_STORE_NAME, { keyPath: 'code' });
        }
        if (!db.objectStoreNames.contains(ZONES_STORE_NAME)) {
          db.createObjectStore(ZONES_STORE_NAME, { keyPath: 'id' });
        }
      },
    });
  }
  return dbPromise;
};

// --- Product Functions ---

export const saveProducts = async (products: Product[]) => {
  if (products.length === 0) return;
  const db = await initDb();
  const tx = db.transaction(PRODUCTS_STORE_NAME, 'readwrite');
  // Se usa el store nativo (sin una promesa por registro): con ~500k productos el
  // envoltorio de `idb` hacía mucho más lenta la sincronización del maestro.
  const store = unwrap(tx.objectStore(PRODUCTS_STORE_NAME)) as IDBObjectStore;
  for (const product of products) store.put(product);
  return tx.done;
};

export const getProductByCode = async (code: string): Promise<Product | undefined> => {
  const db = await initDb();
  return db.get(PRODUCTS_STORE_NAME, code);
};

export const clearProducts = async () => {
  const db = await initDb();
  const tx = db.transaction(PRODUCTS_STORE_NAME, 'readwrite');
  await tx.objectStore(PRODUCTS_STORE_NAME).clear();
  return tx.done;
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
