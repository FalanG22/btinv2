import { agent, json, signMobileToken } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const b = await req.json().catch(() => ({}));
  const { email, password, deviceId, deviceName, appVersion } = b;
  if (!email || !password || !deviceId) return json({ message: 'email, password y deviceId son requeridos.' }, 400);
  try {
    const r = await agent('/api/auth/login', { method: 'POST', body: JSON.stringify({ email, password }) });
    if (!r.ok) return json({ message: r.data?.message || 'No se pudo iniciar sesión.' }, r.status === 401 ? 401 : 502);
    const u = r.data;
    if (u.mustChangePassword) return json({ message: 'Tenés que cambiar la contraseña desde la web antes de usar la colectora.' }, 403);
    const d = await agent('/api/m/devices/register', {
      method: 'POST',
      body: JSON.stringify({ id: String(deviceId).slice(0, 36), name: deviceName, userId: u.id, appVersion }),
    });
    if (!d.ok) return json({ message: d.data?.message || 'No se pudo registrar el equipo.' }, 502);
    if (d.data.revoked) return json({ message: 'Este equipo fue dado de baja.' }, 403);
    const { token, exp } = signMobileToken({ uid: u.id, did: String(deviceId).slice(0, 36), company: u.company });
    return json({ token, expiresAt: exp, user: { id: u.id, name: u.name, email: u.email, company: u.company, role: u.role } });
  } catch (e: any) {
    return json({ message: `No se pudo conectar con el servidor: ${e.message}` }, 502);
  }
}
