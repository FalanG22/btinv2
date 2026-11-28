import { useCallback, useEffect, useRef, useState } from 'react';
import { SqliteStore } from '../core/sqliteStore';
import { makeApi, login, fetchZones, sendHeartbeat, AuthError, type Session } from '../core/httpApi';
import { checkInventory, flushQueue, syncMaster } from '../core/sync';
import type { Api, Store } from '../core/types';
import * as S from '../settings';
import { Scan } from './Scan';
import { Lookup } from './Lookup';

export type Env = { store: Store; api: Api; server: string; session: Session };
type Screen = 'home' | 'series' | 'ean' | 'mp' | 'lookup' | 'pending' | 'master' | 'settings';
type Status = { pending: number; rejected: number; products: number; syncedAt: string | null; msg: string | null; busy: boolean };

export function App() {
  const [store, setStore] = useState<Store | null>(null);
  const [server, setServer] = useState(S.DEFAULT_SERVER);
  const [session, setSession] = useState<Session | null | undefined>(undefined);
  const [screen, setScreen] = useState<Screen>('home');
  const [status, setStatus] = useState<Status>({ pending: 0, rejected: 0, products: 0, syncedAt: null, msg: null, busy: false });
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
      setStatus(s => ({ ...s, busy: true }));
      const a = api();
      let msg: string | null = null;
      // Antes de enviar: si en la web se cerró el inventario, se limpian las lecturas viejas.
      try {
        const inv = await checkInventory(a, store);
        if (inv.changed) msg = `Empezó un inventario nuevo: se limpiaron las lecturas anteriores${inv.discarded ? ` y ${inv.discarded} pendientes leídas antes del cierre quedaron rechazadas` : ''}.`;
      } catch (e) { if (e instanceof AuthError) throw e; /* servidor viejo o sin red: se sigue */ }
      if ((await store.countScans('pending')) > 0) {
        const r = await flushQueue(a, store);
        if (r.failed) msg = 'Sin conexión: las lecturas quedan guardadas en el equipo.';
      }
      if (!(msg ?? '').startsWith('Sin conexión') && (forceMaster || Date.now() - lastMaster.current > 3 * 60_000)) {
        await syncMaster(a, store);
        lastMaster.current = Date.now();
        await sendHeartbeat(server, sessionRef.current.token, {
          appVersion: S.APP_VERSION,
          masterGeneration: Number((await store.getMeta('master.generation')) ?? 0) || null,
          masterCursor: (await store.getMeta('master.cursor')) || null,
          pendingScans: await store.countScans('pending'),
        });
      }
      await refreshStatus({ msg, busy: false });
    } catch (e: any) {
      if (!(e instanceof AuthError)) await refreshStatus({ msg: 'Sin conexión con el servidor.', busy: false });
      else setStatus(s => ({ ...s, busy: false }));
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
    </div>
  );
}

function Login({ server, onServer, onDone }: { server: string; onServer: (s: string) => void; onDone: (s: Session) => void }) {
  const [email, setEmail] = useState(''), [password, setPassword] = useState('');
  const [err, setErr] = useState<string | null>(null), [busy, setBusy] = useState(false);
  return (
    <div className="app">
      <header><h1>BT Inventario</h1></header>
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

function Home({ env, status, go, onSync, onLogout }: { env: Env; status: Status; go: (s: Screen) => void; onSync: () => void; onLogout: () => void }) {
  const offline = !!status.msg?.startsWith('Sin conexión');
  return (
    <>
      <header><h1>Inicio</h1><button onClick={onLogout}>Salir</button></header>
      <main>
        <div className="card">
          <div className="row"><b>{env.session.user.name}</b>
            <span className={`badge ${offline ? 'warn' : 'good'}`}>{status.busy ? 'Sincronizando…' : offline ? 'Sin conexión' : 'En línea'}</span></div>
          <div className="muted">Maestro: {status.products.toLocaleString('es-AR')} códigos · {status.syncedAt ? new Date(status.syncedAt).toLocaleString('es-AR') : 'sin sincronizar'}</div>
          <div className="muted">Pendientes de envío: <b>{status.pending}</b>{status.rejected > 0 && <> · rechazadas: <b className="err-text">{status.rejected}</b></>}</div>
          {status.msg && !offline && <div className="muted">{status.msg}</div>}
        </div>
        <button className="btn" onClick={() => go('series')}>Escanear series</button>
        <button className="btn" onClick={() => go('ean')}>Escanear EAN</button>
        <button className="btn" onClick={() => go('mp')}>Escanear MP</button>
        <button className="btn secondary" onClick={() => go('lookup')}>Consultar código</button>
        <button className="btn secondary" onClick={() => go('pending')}>Pendientes de envío</button>
        <button className="btn secondary" onClick={() => go('master')}>Maestro</button>
        <button className="btn secondary" onClick={() => go('settings')}>Ajustes</button>
        <button className="btn secondary" onClick={onSync}>Sincronizar ahora</button>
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
      <header><button onClick={onBack}>←</button><h1>Pendientes de envío</h1></header>
      <main>
        {rows.length === 0 ? <div className="card">No hay lecturas pendientes.</div> :
          <ul className="list">{rows.map(r => <li key={r.id}><span>{r.code}</span><span className="muted">{r.kind}</span></li>)}</ul>}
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
      <header><button onClick={onBack}>←</button><h1>Maestro</h1></header>
      <main>
        <div className="card">
          <div>Códigos: <b>{status.products.toLocaleString('es-AR')}</b></div>
          <div>Generación: <b>{gen ?? '-'}</b></div>
          <div>Última sincronización: <b>{status.syncedAt ? new Date(status.syncedAt).toLocaleString('es-AR') : 'nunca'}</b></div>
        </div>
        <button className="btn" disabled={status.busy} onClick={onSync}>{status.busy ? 'Sincronizando…' : 'Actualizar ahora'}</button>
        {status.msg && <div className="err-text">{status.msg}</div>}
      </main>
    </>
  );
}

function Settings({ server, onSaved, onBack }: { server: string; onSaved: (s: string) => void; onBack: () => void }) {
  const [v, setV] = useState(server);
  return (
    <>
      <header><button onClick={onBack}>←</button><h1>Ajustes</h1></header>
      <main>
        <label className="muted">Servidor</label>
        <input value={v} onChange={e => setV(e.target.value)} />
        <button className="btn" onClick={async () => { await S.setServer(v); onSaved(v.trim()); onBack(); }}>Guardar</button>
        <div className="muted">Versión {S.APP_VERSION}. Importante: la app solo puede usar HTTP hacia 192.168.171.185 (ver network_security_config.xml).</div>
      </main>
    </>
  );
}
