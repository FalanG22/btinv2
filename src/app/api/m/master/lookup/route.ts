import { agent, json, relay, requireMobile } from '@/lib/mobile-api';

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const a = await requireMobile(req);
  if ('error' in a) return a.error;
  const code = new URL(req.url).searchParams.get('code');
  if (!code) return json({ message: 'code es requerido.' }, 400);
  try {
    return relay(await agent(`/api/m/master/lookup?code=${encodeURIComponent(code)}`));
  } catch (e: any) { return json({ message: e.message }, 502); }
}
