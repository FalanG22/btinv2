import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// ?zoneId=&count=&since=<último id recibido>
export async function GET(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const u = new URL(req.url);
  const q = new URLSearchParams();
  for (const k of ['zoneId', 'count', 'since']) { const v = u.searchParams.get(k); if (v) q.set(k, v); }
  try {
    return relay(await agent(`/api/m/sessions/reads?${q}`));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
