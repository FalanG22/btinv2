// Reglas de una lectura (series, EAN, MP). Las mismas reglas que la web, pero contra el maestro local.
import { parseLabel, serialFromLabel, eanFromLabel } from '../../../src/lib/label';
import type { Api, Product, Scan, ScanKind, Store } from './types';

export type ScanContext = { zoneId: string; count: number; sessionId: string };

export type ScanOutcome =
  | { ok: true; scan: Scan; product: Product; unverifiedLabel?: boolean }
  | { ok: false; code: 'vacia' | 'duplicada' | 'no_existe' | 'tipo_incorrecto' | 'etiqueta_no_corresponde'; message: string;
      /** Con code 'no_existe' en series: lo necesario para registrarla igual (buildSerialScan). */
      serial?: string; lote?: string | null };

const uuid = () => (globalThis.crypto as Crypto).randomUUID();

/** Busca en el maestro local; si no está y hay red, consulta al servidor (puede ser un alta de hace un minuto). */
async function findProduct(code: string, store: Store, api?: Pick<Api, 'lookup'>): Promise<Product | undefined> {
  const local = await store.getProduct(code);
  if (local || !api) return local;
  try {
    const remote = await api.lookup(code);
    if (remote) { await store.upsertProducts([remote]); return remote; }
  } catch { /* sin red: queda como no encontrado */ }
  return undefined;
}

export async function readSerial(raw: string, ctx: ScanContext, store: Store, api?: Pick<Api, 'lookup'>, now = new Date()): Promise<ScanOutcome> {
  const label = parseLabel(raw);
  if (!label) return { ok: false, code: 'vacia', message: 'Lectura vacía o QR incompleto.' };
  const serial = serialFromLabel(label);
  if (!serial) return { ok: false, code: 'vacia', message: 'La serie quedó vacía.' };

  if (await store.hasScan('series', ctx.zoneId, ctx.count, serial)) {
    return { ok: false, code: 'duplicada', message: `La serie ${serial} ya fue leída en este conteo.` };
  }
  const product = await findProduct(serial, store, api);
  if (!product) return { ok: false, code: 'no_existe', message: `La serie ${serial} no está en el maestro.`, serial, lote: label.kind === 'qr' ? label.lote : null };
  if (product.type !== 'serie') return { ok: false, code: 'tipo_incorrecto', message: `El código ${serial} es un EAN: usá "Escanear EAN".` };

  // Control cruzado: el EAN del QR tiene que ser del mismo SKU que la serie.
  let unverifiedLabel = false;
  if (label.kind === 'qr') {
    const eanProduct = await findProduct(label.ean, store, api);
    if (!eanProduct) unverifiedLabel = true; // el EAN no está en el maestro: no se puede comparar, no se bloquea
    else if (eanProduct.sku !== product.sku) {
      return { ok: false, code: 'etiqueta_no_corresponde', message: `Etiqueta no corresponde: el QR dice EAN ${label.ean} (SKU ${eanProduct.sku}) y la serie es del SKU ${product.sku}.` };
    }
  }
  const scan: Scan = {
    id: uuid(), kind: 'series', zoneId: ctx.zoneId, count: ctx.count, sessionId: ctx.sessionId,
    code: serial, quantity: 1, lote: label.kind === 'qr' ? label.lote : null,
    scannedAt: now.toISOString(), status: 'pending', reason: null,
  };
  return { ok: true, scan, product, unverifiedLabel };
}

/**
 * Lectura de una serie que no está en el maestro, registrada igual por decisión del operador.
 * El servidor la guarda como cualquier serie; un administrador la da de alta desde "Series fuera del Maestro".
 */
export function buildSerialScan(ctx: ScanContext, serial: string, lote: string | null, now = new Date()): Scan {
  return {
    id: uuid(), kind: 'series', zoneId: ctx.zoneId, count: ctx.count, sessionId: ctx.sessionId,
    code: serial, quantity: 1, lote, scannedAt: now.toISOString(), status: 'pending', reason: null,
  };
}

/** Cantidades desde este valor piden una segunda confirmación (un dedo de más: 100 en vez de 10). */
export const BIG_QUANTITY = 1000;

/** Identifica el producto de una lectura EAN/MP (todavía sin cantidad). */
export async function identifyEan(raw: string, store: Store, api?: Pick<Api, 'lookup'>): Promise<
  { ok: true; ean: string; lote: string | null; product: Product } | Extract<ScanOutcome, { ok: false }>> {
  const label = parseLabel(raw);
  if (!label) return { ok: false, code: 'vacia', message: 'Lectura vacía o QR incompleto.' };
  const ean = eanFromLabel(label);
  const product = await findProduct(ean, store, api);
  if (!product) return { ok: false, code: 'no_existe', message: `El código ${ean} no existe en el maestro.` };
  if (product.type === 'serie') return { ok: false, code: 'tipo_incorrecto', message: `El código ${ean} es una serie: usá "Escanear series".` };
  return { ok: true, ean, lote: label.kind === 'qr' ? label.lote : null, product };
}

export function buildEanScan(kind: Exclude<ScanKind, 'series'>, ctx: ScanContext, ean: string, quantity: number, lote: string | null, now = new Date()): Scan {
  return {
    id: uuid(), kind, zoneId: ctx.zoneId, count: ctx.count, sessionId: ctx.sessionId, code: ean,
    quantity: Math.round(quantity * 1000) / 1000, lote, scannedAt: now.toISOString(), status: 'pending', reason: null,
  };
}

/** "12,5" o "12.5" -> 12.5. Devuelve null si no es un número mayor que cero. */
export function parseQuantity(text: string): number | null {
  const n = Number(text.trim().replace(',', '.'));
  return Number.isFinite(n) && n > 0 && n < 1e9 ? n : null;
}
