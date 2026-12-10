// Sincronización: maestro (delta) y cola de lecturas. Sin dependencias de Capacitor: se prueba con node.
import type { Api, ItemStatus, Scan, Store } from './types';

const META_CURSOR = 'master.cursor';
const META_DELETED = 'master.deletedSeq';
const META_GEN = 'master.generation';
const META_AT = 'master.syncedAt';

export type MasterProgress = { added: number; total: number | null; pct: number | null };

export type MasterSyncResult = { added: number; deleted: number; pages: number; reset: boolean };

/**
 * Trae del servidor lo que cambió desde la última vez (altas, cambios y bajas).
 * Guarda el cursor después de cada página: si se corta la red, la próxima vez sigue donde quedó.
 * Si el servidor cambió de "generación" (por ejemplo, borró todo un tipo), baja el maestro completo de nuevo.
 */
export async function syncMaster(api: Api, store: Store, opts: { pageSize?: number; retryDelays?: number[]; onProgress?: (p: MasterProgress) => void } = {}): Promise<MasterSyncResult> {
  // Hasta la 0.3.5 se aplicaban bajas viejas que borraban códigos vigentes: una única recarga completa lo corrige.
  if ((await store.getMeta('master.format')) !== '2') {
    await store.clearProducts();
    await store.setMeta(META_CURSOR, '');
    await store.setMeta(META_DELETED, '0');
    await store.setMeta('master.format', '2');
  }
  let cursor = await store.getMeta(META_CURSOR);
  let deletedSeq = Number((await store.getMeta(META_DELETED)) ?? 0);
  const knownGen = await store.getMeta(META_GEN);
  const res: MasterSyncResult = { added: 0, deleted: 0, pages: 0, reset: false };
  let total: number | null = null; // filas a bajar (si el servidor lo informa)
  // Al retomar una descarga cortada, el avance cuenta lo que ya estaba en el equipo.
  let base0 = cursor ? await store.countProducts() : 0;
  const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
  // Reintenta cortes momentáneos (pantalla bloqueada, Wi‑Fi que cambia de antena) antes de rendirse.
  const fetchPage = async (args: Parameters<Api['changes']>[0]) => {
    for (let i = 0; ; i++) {
      try { return await api.changes(args); }
      catch (e: any) {
        const delays = opts.retryDelays ?? [1000, 3000, 6000, 10000];
        if (i >= delays.length || e?.name === 'AuthError' || /Sesi[oó]n/.test(String(e?.message))) throw e;
        await sleep(delays[i]);
      }
    }
  };

  // Mientras se guarda una página en SQLite ya se pide la siguiente (el cursor viene en la respuesta anterior).
  const pageSize = opts.pageSize ?? 10000;
  let next: Promise<Awaited<ReturnType<Api['changes']>>> | null = null;
  for (;;) {
    const first = res.pages === 0;
    const page = await (next ?? fetchPage({ cursor, deletedSince: deletedSeq, limit: pageSize, withRemaining: first }));
    next = null;
    if (first && typeof page.remaining === 'number') total = base0 + page.remaining;
    if (knownGen !== null && String(page.generation) !== knownGen && !res.reset) {
      // Otra generación: se descarta lo local y se vuelve a empezar desde cero.
      await store.clearProducts();
      await store.setMeta(META_CURSOR, '');
      await store.setMeta(META_DELETED, '0');
      await store.setMeta(META_GEN, String(page.generation));
      cursor = null; deletedSeq = 0; res.reset = true; total = null; base0 = 0;
      continue;
    }
    cursor = page.cursor; deletedSeq = page.deletedSeq;
    if (page.more) next = fetchPage({ cursor, deletedSince: deletedSeq, limit: pageSize, withRemaining: false });
    next?.catch(() => {}); // si falla, el error se propaga cuando se espere en la próxima vuelta
    try {
      if (page.items.length) await store.upsertProducts(page.items);
      if (page.deleted.length) await store.deleteProducts(page.deleted);
    } catch (e) { next?.catch(() => {}); throw e; }
    res.added += page.items.length; res.deleted += page.deleted.length; res.pages++;
    await store.setMeta(META_CURSOR, cursor ?? '');
    await store.setMeta(META_DELETED, String(deletedSeq));
    await store.setMeta(META_GEN, String(page.generation));
    const have = base0 + res.added;
    opts.onProgress?.({ added: have, total, pct: total && total > 0 ? Math.min(100, Math.floor((have / total) * 100)) : null });
    if (!page.more) break;
  }
  await store.setMeta(META_AT, new Date().toISOString());
  return res;
}

export const REJECT_REASONS: Record<string, string> = {
  duplicada_en_conteo: 'Ya estaba leída en este conteo',
  otra_empresa: 'La serie pertenece a otra empresa',
  invalida: 'Lectura inválida',
};

export type FlushResult = { sent: number; rejected: number; failed: boolean; error?: string };

/**
 * Envía las lecturas pendientes en lotes. Cada lectura lleva su id: si se corta la respuesta y se
 * reenvía, el servidor contesta 'ya_enviada' y no duplica. Si falla la red, quedan pendientes.
 */
export async function flushQueue(api: Api, store: Store, batchSize = 500): Promise<FlushResult> {
  const out: FlushResult = { sent: 0, rejected: 0, failed: false };
  for (;;) {
    const pending = await store.pendingScans(batchSize);
    if (!pending.length) return out;

    // Un envío por grupo (tipo, zona, conteo, sesión) porque el servidor recibe esos datos una sola vez.
    const groups = new Map<string, Scan[]>();
    for (const s of pending) {
      const k = [s.kind, s.zoneId, s.count, s.kind === 'series' ? '' : s.sessionId].join('|');
      (groups.get(k) ?? groups.set(k, []).get(k)!).push(s);
    }
    let progressed = 0;
    for (const list of groups.values()) {
      const f = list[0];
      try {
        const results = f.kind === 'series'
          ? await api.sendSeries({ zoneId: f.zoneId, count: f.count, items: list.map(s => ({ clientId: s.id, serial: s.code, lote: s.lote })) })
          : await api.sendEan({ zoneId: f.zoneId, count: f.count, sessionId: f.sessionId, kind: f.kind, items: list.map(s => ({ clientId: s.id, ean: s.code, quantity: s.quantity, lote: s.lote })) });
        const byId = new Map<string, ItemStatus>(results.map(r => [r.clientId, r.status]));
        const updates = list.map(s => {
          const st = byId.get(s.id);
          if (st === 'ok' || st === 'ya_enviada') return { id: s.id, status: 'sent' as const, reason: null };
          // Sin respuesta para este ítem: se deja pendiente.
          if (!st) return null;
          return { id: s.id, status: 'rejected' as const, reason: REJECT_REASONS[st] ?? st };
        }).filter((u): u is NonNullable<typeof u> => u !== null);
        await store.setScanStatus(updates);
        out.sent += updates.filter(u => u.status === 'sent').length;
        out.rejected += updates.filter(u => u.status === 'rejected').length;
        progressed += updates.length;
      } catch (e: any) {
        out.failed = true; out.error = e?.message || String(e);
        return out;
      }
    }
    if (progressed === 0) return out; // el servidor no contestó por ninguna: se evita un bucle infinito
  }
}

/**
 * Sesión compartida: trae las series que otros equipos leyeron en la misma zona y conteo, y las guarda
 * como "enviadas" para que esta colectora las detecte como duplicadas sin esperar al servidor.
 */
export async function syncSessionReads(api: Api, store: Store, zoneId: string, count: number): Promise<number> {
  const key = `session.reads.${zoneId}.${count}`;
  let since = Number((await store.getMeta(key)) ?? 0);
  let added = 0;
  for (;;) {
    const page = await api.sessionReads({ zoneId, count, since });
    for (const it of page.items) {
      if (await store.hasScan('series', zoneId, count, it.serial)) continue; // ya la tengo (por ejemplo, la leí yo)
      await store.addScan({
        id: `srv-${it.id}`, kind: 'series', zoneId, count, sessionId: '', code: it.serial, quantity: 1,
        lote: null, scannedAt: new Date(0).toISOString(), status: 'sent', reason: null,
      });
      added++;
    }
    since = page.last;
    await store.setMeta(key, String(since));
    if (!page.more) return added;
  }
}

// --- Correcciones del operador ---------------------------------------------------------------

/**
 * Anula una lectura propia. Si ya se envió, primero la borra en el servidor (necesita red).
 * Si está pendiente, la borra del equipo y avisa igual al servidor por si un envío estaba en camino.
 */
export async function voidScan(api: Api, store: Store, scan: Scan): Promise<void> {
  if (scan.id.startsWith('srv-')) throw new Error('Esa lectura la hizo otra colectora: se anula desde la web.');
  if (scan.status === 'sent') {
    await api.voidScan({ kind: scan.kind, clientId: scan.id });
    await store.deleteScan(scan.id);
    return;
  }
  await store.deleteScan(scan.id);
  if (scan.status === 'pending') await api.voidScan({ kind: scan.kind, clientId: scan.id }).catch(() => {});
}

/** Corrige la cantidad de una lectura EAN/MP propia (pendiente o enviada). */
export async function correctQuantity(api: Api, store: Store, scan: Scan, quantity: number): Promise<void> {
  if (scan.kind === 'series') throw new Error('Las series no llevan cantidad.');
  if (scan.status === 'rejected') throw new Error('La lectura fue rechazada: anulala y volvé a leerla.');
  const q = Math.round(quantity * 1000) / 1000;
  if (scan.status === 'sent') {
    await api.updateQuantity({ clientId: scan.id, quantity: q });
    await store.updateScanQuantity(scan.id, q);
    return;
  }
  await store.updateScanQuantity(scan.id, q);
  // Por si el envío ya salió con la cantidad vieja (si todavía no llegó, el servidor contesta 404).
  await api.updateQuantity({ clientId: scan.id, quantity: q }).catch(() => {});
}

// --- Cambio de inventario ----------------------------------------------------------------------

const META_INV = 'inventory.seq';
export const OLD_INVENTORY_REASON = 'Leída antes del cierre del inventario';

/**
 * Si en la web se archivó el inventario, el equipo borra sus lecturas viejas (enviadas y rechazadas)
 * y lo que leyeron otras colectoras, para que no se tomen como duplicadas en el inventario nuevo.
 * Las pendientes leídas antes del cierre quedan rechazadas (a la vista del operador) y no se envían.
 */
export async function checkInventory(api: Api, store: Store): Promise<{ changed: boolean; discarded: number }> {
  const cur = await api.inventoryCurrent();
  const known = await store.getMeta(META_INV);
  if (known === null || known === '') { await store.setMeta(META_INV, String(cur.seq)); return { changed: false, discarded: 0 }; }
  if (known === String(cur.seq)) return { changed: false, discarded: 0 };
  await store.clearScans(['sent', 'rejected']);
  await store.deleteMetaPrefix('session.reads.');
  let discarded = 0;
  if (cur.startedAt) {
    const start = Date.parse(cur.startedAt);
    const old = (await store.pendingScans(1_000_000)).filter(s => Date.parse(s.scannedAt) < start);
    await store.setScanStatus(old.map(s => ({ id: s.id, status: 'rejected' as const, reason: OLD_INVENTORY_REASON })));
    discarded = old.length;
  }
  await store.setMeta(META_INV, String(cur.seq));
  return { changed: true, discarded };
}
