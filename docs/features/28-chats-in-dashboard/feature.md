# Chatwoot inside the dashboard

**Estimate:** 1d
**Depends on:** 13-dashboard, 12-chatwoot, 27-dashboard-message, 22-ci-cd (the dashboard deploys from `main`)
**Status:** built 27 Dec, on a private test page (the branch's preview on Vercel); not live

## Purpose

Homies' office works in two places all day: the chats in Chatwoot and the Dialer in the dashboard, each at its
own address. They asked for one window (22 Dec). The owner, 27 Dec: "can we integrate chatwoot into the
dashboard like the ui will stay the same and stuff nothing will change but its on the same vercel link".

## Behaviour

A **Chats** page in the dashboard's menu (צ׳אטים, `/chats`), after the Dialer. It is Chatwoot itself, whole, in
the space beside the menu (above the tab bar on a phone). Nothing in Chatwoot is rebuilt or restyled.

1. **Signing in.** Chatwoot asks for its own sign-in the first time, once per browser, as it does at its own
   address. The dashboard's sign-in and Chatwoot's stay two sign-ins.
2. **Going to another page and back** finds the same chat, with the same half-written reply: Chatwoot stays
   loaded behind the other pages. It loads on the first visit to Chats, not before.
3. **The address** carries the open chat (`/chats#/accounts/2/conversations/133`), so a refresh, a copied
   address and the browser's Back button return to it.
4. **A new message while another page is open** rings by the person's own sound settings in Chatwoot, and puts a
   red dot on Chats in the menu and Chatwoot's red mark on the browser tab. Opening Chats clears both. With the
   chat in front nothing rings, as in Chatwoot.
5. **"Message" on the Tenants page** (feature 27) opens the tenant's chat here, still in a new tab.
6. Chatwoot's own address keeps working as before, for whoever prefers it and for the phone app.

## Interface

| Address on the dashboard | What answers |
|---|---|
| `/chats` | the page; the frame itself is in the layout (`components/chats.tsx`) |
| `/app`, `/app/*` | Chatwoot's page, fetched and given one added script (`app/app/[[...path]]/route.ts`) |
| `/api/v1/*`, `/api/v2/*`, `/auth/*`, `/vite/*`, `/audio/*`, ... | passed on to Chatwoot untouched (`lib/chatwoot-paths.mjs`, read by `next.config.mjs`) |
| `/super_admin*` | sent to Chatwoot's own address |

The added script (`ADDED` in `lib/chats.ts`) does two things: it points Chatwoot's live connection straight at
Chatwoot (`chatwootConfig.websocketURL`), and it lets the download button read a file through this address.

## Data

Nothing is stored. Chats pass through Vercel on their way and no copy is kept there
(`x-vercel-enable-rewrite-caching: 0`; only Chatwoot's code files are kept).

## Acceptance

1. Chatwoot opens inside the dashboard, signs in, and shows a chat, its pictures and its files.
2. A new message appears in the open chat without a refresh.
3. On another page a new message rings once and marks the menu; back on Chats the mark goes.
4. A half-written reply survives a visit to the Dialer and back.
5. A refresh on another page does not lose what is being typed there while Chatwoot loads behind it.
6. The dashboard's other pages, its sign-in and its tests are as they were.

`node --test scripts/check_chats.test.ts scripts/check_sections.test.ts` holds the addresses, the login wall and
the added script in CI. The rest was checked in a browser on 27 Dec, with our sandbox account in Chatwoot.

## Out of scope

- One sign-in for both.
- Any change in Chatwoot, on its server or in its settings.
- The Chatwoot phone app.
