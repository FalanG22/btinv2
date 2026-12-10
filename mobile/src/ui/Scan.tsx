import { useCallback, useEffect, useRef, useState } from 'react';
import type { Env } from './App';
import type { Scan as ScanRow, ScanKind } from '../core/types';
import { readSerial, identifyEan, buildEanScan, buildSerialScan, parseQuantity, BIG_QUANTITY, type ScanContext } from '../core/scan';
import { startHardwareScanner, scanWithCamera, softTrigger, feedback } from '../scanner';
import { syncSessionReads, voidScan, correctQuantity } from '../core/sync';
import { Camera as CameraIcon, Radio } from 'lucide-react';
import { Header } from './Header';
import { CameraBanner, useCameraPermission } from './CameraGate';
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
        <Header title={TITLE[kind]} subtitle="Elegí zona y conteo" onBack={onBack} />
        <main>
          <select value={zoneId} onChange={e => setZoneId(e.target.value)}>
            <option value="">Elegí la zona…</option>
            {zones.map(z => <option key={z.id} value={z.id}>{z.name}</option>)}
          </select>
          <div className="seg">{[1, 2, 3].map(n => (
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
  const [bigOk, setBigOk] = useState(false); // segunda confirmación de una cantidad alta
  const [unknown, setUnknown] = useState<{ serial: string; lote: string | null } | null>(null);
  const [selected, setSelected] = useState<ScanRow | null>(null);
  const [editQty, setEditQty] = useState('');
  const [busy, setBusy] = useState(false);
  const [text, setText] = useState('');
  const cam = useCameraPermission(); // pide el permiso de cámara al entrar
  const input = useRef<HTMLInputElement>(null);
  const chain = useRef<Promise<void>>(Promise.resolve());
  const pendingRef = useRef(pendingEan); pendingRef.current = pendingEan;
  // Mientras se espera una confirmación (cantidad, serie fuera del maestro o corrección), el gatillo no lee.
  const blockedRef = useRef(false); blockedRef.current = !!pendingEan || !!unknown || !!selected;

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
    if (blockedRef.current) return; // hay algo por confirmar
    if (kind === 'series') {
      const r = await readSerial(raw, ctx, env.store, env.api);
      if (r.ok) {
        await env.store.addScan(r.scan);
        feedback(true);
        setResult({ ok: true, title: r.scan.code, sub: `${r.product.sku}${r.scan.lote ? ' · Lote ' + r.scan.lote : ''}${r.unverifiedLabel ? ' · EAN no verificado' : ''}` });
        await reload(); onChange();
      } else if (r.code === 'no_existe' && r.serial) {
        // Lo que está físicamente se cuenta: se ofrece registrarla y un administrador la da de alta.
        feedback(false); setResult({ ok: false, title: r.message }); setUnknown({ serial: r.serial, lote: r.lote ?? null });
      } else { feedback(false); setResult({ ok: false, title: r.message }); }
    } else {
      const r = await identifyEan(raw, env.store, env.api);
      if (r.ok) { feedback(true); setPendingEan({ ean: r.ean, lote: r.lote, sku: r.product.sku, desc: r.product.description }); setQty(''); setBigOk(false); }
      else { feedback(false); setResult({ ok: false, title: r.message }); }
    }
  }, [kind, ctx, env, reload, onChange]);

  // Las lecturas se procesan de a una, en orden, aunque lleguen muy seguidas.
  const enqueue = useCallback((raw: string) => { chain.current = chain.current.then(() => handle(raw)).catch(e => setResult({ ok: false, title: 'Error: ' + e.message })); }, [handle]);

  useEffect(() => { let off = () => {}; startHardwareScanner(enqueue).then(f => { off = f; }); return () => off(); }, [enqueue]);
  useEffect(() => { if (!pendingEan && !unknown && !selected) input.current?.focus(); }, [pendingEan, unknown, selected, rows]);

  const confirmQty = async () => {
    const q = parseQuantity(qty);
    if (!q || !pendingEan || kind === 'series') return;
    if (q >= BIG_QUANTITY && !bigOk) { setBigOk(true); return; }
    await env.store.addScan(buildEanScan(kind, ctx, pendingEan.ean, q, pendingEan.lote));
    setResult({ ok: true, title: pendingEan.ean, sub: `${q} · ${pendingEan.sku}` });
    setPendingEan(null); setBigOk(false); await reload(); onChange();
  };

  const registerUnknown = async () => {
    if (!unknown) return;
    const scan = buildSerialScan(ctx, unknown.serial, unknown.lote);
    await env.store.addScan(scan);
    setResult({ ok: true, title: unknown.serial, sub: 'Fuera del maestro: queda para dar de alta' });
    setUnknown(null); await reload(); onChange();
  };

  const run = async (f: () => Promise<void>, okTitle: string) => {
    setBusy(true);
    try { await f(); setResult({ ok: true, title: okTitle }); setSelected(null); await reload(); onChange(); }
    catch (e: any) { setResult({ ok: false, title: e.message?.includes('fetch') ? 'Sin conexión: no se pudo corregir en el servidor.' : e.message }); }
    setBusy(false);
  };
  const canTouch = (r: ScanRow) => !r.id.startsWith('srv-');

  return (
    <>
      <Header title={TITLE[kind]} subtitle={`${zoneName} · Conteo ${ctx.count}`} onBack={onBack} />
      <main>
        <CameraBanner state={cam.state} onAsk={cam.ask} />
        <div className={`result ${result ? (result.ok ? 'ok' : 'err') : 'idle'}`}>
          {result ? <>{result.title}{result.sub && <small>{result.sub}</small>}</> : 'Apuntá y apretá el gatillo'}
        </div>
        {unknown ? (
          <div className="card">
            <b>{unknown.serial}</b>
            <div className="muted">No está en el maestro. Si la serie está físicamente acá, registrala: un administrador la da de alta con su SKU.</div>
            <div className="row"><button className="btn secondary" onClick={() => setUnknown(null)}>Descartar</button>
              <button className="btn" onClick={registerUnknown}>Registrar igual</button></div>
          </div>
        ) : selected ? (
          <div className="card">
            <b>{selected.code}{kind !== 'series' && ` × ${selected.quantity}`}</b>
            <div className="muted">{selected.status === 'sent' ? 'Enviada: la corrección necesita conexión.' : selected.status === 'rejected' ? 'Rechazada.' : 'Pendiente de envío.'}</div>
            {kind !== 'series' && selected.status !== 'rejected' && (
              <>
                <input inputMode="decimal" placeholder="Cantidad correcta" value={editQty} onChange={e => setEditQty(e.target.value)} />
                <button className="btn" disabled={busy || !parseQuantity(editQty)}
                  onClick={() => run(() => correctQuantity(env.api, env.store, selected, parseQuantity(editQty)!), `Cantidad corregida: ${parseQuantity(editQty)}`)}>Corregir cantidad</button>
              </>
            )}
            <div className="row">
              <button className="btn secondary" disabled={busy} onClick={() => setSelected(null)}>Volver</button>
              <button className="btn danger" disabled={busy} onClick={() => run(() => voidScan(env.api, env.store, selected), `Anulada: ${selected.code}`)}>Anular lectura</button>
            </div>
          </div>
        ) : pendingEan ? (
          <div className="card">
            <b>{pendingEan.ean}</b><div className="muted">{pendingEan.sku} · {pendingEan.desc}{pendingEan.lote && ` · Lote ${pendingEan.lote}`}</div>
            <input inputMode="decimal" autoFocus placeholder={kind === 'mp' ? 'Cantidad (ej. 12,5)' : 'Cantidad'} value={qty} onChange={e => { setQty(e.target.value); setBigOk(false); }}
              onKeyDown={e => e.key === 'Enter' && confirmQty()} />
            {bigOk && <div className="err-text">Cantidad alta ({parseQuantity(qty)}). Revisala y tocá Confirmar.</div>}
            <div className="row"><button className="btn secondary" onClick={() => { setPendingEan(null); setBigOk(false); }}>Cancelar</button>
              <button className="btn" disabled={!parseQuantity(qty)} onClick={confirmQty}>{bigOk ? 'Confirmar' : 'Agregar'}</button></div>
          </div>
        ) : (
          <>
            {/* Respaldo: lector en modo teclado (wedge). El código llega tipeado y termina en Enter. */}
            <input ref={input} placeholder="Código (lector en modo teclado)" value={text} autoComplete="off"
              onChange={e => setText(e.target.value)}
              onKeyDown={e => { if (e.key === 'Enter' && text.trim()) { enqueue(text); setText(''); } }} />
            <div className="row">
              <button className="btn secondary" onClick={() => softTrigger()}><Radio size={18} /> Leer</button>
              <button className="btn secondary" onClick={async () => { try { const r = await scanWithCamera(); if (r) enqueue(r); } catch (e: any) { setResult({ ok: false, title: e.message }); cam.refresh(); } }}><CameraIcon size={18} /> Cámara</button>
            </div>
          </>
        )}
        <div className="muted">Esta sesión: {rows.length >= 30 ? '30+' : rows.length} lecturas (últimas 30). Tocá una para anularla{kind !== 'series' ? ' o corregir la cantidad' : ''}.</div>
        <ul className="list">{rows.map(r => (
          <li key={r.id} onClick={() => { if (canTouch(r) && !pendingEan && !unknown) { setSelected(r); setEditQty(String(r.quantity)); } }}><span>{r.code}{kind !== 'series' && ` × ${r.quantity}`}</span>
            <span className={`badge ${r.status === 'sent' ? 'good' : r.status === 'rejected' ? 'bad' : 'warn'}`}>{r.status === 'sent' ? 'enviada' : r.status === 'rejected' ? (r.reason ?? 'rechazada') : 'pendiente'}</span></li>))}</ul>
      </main>
    </>
  );
}
