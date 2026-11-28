import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// Body: { kind: 'series' | 'ean' | 'mp', clientId }. Solo anula lecturas del usuario del token.
export async function POST(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const b = await req.json().catch(() => null);
  if (!b) return json({ message: 'Cuerpo inválido.' }, 400);
  try {
    return relay(await agent('/api/m/scans/void', {
      method: 'POST',
      body: JSON.stringify({ userId: a.session.uid, kind: b.kind, clientId: b.clientId }),
    }));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
