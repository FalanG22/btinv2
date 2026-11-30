import { Preferences } from '@capacitor/preferences';
import type { Session } from './core/httpApi';

export const DEFAULT_SERVER = 'http://192.168.171.185:9002';
export const APP_VERSION = '0.2.1';

const get = async (k: string) => (await Preferences.get({ key: k })).value;
const set = (key: string, value: string) => Preferences.set({ key, value });

export const getServer = async () => (await get('server')) || DEFAULT_SERVER;
export const setServer = (v: string) => set('server', v.trim());

export async function getDeviceId(): Promise<string> {
  let id = await get('deviceId');
  if (!id) { id = crypto.randomUUID(); await set('deviceId', id); }
  return id;
}
export async function getSession(): Promise<Session | null> {
  const s = await get('session');
  if (!s) return null;
  const x = JSON.parse(s) as Session;
  return x.expiresAt > Date.now() ? x : null;
}
export const saveSession = (s: Session) => set('session', JSON.stringify(s));
export const clearSession = () => Preferences.remove({ key: 'session' });

export type Zone = { id: string; name: string };
export const getZones = async (): Promise<Zone[]> => JSON.parse((await get('zones')) || '[]');
export const saveZones = (z: Zone[]) => set('zones', JSON.stringify(z));

/** La sesión de lectura (zona + conteo) conserva su id mientras no se cierre, así un EAN/MP retomado sigue en la misma sesión. */
export async function sessionIdFor(kind: string, zoneId: string, count: number): Promise<string> {
  const key = `sid.${kind}.${zoneId}.${count}`;
  let id = await get(key);
  if (!id) { id = crypto.randomUUID(); await set(key, id); }
  return id;
}
export const closeSessionId = (kind: string, zoneId: string, count: number) => Preferences.remove({ key: `sid.${kind}.${zoneId}.${count}` });
