// Sincronización: maestro (delta) y cola de lecturas. Sin dependencias de Capacitor: se prueba con node.
import type { Api, ItemStatus, Scan, Store } from './types';

const META_CURSOR = 'master.cursor';
const META_DELETED = 'master.deletedSeq';
const META_GEN = 'master.generation';
const META_AT = 'master.syncedAt';

export type MasterSyncResult = { added: number; deleted: number; pages: number; reset: boolean };

/**
 * Trae del servidor lo que cambió desde la última vez (altas, cambios y bajas).
 * Guarda el cursor después de cada página: si se corta la red, la próxima vez sigue donde quedó.
 * Si el servidor cambió de "generación" (por ejemplo, borró todo un tipo), baja el maestro completo de nuevo.
 */
export async function syncMaster(api: Api, store: Store, opts: { pageSize?: number; onProgress?: (n: number) => void } = {}): Promise<MasterSyncResult> {
  let cursor = await store.getMeta(META_CURSOR);
  let deletedSeq = Number((await store.getMeta(META_DELETED)) ?? 0);
  const knownGen = await store.getMeta(META_GEN);
  const res: MasterSyncResult = { added: 0, deleted: 0, pages: 0, reset: false };

  for (;;) {
    const page = await api.changes({ cursor, deletedSince: deletedSeq, limit: opts.pageSize });
    if (knownGen !== null && String(page.generation) !== knownGen && !res.reset) {
      // Otra generación: se descarta lo local y se vuelve a empezar desde cero.
      await store.clearProducts();
      await store.setMeta(META_CURSOR, '');
      await store.setMeta(META_DELETED, '0');
      await store.setMeta(META_GEN, String(page.generation));
      cursor = null; deletedSeq = 0; res.reset = true;
      continue;
    }
    if (page.items.length) await store.upsertProducts(page.items);
    if (page.deleted.length) await store.deleteProducts(page.deleted);
    res.added += page.items.length; res.deleted += page.deleted.length; res.pages++;
    cursor = page.cursor; deletedSeq = page.deletedSeq;
    await store.setMeta(META_CURSOR, cursor ?? '');
    await store.setMeta(META_DELETED, String(deletedSeq));
    await store.setMeta(META_GEN, String(page.generation));
    opts.onProgress?.(res.added);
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
