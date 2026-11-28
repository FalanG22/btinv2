// Entradas de lectura: lector integrado (DataWedge por intent), cámara (ML Kit) y teclado (wedge, desde la pantalla).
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

/** Cámara (ML Kit, sin internet). Devuelve el texto leído o null si se canceló. Puede no estar en equipos sin Google Play Services. */
export async function scanWithCamera(): Promise<string | null> {
  const { BarcodeScanner } = await import('@capacitor-mlkit/barcode-scanning');
  const perm = await BarcodeScanner.requestPermissions();
  if (perm.camera !== 'granted' && perm.camera !== 'limited') throw new Error('Sin permiso de cámara.');
  const { barcodes } = await BarcodeScanner.scan();
  return barcodes[0]?.rawValue ?? null;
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
