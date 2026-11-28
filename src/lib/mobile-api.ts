// Utilidades de la API para la APK (/api/m/*). Corre solo en el servidor.
// El token del agente (API_AGENT_TOKEN) nunca sale de acá: la colectora recibe un token propio,
// firmado, atado a su usuario y a su equipo, que se puede revocar desde la tabla `devices`.
import { createHmac, timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';

export type MobileSession = { uid: string; did: string; company: string; exp: number };

const TOKEN_DAYS = 30;

function secret() {
  const s = process.env.MOBILE_AUTH_SECRET || process.env.AUTH_SECRET;
  if (!s || s.length < 32) throw new Error('Falta MOBILE_AUTH_SECRET (o AUTH_SECRET) de al menos 32 caracteres.');
  return s;
}

export function signMobileToken(s: Omit<MobileSession, 'exp'>): { token: string; exp: number } {
  const exp = Date.now() + TOKEN_DAYS * 24 * 60 * 60 * 1000;
  const body = Buffer.from(JSON.stringify({ ...s, exp })).toString('base64url');
  const mac = createHmac('sha256', secret()).update('m1.' + body).digest('base64url');
  return { token: `${body}.${mac}`, exp };
}

export function verifyMobileToken(token: string | undefined | null): MobileSession | null {
  if (!token) return null;
  const [body, mac] = token.split('.');
  if (!body || !mac) return null;
  const expected = createHmac('sha256', secret()).update('m1.' + body).digest();
  const given = Buffer.from(mac, 'base64url');
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) return null;
  try {
    const d = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!d.uid || !d.did || typeof d.exp !== 'number' || d.exp < Date.now()) return null;
    return d;
  } catch { return null; }
}

export async function agent(endpoint: string, init: RequestInit = {}) {
  const url = process.env.API_AGENT_URL, token = process.env.API_AGENT_TOKEN;
  if (!url || !token) throw new Error('Configuración de API incompleta.');
  const res = await fetch(`${url}${endpoint}`, {
    ...init,
    cache: 'no-store',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}`, ...init.headers },
  });
  const data = await res.json().catch(() => ({}));
  return { ok: res.ok, status: res.status, data };
}

// Equipos revocados: se consulta al agente como máximo una vez por minuto por equipo.
const revokedCache = new Map<string, { at: number; revoked: boolean }>();
async function isRevoked(deviceId: string): Promise<boolean> {
  const hit = revokedCache.get(deviceId);
  if (hit && Date.now() - hit.at < 60_000) return hit.revoked;
  const r = await agent(`/api/m/devices/${encodeURIComponent(deviceId)}/status`);
  const revoked = r.status === 404 || (r.ok && !!r.data.revoked);
  revokedCache.set(deviceId, { at: Date.now(), revoked });
  return revoked;
}

export const json = (data: any, status = 200) => NextResponse.json(data, { status, headers: { 'Cache-Control': 'no-store' } });

/** Valida el header Authorization: Bearer <token del equipo>. Devuelve la sesión o una respuesta de error. */
export async function requireMobile(req: Request): Promise<{ session: MobileSession } | { error: NextResponse }> {
  try {
    const session = verifyMobileToken(req.headers.get('authorization')?.replace(/^Bearer\s+/i, ''));
    if (!session) return { error: json({ message: 'Sesión vencida. Volvé a iniciar sesión.' }, 401) };
    if (await isRevoked(session.did)) return { error: json({ message: 'Este equipo fue dado de baja.' }, 403) };
    return { session };
  } catch (e: any) {
    return { error: json({ message: e.message || 'Error de autenticación.' }, 500) };
  }
}

/** Reenvía la respuesta del agente tal cual (código y cuerpo). */
export const relay = (r: { status: number; data: any }) => json(r.data, r.status);
