// Which of the dashboard's addresses are really Chatwoot's (feature 28, 27 Dec 2026).
//
// Chatwoot is shown inside the dashboard in a frame, on the dashboard's own address: a browser only lets a
// framed app keep its sign-in when both are one site. So what Chatwoot asks for on "its" address is passed
// on to it, path for path, by next.config.mjs. Nothing changes at Chatwoot, and its old address keeps working.
//
// The list was read out of Chatwoot 4.16.2's own code. After an update of Chatwoot, a picture or a sound
// missing inside the dashboard means a new folder there: add it here AND to the middleware's matcher, which
// Next wants written out as one string. scripts/check_chats.test.ts holds the two together.
//
// Plain JavaScript because next.config.mjs reads it too, and that file cannot read TypeScript.

/** Chatwoot's own address: our server. */
export const CHATWOOT = 'https://chat.srv1879140.hstgr.cloud';

/** Its code files. Each name carries a fingerprint of its content, so a kept copy is never an old one. */
export const CODE = '/vite';

/** Everything under these is Chatwoot's. */
const FOLDERS = [
  '/api/v1', '/api/v2', '/auth', '/enterprise/api', '/rails/active_storage', CODE,
  '/audio', '/assets', '/dashboard/images', '/brand-assets', '/downloads',
];

/**
 * Its single addresses at the root: the notifications' worker, the manifest, and the "Resend verification email"
 * button (28 Dec: left out at first, it went to our /login, and Chatwoot's page said "sent" with nothing sent).
 */
const FILES = ['/sw.js', '/manifest.json', '/resend_confirmation'];
/** Its icons at the root, by how their names begin. */
const ICONS = ['/favicon-', '/apple-icon-', '/android-icon-', '/ms-icon-'];

/** The same list as Next's rewrite patterns. */
export const PASSED = [
  ...FOLDERS.map((f) => `${f}/:path*`),
  ...FILES,
  ...ICONS.map((i) => `${i}:name`),
];

/**
 * Whether an address goes to Chatwoot. Not /app, its pages: those go through app/app, which adds a line.
 * @param {string} path
 */
export function passedOn(path) {
  return FOLDERS.some((f) => path.startsWith(`${f}/`))
    || FILES.includes(path)
    || ICONS.some((i) => path.startsWith(i) && !path.slice(1).includes('/'));
}
