import { describe, it, expect } from 'vitest';
import { MemoryStore } from './memoryStore';
import { syncMaster, flushQueue, syncSessionReads, voidScan, correctQuantity, checkInventory, OLD_INVENTORY_REASON } from './sync';
import { readSerial, identifyEan, buildEanScan, buildSerialScan, parseQuantity } from './scan';
import type { Api, ChangesResponse, Product } from './types';

const P = (code: string, sku: string, type = 'serie'): Product => ({ code, sku, description: sku, type });

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    changes: async () => ({ generation: 1, items: [], cursor: null, more: false, deleted: [], deletedSeq: 0 }),
    lookup: async () => null,
    sessionReads: async p => ({ items: [], last: p.since, more: false }),
    sendSeries: async p => p.items.map(i => ({ clientId: i.clientId, status: 'ok' as const })),
    sendEan: async p => p.items.map(i => ({ clientId: i.clientId, status: 'ok' as const })),
    voidScan: async () => {},
    updateQuantity: async () => {},
    inventoryCurrent: async () => ({ seq: 0, startedAt: null }),
    ...over,
  };
}
const ctx = { zoneId: 'Z1', count: 1, sessionId: 'S1' };

describe('syncMaster', () => {
  it('baja por páginas, guarda el cursor y aplica bajas', async () => {
    const store = new MemoryStore();
    const pages: ChangesResponse[] = [
      { generation: 1, items: [P('1', 'A'), P('2', 'A')], cursor: 'c1', more: true, deleted: [], deletedSeq: 0 },
      { generation: 1, items: [P('3', 'B')], cursor: 'c2', more: false, deleted: ['1'], deletedSeq: 5 },
    ];
    const seen: any[] = [];
    let i = 0;
    const api = fakeApi({ changes: async p => { seen.push(p); return pages[i++]; } });
    const r = await syncMaster(api, store);
    expect(r).toMatchObject({ added: 3, deleted: 1, pages: 2, reset: false });
    expect(await store.countProducts()).toBe(2);
    expect(seen[1].cursor).toBe('c1');
    expect(await store.getMeta('master.cursor')).toBe('c2');
    expect(await store.getMeta('master.deletedSeq')).toBe('5');
  });

  it('si se corta la red, la próxima vez sigue desde el último cursor', async () => {
    const store = new MemoryStore();
    let call = 0;
    const api = fakeApi({
      changes: async () => {
        if (++call === 1) return { generation: 1, items: [P('1', 'A')], cursor: 'c1', more: true, deleted: [], deletedSeq: 0 };
        throw new Error('sin red');
      },
    });
    await expect(syncMaster(api, store, { retryDelays: [1, 1] })).rejects.toThrow('sin red');
    expect(call).toBe(4); // 1 página buena + 3 intentos de la siguiente
    expect(await store.getMeta('master.cursor')).toBe('c1');
    expect(await store.countProducts()).toBe(1);
  });

  it('un corte momentáneo se reintenta y el avance cuenta lo que ya había', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('0', 'A')]);
    await store.setMeta('master.cursor', 'c0');
    await store.setMeta('master.generation', '1');
    await store.setMeta('master.format', '2');
    let call = 0; const prog: any[] = [];
    const api = fakeApi({
      changes: async () => {
        call++;
        if (call === 2) throw new Error('corte');
        return call === 1
          ? { generation: 1, items: [P('1', 'A')], cursor: 'c1', more: true, deleted: [], deletedSeq: 0, remaining: 2 }
          : { generation: 1, items: [P('2', 'A')], cursor: 'c2', more: false, deleted: [], deletedSeq: 0 };
      },
    });
    const r = await syncMaster(api, store, { retryDelays: [1], onProgress: p => prog.push(p) });
    expect(r.added).toBe(2);
    expect(prog[prog.length - 1]).toEqual({ added: 3, total: 3, pct: 100 });
  });

  it('una sola vez: recarga completa del maestro guardado con el formato viejo', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('viejo', 'X')]);
    await store.setMeta('master.cursor', 'c9');
    const seen: any[] = [];
    const api = fakeApi({ changes: async p => { seen.push(p); return { generation: 1, items: [P('a', 'Y')], cursor: 'a1', more: false, deleted: [], deletedSeq: 7 }; } });
    await syncMaster(api, store);
    expect(seen[0].cursor).toBeFalsy();
    expect(await store.countProducts()).toBe(1);
    await syncMaster(api, store);
    expect(seen[1].cursor).toBe('a1');
  });

  it('cambio de generación: borra lo local y baja todo de nuevo', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('viejo', 'X')]);
    await store.setMeta('master.generation', '1');
    await store.setMeta('master.cursor', 'c9');
    const seen: any[] = [];
    const api = fakeApi({
      changes: async p => { seen.push(p); return { generation: 2, items: [P('nuevo', 'Y')], cursor: 'n1', more: false, deleted: [], deletedSeq: 0 }; },
    });
    const r = await syncMaster(api, store);
    expect(r.reset).toBe(true);
    expect(await store.getProduct('viejo')).toBeUndefined();
    expect(await store.getProduct('nuevo')).toBeDefined();
    expect(seen[seen.length - 1].cursor).toBeNull(); // empezó de cero
  });
});

describe('readSerial', () => {
  it('QR válido: serie, lote y control cruzado OK', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('1851851', 'SKU1'), P('SOGRIB090200E', 'SKU1', 'ean')]);
    const r = await readSerial('SOGRIB090200E%2610%%1851851', ctx, store);
    expect(r.ok).toBe(true);
    if (r.ok) { expect(r.scan.code).toBe('1851851'); expect(r.scan.lote).toBe('2610'); expect(r.unverifiedLabel).toBe(false); }
  });

  it('QR con EAN de otro SKU: rechaza "etiqueta no corresponde"', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('1851851', 'SKU1'), P('SOGRIB090200E', 'OTRO', 'ean')]);
    const r = await readSerial('SOGRIB090200E%2610%%1851851', ctx, store);
    expect(r).toMatchObject({ ok: false, code: 'etiqueta_no_corresponde' });
  });

  it('EAN del QR que no está en el maestro: acepta y lo marca sin verificar', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('1851851', 'SKU1')]);
    const r = await readSerial('NOEXISTE%1%%1851851', ctx, store);
    expect(r.ok && r.unverifiedLabel).toBe(true);
  });

  it('código de barras común: quita ceros y valida el tipo', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('123', 'S'), P('999', 'S', 'ean')]);
    expect((await readSerial('000123', ctx, store)).ok).toBe(true);
    expect(await readSerial('999', ctx, store)).toMatchObject({ ok: false, code: 'tipo_incorrecto' });
    expect(await readSerial('555', ctx, store)).toMatchObject({ ok: false, code: 'no_existe' });
  });

  it('serie dada de alta hace un momento: la consulta al servidor y la guarda', async () => {
    const store = new MemoryStore();
    const r = await readSerial('777', ctx, store, { lookup: async c => P(c, 'NUEVO') });
    expect(r.ok).toBe(true);
    expect(await store.getProduct('777')).toBeDefined();
  });

  it('sin red y fuera del maestro: no existe', async () => {
    const store = new MemoryStore();
    const r = await readSerial('777', ctx, store, { lookup: async () => { throw new Error('sin red'); } });
    expect(r).toMatchObject({ ok: false, code: 'no_existe' });
  });

  it('duplicada en el mismo conteo', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('5', 'S')]);
    const a = await readSerial('5', ctx, store);
    if (a.ok) await store.addScan(a.scan);
    expect(await readSerial('5', ctx, store)).toMatchObject({ ok: false, code: 'duplicada' });
    expect((await readSerial('5', { ...ctx, count: 2 }, store)).ok).toBe(true); // otro conteo: permitido
  });
});

describe('EAN / MP', () => {
  it('identifica por el EAN del QR y rechaza series', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('E1', 'S', 'ean'), P('9', 'S', 'serie')]);
    const r = await identifyEan('E1%77%%5', store);
    expect(r).toMatchObject({ ok: true, ean: 'E1', lote: '77' });
    expect(await identifyEan('9', store)).toMatchObject({ ok: false, code: 'tipo_incorrecto' });
  });
  it('cantidades con coma o punto', () => {
    expect(parseQuantity('12,345')).toBe(12.345);
    expect(parseQuantity('0')).toBeNull();
    expect(parseQuantity('abc')).toBeNull();
    expect(buildEanScan('mp', ctx, 'E1', 0.1 + 0.2, null).quantity).toBe(0.3);
  });
});

describe('flushQueue', () => {
  it('envía, marca enviadas y rechazadas con motivo', async () => {
    const store = new MemoryStore();
    for (const c of ['a', 'b', 'c']) await store.addScan({ id: 'id-' + c, kind: 'series', zoneId: 'Z1', count: 1, sessionId: 'S', code: c, quantity: 1, lote: null, scannedAt: new Date().toISOString(), status: 'pending', reason: null });
    const api = fakeApi({
      sendSeries: async p => p.items.map(i => ({ clientId: i.clientId, status: i.serial === 'b' ? 'otra_empresa' as const : i.serial === 'c' ? 'ya_enviada' as const : 'ok' as const })),
    });
    const r = await flushQueue(api, store);
    expect(r).toMatchObject({ sent: 2, rejected: 1, failed: false });
    expect([...store.scans.values()].find(s => s.code === 'b')?.reason).toMatch(/otra empresa/);
  });

  it('sin red: todo queda pendiente y un reintento no duplica', async () => {
    const store = new MemoryStore();
    await store.addScan({ id: 'x1', kind: 'mp', zoneId: 'Z1', count: 1, sessionId: 'S', code: 'E1', quantity: 2.5, lote: '1', scannedAt: new Date().toISOString(), status: 'pending', reason: null });
    const down = fakeApi({ sendEan: async () => { throw new Error('sin red'); } });
    expect(await flushQueue(down, store)).toMatchObject({ failed: true, sent: 0 });
    expect(await store.countScans('pending')).toBe(1);
    const sentBodies: any[] = [];
    const up = fakeApi({ sendEan: async p => { sentBodies.push(p); return p.items.map(i => ({ clientId: i.clientId, status: 'ok' as const })); } });
    expect(await flushQueue(up, store)).toMatchObject({ sent: 1, failed: false });
    expect(sentBodies[0]).toMatchObject({ kind: 'mp', items: [{ clientId: 'x1', quantity: 2.5, lote: '1' }] });
  });

  it('agrupa por tipo y zona, y manda lotes de a 500', async () => {
    const store = new MemoryStore();
    for (let i = 0; i < 1200; i++) await store.addScan({ id: 'i' + i, kind: 'series', zoneId: 'Z1', count: 1, sessionId: 'S', code: String(i), quantity: 1, lote: null, scannedAt: new Date(2026, 0, 1, 0, 0, i).toISOString(), status: 'pending', reason: null });
    const sizes: number[] = [];
    const api = fakeApi({ sendSeries: async p => { sizes.push(p.items.length); return p.items.map(i => ({ clientId: i.clientId, status: 'ok' as const })); } });
    const r = await flushQueue(api, store);
    expect(r.sent).toBe(1200);
    expect(sizes).toEqual([500, 500, 200]);
  });

  it('si el servidor no contesta por un ítem, no entra en bucle', async () => {
    const store = new MemoryStore();
    await store.addScan({ id: 'z', kind: 'series', zoneId: 'Z1', count: 1, sessionId: 'S', code: '1', quantity: 1, lote: null, scannedAt: new Date().toISOString(), status: 'pending', reason: null });
    const api = fakeApi({ sendSeries: async () => [] });
    const r = await flushQueue(api, store);
    expect(r.sent).toBe(0);
    expect(await store.countScans('pending')).toBe(1);
  });
});

describe('sesión compartida', () => {
  it('trae lo que leyeron otros equipos y detecta el duplicado', async () => {
    const store = new MemoryStore();
    await store.upsertProducts([P('100', 'S'), P('200', 'S')]);
    const seen: number[] = [];
    const api = fakeApi({
      sessionReads: async p => { seen.push(p.since); return p.since === 0 ? { items: [{ id: 7, serial: '100' }, { id: 8, serial: '200' }], last: 8, more: false } : { items: [], last: p.since, more: false }; },
    });
    // la 200 la leí yo antes: no se duplica
    const mine = await readSerial('200', ctx, store);
    if (mine.ok) await store.addScan(mine.scan);
    expect(await syncSessionReads(api, store, ctx.zoneId, ctx.count)).toBe(1);
    expect(await readSerial('100', ctx, store)).toMatchObject({ ok: false, code: 'duplicada' });
    await syncSessionReads(api, store, ctx.zoneId, ctx.count);
    expect(seen).toEqual([0, 8]); // la segunda vuelta pide desde donde quedó
  });
});

describe('series fuera del maestro', () => {
  it('readSerial devuelve la serie para poder registrarla igual', async () => {
    const store = new MemoryStore();
    const r = await readSerial('SOGRIB090200E%2610%%00999', ctx, store);
    expect(r.ok).toBe(false);
    if (!r.ok) { expect(r.code).toBe('no_existe'); expect(r.serial).toBe('999'); expect(r.lote).toBe('2610'); }
    const scan = buildSerialScan(ctx, r.ok ? '' : r.serial!, r.ok ? null : r.lote ?? null);
    await store.addScan(scan);
    // Registrada: la segunda lectura en el mismo conteo es duplicada.
    const again = await readSerial('999', ctx, store);
    expect(again.ok).toBe(false);
    if (!again.ok) expect(again.code).toBe('duplicada');
  });
});

describe('correcciones', () => {
  const mk = (status: 'pending' | 'sent' | 'rejected', kind: 'ean' | 'series' = 'ean') =>
    ({ ...buildEanScan('ean', ctx, '779', 10, null), kind, status });

  it('anular una enviada la borra en el servidor y en el equipo', async () => {
    const store = new MemoryStore(); const calls: any[] = [];
    const s = mk('sent'); await store.addScan(s);
    await voidScan(fakeApi({ voidScan: async p => { calls.push(p); } }), store, s);
    expect(calls).toEqual([{ kind: 'ean', clientId: s.id }]);
    expect(await store.getScan(s.id)).toBeUndefined();
  });

  it('anular una enviada sin red falla y la deja como estaba', async () => {
    const store = new MemoryStore();
    const s = mk('sent'); await store.addScan(s);
    await expect(voidScan(fakeApi({ voidScan: async () => { throw new Error('sin red'); } }), store, s)).rejects.toThrow('sin red');
    expect(await store.getScan(s.id)).toBeDefined();
  });

  it('anular una pendiente funciona sin red', async () => {
    const store = new MemoryStore();
    const s = mk('pending'); await store.addScan(s);
    await voidScan(fakeApi({ voidScan: async () => { throw new Error('sin red'); } }), store, s);
    expect(await store.getScan(s.id)).toBeUndefined();
  });

  it('no deja anular lecturas de otra colectora', async () => {
    const store = new MemoryStore();
    await expect(voidScan(fakeApi(), store, { ...mk('sent', 'series'), id: 'srv-12' })).rejects.toThrow('otra colectora');
  });

  it('corregir cantidad: enviada va al servidor, pendiente solo local', async () => {
    const store = new MemoryStore(); const calls: any[] = [];
    const api = fakeApi({ updateQuantity: async p => { calls.push(p); } });
    const a = mk('sent'), b = mk('pending'); await store.addScan(a); await store.addScan(b);
    await correctQuantity(api, store, a, 12.5);
    await correctQuantity(fakeApi({ updateQuantity: async () => { throw new Error('404'); } }), store, b, 3);
    expect(calls).toEqual([{ clientId: a.id, quantity: 12.5 }]);
    expect((await store.getScan(a.id))!.quantity).toBe(12.5);
    expect((await store.getScan(b.id))!.quantity).toBe(3);
    await expect(correctQuantity(api, store, mk('sent', 'series'), 2)).rejects.toThrow();
  });
});

describe('checkInventory', () => {
  it('la primera vez solo guarda el número', async () => {
    const store = new MemoryStore();
    const r = await checkInventory(fakeApi({ inventoryCurrent: async () => ({ seq: 3, startedAt: null }) }), store);
    expect(r.changed).toBe(false);
    expect(await store.getMeta('inventory.seq')).toBe('3');
  });

  it('inventario nuevo: limpia lo viejo y rechaza pendientes leídas antes del cierre', async () => {
    const store = new MemoryStore();
    await store.setMeta('inventory.seq', '1');
    await store.setMeta('session.reads.Z1.1', '40');
    const sent = { ...buildEanScan('ean', ctx, '1', 1, null, new Date('2026-01-01T10:00:00Z')), status: 'sent' as const };
    const oldPending = buildEanScan('ean', ctx, '2', 1, null, new Date('2026-01-01T11:00:00Z'));
    const newPending = buildEanScan('ean', ctx, '3', 1, null, new Date('2026-01-01T13:00:00Z'));
    for (const s of [sent, oldPending, newPending]) await store.addScan(s);
    const r = await checkInventory(fakeApi({ inventoryCurrent: async () => ({ seq: 2, startedAt: '2026-01-01T12:00:00.000Z' }) }), store);
    expect(r).toEqual({ changed: true, discarded: 1 });
    expect(await store.getScan(sent.id)).toBeUndefined();
    expect(await store.getScan(oldPending.id)).toMatchObject({ status: 'rejected', reason: OLD_INVENTORY_REASON });
    expect((await store.getScan(newPending.id))!.status).toBe('pending');
    expect(await store.getMeta('session.reads.Z1.1')).toBeNull();
    expect(await store.getMeta('inventory.seq')).toBe('2');
  });
});

describe('progreso del maestro', () => {
  it('informa porcentaje cuando el servidor da el total y pide el total solo en la primera página', async () => {
    const store = new MemoryStore();
    const asked: (boolean | undefined)[] = [];
    const pages: ChangesResponse[] = [
      { generation: 1, items: [P('1', 'A'), P('2', 'A')], cursor: 'c1', more: true, deleted: [], deletedSeq: 0, remaining: 4 },
      { generation: 1, items: [P('3', 'A'), P('4', 'A')], cursor: 'c2', more: false, deleted: [], deletedSeq: 0 },
    ];
    let i = 0;
    const api = fakeApi({ changes: async p => { asked.push(p.withRemaining); return pages[i++]; } });
    const seen: { pct: number | null; total: number | null }[] = [];
    await syncMaster(api, store, { onProgress: p => seen.push({ pct: p.pct, total: p.total }) });
    expect(asked).toEqual([true, false]);
    expect(seen).toEqual([{ pct: 50, total: 4 }, { pct: 100, total: 4 }]);
  });

  it('con un servidor viejo (sin total) no inventa porcentaje', async () => {
    const store = new MemoryStore();
    const api = fakeApi({ changes: async () => ({ generation: 1, items: [P('1', 'A')], cursor: 'c', more: false, deleted: [], deletedSeq: 0 }) });
    const seen: any[] = [];
    await syncMaster(api, store, { onProgress: p => seen.push(p) });
    expect(seen).toEqual([{ added: 1, total: null, pct: null }]);
  });
});
