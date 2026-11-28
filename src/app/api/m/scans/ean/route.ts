import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// Body: { zoneId, countNumber, sessionId, kind: 'ean' | 'mp', items: [{ clientId, ean, quantity, lote? }] }
export async function POST(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const b = await req.json().catch(() => null);
  if (!b) return json({ message: 'Cuerpo inválido.' }, 400);
  try {
    return relay(await agent('/api/m/scans/ean', {
      method: 'POST',
      body: JSON.stringify({
        userId: a.session.uid, zoneId: b.zoneId, countNumber: b.countNumber,
        sessionId: b.sessionId, kind: b.kind, items: b.items,
      }),
    }));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
