// Entradas de lectura: lector integrado (DataWedge por intent), cámara (ML Kit) y teclado (wedge, desde la pantalla).
import { LensFacing } from '@capacitor-mlkit/barcode-scanning';
import { registerPlugin, Capacitor, type PluginListenerHandle } from '@capacitor/core';

type DataWedgePlugin = {
  configure(): Promise<void>;
  softTrigger(): Promise<void>;
  addListener(ev: 'scan', cb: (e: { data: string; labelType: string }) => void): Promise<PluginListenerHandle>;
};
const DataWedge = registerPlugin<DataWedgePlugin>('DataWedge');

/** Crea el perfil de DataWedge de esta app y empieza a escuchar. Devuelve la función para dejar de escuchar. */
export async function startHardwareScanner(onScan: (raw: string) => void): Promise<() => void> {
  if (Capacitor.getPlatform() !== 'android') return () => {};
  try { await DataWedge.configure(); } catch { /* equipo sin DataWedge: se usa el teclado */ }
  const h = await DataWedge.addListener('scan', e => onScan(e.data));
  return () => { h.remove(); };
}

export const softTrigger = () => DataWedge.softTrigger().catch(() => {});

export type CameraState = 'granted' | 'prompt' | 'denied' | 'unavailable';

const mlkit = () => import('@capacitor-mlkit/barcode-scanning').then(m => m.BarcodeScanner);

/** Estado actual del permiso de cámara, sin mostrar ningún diálogo. */
export async function cameraState(): Promise<CameraState> {
  if (Capacitor.getPlatform() !== 'android') return 'unavailable';
  try {
    const r = (await (await mlkit()).checkPermissions()).camera;
    return r === 'granted' || r === 'limited' ? 'granted' : r === 'denied' ? 'denied' : 'prompt';
  } catch { return 'unavailable'; }
}

/** Muestra el diálogo del sistema (solo si Android todavía lo permite) y devuelve el estado resultante. */
export async function askCameraPermission(): Promise<CameraState> {
  try {
    const r = (await (await mlkit()).requestPermissions()).camera;
    return r === 'granted' || r === 'limited' ? 'granted' : r === 'denied' ? 'denied' : 'prompt';
  } catch { return 'unavailable'; }
}

/** Abre los ajustes de la app (cuando Android ya no vuelve a mostrar el diálogo). */
export async function openAppSettings() { try { await (await mlkit()).openSettings(); } catch { /* sin ajustes */ } }

/**
 * Cámara (ML Kit, sin internet). Devuelve el texto leído o null si se canceló.
 * Usa el lector de Google (Play Services): si el módulo falta, lo instala una vez.
 */
type CamListener = (open: boolean, cancel: () => void) => void;

let camListener: CamListener | null = null;
export function onCameraOverlay(fn: CamListener) { camListener = fn; return () => { if (camListener === fn) camListener = null; }; }

/** Abre la vista previa de la cámara dentro de la app (CameraX) y devuelve el primer código leído, o null si se cancela. */
export async function scanWithCamera(): Promise<string | null> {
  const scanner = await mlkit();
  let state = await cameraState();
  if (state === 'prompt') state = await askCameraPermission();
  if (state === 'denied') throw new Error('La cámara no tiene permiso. Habilitalo en Ajustes de la app.');
  const root = document.documentElement;
  return new Promise<string | null>(async (resolve, reject) => {
    let done = false;
    const handles: { remove: () => Promise<void> }[] = [];
    const finish = async (value: string | null, err?: Error) => {
      if (done) return;
      done = true;
      root.classList.remove('cam-active');
      camListener?.(false, () => {});
      for (const h of handles) { try { await h.remove(); } catch {} }
      try { await scanner.stopScan(); } catch {}
      err ? reject(err) : resolve(value);
    };
    try {
      handles.push(await scanner.addListener('barcodesScanned', (e: any) => {
        const v = e.barcodes?.[0]?.rawValue;
        if (v) finish(v);
      }));
      handles.push(await scanner.addListener('scanError', (e: any) => finish(null, new Error(e?.message || 'Error de cámara'))));
      root.classList.add('cam-active');
      camListener?.(true, () => finish(null));
      await scanner.startScan({ lensFacing: LensFacing.Back });
    } catch (e: any) {
      finish(null, new Error('No se pudo abrir la cámara: ' + (e?.message ?? e)));
    }
  });
}


let audio: AudioContext | null = null;
/** Pitido corto (ok) o largo y grave (error), más vibración. */
export function feedback(ok: boolean) {
  try {
    audio = audio ?? new (window.AudioContext || (window as any).webkitAudioContext)();
    const o = audio.createOscillator(), g = audio.createGain();
    o.type = 'square'; o.frequency.value = ok ? 1800 : 300; g.gain.value = 0.15;
    o.connect(g); g.connect(audio.destination);
    o.start(); o.stop(audio.currentTime + (ok ? 0.08 : 0.5));
  } catch { /* sin audio */ }
  try { navigator.vibrate?.(ok ? 40 : [200, 80, 200]); } catch { /* sin vibración */ }
}
