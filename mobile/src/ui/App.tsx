import { useCallback, useEffect, useRef, useState } from 'react';
import { SqliteStore } from '../core/sqliteStore';
import { makeApi, login, fetchZones, sendHeartbeat, AuthError, type Session } from '../core/httpApi';
import { checkInventory, flushQueue, syncMaster, type MasterProgress } from '../core/sync';
import { Barcode, Boxes, CloudUpload, Database, LogOut, PackageSearch, RefreshCw, ScanBarcode, Search, Settings as SettingsIcon, Wifi, WifiOff } from 'lucide-react';
import { Header } from './Header';
import type { Api, Store } from '../core/types';
import * as S from '../settings';
import { Scan } from './Scan';
import { Lookup } from './Lookup';
import { onCameraOverlay } from '../scanner';
import { KeepAwake } from '@capacitor-community/keep-awake';

export type Env = { store: Store; api: Api; server: string; session: Session };
type Screen = 'home' | 'series' | 'ean' | 'mp' | 'lookup' | 'pending' | 'master' | 'settings';
type Status = { pending: number; rejected: number; products: number; syncedAt: string | null; msg: string | null; busy: boolean; progress: MasterProgress | null; phase: string | null };

export function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [server, setServer] = useState(S.DEFAULT_SERVER);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [screen, setScreen] = useState<Screen>('home');
  const [status, setStatus] = useState<Status>({ pending: 0, rejected: 0, products: 0, syncedAt: null, msg: null, busy: false, progress: null, phase: null });
  const sessionRef = useRef<Session | null>(null);
  sessionRef.current = session ?? null;

  useEffect(() => {
    (async () => {
      setStore(await SqliteStore.open());
      setServer(await S.getServer());
      setSession(await S.getSession());
    })().catch(e => alert('No se pudo abrir la base local: ' + e.message));
  }, []);

  const api = useCallback((): Api => makeApi(server, () => sessionRef.current?.token ?? null, () => { S.clearSession(); setSession(null); }), [server]);

  const refreshStatus = useCallback(async (patch: Partial<Status> = {}) => {
    if (!store) return;
    const [pending, rejected, products, syncedAt] = await Promise.all([
      store.countScans('pending'), store.countScans('rejected'), store.countProducts(), store.getMeta('master.syncedAt'),
    ]);
    setStatus(s => ({ ...s, pending, rejected, products, syncedAt, ...patch }));
  }, [store]);

  // Sincronización: envía pendientes cada 15 s y baja cambios del maestro cada 3 min (y al abrir).
  const busy = useRef(false);
  const lastMaster = useRef(0);
  const syncNow = useCallback(async (forceMaster = false) => {
    if (!store || !sessionRef.current || busy.current) return;
    busy.current = true;
    try {
      setStatus(s => ({ ...s, busy: true, phase: 'Conectando…', progress: null }));
      const a = api();
      let msg: string | null = null;
      // Antes de enviar: si en la web se cerró el inventario, se limpian las lecturas viejas.
      try {
        setStatus(s => ({ ...s, phase: 'Revisando inventario…' }));
        const inv = await checkInventory(a, store);
        if (inv.changed) msg = `Empezó un inventario nuevo: se limpiaron las lecturas anteriores${inv.discarded ? ` y ${inv.discarded} pendientes leídas antes del cierre quedaron rechazadas` : ''}.`;
      } catch (e) { if (e instanceof AuthError) throw e; /* servidor viejo o sin red: se sigue */ }
      if ((await store.countScans('pending')) > 0) {
        setStatus(s => ({ ...s, phase: 'Enviando lecturas…' }));
        const r = await flushQueue(a, store);
        if (r.failed) msg = 'Sin conexión: las lecturas quedan guardadas en el equipo.';
      }
      if (!(msg ?? '').startsWith('Sin conexión') && (forceMaster || Date.now() - lastMaster.current > 3 * 60_000)) {
        setStatus(s => ({ ...s, phase: 'Actualizando maestro…' }));
        let lastUi = 0;
        // Pantalla encendida mientras baja el maestro: si el equipo se bloquea, Android corta la red.
        await KeepAwake.keepAwake().catch(() => {});
        try {
          await syncMaster(a, store, {
            // La pantalla se refresca como mucho 4 veces por segundo.
            onProgress: p => { if (Date.now() - lastUi < 250) return; lastUi = Date.now(); setStatus(s => ({ ...s, progress: p })); },
          });
        } finally { await KeepAwake.allowSleep().catch(() => {}); }
        lastMaster.current = Date.now();
        await sendHeartbeat(server, sessionRef.current.token, {
          appVersion: S.APP_VERSION,
          masterGeneration: Number((await store.getMeta('master.generation')) ?? 0) || null,
          masterCursor: (await store.getMeta('master.cursor')) || null,
          pendingScans: await store.countScans('pending'),
        });
      }
      await refreshStatus({ msg, busy: false, progress: null, phase: null });
    } catch (e: any) {
      // Se muestra el motivo real; lo descargado hasta acá queda guardado y la próxima sincronización sigue desde ahí.
      const net = e instanceof TypeError || /network|failed to fetch|timeout|timed out|connect|unreachable|host/i.test(String(e?.message));
      if (!(e instanceof AuthError)) await refreshStatus({ msg: net ? 'Sin conexión con el servidor. Se retoma donde quedó.' : `Error al sincronizar: ${e?.message ?? e}`, busy: false, progress: null, phase: null });
      else setStatus(s => ({ ...s, busy: false, progress: null, phase: null }));
    } finally { busy.current = false; }
  }, [store, api, refreshStatus, server]);

  useEffect(() => {
    if (!store || !session) return;
    refreshStatus(); syncNow(true);
    const t = setInterval(() => syncNow(false), 15_000);
    return () => clearInterval(t);
  }, [store, session, syncNow, refreshStatus]);

  if (!store || session === undefined) return <div className="app"><main>Abriendo…</main></div>;
  if (!session) return <Login server={server} onServer={setServer} onDone={s => setSession(s)} />;

  const env: Env = { store, api: api(), server, session };
  const back = () => { setScreen('home'); refreshStatus(); syncNow(); };

  return (
    <div className="app">
      {screen === 'home' && (
        <Home env={env} status={status} go={setScreen} onSync={() => syncNow(true)}
          onLogout={async () => { await S.clearSession(); setSession(null); }} />
      )}
      {(screen === 'series' || screen === 'ean' || screen === 'mp') && <Scan env={env} kind={screen === 'series' ? 'series' : screen} onBack={back} onChange={() => refreshStatus()} />}
      {screen === 'lookup' && <Lookup env={env} onBack={back} />}
      {screen === 'pending' && <Pending store={store} onBack={back} />}
      {screen === 'master' && <Master env={env} status={status} onBack={back} onSync={() => syncNow(true)} />}
      {screen === 'settings' && <Settings server={server} onSaved={setServer} onBack={back} />}
      <CameraOverlay />
    </div>
  );
}

function Login({ server, onServer, onDone }: { server: string; onServer: (s: string) => void; onDone: (s: Session) => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  return (
    <div className="app">
      <Header title="BT Inventario" subtitle="Ingresá con tu usuario" />
      <main>
        <input placeholder="Email" inputMode="email" autoCapitalize="none" value={email} onChange={e => setEmail(e.target.value)} />
        <input placeholder="Contraseña" type="password" value={password} onChange={e => setPassword(e.target.value)} />
        <button className="btn" disabled={busy || !email || !password} onClick={async () => {
          setBusy(true); setErr(null);
          try {
            const s = await login(server, { email, password, deviceId: await S.getDeviceId(), deviceName: 'Colectora', appVersion: S.APP_VERSION });
            await S.saveSession(s);
            try { await S.saveZones(await fetchZones(server, s.token)); } catch { /* se reintenta al abrir una zona */ }
            onDone(s);
          } catch (e: any) { setErr(e.message || 'No se pudo iniciar sesión.'); }
          setBusy(false);
        }}>{busy ? 'Ingresando…' : 'Ingresar'}</button>
        {err && <div className="err-text">{err}</div>}
        <div className="muted">Servidor: {server}</div>
        <details><summary className="muted">Cambiar servidor</summary>
          <input value={server} onChange={e => onServer(e.target.value)} onBlur={() => S.setServer(server)} />
        </details>
      </main>
    </div>
  );
}

function SyncProgress({ status }: { status: Status }) {
  if (!status.busy) return null;
  const p = status.progress;
  return (
    <div>
      <div className={`progress ${p?.pct == null ? 'indet' : ''}`}><div style={p?.pct != null ? { width: `${p.pct}%` } : undefined} /></div>
      <div className="row" style={{ marginTop: 6 }}>
        <span className="muted">{status.phase ?? 'Sincronizando…'}</span>
        {p && <b>{p.pct != null ? `${p.pct}%` : ''}{p.total != null ? ` · ${p.added.toLocaleString('es-AR')} de ${p.total.toLocaleString('es-AR')}` : p.added > 0 ? `${p.added.toLocaleString('es-AR')} códigos` : ''}</b>}
      </div>
    </div>
  );
}

function Home({ env, status, go, onSync, onLogout }: { env: Env; status: Status; go: (s: Screen) => void; onSync: () => void; onLogout: () => void }) {
  const offline = !!status.msg?.startsWith('Sin conexión');
  return (
    <>
      <Header title="BT Inventario" subtitle={env.session.user.name}
        right={<button className="icon-btn" onClick={onLogout} aria-label="Salir"><LogOut size={20} /></button>} />
      <main>
        <div className="card status-card">
          <div className="row">
            <span className={`pill ${status.busy ? 'busy' : offline ? 'warn' : 'good'}`}>
              {offline ? <WifiOff size={14} /> : <Wifi size={14} />}{status.busy ? 'Sincronizando' : offline ? 'Sin conexión' : 'En línea'}
            </span>
            <button className="btn small secondary" disabled={status.busy} onClick={onSync}><RefreshCw size={16} /> Sincronizar</button>
          </div>
          <SyncProgress status={status} />
          <div className="stats">
            <div className="stat"><b>{status.products.toLocaleString('es-AR')}</b><span>códigos en el equipo</span></div>
            <div className="stat"><b>{status.pending}</b><span>por enviar</span></div>
          </div>
          <span className="muted">{status.syncedAt ? `Última actualización: ${new Date(status.syncedAt).toLocaleString('es-AR')}` : 'El maestro todavía no terminó de actualizarse'}</span>
          {status.msg && <span className={offline ? 'err-text' : 'muted'}>{status.msg}</span>}
        </div>

        <div className="tiles">
          <button className="tile t-series" onClick={() => go('series')}><span className="ico"><ScanBarcode size={26} /></span><span>Escanear series<br /><small>Zona y conteo</small></span></button>
          <button className="tile t-ean" onClick={() => go('ean')}><span className="ico"><Barcode size={26} /></span><span>Escanear EAN<br /><small>Con cantidad</small></span></button>
          <button className="tile t-mp" onClick={() => go('mp')}><span className="ico"><Boxes size={26} /></span><span>Escanear MP<br /><small>Materia prima</small></span></button>
          <button className="tile t-look" onClick={() => go('lookup')}><span className="ico"><Search size={26} /></span><span>Consultar código<br /><small>SKU y lote</small></span></button>
        </div>

        <div className="menu">
          <button onClick={() => go('pending')}><span className="mi"><CloudUpload size={20} /></span><span className="grow">Pendientes de envío</span>
            {status.rejected > 0 && <span className="badge bad">{status.rejected} rechazadas</span>}
            <span className={`badge ${status.pending ? 'warn' : 'good'}`}>{status.pending}</span></button>
          <button onClick={() => go('master')}><span className="mi"><Database size={20} /></span><span className="grow">Maestro</span></button>
          <button onClick={() => go('settings')}><span className="mi"><SettingsIcon size={20} /></span><span className="grow">Ajustes</span></button>
        </div>
        <div className="muted" style={{ textAlign: 'center' }}>Versión {S.APP_VERSION}</div>
      </main>
    </>
  );
}

function Pending({ store, onBack }: { store: Store; onBack: () => void }) {
  const [rows, setRows] = useState<{ id: string; code: string; reason: string | null; status: string; kind: string }[]>([]);
  useEffect(() => {
    (async () => {
      const p = await store.pendingScans(200);
      setRows(p.map(s => ({ id: s.id, code: s.code, reason: s.reason, status: s.status, kind: s.kind })));
    })();
  }, [store]);
  return (
    <>
      <Header title="Pendientes de envío" onBack={onBack} />
      <main>
        {rows.length === 0 ? <div className="card">No hay lecturas pendientes. Todo está enviado.</div> :
          <ul className="list">{rows.map(r => <li key={r.id}><span>{r.code}</span><span className="badge">{r.kind}</span></li>)}</ul>}
        <div className="muted">Se envían solas cuando hay conexión.</div>
      </main>
    </>
  );
}

function Master({ env, status, onBack, onSync }: { env: Env; status: Status; onBack: () => void; onSync: () => void }) {
  const [gen, setGen] = useState<string | null>(null);
  useEffect(() => { env.store.getMeta('master.generation').then(setGen); }, [env.store, status.syncedAt]);
  return (
    <>
      <Header title="Maestro" onBack={onBack} />
      <main>
        <div className="card status-card">
          <div className="stats">
            <div className="stat"><b>{status.products.toLocaleString('es-AR')}</b><span>códigos</span></div>
            <div className="stat"><b>{gen ?? '-'}</b><span>generación</span></div>
          </div>
          <span className="muted">Última sincronización: {status.syncedAt ? new Date(status.syncedAt).toLocaleString('es-AR') : 'nunca'}</span>
          <SyncProgress status={status} />
        </div>
        <button className="btn" disabled={status.busy} onClick={onSync}><PackageSearch size={20} /> {status.busy ? 'Sincronizando…' : 'Actualizar ahora'}</button>
        {status.msg && <div className="err-text">{status.msg}</div>}
      </main>
    </>
  );
}

function Settings({ server, onSaved, onBack }: { server: string; onSaved: (s: string) => void; onBack: () => void }) {
  const [v, setV] = useState(server);
  return (
    <>
      <Header title="Ajustes" onBack={onBack} />
      <main>
        <label className="muted">Servidor</label>
        <input value={v} onChange={e => setV(e.target.value)} />
        <button className="btn" onClick={async () => { await S.setServer(v); onSaved(v.trim()); onBack(); }}>Guardar</button>
        <div className="muted">Versión {S.APP_VERSION}. La app solo puede usar HTTP hacia 192.168.171.185 (ver network_security_config.xml).</div>
      </main>
    </>
  );
}

function CameraOverlay() {
  const [open, setOpen] = useState(false);
  const [msg, setMsg] = useState('');
  const cancelRef = useRef<() => void>(() => {});
  useEffect(() => onCameraOverlay((o, c, m) => { cancelRef.current = c; setOpen(o); if (m) setMsg(m); }), []);
  if (!open) return null;
  const error = msg.startsWith('Error');
  return (
    <div className={`cam-overlay${error ? ' cam-error' : ''}`}>
      <div className="cam-top">{msg}</div>
      <div className="cam-frame" />
      <button className="btn cam-cancel" onClick={() => cancelRef.current()}>{error ? 'Cerrar' : 'Cancelar'}</button>
    </div>
  );
}
