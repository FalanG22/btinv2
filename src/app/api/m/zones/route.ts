import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  try {
    return relay(await agent(`/api/zones?company=${encodeURIComponent(a.session.company)}`));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
