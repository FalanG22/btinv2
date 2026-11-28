import { useCallback, useEffect, useRef, useState } from 'react';
import type { Env } from './App';
import type { Scan as ScanRow, ScanKind } from '../core/types';
import { readSerial, identifyEan, buildEanScan, parseQuantity, type ScanContext } from '../core/scan';
import { startHardwareScanner, scanWithCamera, softTrigger, feedback } from '../scanner';
import { syncSessionReads } from '../core/sync';
import * as S from '../settings';

const TITLE: Record<ScanKind, string> = { series: 'Escanear series', ean: 'Escanear EAN', mp: 'Escanear MP' };
type Result = { ok: boolean; title: string; sub?: string } | null;

export function Scan({ env, kind, onBack, onChange }: { env: Env; kind: ScanKind; onBack: () => void; onChange: () => void }) {
  const [zones, setZones] = useState<S.Zone[]>([]);
  const [zoneId, setZoneId] = useState(''), [count, setCount] = useState<number | null>(null);
  const [ctx, setCtx] = useState<ScanContext | null>(null);

  useEffect(() => {
    (async () => {
      setZones(await S.getZones());
      try { const z = await (await import('../core/httpApi')).fetchZones(env.server, env.session.token); await S.saveZones(z); setZones(z); } catch { /* usa las guardadas */ }
    })();
  }, [env]);

  if (!ctx) {
    return (
      <>
        <header><button onClick={onBack}>←</button><h1>{TITLE[kind]}</h1></header>
        <main>
          <select value={zoneId} onChange={e => setZoneId(e.target.value)}>
            <option value="">Elegí la zona…</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
          <div className="row">{[1, 2, 3].map(n => (
            <button key={n} className={`btn ${count === n ? '' : 'secondary'}`} onClick={() => setCount(n)}>Conteo {n}</button>))}</div>
          <button className="btn" disabled={!zoneId || !count} onClick={async () => setCtx({ zoneId, count: count!, sessionId: await S.sessionIdFor(kind, zoneId, count!) })}>Empezar</button>
          {zones.length === 0 && <div className="err-text">No hay zonas guardadas. Conectate al servidor para bajarlas.</div>}
        </main>
      </>
    );
  }
  return <Reader env={env} kind={kind} ctx={ctx} zoneName={zones.find(z => z.id === ctx.zoneId)?.name ?? ctx.zoneId} onBack={() => setCtx(null)} onChange={onChange} />;
}

function Reader({ env, kind, ctx, zoneName, onBack, onChange }: { env: Env; kind: ScanKind; ctx: ScanContext; zoneName: string; onBack: () => void; onChange: () => void }) {
  const [result, setResult] = useState<Result>(null);
  const [rows, setRows] = useState<ScanRow[]>([]);
  const [pendingEan, setPendingEan] = useState<{ ean: string; lote: string | null; sku: string; desc: string } | null>(null);
  const [qty, setQty] = useState('');
  const [text, setText] = useState('');
  const input = useRef<HTMLInputElement>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const pendingRef = useRef(pendingEan); pendingRef.current = pendingEan;

  const reload = useCallback(async () => setRows(await env.store.listScans({ zoneId: ctx.zoneId, count: ctx.count, kind, limit: 30 })), [env.store, ctx, kind]);
  useEffect(() => { reload(); }, [reload]);
  // Series: ver lo que leyeron otras colectoras en esta zona y conteo (cada 10 s, si hay red).
  useEffect(() => {
    if (kind !== 'series') return;
    let alive = true;
    const tick = () => syncSessionReads(env.api, env.store, ctx.zoneId, ctx.count).then(n => { if (alive && n > 0) reload(); }).catch(() => {});
    tick();
    const t = setInterval(tick, 10_000);
    return () => { alive = false; clearInterval(t); };
  }, [kind, env, ctx, reload]);

  const handle = useCallback(async (raw: string) => {
    if (pendingRef.current) return; // hay una cantidad por confirmar
    if (kind === 'series') {
      const r = await readSerial(raw, ctx, env.store, env.api);
      if (r.ok) {
        await env.store.addScan(r.scan);
        feedback(true);
        setResult({ ok: true, title: r.scan.code, sub: `${r.product.sku}${r.scan.lote ? ' · Lote ' + r.scan.lote : ''}${r.unverifiedLabel ? ' · EAN no verificado' : ''}` });
        await reload(); onChange();
      } else { feedback(false); setResult({ ok: false, title: r.message }); }
    } else {
      const r = await identifyEan(raw, env.store, env.api);
      if (r.ok) { feedback(true); setPendingEan({ ean: r.ean, lote: r.lote, sku: r.product.sku, desc: r.product.description }); setQty(''); }
      else { feedback(false); setResult({ ok: false, title: r.message }); }
    }
  }, [kind, ctx, env, reload, onChange]);

  // Las lecturas se procesan de a una, en orden, aunque lleguen muy seguidas.
  const enqueue = useCallback((raw: string) => { chain.current = chain.current.then(() => handle(raw)).catch(e => setResult({ ok: false, title: 'Error: ' + e.message })); }, [handle]);

  useEffect(() => { let off = () => {}; startHardwareScanner(enqueue).then(f => { off = f; }); return () => off(); }, [enqueue]);
  useEffect(() => { if (!pendingEan) input.current?.focus(); }, [pendingEan, rows]);

  const confirmQty = async () => {
    const q = parseQuantity(qty);
    if (!q || !pendingEan || kind === 'series') return;
    await env.store.addScan(buildEanScan(kind, ctx, pendingEan.ean, q, pendingEan.lote));
    setResult({ ok: true, title: pendingEan.ean, sub: `${q} · ${pendingEan.sku}` });
    setPendingEan(null); await reload(); onChange();
  };

  return (
    <>
      <header><button onClick={onBack}>←</button><h1>{TITLE[kind]} · {zoneName} · C{ctx.count}</h1></header>
      <main>
        <div className={`result ${result ? (result.ok ? 'ok' : 'err') : 'idle'}`}>
          {result ? <>{result.title}{result.sub && <small>{result.sub}</small>}</> : 'Apuntá y apretá el gatillo'}
        </div>
        {pendingEan ? (
          <div className="card">
            <b>{pendingEan.ean}</b><div className="muted">{pendingEan.sku} · {pendingEan.desc}{pendingEan.lote && ` · Lote ${pendingEan.lote}`}</div>
            <input inputMode="decimal" autoFocus placeholder={kind === 'mp' ? 'Cantidad (ej. 12,5)' : 'Cantidad'} value={qty} onChange={e => setQty(e.target.value)}
              onKeyDown={e => e.key === 'Enter' && confirmQty()} />
            <div className="row"><button className="btn secondary" onClick={() => setPendingEan(null)}>Cancelar</button>
              <button className="btn" disabled={!parseQuantity(qty)} onClick={confirmQty}>Agregar</button></div>
          </div>
        ) : (
          <>
            {/* Respaldo: lector en modo teclado (wedge). El código llega tipeado y termina en Enter. */}
            <input ref={input} placeholder="Código (lector en modo teclado)" value={text} autoComplete="off"
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { enqueue(text); setText(''); } }} />
            <div className="row">
              <button className="btn secondary" onClick={() => softTrigger()}>Leer</button>
              <button className="btn secondary" onClick={async () => { try { const r = await scanWithCamera(); if (r) enqueue(r); } catch (e: any) { setResult({ ok: false, title: e.message }); } }}>Cámara</button>
            </div>
          </>
        )}
        <div className="muted">Esta sesión: {rows.length >= 30 ? '30+' : rows.length} lecturas (últimas 30)</div>
        <ul className="list">{rows.map(r => (
          <li key={r.id}><span>{r.code}{kind !== 'series' && ` × ${r.quantity}`}</span>
            <span className={`badge ${r.status === 'sent' ? 'good' : r.status === 'rejected' ? 'bad' : 'warn'}`}>{r.status === 'sent' ? 'enviada' : r.status === 'rejected' ? (r.reason ?? 'rechazada') : 'pendiente'}</span></li>))}</ul>
      </main>
    </>
  );
}
