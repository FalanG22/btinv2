import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// Body: { zoneId, countNumber, items: [{ clientId, serial, lote? }] }
// El usuario sale del token, nunca del body.
export async function POST(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const b = await req.json().catch(() => null);
  if (!b) return json({ message: 'Cuerpo inválido.' }, 400);
  try {
    return relay(await agent('/api/m/scans/series', {
      method: 'POST',
      body: JSON.stringify({ userId: a.session.uid, zoneId: b.zoneId, countNumber: b.countNumber, items: b.items }),
    }));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
