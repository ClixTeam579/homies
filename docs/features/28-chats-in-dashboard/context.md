# Chatwoot inside the dashboard — context

## Why this exists

The office asked on 22 Dec to have the chatbot and the Dialer in one window, and Homies approved it. The first
plan was a page with two tabs at Chatwoot's own address. On 27 Dec the owner asked for the other way round:
Chatwoot inside the dashboard, on the dashboard's address, with neither one changed.

## Decisions

**A frame around the real Chatwoot, not a chat screen of our own.** Chatwoot has the inbox, the teams, the
templates, the 24-hour rule and the search. Anything we rebuilt would be a poorer copy to keep up.

**On the dashboard's address, by passing Chatwoot's addresses on.** Chatwoot forbids showing it in a frame on
another site (`X-Frame-Options: SAMEORIGIN`), and a browser may drop the sign-in of a site framed by another.
On one address neither happens, and Chatwoot needs no change. Rejected: opening Chatwoot's headers to the
dashboard, which would mean a change on the server, and a sign-in some browsers would still drop.

**The live connection goes straight to Chatwoot.** Vercel's docs do not promise to pass a WebSocket on. Chatwoot has a
setting for where it goes, and its server accepts it from any address.

**The frame is in the layout, not on the page.** The layout stays mounted while pages change, so the chat, the
half-written reply and the ring survive a visit to the Dialer.

**Behind another page, Chatwoot is told what a browser tells a background tab:** `document.hidden`. It rings
only when it is out of sight, and a hidden frame does not know that it is.

**A hidden Chatwoot may not take the keyboard.** Its reply box asks for it when a chat loads, and after a refresh
on the Dialer it got it: what was typed there went into the chat. So `focus()` in the frame does nothing while
Chats is not open.

**The default sound is played from here.** Chatwoot 4.16 never loads its default sound, "Ding" (it loads a sound only
when the setting changes from the default), so whoever left it there gets the red mark and no sound, at
Chatwoot's own address too. A mark that comes with no sound gets the ding from the dashboard.

**Vercel keeps no copy of a chat.** The project keeps what the other side allows by default. Chatwoot allows none
of it today, and the header says no whatever it allows one day. Its code files are the exception.

**The admin console is left out.** `/super_admin` runs the whole server, other accounts included.

**Chatwoot's own address stays open.** It is the way out when the dashboard or Vercel fails: the same login and the same
chats, and nothing of it passes through the dashboard.

## Constraints

- **One address means one origin.** A script that broke into Chatwoot's page could reach the dashboard's session in that
  browser, and the other way round. Both are ours and both are behind sign-ins; keep Chatwoot updated.
- The browser sends the dashboard's cookies along with what is passed on to Chatwoot. It is our own server; the page itself
  (`/app`) is fetched without them.
- Chatwoot sees Vercel's address instead of each person's. Its limits per address, read on the server on 27 Dec:
  3,000 requests a minute, and 5 sign-ins in 5 minutes. The office shares one address today as well.
- Everything passed on counts as the dashboard's traffic on Vercel. Pictures and voice notes in a chat do not: they load
  from Chatwoot directly.

## Known failure modes

- **After an update of Chatwoot something in it stays blank inside the dashboard:** it asks for a folder that is not on the
  list. Add it to `lib/chatwoot-paths.mjs` and to the matcher in `middleware.ts`. The list was read out of 4.16.2.
- **Chatwoot does not answer:** the page says so (502). The rest of the dashboard works.
- **New messages need a refresh:** the live connection is blocked or its address is wrong; see `ADDED` in `lib/chats.ts`.
- **A browser notification opens Chatwoot at its own address:** its server writes the link. Allowing notifications at both
  addresses gives each one twice.
- **"Copy link" in a chat gives Chatwoot's own address,** for the same reason. It works.
- **The browser refuses the sound right after a refresh:** no page may play one before the first click on it. The red mark
  comes all the same.

## Related

- [feature.md](feature.md)
- `docs/features/27-dashboard-message/`: "Message" on the Tenants page.
- `docs/features/12-chatwoot/`: Chatwoot itself.
