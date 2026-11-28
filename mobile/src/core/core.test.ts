import { describe, it, expect } from 'vitest';
import { MemoryStore } from './memoryStore';
import { syncMaster, flushQueue, syncSessionReads } from './sync';
import { readSerial, identifyEan, buildEanScan, parseQuantity } from './scan';
import type { Api, ChangesResponse, Product } from './types';

const P = (code: string, sku: string, type = 'serie'): Product => ({ code, sku, description: sku, type });

function fakeApi(over: Partial<Api> = {}): Api {
  return {
    changes: async () => ({ generation: 1, items: [], cursor: null, more: false, deleted: [], deletedSeq: 0 }),
    lookup: async () => null,
    sessionReads: async p => ({ items: [], last: p.since, more: false }),
    sendSeries: async p => p.items.map(i => ({ clientId: i.clientId, status: 'ok' as const })),
    sendEan: async p => p.items.map(i => ({ clientId: i.clientId, status: 'ok' as const })),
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
    await expect(syncMaster(api, store)).rejects.toThrow('sin red');
    expect(await store.getMeta('master.cursor')).toBe('c1');
    expect(await store.countProducts()).toBe(1);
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
