import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// Body: { clientId, quantity }. Corrige la cantidad de una lectura EAN/MP propia ya enviada.
export async function POST(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const b = await req.json().catch(() => null);
  if (!b) return json({ message: 'Cuerpo inválido.' }, 400);
  try {
    return relay(await agent('/api/m/scans/ean/quantity', {
      method: 'POST',
      body: JSON.stringify({ userId: a.session.uid, clientId: b.clientId, quantity: b.quantity }),
    }));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
