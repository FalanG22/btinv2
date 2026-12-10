import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

// ?cursor=<cursor anterior>&limit=5000&deletedSince=<seq anterior>
export async function GET(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const inUrl = new URL(req.url);
  const out = new URLSearchParams();
  for (const k of ['cursor', 'limit', 'deletedSince', 'withRemaining']) { const v = inUrl.searchParams.get(k); if (v) out.set(k, v); }
  try {
    return relay(await agent(`/api/m/master/changes?${out.toString()}`));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
