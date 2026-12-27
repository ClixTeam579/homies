import { CHATWOOT } from '@/lib/chatwoot-paths.mjs';
import { withAdded } from '@/lib/chats';

// Feature 28 (27 Dec 2026): Chatwoot's page, on the dashboard's address, for the frame on the Chats page.
// /app and everything under it is one page at Chatwoot (its app picks the view from the address), so this
// fetches that page and adds the few lines it needs here (lib/chats.ts). Everything else Chatwoot asks for
// is passed on untouched (lib/chatwoot-paths.mjs).
//
// No dashboard sign-in is asked: the page is as public as at Chatwoot's own address and holds no data.
// Chatwoot asks for its own sign-in. The dashboard's cookies are not sent on.

export const dynamic = 'force-dynamic';

export async function GET(req: Request) {
  const at = new URL(req.url);
  let page: Response;
  let html: string;
  try {
    page = await fetch(CHATWOOT + at.pathname + at.search, {
      headers: { accept: 'text/html', 'user-agent': req.headers.get('user-agent') ?? '' },
      cache: 'no-store',
      signal: AbortSignal.timeout(20_000),
    });
    html = await page.text();
  } catch {
    return new Response('Chatwoot is not answering. Please try again in a minute.', { status: 502 });
  }
  return new Response(withAdded(html), {
    status: page.status,
    headers: {
      'content-type': page.headers.get('content-type') ?? 'text/html; charset=utf-8',
      'cache-control': 'no-store',
      // As Chatwoot sends them: only this address may show it in a frame.
      'x-frame-options': 'SAMEORIGIN',
      'x-content-type-options': 'nosniff',
      'referrer-policy': 'strict-origin-when-cross-origin',
      // Vercel puts its own toolbar into the pages of a test deployment; once, on the dashboard, is enough.
      'x-vercel-skip-toolbar': '1',
    },
  });
}
