import { NextRequest, NextResponse } from 'next/server';
import { serverClient } from '@/lib/supabase-server';
import { chatsLink } from '@/lib/chats';
import { backTo, chatwootPage, withError } from '@/lib/tenants';

// Feature 27: "Message" on the Tenants page, in a new tab. The tenant is read here, through the signed-in
// person's own session, so the browser sends only which row was pressed: nobody can make this open a chat
// for a number OXS does not list. Then the system (debt-tools, "chat-open", the tool secret: server side
// only, as on the Dialer's typed number) finds the tenant in Chatwoot, or adds them, and says which page to
// open. That page is where this tab goes, inside the dashboard since 27 Dec (feature 28, the Chats page).
// Nothing is sent to the tenant.
//
// A failure comes back to the Tenants page in this same new tab, with what went wrong.

export async function POST(req: NextRequest) {
  const form = await req.formData();
  const back = backTo(form.get('back'));
  const fail = (code: string, why = '') =>
    NextResponse.redirect(new URL(withError(back, code, why), req.url), 303);

  // Belt and braces: the session cookie is SameSite=Lax, so a post from another site carries no session.
  const origin = req.headers.get('origin');
  if (origin && origin !== req.nextUrl.origin) {
    return new NextResponse('forbidden', { status: 403 });
  }

  const db = serverClient();
  // The middleware already sent anyone signed out to /login. This handler spends the tool secret, so it
  // asks again rather than trusting that.
  const { data: { user } } = await db.auth.getUser();
  if (!user) return NextResponse.redirect(new URL('/login', req.url), 303);

  const id = String(form.get('id') ?? '');
  if (!/^[0-9a-f-]{36}$/i.test(id)) return fail('notfound');
  const { data: r, error } = await db.from('residents')
    .select('full_name,phone,building,unit').eq('id', id).maybeSingle();
  if (error || !r?.phone) return fail('notfound');

  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
  const secret = process.env.TOOL_SECRET ?? '';
  if (!base || !secret) return fail('setup');

  try {
    const res = await fetch(`${base}/functions/v1/debt-tools`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-homies-secret': secret },
      body: JSON.stringify({
        message: { type: 'chat-open', phone: r.phone, name: r.full_name, building: r.building, unit: r.unit },
      }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
    const d = await res.json().catch(() => null);
    const page = res.ok && d?.ok ? chatwootPage(d.url) : null;
    if (page) return NextResponse.redirect(new URL(chatsLink(page) ?? page, req.url), 303);
    if (d?.error === 'number') return fail('number');
    return fail('chatwoot', String(d?.status ?? res.status));
  } catch (e) {
    return fail('chatwoot', (e as Error)?.name === 'TimeoutError' ? 'timeout' : 'network');
  }
}
