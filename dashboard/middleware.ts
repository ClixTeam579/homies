// Refreshes the Supabase session cookie on every request and bounces anyone
// without one to /login.
//
// The redirect is belt and braces, not the security boundary: RLS is. If this
// file were deleted tomorrow, a logged-out visitor would reach the pages and
// see empty tables, because the policies in migration 009 return no rows
// without a session. This exists so they see a login form instead of a
// dashboard that looks broken.
import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse, type NextRequest } from 'next/server';
import { HOME, hiddenPath } from '@/lib/sections';

export async function middleware(request: NextRequest) {
  // Request headers the server components read. Setting them HERE, on the
  // request rather than the response, is the supported way to hand a server
  // component something the request knows and the component cannot ask for —
  // it reaches the component and never goes back to the browser.
  //
  // There used to be an `x-pathname` here too, so the sidebar could tell which
  // page was current. It is gone: once navigation became client-side the
  // layout stopped re-rendering between routes, and a path baked in on the
  // server went stale on the first click. `usePathname()` in
  // `components/nav.tsx` reads it from the router instead, which is the thing
  // that actually changes. Do not bring it back for that job.
  const requestHeaders = new Headers(request.headers);

  let response = NextResponse.next({ request: { headers: requestHeaders } });

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll: () => request.cookies.getAll(),
        setAll: (list: { name: string; value: string; options: CookieOptions }[]) => {
          list.forEach(({ name, value }) => request.cookies.set(name, value));
          response = NextResponse.next({ request: { headers: requestHeaders } });
          list.forEach(({ name, value, options }) =>
            response.cookies.set(name, value, options));
        },
      },
    },
  );

  // getUser(), not getSession(). getSession() reads the cookie and believes it;
  // getUser() asks the auth server whether the token is real.
  const { data: { user } } = await supabase.auth.getUser();

  // AND HAND THE ANSWER DOWN, so the layout does not ask again. The root layout
  // needs to know who is signed in to render the account block and the sign-out
  // button; calling `auth.getUser()` there is a second full round trip to the
  // auth server for a question this request has already answered, and it blocks
  // the shell from streaming while it waits. The header is set on the REQUEST,
  // rather than on the response, so it reaches the server component and never
  // goes back to the browser.
  if (user?.email) requestHeaders.set('x-user-email', user.email);

  // The display name and the photo travel the same way, for the same reason.
  // Both live in the auth user's metadata rather than in a profiles table
  // precisely so that they arrive with the call above and cost nothing extra —
  // see supabase/029_staff_avatars.sql for the argument.
  //
  // THE NAME IS PERCENT-ENCODED. Header values are latin-1; a Hebrew name put
  // in raw throws on `set()` and takes the whole request down with it, which is
  // a spectacular way for a cosmetic field to break a dashboard. The layout
  // decodes it.
  const meta = (user?.user_metadata ?? {}) as Record<string, unknown>;
  const shown = typeof meta.display_name === 'string' ? meta.display_name.trim() : '';
  if (shown) requestHeaders.set('x-user-name', encodeURIComponent(shown));
  const photo = typeof meta.avatar_url === 'string' ? meta.avatar_url : '';
  if (photo) requestHeaders.set('x-user-avatar', photo);

  // The login wall, restored 26 Aug 2026 on the owner's ask. Demo mode
  // (9 Aug) had removed this redirect and opened the tables to anon; migration
  // 026 closed the tables again, so this redirect is back to being what it
  // always was — the polite half of the lock. RLS is the security boundary:
  // delete this file and a logged-out visitor sees empty tables, not data.
  //
  // /review (10 Nov) is the one other page a logged-out visitor may open: the reviewers' page, where
  // Yariv's team marks Michael's replies. It shows nothing without the key in its link, and its data is
  // reached only through migration 040's two key-checking functions, so RLS still holds the line.
  // /review/yariv (11 Nov) is its second section, Yariv's comments beside our answers. It asks the same
  // function whether the key is real and shows nothing without it.
  const path = request.nextUrl.pathname;
  const open = path === '/login' || path === '/review' || path === '/review/yariv';
  if (!user && !open) {
    return NextResponse.redirect(new URL('/login', request.url));
  }
  // Signed in and on /login: nothing to do there — go to the dashboard.
  if (user && path === '/login') {
    return NextResponse.redirect(new URL(HOME, request.url));
  }
  // 25 Nov: the dashboard shows the dialer and the calls only (lib/sections.ts). Any other page,
  // the overview at / included, goes to the dialer, so an old bookmark lands somewhere useful.
  if (user && hiddenPath(path)) {
    return NextResponse.redirect(new URL(HOME, request.url));
  }

  return response;
}

export const config = {
  // Static files are excluded from the wall by extension, not by name. The
  // night the redirect came back it caught /homies-logo.png too, and the login
  // page rendered a broken image of its own brand: the request for the logo
  // was 307'd to the page that was asking for it. Files under public/ are
  // exactly the assets pages need BEFORE a session exists; there is nothing
  // secret in an image the login page itself displays, and anything secret
  // does not belong in public/ anyway.
  //
  // Chatwoot's addresses are excluded too (feature 28, 27 Dec): it is shown inside the dashboard, on this
  // address, and has a sign-in of its own. The list is lib/chatwoot-paths.mjs, written out here because Next
  // reads this string before any code runs; scripts/check_chats.test.ts fails when the two part.
  matcher: [
    '/((?!_next/static|_next/image|favicon.ico|app(?:/|$)|api/v1/|api/v2/|auth/|enterprise/api/|rails/active_storage/|vite/|audio/|assets/|dashboard/images/|brand-assets/|downloads/|sw\\.js$|manifest\\.json$|resend_confirmation$|.*\\.(?:png|jpg|jpeg|svg|webp|ico)$).*)',
  ],
};
