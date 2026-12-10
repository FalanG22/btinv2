import { useCallback, useEffect, useState } from 'react';
import { Camera, Settings } from 'lucide-react';
import { askCameraPermission, cameraState, openAppSettings, type CameraState } from '../scanner';

/**
 * Permiso de cámara automático: al entrar a una pantalla de lectura se consulta y, si Android todavía
 * no lo preguntó, se muestra el diálogo del sistema. Si ya fue denegado, `banner` explica qué hacer.
 * También se vuelve a consultar al volver de los ajustes de la app.
 */
export function useCameraPermission() {
  const [state, setState] = useState<CameraState | 'checking'>('checking');

  const refresh = useCallback(async () => setState(await cameraState()), []);
  const ask = useCallback(async () => {
    const r = await askCameraPermission();
    setState(r);
    // Si Android ya no muestra el diálogo (denegado dos veces), la única salida son los ajustes.
    if (r === 'denied') await openAppSettings();
    return r;
  }, []);

  useEffect(() => {
    let alive = true;
    (async () => {
      const s = await cameraState();
      if (!alive) return;
      setState(s);
      if (s === 'prompt') { const r = await askCameraPermission(); if (alive) setState(r); }
    })();
    const onVisible = () => { if (document.visibilityState === 'visible') refresh(); };
    document.addEventListener('visibilitychange', onVisible);
    return () => { alive = false; document.removeEventListener('visibilitychange', onVisible); };
  }, [refresh]);

  return { state, ask, refresh };
}

export function CameraBanner({ state, onAsk }: { state: CameraState | 'checking'; onAsk: () => void }) {
  if (state !== 'denied') return null;
  return (
    <div className="banner warn">
      <Camera size={22} />
      <div>
        <b>La cámara necesita permiso</b>
        <p>Sin permiso solo funciona el lector del equipo. Tocá "Permitir" y activá la cámara.</p>
        <div className="row gap">
          <button className="btn small" onClick={onAsk}><Camera size={16} /> Permitir</button>
          <button className="btn small secondary" onClick={() => openAppSettings()}><Settings size={16} /> Ajustes</button>
        </div>
      </div>
    </div>
  );
}
