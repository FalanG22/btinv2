// Cliente de la API del servidor (/api/m/*). Con CapacitorHttp activo, fetch sale por el lado nativo.
import type { Api, ChangesResponse, ItemStatus, Product } from './types';

export class AuthError extends Error {}

export type Session = { token: string; expiresAt: number; user: { id: string; name: string; email: string; company: string; role: string } };

export function makeApi(baseUrl: string, getToken: () => string | null, onUnauthorized?: () => void): Api {
  const base = baseUrl.replace(/\/+$/, '');
  async function call<T>(path: string, init: RequestInit = {}): Promise<T> {
    const token = getToken();
    const res = await fetch(base + path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...(init.headers as any) },
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 401 || res.status === 403) { onUnauthorized?.(); throw new AuthError(data?.message || 'Sesión inválida.'); }
    if (!res.ok) throw new Error(data?.message || `Error ${res.status}`);
    return data as T;
  }
  const post = (path: string, body: unknown) => call<{ results: { clientId: string; status: ItemStatus }[] }>(path, { method: 'POST', body: JSON.stringify(body) });

  return {
    changes: ({ cursor, deletedSince, limit, withRemaining }) => {
      const q = new URLSearchParams();
      if (cursor) q.set('cursor', cursor);
      if (deletedSince) q.set('deletedSince', String(deletedSince));
      if (limit) q.set('limit', String(limit));
      if (withRemaining) q.set('withRemaining', '1');
      return call<ChangesResponse>(`/api/m/master/changes?${q}`);
    },
    lookup: async code => (await call<{ product: Product | null }>(`/api/m/master/lookup?code=${encodeURIComponent(code)}`)).product,
    sessionReads: p => call(`/api/m/sessions/reads?zoneId=${encodeURIComponent(p.zoneId)}&count=${p.count}&since=${p.since}`),
    sendSeries: async p => (await post('/api/m/scans/series', { zoneId: p.zoneId, countNumber: p.count, items: p.items })).results,
    sendEan: async p => (await post('/api/m/scans/ean', { zoneId: p.zoneId, countNumber: p.count, sessionId: p.sessionId, kind: p.kind, items: p.items })).results,
    voidScan: async p => { await call('/api/m/scans/void', { method: 'POST', body: JSON.stringify(p) }); },
    updateQuantity: async p => { await call('/api/m/scans/ean/quantity', { method: 'POST', body: JSON.stringify(p) }); },
    inventoryCurrent: () => call('/api/m/inventory'),
  };
}

export async function login(baseUrl: string, body: { email: string; password: string; deviceId: string; deviceName: string; appVersion: string }): Promise<Session> {
  const res = await fetch(baseUrl.replace(/\/+$/, '') + '/api/m/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.message || `Error ${res.status}`);
  return data as Session;
}

export async function fetchZones(baseUrl: string, token: string): Promise<{ id: string; name: string }[]> {
  const res = await fetch(baseUrl.replace(/\/+$/, '') + '/api/m/zones', { headers: { Authorization: `Bearer ${token}` } });
  const data = await res.json().catch(() => ([]));
  if (!res.ok) throw new Error((data as any)?.message || `Error ${res.status}`);
  return data;
}

export async function sendHeartbeat(baseUrl: string, token: string, body: { appVersion: string; masterGeneration: number | null; masterCursor: string | null; pendingScans: number }) {
  await fetch(baseUrl.replace(/\/+$/, '') + '/api/m/heartbeat', {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }).catch(() => {});
}
