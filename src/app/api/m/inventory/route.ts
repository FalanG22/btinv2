import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// Inventario en curso de la empresa del equipo: { seq, startedAt }. Cambia cuando se archiva el inventario.
export async function GET(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  try {
    return relay(await agent(`/api/inventory/current?company=${encodeURIComponent(a.session.company)}`));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
