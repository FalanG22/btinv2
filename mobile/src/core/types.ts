export type ProductType = 'ean' | 'serie' | string;
export type Product = { code: string; sku: string; description: string; type: ProductType };

export type ScanKind = 'series' | 'ean' | 'mp';
export type ScanStatus = 'pending' | 'sent' | 'rejected';

/** Una lectura guardada en el equipo. `id` es el client_id que hace idempotente el envío. */
export type Scan = {
  id: string;
  kind: ScanKind;
  zoneId: string;
  count: number;
  sessionId: string;
  code: string;          // serie, o EAN
  quantity: number;      // 1 para series
  lote: string | null;
  scannedAt: string;     // ISO
  status: ScanStatus;
  reason: string | null; // motivo del rechazo
};

export type ItemStatus = 'ok' | 'ya_enviada' | 'duplicada_en_conteo' | 'otra_empresa' | 'invalida';

export type ChangesResponse = {
  generation: number;
  items: Product[];
  cursor: string | null;
  more: boolean;
  deleted: string[];
  deletedSeq: number;
  /** Filas que faltan bajar desde el cursor pedido (solo si se pidió withRemaining). Sirve para el porcentaje. */
  remaining?: number;
};

/** Lo que la app necesita del servidor (se reemplaza por uno falso en las pruebas). */
export interface Api {
  changes(p: { cursor?: string | null; deletedSince?: number; limit?: number; withRemaining?: boolean }): Promise<ChangesResponse>;
  lookup(code: string): Promise<Product | null>;
  /** Series leídas por cualquier equipo en esa zona y conteo, desde un id (para detectar duplicados entre colectoras). */
  sessionReads(p: { zoneId: string; count: number; since: number }): Promise<{ items: { id: number; serial: string }[]; last: number; more: boolean }>;
  sendSeries(p: { zoneId: string; count: number; items: { clientId: string; serial: string; lote: string | null }[] }): Promise<{ clientId: string; status: ItemStatus }[]>;
  sendEan(p: { zoneId: string; count: number; sessionId: string; kind: 'ean' | 'mp'; items: { clientId: string; ean: string; quantity: number; lote: string | null }[] }): Promise<{ clientId: string; status: ItemStatus }[]>;
  /** Borra en el servidor una lectura propia ya enviada (idempotente). */
  voidScan(p: { kind: ScanKind; clientId: string }): Promise<void>;
  /** Corrige la cantidad de una lectura EAN/MP propia ya enviada. */
  updateQuantity(p: { clientId: string; quantity: number }): Promise<void>;
  /** Número del inventario en curso: cambia cuando se archiva y se empieza otro. */
  inventoryCurrent(): Promise<{ seq: number; startedAt: string | null }>;
}

/** Almacenamiento local (SQLite en el equipo; en memoria en las pruebas). */
export interface Store {
  getProduct(code: string): Promise<Product | undefined>;
  upsertProducts(items: Product[]): Promise<void>;
  deleteProducts(codes: string[]): Promise<void>;
  clearProducts(): Promise<void>;
  countProducts(): Promise<number>;
  getMeta(key: string): Promise<string | null>;
  setMeta(key: string, value: string): Promise<void>;
  addScan(scan: Scan): Promise<void>;
  hasScan(kind: ScanKind, zoneId: string, count: number, code: string): Promise<boolean>;
  pendingScans(limit: number): Promise<Scan[]>;
  setScanStatus(updates: { id: string; status: ScanStatus; reason: string | null }[]): Promise<void>;
  countScans(status: ScanStatus): Promise<number>;
  listScans(p: { zoneId: string; count: number; kind: ScanKind; limit: number }): Promise<Scan[]>;
  getScan(id: string): Promise<Scan | undefined>;
  deleteScan(id: string): Promise<void>;
  updateScanQuantity(id: string, quantity: number): Promise<void>;
  /** Borra las lecturas con esos estados (al empezar un inventario nuevo). */
  clearScans(statuses: ScanStatus[]): Promise<void>;
  deleteMetaPrefix(prefix: string): Promise<void>;
}
