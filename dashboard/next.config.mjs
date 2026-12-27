import { CHATWOOT, CODE, PASSED } from './lib/chatwoot-paths.mjs';

/** @type {import('next').NextConfig} */

/**
 * `distDir` is configurable so a production build can be run WITHOUT standing
 * on a running dev server.
 *
 * Both `next dev` and `next build` write to `.next` by default. Run a build
 * while the dev server is up and the build rewrites the directory underneath
 * it: the server keeps serving the manifest it loaded at boot, the hashed
 * chunks that manifest points at no longer exist, and the browser starts
 * getting 404s for its own stylesheet. The page then renders with NO CSS —
 * which does not look like a missing stylesheet, it looks like the app
 * exploded: every inline SVG loses its width and fills the viewport, in
 * Chrome's default visited-link purple. That is exactly what happened on
 * 30 Aug 2026, twice, and it cost a round of "it's broken" with no error
 * anywhere in the log, because nothing HAD errored.
 *
 * So: verification builds go to their own directory.
 *
 *     NEXT_DIST_DIR=.next-verify npx next build
 *
 * Dev and the real deploy both keep `.next` and are unaffected.
 */
export default {
  reactStrictMode: true,
  distDir: process.env.NEXT_DIST_DIR || '.next',

  // Feature 28 (27 Dec): Chatwoot inside the dashboard. What its page asks for on this address is passed on
  // to Chatwoot, to the same place; the list and the why are in lib/chatwoot-paths.mjs.
  async rewrites() {
    return PASSED.map((source) => ({ source, destination: CHATWOOT + source }));
  },
  // Vercel keeps a copy of an answer passed on when the other side allows it. Here it never does, but for
  // the code files: a tenant's chat must not stay on Vercel whatever Chatwoot says about it one day.
  async headers() {
    return PASSED.filter((source) => !source.startsWith(`${CODE}/`)).map((source) => ({
      source, headers: [{ key: 'x-vercel-enable-rewrite-caching', value: '0' }],
    }));
  },
  // The server's own admin console is not part of the dashboard. Chatwoot's menu links to it for us.
  async redirects() {
    return [{ source: '/super_admin/:path*', destination: `${CHATWOOT}/super_admin/:path*`, permanent: false }];
  },
};
