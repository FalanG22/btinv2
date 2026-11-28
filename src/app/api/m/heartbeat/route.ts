import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

export async function POST(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const b = await req.json().catch(() => ({}));
  try {
    return relay(await agent(`/api/m/devices/${encodeURIComponent(a.session.did)}/heartbeat`, {
      method: 'POST',
      body: JSON.stringify({ appVersion: b.appVersion, masterGeneration: b.masterGeneration, masterCursor: b.masterCursor, pendingScans: b.pendingScans }),
    }));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
