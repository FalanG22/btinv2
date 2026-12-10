import { useEffect, useRef, useState } from 'react';
import type { Env } from './App';
import { parseLabel, eanFromLabel, serialFromLabel } from '../../../src/lib/label';
import { startHardwareScanner, scanWithCamera, feedback } from '../scanner';
import type { Product } from '../core/types';
import { Header } from './Header';
import { CameraBanner, useCameraPermission } from './CameraGate';

/** Escanear y ver SKU, descripción y lote de un código (con o sin red). */
export function Lookup({ env, onBack }: { env: Env; onBack: () => void }) {
  const [out, setOut] = useState<{ product: Product | null; code: string; lote: string | null } | null>(null);
  const [text, setText] = useState('');
  const cam = useCameraPermission();
  const input = useRef<HTMLInputElement>(null);

  const read = async (raw: string) => {
    const label = parseLabel(raw);
    if (!label) return;
    // Se prueba primero como serie y después como EAN: la etiqueta no dice cuál es la pantalla.
    const candidates = label.kind === 'qr' ? [serialFromLabel(label), eanFromLabel(label)] : [serialFromLabel(label), label.code];
    let product: Product | null = null, code = candidates[0];
    for (const c of candidates) {
      product = (await env.store.getProduct(c)) ?? (await env.api.lookup(c).catch(() => null)) ?? null;
      if (product) { code = c; break; }
    }
    feedback(!!product);
    setOut({ product, code, lote: label.kind === 'qr' ? label.lote : null });
  };
  useEffect(() => { let off = () => {}; startHardwareScanner(read).then(f => { off = f; }); return () => off(); }, []); // eslint-disable-line

  return (
    <>
      <Header title="Consultar código" subtitle="SKU, descripción y lote" onBack={onBack} />
      <main>
        <CameraBanner state={cam.state} onAsk={cam.ask} />
        <input ref={input} autoFocus placeholder="Escaneá o escribí un código" value={text} onChange={e => setText(e.target.value)}
          onKeyDown={e => { if (e.key === 'Enter') { read(text); setText(''); } }} />
        <button className="btn secondary" onClick={async () => { try { const r = await scanWithCamera(); if (r) read(r); } catch (e: any) { alert(e.message); } }}>Cámara</button>
        {out && (out.product
          ? <div className="card"><b>{out.code}</b><div>SKU: {out.product.sku}</div><div>{out.product.description}</div><div className="muted">Tipo: {out.product.type}{out.lote && ` · Lote ${out.lote}`}</div></div>
          : <div className="result err">No está en el maestro<small>{out.code}</small></div>)}
      </main>
    </>
  );
}
