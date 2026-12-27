// Feature 28 (27 Dec 2026): Chatwoot inside the dashboard. The owner: "can we integrate chatwoot into the
// dashboard like the ui will stay the same and stuff nothing will change but its on the same vercel link".
//
// The pure parts: what is added to Chatwoot's page, and which addresses the frame and the dashboard's own
// address bar may carry. The frame itself is components/chats.tsx; what is passed on to Chatwoot is
// lib/chatwoot-paths.mjs. scripts/check_chats.test.ts runs all of it under Node.
import { CHATWOOT } from './chatwoot-paths.mjs';

/** The dashboard's page that shows Chatwoot. */
export const CHATS = '/chats';

/** Chatwoot's own start: it goes to the person's account, or to its sign-in. */
export const APP = '/app';

/**
 * What Chatwoot's page needs to work at another address. It runs after Chatwoot's settings and before its app.
 *
 *  1. New messages reach the page over a live connection, which Vercel does not pass on. Chatwoot has a
 *     setting for where that connection goes, so it goes straight to Chatwoot, as it does today.
 *  2. The download button reads the file with fetch(), and a browser refuses that across two addresses. So
 *     it asks this address, in the form that sends the file itself and not a redirect to Chatwoot's.
 */
export const ADDED = `(function () {
  var home = ${JSON.stringify(CHATWOOT)}, own = window.fetch;
  if (window.chatwootConfig) window.chatwootConfig.websocketURL = home;
  window.fetch = function (what, how) {
    if (typeof what === 'string' && what.indexOf(home + '/rails/active_storage/') === 0) {
      what = what.slice(home.length).replace('/blobs/redirect/', '/blobs/proxy/');
    }
    return own.call(window, what, how);
  };
})();`;

/** Chatwoot's page with the lines above, last in its head. A page without a head passes as it came. */
export function withAdded(html: string): string {
  const at = html.indexOf('</head>');
  return at < 0 ? html : `${html.slice(0, at)}<script>${ADDED}</script>${html.slice(at)}`;
}

/** A page of one of Chatwoot's accounts, after /app: letters, digits, dashes and slashes, maybe a query. */
const INSIDE = /^\/accounts\/\d+(?:\/[\w-]+)*(?:\?[\w=&-]*)?$/;

/** The frame's address for what follows /chats ("#/accounts/2/conversations/133"), or null for anything else. */
export function frameAddress(hash: string | null | undefined): string | null {
  const inside = String(hash ?? '').replace(/^#/, '');
  return String(hash ?? '').startsWith('#') && INSIDE.test(inside) ? APP + inside : null;
}

/** The other way: what /chats carries while the frame is at this page. Null for the sign-in and the start. */
export function insideOf(path: string, query: string): string | null {
  if (!path.startsWith(`${APP}/`)) return null;
  const inside = path.slice(APP.length);
  if (INSIDE.test(inside + query)) return `#${inside}${query}`;
  return INSIDE.test(inside) ? `#${inside}` : null;
}

/** A page at Chatwoot's own address as the same page inside the dashboard. */
export function chatsLink(url: string): string | null {
  const inside = url.startsWith(`${CHATWOOT}/`) ? insideOf(url.slice(CHATWOOT.length), '') : null;
  return inside && CHATS + inside;
}
