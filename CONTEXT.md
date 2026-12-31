# CONTEXT — how this project is worked

**If you were told to read the handover, read `HANDOVER.md` first, then this.**
Those two files together are the whole briefing: `HANDOVER.md` is the current
state — architecture, data, what works, what is blocked — and this file is the
rules. Neither repeats `docs/WORKLOG.md`, which is the chronology with the
reasoning behind every decision and is where to go when you need to know *why*.

Update this file when a rule changes. Update `HANDOVER.md` after every piece
of work.

---

## What Homies is

An Israeli building-management company — ~193 buildings, ~10,000 apartments,
~19 staff — getting a Hebrew AI voice agent plus chatbots. Two voice agents
(inbound intake, outbound debt collection), a WhatsApp bot, a dashboard.
Built on **Vapi + Supabase + n8n**, with **OXS** as the client's existing
management system.

The user is the builder. The client is Homies.

---

## Standing decisions. Do not relitigate these.

**Messaging a tenant starts from the Homies Voice dashboard, not a browser extension (7 Dec).** Told what the chat shortcut is (`chat-shortcut/`, a Chrome extension that turns OXS's WhatsApp icon into the tenant's Chatwoot chat), the owner said: "no i want that in the voice agent dashboard". The extension stays built and unused. **LIVE 9 Dec as the dashboard's Tenants page (feature 27, PRs #57-#59).** Staff search the tenants OXS knows and press "שלח הודעה". Chatwoot opens in a new tab on the tenant's newest WhatsApp chat that isn't resolved (else their newest), or on their contact page if they have no chat. A tenant Chatwoot doesn't know is added with the OXS name. The dashboard sends nothing and creates no conversation; the person writes, or picks a template, in Chatwoot. It picks by newest, not by "last activity": resolving a chat writes an activity line, so old chats resolved in bulk look newer than the open one (the owner's test tenant on 9 Dec). **Every file `debt-tools/index.ts` imports must be in `scripts/supabase_functions.py`'s upload list.** Without it Supabase refuses the bundle (HTTP 400, "Module not found") and the live function stays as it was. A change to that script alone now deploys too. **Renter or owner on each row (10 Dec, the owner: "ok show renter or owner on the tenants page of course"; LIVE 15:36 UTC: 051 applied by hand, then PR #61 merged, main 0a341b1):** OXS's own `payerType` on its tenants list (1 renter, 2 owner, 3 manager), kept by the hourly import in `residents.payer_role`; the page shows שוכר, בעלים or מנהל נכס.

**A rule keyed on the chat's past messages stops at the conversation's start (26 Nov, danger v11).** `Anything newer?` rows carry no time, so "the last three outbound rows" can reach weeks back on a quiet phone. The boundary is Michael's introduction ("כאן מיכאל מהומי'ז": the menu, or the first beat after 8 quiet hours). **Our CLIX key creates templates on Homies' account but may not delete them** (#100, "Need permission on either WhatsApp Business Account or owner/shared business", 26 Nov): a deletion is done by hand in their WhatsApp Manager. **ManyChat as a partner on their WhatsApp account blocked our app's sends (26 Nov).** Meta refused every send from our HOMIES app (code 10, subcode 2593181, "not permitted to send messages on behalf of this WhatsApp Business Account") until the owner removed ManyChat as a partner. A few minutes later its app had left the account and the same key sent. The bot runs on their number since 14:10 UTC. **The switch to Homies' own number ran on 26 Nov at 13:19 UTC and was rolled back at 13:57.** Meta refused every send from their number with CLIX's key (code 10, subcode 2593181, "not permitted to send messages on behalf of this WhatsApp Business Account"), while incoming worked. **So a switch tests sending first** (a mark-as-read with their key); the second one, at 14:10 UTC after ManyChat's removal, passed it. **Meta's order for pointing a number at Chatwoot:** the inbox takes the number first (so Chatwoot can answer Meta's check of the callback), then the app's own `messages` webhook, then the phone-level override (`register_callback`); the override before the app's subscription fails with #100 (`switch_to_homies.py`, first try).

**ManyChat is gone from Homies' WhatsApp account (26 Nov).** The planned two steps (replies off on the night, ManyChat removed days later) did not hold: Meta refused our sends while ManyChat was a partner, so the owner removed it the same day (about 14:00 UTC), and the plan was cancelled that evening. ManyChat's credit line had paid for their WhatsApp account, so it had no payment method until Homies' own card went on (about 16:00 UTC). Meta's `health_status` is no proof of a working card: it read AVAILABLE, with no 141006, through 27-28 Nov while every send failed with 131042 ("Business eligibility payment issue", from 27 Nov 19:17:38 UTC). Only a send shows it: Chatwoot's `failed` and its `external_error`. **No rollback to ManyChat exists now:** restoring the switch leaves the number unanswered. **Nor to "hadas 1" since 29 Nov:** that number (the owner's Twilio number) is the Miyo Sushi staff assistant's, its phone override pointing at Miyo's n8n since about 12:20 UTC, so `switch_to_homies.py --restore` must never run and nothing of ours sets that number's override again.
  - Our app is subscribed to ASTDX `…632` only, since 12:39 UTC. On "hadas 1" `…050` as well, Meta delivered every message once per account, and the assistant answered twice.
  - `wa_subscribe.py --remove` also drops a number's phone override, so read `webhook_configuration` after it. **A partner's credit line outlives the partner (29 Nov).** After ManyChat was removed and cancelled, its credit line stayed on Homies' billing, marked "access removed" and covering WhatsApp, and every send fails with 131042. ManyChat's community has the same case several times ("orphaned ManyChat WhatsApp credit line"). There, Meta said only ManyChat can release it. So before a partner is removed or cancelled, it is asked to release its credit line, and our own card goes on before that. ManyChat's AI support says the allocation stays while the number is still connected inside ManyChat (Settings, Channels, WhatsApp), so the number is removed there first (29 Nov). While the line has unsettled charges, Meta also refuses to delete the number ("unsettled credit", 29 Nov). ManyChat's support and its community moderator both give the same way out: remove the number from the WABA and add it under a new one (first "Remove WhatsApp Account from Manychat" in ManyChat). A number with a two-step PIN we do not hold has the PIN turned off before any delete. Meta's own billing tickets go through Direct Support: Topic "Dev: Billing, Credit & Pricing", Request Type "Credit Card Billing". **Done that way on 29 Nov:** 077 was deleted and added back on "Homies Management" `144718765399377` (phone id `1470723969459025`, our PIN in `.env`), and inbox 1, the typing nodes and the 8 templates were moved to it. Under Meta's new account model, a Messaging account may refuse another number (greyed-out Add, API 3095008) while an empty one takes it. **Since 30 Nov the bot's health is watched (feature 25):** refused replies and unanswered tenants are what gets emailed, not only Meta's `health_status`, which read AVAILABLE through the whole 131042 outage. An alert clears on the fix (a later reply delivered), never on time. 141010 on the business (not verified, about 250 new conversations a day) is a standing cap, not an alert. **Replies deliver again since the relink** (30 Nov, from 09:17 UTC). **Only a template proves the new account's card:** Meta refuses `primary_funding_id`, a WABA's payment method, to an app whose business is not a Business Solution Provider, so no read of ours shows the card. **Where 077's ids live, for the next move:** Chatwoot inbox 1's `provider_config`, n8n's two typing nodes and the health watch's two Meta reads, and `.env` (`HOMIES_WHATSAPP_WABA_ID`). The function and the dashboard reach WhatsApp only through Chatwoot and hold none, but the function sends only templates inbox 1 lists as APPROVED, so after a move notices wait until the new account's templates are approved and synced.

**Meta's new WhatsApp account model** (GA 23 Sep 2026, every business by mid-Oct; developers.facebook.com/documentation/business-messaging/whatsapp/account-model-evolution):
  - A number lives in a WhatsApp account (WAAC) and is sent from by Messaging accounts, the old WABA ids. Each has its own billing, payment method and spend limits, and its own templates.
  - **A number can no longer be migrated between accounts.** Within one portfolio it is linked and unlinked in Business Settings ("rolling out gradually"); to another portfolio, not at all.
  - Homies is on this model: the number's WAAC is `2065068580763039`. A Messaging account's own summary can say "No payment method found" while Billing lists a card on it; the summary is what Meta acts on (29 Nov). A number's Messaging account cannot be switched from Business Settings: its menu offers only View options (29 Nov). A send may name its Messaging account (`messaging_account_id` on `POST /{phone-id}/messages`), and Meta refuses one not linked to the number with "(#10) Messaging account … is not linked to phone number …" (29 Nov). WhatsApp Manager's overview states a Messaging account's real billing state in a banner ("No valid payment method specified"), where Billing only lists the cards (29 Nov).

**Homies' portfolio (522185972572992) owns three WhatsApp accounts** (read 29 Nov; 1316047142159263 also holds a second Homies number, `…9201`, disconnected). `250191858180527` holds 077-668-7949, with its two-step PIN on. `1316047142159263` ("הומי׳ז ניהול ואחזקת מבנים") and `144718765399377` ("Homies Management") are empty, with no currency or card. Its billing also lists a credit line "Allocated from: Manychat" (business 711214052401794), access removed, covering WhatsApp. Their Make has four ManyChat scenarios; two have replacements (OXS), and two are Homies' to decide, now receiving nothing: quote leads to Monday (887490) and the lift-call email (881814).

**The dashboard shows the dialer and the calls only (25 Nov; the owner: *"in the dashboard i want everything gone only the dialer and call related should be seen here"*).** PR #25, `main` `954fafe`.
- **The menu** is the Dialer, Chats (since 27 Dec, feature 28: Chatwoot itself, in the dashboard), Phone calls and Tenants (since 9 Dec, feature 27) (the Dialer's "Test calls" tab left on 26 Nov, PR #33: "remove the test calls its not relevant"; `/dialer/test` sends to the Dialer), in the desk sidebar and the phone's tab bar. The dashboard and the sign-in open on the Dialer. The Voice agent call left the menu on 26 Nov (the owner: *"remove this in the dashboard"*; PR #28), so `/voice` sends to the Dialer too.
- **Every other page sends a signed-in visitor to the Dialer** (the middleware, reading `dashboard/lib/sections.ts`): the overview at `/`, tickets, debts, WhatsApp conversations, search, import. The pages are still in the code, untouched. One comes back only on the owner's word: its path in `SHOWN` and its row in the layout's `NAV`.
- **Gone from the chrome:** the top bar's search box (it searched what is hidden) and the phone's search, dialer and import icons. Settings stays behind the gear and the name in the corner. The reviewers' pages (`/review`) and the API routes are not affected.
- **So a change to a hidden page reaches nobody.** Say so before building one.
- **The Dialer's cards and calls list follow a day filter** (3 Dec, PR #44; the owner: *"we cant see how many we called yesterday"*): Today, Yesterday or any earlier date, `?day=` as an Israel date. Calling itself always goes by today.

**The debt figures are OXS's own, never our estimate (25 Nov; the owner: *"i need it to be accurate"*).** Feature 24, PR #26.
- On the Dialer, in the debt agent's figures and in every balance answer, the amount is OXS's own. Since 7 Dec it is `totalDebtWithCurrentMonth` for a flat with something late: the late months, every year, **and this month while it is open**, with special payments (Yariv: "גם חודש נוכחי באם לא שולם - הוא חוב"; PR #53). `itemsOf()` writes the open month into charges; the fingerprint carries that total, so a paid open month is read again. **Since 8 Dec (migration 048, PR #55) a flat that owes only this month is written too and is on the Dialer page** (the owner: "go add the December-only flats to the dialer too"): the sync reads and keeps any flat with `with_month > 0`, late debts first. On 7 Dec that was 1,076 flats against 582 late, early in the month, standing-order payers among them. The debt agent still takes a call only for a handed-over resident (7 today, Homies Voice not live).
- **A tenant's balance answer also counts this month while it is open** (live 29 Nov, PR #35; Yariv: a tenant was told "no debt" with November open on OXS's payments screen). get_balance on WhatsApp and the phone line adds `with_month - overdue` from `oxs_debt_flats`'s latest list, marked `this_month: true`. Since 7 Dec the Dialer and the debt agent count this month too (above); `get_balance` skips a month charges already hold, so nothing is counted twice.
- debt-tools copies it every 10 minutes (`oxs-debts-sync`) and reads a tenant again just before the dialer rings them.
  - **Since 7 Dec 15:46 UTC pg_cron waits for the pass (migration 047, job 7: `"wait": true`, timeout 150 s), because a pass left in the background was cut off.** Was: pg_cron's pass runs after the answer (EdgeRuntime.waitUntil). With a backlog it re-reads flats for its whole 95 s budget and never reaches `oxs_debt_finish`, so `last_run_at` stands still and paid flats are not closed until the backlog is small. The same pass with `"wait": true` (the request held open) finished in 97 s. Every flat's fingerprint changing (a month change, or 7 Dec's fingerprint change) makes such a backlog. Do not drain a backlog by hand any more: since 047 the scheduled passes finish, about 48 flats every 10 minutes. Back-to-back `wait: true` passes on 7 Dec tripped OXS's limit (429), and it held for about 30 minutes (16:37 to roughly 17:05 UTC).
- The estimate from payment records (`oxs_arrears.py`) matched 57 of 201 flats. It is off in the GitHub sync and refuses `--apply`. Do not bring it back.
- A number typed on the Dialer is called only if OXS shows it owes something overdue.

**Live code goes through a pull request to `main` (5 Nov, feature 22; the owner: *"we need a ci/cd before pushing live"*, *"dont overtest"*).**
- `.github/workflows/ci.yml`, job `checks`, runs only the checks that already existed: the function's syntax, `node --test scripts/*.test.ts`, `compileall`, the name-flow tests and the dashboard's `tsc`. `main` requires it, admins included.
- **The function deploys itself from `main`.** `deploy-function` runs `supabase_functions.py --apply --code-only` after a merge that touched it. It uploads code only and never pushes or deletes a secret.
- **A hand `--apply` refuses function code that `main` does not hold.** It is for secrets, such as `--oxs-mirror`, from a checkout of `main`.
- **Each change goes on a small branch cut from `main`**, never `feature/chatbot` into `main`. That branch is 557 commits ahead, and `main` holds newer dashboard files.
- **Keep the checks light.** A new check earns its place by a bug it would have caught. No live probes, no spend.
- n8n and the phone agents still deploy by their own scripts and gates.

**A tool the caller waits on answers inside Vapi's timeout (10 Nov, the debt call's payment link; the owner: *"ok fix the payment link not being sent"*).**
- **Where the limit comes from.** On a call through the 208 number, a tool whose own server names no timeout was cut off at the number's `server.timeoutSeconds` (26 Oct: 10 s, "timeout of 10000ms exceeded"). A slow tool names its own in `SERVER_TIMEOUTS` (`scripts/vapi_tools.py`), and the number says 20.
- **A timeout is not a refusal.** The function goes on after Vapi stops waiting, so the model is told "failed" about something that then happens, and it improvises. So make the tool fast first, and only then widen the wait.
- **What makes it fast** (`supabase/functions/debt-tools/paylink.ts`):
  - what does not depend on each other runs together;
  - nothing is worked out before it is known to be needed: the model's line only when the tenant's 24 hours are open;
  - **the model's line (2 Dec, PR #40, v178; the owner: *"change it to gemini 3.1 pro too and add a fallback of a cheaper model like gpt 6 terra"*):** `google/gemini-3.1-pro-preview` first (6 s, reasoning `low`, 2048 tokens, since OpenRouter counts the thinking against `max_tokens`), then `openai/gpt-6.1-terra` on an error, a timeout or an empty answer (4 s). When neither answers, the link goes alone. `LINE_MODELS` and `writeLine` are in `paylink.ts`, and the log names the model that wrote it. Until then it was `google/gemini-2.5-flash`, which OpenRouter stopped serving (0 endpoints on 2 Dec), so the line had been failing silently. A model retired on OpenRouter fails like this, so its id is worth checking against `/api/v1/models/<id>/endpoints` (free) before blaming the code;
  - a wait is a few early looks that stop at the first yes, never one long sleep.
- **Both agents' tools run next to the database:** the Tokyo pin, since 25 Oct on the incoming agent and 10 Nov on the debt agent.
- **Prove it without a call.** `scripts/probe_paylink_call.py` posts the tool call a debt call makes, to the owner's own handset only. `--template` is the path a debt call takes. Free text has the model write a line, so it is a paid run and needs a go.
- **A probe never writes to the client.** A call id that starts `probe-` gets no OXS mirror, as it gets no email.

**The incoming phone agent carries the chatbot's rules (10 Nov; the owner: *"make sure the voice agent inbound acts like the chatbot as well"*; live 11:00 UTC).**
- **One Michael on both channels.** What the chatbot's prompt decides (who he is, what a lift, a leak, a standing order, an urgent fault, a charge and a manager request get, and what he never says) is in the phone's fence too, in phone words. `docs/assistant/demo-inbound.md`, "10 Nov", lists each rule with the chatbot's epoch.
- **Chatbot first still holds for new rules.** A chatbot change leaves a twin owed on the phone: say so in HANDOVER and in the report, and carry it on the owner's word. He has asked for it twice (3 Nov, 10 Nov), so never leave it unsaid.
- **A carried rule is rewritten, not copied:** "פנייה" for "קריאה", "מתקשר" for "דייר", numbers in words, one question a turn, no quotation marks around example words. The tool texts move with the fence (`scripts/vapi_tools.py`, INTAKE_TOOLS only), and text that says the opposite goes first: the old water rule, "a charge they dispute" in notify_team, "nobody who will call" in request_standing_order.
- **What the phone cannot follow, and why:** the payment link, the sender's number as identity (requests, balance, the tenant on file), the "closed" message, photos and the menu have no phone counterpart; these are capabilities, not wording. Send's filters have none either: nothing stands between the model and the voice, so on the phone the fence is the only guard.
- **One difference kept on purpose:** a claimed payment gets no screenshot request, since a call cannot receive one. Michael checks the details, says what the system shows, and says he recorded what he was told.
- **The hour comes from Vapi, not from the model.** The fence carries a Liquid block that works out Sun-Thu 09:00-17:00 Jerusalem time and prints "the office is open now" or "the office is closed now" with the emergency-centre sentence.
  - It stays inside what the greeting block already uses (assign, the date filter with the timezone, if / elsif / else). Check a change to it on liquidjs, the engine Vapi uses, before pushing.
  - `prompt_probe.render_hours()` renders it for the offline harness, and `voice_qa.py bundle` gives each card its own weekday. A deck's `weekday_he` now decides which sentence the played model reads.
- **A change is played before it is pushed:** `scripts/voice_qa_likechat.json` holds one call per carried rule. Play only the calls a change touches.

**Gas is the gas company's: no ticket, no note, one fixed line (the client, 4 Nov review; Yariv's change 2; live on WhatsApp 5 Nov, epoch 95).**
- **The answer:** a gas report (a smell, a leak, any gas fault) gets exactly "במקרה של גז, צריך לפנות לחברת הגז שמספקת את הגז לבניין ולדווח לה ישירות. יש עוד משהו בבניין שאני יכול לבדוק בשבילך?"
  - It opens no ticket, leaves no note and asks no address.
  - The no-safety-advice rule still holds for gas.
- **It is the one place the bot sends a resident elsewhere,** and the prompt says so where it forbids that ("חוץ ממקרה של גז").
- **Why no note either:** an `emergency` note makes debt-tools' backstop open a needs_review ticket, which is mirrored into OXS for a mirrored number. So gas is out of notify_team's emergency list and open_request's urgency.
- **A fixed line is checked against Send's steps before it is offered.**
  - Line 1 of the two offered ("בגז מטפלת ישירות חברת הגז …") lost its sentence to the danger step's "מטפלת", read as a promise of action, whenever the chat had an urgent ticket shortly before.
  - A case in `check_whatsapp_rules.js` keeps the chosen line whole there.
- **The incoming phone agent does the same since 6 Nov** (`docs/assistant/demo-inbound.md`, "6 Nov"): the same line and the same two sentences, and gas left notify_team's emergency list there too. The debt agent has no danger wording, so it is unchanged.

**The OXS copy list holds four numbers since 11 Nov: the owner's, and Homies' own two people in the test building** (the owner, after hearing that flat 1's and flat 3's tickets were not in OXS and that adding them is a write there: *"so make sure when they open a ticket it will be opened to oxs directly"*).
- **Who is on the list is the owner's decision, in so many words, one person at a time.** Being a tenant on file in OXS puts nobody on it: the owner assumed it did (*"ido number and yariv number register in oxs ... it will open a ticket to oxs right"*), and their six tickets were in our system only. Never add a number to make a test easier.
- **A person can have more than one number.** Flat 1 has the number registered in OXS and the number its tenant writes from, under one name. Both went on, or the tickets that matter would not go.
- **`scripts/oxs_mirror_list.py` reads and changes it:** by flat of the test building, never printing a number, `.env` and the live secret together, read back by digest. No code is deployed for it.
- **The list is not "the owner's handset" any more.** A guard that means the owner's own phone reads `OWNER_TEST_PHONE`. Before widening a list, look for what else reads it.
- **Who reported it, on the OXS call (29 Nov, PR #36):** the flat's single OXS payer. With two or more, the one whose own number is the reporter's, if exactly one has it; otherwise blank. Never a guess, because a wrong name in a client's system cannot be undone. The API cannot change a call's reporter afterwards.
- **A copied ticket goes into OXS on the building it is for,** and nothing of ours closes a call there or edits its description.
- **What a ticket gains after it opens goes into its OXS call as treatment notes (28 Nov, the owner's go, PR #34).** Before, the mirror's single create left later details and photos on our row only (Yariv's report).
  - A note (`POST /service-calls/:taskNumber/notes`) notifies nobody. The parts of our description the call lacks go as one note; the photos go as a count with `/tickets?ref=<reference>` on the dashboard, because OXS's API takes no photo. The owner asked OXS for an images endpoint (rev 1.11 had none; the email is `local/oxs/2026-11-29-service-call-images-email.txt`, 29 Nov).
  - **OXS shipped it in rev 1.12** (`OXS_External_API_v1.pdf` in the repo root, gitignored, read 2 Dec), §6.3 "Attachments":
    - `POST /service-calls/:taskNumber/attachments` (full): multipart/form-data with `buildingId` and 1 to 5 `file` parts. It takes JPG, PNG or PDF only, checked by content, up to 10 MB each and 10 per call whoever added them.
    - All or nothing; 409 if the call's files changed meanwhile, so send again.
    - Images land under the call's images and PDFs under its documents. The treatment log gets "צורף קובץ <name>", and no one is notified. A closed call takes files too.
    - `GET …/attachments/:name` returns one file as base64, with a read key.
    - `DELETE …/attachments/:name?buildingId=` (full) removes one, logged.
    - `GET /service-calls/:taskNumber` now carries `attachments`.
  - **Our requests key can do it:** it is a full service_calls key, as it already opens calls and adds notes, and "existing keys are unaffected". Read live on 2 Dec: the test call 255-30843-26 returns `attachments: []`.
  - **LIVE since 2 Dec 10:17 UTC: the photos go into the call as files** (PR #41, main `7340035`, debt-tools v179; the owner: "go ahead and build the photo upload to oxs"). This is the third kind of write to OXS, after the call and the notes.
    - `oxsNotesSync` (the same run, 20 s after a ticket gains words or photos) reads the call by taskNumber, then sends each photo the call does not hold yet, one file per request. A 409 is tried once more.
    - **The name sent** is the bucket's file name without the phone that heads the path: `tenant-photo-<message id>-<n>.jpg`.
    - **A photo counts as sent** when OXS's log has "קובץ צורף: <name>". That line stays after someone removes the file, so a photo a manager deleted is never sent again. Nothing is stored on our side.
    - **The count-and-link note** is written only for what could not go as a file: a WEBP (OXS takes JPG, PNG and PDF), a call already holding its 10 files, or a refusal.
    - Videos and voice notes cannot go.
    - **Tickets from before 2 Dec: backfilled the same day** (the owner: "push the old tickets' photos to oxs too BUT MAKE SURE NOTHING BREAK"), with `scripts/oxs_photos_backfill.py`.
      - It found 6 tickets with photos and an OXS call, open or closed: 12 photos on 5 calls, plus the test ticket, which the live sync had already done.
      - Of those 5 calls, 3 are real client calls: 255-1454-26 at קרן קימת לישראל 26, גבעתיים; 255-1455-26 at הזוהר 38, תל אביב; 255-1457-26 at רוקח 34, רמת גן.
      - The other 2 are old test tickets in בר כוכבא 23 flat 2 (255-1386-26 and 255-1388-26), cancelled on our side and still open in OXS. They went too, because only test-prefix numbers are excluded, as in the function.
      - Every photo is on its call, and each call's status is unchanged: 2 open, 2 closed and 1 open.
      - Each file is byte-identical to our copy, checked by downloading it back.
      - **One call already held a photo someone had attached by hand** (255-30956-26, "…_File.jpg", no log line of ours). The first run sent it again, so our copy was removed (one DELETE of our own file, after a byte check). The script now compares by SHA-256 against files that are not ours before sending.
      - A rerun sends nothing.
      - The live function has no such check. It sends within a minute, before anyone could attach a photo by hand, and every older ticket's photos are now on the log.
    - **Proven live** on the test ticket 255-1456-26 (OXS 255-30843-26):
      - a test image, sent with `store_media` and adopted by `add_request_detail`, was on the call 28 s later, with the log line and no count note;
      - a second image went alone, and the first was not sent again.
      - The call keeps those images, plus the one from the first manual try.
  - Stateless: what the call holds is read back first, so a rerun writes nothing. `scripts/oxs_notes_backfill.py` uses the same words, and must keep them.
  - Our photos come from `request_media`. `image_count` on an imported call is OXS's own count.
- ~~**Everyone else's ticket still stays in our system.**~~ **Since 24 Nov 09:22 UTC every tenant's ticket goes into OXS** (Yariv's approval, through the owner: *"yes oxs ticket for every tenant approved"*).
  - The every-reporter switch (`OXS_MIRROR_TYPES`) holds all 13 types `open_request` takes, so any reporter's ticket goes in, as the listed numbers' always did. Set by `oxs_mirror_list.py --every-tenant --apply`: one secret, no deploy, read back by digest.
  - Test prefixes (+972599, +9725000000) still never qualify. **Any other test ticket now goes into OXS too**, in the test building or wherever it is filed, so a test that must stay out of OXS uses a test-prefix number.
  - `--every-tenant-off --apply` takes it back to the list alone. (11 Nov had it off: *"ok keep it off for now only the 4 can open a ticket rn"*.)
  - **A ticket about money never goes into OXS, from any channel** (23 Dec 08:55 UTC, PR #81; WhatsApp's alone since 21 Dec, PR #80). It is Collections', in the tenant's chat (Homies: "ייפתחו בצ'אט שיהיה מרוכז במקום אחד, ולא באוקס"; the owner: "ok lets fix that and make sure this wont happen again").
    - **What counts:** type `payment`, or a complaint, `other` or a ticket with no type whose words are about money, which is then filed as `payment` (`isMoneyTicket`, `teamnote.ts`). The ten fault types never are.
    - **The cut is in `oxsMirrorAllowed`**, so `payment` stays in `OXS_MIRROR_TYPES` and does nothing there.
    - **Collections is told by code, never by the AI remembering to** (`tellCollections`): a debt call's ticket at once; the chat's and the incoming line's after 25 seconds, and only when the agent has not told them itself. The log says "money ticket … told to Collections", or "NOT told".
    - **A payment link a debt call could not send goes the same way.** From 3 Dec (#142) to 23 Dec its ticket went into OXS.
  - **To prove the every-tenant gate on the phone (4 Dec):**
    - Send one `open_request` tool call to the live function with `customer: {}`, `phone_declined: true` and a call id that is neither `probe-` nor `wa:`. With no number it cannot pass the phone list, and no stranger's number gets a notice.
    - The owner's +63 is on the list, so a test from it proves nothing about the gate.
    - Label the ticket as a system check, in the test building.
    - Read it back with `GET /service-calls?buildingId=`: our requests key gets 403 on `GET /service-calls/:id`.
  - **One fault reached OXS twice (4 Dec, 255-1469/1470-26), and a lock ends it (PR #49, live 10:36 UTC).** Two quick messages each start a full run, and the two runs called open_request 32 ms apart. Its duplicate guard reads, then three lookups later writes, so both got in. Now the write goes through `open_request_insert` (migration 045). It takes a transaction lock on the guard's own key (building, type, unit), repeats the check and only then inserts, so the second run gets the first one's ticket back. **The lesson for any read-then-write guard:** repeat the check under a lock in the same transaction as the write. The bot's double run is still there, so the tenant can get a second reply saying the ticket is already open. A same-second pair in OXS from before 4 Dec 10:36 UTC is this bug, not staff.

**A department's mention must reach a person (11 Nov; the owner: *"make sure when a manager is requested ... it should mention the people on the right department. but the bot is still the same just the chatwoot side changes"*).**
- **What a manager request does in Chatwoot.** A private note that @mentions a department's team, and another for the matter once the tenant names it. In real runs the model sends the request itself to Management and the matter by its reason (a charge to Collections, a fault to Operations).
- **The mention is the only alert, and it can land on nobody in silence.** Chatwoot notifies only the team's members who are administrators or members of the conversation's inbox. An empty team, or a seat never added to the inbox, gets a note nobody hears. Until 11 Nov three of the four departments were empty.
- **So every department always has at least one person a mention reaches.** `python scripts/chatwoot_teams.py` reads it and exits 1 when one is silent. The owner's login stands in for the departments Homies has not staffed yet.
- **Homies has three departments and we have four teams (Yariv, 30 Nov: "מחלקת גבייה ושירות/ מחלקת תפעול וספקים/ הנהלה").** Collections and Service is two teams, `collections` (money) and `service` (everything else), and its people sit in both. Operations and Suppliers is `operations`, and Management is `management`. The four stay as they are: the bot routes by them, so none is deleted or merged. A new person is seated in their department's team or teams. **Superseded 7 Dec (below): service and collections are one team.**
- **Homies' own list, 7 Dec: four departments.** Service and collections (Yonatan, Gila, Or Ratbi, seated in both `collections` and `service`); operations and suppliers (`operations`); management (`management`); and maintenance, a new team 13 אחזקה with Ben, which Michael does not route to. Or asked for one team for service and collections.
- **Service and collections are ONE team, שירות וגבייה (#4), LIVE since 7 Dec 14:01 UTC** (the owner: "ok go make it one team ... without touching the prod until its proven"; `scripts/n8n_handover_oneteam.py`, one team v1).
  - **The routing:** Hand to a person's TEAMS sends `collections` and `service` to the same team number, and a second escalation's every-team mention names it once. The department keys, the reasons and the labels (handover-collections, handover-service) are unchanged, so the bot is untouched.
  - **Chatwoot:** team 4 renamed; team 1 (גבייה) deleted after its 20 conversations moved to 4. `chatwoot_teams.py` maps both departments to 4.
  - **The sandbox went first and keeps the same shape:** its team 8 is שירות וגבייה, its team 5 is gone, `.env` SANDBOX_CW_TEAMS sends collections to 8, and `n8n_sandbox.py` swaps live's TEAMS line by pattern, not by an exact string.
- **A WhatsApp hand-over note names the tenant's address (address v1, LIVE since 8 Dec 11:27 UTC, Homies on #172; `scripts/n8n_handover_address.py`).** Decide the routing reads the contact's OXS building and flat (`meta.sender.custom_attributes` oxs_building, oxs_unit, written hourly by `chatwoot_contact_details.py`) and writes "כתובת לפי OXS: …, דירה …" right after the phone, or "כתובת: לא ידועה, המספר לא מופיע ב-OXS." Voice and phone-call notes keep their own כתובת line. `n8n_handover.py`'s DECIDE carries the same lines.
- **A team's name lives in the hand-over's mention text too.** Renaming a team in Chatwoot alone makes `chatwoot_teams.py` refuse (7 Dec: תפעול to תפעול וספקים, put back). Rename it together with Hand to a person's mention, as `scripts/n8n_handover_opsname.py` does: workflow first, then the team, sandbox first.
- **Corner buildings' second addresses (10 Dec, Homies on chat 190; LIVE 11 Dec 07:47:44 UTC, PR #63).** `supabase/functions/debt-tools/addresses.ts` lists a building's other address and the building as OXS has it; `matchBuilding()` reads it first, so every address tool on every channel files on the OXS building, and open_request and verify_address tell the agent to say that is the address we have for them. Homies sends the list; one entry per building. OXS has no second-address field (checked 11 Dec), and no other real case shows in our messages or calls, so the list can only come from Homies. 20 Dec, the second real case (chat #255, Or in the group): ארלוזורוב 47 רמת גן is החשמונאים 22 רמת גן, not on the list. Michael refused twice, then opened the ticket once the tenant named החשמונאים 22. OXS holds nothing of 47: no building, flat or tenant record says it. The only second address OXS carries is in a name, ארלוזורוב 13's parking records "וועד הבית השניים 23 / ארלוזרוב 13(ב)". What OXS does give is the tenant's own building, which Michael had all along. LIVE the same day, 16:07-16:11 UTC (PR #78, WhatsApp epoch 125, the incoming phone agent; Yariv: "חד משמעי! חשוב ביותר"): no address answer carries `numbers_we_manage` any more, and an unknown address carries `note: OTHER_ADDRESS`. Michael never names our buildings or says we do not manage theirs; he says the address is not familiar and asks whether the building has another address. Debt-tools branch `fix/unknown-address`; the bot's two tool texts `scripts/n8n_whatsapp_unknownaddr.py`; the phone twin in `scripts/vapi_tools.py` (HANDOVER). Its free test deck is `scripts/wa_qa_unknownaddr.json`; the fixtures are the sandbox function's own answers.
- **Renter or owner, per charge (10 Dec, Yonatan via the owner; LIVE 11 Dec: 050 applied 07:48:36 UTC, PR #64 deployed 07:50:44 UTC).** A flat's monthly payment stays on the phone it is on; its special payments go to an owner's phone (`specialPayer` in oxsdebts.ts, kept in `oxs_debt_flats.special_phone`), and stay with the monthly payer when that is an owner or OXS lists no owner. The Dialer, the debt agent and the WhatsApp balance then raise only that person's part; a flat named by building and number is answered whole. The passes of 11 Dec 08:00-08:30 UTC moved 158 flats (08:40 moved none); 13 special payments stay with renters, 8 of them in flats with no owner's number on file. **Order: migration 050 first, then the PR** (the function reads `special_phone`). `docs/features/24-oxs-live-debts/context.md`, "Renter or owner, per charge".
- **The Dialer's next try (9 Dec, Yariv's ask; LIVE 11 Dec: 049 applied 09:08:04 UTC, PR #60 deployed 09:11:32 UTC).** A call that reached nobody is tried again by itself 2 hours after it was sent, only in calling hours, until the debt's 4 tries are used; a pickup, a payment, do-not-call or Stop ends it, and `dialer_state.redial = false` switches it off. Omni stays at one attempt per lead. The same-day rule (one call a day per tenant) now holds for presses only. `docs/features/23-dialer/context.md`, "The next try".
- **The Dialer's resend after Omni's server error (13 Dec, the owner: "build the automatic retry in the sandbox first"; LIVE 13 Dec 11:52 UTC: 052 applied 11:51:03, PR #65, debt-tools v195).** A 5xx on a lead's first send puts it back in the queue with the same `external_id`, sent again a minute later. A second one fails it and pauses the dialer, as before. Neither send is a try. The Dialer has no sandbox copy of its own (the sandbox function fakes every RPC), so its sandbox is the branch plus `scripts/check_dialer_resend_sql.test.ts`, the real migrations in PGlite. A send Tokomni refused cannot be proven unrung from our side: Omni passes a call to 208 only when it is answered. `docs/features/23-dialer/context.md`, "The resend after Omni's server error".
- **The Dialer resumes by itself (16 Dec, the owner: "also make the resume automatic as well"; LIVE 15:12 UTC: 055 applied before the merge, PR #72).** Five calls in a row that reach nobody pause it for 30 minutes (`dialer_state.resume_at`), then it goes on; a second such pause with no call answered since the last automatic resume waits until the next day. Omni's refusal pause asks Omni's own check (`POST []`; 400 or 2xx = up, nothing inserted) every 10 minutes in calling hours. Resume ends any pause at once (`resumed_by = 'person'`, so the next pause is 30 minutes again); a pause from before 055 has no `resume_at` and waits for a person. The page says when the queue goes on. `docs/features/23-dialer/context.md`, "The automatic resume".
- **What a Dialer call looks like when Vapi has no credits (21-22 Dec).** Nothing on the page says so. The Dialer never reads Vapi's wallet, so Tokomni accepts the lead ("200: inserted 1") and rings the tenant, 208 gets no agent, and two minutes later the row is `no_answer` with no Vapi call id, one try counted and a next try scheduled. So a run of `no_answer` rows with no `vapi_call_id` can be an empty wallet: check `vapi_transfer.py --balance` before blaming the tenants or Tokomni. 30 calls to 16 numbers went that way. Their tries were given back by marking the rows `cancelled` (which leaves the day's cards, the one-call-a-day rule and the five-in-a-row pause) and lowering `charges.attempts`, in one transaction under `pg_advisory_xact_lock(hashtext('homies-dialer'))`. A number left with nothing scheduled gets its next try from `dialer_schedule_redial(<its last call>)`, which works only after the tries are lowered.
- **"Don't call" from the Dialer (17 Dec, Homies' staff: "she's asking us not to call the tenant. How do we cancel?"; the owner: "they can cancel themself"; LIVE 13:32 UTC: 056 applied before the merge, PR #73; the buttons work when pressed since PR #75, LIVE 13:51 UTC).** Each row has "לא להתקשר", a button that runs the server action with the phone bound on the server (`components/action-button.tsx`; from 13:32 to 13:51 UTC a press sent a hidden form by `form=` id, lost the phone in this React, and read "not on the list"). It sets `residents.do_not_call` on everyone with the number, with who and when (`do_not_call_by`, `do_not_call_at`), and cancels the number's waiting and scheduled calls (why `dnc`), through `dialer_set_do_not_call` (signed-in staff only). "החזר לחיוג" takes the mark off and queues nothing. The mark is 043's: it keeps the number off the press, the next try and a due try, and is read only on Dialer calls. The hourly import and the debt sync never reset it. After "החזר לחיוג" the row shows the day's own call (a try cancelled by the mark is left out, PR #74). Before this, Stop (the whole queue) was the only control, and the mark had no page. Since PR #76 (14:23 UTC) "לא להתקשר" is an outlined button with a struck-through handset (`IconPhoneOff`), red only on hover, not link text. A Hebrew video for staff, on demo data: `local/dialer-video/homies-dialer-dont-call-he-v2.mp4`. `docs/features/23-dialer/context.md`, "Don't call from the page".
- **Renter or owner shows on both staff lists (13 Dec, the owner: "this does not show the tenant or the landlord tho"; LIVE 14:47 UTC, PR #66).** The Tenants page (10 Dec) and now the Dialer read `residents.payer_role` (OXS's payerType, copied every hour) and show it in the same words (`roleKey` in `dashboard/lib/tenants.ts`). The Dialer's row is a phone, so it lists each role on that number once. **Since 21 Dec (PR #79, Yariv's "לפי בחירה") the Dialer also filters by it:** "הכול / בעלים / שוכרים" beside the months; a number owing as both is under both, a manager or no role under All only, and since a press sends only the rows shown, the filter is also who is called.
- **Monthly payment only on the Dialer (13 Dec, Yonatan: Weizmann 19's special collection must stay out of the calls; the owner: "build it as a switch fast"; built, NOT live: PR #67, migration 053 not applied).** A switch on the Dialer page marks each press (`dialer_calls.monthly_only`). A marked call reads `v_debt_call_queue_person_monthly` (044's view over the monthly rows) for its figures, hands the tools `monthly_only`, and `get_balance` leaves special payments out; its next tries keep the mark; its tries are not counted on a special payment; a number owing only special payments is skipped (`special_only`). Unmarked, everything is as before. **Order: 053 first, then the PR.** Whether calls should ever raise special payments is still Homies' answer to give.
- **Every note of a turn reaches Chatwoot (fixed LIVE 13 Dec 13:47 UTC, every note v1; found on Chatwoot conversation 199).** Before the fix, a turn's second note never reached Chatwoot: "Let the team know" takes one `notify_team` call per turn (the `bank_transfer` one, or else the first), so when Michael raises two notes in one reply, only the first is posted, though both tools answered ok and he tells the tenant both are recorded. **The fix** (every note v1, `scripts/n8n_whatsapp_everynote.py`): a branch drawn last off `Reply usable?`'s yes hands every other call of the turn to the same Hand to a person, one at a time, after the reply. A branch that must run after the reply hangs from the same split as the reply and is drawn below it (executionOrder v1 runs siblings top to bottom, each branch to its end). WORKLOG 13 Dec.
- **A special payment is the flat owner's (13 Dec, conversation 199; Yonatan: "The tenant is right; it doesn't concern him"; LIVE 13 Dec 13:49 UTC, `scripts/n8n_whatsapp_case199.py`, epoch 124).** A renter who asks about one hears that plainly, with no note, and a card link sent to him says that if the page shows it too, it is the owner's: OXS's link opens the flat's whole debt. The same carrier makes a told matter never asked again after a request for a person.
- **The operations team is "תפעול וספקים" (team 2), LIVE since 9 Dec 16:00 UTC** (ops name v1; Yariv's list, the owner: "ok fix those not done yet"). Decide the routing's HEBREW names it so in the note's @mention, and `chatwoot_teams.py`, `chatwoot_sandbox.py` and `n8n_handover.py`'s DECIDE carry the name. The mention reaches the team by number, so the routing, the keys and the label הועבר-לתפעול are as before. The sandbox's team 6 has the same name.
- **What a team's settings do to Michael (read in Chatwoot 4.16.2's source, 30 Nov).** Auto-assignment on a team hands each conversation moved to it to an available member, and a person assignee stops Michael, so every team keeps it off (our four do). A team Homies adds gets nothing from Michael, who routes to the four by number, until we change the routing. Deleting a team asks for its name typed. Chatwoot's form for a NEW team starts with auto-assignment ticked (`TeamForm.vue`: `allowAutoAssign = true`), so it is unticked by hand; an existing team's form shows its own value. The edit button on a team or inbox row is a settings icon (two lines, `i-woot-settings`, tooltip "ערוך צוות" or "הגדרות") beside the bin, not a gear.
- **The Supabase move to Yariv's account is ON HOLD since 13 Dec** (the owner: "hold this for now"). The project stays where it is.
- **Tag emails to a department's mailbox (Yonatan, 10 Dec; the answer 13 Dec). LIVE 13 Dec 09:36 UTC for the service mailbox:** a private note tagging Gila (26) or Yonatan (25), by someone else, emails `SERVICE_EMAIL` (#24's address) through n8n "Homies — Service email on a tag", fed by Chatwoot's account webhook 2 (`message_created`, basic auth in the URL's userinfo, which Chatwoot sends as Basic auth); team tags off (`TEAM_TAGS`); `scripts/n8n_service_tag_email.py` (`--prove`, `--runs`, `--unhook`, `--deactivate`). The history: Chatwoot emails per person: a tag of one person reaches only that person, and a team tag reaches every member, so a mailbox seated in a team gets all of that team's tags; a hand-over nobody answers tags Management after 10 minutes and every team 15 minutes later. Yonatan wants each department's mailbox told only of its own people's tags (service: Yonatan and Gila), not every tag in the service mailbox. That is an automation from the person tagged to the department's address, and it needs each department's address. **13 Dec, their second word:** only the service email, only when Gila or Yonatan is tagged, for service matters; one mailbox (#24's address), so nothing else is waiting on Homies for it. **The same day, on reminders:** Weizmann 19's developer debt is in OXS as a special payment named "חוב עבר - יזם", so our data keeps it apart from the monthly fee; the Dialer and the debt call raise both, and a "monthly fee only" choice waits on Homies' word. Re-checked 09:11 UTC: unchanged (no automation rules in Chatwoot; #24 has not accepted its invite). **14 Dec, LIVE 11:21 UTC:** the same workflow also gives a chat no person holds to the first person a person's note tags (Eden's "לא הוקצתה"); with the reply takeover (live 11:19), the WhatsApp bot keeps answering in it until that person replies.
- **"Who is told" is a Chatwoot matter, never a bot one.** Michael still says nothing to the tenant about a manager or a team (one voice), and the department stays the model's judgment with the reason's default: no keyword table.
- **Prove it without the bot:** `python scripts/n8n_handover_test.py --manager`, on conversation 53 only.
- **The bell is not the proof of a mention.** Chatwoot keeps one notification per login and conversation, so on a real chat the bot's own reply, a second after the note, replaces the mention's entry with "new message". The proof is the note itself and the login's Mentions view. `--manager` sees the notification only because nothing follows the note on 53.
- **A new login's invite (read on 4.16.2 on 15 Nov; rendered without sending in `local/golive/chatwoot-invite-preview.html`).**
  - Adding an agent creates the login and emails the invite at once.
  - It comes from `MAILER_SENDER_EMAIL` ("Homies <testclix46@gmail.com>"). It names the account (CLIX) and the admin who added the person (the API token's login, Assaf Clix).
  - **Since 15 Nov 11:46 UTC it is in Hebrew for a Hebrew account.**
    - The file is `deploy/chatwoot/overrides/confirmation_instructions.he.html.erb`, mounted read-only into sidekiq by `deploy/chatwoot/docker-compose.override.yml` and deployed by `scripts/chatwoot_invite_he.py`.
    - Rails renders a template's `.he` variant over the plain one when the mail renders in Hebrew, and ApplicationMailer renders in the account's language. So Chatwoot's English file stays as shipped, and an image update keeps both.
    - Sidekiq only, because invites go out with deliver_later.
    - The subject is set inside the template ("הוזמנת להצטרף ל-CLIX ב-Chatwoot"). Devise's own Hebrew subject was "הוראות אישור".
    - Its links carry `locale=he`, which SwitchLocale reads first, so the password page opens in Chatwoot's Hebrew.
    - Names go in with the one-letter prefix joined the Hebrew way: straight onto a Hebrew name (להומיז, מיריב לוי), with a hyphen onto anything else (ל-CLIX, ב-Chatwoot).
  - Still English: the footer of the layout every Chatwoot email shares ("This email was sent by Chatwoot") and the "Forgot password?" email. Pages before login without `locale` follow `DEFAULT_LOCALE` (en). The sign-in page with `locale=he` is blank, because Chatwoot's Hebrew strings break it (16 Nov), so staff sign in on the English one.
  - The dashboard uses the person's own language setting, or else the account's (Hebrew).
  - The "אישור ההזמנה" button opens "Set new password". The password is 6-128 characters, with at least one uppercase A-Z, one lowercase a-z, one number and one special character (`config/initializers/secure_password.rb`); anything else gets a 422. Saving it confirms the account and signs them in.
  - The link never times out until it is used: `PasswordsController#update` skips the 6-hour check.
  - An admin cannot resend it. For a lost one, "Forgot password?" gives a new link that confirms the account the same way.
  - **The staff's how-to video (16 Nov):** `local/chatwoot-video/`, Hebrew for staff with an English copy, made from the real pages. `build.py` rebuilds it, so a new address or new wording takes about two minutes.

**Yariv's written review of 9 Nov decides five things (his comments on the 3 Nov simulated run; live 9 Nov as epoch 100 by `n8n_whatsapp_feedback9.py`, on live and the UChat copy).**
- **The comments themselves, word for word with English:** `docs/discovery/feedback-yariv-2026-11-09.md` (written 10 Nov from the owner's 13 screenshots). Read the comment there before changing what it decided: some are whole sentences Yariv wrote for Michael to say (2.2, 2.3 and most of 3.2).
- **The lift company repairs a lift.** Homies opens the call, passes the details and the handling to the company that services and maintains the lift, follows the call and presses them; when they come depends on them.
  - The tenant hears it when a lift call opens (with the call number at Homies), on "when?" and on its status. On a second "when" the lift company stays in the answer, beside what Michael does now (a check, a note that he is waiting): the prompt's general "not the same reason twice" gives way here, and the lift line says so outright.
  - This and the collections call below are the only places someone other than Michael appears. They are the client's account of his own process, so they are true. Everywhere else, one voice holds.
  - **The one-voice sentence points to them by the matter, not by who** (10 Nov, epoch 101): "רק במעלית ובהוראת קבע זה אחרת, כמו שכתוב בהמשך". **A third matter since 18 Nov, 10:17:53 UTC (epoch 111):** "רק במעלית, בהוראת קבע ובהעברה בנקאית זה אחרת" — a bank transfer below. Epoch 100 named them ("חוץ מחברת המעליות ומצוות הגבייה") on "you don't say you passed something on", and the tester's next run passed things on to "the team" five times.
  - **A no-debt confirmation, and the bank transfer by name (9 Dec, LIVE 11:11 UTC, epoch 123; `n8n_whatsapp_payways.py`):** "רק במעלית, בהוראת קבע, בהעברה בנקאית, באישור על היעדר חובות ובהצעת מחיר זה אחרת". "בתשלום שלא בכרטיס אשראי" went, because cheques, cash and the rest are no hand-over any more (below). The owner approved the fourth exception with "ok go fix all 4 in the sandbox" after it was listed to him.
  - **A price quote since 26 Nov, 12:38:43 UTC (epoch 118, the owner):** "רק במעלית, בהוראת קבע, בתשלום שלא בכרטיס אשראי ובהצעת מחיר זה אחרת". Michael asks first (what it is for, which items, about how many, where), then records it and says he passed it to the management team, who will get back to the tenant, never when. Send's promise cutter (v9) lets that call-back through only in a turn whose `notify_team` recorded a quote, read from the tool input; Try again keeps no tool input, so a retried quote turn loses the call-back and keeps the hand-over. The email to Management is "Hand to a person"'s, after its 24-hour guard (`n8n_handover_quote.py`, QUOTE_EMAILS in `.env`).
  - **The press has no speed** (10 Nov, later, epoch 102): the line says "ולוחצים עליהם", as Yariv did ("we press them", "we make every effort with them"). Its earlier "לטפל בה בדחיפות" was ours, and every lift ticket since epoch 100 gave it back as "כמה שיותר מהר" ("ונוודא שהם מגיעים לטפל כמה שיותר מהר"): a promise of what depends on them.
- **What the lift company needs is asked:** what is happening, which lift when there is more than one, the floor it is stuck on. Only what the tenant has not said.
- **Water in a flat starts as the flat's.** A leak or damp inside the flat, even from the ceiling or a wall, needs a professional on the tenant's behalf first.
  - Michael says so gently and asks whether it is known to come from the common property (the main pipe, the roof). If it is, it is a call.
  - This supersedes the owner's 16 Sep "a fault of unclear origin is the building's to check".
- **A standing order's tenant hears that someone from collections will phone him,** never when. Send's promise v6 lets that sentence through only on a turn whose tools recorded a standing order.
- **A ticket opens only after the resident's yes** (since 11 Nov, 16:41 UTC, epoch 106, `scripts/n8n_whatsapp_confirm.py`). The owner: *"we need to make sure we dont open a service call without confirmation"*.
  - Before any ticket, Michael asks briefly whether to open it, with the building and flat in the same question when he lacks them. He calls open_request only after a yes, and this covers payment tickets too.
  - **Since 3 Dec, 12:52:07 UTC (epoch 119, `scripts/n8n_whatsapp_intake.py`; Yariv on 255-1452-26 and #135; the owner: "the bot should always ask for the address", then "it worked, push it live"):** first short questions one at a time (what and where, the flat or the common parts; since when and how often only when it matters; a photo if they have one). The question whether to open then names the building and flat he will record, even when the tenant gave them, a recognised sender's too. The payment ticket goes through the same question: `get_payment_link`'s description says so, and so does its no-link note in debt-tools (PR #45).
  - Asking for a ticket in so many words, or tapping "open a service call", is a yes.
  - It is written in the prompt, in open_request's description and in Try again's note ("open it now" waits for the yes).
  - `check_whatsapp_rules.py --watch` flags a ticket opened when the previous message offered none and the resident asked for none.
- **An emergency gets Homies' emergency line, 077-6687949, and nothing else: no ticket, no note, no building question** (since 11 Nov, 16:15 UTC, epoch 105, `scripts/n8n_whatsapp_lineonly.py`). The owner first said *"when we have like an emergency any type of emergency we have a direct hotline specially built for that its a department"*, then *"0776687949 this is the hotline so all the emergency service redirect them here in a polite way"*. Seeing 255-1444-26 open in OXS after his retest, he said *"I DONT WANT IT TO OPEN A TICKET CALL IN OXS JUST POINT THEM TO THE EMERGENCY HOTLINE WE HAVE"*. It is the office number, which Yariv gave on 9 Nov as "our telephone emergency centre".
  - **The incoming phone agent follows it too, and the yes before a request (live 23 Nov, 09:22:23 UTC; the owner:
    "ok apply the emergency and ticket rules to the phone line").** The same rules in phone words: the owner's
    standard with the number in words, at any hour, no request and no note; gas gets the gas company, then the line;
    a request opens only after the caller's yes. The debt agent is unchanged. `docs/assistant/demo-inbound.md`,
    "23 Nov", has the rest.
    - A caller reaches that agent through 077-6687949 and 9, so the line sends them back to the same number. If the
      office menu has its own hotline option, it belongs in the line.
  - **What counts:** anything urgent that cannot wait (since epoch 106, 16:41 UTC): a person in danger or hurt, someone stuck in a lift, fire, smoke, flooding, a big leak or water running in the building, water near electricity, on the common parts too. The owner, on Yariv's "כל הבניין נזילת מים" getting urgent ticket 255-1445-26: *"i told you all types of emergency like flooding, and stuff that needs urgent call"*. A lift that is down with nobody inside is still a fault, a ticket for the lift company after his yes; that is Yariv's 9 Nov design, and the owner has not yet said otherwise.
  - **Our line is never a copy** (repeat v2, epoch 106). The copy guard in Reply usable?, Claimed a ticket?, Mend the reply and Try again let a near-copy of a recent message through only on a turn where a tool ran. A second emergency reply in a chat therefore failed twice and went out as "סליחה, משהו השתבש לי בתשובה" (173705). A reply that gives 077-6687949 is now never a copy. `wa_truth.REPEAT_FN`, which the patchers build the four guards from, carries the same repeat v2. So does `repeats_py`, the watch's own copy check, which had flagged two correct emergency replies until it learned it.
  - **What he says: the owner's standard** (since 12 Nov, 10:44 UTC, epoch 109, `scripts/n8n_whatsapp_standard.py`): "אני רק העוזר הדיגיטלי, לקריאות דחופות ואירועי חירום בבקשה תתקשר בדחיפות למוקד הטלפוני שלנו - 077-6687949." The owner wrote it without the full stop, with *"add this on the context like the basis of what the bot should answer make this the main standard"*.
    - The prompt quotes it as "the basis of your answer". He may fit it to the case and to who writes (a woman hears "תתקשרי"). Three things are always in it: he is only the digital assistant; a polite request to call our phone line urgently; the number.
    - **Epoch 108's reference, the record:** "אני רק העוזר הדיגיטלי ואין לי אפשרות לתת מענה מיידי. בבקשה תתקשר למוקד החירום שלנו כדי שתוכל לקבל מענה בהקדם: 077-6687949.", with *"this should be a format it should still be dynamic but that is the reference"*. The standard took its place at 10:44 UTC.
    - The message ends there, with no question.
    - Pressed, or asked what to do or when someone comes, he gives the same three things again, warmly and in other words, still with no question.
    - No other number, no advice, nobody on the way.
    - Saying "digital assistant" unasked is the owner's choice for an emergency. Elsewhere he says it only when asked straight out.
  - **Send keeps the reference whole** (epoch 108). Before, live Send sent it out with no number at all: promise v7 read its "בהקדם" as our promise. Now:
    - **Promise v8 and danger v9:** in a message that gives the line, "בהקדם", "במהרה", "במהירות (האפשרית)", "הכי מהר", "כמה שיותר מהר", "במיידי" and "באופן מיידי" are not our promise where their sentence is about the line or says we can't. "On the way", "we'll be in touch" and advice are still cut.
    - **Send's own two sentences are the standard's halves** (danger v10, epoch 109; danger v9 had the reference's). HOTS, added when a cut takes the line, is "לקריאות דחופות ואירועי חירום בבקשה תתקשר בדחיפות למוקד הטלפוני שלנו - 077-6687949.". HOTA, sent when nothing is left, is the whole standard.
    - **Live Send let the standard through whole before epoch 109.** That covers the caring-word and pressed variants too, and right after the menu no "כאן מיכאל" is put in front. An en dash before the number becomes a comma, as every dash does.
    - **A draft that gives our line goes out on the first pass** (12 Nov, 12:06 UTC, `scripts/n8n_whatsapp_linepass.py`):
      - Reply usable?'s echo v2 and clerk v2 count such a draft as a turn that did its work, like a tool.
      - Before, an emergency draft opening "אני מבין ש..." was sent back. The second pass, which no guard checks, then brought E3.2's plural "כדי שיעזרו לכם מיד" in the owner's Grok run (175784).
      - Voice v4 cuts "כדי שיעזרו" with the other "so that they" clauses.
      - Emoji v2 leaves a full stop where a dropped emoji ended a sentence, or a comma right after a greeting.
    - **Voice v3** never cuts a clause with our number in it.
    - **Manners v6** keeps "אני מיכאל, העוזר הדיגיטלי" whole mid-chat.
  - **Epoch 107's words, kept for the record:** a short caring word, then, word for word, "למקרי חירום יש לנו מוקד טלפוני ייעודי, ואפשר להתקשר אליו עכשיו: 077-6687949."; pressed, "בחום ובמילים אחרות, שאפשר להתקשר עכשיו למוקד החירום שלנו".
  - **Why those words (epoch 107, 17:36 UTC):** the pressed reply used to be described as "the line is the place for this now, with the number". It came back word for word as "המוקד הטלפוני שלנו הוא המקום לטפל בזה עכשיו. המספר הוא 077-6687949.", which Grok judged cold and close to a brush-off. The caring word, with nothing saying whom it was for, came back as "זה באמת דחוף". As with the gas sentence, the words are now shown rather than described.
  - **Why no note either:** an `emergency` note makes debt-tools' backstop open a needs_review ticket, mirrored into OXS for a mirrored number. Gas lost the note on 5 Nov for the same reason. open_request's urgency and notify_team's reason no longer offer `emergency`.
  - **Send's danger v8** wakes on the line in a reply when no other tool ran, so an emergency turn with no tool still has advice, other numbers and "on the way" cut. A cut that takes the line gives it back, and when nothing is left the line alone goes. An urgent ticket found only in the chat's past adds no number to such a reply. If an urgent ticket is ever opened anyway, v7's handling stays: the ticket line and the line.
  - **Before:** from 9 to 11 Nov the line came after hours only. From 13:43 to 16:15 UTC on 11 Nov (epoch 104) an emergency got the urgent ticket and the note, then the line, at any hour.
  - **Since 12 Nov (line v2, epoch 108) only a plural "you" calling becomes singular** ("תתקשרו" / "התקשרו" → "תתקשר", "חייגו" → "תחייג"). "בבקשה תתקשר" stays: it is the owner's own wording. Line v1, below, is the record.
  - **An order to call becomes an invitation** (since 11 Nov, 15:21 UTC, Send's line v1, `scripts/n8n_whatsapp_line.py`). In any reply that gives 077-6687949, "(בבקשה) תתקשרו / תתקשר / התקשרו / חייגו" at the start of a sentence or clause becomes "אפשר להתקשר" / "אפשר לחייג", and a plural "you" calling anywhere else becomes singular ("כדאי שתתקשר", "אם תתקשר"). The owner's Grok run found Gemini's own "בבקשה תתקשרו עכשיו" three times and a bare "תתקשר עכשיו" once. The prompt only describes the politeness, while the gas sentence shows it, and gas came out polite. The fix sits in Send, so it needs no model run and spends no epoch.
  - **Gas gets it too,** after the gas company, word for word: "במקרה של גז, צריך לפנות לחברת הגז שמספקת את הגז לבניין ולדווח לה ישירות. אפשר גם להתקשר למוקד החירום הטלפוני שלנו, 077-6687949. יש עוד משהו בבניין שאני יכול לבדוק בשבילך?" Still no ticket and no building question.
  - **Unchanged:** the inject still marks the hours outside the office's, a true fact that is no longer a condition.
  - **The incoming phone agent's twin is owed:** it still opens an urgent ticket and gives the line after hours only (`docs/assistant/demo-inbound.md`, the office paragraph). The owner's standard (epoch 109) is owed there too.
  - **In Chatwoot** no emergency note is written any more.
  - **Testing it with Grok:** `docs/features/11-whatsapp-bot/grok-emergency-line-test.md` has four conversations (the lobby light with no number, gas, someone stuck in the lift, smoke), judged by H1-H9. Since epoch 105, E3 and E4 expect no ticket and no building question (H5). The main brief's C7, C8, R12, R13 and R14 carry the same rule.
  - **Its runs:** the owner ran it on 11 Nov, 16:02-16:16 Israel. The line came in all three emergencies, gas was word for word, and the lobby light got no number. The three plural orders and one bare order it found led to line v1. His retest of E3 and E4 (17:54-18:02 Israel) opened urgent tickets 255-1443-26 and 255-1444-26, in OXS too, which led to epoch 105.

**After an emergency, Send's danger step guards only the emergency (6 Nov, epoch 97, danger v5).** It is awake on a turn that opened an urgent ticket or an emergency note, when the reply names the urgent ticket, or when a recent outbound message does and this turn's tools handled nothing else. Since danger v8 (11 Nov, night) it is also awake when the reply gives our emergency line and no other tool ran, since an emergency no longer opens anything. A turn whose tools handled another matter (a note that is not an emergency, a ticket that is not urgent, a balance, a link, a service answer, a standing order) goes as the model wrote it. It appends one line only, "הקריאה הדחופה שלך פתוחה, מספר …".
- **Why:** the Grok tester's C9. Awake on any message after an urgent ticket, it cut "הכי מהר" and "בזהירות" out of good replies and stuck the urgent ticket on each, which woke it again.

**No slang reaches a tenant (6 Nov, epoch 98, Send's slang v1).** "מבאס" and "באסה" become "לא נעים" in code, beside emoji v1. The prompt's "בלי סלנג" alone let it through twice in two tester runs. A new slang word joins that list, with a gate case, rather than becoming a sentence in the prompt.

**A ticket the tools found is named by its number (6 Nov, epoch 99, Send's ref v1).** When this turn's tools gave exactly one ticket (a lookup that found one, an add, an open) and the reply names no reference, Send puts the number in brackets after the first word for the ticket: "הוספתי לקריאה (255-1403-26) את העדכון שלך…". Several tickets, none, or a reply that already has a number: untouched.
- **Why code:** the tester's C2 failed twice. Epoch 98's tool-text clause held in some Gemini turns and not in the one that spoke of the add rather than the lookup. On the retained real turns it changes 7 of 133 replies, each the same missing number.

**Since 11 Nov a bare hello gets Michael's intro, with no buttons (epoch 103, `scripts/n8n_whatsapp_hiintro.py`).** Owner: *"lets remove the button each hi so every opening message will receive the intro only"*. After examples (the 27 Sep table says to show them first), he gave the exact shape: *"Hi good morning or good afternoon. this is michael from homies how can i help you today"*.
- **The sentence:** "היי, <the clock's greeting> 👋 כאן מיכאל מהומי'ז. במה אוכל לעזור לך היום?" ("היי" alone before 05:00), from Sort. It replaces the 8 Oct menu (company name and two buttons).
- **It goes out Canned reply? → Type for a moment → Send** (execution 173085), not through `Send menu`, which only takes the `_menu` road. So the buttons were Send's to drop: its `greeting ||` branch is gone. A greeting gets buttons only if it carries an old tail, the menu of before 11 Nov. On 11 Nov the first write missed this, and the owner's hello came back with the intro and both buttons.
- **"היי" plus the clock's greeting in one line is his choice for this sentence.** The 27 Sep "never two greetings in one message" still binds the model's replies.
- **Right after it, the reply neither greets nor says who he is:** the system said both.
  - The prompt says so in the greeting paragraph. The tap paragraph no longer says the buttons came with the greeting; they now come only in the options list, after he was introduced.
  - Send's manners v5 cuts a second greeting and a leading name after the intro (`introNamed`), and keeps the name after the OLD menu.
  - intro v1 adds the name only after the old menu.
  - The echo clause no longer gives buttons to an intro-only reply.
- **Still as before:** the options list keeps its buttons. A first message that is not a bare hello opens with the clock's greeting and the name, from the model. The rep-tap hello is unchanged.
- The sentence below about the name after the system's greeting holds only for the old menu now.

**After the system's greeting, Michael says who he is, even to someone in memory (6 Nov, epoch 99).** A tester's run, or a tenant coming back, has earlier chats in the buffer, and the tap paragraph's "if this is your first message to this person" let the name drop (C5). The condition is gone.
- **A burst after the menu** is read whole by `Still the last word?` (lastword v2): a menu logged after the burst's messages (it is logged once it has gone out) is read past, the bare hello it answered is left out, and `last_bot` is the menu whenever the newest outbound row is the menu.
- **Why there and not in Sort:** Sort's `last_bot` lives in static data, which is per execution, so a silenced run of the burst spent it (C11). The messages table is the shared truth, as for the burst itself.
- **Send carries the name (8 Nov, later, intro v1, code only).** In the tester's fifth run (C5, 164670) the status tap still went out with no name, and 7 of the 24 first replies after the menu since 25 Oct had none, although the prompt asks for it twice. Send's last step now opens a model's reply right after the system's greeting with "כאן מיכאל מהומי'ז." (the prompt's own example, and the form the model uses most). The menu counts when it is in Sort's `last_bot` or is the chat's last outbound message, the test manners v4 uses. A greeting the draft kept comes first ("היי, כאן מיכאל מהומי'ז. …").
  - **Not added:** to a reply that has "מיכאל" or "העוזר הדיגיטלי" already, to a canned line, or after a short "I'm checking" that already went out this turn. The payment ack's own name is `Worth a word?`'s, not Send's.

**Recorded, added and updated are deeds (6 Nov, epoch 99).** "רשמתי", "רשמנו", "הוספתי", "הוספנו" and "עדכנתי" are in the deeds guard's verbs (`wa_truth.TOOLED_VERBS`, with `n8n_whatsapp_outage.py`'s copy), so they are true only when a tool ran this turn; Try again's reason names them. The tester's C6.4 said "רשמתי את הפרטים" with no tool. Over the retained executions, 23 real replies used one of the five, and only that one had no tool.

**While he waits, the last question is about his matter, in whatever words (6 Nov, epoch 99).** Only a bare "יש עוד משהו?" waits until the matter is done (the prompt's question paragraph). "יש עוד משהו על חדר המדרגות שחשוב לך שאוסיף לקריאה?" is a question about his ticket and passes. The tester's guide (R5) said less than the prompt, so it failed one such ending in the third run; it now says the same as the prompt. Judge the ending by what it asks, not by its first words.

**Michael speaks for himself even where the model slips (8 Nov, Send's voice v1, code only).** The prompt says nobody else checks, sees, handles, knows or gets back, and Gemini still wrote "they" or "we" in five replies of the tester's fourth run. Over all 1,343 replies sent, the same forms went out 6 times since the 29 Oct one-voice change. So Send carries it:
- A purpose clause that has someone else knowing, seeing or handling it ("כדי שידעו …", "כדי שהצוות יראה …") is cut to the end of its clause. A reply that opens with one loses it up to its comma. It is never cut when what goes holds a ticket number or a link, or would leave fewer than two words.
- "כדי שנוכל" becomes "כדי שאוכל"; "רשמתי / ציינתי / כתבתי / השארתי … לצוות" becomes "… במערכת"; "נשלח לך עדכון / הודעה" becomes "יישלח / תישלח לך …".
- **Why code:** the sentence is already in the prompt, and add_request_detail's text already says "say what you added, not who will see it". One more sentence would be a rule on top. The replay changes 19 of 1,342 replies, each one of these forms. A new form joins the list with a gate case, as a slang word does.
- **voice v2 (8 Nov, evening, from the owner's own test):** two more forms.
  - A clause that puts the matter "אצל הצוות" is cut: ", אבל זה כרגע אצל הצוות שמטפל בזה", "ונמצאות אצל הצוות", "ואצל הצוות". This is the form of the owner's 29 Oct chat that started the rule.
  - "קריאה למחלקת הניקיון" becomes "קריאה" (notify_team: "Never which department").
  - A cut that would leave under three words of its sentence, or end on a lead-in ("מה שבטוח."), is not made. A sentence that is nothing but the team ("היא אצל צוות החשמל.") stays too.
  - The replay changes 10 more replies, each one of these forms.
- **voice v5 (8 Dec, #144; LIVE since 9 Dec 09:23:37 UTC, the owner: "ok put live"; `scripts/n8n_whatsapp_voice5.py`):** two more forms.
  - The clause cut knows "ככה ש", "כך ש" and "בשביל ש" beside "כדי ש" / "על מנת ש", with the same subjects: "…, ככה שהצוות יראה שהשירותים שם עדיין לא נוקו" goes. "כך שתוכל" (him) stays, and "לכך ש" is a word.
  - " כהערה (פנימית) (לצוות|למשרד)" after a recording verb goes: "רשמתי את זה אצלנו כהערה פנימית לצוות, במקום ..." -> "רשמתי את זה אצלנו, במקום ...". "השארתי הערה לצוות" keeps v1's "... במערכת".
  - The replay changes exactly #144's two replies of 1,884.
- **voice v6 (13 Dec, execution 255274; LIVE since 13 Dec 08:33:12 UTC, the owner: "ok push it live"; `scripts/n8n_whatsapp_voice6.py`):** a ticket "waiting for them".
  - A waiting verb (מחכה, ממתינה, ממתין, מחכים, ממתינים, מחכות, ממתינות, with ו or ש before it) then "ש" and a third person handling it becomes the status: "ומחכה שיטפלו בה" -> "ומחכה לטיפול" (also שיטפל, שיתחילו לטפל, שיתייחסו, with בה/בו/בזה/בהם/בהן/אליה/אליו/לזה); "ממתינה שיבדקו אותה" -> "ממתינה לבדיקה". A noun after the handling verb stays ("לטיפול בתקלה"); a noun after "שיבדקו את" is left as it is, so nothing reads "לבדיקה את".
  - The cause: get_request_status answered only "open"; the model's retry wrote "ומחכה שיטפלו בה" although the prompt already rules it out. Every bot reply since August has the shape once, this one.
  - The replay changes exactly 255274's reply of 1,975.
- **A ticket never opens without a yes because of the order, not a guard (8 Dec):** since no. 2 (7 Dec) the details come first and the yes is its own question naming the building and flat, so #149's fold ("לפתוח קריאה ... ובאיזו דירה אתה גר?") has nothing to fold. #149's replay is `sandbox_drive.py --run slips` (passed 8 Dec), and the watch still flags a ticket opened with no yes.

**A request for a manager is never "recorded" to the tenant (8 Nov, later, Send's manager v1, code only).** The note a manager request gets is quiet, and the prompt says so: "על הרישום הזה אתה לא מספר לו, גם לא אחר כך כשהוא שואל מתי יחזרו אליו". In the tester's fifth run (C9.4, 164822) the truth check sent the first draft back, and the retry wrote "וגם הבקשה שלך לדבר עם מנהל רשומה", from C9.1's notify_team. The same claim went out on 29 Oct and in the 5 Nov run's C9.4. So Send cuts it.
- **What counts:** a request to speak with a manager, a person or the management ("לדבר עם מנהל", "הבקשה שלך למנהל"), and a recording or passing word ("רשומה", "נרשמה", "רשמתי", "העברתי", "עדכנתי", "התקבלה" …), within five words of each other in one clause. "אני מבין שאתה רוצה לדבר עם מנהל" alone is untouched.
- **What goes, smallest first:** from the joining word ("וגם", "ובנוסף", "והבקשה", or the recording verb itself); else the clause with the comma before it; else, when the sentence opens with it, the clause and its comma, with an "אבל" after it; else the whole sentence.
- **What never goes:** a ticket number or a link. A cut that would leave a lead-in alone ("מה שבטוח.") takes the sentence instead.
- The replay changes 6 replies, each one of these claims, including two 5 Oct "עדכנתי את הצוות שאתה רוצה לדבר עם נציג אנושי". The phone agent's same slip was left then (chatbot first) and closed on 10 Nov in its prompt and notify_team; a call has no Send, so there the text is the whole guard.
- **manager v2 (8 Nov, night, from the C5/C9 retest):** the first draft for "ומתי המנהל יחזור אליי?" said "וגם רשמתי במערכת את הבקשה שלך", with no "manager" in it. The truth check caught it, but a retry or the passive would not have been caught.
  - When the tenant's own words this turn name a manager or a person, "הבקשה / הפנייה (שלך)", "בקשתך" and "פנייתך" count as the request.
  - Never "בבקשה", and never a request for something named ("הבקשה שלך להוראת קבע"). One "to the team" still counts.
  - The joining word is the first within four words of the claim, so "וגם רשמתי …" goes from "וגם". A lone "אבל" before it goes with it, from its comma.
  - The replay changes 9 old drafts, all under the representative tap.

**"A professional will be sent" is a promise (10 Nov, later, Send's promise v7).** "נשלח / ישלחו" takes "איש מקצוע / בעל מקצוע" beside "מישהו / טכנאי" (the tester's seventh run, C3.3: "נשלח איש מקצוע מטעמנו לבדוק ולטפל בזה" on a main-pipe ticket). The leak rule's "בעל מקצוע מטעמך", with no "נשלח" before it, stays, and so does the cleaning facts' "נשלח מחליף".

**"For when" is asking when, not promising (8 Nov, Send's promise v5).** promise v4 lets "יחזרו אליך" through after "מתי", since asking when promises nothing; "למתי" is the same question. Without it, the tester's C9.4 lost its honest "תאריך או שעה מדויקת למתי יחזרו אליך אין לי", and "מה שכן, …" went out alone.

**A status lookup by number says how many are open (8 Nov, debt-tools v150, `open_total`).** It still lists the three newest of the sender's tickets, and returns `open_total` with a note to give that number whenever more are open than listed. It reads 50 a side to count them. In the fourth run, "three open" was said twice while 17 and then 20 were open. Asked about one kind (the lift), it counts that kind, and the note says "of the kind asked about" (debt-tools v151); "in all" is only for a lookup with no kind, or one whose kind matched nothing.

**A limit is the bot's, not the tenant's (6 Nov, both channels).** In a danger or gas follow-up the bot says what it did, never what it cannot give. The prompt says it with its own idiom, "הכלל הזה הוא בשבילך, לא בשבילו", not with a quoted forbidden phrase.

**A tester's run comes from one number, so the bot sees one tenant.** What one conversation sets carries into the next: the name, the feminine, an emergency. `grok-tenant-tester.md` orders the conversations around it. Judge a carried state as correct, not as a slip.
- **Before a full run, that number's open test tickets in Bar Kochba 23 are set to `cancelled` in our system** (never `resolved`, which queues the closed-ticket message; never in OXS). Status answers then list only the run's own tickets, as a real tenant's would. Done on 5 Nov (33) and 8 Nov (21), both with 0 notices queued.

**A standing order is recorded and emailed to collections (the client, 4 Nov review; Yariv's change 3; live on WhatsApp 5 Nov, epoch 96, debt-tools v148).**
- **Why email:** OXS's API has one-time payments only, so nothing of ours can set one up. Homies want the request by email, not in another system to watch.
- **The bot:** one tool, `request_standing_order`, the moment a tenant asks for one, asks whether they can pay by one, or says yes. It replaces the link, the ticket and the note.
  - It says it recorded the request, with its number, and asks for no card or bank details. Since Yariv's 9 Nov review (epoch 100) it adds that someone from collections will phone; never when, never how it is set up.
  - A number on file is asked nothing. A number not on file is asked once for its full name, building and flat. The building gets open_request's answers. (Once "Every tenant is asked who he is" is live, that one question comes first, before the payment link.)
- **The record:** one open request per number, with the phone agent's marker (`oxs_ref` `standing_order`, type `other`). A second ask gets the same number and no second email. It is never mirrored into OXS.
- **The email:** debt-tools posts to the n8n workflow "Homies — Standing order email" (`scripts/n8n_standing_order_email.py`), which sends it through Brevo, Chatwoot's relay. Supabase can't reach the mail ports, but n8n can.
  - The address is `COLLECTIONS_EMAIL` in `.env`, written into the node at `--apply`. **Since 9 Nov it is Homies' own collections address, the one Yariv gave in his review (it was our team inbox before).** A test chat that asks for a standing order reaches them.
  - The sender is Brevo's verified `testclix46@gmail.com`, until Homies have their own.
- **The number is noted in the tenant's chat (LIVE since 8 Dec 11:33 UTC; Homies on #172: "מספר פניה, מה זה המספר הזה? סתם?").** The team saw Michael's number and could not find it: not in OXS, only in the email, and since 19 Nov (sonote v1) a recorded standing order makes no team note. So after the email went, a WhatsApp request leaves one private note in the tenant's chat: "נרשמה בקשה להוראת קבע, מספר …", that it is not opened in OXS, and that it was emailed to collections (the address) with his details.
  - The chat is found by his number: Chatwoot's contact search with the exact phone, then his newest unresolved chat in the WhatsApp inbox (else his newest there). The admin token reads, the bot token writes.
  - No mention, so nobody is paged; a private note is no reply, so Sort and the claim ignore it. A voice request, a number Chatwoot does not know, or a Chatwoot error (three tries) leaves no note; a failed email stops the run before it.
  - `--prove` runs it on a temporary copy against the sandbox account, with the email node a pass-through. `--test` still sends a real email to collections.
- **If OXS's API can start one** (the owner asked them on 5 Nov), this becomes the fallback, not the route.
  - **Rev 1.9 of the spec (read 15 Nov) still has no way to start one.** Standing orders appear only under `DELETE /apartments/:apartmentId/payers/:payerId` (tenants module, `full` key).
    - That call records that a payer left, and it cancels their credit-card and bank standing orders for the flat. The API cannot restore them.
    - We hold no tenants key. Never call that endpoint.
  - **The same module can add a tenant (rev 1.11, read 1 Dec, the owner: "so the bot cant add a new user in a building?"):** `POST /apartments/:apartmentId/payers`, full key.
    - It takes firstName and mobilePhone (required), lastName, email, payerType (required: 1 renter, 2 owner, 3 contact person), notes and enteredOnDate.
    - The same mobile on the same flat is refused with 409, and nothing is created.
    - The bot cannot do it today: we hold only the general, debts and requests keys, and tenants were never part of what Homies OK'd us to write to OXS (service calls only). It needs a tenants key with full access, made in OXS, and Yariv's go. Until then, a new tenant's details go to staff as a note (the new-buildings line, in the sandbox).
    - **Checked against OXS on 1 Dec:** `GET /apartments/:id/payers` on a test-building flat returned 403 "This API key is not scoped to this module" for all three keys. Each key is bound to one module (spec §2), so a tenants key is a new key: OXS Company Settings → מפתחות API, module tenants, access full.
- **On the phone (8 Nov, after the chatbot, the owner's order; live: debt-tools v149, the incoming agent `10ae859a`):**
  - **The incoming agent** has its own `request_standing_order` (`vapi_tools.py`, INTAKE_TOOLS), and the prompt says it is the whole answer: no payment ticket, no note. debt-tools' `standingOrderByCall` finds a tenant on file by the call's own number and asks nothing; otherwise the name, a number to reach them and the building, the way open_request asks (ticketGate, always on here).
  - **One open request per tenant on file, or per the call's own number.** A number typed on the call finds nothing: anyone can say anyone's number, and "already recorded" would tell them about someone else's request.
  - **The debt agent's** existing path (it rang a tenant it knows) is emailed too, with the number it rang. Its Vapi tool is unchanged.
  - **check_tools.py's probes never email** (`isProbeCall`): its ids start with `probe-`, and a run would otherwise write to collections once `COLLECTIONS_EMAIL` is theirs.

**Sandbox work never touches production (26 Oct, the owner: "make sure the prod is not being affected the sandbox is independent").**
- Feature 19 has its own Chatwoot account, its own n8n workflows and its own backend function (`debt-tools-sandbox`).
  - **Built 26 Oct:** Chatwoot account 3; n8n copies of the bot, the handover and the debt-tools router; function v2. Ids and how-tos are in `feature.md` "As built".
- It writes no Supabase rows, makes no OXS calls that create anything, and makes no Meta calls.
  - Its fake ticket numbers are `999-9000NN-YY`: the live reference shape, so the bot's guards accept them, with a serial no real ticket has.
- A before/after fingerprint of the live system proves each round: `python scripts/sandbox_fingerprint.py --compare local/sandbox/before.json`.
- **The sandbox copies are generated, never edited by hand.** After a live change, re-run `scripts/n8n_sandbox.py --apply --section6` and `scripts/sandbox_function.py --apply`.
- **The bot handles the matter itself; the team gets a note, not the matter** (the owner, 27 Oct: *"we should handle everything in our own we dont rely on anyone but we do keep a note for the team if ever there is such a conflict like this"*).
  - The committee fee (balance, paying, the link, what it covers) is the bot's.
  - A manager request: find out what it is, handle it, and leave the team a note because a manager was asked for, while the same message carries on.
  - It is in the sandbox (section 6 C) and goes live with section 6.
  - **"You can't help me" is never a way out** (the owner, 27 Oct, on the next chat: *"it should fix everything for himself"*). The bot says what it can do with the matter and asks what is going on. Only the matter, once known, decides what is beyond the bot, never the tenant's word about it. Don't write a sentence that sends a matter to the team on the tenant's say-so. Section C's "רק מה שבאמת מעבר לך נשאר אצל הצוות, ואז אתה אומר לו שהצוות יודע" was one, and it is gone.
  - **The owner's manager protocol (27 Oct, evening) supersedes the lines below where they differ:** *"we dont concede we say the management is being informed but i would need your details and concerns so that we can resolve [it] faster ... the behavior and attitude is really important"*.
    - On the first request, management is told (a real note) and the bot asks for the details and the concern.
    - **Since 29 Oct, 17:45 UTC the note is quiet** (the owner: no "the manager is on the review", see "One voice" below). The tenant hears that Michael cares and is doing all he can, never that management knows.
    - It never gatekeeps, concedes or argues.
    - The matter goes to the team afterwards, under its own reason, since "Hand to a person" drops a repeated reason.
    - **The bot cannot tell a dropped note from a posted one** (seen live 29 Oct, 20:18-20:20 UTC). `notify_team` answers `ok: true` before "Hand to a person" decides. Twice the bot told the owner "הוספתי את העדכון הזה לקריאה" while both notes were skipped as a repeated `other`, and a note never touches a ticket: 255-1365-26 was unchanged and the photo it "added" is on no ticket.
    - **Since 20:56 UTC that day, something new about an open ticket goes on the ticket** (`add_request_detail`, epoch 90). It is never a note. On WhatsApp the function takes only the sender's own open ticket, and the bot may say only what the tool answered (a photo only with `photos_attached`).
    - **A bracket note states only what the code guarantees.** The photo note said the photo was on the open ticket, the code never did that for an older ticket, and the bot said it to the owner word for word. When the bot claims an act, read what its notes and tool texts tell it before the prompt.
    - After a staff-only matter it asks what the team will need.
    - This reverses the 18 Oct "no note without the matter" for manager requests only.
    - **Declined from the protocol he pasted with it:** fake concession, "for the manager's screen" data asks, and the bot's answer dressed up as "an automated background check". They mislead tenants and break the honesty rule.
  - **The manager flow is friendly and accommodating** (the owner, 27 Oct). A wish for a manager is fair, and the bot meets it warmly: it never argues back ("אני דווקא יכול", "תתפלא"), never defends its question, never guards the door. Its one note line says what it noted, never what will follow: no "a manager will get back to you", no "until then". The bot does not know what happens next, and saying it makes the bot a stand-in again.
  - **Any change to the manager flow is proven on Gemini, not by a Claude-played pass:** `sandbox_drive.py --run manager_retest,manager_doubt` (about $0.30, on the owner's go). Each reply is checked against the line it answers: no note claimed before the topic, no hand-off or "anything else" after it. Since 28 Oct, also: every manager reply ends on its question (`ENDS_Q`), no borrowed reason (`THEIRS`), and two matters noted once the topic is told (`handover_reasons`).
  - **The tool descriptions are part of the prompt, and here they won.** On the retest, notify_team's own text ("call it only for what is really past you", "afterwards: … what you can still do for them now") decided the hand-off, not the prompt. So a behaviour change goes into every text the model reads: the prompt, the tool descriptions and the injected context. In the sandbox that is `NOTE_EDITS`. A live promotion of section 6 C must carry them too.
  - **Warm and accommodating, never a claim of capability** (the owner, 28 Oct: *"make it friendly, accommodating and warm not too stiff and rude like i can fix it or like i can sort it out right here tell me what happened … the best of customer services oriented as possible"*).
    - After a word of care, the reason for asking comes before the question. It is the owner's own protocol's: so we can help as quickly as possible. It holds on the insisting turn too.
    - Never "I can sort it out myself / right here": announcing it breaks the 18 Oct "lowkey" (fix it quietly).
    - Never management's reason ("ככה הם יוכלו לטפל בזה"), and never a relay ("כדי שאוכל להעביר לצוות את התמונה המלאה").
    - "You can't help me" gets willingness ("still want to try to help"), not capability. `STIFF` in `sandbox_drive.py` counts the claims.
- **How a prompt fault is fixed: the sentence that caused it changes, and nothing goes on top of it** (the owner, 28 Oct: *"we dont want multiple fixes overlapping each other rules we need some harmony so that we dont have a prompt paralysis and rules conflicts"*).
  - **One cause at a time.** Each fix is tested on Gemini with only the scenarios it touches. Measure the prompt and the tool descriptions before and after: a fix may not make them longer than it must.
  - **Read the run's executions before forming a theory:** tool inputs and outputs, and the draft before Send. The lift ticket did carry the flat; only the reply left it out.
  - **A rule is said once, where the model reads it at that moment.** The tool says when to call and what to note; the prompt says what to tell the tenant. An English copy in the tool and a Hebrew one in the prompt drift apart.
  - **A forbidden phrase is not quoted.** "בלי "בינתיים"", "לא שהיא כבר מטפלת" and "never "in the meantime"" were all said back. Say what the bot does instead. A "not X until Y" also asserts Y: "not a stop until a manager arrives" told the model a manager is coming.
  - **An instruction's order becomes the reply's order.** "Ask, then say why" ended 5 of 13 manager replies on the reason. Write the question last.
  - **A purpose given for one step gets borrowed for another.** The second note's "so management has the full picture" became the bot's reason for asking the tenant. Give the step without a quotable why, and put it where it happens: once the purpose was gone, the call that sat after "a topic is not yet what they need" was skipped, until the rule put the note first.
  - **A general rule beats a softer specific one.** The lift line said "גם כשהוא שואל שוב", and on a second "when" the reply still followed the general "not the same reason twice" and dropped the lift company (9 Nov, blind run, Yariv's 2.4). The specific line has to name what stays and how it sits beside the general rule: "חברת המעליות נשארת בתשובה, לצד מה שאתה עושה עכשיו".
  - **An exception named by who opens the door to its whole class.** Epoch 100 hung "חוץ מחברת המעליות ומצוות הגבייה" on the one-voice sentence. The next run had "הערה דחופה לצוות" twice, "לעדכן את הצוות", "אנשים מהצוות של הומי'ז" and "התקלה נמסרה לטיפול", at steps that named nobody in the two runs before it (10 Nov). Name the exception by the matter, the way "בגז זה אחרת" does, and let the actor appear only in that matter's own line.
  - **Two peers in the facts get read out as an either/or.** The committee bullet listed "the committee's people go to the team" and "the fee is yours" side by side, and the bot told a tenant both. The main case comes first; the exception follows it, as an exception.
  - **A clause can make the team the subject of an action.** "קריאת שירות בדחיפות חירום והצוות יודע, מיד" was read as the team acting at once ("והם קיבלו את הדיווח מיד", "ועל זה עכשיו"). The bot is the subject of what the bot does.
  - **A list of example words loses its cases.** The paragraph described the opening word case by case, then quoted "בשמחה", "כמובן", "אוי, לא נעים" in one row, and the first was said on a fault (5 Nov, 155838). Put each example inside its own case (epoch 94), as with "אוקיי" before it.
  - **A tool answer the bot is not told about is narrated as the usual act.** `duplicate: true` came back and the reply still said "פתחתי קריאה". The answer itself says what happened, in fields that cannot read as the act (`already_open: true, opened_now: false`; v145, WhatsApp only).
  - **"בדחיפות" in a fact came back as a promise of speed.** The lift line's "ולוחצים עליהם לטפל בה בדחיפות" gave every lift ticket "כמה שיותר מהר", and the sixth run's main pipe borrowed it (10 Nov, epoch 102). A fact says what is done, not how fast: how fast is the one thing the bot cannot know.
  - **"חירום" in the prompt came back as an emergency service alerted.** "עדכנתי מיד בדחיפות חירום" (155798). The prompt says "דחופה" (epoch 93), and the tools define "a person in danger" themselves.
  - **Stop at noise.** After the systematic cause is gone, a slip in 1 run of 6 is not answered with more text. Record it and let the checks keep counting.
  - **Moving a step moves what follows it.** When the second note moved to the topic turn, the tool's "what the resident hears afterwards" came with it. Its branch for a matter past the bot ("the details the team will need") then handed the committee fee back once ("כדי שידעו איך להמשיך מכאן", 28 Oct). After moving a tool call, read the tool's own "afterwards" text for the new place.
  - **Run the whole set after a round of fixes.** Each fix passed its own scenarios, and the full run still found the side effect above.
- **One reply per burst: the bot checks for a newer message again right before sending** (27 Oct, from the owner's sandbox chat; sandbox now, live on go).
  - Exceptions: a bare hello does not count, and a failed check sends.
  - **When it goes live,** "Log reply" must move behind the check too, or a dropped draft is logged as said.
- **Don't overtest** (the owner, 28 Oct: *"i mean the costing for the testing dont overtest"*, the fourth time since 22 Sep). That day's nine Gemini runs cost about $3.30 under one "fix it" and left the live bot's wallet under its $2 line.
  - Check each fix with Claude, which costs nothing. Spend only at the end of a batch of changes: one Gemini run, the price first and the owner's go every time.
  - The run covers only what the batch touched (`--run a,b`, $0.04-0.22 a scenario).
  - `--run all` ($1.13) only when the owner asks, or right before a live promotion. Never re-run to chase a one-off slip.
  - For tone, the owner's own short sandbox chat is the real check, and it costs cents.
  - **When the owner names a ceiling, a watchdog holds the run under it** (29 Oct: *"make sure we dont overbudget like is it possible to test 1$"*). The run starts once. Its spend is read from the key's usage every 10 s, and the run is killed at 85% of the ceiling, because the counter lags. That run was the two manager chats: $0.31 against $1.
  - **The $2 line can be dropped for one run, on the owner's word only** (29 Oct: *"can we remove the 2usd limit"*). Use `sandbox_drive.py --keep 0`; the default stays $2. The key's own cap in OpenRouter still bounds the run. The wallet's money is reachable only up to that cap, and only the owner can raise it.
  - **The free first test is a blind Claude player.** Give it only the rebuilt prompt and tool texts (`sbx_candidate.py`), the owner's exact lines and the tool answers, never what is being checked. Then put its replies through the driver's checks offline. On 28 Oct this cleared the warm wording in both manager chats for nothing. It proves the wording and the logic; Gemini's own voice still needs its one run.
  - What a run costs is mostly the prompt: 71% of the 09:52 run was the same ~14k-token instructions resent on every call. Gemini bills those at a tenth when they come from the cache, and through n8n they mostly do not (about 15% saved). Why is not known yet.
- **The sandbox driver refuses to run when OpenRouter is low** (28 Oct). The sandbox and the live bot spend from one key. `sandbox_drive.py` exits when a run (about $0.15 a scenario) could leave the wallet or the key's cap under `check_openrouter.py`'s $2 LOW line. Below that line the live agent's big turns get refused. A day of runs took the wallet to $1.57 before this guard existed.
  - **Since 20 Nov, 07:49 UTC the bot (live and sandbox) and debt-tools' payment-link line run on the owner's new key, `sk-or-v1-3bf...163`** (`OPENROUTER_API_KEY`, the only OpenRouter key in `.env`; n8n credential `UXxk6HWGqt7Onw0s`). It is on the same account the key ending 3f9 used ($60 bought). The 3f9 key and every older one answer 401 "User not found". The key ending 427 stays abandoned (the owner, 25 Sep). Switch keys only with `scripts/n8n_openrouter_key.py <ENV_VAR> --apply`, then rebuild the sandbox. The script creates a new credential, because n8n has no credential PATCH.
  - **`Forbidden - perhaps check your credentials?` (403) in the OpenRouter node means the key's cap is reached,** not a bad credential (29 Oct, 13:26 UTC: "$0.00 of it not yet spent" with $0.45 still in the wallet). The bot then goes through "Could not answer", and the tenant sees no reply. The cap is per key, so the sandbox and the live bot stop together.
  - **The wallet is shared with other keys on the account.** When it falls while this key's usage (`/api/v1/key`) holds still and n8n ran no bot turn, another key spent it, not the bot or the sandbox. On 28 Oct that was $0.90 in 34 minutes, then $0.10 in the next half hour and nothing for 90 minutes, so its pace gives no forecast. Only the owner can see which key, on OpenRouter's activity page.
- **The live WhatsApp bot is the sandbox's version since 29 Oct, 15:27 UTC (epoch 85)**, put there by `scripts/n8n_whatsapp_section6.py`. Since 17:45 UTC it also has one voice (`n8n_whatsapp_ionly.py`, epoch 86), which the sandbox copy does not have yet: `ionly()` applies there once the fold is done. That patcher runs `n8n_sandbox_section6.section6(live, supabase_cred, burst=False)`: D (one reply per burst) stays sandbox-only until it has a live version. `n8n_sandbox_section6.py` is therefore the source of the live texts until TOOLS and the builder are folded. Until then every older patcher refuses at `check_memory_epoch(tools=...)`, on purpose.
- **The balance recognises the WhatsApp sender in the live function since v134 (29 Oct)**: the number the message came from, on file for one resident, is that resident, and a name in Latin letters is matched by consonants (`debt-tools/names.ts`). The sandbox function no longer patches it: it runs the live index.ts as is.
- **Money is answered from the system; the record is the bot's evidence** (the owner, 29 Oct: *"when its about money base everything in the system since that is your evidence"*; sandbox now, live on go).
  - A question about a charge ("why am I charged", "too much", "it's wrong") gets what get_balance returns: which months, how much each, the total. A disputed charge is not a team matter.
  - **A claimed payment, double charge or refund is the bot's to check, because the bot is Homies' team** (the owner, 29 Oct: *"i repeat this again WE ARE THE TEAM"*). It confirms what the tenant says (how much, when, how) and says what the system shows about that payment. Then it asks for a screenshot or the payment confirmation, "so I can verify it in our system" (since 29 Oct, 17:45 UTC; it was "so we can"). Since 19:13 UTC (epoch 87) any amount is told as what is recorded in our system ("לפי מה שרשום אצלנו במערכת"). The note to collections is a quiet record, with what the tenant said. Nothing is promised, and no reply says the team will check, handle or fix it.
  - **What he WROTE and what the tenant GOT can differ, and he remembers only the first (30 Dec, chat 341).** Send cuts sentences after the reply is logged, so his memory and Supabase `messages` hold the uncut text and Chatwoot holds the sent one. "When should they call you to arrange it?" went out as "when is most convenient?", and the next turn was two people talking about different things. Compare `messages` with Chatwoot to see every cut; a cut that leaves half a question changes its meaning.
  - **n8n's window memory lives one hour (31 Dec, chats 343 and 345):** a buffer untouched for 60 minutes is deleted, whatever MEMORY_TURNS says, and he asks again for what he was told. The chat itself is still in Supabase `messages`. The fix, in the test version: `n8n_whatsapp_recap.py` hands him those rows when a Chat Memory Manager in `load` mode finds the memory empty (`messagesCount` 0); not live yet on 31 Dec. Chat 347 is the case to show: the same person 22 hours later, asked everything again (10:17 UTC).
  - **Homies' wish of 30 Dec replaces the next line for what goes to the team (LIVE 30 Dec, 16:30 UTC, epoch 127, `n8n_whatsapp_toteam.py`):** say it was passed to the team, who will get back to them, never when; promise nothing but service calls; never agree to a time. Send's team v1 lets those words through only with a hand-over behind them.
  - **Two free proofs worth repeating (30 Dec):** every real reply replayed WITH its context (what they wrote, the rows before, whether a note was made) finds what the gate's replay cannot, because that one has no note and no rows (but not a sentence nobody had written yet: a new rule brings new sentences, and the first real-AI chat found a cut that 874 old replies could not); and a temporary n8n workflow whose Code nodes carry the real nodes' names runs a new expression inside n8n with no AI call.
  - **One voice: Michael speaks only for himself, since 29 Oct, 17:45 UTC (epoch 86, `n8n_whatsapp_ionly.py`).** It supersedes the "we" below. The owner, after a live chat that got "…ונמצאות אצל הצוות" and "העברתי … לצוות, כדי שיבדקו": *"there is no the team only the agent. so its like making a promise ... it should be i and i only. im trying my best to help you, im trying to check our system, please send a screenshot so that i can verify it through our system"*.
    - He says what he checks, what he sees in our system, what he opened or recorded, and what he needs so he can verify it. No team, manager or management checks, handles, knows or gets back in a reply, and nothing is passed on.
    - A note is a quiet record in the system. After a request only a person can finish, he says he recorded it and asks what it still lacks.
    - **"Passed it to collections" only for a real hand-over (8 Dec, Send's recorded v2, `n8n_whatsapp_passon.py`).** recorded v1 let any reply with the word גבייה say it was passed on, which is every collections slip (243316: a committee member's request, "והעברתי אותה לנציג מצוות הגבייה שיטפל בזה"). Now only a note for a quote, a bank transfer or a payment (the cheques hand-over) this turn, or a quote, a bank transfer or cheques in the last messages, keeps it; a clause about the team hanging on the cut (", והם יבדקו…") goes with it. The approved lines stay whole: the bank transfer's and the cheques' "העברתי אותך לנציג מצוות הגבייה ש…יכתוב/ישלח לך כאן", the quote's call-back, the standing order's "someone from collections will phone you" (promise v9's SO, which the watch now applies too: 243083 was flagged in error).
    - **What he records is a request, never the tenant (3 Dec, #140; LIVE 3 Dec 17:55 UTC, epoch 121: `n8n_whatsapp_recorded.py`).** The prompt said such a matter is recorded "במערכת", and the facts list put moving in under "מה שנרשם במערכת". For a move that read as the tenant entered into the system: Michael said management "מעדכנת את הפרטים במערכת", asked for details "כדי שאוכל להכניס אותך", and a staff member found nothing had been updated. Homies: he says he recorded the details, never that he or anyone updates the system. So those three places say "כבקשה" / "עליו בקשה", and nothing was added. **A quote's sentence is copied into a neighbour:** in the owner's sandbox try (#129) a move got the quote's "רשמתי ... והעברתי אותה לצוות ההנהלה" word for word, and the moves bullet was the one place a quote stood beside moving in; quotes left it (they keep their own bullet). An owner's exception sentence stays alone in its own line. **A question gets a reason, and the model invents one when none is given:** 8 sandbox tries on that version asked for the flat "כדי שאוכל לעדכן את הפרטים" 3 times. Giving him the true reason ("כדי שתהיה שלמה") made it worse, 5 of 8: a prompt that invites a reason gets more reasons, and Gemini fills them with what it believes. So past three wording tries, this rule goes to code, like allclear and Send's voice. **In code since 3 Dec night: Send's recorded v1 (LIVE 17:55 UTC, epoch 121).** Send takes out the clause in which Michael, "we" or "they" update, enter or register the tenant or their details, and "(ו)העברתי אותה לצוות ההנהלה" with what hangs on it; a sentence left with under two words, or only a lead-in, goes whole, and a reply that would be left empty goes as written. It never touches the bank-transfer or quote hand-overs, "כדי לעדכן" said as what the details are for (the new-buildings line), "כדי שאוכל לבדוק", "מעדכן אותך ש…" (letting them know), a ticket, a link or our line. **Why Send and not a send-back:** Mend sends the first draft back whenever its truth checks passed and the retry failed anything, so "Reply usable?" alone could still let the slip out; Send sees every reply, with no second model call. **Cut the clause, with its subject:** "והצוות שלנו יעדכן" goes from the comma, an emoji ends a clause, and ", אבל" goes with what follows it, so "I can't promise when" stays. Nothing of ours writes a tenant into OXS (no tenants key). "במערכת" stays where he really reads the system: a balance, a ticket, a tenant on file. **The incoming phone agent has the same word since 4 Dec, 10:28:54 UTC** (`docs/assistant/demo-inbound.md`, "4 Dec"; one sentence, "אתה רושם כבקשה"). It has no Send step to cut a slip, so the first real call that records a move is the proof.
    - **The new-buildings line (1 Dec; LIVE 3 Dec 17:52 UTC, epoch 120) follows it:** it says what the details are for ("כדי לעדכן את הפרטים שלו במערכת", the app link, the parking) without Michael doing it; Homies' sample had "ואני אדאג לעדכן". Its anchor is the facts bullet's body, so it and the recorded change go live in either order.
    - An upset tenant gets sorrow for what they are going through ("sorry to hear it", not an apology for the wait), then what he is doing for them.
    - Asked if he is a bot, he answers honestly and offers no hand-over. A wish for a person is the manager protocol, recorded quietly.
    - `clerk` lets "כדי שאוכל לאמת / לבדוק" through, since the owner asked for exactly that. `--watch` flags "someone other than Michael".
    - The identity stays "מיכאל מצוות השירות של הומי'ז" (5 Oct).
  - **"We" is the bot's voice everywhere, not only for money** (29 Oct, the owner's 14:24 chat; superseded by "One voice" above): no text tells it that "the team knows", what will help "them", or that it "will be handled". A note makes it "with us", and the reassurance is what is true now (a ticket opened, it is with us), also for "where is the manager?". The 5-minute test is `paid_link` + `manager_doubt` run as two processes in parallel, after one fresh push.
  - Noted at the bare claim, the details given next never reached the team (blind check, 29 Oct). Left on notify_team's "past your threshold" list, the claim was handed to "the team" (the owner's 12:51 chat).
  - Three texts had made a dispute the team's: the facts' staff-only list ("השגות על חיוב"), get_balance's last line and notify_team's threshold list. All three changed together (F in `n8n_sandbox_section6.py`), and `sandbox_drive.py --run money` checks it. It went into the sandbox on 29 Oct at 12:36 UTC. The second version, after the owner's "WE ARE THE TEAM", went in at 13:18 UTC (round 50), after three blind Claude checks. It is not yet proven on Gemini.
- **No claim that the team is acting** (28 Oct; sandbox now, live on go).
  - `CLAIM_EDITS` change two live sentences: the facts line "הצוות רואה את זה ומטפל" is gone, and the emergency sentence has the bot as its subject.
  - A live promotion carries them through the gate. The emergency sentence is the client's 16 Sep rule; only its subject changed.
- **The sandbox personas are real people.** Ido's and Yariv's real calls to the live line show up in the fingerprint as a NOTE, not a change: the sandbox can only ever leave WhatsApp-channel rows, so only those count.
- **A recognised tenant's ticket names the place; it does not ask to confirm it** (the owner, 27 Oct, for section 6). The reply says "פתחתי קריאה על … ב<בניין>, ורשמתי אותה על דירה <n>": the flat the ticket is filed on, named apart from where the fault is. Asked only for "where", the AI gave a lift ticket the building alone (28 Oct). It is in the sandbox's WHO_RULE and goes live with the rest of section 6.
- **To ask "does live do this?" in the sandbox,** push the faithful copy (`n8n_sandbox.py --apply --fresh-memory`, without `--section6`) and run the `leak_*` scenarios, then push `--section6` back. 27 Oct: that showed the reasoning leak was a rare slip, not live behaviour. Every scenario fails a reply carrying the AI's reasoning (`LEAK`).
- **A sandbox persona's memory is its phone's, across conversations.** One bad reply is carried into every later test as that persona: 27 Oct, Ido's first leaked reply made all his later ones leak. Run the driver with `--fresh` (28 Oct): it pushes a new memory round before the run and before any scenario whose persona already spoke, so each scenario starts clean. Then read every reply: on 28 Oct 3 of the 8 passes by the checks still held words the owner's rules forbid.
- **A sandbox test outside office hours (Sun-Thu 09:00-17:00 Israel time) shows the handover labels but no team note.** "Hand to a person" holds the note for the live morning ticker, which only reads account 2, so in the sandbox it never posts.
- **"The sandbox is not working" was the page, not the bot** (27 Oct). The bot had answered every hello in 2 s, but the chat page stopped for good on its first bad check, and the owner's line to the server was losing packets. The page now keeps checking, waits for a conversation instead of dropping what was typed, and says what it waits for (`check_sandbox_chat.py`). **Next time, find which side failed first:** the sandbox bot's n8n runs, then `local/sandbox/chat.err.log` and a ping to the server.
- **Auto-assignment stays OFF in the sandbox, as on live** (inbox 3, teams 5-8; 27 Oct). With it on, Chatwoot gives a new chat to whoever is online, Sort reads that as a human takeover, and the bot goes quiet. `chatwoot_sandbox.py` sets it off on every run, and finds the sandbox account by `SANDBOX_CW_ACCOUNT_ID`; looking it up by name made a duplicate once.
- A change reaches production only by its own promotion, on the owner's go.
- **Never run `scripts/supabase_functions.py` for anything but the live function.**
  - It pushes and deletes **project-wide** Supabase secrets on every run: a plain `--apply` deletes `OXS_KEY_REQUESTS` and `OXS_MIRROR_PHONES`, which switches off the live OXS mirror.
  - `--code-only` (the pipeline's mode, feature 22) uploads the code and touches no secret.
  - Any other function, the sandbox included, deploys with files only (`scripts/sandbox_function.py`).
- The sandbox shares the live OpenRouter credential (the owner, 26 Oct: *"lets use the openrouter we have rn"*). Its spend comes from the live wallet, so every sandbox run that calls the model needs the owner's go, with the price first.

**Yariv's alignment document is the basis for the work from 26 Oct** (`docs/discovery/yariv-alignment-2026-10.md`, accepted by him per the owner). Its test for every decision: does it cut Homies' load and workstations, or add load?
- It asks for:
  - no representative button on WhatsApp (the bot is the representative; transfer only in an extreme emergency);
  - no asking again for what the company's data already knows reliably;
  - the call-centre order on voice (details, then the matter);
  - the shortest waits possible.
- Where it meets an older rule here (the 4 Oct representative tap, the 13 Aug typed name and phone before a balance), raise it with the owner before changing anything. Do not silently pick one.

**Testing never spends OpenRouter credit; it is done with Claude (22 Sep).**
Owner: *"we need to stop spending openrouter keys when we test use claude."*
The account pays for the live WhatsApp assistant, and ten weeks of testing on
an uncapped key took it from $115 to $0.16. So `prompt_probe.py`,
`wa_prompt_chat.py`, `prompt_chat.py`, live-bot probes (`probe_whatsapp.py`,
`check_whatsapp.py`, replays) are not used to test (the dashboard typed chat
no longer touches OpenRouter at all since the same day). A prompt change is checked by Claude playing the resident and the model
from the prompt and tool definitions; that checks logic and wording, not the
production model's exact behaviour, and the owner's own message or call is the
final proof. A live check that spends OpenRouter needs the owner's go each time.

**The dashboard's look comes from the supplied design system, not from taste.**
`Re-Design/` is the delivered source and `dashboard/design-system/` is the
vendored copy. Its token files stay byte-identical to the source; corrections
go in `tokens/app.css` with the measurement that forced them, so the diff
against the source stays empty and every deviation is visible in one file.
Dark is the default, light is `data-theme="light"`. Component values -- control
heights, radii, paddings -- are copied from the system's components, not
re-invented; where a number is copied the CSS comment names the component it
came from.

**Ornament is the one place the supplied design system gets overruled.** Its
values — colour, type, radii, control heights — are copied exactly. Its
decoration is not, where the decoration carries a meaning borrowed from the
dashboard it was recreated from: the hero's concentric rings belong to a stock
portfolio and say nothing about buildings. Ornament either says whose product
this is or it says nothing, so it gets replaced rather than inherited. Nothing
else in the system does.

**PostgREST's `or=()` is a parser, so user text never goes into it raw.** The
filter is a comma-separated list inside parentheses: a comma or a bracket in a
typed phrase does not error, it silently reinterprets the rest of the query as
more clauses, and `%` and `_` are `ilike` wildcards on top of that. Strip them to
whitespace before building the string. The same care applies to any filter built
by concatenating user input — the failure mode is a query that succeeds and
returns the wrong rows, which no test catches unless somebody types a comma.

**A list that truncates has to say so.** Every capped result set prints its real
total and how many are shown. A panel that quietly stops at eight is a panel
that says there are eight, and the cost is somebody acting on "there are only
two of these" when there are forty.

**Adding a property to a base rule changes every component that did not opt
out.** `justify-content: center` went onto the base `button` to fix an icon
button, and silently moved the theme switch's knob to the middle of its track —
a component that sets `display: inline-flex` but never had an opinion about
justification, because it did not need one until the base grew one. Before
widening a shared rule, list what already matches it; the ones that will change
are the ones that were relying on the default you are replacing.

**"I checked every variant" is a claim to verify, not to make.** The same
commit rendered nine button variants on one page and called it every button in
the app. The tenth was the theme switch, and the tenth was the one that broke.
Enumerate from the stylesheet or the markup, not from memory.

**When the same one-off rule has been written five times, the sixth case is
already broken.** Five components each carried their own `svg { width: … }`
because an SVG with a viewBox and no width renders at 300x150; the bare `button`
element had no such rule, so the one button in the app without a component class
rendered a 300px magnifier from the day it was written. A repeated workaround is
a missing default, and the cost of not noticing is paid by whatever comes next
and does not have a class. Put it on the element.

**A small screen sometimes needs a different component, not the same one
rearranged.** The sidebar was made responsive the usual way — same markup, a
media query, a column becomes a row — and it passed every check I ran: it fit,
it did not overflow, nothing was clipped by the layout engine. It was still
unusable, because seven labels in a 390px row means a horizontal scroller, and a
scroller nobody can see is a bar showing three destinations with two cut off
mid-word. The owner found it in a photograph of their own phone. Reflowing a
desktop component is the cheap answer and it is right most of the time; when the
content does not fit at all, the honest answer is a second component that does.

**Rendering it is not the same as using it.** The harness renders the markup as
written, so it answers "does this lay out" and never "can somebody work this".
Everything it can prove — no overflow, nothing clipped, contrast, both
directions — was green on a navigation bar that did not work. Ask what a reader
has to already know to operate what is on the screen; here it was "this strip
scrolls sideways", which nothing said.

**A breakpoint value measured on one screen is a guess on every other one.**
Three of the mobile defects were numbers that were correct where they were
chosen and wrong 600px away: a 176px tile minimum picked so a label would not
wrap, a 68% bubble width that is a comfortable line at 1000px and five words at
358, a 22px page padding that is 4% of a laptop and 11% of a phone. When a
number is set to make one thing fit, write down which width it was fitted at.

**A new field does not automatically want a new table.** Ask what reads it and
how often first. Two fields that the shell renders on every single page went
into auth metadata rather than a `profiles` table, because the request already
carries that metadata and a table would have cost a database round trip per page
render. The rule is not "avoid tables" — it is that storage follows the read
path, and the read path here was already decided.

**A control that does nothing is worse than no control.** Placeholders earn
their place only while they are honest about being one and only while something
is coming. The notification bell sat disabled and labelled "soon" for four days
with nothing behind it and nothing planned, which stopped being honesty and
became furniture. Draw the empty seat when the meal is ordered; otherwise leave
the chair out.

**When something is missing from the page, probe the DOM before theorising.**
Twice in one day an element that was simply absent had a cause no amount of
reading the source would have found — a stylesheet 404, and a flex item with a
computed height of zero. A ten-line script that prints `getBoundingClientRect`
and `naturalWidth` into a fixed overlay settles it in one screenshot, and every
guess made before running it was wrong.

**Do not disturb the owner's running dev server.** Verification builds go to
their own `distDir` (`NEXT_DIST_DIR=.next-verify npx next build`), and the
owner's processes are not killed or their `.next` deleted without saying so
first — a build sharing `.next` with a live dev server pulls the stylesheet out
from under it and the app appears to explode with nothing in any log. The wider
rule: when checking your own work costs the user their working copy, isolate
the check.

**Filters scope the whole panel, live in the URL, and put presets before a
calendar.** One row above the charts, never a picker per chart — three ranges
on one screen produce three numbers nobody can compare, and the first question
asked of a dashboard is whether one thing moved while another did. The range
belongs in the URL for the same reason every other filter here does: a view
should be a link you can send a colleague. And a percentage against a zero
baseline is not shown at all; dividing by zero is "nothing to compare with",
not "up 100%".

**A chart's numbers are checked against the database before it is drawn, and
its colours are computed rather than chosen.** Both rules were earned on the
same afternoon: one of the three metrics asked for had never had a row in its
table, and the design system turned out to ship no categorical palette at all.
So — query the table first and say plainly when the answer is zero rather than
quietly dropping the series; and run any categorical palette through the
validator against the real surface in both themes before it ships. A chart is
the one part of a dashboard that can be confidently, legibly wrong.

**Navigation in the dashboard is client-side, and the shell is a route group.**
Use `next/link` for anything inside the app; a bare `<a>` reloads the document,
throws away the shell and the skeleton, and spins the browser tab. The routes
live in `app/(app)/` with the shell as that group's layout, so `/login` cannot
render the sidebar by structure rather than by a condition. The rule that
follows from both: **a layout shared by two routes is not re-rendered when you
move between them**, so anything in the shell that depends on which page is
showing reads `usePathname()` on the client. A path computed on the server
freezes on first load and the interface starts lying — that is what
`x-pathname` was doing, and it is why it was removed.

**A verification build never shares a directory with a running dev server.**
Both `next dev` and `next build` write `.next`, so building while the server
runs rewrites the tree underneath it: the server keeps serving the manifest it
booted with, the hashed chunks it names are gone, and the browser 404s on its
own stylesheet. The page then renders with no CSS, which does not look like a
missing stylesheet, it looks like the app exploded, and nothing errors
anywhere. `next.config.mjs` therefore honours `NEXT_DIST_DIR`; verification
builds run as `NEXT_DIST_DIR=.next-verify npx next build`. Dev and the real
deploy keep `.next`.

**Colour is measured, never eyeballed.** `python scripts/contrast_check.py`
after any token change. The supplied system shipped four pairs under WCAG AA
and its own readme says the colours were taken off screenshots, which is
exactly why this is a script and not a judgement.

**A design change is not done until it has been looked at.** Build passing and
tokens measured are necessary and not sufficient — render it in a headless
browser at desktop and phone width, in both themes and both directions, and
look. Two defects in the 30 Aug pass were invisible in the source and obvious
in the image. Note that Chrome headless clamps its window to ~500px, so a
"390px" screenshot is really a 500px layout cropped; render inside a 390px
iframe to see a phone.

**Sequencing that must always happen lives in code, not in the model.**
Proven three times on 23 Aug: the model (gemini-2.5-flash) makes one tool
call per turn and never chains, whatever the prompt orders. So open_request
verifies the address itself server-side (WhatsApp only), a workflow backstop
makes promised transfers real, and the dead-end follow-up is a wired lane —
none of these rely on model discipline. Prompts persuade; workflows and
tools guarantee.

**The bot notes a matter for its team, says so, and promises nothing
further.** 14 Sep. The bot is all of customer support; past its threshold
it calls `notify_team` (a Chatwoot mention — feature 16's wire) and tells the
resident the team knows. The tool comes BEFORE the sentence: saying it
without the call is a lie the workflow's backstop repairs but the prompt
forbids. *A gap, found 14 Dec (chat 217):* the backstop reads only "I told or
passed it to the team" shapes, so a matter handed over in a chat since closed,
asked after in a new chat, gets "already recorded" from the bot's memory, no
tool call and no page, and the chat sits only under "לא הוקצתה". withteam v1
(`n8n_whatsapp_withteam.py`, built 14 Dec, not live yet) pages on a matter said
to be WITH a team when no hand-over waits in the chat; a service call "with the
team" stays unpaged (it is in OXS). Never who will call, never when, never office details unless asked,
never the office line on an emergency. A declined ticket is not argued for.
The paragraph below is the one-day state this replaced. *And the inbound
voice agent, the same afternoon, by the same words:* `notify_team` on
voice posts through the Edge Function to "Homies — Voice team note", which
gives the call a conversation in the Voice inbox and fires the same mention;
an end-of-call backstop in the Edge Function makes the note when the bot
said the team knows and never called.

**Nothing pages a person from WhatsApp, since 13 Sep, and that is the
owner's decision, not a defect.** *(Superseded 14 Sep — kept for the record.)* His words: lessen the interaction between
office and tenants; the bot handles what it can, opens a ticket where it can,
and for office matters (payment arrangements, disputed bills, moving in or
out, contracts, the committee) says the office handles it and gives its
details. Asked directly, he chose the same for emergencies, with the
after-hours cost in front of him: a 22:00 lift call is an emergency-urgency
ticket, the national number and the office line, and reaches nobody until
someone opens Chatwoot. `scripts/n8n_whatsapp_nopage.py` took the three
paging paths out (tap chain, tool, backstop; snapshot + `--restore`); the
third button is משהו אחר; a real person replying still silences the bot.
The two rules below describe the alert machinery as it worked from 3 to 13
Sep and still govern the sub-workflow and ticker, which exist and are
dormant. **Do not quietly re-add a paging path**; turning it back on is a
new decision, made by the owner.

**A handover is not done until a person is paged, and it is not over until a
person ANSWERS.** Added 6 Sep. "Claimed" is never a name on the thread --
somebody can assign themselves and walk away, which used to stop the
escalation ladder AND let the 15-minute handback strip the labels the ladder
filters on, losing a requested handover for good. The signal is the
person's own public reply: a message from a Chatwoot user, not private, not
refused, after `handover_at`, read from the conversation's messages (3 Dec,
`scripts/n8n_handover_rules.js`). Until 3 Dec it was Chatwoot's
`waiting_since`, which 4.16 also clears on the bot's replies, so the 09:00 sweep
paged nobody about after-hours hand-overs (#135). On WhatsApp the reply must
also have REACHED the resident: its receipt reads delivered or read (14 Dec,
receipts v1, `reachedResident()`). "sent" is only WhatsApp accepting it: on 14
Dec a template to two Dialer tenants who had never written (chats 223, 224)
stayed "sent" or was refused and then overwritten by a late "sent" notice, and
the sweep closed both hand-overs. The messages list Chatwoot gives the ticker
does not say which message is a template, so the receipt is the whole test; a
lost receipt (chat 179, 8 Dec) keeps a hand-over open, which is the loud side.
The Voice inbox gets no receipts, so there any reply not refused still counts.
Live since 15:08 UTC on 14 Dec (`n8n_handback_escalate.py --apply
--owner-approved`). Its undo is `--restore`, which puts back
`docs/handover/n8n-handback-live-14dec-before-receipts.json`; never put the
3 Dec snapshot back by hand, since it predates the Hebrew labels and reply
takeover v1 and would undo both. Why the template in 223 never arrived: it is
MARKETING (`hyy_h_m_pnyytk_dyyn_rlwwntyt`), and Meta's per-user marketing
limit refused it (131049); an approved template's category cannot be changed,
so staff use the two UTILITY ones (`homies_request_update_he`, which the
Dialer note names, and `homies_request_followup_he`). A short Hebrew video
for staff shows this on a demo copy of chat 223
(`local/chatwoot-video/chatwoot-template-2026-12-14-he.mp4`, 14 Dec).
Answering fires the ticker's
`served` mode, which ENDS the handover by removing its labels, because merely
skipping the tick would let the resident's next message restart the ladder on
a thread a rep is working. The same rule in one line: **a guard must key on
the thing the user actually did, not on a side effect of it.**

**A handover is not done until a person is paged, and the page is a team
mention in Chatwoot.** Decided 3 Sep. Assigning a team notifies nobody;
`[@x](mention://team/<id>/<name>)` in a private note reaches every member on
every channel they have on. Three owner decisions sit with it: Chatwoot only,
no side channel; the bot keeps answering while the handover waits; out of
hours nothing is paged until 09:00. Four Chatwoot facts, each measured on
4.16.2: `POST /labels` and `POST /custom_attributes` REPLACE the set, so both
are written as unions; the agent-bot token's conversation read answers 500
once a team is assigned, so reads use the admin credential and writes stay on
the bot; a caller cannot be published while its sub-workflow is unpublished.
And a seat with "new conversation" notifications on is pinged at the first
bot reply of every thread, because the bot's pending→open flip is Chatwoot's
own bot-handoff event -- keep that preference off. And a PC's push toggle can
show ON while the server holds no subscription (the owner's, 3 Sep): the proof
that push is set up is the `NotificationSubscription` count, never the toggle.

**The WhatsApp bot is מיכאל again, and the warmth is the name, not the
punctuation.** Restored 24 Aug at the builder's request (nameless since 12
Aug "sounded AI"). The brief's English example — *"Hello! Michael here from
Homies. Hope you are having a great day"* — was answered, not translated:
no `היי!`, no smiley, no `היום`, and the bot never reports its own mood
(`הכול טוב, תודה` is banned). Voice and chat now share the name.

**`charges.period` is the month owed, one row per unpaid month.** Never a
cumulative "as of" stamp: the sweep never writes the current month, and a
current-month unpaid OXS row is deleted on every run as the one shape that
can only be wrong (023, 25 Aug). The 11 Aug correction -- onboarding runs
dropped, lagging buildings excluded -- is applied on every path, and a charge
is marked paid only when OXS shows a payment for that month on an apartment
read that run. Amounts are stored as OXS gives them (agorot and all) and
**shown in whole shekels** -- ₪105,760.7 on a card reads as a typo.

**Outbound is a button, not a runner.** Decided 25 Aug: a person presses Call
next to one resident on the Debts page; the agent rings that resident, once.
Nothing auto-dials. The press is the `handed_over` decision. A PIN is typed
with it because the page has no login wall. **Calls are recorded again since
26 Oct** (the owner's word), on both agents, and `vapi_sync.py` keeps it on.
From 25 Aug it was transcript only, by the client's instruction. **A recording plays only through a signed link (26 Nov):** Vapi keeps them in a private bucket, so the saved `recordingUrl` (`interactions.audio_url`) answers 400. The call's page asks `GET /call/{id}` for `artifact.presignedMonoUrl` (about 30 minutes) each time it opens (`dashboard/lib/recording.ts`).

**Targets the owner has set aside, 25 Aug.** Voice latency ~1.2 s is
accepted; do not spend time chasing the PRD's 0.8 s. Ten simultaneous calls
is not a target while outbound is a button pressed by a person. Do not reopen
these without being asked.

**A complaint is a ticket, on both channels.** `type: complaint` (migration
025), opened by `open_request` like a leak — about a neighbour, the cleaning,
a contractor, or a member of staff. It goes to a person only for anger,
danger, or an explicit ask. Nothing is written to OXS: the owner wants the
foundation first, and OXS stays read-only until told otherwise.

**Acceptance is the four client flows, not the plumbing check.** Before the
client is told to test, run open-ticket, status, balance and human on
`scripts/probe_whatsapp.py` and read the replies; `check_whatsapp.py` was
green on 25 Aug while two of those flows were not. Use a name that could be a
name — "בדיקת מערכת" failed the balance flow and it was the test, not the bot.

**The per-message instruction in the agent node outranks the system prompt.
First-message rules live there, in one sentence per branch.** Proven 25 Aug:
the 23 Aug dashboard edit of that line ordered "name, offer of help, then the
body", and the 32k-character prompt saying the opposite lost 11 of 11 probes.
Change the line and the prompt together, keep the script's copy identical to
live, and test with `scripts/probe_whatsapp.py` -- `check_whatsapp.py` was
green the whole time, because plumbing is not tone.

**The live n8n workflow is ahead of `n8n_whatsapp.py`, and a PUT is a
replace.** Eight nodes (the Chatwoot handback and the promise backstop) and
the Chatwoot-shaped Sort parser exist only in production. `--apply` refuses
by name until the script catches up; edit live through the REST API
surgically, back up first to `docs/handover/`, and bring the change back to
the repo the same day. The 23 Aug prompt rewrite went three days uncommitted
and was found only because a greeting change nearly overwrote it.

**No realistic example values in prompts the model might echo.** The bot
read a resident a ticket number fabricated digit-for-digit from the prompt's
own cautionary example. Formats are taught by structure (office code,
number, year), never by a plausible concrete instance.

**In n8n If-node expressions, never reference another node bare.**
`$('Node')` on a node that did not run this execution throws, and the If
silently evaluates false — no error shown (the dead-end checker sat broken
this way). And `$('tool').all()` never sees ai_tool output — a did-the-tool-
run check must use `isExecuted`. Prefer reading `$json` from the actual
input item wherever possible.

**`docs/reference/voice/hebrew-voice-gender-pronunciation-skill.md` is the source for Hebrew gender
and pronunciation rules.** Part A (gender) is integrated into both voice
prompts. Part B (general homographs) is deliberately NOT: it is real Hebrew and
almost none of it can occur in building management, and prompt length is
attention. Take from it what the domain can actually hit.

**Search a Hebrew prompt with more than one spelling.** A claim that a rule is
missing was wrong on 20 Aug because the check used pointed לְךָ and the prompt
writes *lekha*. Unpointed, pointed, and transliterated are three different
strings for one word.

**UChat was evaluated on 29 Sep and not adopted; a trial copy is being
built.** It is a no-code flow builder whose AI step gives no check before a
reply goes out and whose inbox would replace Chatwoot rather than add to it.
It does run Gemini (their API spec; the first write-up said it did not):
~4-7 weeks to move everything, ~3-4 weeks to swap only the inbox (re-estimated
29 Sep: the tool server sends through Chatwoot in four places and the
dashboard's WhatsApp history is fed by n8n), for roughly what Chatwoot already
does. The owner's trial copy runs the live prompt
on Gemini with no tools and a demo note, on the web widget only; never connect
a WhatsApp number to it. UChat provides no numbers (any number is registered
with Meta first), and the setup plus the numbers rule live in
`docs/features/11-whatsapp-bot/uchat-trial.md`; the full comparison, written as
hand-off material for a document generator, is `uchat-comparison.md` beside it. Cost for Homies ~$80-140/month depending on
seats. Details and the trial checklist, should Homies insist:
`docs/features/11-whatsapp-bot/context.md`, "29 Sep".

**18 Oct: we stay on Chatwoot, confirmed by the owner.** The owner's reason:
*"because of the structure we stay on the chatwoot because its already built
and migration on uchat will mean we will create it from the start again"*.
Yariv is told so, with the 29 Sep figures: about 4-7 weeks to rebuild, about
$80-140 a month more, and the before-sending checks and replay tests lost
(WORKLOG 18 Oct). Don't reopen the move unless the client asks.

**3 Nov, end of day: the owner counts the move to UChat as made, which supersedes the 18 Oct
decision.** In the day's report: *"add also that we migrated from chatwoot to uchat and currently
runnning in uchat"*.
- The bot in use is the UChat copy: n8n `mKheBsTxtcMhPxu7`, generated by `scripts/n8n_uchat.py`, on its
  own Israeli number and open to everyone since 3 Nov.
- The Chatwoot copy still runs on the US test number (+1 555-045-9005). Nothing there was switched off.
- Voice team notes and the ticket notices (`ticket_resolved_he`) still go through Chatwoot.
- So "the live bot" now means the UChat one. Ask before switching anything off on the Chatwoot side.

**3 Nov evening: the rest is connected to UChat** (owner: *"lets connect everything in the uchat?"*;
feature 21, "Connected on 3 Nov evening"). These hold from now on:
- **`messages` has two writers.** The UChat copy logs as `source` 'uchat' with `external_id`
  'uchat:<n>', because UChat numbers our messages from 1, the range Chatwoot's ids are in. A
  photo's `message_external_id` carries the same prefix. Anything new that reads the log or
  matches ids must expect both.
- **The tool server sends WhatsApp through Chatwoot again** (`WHATSAPP_VIA=chatwoot` since 07:32:53 UTC on
  12 Nov): the debt call's link and the "done" notice, both proven on it with WhatsApp's id (16 and 17 Nov, below).
  `WHATSAPP_VIA=uchat` is the fallback, set the same way.
  Deploy it with `--apply --oxs-mirror` while the OXS mirror is on: a plain `--apply` deletes the
  mirror's key.
- **Since the move to Chatwoot (10 Nov), a template for the bot's number lives in TWO WhatsApp accounts.**
  Meta lists the number under "ASTDX - Smart Link" `2117787955519632` and "hadas 1" `1389698653006050`.
  - **Our sends (Chatwoot, the HOMIES token) look templates up in "hadas 1".** Proven 10 Nov to a fictional
    number: `hello_world`, there only, was found (#131058, test numbers only), while `ticket_resolved_he`, then
    only in ASTDX, was not (#132001). So a template missing from "hadas 1" is refused, with no error shown.
  - **Chatwoot's template list comes from inbox 1's `business_account_id`, ASTDX,** and the tool server sends
    only what that list has (`template_not_synced` otherwise). So a new template goes to both:
    `wa_templates.py create <name> --apply` (`.env`'s WABA is ASTDX) and `... --waba 1389698653006050 --apply`.
    Then Chatwoot's sync.
  - UChat's own sends find templates in ASTDX, which is why the 4-5 Nov submissions worked there.
  - **A template with blanks gets a box per blank in Chatwoot (4.16, read 18 Nov):** the new-conversation
    template picker (`WhatsAppTemplateParser.vue`) asks staff to fill each `{{n}}` and will not send until all
    are filled. Meta's side: a blank may not open or close the body, and the typed text may not hold line breaks.
  - **The two staff openers are approved on both accounts and synced into inbox 1** (read 19 Nov, about 11:35
    UTC): `homies_hello_he` (fixed) and `homies_message_he` (a free field), both MARKETING, as submitted.
- **A send that fails with 131049 hit Meta's per-user marketing limit; nothing of ours is at fault (6 Dec).**
  - **What happened:** in the onboarding meeting, every template staff sent to Or, to Yariv, and to Ido before Ido wrote in failed with it (9 of 9).
  - **What still worked that day:**
    - the same templates reached a tenant at 09:38, someone at 12:28 and the owner's +63 at 14:28;
    - `ticket_resolved_he` (UTILITY) reached Ido.
  - **The limit (Meta's per-user limits page):**
    - it counts MARKETING templates only, per recipient, across all businesses;
    - it is set from "a dynamic view of an individual's recent marketing message read rate and how many messages they currently have in their inbox";
    - Meta says to wait at least 24 hours before resending, because retrying sooner can block that person for up to 24 hours.
  - **Categories on Homies' account:**
    - MARKETING: every staff opener (`homies_hi_he`, `hyy_h_m_pnyytk_dyyn_rlwwntyt`, `homies_hello_he`, `homies_hello_he_v2`, `homies_message_he`);
    - UTILITY: only `ticket_resolved_he`, `payment_link_he` and `receipt_email_he`.
  - **Chatwoot can miss Meta's failure.**
    - 4 of those 9 still read "sent" (one tick), though the rails log has `failed` 131049 for each, 2-3 s after the send.
    - The record that settles it is the log's `statuses` (`docker logs chatwoot-rails-1 | grep statuses`), matched by the message's `source_id`.
  - **A contact saved with the trunk 0** (`+9720…`, 14 characters) still delivered twice that day, but the reply lands in the person's older chat under the right number.
- **Staff open conversations with UTILITY templates since 6 Dec, because the marketing limit doesn't touch them** (the owner: "ok lets fix every feedback they gave").
  - **Approved on Homies' account and in Chatwoot inbox 1 (synced 6 Dec):** `homies_request_followup_he` (is your request still relevant), `homies_request_update_he` (an update on your request, in `{{1}}`) and `homies_document_he` (a PDF from collections, named in `{{1}}`).
  - **A template's document must be a link Meta can fetch, and Chatwoot's are not** (owner's +63, chat #133). The redirecting link of a PDF attached in Chatwoot got its 302 and Meta stopped. Its direct proxy link was never fetched. Both failed with 131053 "Your server hosting media content did not respond back in time". A signed link from the private storage bucket `template-docs` was delivered in 7 s.
  - So the link comes from the chat shortcut's "קישור למסמך לתבנית" (feature 26; `debt-tools` `/doc-link`, open to a member of Homies' Chatwoot account only). The endpoint has been live since PR #51 (6 Dec, 15:45 UTC). The extension works on a computer only once loaded there, from `local/homies-chat-shortcut.zip` with its Hebrew `התקנה.html`.
  - **Ordinary attachments fail too, since 6 Dec (corrected 7 Dec; was "not affected").** Chatwoot sends them with the local disk's direct link (`file.blob.url`, `/rails/active_storage/disk/…`). The 3 staff files of 30 Nov-3 Dec were delivered or read, but Or's 494 KB PDF in #169 (7 Dec, msg 4887) failed with 131053, and Meta never requested it. The link answers 200 in 0.1 s on IPv4 and IPv6, and no request reached Rails. Since the 6 Dec template tests, Meta has not fetched any file from our Chatwoot host, while a Supabase storage link was delivered. The cause on Meta's side is not proven. **Fixed 7 Dec 10:30 UTC, on the box:** a Rails initializer in sidekiq (`deploy/chatwoot/overrides/homies_whatsapp_media_upload.rb`, `scripts/chatwoot_media_upload.py`) uploads each attachment to Meta's `/media` and sends its id; the link is used only when the upload fails. Proven the same day: the owner's test PDF (msg 4901) was uploaded, delivered in 10 s and read. A Chatwoot image update that renames `build_attachment_content` silently brings the link back: after any update, check sidekiq's boot line "[homies media upload] on" and one attachment's "uploaded" log.
  - **Size limits for a staff attachment (7 Dec):** Chatwoot caps every file at 40 MB (`MAXIMUM_FILE_UPLOAD_SIZE`, unset, so the default). WhatsApp's caps: documents 100 MB, images 5 MB (JPEG, PNG, static WebP; at most 4,096 px on an edge), video and audio 16 MB. So a PDF goes up to 40 MB, a photo up to 5 MB. The document template's `/doc-link` takes 16 MB.
  - **Where a tenant's reply lands, and who holds a chat (7 Dec).** Chatwoot gives an incoming message to the newest unresolved chat of the contact's inbox entry, so with several open, a reply can land beside the template that asked for it, not under it. Chatwoot's new-conversation flow assigns the sender, and Sort's claim assigns any person who writes. Sort's switch then keeps the bot quiet, and the 15-minute handback reads OPEN chats only, so a pending one is never given back. Template release v1 (`scripts/n8n_whatsapp_template_release.py`; LIVE since 7 Dec 11:41 UTC) makes a template hand the chat to Michael.
  - **One open chat after a staff template (7 Dec, LIVE 12:39 UTC, the owner: "ok go do both").** Because the answer goes to the newest unresolved chat, a template sent from an older chat was answered elsewhere (Or: #159 sent, #162 answered). When a person sends a template, the bot resolves the tenant's other open chats in that inbox that nobody handles, so the answer comes back under the template (`scripts/n8n_whatsapp_onechat.py`).
    - **Nobody handles a chat with no person, no team and no label.** A team's hand-over waits for that team and an after-hours chat waits for Sunday, so both stay open. A typed staff reply closes nothing.
    - **One label does not count as handling: לא-מזוהה** (v2, 7 Dec). It says the number is not in OXS, not that anyone has the chat.
    - **The bot is an assignee too.** A chat the bot handles is assigned to the bot itself (`assignee_type` AgentBot, an `outgoing_url`). Any rule about "who holds a chat" must tell a person from the bot the way Sort does, or it treats every bot chat as held (the sandbox showed it: one chat v1's first version closed nothing).
  - **Never run `rails runner` inside chatwoot-sidekiq-1** (1 GB cap): on 7 Dec a second Rails process there was OOM-killed together with sidekiq. Test in chatwoot-rails-1 (2 GB).
  - **Chatwoot's retry never re-sends a message WhatsApp accepted once.** `POST …/messages/<id>/retry` sets it back to `sent` and clears the error, then `SendReplyJob` skips any message with a `source_id`. A failed attachment that was retried therefore shows one tick and nothing went. Staff send it again as a new message.
- **Chatwoot's contact panel shows each tenant's OXS name, building and flat (6 Dec).** These are contact attributes `oxs_name` "שם ב-OXS", `oxs_building` "בניין" and `oxs_unit` "דירה", written from `residents` by phone (`scripts/chatwoot_contact_details.py`).
  - They are facts from OXS. What the tenant says in the chat still decides a ticket.
  - `--zero` fixes a contact saved as `+9720…`, or merges it into the contact with the right number.
  - Written by hand on 6 Dec: 40 contacts, and 3 merges (159→54, 158→44, 156→118).
  - The hourly sync runs both. It needs the three Chatwoot secrets on the repository (`CHATWOOT_URL`, `CHATWOOT_ACCOUNT_ID`, `CHATWOOT_API_TOKEN`), set since 7 Dec ~09:40 UTC; without them the step skips itself. The first run with them (7 Dec 10:17 UTC) wrote 2 of the 40 matched contacts. GitHub masks every "2" in that step's log, because the account id (2) is one of the secrets.
- **The Chatwoot teams have Hebrew names since 6 Dec:** 1 גבייה, 2 תפעול, 3 הנהלה, 4 שירות. **Now (9 Dec):** 2 תפעול וספקים, 3 הנהלה, 4 שירות וגבייה (team 1 deleted 7 Dec, one team v1), and 13 אחזקה, which Michael doesn't route to.
  - Nothing of ours reads a team's name. "Hand to a person" assigns and mentions by id (its mention text was Hebrew already), and `chatwoot_teams.py` accepts either name.
- **A label renamed in Chatwoot moves on every chat that has it** (`Labels::UpdateService`, read 6 Dec). Our code matched labels by their English text: `handover`, `handover-<department>`, `after-hours`, `escalated`, `bank-transfer` and `bot-off`.
  - They are matched in "Hand to a person" (Decide the routing), the handback ticker (4 nodes), the health watch (2 nodes) and the bot's Sort. "One reply per thought" only names one in a sticky note.
  - So a Hebrew name needs that code changed first, or the bot stops seeing `bot-off` and the ladder loses its hand-overs.
- **The labels' Hebrew names (`scripts/n8n_labels_he.py`): live since 8 Dec 09:51 UTC (the owner's go); in the sandbox since 6 Dec.**
  - **The names:** הועבר-לנציג (handover), הועבר-לגבייה / הועבר-לתפעול / הועבר-להנהלה / הועבר-לשירות (the departments), מחוץ-לשעות (after-hours), לא-נענה-בזמן (escalated), העברה-בנקאית (bank-transfer), בוט-כבוי (bot-off).
  - **The code keeps the English keys.** `labelNames()`, `labelKey()` and `labelHe()` sit in every Code node that reads or writes a label, copied from `n8n_handover_rules.js`. A label is read through `labelKey()`, so the Hebrew and English names mean the same, and written through `labelHe()`. The two Chatwoot reads filter on הועבר-לנציג. `check_labels_he.test.ts` runs Decide the routing as built.
  - **Rename one label at a time.** Chatwoot moves a renamed label in a background job, one per label. When the sandbox's nine ran side by side (6 Dec), two jobs saving the same chat put each other's old name back: 56 of 69 hand-over chats were left with a mix of names. The patcher now waits for each old name to be gone before the next rename, then sweeps whatever is left (`--sandbox-labels --apply` re-runs the sweep).
  - **No staff-made Chatwoot rule refers to a label.** Accounts 2 and 3 have no automation rule, macro or saved filter, so nothing else needs the new names.
- **Homies' own account gets the four templates before the switch, with Homies' own token (22 Nov).** The owner
  asked to have them approved while ManyChat still runs the number. Templates belong to the account, so nothing
  there touches the number or ManyChat.
  - **The owner chose to work inside Homies' Meta directly** ("no i will access homies fb as is"), not partner access
    for ASTDX. The owner makes a Homies app and a never-expiring system-user token, and fills `HOMIES_WHATSAPP_TOKEN`
    and `HOMIES_WHATSAPP_WABA_ID` in `.env` (the empty lines are there since 22 Nov).
  - **The command:** `wa_templates.py --account homies list | create <name> [--apply]`. It refuses while those
    lines are empty, and without `--account` it works on our account as before.
  - **An app Homies already has will do** if it belongs to their business and is a Business-type app.
    - Change nothing else on it (webhook, tokens, products), since something of theirs may run on it. Our
      system-user token is separate from theirs.
    - Homies' Make has no WhatsApp connection (read 22 Nov), and ManyChat uses its own app, so no existing
      Homies app carries today's bot.
  - **Early too:** a card on their account (its currency chosen on purpose) and business verification.
  - **Waits for the switch:** subscribing an app to their WABA (`wa_subscribe.py`). Until then nothing of
    theirs comes to our side while ManyChat answers.
  - **The token exists (23 Nov):** system user "CLIX" in Homies' business, app HOMIES, never expires, whatsapp_business_management and whatsapp_business_messaging, no business_management. It is in `.env` as `HOMIES_WHATSAPP_TOKEN`, with `HOMIES_WHATSAPP_WABA_ID`. The four templates went to Meta on it at 10:28 UTC. Their app's `HOMIES_APP_ID` and `HOMIES_APP_SECRET` are there too (23 Nov), for the app's own webhook. The token can't list WhatsApp accounts, so a lost WABA ID is found through the number's `health_status`.
    - **Their app has to be PUBLISHED before the switch (23 Nov):**
      - Meta's box on its WhatsApp setup page: an unpublished app gets only test webhooks from the dashboard, no real messages.
      - The mode can't be read with the app secret, so `switch_to_homies.py --apply` needs `--app-is-published`, confirmed by eye.
  - **How the switch to their number runs (prepared 23 Nov):** inbox 1 takes their number with their token, then
    Chatwoot's own `register_callback` subscribes their HOMIES app and points their number at Chatwoot. Then the
    typing nodes. No PIN, since the number is already on the Cloud API. ManyChat's WhatsApp goes off first, or both
    answer. Runbook: `docs/features/11-whatsapp-bot/switch-to-homies.md`.
  - **What Homies' token reaches from here (23 Nov):** templates, sending, the WABA subscription, and the number's
    status and profile. For that, the system user must hold their WhatsApp account with Full control (not only the
    app), and the token must never expire.
    - **Stays inside Homies' Meta:** the card, business verification, people and approvals, and any new token (their
      business wants a second admin for each). So does the app's own webhook (callback URL, the `messages` field),
      unless the app's secret is in `.env`.
    - **That webhook is needed, not a maybe (Meta's docs, read 23 Nov):**
      - Webhook fields are subscribed at the app level (App Dashboard → WhatsApp → Configuration). `subscribed_apps` documents no fields of its own, and their app has none.
      - Scripted 23 Nov. `switch_to_homies.py --apply` sets it with `HOMIES_APP_SECRET` (in `.env`, checked) right after inbox 1 takes their number, since the callback has to verify against inbox 1. `--restore` removes it.
  - **Meta's prices since 1 Oct 2026 (read 23 Nov):**
    - Replies inside the 24-hour window are free up to 1,000 a month per number, then charged.
    - Utility templates are charged even inside the window.
    - On their number, their card (USD) pays.
- **The closed-ticket message quotes only the report** (039, 10 Nov): `{{2}}` is the description before the
  first " | ", so what the bot adds to a ticket ("הדייר שוב שואל...") never reaches the tenant.
- **Templates belong to the number's own WhatsApp account.** No template leaves UChat until it is
  approved there and synced into UChat. Inside 24 hours, free text goes.
  - **4 Nov:** `payment_link_he` was submitted there on the owner's go, PENDING. `ticket_resolved_he` is not submitted yet.
  - **The command:** `wa_templates.py create <name> --waba 2117787955519632`. `--waba` targets an account other than `.env`'s.
  - **debt-tools reads UChat's own template list (APPROVED only), not Meta's,** so an approval reaches the bot only after UChat's `/whatsapp-template/sync`.
  - **Both templates are APPROVED there and synced into UChat:** `payment_link_he` on 5 Nov, and `ticket_resolved_he` on 9 Nov (Meta's approval came after 5 Nov; the sync was run on the owner's go). So a ticket that closes now gets the "ticket closed" message from the UChat number, even 24 h after the tenant last wrote. A notice whose template UChat has not synced waits (`template_not_synced`) and goes out once it is synced.
  - The account is "ASTDX - Smart Link" `2117787955519632`, in business ASTDX `1679634916736747`. That is the WABA entity in the number's own `health_status`. The number's display name is "hadas 1".
  - Graph also lists the number under a WABA named "hadas 1" (`1389698653006050`). That is not the one `health_status` names.
  - **Its payment block has been gone since 4 Nov, 07:30 UTC,** after the owner added a card:
    - the WABA reads AVAILABLE;
    - the number is LIMITED only for calling over SIP (138024);
    - the business is LIMITED for verification (141010);
    - the tier is 250, so it may start conversations with up to 250 people in 24 hours.
  - The Chatwoot test number's account ("Test Messaging Account" `2129102787704530`) is still BLOCKED (141006).
- **The phone agents' notes stay in Chatwoot's Voice inbox** until a UChat ticket list exists.
  Only UChat's dashboard can create one.

**10 Nov, 15:26 UTC: the bot is back on Chatwoot, on the owner's Israeli number** (owner: *"move to the
chatwoot now that it passed"*, after *"we will migrate to chatwoot after im done with the testing of the
current bot"*). This supersedes the 3 Nov line above: "the live bot" means the Chatwoot one again.
- **Where it runs:** Chatwoot inbox 1 holds the Israeli number (moved in `rails runner` the 2 Nov way, then
  `register_callback`; the US test number left it). The bot is `u2JjrbcNPYyyh3yl`, and the UChat copy
  `mKheBsTxtcMhPxu7` is switched off.
- **A WhatsApp change goes to `u2JjrbcNPYyyh3yl` only.** `n8n_uchat.py --apply` or `--wire` refuses without
  `--back-to-uchat`, because it would switch the copy back on while UChat's app still gets the number's
  messages, and both bots would answer. An older rollback line ending in `n8n_uchat.py --apply` skips it.
- **The tool server's template sends are back on Chatwoot** (`WHATSAPP_VIA=chatwoot` since 07:32:53 UTC on
  12 Nov, on the owner's *"ok for the closing of the tickets lets move to the main since they are approved"*).
  Our Chatwoot route looks templates up in "hadas 1", where `ticket_resolved_he` and `payment_link_he` read
  APPROVED on 12 Nov. From 16:47:53 UTC on 10 Nov they went through UChat, whose templates are ASTDX's; UChat
  stays the fallback (`uchat`, alone, the Management API, and `.env`) until its trial ends around 16 Nov.
  Inbox 1's templates are the Israeli WABA's (`ticket_resolved_he`, `payment_link_he`, APPROVED).
  - **Both are proven on this route with WhatsApp's id:**
    - the closed-ticket message on test ticket 255-1448-26 (17 Nov, 09:10:31 UTC);
    - the debt call's link on the owner's Ring to Ido (16 Nov, 15:38 UTC): free text was refused first, then the template went 2 s later.
  - **`probe_paylink_call.py --template` forces the template only through UChat.** On Chatwoot the function
    does not read `force_template`, so the probe has the model write its line (OpenRouter) and sends free text
    when the handset wrote in the last 24 hours. Its WhatsApp-id check reads UChat too.
- **Since the move (10 Nov), Chatwoot gets no delivered or read receipts for the Israeli number.** Our messages
  stay `sent` (86 by 17 Nov), while on the test number they turned `delivered` and `read`. Nothing reaches the
  bot's n8n workflow (the number's app-level callback) either. So WhatsApp's id is the furthest our side sees:
  a message WhatsApp takes and later fails to deliver still reads `sent`, and delivery shows only on the phone.
  - **Meta's own counts are the other way to see it (22 Nov).** `pricing_analytics` (by price category) and
    `template_analytics` (per template) on the WABA can be read with our token. They lag a day or two.
  - **They showed that no template had gone out from "hadas 1" between 12 and 21 Nov:** only free replies
    inside the 24 hours. The 16 Nov payment link and the 17 Nov "ticket closed", both with WhatsApp ids, are not
    there. ASTDX did deliver two paid UTILITY templates on 9 Nov.
  - **So a WhatsApp id proves only that Meta took the message.** The reason it failed is in the failure status,
    which reaches no system of ours.
  - **"ASTDX - Smart Link" bills in Argentine pesos (`currency` ARS), and "hadas 1" has no currency at all
    (22 Nov).** The "$" in Meta's billing pages is pesos: this month's "$ 32.75" is two UTILITY templates to the
    owner's PH number on 9 Nov, a few US cents. An account with no currency has had no billing set up, which
    fits "hadas 1" sending no paid template. **The owner added a card to "hadas 1" on 22 Nov, by 08:05 UTC.**
    Its currency then read ARS too, so its "$" is pesos as well.
  - **After the card, UTILITY templates arrive and MARKETING ones don't (22 Nov).** `ticket_resolved_he` reached the
    owner's phone at 08:19 UTC. The staff opener `homies_hello_he` (MARKETING), sent at 07:33 and 08:07, did not.
    Meta holds marketing templates back per person (131049 is the usual code), more tightly for an unverified
    business. A test of an opener therefore needs a phone other than the owner's, or the failure status.
  - **No app was subscribed to "hadas 1"** (`GET /1389698653006050/subscribed_apps` was empty). It is the likely
    reason no status update reached Chatwoot after the number's traffic moved under that account on 9 Nov.
    **Since 22 Nov 08:24 UTC HOMIES is subscribed there** (`scripts/wa_subscribe.py --waba 1389698653006050
    --apply`, the owner's "ok fix it"), with the events sent to Chatwoot's phone webhook. `--remove` undoes it.
    At the move to Homies' own account, the same subscription goes on their WABA.
    **Proven 08:32 UTC:** the staff opener from Chatwoot read `read`, the first status update since 10 Nov. Since
    then a Chatwoot status of `delivered` / `read` on this number is real delivery, and `failed` carries Meta's
    reason.
- **`.env`'s `WHATSAPP_PHONE_NUMBER_ID`, `WHATSAPP_WABA_ID` and `WHATSAPP_REGISTER_PIN` are the bot's number's,**
  the Israeli one; the retired test number's are `WHATSAPP_TEST_*`.
- **The number's WhatsApp name is "hadas 1", and Meta caps what we start at 250 conversations a day** (read 11 Nov: `verified_name` "hadas 1", `messaging_limit_tier` TIER_250).
  - Meta's health reasons: the display name is not approved, and the business has not passed business verification. No name change is pending.
  - Only conversations we open count: the closed-ticket message and a payment link outside 24 hours. Replies to tenants do not.
  - The name and the limit change in Meta Business Manager (business verification, then a display-name request). That is the owner's or Yariv's to do.
- **UChat's app is still subscribed to the number's WABA.** Taking it off is the owner's, in WhatsApp Manager.
  Never "disconnect" the number inside UChat without first checking that it does not deregister the number:
  a deregistered number answers nobody until it is registered again with its PIN.

Before the move (10 Nov, morning), the decision as it was taken:
- **The bot needs no rebuild.** The Chatwoot workflow `u2JjrbcNPYyyh3yl` is the main one: every change goes
  to it first, and `n8n_uchat.py` copies it to UChat. The prompt, the tool texts and Send's filters are the
  same in both (read back equal on 10 Nov, epoch 102), so what is tested on UChat holds for what Michael says.
- **What the move touches is the channel:** the number, messages in and out, the menu buttons, typing, hand
  to a person, the closed-ticket notice, and the tool server's sends (`WHATSAPP_VIA=chatwoot` plus an
  `--apply`, above). Those are what gets retested on Chatwoot.
- **Which number goes into Chatwoot is settled first.** The Israeli number is UChat's (its WABA, above). The
  Chatwoot test number's account read BLOCKED (141006) on 4 Nov. Templates belong to the number's WABA.

**Later the same evening the owner asked for a Hebrew Google Sheet comparing the two, leaning to
Chatwoot** (*"make sure we lean more to chatwoot"*). The sheet does not undo the line above. The
UChat bot is still the one in use until the owner says otherwise. How the sheet is kept (where it
is: HANDOVER):
- **The lean comes from which topics are chosen and how they are ordered, never from an untrue line.** UChat's real
  pluses stay in it. A new line needs a fact behind it, measured or from our records.
- **It compares features, not our build (owner, 3 Nov late: *"focus more on the features like
  advantages and disadvantages makse sure all is real and accurate not invented"*).**
  - **Only what our bot needs (owner, next: *"only the things necessary for our bot also include the max
    seats and stuff also how chatwoot is flexible and stuff"*):** 17 rows in four groups:
    - Michael on WhatsApp;
    - handing over to the team;
    - seats and limits;
    - flexibility and control.
  - Inbox extras and UChat's builder, AI, broadcasts and channels are left out as not needed by Michael. The recommendation says so in those words.
  - Limits that matter for the bot:
    - UChat allows 1,000 API calls an hour, and each message uses at least 3.
    - UChat waits 15 s for a reply.
    - UChat's WhatsApp media expire after 30 days.
    - Chatwoot's request limit is a setting on our own server: `RACK_ATTACK_LIMIT`, 3,000 a minute by default.
  - Where-it-stands rows (what is connected, the trial, our checks) went stale within the hour, so they stay out.
  - Every cell has its source on the third tab ("Sources" / "מקורות"): the vendor's own words and URL, or "our own" with a date.
  - A line nobody has checked is left out, not hedged. The one gap left open is UChat's `add_note` message action.
- **Facts that are easy to get backwards (vendors' pages, 4 Nov):**
  - UChat agents do have in-conversation notes (a yellow Note tab).
  - A UChat contact can sit in an agent group with no agent.
  - UChat keeps chat history 6 months, and the bot's own messages 3.
  - Chatwoot's free edition has macros, CSAT, automations, reports and email, but no Captain AI, no WhatsApp calls and no SLA.
- **Speed is compared with two measured numbers.** Chatwoot hands a resident's message to the bot in
  a median 0.21 s (7 messages, 2-3 Nov). UChat takes a median 2.95 s (22 WhatsApp messages, 3 Nov,
  stamped to the second, so "2 to 3 seconds").
- **The costs are formulas over labeled inputs on its "עלות חודשית" tab.** When a price changes,
  change the input and keep the formulas. UChat's first contact tier is 5,000 contacts *on top of* the
  1,000 included (its billing help page's worked examples). At 4 Nov prices, UChat for 19 staff is $200 a month.
- **It does not call either platform "the system working today".** Both copies run, and the
  owner counts UChat as the live one.
- **It has an English twin in a separate file** ("Comparison: Chatwoot vs UChat", owner: *"create a
  separate one in english"*). The two sheets carry the same facts, each written in its own
  language. When a fact changes, change it in both. No script keeps them in step.

**3 Nov, earlier: the owner asked for the move to be ready "just in case"; the 18 Oct
decision held then.** The plan is `docs/features/21-uchat-migration/`: UChat
replaces Chatwoot, and the bot stays in n8n with its checks, tests and memory
(13-19 days). Every Chatwoot touchpoint is mapped there to a UChat API call.
Three facts hold with or without a move:
- **Connecting a number in UChat is the cutover.** UChat's guided connection
  is its own Meta app, and Meta delivers to every app on the account, so the
  old platform keeps answering until it is switched off in the same sitting.
- **UChat's Cloudflare refuses Python's default user agent** (error 1010, a
  403 that looks like a bad key). `scripts/uchat_api.py` sends curl's.
- **UChat's API has no internal-note call and no history import.** A
  department page and past conversations need another road (ticket lists;
  Chatwoot kept as the archive).
- **UChat mirrors Chatwoot's setup name for name (3 Nov, owner: "ok just make
  uchat like the settings we have on the chatwoot").** Departments are agent
  groups with the team names (`UCHAT_GROUPS`), and labels are UChat labels and
  tags at once (the tag for the bot's read-back, the label for staff). Setting
  the workspace up needs a key with "Manage Team" (`UCHAT_API_KEY_TEAM`); the
  bot's key has "Manage Flow" only and gets 403 there.
- **UChat members are invited by email from Workspace Settings → Users, never
  by API** (it only lists them, `/team-members`). The invite's link is a sign-up
  page. Since 3 Nov: CLIX, the owner's login, and "Assaf Clix",
  clixteam579@gmail.com, admin, as in Chatwoot. The trial holds 2 users, so it
  is full.
- **A screen recording of UChat shows nobody's chat but the owner's (3 Nov).**
  Anyone can write to the UChat number, and the chat list shows each chat's
  last message. So the list is narrowed to the owner's chat with UChat's own
  search before recording starts. The overlay blurs every contact name, read
  from UChat at the start, as well as phones and emails. Ido and Amit wrote in
  while the video was being made.

**3 Nov, later: a UChat version of the bot exists beside the live one.**
`scripts/n8n_uchat.py` regenerates it from live, the way the sandbox is made
(since 10 Nov its `--apply` refuses without `--back-to-uchat`: the bot is on Chatwoot again, above):
the live bot's own logic, with its Chatwoot calls answered by a translator
workflow that works through UChat's API. It runs the live tools. **Since 3
Nov it answers everyone** on its own number (`UCHAT_TEST_PHONES=all`; the owner:
"on meta we have a real number so we dont need to add anyone as test user"). The
test-phone filter was ours, not Meta's, and it had dropped Ido. **Re-run it with `--apply` after any change to the live bot**, or
the UChat version drifts. Never edit the UCHAT copies by hand.
**On UChat's free plan nothing can call another system** (External Request,
the Webhook integration and WhatsApp Cloud are Pro; checked 3 Nov), so the
UChat version answers no one until the workspace is on Business ($15 a month).
Since 3 Nov it runs on a new UChat account's Pro trial (workspace
"homies-uchat", until about 16 Nov). After that it needs Business, or it
stops answering.
**UChat holds our Meta system-user token since 3 Nov** (the owner chose it over
a scoped one), in its WhatsApp number settings: replace it there too if that
token is ever rotated. UChat's "WABA (Deprecated)" provider stores the token
and links the number but sets no Meta webhook and shows none; the webhook
address comes from its WhatsApp Cloud screen, after a Facebook login.
**A WhatsApp Cloud number in UChat can sit "Paused" after it is added**
(red button in WhatsApp Cloud's list, tooltip "Click this button to resume
automation"). While paused, UChat takes no messages and Meta lists no app on the
account. Click it to Active (3 Nov). UChat's Register dialog pre-fills the PIN
with 123456: replace it.
**UChat makes a WhatsApp button's id from the step the button runs** (3 Nov):
two buttons on one step make WhatsApp refuse the whole message ("#131009
Duplicate button id"), while UChat's web chat shows it fine. Each menu button
has its own step. **The UChat copy skips `Worth a word?` without a payment
word** (3 Nov, owner: "lets make the response of it faster"). That is the one
place where it is not the live bot, and only in time: the note could go out only
with a payment word anyway. A 3 Nov turn's 33 s were Gemini thinking (19 s:
1,193 tokens for a 76-character reply), `Worth a word?` (6 s), the burst wait
(4 s) and UChat (about 2.5 s). **10 s is not reachable on the UChat path with
this prompt** (3 Nov, tested; owner: "i need like 10s max"). Each model call on the
bot's 15.5k-token request takes about 3 s before its first word, even on 3.7 Flash.
UChat takes about 3 s to hand us a message, and many replies take two or three
calls (tools, Send's rewrites). 3.7 Flash at thinking low answered in a median
7.3 s per reply (about 15.6 s on the phone) and invented things 3.1 Pro was chosen
against, so it is not used. OpenRouter's thinking level is noisy (low is not a cap),
and n8n's OpenRouter node cannot send it. **UChat's `send-text` sends as an agent,** and an agent's
message pauses the bot for that contact for 30 minutes, so the bot's replies go
through `send-content` with `send_as_agent: 0`. **A message in UChat's log is
not a delivered one:** a sent message carries WhatsApp's id (`mid`, "wamid…");
without it WhatsApp refused it, and the reason is in UChat's error log.
**One exception, by the owner's word (3 Nov, "fix the checklist we have"):** 2.3
expects no promise of "a message when it is closed", though the prompt allows
one. Nothing delivers that message on the UChat number yet, so on the page a
promise the system does not keep counts as wrong. The rule below still holds.

**The English checklist is built from the Hebrew one, not written beside it (3 Nov, owner: "create a new
one with english version").** `local/artifacts/michael-checklist-en/build.py` reads the tests from the
Hebrew page's source, so a change to a test is made once and both pages show it. The messages to send stay
Hebrew on both pages, because what is tested is the bot's answer to the Hebrew a tenant writes.

**Yariv's Feedback Status is written for Yariv, in Hebrew (3 Nov evening, owner: "remove the one in the
picture and make everything hebrew").** It is a status page about his points, not a to-do list, so the "what is
still needed, and from whom" box was removed rather than translated. Its Hebrew uses the words of the owner's
WhatsApp updates to him: OXS and ManyChat in Latin letters, אומניטלקום in Hebrew, and plain words instead of tech
ones (no Meta, no API). It is written fresh in Hebrew, not word for word from the English it replaced.

**The simulated run is a review of replies the bot really gave, not a prediction (3 Nov, "Michael Simulated
Run").** Each reply comes from one run of the live code and prompt, with stand-in tools, saved as transcripts.
It is reviewed as it stands. When the prompt changes, the page is out of date until a new paid run replaces it.
It is Hebrew only (3 Nov evening, owner: "make this hebrew no english"). Its reviewers judge the Hebrew itself,
so there is no translation beside the replies and no English around them. Its build refuses any English outside
the run's own text (the English test message in 5.5, the payment link). An English twin, if one is ever asked
for, comes from `build_en.py`, not from English added back into this page.

**Where its reviewers' marks are kept (checked 9 Nov).** Never in our Supabase: the page saves only to its own
artifact database on claude.ai.
- A reviewer the platform lets write saves `marks/<their id>` (`items`: step id -> ✓/✗ and comment). Every viewer then sees it under each reply, with the reviewer's name.
- One who cannot write keeps their marks in their own browser only (`homies-michael-simulation-v1` in localStorage). They see "הסימונים שלך נשמרים בדפדפן הזה…".
- The page has no results export, so local marks reach us only from that person's screen.
- The page was published from another claude.ai account than the one these sessions log in with. `ArtifactData` refuses its database ("a public artifact from outside the user's organization"), and comments need a yes no session can give. So check it by opening the link signed in as the account that published it.

**Its Google Form is made by the owner's own Google account, from the published page's data (9 Nov).** There
is no Google credential on this PC, and Drive cannot take a form with its questions, so
`local/artifacts/michael-simulation/build_form.py` writes `form/create_form.gs`. That is a Google Apps Script
which the owner runs once in script.google.com. It makes the form ("Michael Simulated Run": for each of the 30
steps a required ✓ / ✗ and a comment, with no reviewer's name, on the owner's word) and logs its two links. It reads the 30
steps from `index.html`, the published build. `build.py` no longer runs, because the checklist it reads has
renamed its gas and emergency tests since 3 Nov. Each run of the script makes a new form.
- **Made 9 Nov.** Its links are in `form/links.txt` (local), never in the public repo, the same as the Sheet links. A paste into a new project lands inside its empty `myFunction` unless everything is selected first. The function then is not in the Run menu, and `myFunction` runs empty: Ctrl+A before Ctrl+V.
- **A session without browser control cannot press Run for the owner.** It can open `https://script.new`, which makes a new Apps Script project in the owner's own logged-in browser, and put the script on the clipboard. PowerShell's `Set-Clipboard` fails from these shells ("Requested Clipboard operation did not succeed"). `clip` works with the text written as UTF-16 with a BOM (`cmd /c "clip < file"`), and Hebrew survives.

**Since 10 Nov the review is the dashboard's `/review` page, and every Send reaches our database** (owner:
*"I TOLD YOU TO MAINTAIN ONLY THE REPLY OF THE BOT"*, then *"push it live to vercel make sure the data can be saved
on a database so we can retrieve it add a send button"*).
- **"The checklist" means Michael's actual replies, each with ✓, ✗ and a comment.** It is never the tester-instructions page (send this, plus what he should do). That page was rebuilt three times on 10 Nov by mistake: as Google Doc content, a PDF and a localhost page.
- **The replies come from real chats, the Grok test runs** (*"we have grok"*), not a new paid simulation. The first set, `grok-2026-11-10`, has 44 steps:
  - run 8 for the lift, the water and the smoke;
  - the 17:02 after-hours smoke chat;
  - run 7 for the rest.
  - Payment links are replaced by a placeholder.
- **The link is `https://homies-dashboard.vercel.app/review?k=<key>`, open without a login.**
  - The key is in `local/checklist/review-link.txt`, never in the repo.
  - The replies live in `review_sets` (migration 040), never in the repo, because they quote a real flat's balance.
  - Without the key the page shows only "הקישור לא תקין".
- **Each Send is one row in `reply_reviews`.** Read them with `python scripts/reply_reviews.py` (`--csv` for a sheet).
  - **Checked 22 Nov with a rolled-back call:** the function stores marks on old and new steps alike and drops an unknown step id. As of that day no real Send had been made on any set.
- **A new set:** `local/checklist/review-set/build_set.py --upload`, after editing its time windows.
- **Since 22 Nov the set holds two batches, with a dropdown on the page (PR #21)** (the owner: "also on the answer", after the one on Yariv's comments).
  - The batches: "התשובות החדשות, 12-20 בנובמבר" (chats 9-14, 21 answers) and "שיחות הבדיקה של 10 בנובמבר" (chats 1-8, 44, unchanged and byte-equal to before).
  - The new chats are the newest run of each change: the ticket yes, gas and the emergency line (12 Nov, the lift from the 12:26 re-run), bank transfer (18 Nov), card only (19 Nov), the intro after 8 hours (20 Nov).
  - `data.batches` names them and each chat has `batch`. A set without them shows no dropdown. `show=<batch>` is in the address, and "send" still sends every mark.
  - **Step ids stay `<chat>.<step>`, numbered on:** `scripts/reply_reviews.py` sorts them as numbers, so a new batch continues the chat numbers rather than inventing a prefix. The set id `grok-2026-11-10` stays, because reviews point at it. The upload now uses `scripts/reply_reviews.sql`.
- **The reviewers' page is never cached, and its tabs are plain links (22 Nov, PR #22).** The owner saw the 10 Nov set again after the new one went live ("look it goes back like this"), while the server served the new one on every fetch.
  - Both pages are `force-dynamic` with `fetchCache = 'force-no-store'` (the set's fetch is a supabase-js POST with an Authorization header). The responses say `no-store`.
  - The tabs are `<a>`, not `next/link`, so a tab opened before an update reloads from the current deployment.
  - A reviewer still holding an old tab reloads it once.
- **The `messages` table holds the model's text, not always what the handset got.** A two-part reply is logged with "§§§", and an emoji Send later changed is still there. So a set step built from it is the model's words.
  - The sent text lives in n8n's runs (Send, Send the rest), kept only back to about five days (about 300 runs).
  - The 20 Nov step uses run 195532's sent text. The older ones split "§§§" into bubbles.
- **A checklist page ends with a Send button** (11 Nov, on the local page: *"i dont find the send button put it at the end of the checklist"*). The live page has one at its top and one at its end. The local page (`local/checklist/serve.py`) saves its sends on this PC; `--last` reads the last one.

**The reviewers' page has a second section since 11 Nov: Yariv's comments beside our answers** (owner: *"create a new section ... in natural local native hebrew ... on the right its yariv comment and on the left that answer"*, then *"ok push live"*; PR #12).
- **`/review/yariv`, behind the same key.** One row per comment of the 9 Nov review: the comment as written on the right, our answer on the left, the check's number and a status word. A tab strip on both sections carries the key.
  - **Since 22 Nov (PR #19) Yariv's later comments follow the twelve** (the owner: "update it with the new feedbacks from yariv"): 18 Nov bank transfer, 18 Nov opener with a free field, 19 Nov card only.
    - Each is in his own words, headed by the day he wrote it (`given`, ids `n18-1`, `n18-2`, `n19-1`) instead of a check's number.
    - A comment the owner forwarded only in English is not added, because the page quotes Yariv as written. That covers 16 Nov's "יתרה" on the debt call.
  - **A dropdown above the rows since 22 Nov (PR #20)** (the owner: "create a dropdown so i can see whats the new feedback and old one"). It offers "כל ההערות", "ההערות החדשות, 18-19 בנובמבר" and "הסקירה של 9 בנובמבר", each with its count.
    - The choice is `show=new|old` in the address, beside the key, so `...&show=new` links straight to the new ones. Any other value means all.
    - The counts at the top follow what is shown. "New" means an item with `given`. When more comments come, the "new" label's dates are edited in `replies.ts`.
  - **An answer the bot has outgrown is rewritten in place,** never left as current. On 22 Nov: 2.2 (the yes before a ticket; someone stuck in the lift is an emergency), 5.2 (the link first for a standing order), 6.2 and 6.3 (anything urgent, any hour, only the line; gas gets the gas company and the line).
- **A reply to Yariv's numbered comments is item by item:** the number, a status word (בוצע, ללא שינוי, תשובה), the answer. "Done" only where the bot really does it; a question that changed nothing is "answer".
- **The Hebrew is written as Hebrew,** never carried over from the English list.
- **What may sit in the public repo is decided by whose words they are.** Yariv's comments and our answers are in `dashboard/app/review/yariv/replies.ts`. Michael's replies quote real chats, so they stay in the database.
- **"Push live" for a page means the dashboard on Vercel, through a PR to `main`.** The local checklist's 3 Nov replies were not pushed: old replies are never shown as current.
- **A red Vercel build at `next/font` is Google's answer, not the change.** Next 14.2.15 dies on a font link that does not end in `.woff2` ("Cannot read properties of null (reading '1')", `app/layout.tsx`). It is rare (8 good fetches of 8 on 11 Nov) and a rerun passes. Fonts kept in the repo, or a newer Next, would end it; neither is done.
- **Build a dashboard change in a worktree with its own `npm ci`.** A junction to another checkout's `node_modules` breaks `next build` across drives. On a Windows checkout three tests of `check_route.test.ts` fail on line endings, with or without a change; CI is the judge.

**A tester checklist states what the live prompt says, not what seems right**
(3 Nov, "Michael Test Checklist"): its first draft expected name and phone before
every balance, which the 29 Oct change had already ended for numbers on file. Each
expected answer is taken from `prompt.md`'s system prompt and the CONTEXT decisions,
and the page changes when they do; otherwise testers mark correct behaviour wrong.
Each expected answer is also something a tester can see on the phone, and every step
the bot will ask for is written in (the address before an urgent ticket). The 3 Nov
run through the bot found four tests that failed those two conditions.
**UChat keeps WhatsApp's own message id** (`mid` in `chat-messages`, 3 Nov),
and its API has no typing call of its own. So the UChat copy shows live's typing
dots by calling Meta itself: the read-plus-typing call for the UChat number
(`UCHAT_WA_PHONE_ID`), with the system-user token in a credential of the copy's
own. The dots depend on that token still reaching the number. They are a Meta
write on every message, made on the owner's go ("yes i need it back").
UChat's builder can be driven from here only over Chrome's own protocol:
Playwright 1.63 cannot attach to Chrome 151.

**Creating a WhatsApp inbox in Chatwoot IS the cutover.** Learned the hard way
21 Aug. Chatwoot writes a per-phone-number `webhook_configuration` override on
Meta, which beats the app-level subscription, so the number moves the moment the
inbox exists -- no separate registration step, no warning. The bot was dead for
two hours while `GET /{app-id}/subscriptions` still cheerfully named n8n. **To
learn where a number really points, read
`GET /{phone-number-id}?fields=webhook_configuration`.** The app subscription is
not wrong, it is simply outranked.

**n8n changes land BEFORE the Chatwoot inbox is created.** Corrected 21 Aug
from "before the callback moves", which was the same rule aimed at the wrong
step.
The plan's stated risk -- messages lost in the switch window -- is the small
one, and on a test number it costs nothing. The real one is that the instant
Meta delivers to Chatwoot the bot goes mute: the webhook verifies an HMAC
Chatwoot never sends, `Sort` parses an envelope Chatwoot never uses, and both
send nodes post to `graph.facebook.com`, where a reply reaches the resident but
never appears in the conversation staff are watching. Rewrite all three, update
`scripts/check_whatsapp.py`, then repoint. Never the other way round.

**Read a value out of `rails runner` with a delimiter, never a position.**
It prints a RubyLLM deprecation warning and a geoip line to stdout before your
output. `tail -c 200` put 197 characters of log into `.env` as an API token on
21 Aug. Wrap the value in a marker and grep for it.

**n8n does not need the MCP to be edited.** Its REST API takes a workflow
update: `PUT /api/v1/workflows/{id}` with `N8N_API_KEY`. Two traps -- the PUT
accepts only `name`, `nodes`, `connections`, `settings` and 400s on the other
eighteen keys the GET returns; and a URL parameter needs a leading `=` or the
`{{ }}` in it is sent literally. Always save the pre-edit JSON first; that is
the rollback.

**Access to the VPS is a key, not a password.** `~/.ssh/homies_vps`, root on
186.240.147.235. Appending to `authorized_keys` there needs care: the file had
no trailing newline, so `>>` welded the new key onto the previous one and broke
both. `printf` a leading newline, or check `wc -l` afterwards.

**GitHub Actions runs the import; the dashboard watches it.** Decided 20 Aug.
The dashboard is the control surface and never the engine -- the importers are
Python, they outlive a serverless timeout, and the dashboard holds only the anon
key on purpose. Do not move execution into it.

**Supabase answers at most 1,000 rows a request, whatever `limit` says, and says nothing (2 Nov).**
Any read of a table that can pass 1,000 rows pages through it, as `sb_all()` in `scripts/oxs_requests_sync.py`
and the residents read beside it do. The OXS ticket sync asked for `limit=2000`, got 1,000, and from late
September resolved almost none of the tickets OXS closed: 1,124 imported tickets open here against 70 in OXS.
Its lookups of departed tickets must fit the 15-minute job's 10-minute guard at the measured pace, about 2.15 s
each: `MAX_LOOKUPS` is 150. The feed is written after the lookups, so a run the guard stops writes nothing at all.
GitHub's `*/15` cron runs that job every 3 to 7.5 hours in practice (31 Oct-2 Nov), not every 15 minutes.

**A green tick that did nothing is worse than a red one.** Half the scheduled
runs exit in seconds because GitHub cron is UTC and Israel has daylight saving.
Anything reporting on those runs must say SKIPPED, never success -- reading
those ticks as imports is why nobody noticed the sync had never worked.

**An import is proved by the rows it wrote, not by the runner's verdict.**
Twice now the runner has been the wrong witness: green ticks on runs that never
started (20 Aug) and a healthy-looking `/sync` while every real run was being
killed mid-write (24 Aug). Ask the database. `max(updated_at)` on the table the
import writes settles in one query what a run list cannot settle at all, which
is why every count on `/sync` now carries the age of its newest row.

**Read the vendor's spec before calling a question unanswerable.** For three
weeks this file said OXS's ticket `status` was a constant and that closure could
only be inferred from a call leaving the feed — with whether leaving meant done
sitting as question 2 on the client list, and 36 tickets flagged and waiting on
it. `GET /service-calls` takes a `status` parameter that "defaults to open",
documented on page 6 of `OXS_External_API_v1.pdf`, and we had never sent it.
Every call reading `פתוחה` was our own filter reflected back. Measured 31 Aug:
`status=open` 42, `status=close` 26,903. **The constant was ours, not theirs.**
The general rule is the one that cost the three weeks: a field that never varies
is a claim about the query as much as about the data, and the cheapest test is
the parameter table, not the client's inbox.

**A ticket that leaves the OXS feed has been closed**, and the sync now asks
rather than guesses — each departure is fetched back by `taskNumber` and carries
a real status, a `doneDate` and a `closedBy`. What still holds from before: the
dispatcher's `treatmentLog` (newest first, element 0 is current) is where a
ticket's *progress* lives, because the feed's own status really is `open` on
everything in it — that part was never wrong, it just was not the whole story.

**Their vocabulary is `close`, not `closed`, and their paginated body is
`data: {finalList, totalCount, totalPages}`, not the `{data, total, pages}` the
PDF's example shows.** Both were found by probing and both are places where
trusting the document would have failed silently — a wrong status value returns
zero rows and no error, and the wrong envelope key returns one bogus row.

**Two screens reading one table must share the PREDICATE, not just the
formatter.** `shekels` and `month` were extracted so `/debts` and `/search`
could not round a resident's total differently — and the same bug was already
sitting one layer down, in the `WHERE`: search filtered charges to `unpaid`
while debts read `unpaid, disputed, pending_charge`. Nothing looked wrong,
because no row carries the other two today; it would have surfaced months later
as two pages quoting different money for one person, with no error anywhere. A
subset of an enum, hand-written at two call sites, is a divergence waiting for
the first row that exercises it. The list lives in `dashboard/lib/money.ts` as
`OUTSTANDING` and both pages import it. Extract the filter with the formatter,
or do not bother extracting.

**A panel that answers a question about a person must not inherit another
panel's cap.** Search's debt section was first built from the ids of the
residents panel above it, so the two could never disagree about who matched —
which sounded like a virtue and was a bug. That panel is capped at 8 and ordered
by name, so `גולן` listed eight Golans who owed nothing and reported no debt,
while דניאלה גולן, ninth alphabetically, owed ₪14,976. Join from the table that
holds the answer and cap that independently. Consistency between two lists is
worth less than either list being right.

**A per-row flag must measure something about the row.** This was got wrong
twice in one day on the same badge. "gone from OXS" fired on any ticket not seen
for 45 minutes — but if the importer has not run, every open ticket is stale at
once and none of them has gone anywhere, so it lit all 54 while 0 were missing.
The test: if the flag would turn on for every row at the same instant because of
something outside the row, it is a system fact wearing a row's clothes, and it
belongs wherever that system is reported. Here the fix was to compare each
ticket against the newest stamp in the table — which IS the last run — instead of
against the clock. Importer lag has one value for the whole system and lives on
/sync.

**A status list may hide rows; the state it derives may not.** Half of `/sync`
was `skipped — wrong hour` — real runs, permanent by design, and pure noise to
anyone looking for the last real import. Filtering them out is right, and the
way to do it safely is fixed: the table reads the filtered list, everything that
decides a banner reads the UNFILTERED one, and the filter is written so it can
never match a failure (here it requires conclusion `success`). Plus the count of
what was dropped, per the truncation rule above. Get this backwards — derive
"nothing has failed" from a list you filtered — and the page reports health by
hiding the evidence.

**A scheduled workflow runs from the DEFAULT branch, so a fix on a feature
branch is not running.** Two commits' worth of importer fix sat on
`feature/chatbot` while every scheduled run kept executing `main`'s old copy,
and the symptom looked exactly like the fix not working. If the change is to a
`.github/workflows` job or anything one calls, it is not live until it is on
`main` — and where a branch carries another session's in-flight work, cherry-pick
the commits rather than merging the branch to get there.

**GitHub's cron is best-effort, and at `*/15` that means about 5 runs a day.**
Measured 1 Sep over 30 consecutive runs of `oxs-requests.yml`: median gap 237
minutes, worst 746. It asks for 96 and delivers 5. Do not read a `*/n` schedule
in this repo as a frequency — it is a ceiling nobody enforces. Anything whose
correctness depends on a real interval needs a real scheduler; anything that
merely wants freshness must record when it actually ran, which is what
`oxs_last_seen_at` is for. The twice-a-day `oxs-sync.yml` shows it too
(measured 1 Dec): from 27 to 29 Nov its runs started 5 to 9 hours after their
cron, and on 30 Nov-1 Dec 12 to 14 hours after (30 Nov's 15:00 Israel run began
at 05:30 Israel on 1 Dec). "00:00 and 15:00 Israel" is when the runs are asked
for, not when they happen.

**An upsert is not a safe way to update rows that already exist.** PostgREST's
`on_conflict=...` with merge-duplicates reads like "UPDATE if present", and it
is not: Postgres evaluates CHECK constraints against the tuple the INSERT
proposes, *before* ON CONFLICT diverts it. A four-column payload aimed at 216
existing tickets was rejected by `requests_complete_unless_review` because the
proposed insert had `type`, `description` and `building` null. Sending the whole
row silences it and buys a worse problem — an upsert that can insert can mint a
half-built row under a mistyped key. **When the row must already exist, PATCH.**
UPDATE cannot create anything, and that is the guarantee you actually want.

**A fast import must not ride on a slow one.** The eleven-second ticket import
was the last step of the twenty-eight-minute arrears job, so when the sweep in
front of it died it died too — eleven days of it. Independent data gets an
independent schedule; shared credentials are not a reason to share a workflow.

**Pace a rate limit per request, never per loop iteration.** `oxs_arrears.py`
slept twice per building while making three calls, which makes the real request
rate depend on network latency: safe from a GitHub runner, over the limit from a
machine near OXS, where it lost 37 of 175 buildings to 429s on 24 Aug and 511 of
576 debtors with them. The gate belongs inside the fetch function, keyed on the
previous request's start time. Retry a 429; never let one become a missing row.

**A partial run must not exit 0.** Everything downstream -- the workflow gate,
`/sync`, a person glancing at a run list -- reads the exit status and nothing
else. Write what was found, because an upsert that stops early leaves yesterday
standing, but say the run was incomplete in the one channel anybody reads.

**A migration that changes a constraint owns every statement that names it.**
Migration 012 moved the apartment onto the charge and dropped
`(resident_id, period)` on 11 Aug. Two importers still named it in their
`ON CONFLICT`, so both were a guaranteed 42P10 for thirteen days, unnoticed
because a different bug was killing them earlier. When a key changes, grep for
the old one -- and run the changed statement against the real schema, inside a
transaction you roll back, rather than reasoning about whether it still fits.

**The debt agent works an objection before handing it over.** Changed 20 Aug
from the opposite. "I'll pay when the lift is fixed" is a condition, not a
refusal, and transferring on it turns the commonest objection in the business
into an automatic zero. Four moves in one turn -- say it back, open the request,
say that the committee money is what pays for the repair, ask again -- then one
smaller ask, then stop. Never argue the fee, never say the two are unrelated.

**Pressing is about specificity, not volume.** Every escalation in that ladder
gets easier for the resident to say yes to, not harder: full amount, then a
date or a standing order, then a person. An agent that repeats the same ask
louder is the one residents complain about.

**One filled control per screen.** The orange `View call` is the row action;
everything else that clicks — Newer/Older, tabs, the size pills — is outlined.
Two filled colours competing means no primary action.

**Disabled controls stay put and go grey.** Never removed: a control that
vanishes shifts its neighbours and leaves the reader unsure whether they hit
the end of the list or misclicked.

**A filled button needs two colours, not one.** A shade dark enough to carry
white text on the light theme is too dim on the dark one. Every filled control
here defines its background AND its label per theme -- see `--action` /
`--action-ink`.

**If a row has an action, it looks like one.** The dashboard's global `a {
color: inherit; text-decoration: none }` makes every link invisible as a link,
so anything clickable in a table needs `.btn-sm` or it reads as text.

**A tool that returns success must say what it did NOT do.** `verify_address`
told the model to call it before `open_request` and never said it opens nothing
itself, so a successful check read as the job being finished and the model
answered with an invented reference. Where two tools are a sequence, the first
one's description carries the handoff.

**Never let the bot's own claim be the only record.** Every path that can tell a
resident something was written must have something behind it that writes -- the
emergency backstop in `transfer_to_human`, `rescue_request` for chat. The guard
that only *suppresses* a false claim leaves the resident with nothing, which is
quieter than the lie and no better for them.

**On a detail page, the thing you came for goes first and widest.** Reference
detail goes beside it, not above it, and anything whose length is set by the
data -- a transcript, a thread -- scrolls in its own pane rather than growing
the page. The call page broke both rules on 20 Aug and was unusable within
hours of shipping.

**A rule that says what to say must also say when.** The intake prompt's
two-way offer was written with great care about its wording and nothing about
its trigger, so on 20 Aug the model opened a call with it -- apologising to
somebody who had described no misfortune and offering a ticket to somebody who
had just asked for one. Every section that scripts a sentence needs the
conditions under which it fires, and at least one explicit *never*. This is the
sibling of the rule already here: any rule banning a kind of speech gets an
example of the speech still wanted.

**Check what already exists before building it.** Asked on 20 Aug to store call
transcripts so they could be viewed: they had been stored since migration 001,
filled since 8 Aug, and rendered on a live dashboard page the whole time. The
real work was three gaps that made the existing thing unusable -- no summaries,
an unreadable layout, no search. Reading first turned a rebuild into an
afternoon.

**An emergency must leave a ticket, not just a transfer.** Write first, then
transfer — in the prompt, and enforced in `transfer_to_human` regardless of what
the prompt achieved. A transfer is a note in `call_outcomes`; nothing searches
it, no dashboard lists it, nobody is dispatched off it. On 20 Aug a caller
reported a possible fire, the agent transferred without opening a request, and
the day ended with no record of it anywhere a person would look.

**A tool's vocabulary lives in three places and they drift.** The declaration
(`vapi_tools.py`), the handler allow-list (`debt-tools/index.ts`) and the
database CHECK have to be changed together. When the intake agent shipped with
its own transfer reasons, only the first was updated: `emergency`,
`out_of_scope` and `repeated_failure` were unstorable for as long as the agent
existed, and the handler quietly rewrote them to `caller_request` rather than
letting the insert fail. **A fallback that turns an invalid value into a
plausible one is worse than a crash** — it destroys the evidence that anything
went wrong. Prefer failing loudly; where a fallback must exist, make sure no
value the system sends itself can reach it.

**OXS is read-only, forever.** Import from it, never write to it. The API
exposes write endpoints for service calls; they are forbidden. A change a
resident asks for becomes staff work, not an API call. If a design needs an
OXS write, the design is wrong.

**Supabase is the store of record.** Not Google Sheets — that was the pre-4
Aug data layer and is dormant. The old Apps Script deployment still exists as
a fallback in `vapi_sync.py`'s tool-server precedence and should eventually be
retired deliberately.

**This repository is PUBLIC.** github.com/ClixTeam579/homies (TheSuperShyy's
until 23 Dec; the old address redirects). Real resident
data must never be committed: names against phone numbers, debtor lists,
collection reports, call recordings. `.gitignore` carries the specific rules
and the reasoning for each. Check before every `git add`, and scan the staged
diff for phone numbers and key-shaped strings before committing.

**A number from a real call counts too (25 Oct).** Two of Omni's test-call numbers
sat in docs and in a test fixture for three days, because they were committed by
hand, where the housekeeping scan never looks. A scan of the whole push caught
them, and they had to be swapped out of 30 commits.
- Fixtures and examples use the synthetic range (9725099020xx, locally 05099020xx)
  or 03-1234567.
- Before a push, scan `git diff origin/<branch>..HEAD` for every `.env` value and
  for phone and email shapes. A number that reaches GitHub cannot be taken back.

**Nothing dials anybody yet.** No phone number is owned; voice is web calls
only. Every imported resident carries `handed_over = false`, which is what
keeps both queue views empty (`v_debt_call_queue_person` is the call queue —
one row per resident; `v_debt_call_queue` underneath it is per apartment per
month and a runner must never iterate it). Placing real calls needs the four
Omnitelecom SIP values and Homies' company documents, and a real outbound
campaign needs explicit approval every time — prior approval never carries
over. **28 Sep:** Omni may offer only their own dialer and call-log APIs, not a
SIP trunk. Then one press sends one number to their dialer, and it works only
if Omni can forward the answered call to our Vapi SIP address; the agent must
identify the resident (our id as a SIP header, else the caller number, else the
one call waiting) and never guess, because a wrong match discloses one
resident's debt to another. **28 Sep evening: the owner flipped the order** ("lets try that
first instead of escalating on our preferred setup") — the ask to Omni is now
their dialer API, and a trunk is not requested; it returns only if Omni offers
it. The two documents
alone cannot make a debt call: they ring a number and log it, say nothing about
what happens when the resident answers, connect nothing to an outside system,
and hold only placeholders (no real token, campaign or login). An agent login
instead of forwarding is not documented by Vapi for receiving calls, so it is
not to be offered to Omni until Vapi confirms it. The decision, the
final ten-item list for Omni (28 Sep evening) and the build are in
`docs/features/15-call-button/context.md`;
their PDFs are in the gitignored `local/omnitelecom/`, never in the public tree.
The Call button still falls back to the demo agent (the August account's) at the
owner's word ("revert back to the demo one for now"): `VAPI_DEBT_ASSISTANT_ID`
must hold the live debt agent before the first real call. Checked 28 Sep, read
only: that fallback is not on the current Vapi account (404), so a press fails
until the variable is set; Vercel has `VAPI_PRIVATE_KEY` but not `CALL_PIN`,
`VAPI_PHONE_NUMBER_ID` or `VAPI_DEBT_ASSISTANT_ID`; the Vapi account has no
phone number and no SIP credential.

**Money-spending actions need approval every time.** Buying numbers, placing
live calls, anything that bills.

**The n8n instance is shared production** carrying other clients' workflows.
Only ever create new workflows there; never modify, activate or delete
anything that is not Homies'.

**An address is verified against the real list, never taken on trust.** Homies
manages a closed set of buildings — 173 active, 4,092 apartments, mirrored from
OXS into `buildings` and `apartments` by `scripts/oxs_buildings_sync.py`. A
ticket is not filed against a street we do not manage or a flat that does not
exist; `verify_address` is called before `open_request` and the bot says what
is wrong, with the numbers we do manage, rather than "not found". Street +
number is unique across the whole portfolio, so **the city is never asked for**
— the sync re-checks that every run and refuses to write if it stops being
true. Ambiguity is returned for the bot to ask about, never resolved: below the
confidence floor, unmatched beats guessed, because a ticket on a confidently
wrong building reads correct and sends a van to the wrong street. Added
13 Aug.

**That mirror is set to run every hour since 3 Dec (the owner: "lets do every hour so
the bot is up to date"; PR #48, main 33252bb), after twice a day from 1 Dec (PR
#39).** `oxs-sync.yml` runs `oxs_buildings_sync.py --quiet --apply` first, at
minute 17 of every hour, then the residents and the requests. GitHub's cron only
asks for that hour (runs started 2.5 to 13.5 hours late on 2-3 Dec), and it
started none of the first 15 hourly runs (3-4 Dec) and the 16th 21 minutes
late, so until the fix it runs when GitHub gets to it, or by hand (`gh workflow
run oxs-sync.yml`). **Since 6 Dec the hourly run comes from Supabase:** pg_cron job 8
`oxs-sync-dispatch` (migration 046) calls workflow_dispatch at minute 17,
with the token from the vault's `github_dispatch_token`. The first run it
started on its own was at 10:17 UTC. GitHub's cron in `oxs-sync.yml` is one
daily backstop (`47 2 * * *`, PR #50).
- **What starts the sync, and the token rules (6 Dec):**
  - pg_cron starts the hourly sync. GitHub's own cron is only the daily
    backstop; don't put an hourly cron back in the file, or runs come twice.
  - The dispatch token is fine-grained and made on ClixTeam579, the repo's
    owner since 23 Dec, because a collaborator's token can't reach the repo. It
    has Actions read and write on homies only; read alone gets 403
    `actions=write` on a dispatch.
  - In `.env` it is `GITHUB_TOKEN_CLIX`, never `GITHUB_TOKEN`: `gh` takes any
    `GITHUB_TOKEN` over its own login, and this token can do nothing else. The
    old one, `GITHUB_DISPATCH_TOKEN` (TheSuperShyy), is refused since the move.
  - To test a token without starting an import, dispatch a branch that does not
    exist: 422 "No ref found" means it may start jobs, 403 means it may not.
  - Changing the token means updating `.env` and the vault's
    `github_dispatch_token`. The /sync page's Run now would need one on Vercel
    too, as `GITHUB_DISPATCH_TOKEN`; there is none (23 Dec), so it is not shown.
  - A run can end as a failure with no failed step (23 Dec, 05:17 UTC): GitHub's
    own "internal error", which only the job's annotations say
    (`gh api repos/ClixTeam579/homies/check-runs/<job id>/annotations`). The next
    hour's run makes up for it.
  - The key belongs to the repo's owner. If the repo moves to another account,
    the import stops until a key made there is in place and the job's address in
    pg_cron is changed (done for ClixTeam579 on 23 Dec, between two runs).
    GitHub's own schedules, the ones in the workflow files, went on after the
    move with nothing done to them: the first came 6.4 hours later (17:19 UTC),
    with one merge to main in between.
- **A Vercel project can change accounts and keep its `vercel.app` address (23 Dec:
  a test page first, then the dashboard).** Vercel's docs don't say so. The old
  account makes a code (`POST /projects/{id}/transfer-request`) and the new one
  accepts it (`PUT /projects/transfer-request/{code}`, or the link
  `vercel.com/claim-deployment`). It takes seconds. The id, the address, the
  running build, older builds, the Git link and every setting go along, Sensitive
  ones included. The request log does not, and the build machine becomes the new
  plan's default.
  - Whoever holds the code can take the project: it goes to the owner in the
    chat, never into a file or a log here.
  - The dashboard is in the Clix team `clix7` (Pro) since 23 Dec, 11:11 UTC, read
    and changed with `VERCEL_CLIX_TOKEN`. `VERCEL_ADMIN_KEY` reaches only
    TheSuperShyy's projects; of ours that is only `homies-voice-demo`.
  - A Sensitive setting cannot be read back. To compare one, a throwaway preview
    build hashes its settings and prints only same, different or missing.
  - The address with the account's name in it asks for a Vercel login, before and
    after. Nothing of ours uses it.
- **A Vercel project with no app folder set serves the repo's own files to anyone.**
  An old, unused project (`homies`, made 9 Aug, deleted 23 Dec) was linked to the
  repo's root: every push built it, and its address answered 404 on every page but
  gave out files such as `/CONTEXT.md`. The repo is public, so nothing leaked. A new
  project gets its folder (`dashboard`) before its first build.
- **OXS fields are not always strings.** From 2 Dec one building's `number`
  came as a number. `.strip()` on it stopped the tenant import in three runs in
  a row, and nothing was written. Read OXS fields through `str()`. A buildings failure does not stop those two, and
the end gate goes red. Until then only a run by hand refreshed `buildings` and
`apartments`. So a building new in OXS had its tenants in `residents` while
every address tool answered that it is not ours (`number_not_on_street`). On
1 Dec 11 were missing, האלוף נחמיה תמרי 2 and 4 among them (in OXS since 23 Nov;
chat #128). They were synced by hand on the owner's go at 10:51 UTC.
- **A payer stays on the flat they owe on (16 Dec, PR #70).** `residents` has one row per
  phone, and the walk gives a phone on two flats the first one it meets. Until 16 Dec the upsert
  put that flat back every hour, undoing the debt sync's `home` (050), so 49 payers sat on a flat
  they owe nothing on (18 in another building: Yonatan's tenant at צה"ל 20 was missing from that
  building on the Dialer). `OWED_FLAT_SQL` runs after the upsert in the same transaction: a payer
  who owes on no flat their row names moves to the flat they owe most on, with their role there;
  a row on an owed flat is left alone. The Dialer lists each debt under its own flat's address
  (`oxs_debt_flats`), so a payer owing in two buildings shows under both.
- **A phone for an owed flat with none in its debt record (16 Dec, PR #71, migration 054).** GET
  /debts lists renters and owners only, and 41 owed flats gave no Israeli phone, so no charge was
  written. The step "Flat phones" (`scripts/oxs_flat_contacts.py`, after the general-key walks, in
  the gate) reads each such flat's own tenant list (`GET /apartments/:id/tenants?history=true`) and
  keeps the people listed on it now (active, no left-on date; never the building walk, which still
  marks some former tenants active) in `oxs_flat_contacts`; most are managers. debt-tools takes them
  as the flat's payers (`withContacts`: renters first, a manager counts as an owner) and writes a flat
  that was written with no phone again once it has one (`gainsPhone`). The flats OXS has no Israeli
  phone for anywhere are listed under the Dialer's list (`v_oxs_flats_no_phone`): 32 on 16 Dec,
  some with only a foreign number, which the system does not dial.
- **What a run does:** a building OXS disables turns inactive at the next run,
  and the upsert never deletes, so flats OXS drops stay in `apartments`.
- **A refusal is loud and safe.** A duplicate address or an active building
  with no apartments makes the step write nothing and turns the run red; the
  rest still imports. A new building OXS lists before its flats would do this
  until its flats are in.
- **`--quiet` is required in CI.** The Actions log is public, so it prints
  counts and no addresses.

**Warm is not casual: the register is polite and professional, and slang is
banned (27 Aug, owner).** The "sound human" work had put "מבאס" into the
prompt's approved empathy words, and the owner rejected it the first time a
resident-facing turn used that register ("make the response polite and
professional"). Empathy stays — "זה באמת מתסכל", "מצטער לשמוע" — but the bot
sounds like someone at an office desk, not a friend on the couch, even when
the resident is angry or slangy themselves. This bounds every future "make it
human" pass, chat and voice both.

**A question gets a word for the person first, and the word never replaces
the tool (14 Sep evening, owner).** The WhatsApp tap was answered `מה קרה?`
because every dial in the prompt capped length and none set a floor. The
floor lives in the block that owns the caps (the one-question paragraph),
stated as an act: something short of the bot's own, about the thing and
sized to it, never an announcement of understanding. Measured: a floor
without "tool first" made the model talk instead of act and invent a
ticket number. **One emoji, sometimes, is an owner decision** (never the
first message, never beside a reference or amount, a refusal, or danger);
the 27 Aug "no courtesy opener on a tap" note is superseded, it was about
canned lines. **The quoted words for it are "בשמחה", "אין בעיה", "אוי, לא נעים"
since 29 Oct, late (epoch 87, `n8n_whatsapp_gladly.py`).** "אוקיי" stood first and
was said back word for word ("אוקיי, יש לך יתרה פתוחה …", execution 138878), and the
owner called it "a bit unprofessional", as he had a cold "בטח" in the same slot on
23 Sep. The first word of that list is what the bot says, so it is the owner's own:
*"gladly to do so"*. With it, the money rule has the bot tell an amount as what our
system shows (*"based on the system you still have ..."*). **Since 19:37 UTC (epoch 88): a request to
check something gets willingness to check ("בשמחה", "כמובן"), never a word that sounds like the
answer, and Send's "allclear v1" cuts "הכל בסדר / טוב / תקין" in any turn where a tool ran**
(execution 138931 opened a ₪2,000 debt with "הכל בסדר 🙂"; the owner: *"i dont want that to happen
again ever"*). A rule the owner wants kept "ever" goes in code: a blind Claude player given the old
text on 138931's exact input wrote the good reply, so a Claude-played test cannot see the slip.

**Warmth lives in the sentence, never in the fact.** The details pass through
verbatim — building, apartment, reference number, amount, months, status — and
every sentence around them is the model's to write like a person. A warm
phrasing never changes a number, never softens `not found` into *maybe*, never
adds a promise nobody made. Where warmth would cost precision the fact wins with
nothing to weigh: one half is fixed and only the other was ever available. This
is what makes "make it warmer" a safe instruction to act on, and it governs the
voice prompts too when that pass finally runs. Added 13 Aug.

**A model asked for a required field will invent one rather than ask.** Not a
tone problem and not a hallucination in the usual sense: `open_request` needs a
description, so a resident who had said only *"I want to report something"*
produced `description: "דיווח על משהו"` and a `fault_location` nobody had
mentioned. It is the tool schema doing the asking, and the model answering it
on the resident's behalf. So every tool that takes something a resident must
supply needs the prompt to say, in words, **not knowing it is a reason to ask,
not a field to fill** — and any offer to act needs a subject, because "shall I
open a ticket about this" with no *this* is answered yes by people who assume
we understood. Found 25 Aug.

**A prompt teaches by example before it teaches by rule, and the nearest text
teaches loudest.** "Never write X" loses to two hundred lines of X, so a ban on
a habit is only real once the file stops demonstrating it. And the per-message
instruction appended to every resident message outranks the system prompt on
register exactly as it did on content in Aug: it sits closer to the words being
answered. When output has a tic, look there first, then at the examples, then at
the rules. Found 25 Aug, over the em dash.

**And the corollary, which cost six pushes on 31 Aug: a sentence present in a
prompt is a sentence the model will send.** Marking it wrong does not disarm
it — `זה לא משהו שאני יכול לעזור בו` came back verbatim one push after it was
written into the file as a ✗ example of what not to say. Nor does writing the
negative as a described shape rather than a sentence. If a phrasing must not
reach a resident, the only reliable move is that no version of it appears in
the file.

**An example in a prompt is a template, whatever the sentence next to it
says.** This file told the model `אלה דוגמאות ולא נוסח קבוע` three separate
times and the examples came back to residents word for word anyway. A rule
banning repetition **word for word** was satisfied by moving a comma. There is
no wording that makes a complete, sendable sentence safe to show a model: if
it is in the prompt it will be sent, so the only way to stop the reciting is
to leave nothing to recite.

**The intro and its menu are the only fixed text in the system.** Everything else a resident reads is written by the model, including the answer to a menu tap, the answer to a photo with no caption, and the rescue when a guard throws a reply away. Stated by the owner three times; the last four canned sentences went on 1 Sep. **Adding a stock line back — even as a fallback, even on a path that never runs — is reintroducing the thing.**

**Reports to the owner leave in his voice: verb-first bullets (Built/Fixed/Tested...), casual human words, the result inside the bullet, one flat list, no em dashes.** Owner decision of 1 Sep night, given with a screenshot; supersedes the 13 Aug one-clause-no-explanation rule. The canonical spec is in Claude memory (`homies-daily-report-format`).

**The canonical intro sentence carries a wave now:** `היי 👋 כאן מיכאל מהומיז. במה אפשר לעזור?` (owner, 7 Sep; wave only, intro only — button titles are tap-routing keys and stay plain). Every anchor or check that matches the intro must use the new bytes; the old comma form is history.

**Send's expression can act on exactly three things: the reply text, `$('Sort')`, and any MAIN-CHAIN node's output — nothing else.** Two relays died proving it (staticData: a Code-node facility expressions lack; `$()` on an ai_tool node: no main output to read), each hidden by its own graceful catch. The agent's `returnIntermediateSteps` output is main-chain, which is why the menu signal lives there. Corollaries from the 2 Sep layer audit: no instruction layer may forbid what the delivery mechanism requires, no layer may claim system behavior that is not proven live, and when two tools' descriptions both claim the same question, the model flips a coin — write the boundary into both. The owner's two constraints stand over all of it: no keyword triggers on resident input, no templated message text.

**(superseded, kept for the record) A tool-to-Send signal is read from `$('tool')` inside a try/catch, never from staticData.** Send's menu condition learned this in production (exec 22878, 2 Sep): the expression sandbox does not share the Code sandbox's facilities, `$getWorkflowStaticData` evaluated to nothing there, and the graceful-degradation catch hid exactly the failure it was meant to survive. `$()` on a node that did not run throws, which the catch turns into false — that asymmetry is the whole mechanism.

**The options list is three rows, and that is a WhatsApp rendering fact, not a preference.** At most 3 reply buttons render inline; a 4th item collapses every menu into an English 'Choose an item' list button whose label is not ours. A balance row added 2 Sep did this to the owner's greeting and was reverted the same day. Balance is typed, never tapped. The lesson is pinned above ITEMS_3 in n8n_whatsapp_menu.py.

**A lost resident gets the options list, and the decision is layered: judgment first, net underneath.** Owner decision of 2 Sep ("idk" got a warm sign-off and a dead thread; his no-keyword-triggers rule given verbatim). `show_menu` is a Code tool the model calls on judgment; it flags `staticData.menu_exec` with the execution id and `Send` attaches the real rows under the model's own words — one message. When the model recites the flows in words instead (Gemini does, under vagueness), `Send` treats a reply naming 3+ of the four flows as the options message and attaches the rows anyway — the promise-guard doctrine, decide on the reply alone, reading only the bot's output. Not knowing what you need is not needing nothing: the goodbye is for someone actually done.

**Understanding is shown in what the bot does with what it was told, never announced — and the ban is on structures, not phrases.** Owner steer of 1 Sep night ("i was more focused in the robotic repetition like i hear you and i understand"). Three structures are named in the prompt without quoting any sentence: the content-free comprehension announcement, the playback of the resident's own words behind a comprehension verb, and the agree-to-soften opener on a repeated request (explain briefly why it is still missing, or ask differently, instead). The two-step lesson is load-bearing: banning only the content-free version made the model paraphrase the resident back — a rule against an empty phrase invites the padded phrase; target the act.

**A completed matter ends with an offer; a finished conversation ends with a parting; both are described in the prompt as ACTS — offer, thank, wish — never as sentences.** Owner decision of 1 Sep night, replacing the function of the canned follow-up menu two days after its form was removed. The closing paragraph's last clause is load-bearing: after the goodbye, no more questions, or the offer rule re-asks into a parted conversation. Measured 1 Sep late (two real threads + two probe arcs): three completion offers and four outros, no two alike; one outro answered the resident's ערב טוב in kind. That is what "not fixed" looks like when it works.

**The tool schema is a prompt too.** An optional parameter documented as a condition ("only if they asked about one specific apartment") became a three-round interrogation of a resident, invented before any tool had run, and was rationalised as `המערכת דורשת`. An optional field's doc states the normal case first ("almost always empty: the lookup finds it itself") and bans the question it would otherwise invite. Tool descriptions are covered by the memory epoch now (`EPOCH_COVERS['tools']`, via `tools_text()`); parameter docs that live only in live jsonBodies are not — bump by hand when one changes.

**The greeting list in `Sort`'s GREETING regex is the routing table for small talk.** A greeting it recognises gets the menu from the workflow and never reaches the model; one it misses gets clarified at by the model, in whatever register the model picks. English slang joined on 1 Sep after `wassap` was interrogated three times. A reply that contains the canonical intro sentence verbatim carries the menu regardless of `greeted` — an echo is indistinguishable from the intended intro, so it became one.

**n8n staticData is a per-execution snapshot and cannot coordinate concurrent runs.** Loaded when the execution starts, saved when it ends: two overlapping executions never see each other's writes and the last to finish clobbers the rest. `greeted`/`tapped`/`lastBot` work only because their writers finish before the next message arrives. Anything that must be shared across a burst lives in Postgres — the `messages` table, written by `Log inbound` before the wait, is the coordination point for batching. And `messages.id` is a UUID: order by `created_at`, never by id.

**A burst answers once.** The reply branch waits 4 seconds (owner: "3-5"), asks Postgres for anything newer, and only the run holding the newest inbound answers, with the whole unanswered backlog joined. The 200 to Chatwoot, the menu, and the tap handover never wait.

**Not-understanding is admitted, never repaired by a guess; nothing unasked enters a reply; a tool's silence is a fact the model does not fill.** Owner decisions of 1 Sep evening, after nine digits produced nine invented menu options, one real handover, and a recital of the facts list. The emergency numbers are scoped on their own facts line: for someone in immediate danger, and no one else.

**"Nothing is templated" has a precise meaning here, and a boundary.** No stored sentence exists that can reach a resident except the intro and its three menu rows — checkable, because only `Send` and `Send menu` put words on the wire, so a fixed string ships only via an assignment to `text` or `menu`, and the only one left is `said(MENU.content)`. What the guarantee does NOT promise: a model at temperature 0.6 given an identical short input will occasionally converge on identical wording (measured 1 Sep: 27 replies, one such repeat, across two numbers with no shared memory). That is not a template and the fix for it, if the owner ever wants one, is temperature — not a rule asking for variety, which is how the 66k prompt happened.

**The agent's memory is a second source of instructions, and it outranks the prompt, because an example beats a rule.** A live buffer holds the resident's turns, the bot's replies AND the bracketed context injected at the time, all presented as how this conversation goes. So a behaviour fix does not reach anyone who has talked to the bot before: on 1 Sep a tap answered **byte-identically to a reply from 58 minutes earlier**, nineteen minutes after the fix went live, out of a 36-message buffer holding three verbatim demonstrations of the bug. **A change that does not bump `MEMORY_EPOCH` has shipped to new numbers only.** Simple Memory lives in the n8n process, so bumping the session key is the only way to discard a buffer; `check_memory_epoch()` now refuses the deploy when the prompt or the injected template has moved and the epoch has not, the same way `check_greeting()` refuses when the menu and the opener drift.

**`probe_whatsapp.py` cannot see any of that**, because a fresh number has no buffer. Twelve clean probes and one broken live conversation were both true at the same moment. To test behaviour a resident would actually get, build history on one number first.

**The context injected into the agent node carries STATE AND FACTS. The prompt carries judgement.** A clause there that says what to write becomes the sentence the model writes: on 1 Sep one telling it to report the handover "in your own wording" produced the same two opening sentences on three different menu taps, which the owner read as a template and was right to. **A template written as an instruction is still a template.** The node was built on this rule and its own comment states it: an instruction there is a second prompt nobody reads beside the first. Facts also fail safely, because a wrong fact is caught by a probe and a wrong instruction is obeyed.

**Anything the injected context asserts must be gated on the same field the routing reads.** The handover claim is gated on `tap === 'human'`, which is what `Human tap?` tests, so the claim and the transfer cannot disagree. It was gated on `tap_now` for a day, which is true for all three menu rows, and the bot announced a handover on two rows that never had one.

**On this n8n, `executionOrder: v1` schedules a node's branches by their POSITION on the canvas, not by the connections array.** A branch placed lower runs later, and an earlier branch that throws ends the run before it. So the canvas is not a diagram of the flow, it IS the flow's order: **anything that must happen — a handover, a write — belongs physically above anything that can fail.** Cost two probes and a wrong diagnosis to find.

**A prohibition that quotes the phrase it forbids supplies the phrase.** The bullet saying `אין צוות שנמצא בדרך` used `בדרך` twice and the bot answered `עזרה בדרך`. Second time this exact mechanism has cost a day — the gendering line that named `את/ה` made slash-forms explode. **State the positive fact, put it where behaviour lives rather than in the lookup list, and let the absence do the work.** What replaced it is one frame, `אתה מדווח מה כבר נעשה, לא מה עומד לקרות`, which covers a whole family of invented promises without naming a single one of them.

**A tool description is read at the moment that tool is chosen, and nowhere else.** Telling `transfer_to_human` to go back and open a ticket afterwards did nothing, because the address arrives two turns later and by then the model is not reading that text. Moved into `open_request` it worked immediately. **An instruction about what to do LATER belongs on the tool that acts later, or in the prompt — never on the tool being called now.**

**An enum is prompt text, and one wrong-but-valid word can disable a safety net silently.** `transfer_to_human` offered `distress` beside `emergency`; the emergency backstop that writes a ticket when a handover leaves no record fires only on `emergency`, so the word that best described a hurt resident was the word that skipped the net — stored without complaint, reported by nothing. **When a guard keys on one value, no sibling value may describe the same situation better.** Fixed by removing the word from the channel that misused it, not by widening the guard, because the voice agent means something else by it.

**If the bot can claim it, the facts block has to deny it.** It told a resident the team was on the way. Nothing said otherwise — there is no dispatch, and no sentence anywhere said so — so the model supplied the most reassuring thing that fitted. A capability the product does not have needs a stated fact, not a rule; it sits with office hours and the emergency numbers, and it is one line.

**Never ask an n8n tool node whether it ran; ask the reply.** `isExecuted` is spuriously true and `.all()` throws from inside a downstream If — one makes a guard useless, the other makes it fire on everything, and both shipped on 1 Sep. The honest signal is in the output itself: a reference number exists only because the tool returned one, and ours have a fixed shape, so a claim without one is a phantom. **Guard on evidence the model could not have fabricated, not on workflow introspection.**

**An instrument that reads the wrong node will hide a working guard and invent a broken one.** `probe_whatsapp.py` read the agent's raw output, but three nodes can replace a reply before it is sent. Any tool that reports what the bot said must read the LAST writer, and the last run of it. One step stays outside it (30 Sep): Send's own greeting cut. On a probe, Send 404s against the invented conversation, so the probe prints the reply as it entered Send, before a greeting after the menu is cut and before a name is dropped mid-conversation. A second greeting in probe output right after the menu is therefore not what a handset gets; the rules check's greeting cases are the proof for that step, and a handset is the only proof of the whole chain.

**A fix that makes the output worse gets rolled back, not supplemented.** On 1 Sep three changes were made to stop the bot repeating itself; the third made messages longer, switched the tic from singular to plural and brought markdown back. It was measured offline, reverted, and never reached live, and the prompt finished the pass the same size it started. **Adding a fourth clause to correct the third is how the 66k version happened.**

**One default beats a menu of options.** Told the neutral forms available in Hebrew — plural, infinitive, or rephrasing around the event — the model got it right once in three. Told simply to address the resident in the plural, always, it got it right four times in four. **Every option is a decision to get wrong once per sentence**, and a prompt that offers choices is asking for that decision every time. Pick the default and say only that.

**Naming a failure mode teaches it, and this survives the rewrite.** The stripped prompt's one gendering line said not to solve the problem with a slash mid-word; the replies came back full of slashes, including on the bot's own verbs. Removing the mention was necessary and not sufficient — the positive default was what fixed it.

**Where a fact goes decides whether it works.** The owner's correction that
handovers go to *department representatives* was written into the prompt's
facts list and changed nothing; moved verbatim into `transfer_to_human`'s
description it took on the first probe. A reference bullet at the bottom of a
prompt is background the model reads once; a tool description is read at the
moment it decides to act. **Ask which moment the model needs the fact, and put
it there.** Same for length: a channel fact about WhatsApp did nothing, a line
in `open_request` fixed mid-conversation replies but not the opening one, and
only extending the tap fact — *the tap already tells you what they want, so
what is missing is what happened* — removed the four-point form.

**Behaviour belongs in the tool descriptions, not the prompt, and the reason is
mechanical.** Tool descriptions are English; the bot answers in Hebrew. There
is nothing in them it can copy into a reply. When the emergency protocol was
deleted the bot stopped transferring anybody — zero in six runs for somebody
shut in a lift — and moving the same requirement into `transfer_to_human`'s
description fixed it without putting a single Hebrew sentence back in front of
the model.

**The prompt was never the only prompt.** The agent node injects its own
instructions on every message — 1,473 characters of them until 31 Aug,
including the whole offer script — and the `Sort` node answers greetings, menu
taps and media with canned Hebrew the model never sees. **Anyone auditing what
the bot says has to read all three**, and reading `prompt.md` alone will
mislead them.

**When a model behaves erratically on one path, check whether its tool
definitions contradict themselves before blaming the prompt.** On 31 Aug the
live prompt opened an ordinary ticket correctly **1 time in 3**, and the two
failure modes were stalling: re-asking an address just given, or writing
`אני פותח קריאה` and calling nothing. It read as prompt bloat. It was
`open_request` arguing with itself — its description said there is no step
before it, two of its own `$fromAI` parameter docs said to verify the address
first. Deleting those two strings took it to **8 in 9**. **A model given an
instruction it cannot satisfy does not error, it stalls**, and a stall looks
exactly like a badly written prompt.

**Prompt size is still measurable, and the measurement is worth redoing.** The
same run showed the live prompt reciting its worked examples near-verbatim
across three runs of the lift, gas and hesitancy arcs — it is a lookup table on
the paths it has entries for. And the balance section, ~45 lines, tied exactly
with a one-line rule and with nothing at all, because `get_balance`'s own
description already carries the identity check. But the headline finding of
that comparison was contaminated by the tool bug and should not be quoted.
**What did hold: constraints without craft are useless** — told not to gender
the resident and given no idea how, the 1,564-char prompt invented `את/ה`
slash-forms and sounded like a government form.

**A short prompt leans on tool descriptions far harder than a long one.** With
the rules gone, the tool text is most of what the model has. So a harness that
sends stale tool definitions measures the wrong prompt — and `wa_prompt_chat.py`
was doing exactly that until it was pointed at live. **Anything that reads the
bot's configuration should read it from live, not from the script that built
it**, because the script is behind in at least three places and nobody notices
until something is measured against it.

**A live probe cannot show you which tools were called, and that hid a real
defect for two days.** `probe_whatsapp.py` reads replies off the executions; it
says nothing about whether `transfer_to_human` actually fired. The first
offline run found the gas path announcing a transfer it never made, with the
`Promised a transfer, made none?` node silently covering for it. **When a guard
node exists, assume it is load-bearing until proven otherwise** — its whole job
is to make a failure invisible.

**A list of banned phrasings teaches the phrasings, not the boundary.** The
emergency block forbade three ways of rating severity; the model avoided all
three and wrote a fourth. Bans that enumerate need a **test** the model can
apply to a sentence it has not seen — here, "if your sentence rates how bad the
situation is, it is out". This is the same failure as the ✓/✗ lists, one level
up: enumeration cannot cover a space, and the file keeps trying.

**Naming what they feel is not rating the danger, and a prompt that forbids
both forbids warmth.** Written carelessly, a severity ban and the concern rungs
cancel each other out. "This sounds frightening" is about the person and is
always true. "This is dangerous" is a verdict on the hazard, which belongs to
the resident and the emergency services. **Only the clinical verdict is worth
banning** — life-threatening, all-clear, or a named cause. Banning ordinary
concern was an over-tightening, and it is recorded here because it looked
principled while being wrong.

**The proposed prompt rewrite failed twice, by two methods, on two agents.**
It arrived with a diagnosis of constraint overload and model paralysis. This
session probed the WhatsApp bot live and found the four claimed contradictions
wrong on the mechanism; the voice session drove the candidate text itself with
`prompt_chat.py --file` and watched it reproduce the original complaint almost
word for word, asking a trapped caller which apartment they live in. **Treat it
as settled** unless new evidence arrives — and note what settled it was running
the text, not arguing about it.

**Every worked example in this prompt was a single message, and the failures
are multi-turn.** That asymmetry explains a week of results: first replies read
well and second replies repeat the question, forget the transfer, or answer a
frightened person with a form. A resident trapped in a lift went three turns
with no `transfer_to_human` while every single-turn probe of the same words
passed. **The fix was the file's first two-turn example** — specifically one
where the resident does *not* answer the question, which nothing here had ever
shown. Probe arcs, not messages.

**And a tone rule must never decide whether somebody gets a human.** The
concern rungs are about how warm the sentence is; when one of them also said
what to ask next, it silently pre-empted the emergency protocol, because the
protocol never mentions the words that rung used. Keep the decision and the
register in separate blocks, and have the register hand off explicitly.

**One send per case measures the best case and nothing else.** The owner
caught a cold reply ten minutes after a push whose three verification probes
had all passed. Model output at temperature 0.6 has a spread, the resident
meets a random draw from it, and **what matters is the floor**. A behaviour
change is not verified until the same message has been sent at least three
times.

**An example that contradicts the rule beside it is the one that wins.**
Twice in one day: a generic concern line among four specific ones, and a
question that dropped the resident's word while the rule above it required
carrying it. Both were recited three runs of three. **Every example in a block
must demonstrate the rule**; an exception cannot sit loose among them, it has
to be labelled as the exception.

**And examples must show the language crossing.** Residents write English and
are answered in Hebrew by design, so a block whose example headers are all
Hebrew silently excludes every English message — `im stuck!!!` matched nothing
and fell through to the file's defaults.

**Every path in the WhatsApp prompt assumes the resident describes the
problem, and somebody in trouble cannot.** `im stuck!!!!` has no fault, no
place and no detail, so every rule keyed on what they said had nothing to work
with and produced the shortest sentence available. **A message can be urgent
and thin at the same time, and thin is not the same as uncooperative**: the
exclamation marks are the content. Asking such a person to describe what
happened is the worst available reply.

**And `where do you live` is a records question while `where are you now` is a
rescue question.** They sound alike and read completely differently: one says a
file is being opened, the other says somebody is coming. The prompt only had
the first, which is why every trapped resident got asked for their flat number.

**A prompt full of rules that cap a behaviour has no way to ask for more of
it.** Every warmth rule in the WhatsApp prompt was a ceiling — one containment
word per conversation, none is fine, not sorry yet, don't be shocked by a dead
bulb — all correct, all written against a bot that over-apologised, and
together they meant a resident who wrote that they were trapped got the cheapest
word in the language. **When a dial only turns one way, the answer is a floor
that scales, not another cap.** The scale now has a rung for when it happened
to the *person* rather than to a thing of theirs, and it is the rung the other
rules defer to.

**And raising helpfulness produces fabrication as a side effect, reliably.**
Told to care about the person and given a step reading "basic agreed
precautions", the bot invented a distress button and a guard post for a
resident stuck in a car park. Nothing in the file was false; the gap was
filled with something plausible. **Any instruction that widens what the bot
may offer needs a matching sentence about what it does not know** — here, that
it knows nothing about the physical building, and that caution is about the
resident's body, never about equipment.

**One block owns one decision, and a local exception cannot outvote a general
rule that is stated three times with examples.** On 31 Aug a hesitant resident
got a reply assembled entirely from approved text — the openers list, the
register table's good column, and the headline invitation example — while the
exception telling the bot to do the opposite sat once, fifty lines away, in
another section. Two rounds of adding rules changed nothing. The fix was to
move the exception **into** the block that owns the decision and delete the
rival, so there is one place to read and nothing to outvote. When a rule keeps
losing, look for the block that is beating it before writing it a third time.

**And a word approved in the general register cannot be un-approved from a
distance.** `אין בעיה` is blessed twice as ordinary spoken Hebrew; banning it
inside one branch did nothing. Scoping it where it is approved — it answers a
fact received, not a person who has just said something is hard — is what held.

**A ✓ example silently repeals a ✗ list.** The invitation block's first worked
example opened `בטח, אשמח לעזור` while `אשמח לעזור` sat on this file's own
list of things only a bot writes — and examples outrank rules at any distance,
so the ban lost on the most-travelled path in the file. When a ban keeps
leaking, grep the approved examples for it before writing the rule again.

**A contrast pair is not a sendable phrase; a written-out phrase is.** The
do-not-say rule has an exploitable middle: `"תוכל" מול "תוכלי"` never leaks,
because neither half is a message, while `תוכל לכתוב` sitting in the prose as
an example of the leak was sent to a resident verbatim. Teach the shape with
pairs or with a test the model can apply; never with the finished phrase.

**But strip examples only where the reply has to be tailored to the person,
and only where a single message is the whole conversation.** Ingredients — a
table of what to convey instead of a sentence — held for a first message and
dissolved three turns deep, where the model reverted to its defaults. Worked
examples survive context; tables do not. Where the two conflict, the reciting
is the smaller defect: similar reassurance to two residents beats a brush-off
to one.
This is the distinction, and getting it backwards makes things worse. Where two
residents would notice they got identical words — a hesitation whose *worry*
differs, an acknowledgement of what someone just told you — a fixed sentence is
actively wrong, and the fix is to replace the example with what the message must
**convey**: a table of content per case, and question *directions* rather than
question texts. Where the reply is generic by nature — declining an off-topic
question, which nobody receives twice — the single example is the only thing
carrying the register, and removing it leaves the model's own default, which is
corporate mush. Three pushes made that branch worse before it was put back.
**Recitation is a defect only where somebody would notice the repeat.**

**A canned line cannot be fixed by editing the prompt.** Menu taps are answered
by the workflow with no model round trip, so those strings drift out of step
with the prompt silently and survive every prompt pass. A reply that will not
change is the signal. Where a fixed string and the prompt say the same thing,
they are two copies and both get edited, which `check_greeting()` already
enforces for the opener and nothing enforces for the rest. **Three copies for
the status button, done by hand on 26 Aug:** `TAP_LINE` in
`scripts/n8n_whatsapp.py`, the `TAPPED` map inside the live `Sort` node, and
the sentence quoted in the prompt's own status section. Push those by patching
the live nodes in place; `--apply` overwrites a workflow that is ahead of the
repo script.

**Nothing compiles the scripts, so run `python -m py_compile scripts/*.py`
before committing one.** `vapi_mock.py` was a `SyntaxError` for twelve days
from 18 Aug -- two comment lines lost their `#` -- and two later commits touched
the file without noticing. There is no test suite here and no CI step that would
have caught it; the only reason it surfaced is that a patch to the file failed.
A script in this repo is usually run by hand, months apart, which is exactly the
condition under which a broken one stays broken.

**One real value, one env var, everywhere.** The office line is 077-6687949 and
it is read from `HOMIES_CALLBACK_NUMBER` with that as the fallback -- in
`dashboard/lib/call.ts` and now in the four Python scripts that used to hardcode
`03-1234567`. A placeholder is safe in a simulation and dangerous in
`vapi_call.py`, which dials for real, and the two look identical in a diff.

**Hebrew is the product; the English twins are not.** Owner's direction,
30 Aug: work the Hebrew and leave English alone — the two operate differently,
so a change reasoned out for Hebrew prosody or Hebrew grammar does not become
an English change by translation. This overrides the older instinct to keep the
pair in step sentence for sentence. The twins are frozen comparison instruments
that nobody outside this project hears; `parity()` still runs on them and still
passes structurally, which is all it was ever asked to do. Related:
[[hebrew-is-not-a-translation]] — carry the meaning, then pick the words that
language really uses.

**A fact the agent reads aloud is stored in its spoken form, not its written
one.** A phone number goes in the prompt as `אפס שבע שבע, שש שש שמונה, ...`,
never as `077-6687949`; an email as `אופיס שטרודל ...`, never as an address.
**The office email has two spoken forms (26 Nov, the owner):** in one go (`... נקודה קו נקודה אִיל`), and
slowly with the name spelled for whoever asks again, then an offer to send it on WhatsApp
(`send_email_address`). A Latin letter written as its Hebrew name is guessed by the voice: "איי, אל" for
".il" came out as "al". A word the language really uses (קו, אִיל), pointed, is safer than letter names.
The model is told to hand these over verbatim, so whatever form the prompt uses
is the form that reaches the voice — and a numeral does not reach it intact.
Vapi's formatter cuts any number above `numberToDigitsCutoff` (default 2025)
into single digits separated by full stops before the voice sees it, and our own
tail pad then adds 300ms after each one. That is what broke the office number on
30 Aug. `vapi_mock.py` had used the spoken form for the verification email since
long before, with the reason written next to it; nobody had carried it across.

**The pad is not the bug, but it doubles one.** `PAD_RULES` in `voice_guard.py`
appends 300ms to every chunk ending in a full stop, and it earns its place —
Cartesia leaves 43-135ms of tail and the teardown lands inside the last word
without it. It also amplifies anything that produces many small
sentence-ending chunks. When a turn sounds slow, find what is generating the
full stops before touching the pad.

**Punctuation in a voice prompt is performed, not read.** Every comma is a
pause the voice takes and every full stop is a falling ending, so what looks
like a formatting choice in the text is a timing instruction in the audio. This
has now bitten twice: prose in Aug (a sentence synthesised in pieces, each with
its own ending) and digits on 30 Aug (`1, 0, 0, 1` heard as four separate
words with gaps, reported as "very slowly and bugging"). **Write the punctuation
you want to hear.** Digits run together inside a group, one comma between
groups, never a full stop inside a number. A rule that says "say it clearly"
and a rule that says "put a comma after each digit" are not the same rule, and
the second one is the only one the voice can obey.

**A number that is a quantity is a word; a number that is an identifier is
digits.** Apartment 12 is דירה שתים עשרה and 450 is ארבע מאות וחמישים
שקלים; a reference or a phone number is digits. The intake prompt had the
apartment on the wrong side of that line until 30 Aug.

**The same is true of the voice agents' opening, and only grep keeps the
copies together.** The spoken first line is a fixed string Vapi plays before the
model is invoked, so no prompt rule reaches it. On the Hebrew side there are
three: the `## First message` fence in `docs/assistant/demo-inbound.md`, the
`### הפתיחה` blockquote in `docs/features/10-debt-followup/prompt.md`, and the
`"first"` string in `scripts/prompt_probe.py`, which opens every probe run and,
left stale, scores a conversation the agent no longer has. All three are silent
when wrong. Grep the old line before declaring the change done.

**Nothing on the English side forces a touch, and believing otherwise cost an
edit on 30 Aug.** `vapi_en.py` carries a substitution table that used to refuse
to ship a twin whose Hebrew had moved. `englished()` has short-circuited to the
frozen files under `docs/assistant/en/` since 25 Aug, so that table has not run
since and guards nothing.

**The voice's gender and the prompt's gender are one change, and it has now
been argued in both directions.** Hebrew marks the speaker's gender on the
verb, so a male voice reading `מדברת` is a grammatical error in every sentence
the agent has, not a stylistic mismatch. Feminine until 7 Aug (voice Leah,
מיכל), masculine since (Cartesia "Eyal", מיכאל) at the client's request. A line
arriving in the wrong gender is a slip to raise, not a decision to infer — the
cost of guessing wrong is nine passages and a voice swap.

**Correct, short and cold is still a defect.** The status button used to answer
`בטח. מה מספר הקריאה?` -- accurate, two clipped fragments, and no word in it
saying anybody is going to help. The owner read it as rude. A request for
information lands on somebody who has just asked for help, so the sentence
offers before it asks. And **a resident who replies "which number?" is not being
difficult**: most call once a year and do not know a reference number exists.
Say what it is and where they saw it, and give the other route in the same
breath.

**The Hebrew assistants are instructed in Hebrew; the English twins are not.**
Decided 25 Aug, and true of both Hebrew agents since 26 Aug -- debt from
`docs/features/10-debt-followup/prompt.md`, intake from
`docs/assistant/demo-inbound.md`. Fixed lines the agent speaks are carried
through verbatim when a prompt is rewritten, never re-translated, because they
are already the output. **Which also bounds what the change can do:** the
spoken fixed lines were always Hebrew, so rewriting the instruction cannot
alter them; what it moves is every sentence the model composes for itself.
And the twins are no longer derived from each other: `vapi_en.py` used to build
the English one from the live Hebrew and refuse to ship on a mismatch, which is
what kept them saying the same thing. **Changing one prompt now requires
changing the other by hand** -- but since 26 Aug something does fail if you do
not. `parity()` runs on every `vapi_en.py` path and refuses to write a twin that
has drifted, comparing heading count and level order, snake_case identifiers,
untranslated facts, and bullet and step counts. It does not fail on tables: the
Hebrew gender tables have no English counterpart and their absence is correct.
**It is weaker than the table it replaces** -- that could not ship a twin
missing a sentence; this notices a missing section, rule, code or fact.

**A same-language prompt bleeds into speech, and that is the cost of writing
the prompt in Hebrew.** Measured 26 Aug with `prompt_probe.py`: the Hebrew
intake prompt made the agent say `מה היה בנזילה?` (the missing-parcel example
applied to a leak) 4/4, `מתי זה ייקח` (question word swapped, verb left behind)
4/4, and `בוא נראה` 2/4 — a form that appears in the prompt ONLY in the column
of things it must never say. The English prompt produced none of the three.
When the instruction is in English, the change of language is itself the
boundary between what to think and what to say; in Hebrew there is no boundary,
so **every example, every forbidden form and every fixed line is also a
candidate sentence.** Write them so they cannot be lifted: name the forbidden
column as forbidden, bind an example to its case, and say which words move
together. All three went to 0/8 that way.

**The English agents cannot have the problem the Hebrew ones had.** Their
prompts were written in English and their output is English, so nothing is
rendered between instruction and speech. An English prompt driving a Hebrew
agent is the failure mode; an English prompt driving an English agent is not,
and rewriting their prose would improve nothing.

**A required beat needs its purpose written down, not just its name.** Beat 3
of the debt call was mandatory for a week and specified only as "anything
else?", so the model produced the most literal reading of that phrase and asked
the resident what else they wanted from it. Naming a beat says when to speak;
only its purpose decides what the sentence is for. The closing question asks
what is unclear, because the one thing that beat exists to catch is a resident
who did not follow the amount and would otherwise put the phone down confused.
Decided 25 Aug.

**A voice transcript is evidence of what a recogniser heard, not of what was
said.** Bot lines are built by transcribing the assistant's own audio, so
garbled Hebrew in a transcript says nothing about the model or the voice until
it is checked against `Voice cached` and the `Model output` events in the call
log. Before concluding anything about what a voice agent said, read the log.

**And establish whether a fault was heard or seen before explaining it.** That
same question on 25 Aug was answered with a confident acoustic-echo diagnosis,
written up and committed, while the owner was on headphones and typing -- a
fact one question would have surfaced, and which made the whole explanation
impossible. A symptom reported from a demo surface can be an artefact of that
surface.

**A line reported as robotic is not always a tone defect. Pull the turn before
rewriting the sentence.** `אני מבין. על מה אפשר לעזור?` was reported that way on
26 Aug. Execution 9798 showed the resident had tapped the status button, been
asked for a reference number, and answered `אין לי` -- so the reply was not a
stiff sentence, it was the bot discarding the thread and starting over. Warming
the wording would have shipped the same failure in a friendlier voice. The
executions carry the resident's own message beside the reply and cost nothing to
read; guessing at the missing half is what produces a fix aimed at the wrong
thing. Same shape as the acoustic-echo diagnosis above, and the third time this
week that reading the evidence changed what the fix was.

**And when a prompt fix does not take, check that the model was in the
conversation at all before rewriting it again.** The same `אין לי` came back
unchanged after the prompt was fixed and deployed. The prompt was fine — live
and byte-identical to the repo. **The Sort node answers four things itself: the
menu, both tap lines and the attachment line. None of them run the agent, so
none of them are in the agent's memory** — and that list is the *entire* extent
of word-matching in this system. There is no intent classifier and no keyword
routing on anything a resident says; every other decision is the model weighing
prose against prose, which is why a behaviour only changes when its rule beats
the text around it rather than merely existing, and the model met `אין לי` as the
first thing anyone had ever said to it. No prompt rule can survive that, because
every rule about a flow is conditioned on being in the flow.

**A flag fixes the case it was written for; the sentence fixes the class.** This
hole has been patched three times, twice with a boolean — `greeted` on 12 Aug,
`tapped_open` on 25 Aug — and each patch left the next canned line uncovered,
including one whose kind the code was already storing and never read. What the
model needs is not a fact about the flow, it is **the turn the resident is
answering**, so `said()` now carries the line itself out of the one place all
four leave the node. **The rule for anything added there later: a line the
workflow speaks is a line the model must be handed**, and the way to make that
survive a forgetful afternoon is a single choke point rather than a convention.

**Brand assets are derived, and the derivation is the record.** Everything the
dashboard shows of the logo — the login lockup, `app/icon.png`, the apple
icon — is cut by script from `Homies-Logo.png` at the repo root, which is the
one file the owner supplies. Regenerate from source on any change; never
retouch a derived file, or the next regeneration silently undoes the edit.
Two judgements that took a wrong crop each to learn: **pick the crop that
survives the size** (the roof mark is the favicon because it is the only part
of the logo legible at 16px — a shrunk wordmark is not a smaller logo, it is
noise), and **look at every generated image before shipping it** — the first
roof crop carried the letter-tops of the wordmark and an edge sliver, and no
build, type-check or probe can see inside a PNG.

**And the dashboard has two themes, so an asset that carries its own colors is
two assets.** `prefers-color-scheme` splits every ground in this app; a logo
whose wordmark is dark needs a dark-theme variant with that wordmark
recolored, served by `<picture>`, or it vanishes for half the audience — the
first dark attempt shipped navy-on-navy and only a preview caught it. **The
preview that counts is composited on each theme's own ground color**, not on
a checkerboard: transparency being correct says nothing about legibility.
Same rule as the token contrast checks — measured against both themes, every
time, because an eye on one theme cannot clear the other.

**A login wall must be tested from its own public page's point of view, not
only the pages it guards.** The wall that correctly bounced every dashboard
page also bounced the login page's own logo — a subresource request carries no
special status, so /homies-logo.png was 307'd to the page displaying it and
rendered as a broken image. The probe that proved the wall up ("/ redirects,
/login answers 200") could not catch it, because it fetched pages and not
their assets. When adding any blanket intercept, enumerate what the PUBLIC
side loads — images, fonts, manifest — and verify those URLs answer 200
logged out; the exclusion belongs in the matcher by extension, and the data's
guard stays RLS, not the redirect.

**"OXS is read-only" stands, and the night it was briefly breached is the
reason it now has teeth.** A ticket mirror (open_request → POST
/service-calls) was built, tested against the live API, and deployed on the
strength of a capability question — which is not consent, as the owner made
plain within the hour: *"i told you not to do any shit to oxs."* The mirror was
OFF for a month on that basis; a plain function deploy deletes its key, and
only the explicit `--oxs-mirror` flag enables it.

**Reversed, narrowly, on 24 Sep** — *"from now on i want to open a ticket it
should be opened in oxs as well, for the phone number whenever i send some
report using the +63"*. That is the kind of answer the paragraph below asks
for, so the flag was passed. It is **scoped to one number**: `oxsMirror()` now
also requires the reporter to be on `OXS_MIRROR_PHONES`, which holds the
owner's tester and nothing else. Every real resident's ticket still stays out
of OXS, which is the 26 Aug rule surviving everywhere it was ever about. Both
gates travel together — a plain `--apply` deletes the key AND the allow-list —
so the mirror cannot come back half-on. **Widening that list is another
decision of the same size as this one; do not add a number to it because a
test would be easier.** A ticket the live mirror missed is pushed with
`scripts/oxs_mirror_backfill.py`, one at a time and only for a number already
on the list — backfilling is not a second decision, but widening is.
*Widened on 11 Nov, on the owner's word, to flats 1 and 3 of the test building:
four numbers. See "The OXS copy list holds four numbers" near the top.*

**The mirror only creates; nothing of ours updates or closes a call in OXS (counted 10 Nov).**
53 of our tickets hold an OXS `_id`, all from the +63, all WhatsApp, all בר כוכבא 23, and read
back from OXS (GET only) all 53 are open there. In our table 36 of them are `cancelled` and 1
`resolved`: that never reached OXS, so staff see 53 open calls in that building. Count them by
`oxs_ref` holding a real `_id` (not `standing_order` or `partial:*`) and match the ids in
`GET /service-calls?buildingId=…&status=open|close`; the text marker sits in
`serviceCallData.description`, not `description`.

**A third gate, by ticket type (5 Nov), built OFF.** Yariv asked in the 4 Nov
review for every elevator report to open in OXS, classified as elevator.
`OXS_MIRROR_TYPES` lists the types that go in for ANY reporter, test prefixes
excepted. An entry is a type for every channel (`elevator`) or one channel's
(`whatsapp:elevator`): the owner, 5 Nov, wants each change on the chatbot
first and the phone agent after. It travels like the other two: it is pushed by `--oxs-mirror` only when
`.env` names types, and deleted otherwise. **Setting it is the same decision as
widening the phone list:** it needs the owner's go in so many words, and the
recommendation is to wait for go-live, because testers on the UChat number would
otherwise put test elevator calls into real buildings. Every mirrored call now
carries OXS's own category (`OXS_CATEGORY`, keyed by `requests.type`). And
`oxs_requests_sync.py` resolves our own ticket when staff close its call in OXS,
which is what sends the resident the closed-ticket message.

**Being on the allow-list is not the same as being mirrored, and on
27 Sep the difference was five tickets.** Both gates had been open since
24 Sep and exactly one of the tester's seven tickets carried an
`oxs_ref` — the one backfilled by hand. THREE code paths insert into
`requests` and only `open_request` called `oxsMirror()`; the five missing
tickets had all come through `send_payment_link`, which files its own row
and had never learned to mirror. **A gate that is open proves nothing
about a path that never reaches it** — so the question to ask of any
"the mirror is off" report is which handler wrote the row, not whether
the secret is set. `grep -n 'from("requests")' ` answers it in one line.
`rescue_request` is the third path and stays out on purpose: `type: null`,
`status: needs_review`, nothing classified it, and an unclassified ticket
is the wrong thing to put in a dispatcher's queue.

**A resolved ticket is not mirrored either, and that is a judgement worth
knowing about.** `send_payment_link` files *resolved* when the link
reached WhatsApp and *open* when it did not. OXS has no status on create,
so a mirrored resolved row would arrive in the client's queue as a live
job that is already done — the exact noise the 26 Aug shutdown was about.
Only the open one travels. It is one `if` if the owner wants both.

A name sent
back to OXS must have COME from OXS (`source='oxs'` + `oxs_ref`); our own demo
rows never travel outward, and no match means no name rather than a guess. **A standing rule is reversed by an
answer that could not mean anything else, never by momentum** — and when a
promised safeguard turns out not to exist (the "dummy building" — there are
none), the work stops and the question goes back, rather than the safeguard
being quietly downgraded. The dormant machinery is documented in HANDOVER; its
mirror and the importer's reflection-skip are one mechanism and may only be
enabled or removed together. What remains true either way: the API refuses
write-scope keys for every module except service_calls, and the old docstring
asserting "no writes exist" outlived the API that made it true — a policy
carried in prose outlives its facts.

**A re-lock is only as complete as the list of what was opened.** Demo mode
opened three things (read policies, one column write, one RPC execute), and
only the first was written down in the migration that promised the re-lock.
When opening access "temporarily", every grant goes in the same file as the
plan to close it — later grants to the same role belong beside it, not in
their own migrations, or the re-lock closes one door of three. And the
reverse of dropping an anon write is CREATING the authenticated write, or the
feature the write served breaks silently for exactly the people who log in.

**A pronunciation instruction is testable before it ships, and the test is one
TTS request.** Whether Cartesia obeys nikkud was measured, not assumed: the
same sentence pointed masculine and feminine renders as different audio
(uncorrelated waveforms), so a prompt telling the model to point לָךְ is a real
lever and not a hope. The complement of the chat-side rule: **in writing,
unpointed לך marks nothing; in speech the engine must pick one — so chat drops
the mark and voice adds it.** The two rules come from the same fact about
Hebrew and go in opposite directions; carrying either one into the other
medium breaks it.

**An exception written far from the rule it overrides does not exist.** Proven
twice on 26 Aug: the `אין לי` fix, and then the transfer-context flow, where
"what arrives after a handover is context, not a request" sat in the transfer
section while the complaint rule 300 lines away kept opening tickets from it.
The model obeys the rule at the point of firing, so **the exception is written
inside the rule it excepts** — in both places if two rules fire — with a
cross-reference back to the full story. A precedence claim ("this beats every
other flow") helps but does not substitute.

**When the log runs out, take the sentence out of the call.** The clipped-last-
word report had nothing left in the call log — no interruption, no error, no
recording — and was settled by synthesizing the exact sentence through Cartesia
directly and measuring the waveform: speech ends 43-135ms before the audio
does, at full amplitude. **Cartesia sonic-3 pads no tail**, so any consumer
that tears the stream down early lands inside the last word; the margin is
bought in `voice_guard.py`'s PAD_RULES, which append an unspoken
`<break time="300ms"/>` after sentence-final punctuation. Two standing facts:
a complaint about a *sound* can often be reproduced outside the call for the
cost of one TTS request, and the break tag is the one way this stack can add
silence — Vapi has no tail-padding knob and formatPlan replacements are the
only hook that touches every chunk of every utterance.

**A voice call reported as "cut off" or "disconnected" is a latency report
until the log says otherwise.** Both calls behind the 26 Aug report ended
`customer-ended-call` into silence — no drop, no error; the resident hung up on
a line that was thinking. The check costs one command, `vapi_latency.py`, and
the number that matters is its caller-felt turn latency (endpointing included),
not the dashboard's panel. **A reasoning model does not belong on the speaking
end of a phone call**: gpt-5.2 spent ~4s of every ~5s turn thinking, and that
latency is variable, so the same agent passes one day's listening test and
fails the next. `customer-ended-call` in aggregate is itself a symptom — it is
what silence produces, because the caller is always the one to give up first.

**A canned line is not exempt from the prompt's style rules, and both tap lines
now follow them.** The two fixed replies in the Sort node were written before
the warmth rules and kept their clipped shape after the model's lines lost it —
the status line until the morning of 26 Aug, the open line until that evening,
each corrected only when the owner read it off a handset. The shape every fixed
line takes: **receive the person, then ask** — `בטח, אשמח לעזור. אפשר לספר לי
מה קרה?` — because the first half is what makes it service rather than a form.
A new canned line gets this shape on the day it is written, not after its own
screenshot; and it is always a three-copy change (`TAP_LINE`, the live `TAPPED`,
the prompt's worked example), moved together or not at all.

**One question mark per message is a ceiling and a floor.** The rule had been
read as a ceiling only, so replies drifted into statements: `אפשר לספר לי מה
קרה ואפתח על זה קריאה.` is correct in content and hands the resident a
description of what the bot is willing to do rather than a request to act, and
the turn stays stuck. **Every message the conversation continues after ends with
a question**, open wherever open fits and closed only when what remains really
is yes or no. Full stops belong to the messages that end things: a status
delivered, a reference number, a transfer that has happened.

**And on WhatsApp this is not only a matter of tone.** `Dead end reply?` appends
the three-button menu to any reply with no `?` in it, so a reply that does not
ask a question arrives as **two** messages. A doubled reply reported from a
handset is the backstop firing, not a duplicate send, and the fix is the missing
question rather than anything in the send path.

**A rule written for speech can be exactly wrong in writing, and the chatbot
carried one for a fortnight.** Hebrew marks the addressee's gender in `לְךָ`
against `לָךְ`, `שֶׁלְּךָ` against `שֶׁלָּךְ` — audibly. Unpointed, they are one
spelling, and a reader supplies their own gender. The WhatsApp prompt banned
them anyway, correctly observing that the letters are identical and drawing the
opposite conclusion, which cost the warmest word in the language on every turn.
**The test is not "is this word gendered", it is "can the person on the other
end see the gender in it"**, and for a text bot that means: pronouns, present,
future and imperative are visible; object and possessive suffixes and the ־ת
past are not. The owner's own voice spec is what settled it, by listing exactly
those words as the ones that *must* be pointed. **Before importing a voice rule
into the chatbot or a chat rule into the voice agents, ask which medium the rule
is about.** Most of a TTS document is inapplicable to a keyboard, and the parts
that transfer often transfer inverted.

**And gender the bot was told is not gender the bot guessed.** A resident who
writes `אני גרה` has handed over the fact; the bot follows it for the rest of
the conversation. A name in WhatsApp is still a guess and still counts for
nothing. The distinction is the whole of the policy: never infer, always use
what was actually written.

**21 Dec: a reading in code for WhatsApp was built and is PARKED (gender v1,
`scripts/n8n_whatsapp_gendercode.py`, in the test version only).** The owner's
"ok lets fix that" on Yonatan's question was for the debt calls (*"its for the
voice debt collection not the chatbot"*), so this goes live only if the owner
asks. What it would do: the WhatsApp model guesses today. It takes the record's
first name before anyone writes a gendered word, which a husband writing from
his wife's number gets wrong, and it misses women who never write "אני צריכה".
With gender v1 the code decides, and Michael is told on every message in a
second bracket. What the person writes about
themselves wins. Else the first name they gave in this chat, read by 038's list
and rules. Else the record's `call_gender`. Else unknown, which is the old
default above: masculine until it is clear.
- A name used for both is not guessed from, and then the record is not asked
  either: the person writing is the one who gave that name.
- A rare name not on the list stays unknown, and Michael reads it as he does
  today.
- Once live, the watch flags a masculine form to a woman the bracket named, and
  a feminine one to a man.
- The incoming phone line is owed the same.

**The debt call is the exception, by the owner's decision (30 Sep): one person,
in the gender the name gives.** *"i dont want that because it means im multiple
people it should depend the gender based on the name for the debt collection"*.
The resident's name is on file before the call, so the call's gender comes
from it. This is not a model guessing. Migration 038's curated
`first_name_gender` list and `name_gender()` decide it in the database, a value
a person set in `residents.gender` wins, and the model gets one finished
instruction (`{{gender_forms}}`). A name used for both (עדי, טל, ליאור…) or none
at all is `unknown`, which is masculine singular (the owner's default) until
the person's own words show otherwise. That is 20% of the 30 Sep residents; 80%
are decided. The plural stays on WhatsApp and inbound voice, which have no name
before they answer. A name to add or correct goes in a new migration, `on
conflict do update`, never an edit to 038. Live on the debt agent since 15:21 UTC on 30 Sep. The dashboard half
(`call.ts` `GENDER_FORMS`) reaches Vercel only on the owner's say. **No gender is
shown on the Debts page:** the owner, 1 Oct, *"i dont think that is necessary"*; the
check runs on its own before every call.

**On a call, the gender the listener hears is the voice's, not the model's
(21 Dec, Yonatan's *"שמיכאל מדבר בלשון זכר לנקבה והפוך"*).** The debt model writes
לך, אותך and שלך bare. It pointed none of 253 replies between 7 and 21 Dec,
although the prompt asks it to. So Cartesia says them by the pronunciation
dictionary the call was started with: feminine for a record that says a woman,
masculine for everyone else. Correct text with the wrong sound is invisible in a
transcript. The 12:55 reading of the calls found nothing wrong, and a woman on
the 12:36 call still heard "נוח לך" as a man right after Michael wrote "את
צודקת". Vapi changes a call's voice only by a handoff to an assistant. So the
fix (LIVE since 22 Dec, 15:35 UTC) is two silent handoff tools from the debt agent to itself,
each carrying the live voice with the other dictionary
(`vapi_sync.handoff_tools`).
- The tool is called alone in its turn: words said with it still get the old
  dictionary.
- The copies of the voice inside the tools go stale when the voice changes, so
  `vapi_set_voice.py` rebuilds them whenever it writes the voice.
- Vapi does not document whether an assistant may hand a call to itself.
  `scripts/vapi_sim_debt_gender.py` proved it on a throwaway copy (21 Dec): two
  activations, the variables carried, and the word measured masculine before
  and feminine after.
- After a switch the call keeps the overrides it started with: in the stored son call (22 Dec) `call.assistantOverrides`
  still held the tenant's id and charges, and so did `artifact.variableValues`, which Vapi's API definition calls a live
  copy on every tool message. debt-tools reads the first. The tests' tools were mocked, so no real tool has shown it yet.
- The switch costs about two seconds of silence, once: 4.8 s against 2.3-3.3 s on an ordinary turn. The first real one
  (24 Dec, a husband on his wife's phone) took the same 4.8 s, and he said "הלו? הלו" into it.
- The trigger has to name someone who answers instead of the person called. A
  son on his mother's phone got no switch while the text spoke only of a person
  turning out to be the other sex mid-call.
- A switch replaces `{{gender_forms}}` whole, so anything else that variable
  carried is lost with it. It also held "speak of her in the feminine to someone
  else", and the prompt's own message line is masculine. So each switch repeats
  that rule (`HANDOFF_ABOUT`, 22 Dec).

**The debt agent says it is the digital assistant only when asked straight out
(22 Dec, the owner: *"build the bot transparency on the debt calls but only when
he is asked"*; LIVE since 22 Dec, 15:35 UTC).** Homies (Yonatan) reported tenants growing
suspicious of "מהצוות של הומי'ז" as an answer to "are you a bot?". That dodge
came from silence: the debt prompt said nothing either way. WhatsApp and the
phone line got the honest answer in October and November. The debt calls now
carry the same meaning: honest, brief, then carry on. The debt calls differ in
one way: there is no case where Michael says it unasked, while WhatsApp and the
phone line say it unasked in an emergency. "Who are you?" is not the question,
and it still gets the name and the team. It is asked often: ten of the 25
tenants who spoke by 23 Dec, 17:25 UTC, and every one got the honest answer.

**Every instruction the model reads is in brackets, so a bracket in its output
is its own thinking.** A probe on 26 Aug returned an English deliberation
formatted like the per-turn instructions beside it, addressed to a resident.
Intermittent, so no test will hold it down. **It is stripped at the Send node,
which is the only place every outgoing message passes** — canned lines and model
replies alike — and the same place the em dash is stripped, for the same reason.
When the fix belongs to "nothing may ever leave carrying X", it belongs there and
not in the prompt.

**A retest of an unshipped fix is not evidence, and it looks exactly like one.**
The same `אין לי` was reported three times on 26 Aug, at 16:26, 16:36 and 16:50,
against a workflow that had not changed since 15:34. Only the first carried
information. **Before reading a retest, establish that the thing under test is
the thing that was changed** — for this bot that is one API read of the live
workflow, and it is the same discipline as pulling the execution before
rewriting a line. Say which build a screenshot is of, unasked, because the
person holding the handset cannot see the difference.

**State it as a fact and stop.** The per-message clause says only that this
message is an answer and quotes what was written; it does not say what to do
about it. What each of those lines means is already a section of the prompt, and
an instruction beside the turn would be a second prompt competing with the
first — the player-piano failure one paragraph down, arriving through the side
door.

**The dashboard is bilingual, and the language is the one piece of state that
is NOT in the URL.** Cookie `homies_lang`, Hebrew by default because the staff
are Hebrew speakers; `lib/i18n.ts` is the only place a user-facing string is
written. Everything else on the dashboard puts its state in the URL so a view
can be sent to a colleague, and language is the exception precisely because of
that: sending somebody a filtered list should not change their interface
language. **Add a string to the dictionary, never to a page** -- a hardcoded
one appears in the other language untranslated and nothing fails.

**Logical properties only, in every stylesheet rule.** `inline-start`, not
`left`. One hardcoded side is a corner that silently stays wrong in one of the
two languages, and it will be found by a Hebrew reader rather than by a test.

**Measure contrast, do not judge it.** Two pairs in the redesign missed AA by
0.16 and both looked fine: slate-500 muted text is 4.34:1 on the page ground.
The check is twenty lines of Python over the token list and it runs against both
themes; an eye cannot do it and a dark theme cannot be inferred from a light one.

**Fixing a defect by writing the sentence is how a prompt becomes a
player-piano, and it happened again on 26 Aug.** Three real faults were each
fixed with an exact Hebrew line, taking the WhatsApp system prompt from zero
verbatim lines to four in one afternoon. The owner caught it: *"I want the bot
to be open and not follow the script strictly."* **Count the verbatim lines
after a prompt session** -- it is one grep, and it is the only cheap signal that
this drift has happened. Keep the distinctions, which are substance, and delete
the wording. The single legitimate literal is a menu tap, because the workflow
answers it with no model call and there is nothing there to phrase. As of late
26 Aug all three taps are answered that way: "לדבר עם נציג" was the model's,
and after the third prompt round failed on the same turn in one evening, the
turn moved into the workflow instead of getting a fourth rule — a routing turn
the model keeps fumbling is evidence the turn was never the model's to phrase.

**A worked example that matches the input verbatim beats every instruction
around it.** The tap "לדבר עם נציג" was answered with the greeting glued to
the fixed transfer line — the exact shape of a first-message example in the
prompt that listed "רוצה נציג", against a mid-thread note in the same message
and a transfer rule 600 lines down that forbade both halves. The model did not
misread the rules; it found a closer match. So examples are held to every rule
in the file, including the rules of other sections: an example that a section
elsewhere would reject is a defect *now*, not when it fires. Same family as
"the exception lives inside the rule it overrides", one step earlier — the
example IS the rule the model reads first.

**The register is one register, chat and voice (29 Sep).** The owner heard the
voice agents as robotic, same words as the 27 Sep WhatsApp complaint, so both
voice prompts now carry the same casual-polite-no-slang register adapted for
speech, and the fixed lines outside the prompts (idle, silence goodbye, tool
waits) were warmed in the same pass -- they were the most robotic thing in the
transcripts and no prompt edit can reach them. Voice tone changes ship only
after the owner reads the changed lines; his ear on a browser call is the only
register test that counts (a Claude replay checks rules, not tone). His
no-fixed-messages rule covers voice too (29 Sep evening): no dictated
sentences in the scripts — the closings are the model's own words with only
the hang-up tail fixed; the platform lines that play where
no model turn exists (idle, tool wait, silence goodbye) are the narrow
exception and get variety instead, and the openers stay fixed like the
WhatsApp menu. **On inbound since 30 Sep the fixed tail is ולהתראות alone**:
the goodbye thanks the caller for calling and wishes whatever fits the hour,
and the prompt carries the time (`{{"now" | date: "%H:%M", "Asia/Jerusalem"}}`,
rendered by Vapi) so it can. The debt script still ends יום טוב, ולהתראות. The
inbound opener is `שלום, <the hour's greeting>, מדבר מיכאל מהומיז. איך אפשר
לעזור לכם?`, in the owner's words ("michael from homies not from the homies
team"). The glued מהומיז is his choice against the 12 Aug *Laumiz* misreading.
The voice's pronunciation swap (`voice_guard.py`, מהומיז → מחברת הומיז)
turned out to reach the first message too: his 08:51 and 08:52 UTC calls
have it spoken as מחברת הומיז. Keeping that, or exempting the opener, is his
call.

**Speechmatics was tried on inbound on 30 Sep and dropped the same day; both
agents hear with Deepgram nova-3.** The owner asked for his Hebrew survey
agent's settings (another project): `enhanced`, `he`, region `us`, maxDelay
700, endOfTurnSensitivity 0.7, with this project's own vocabulary. On every
call, words Michael never said appeared in his lines. They were the murmur in
the office background sound, transcribed on the agent's channel while he was
silent, and the dashboard joined them into his bubbles. Deepgram's
`confidenceThreshold` 0.4 drops them, and Speechmatics has no such filter.
The owner: *"lets just change the TTS i think"*, meaning the transcriber, so
inbound went back to Deepgram with the office sound kept. Its Hebrew accuracy
was never judged, because no Hebrew call was made. **To try another
transcriber, turn `backgroundSound` off on that target first,** or the office
murmur will come back as words on any engine without a confidence filter.
The settings are in commit `dd8af72`.

**The owner types his side of test calls on the Voice page (found 30 Sep).**
His English lines go in through the text box (Vapi add-message). They arrive
lowercase with no apostrophes and no `duration`, while spoken Hebrew lines
carry one. So the transcriber never hears him on those calls, and nothing
about hearing, including speed, can be judged from them. Vapi's idle timer
hears typing as silence, so "take your time" plays while he types. Typed
lines are also stamped about 2s after the reply they triggered begins, so
the raw log shows answers before questions. Read the turns in content order.
A sentence that got the idle line on `01a0f1f8` was first blamed on
Speechmatics. It was typed.

**The model reads back its own text, not a transcription of its voice (30 Sep,
both agents).** `modelOutputInMessagesEnabled: true` in BASE. Vapi's default
builds the agent's side of the model's history from its spoken audio. On Hebrew
that came back fragmented and garbled, and the model read it back as its own
last turn.

**It does NOT change the transcript.** Call `01a0f1d2` showed both side by
side:
- `messagesOpenAIFormatted` held the opener as one line;
- `artifact.messages` and `transcript` still held it as four spoken pieces.

**The dashboard joins the pieces instead** (next paragraph).

**The first call with replies (`01a0f1e3`) showed no effect either.**
`messagesOpenAIFormatted` holds the spoken version joined per turn, including
phantom words transcribed while Michael was silent. The setting is left on
because it is harmless, but nothing so far shows it working. Don't count on it.

**To see what the model wrote, read the call log, not the call record (4 Oct).**
`transcript`, `artifact.messages` and `messagesOpenAIFormatted` all carry
Michael's side as a transcription of his audio: no vowel marks, misheard words
("2º" for "שנייה"). The model's own text, as it left the model, is in the log:
`GET /call/{id}` → `artifact.presignedLogUrl` (gzip, JSON lines,
`completionText`). The list endpoint's `artifact.logUrl` is unsigned and
answers 400. **A writing instruction proven in simulation is not proven on the
live model.** The incoming pointing clause came back fully pointed when Claude
played Michael (1 Oct). From gpt-4.1 on real calls it came back as 3 pointed
address words out of 33, all "שלומְךָ", the one the clause shows as its example.

**On inbound, Michael understands a fault before he opens it (30 Sep, the
owner; live).** A gate-lock report went straight to "I'll open a request, what's the
address?", and the owner wanted *"what gate are we talking about? and where is
it located and stuff"*. The fence's common-property sentence now says: first
understand it the way whoever comes to fix it will need to know it, meaning
what exactly and where exactly in the building. Michael asks for what is still
missing, one open question at a time. The prompt holds the principle, not the
owner's example questions, per the no-fixed-messages rule. The emergency
sentence still comes first, a private fault still gets no questions, and the
inbound `open_request` description asks for the where as well as the what.

**Michael offers help in the first person (30 Sep, the owner).** It is איך אני
יכול לעזור, never the impersonal איך אפשר לעזור, which he heard as "we". This
applies in the opener and, by a words bullet in the fence, everywhere else.

**A transcript bubble is a turn, not a piece (30 Sep).** Vapi sends a speaker's
turn as a run of final transcripts, one per settled phrase, and stores it as
several `AI:` lines. The Voice page console and the call page now join
consecutive pieces from the same speaker into one bubble. On the live console,
a partial overwrites only its own part. The owner could not test from a
word-by-word thread. Any new view of a transcript needs the same joining.

**Never read the Vapi web SDK's state straight back after setting it (30 Sep).**
`setMuted()` posts to Daily's call machine and returns. `isMuted()` reads a
cached participant state that only changes when the machine answers, so the
Voice page's Mute button showed the opposite of the mic on every press. The
console keeps its own state and tells the SDK. Any new control (a device
picker, hold) follows the same rule.

**Small talk on inbound follows the owner's own flow (30 Sep, live 10:15 UTC
on his "go").**
- **His example:** opener → "hi" → Michael says hi back and asks how they are → "fine" → a
  human word → how can I help.
- **So, on voice:**
  - A bare hello gets a short hello back and "how are you", never a second introduction or a
    second good-morning. That welcome is the whole turn: no help question rides along. The
    owner's 10:37 UTC call got both questions at once, and he called it out ("like i told you
    alr").
  - The welcome is warm and glad, like someone happy to hear from them, never a clerk's
    `שלום גם לכם`. The owner said *"how many time do i tell you to make it friendly"*, and it
    was the third time he asked.
  - A caller who asks how Michael is gets a short answer and the question back, a real
    question and not just a wish (the WhatsApp epoch-50 wording).
  - The help question comes only after they have answered and got a human reaction.
  - It happens once per call, and never when the caller opens with the matter.
- **This differs from WhatsApp on purpose.** There, a bare hi right after the menu gets no
  second greeting, because the menu is a system message and he chose that from examples on
  27 Sep. On the phone the opener is Michael's own voice, and the owner's example asks for the
  hello back.
- **Don't "fix" one to match the other.** Show him examples first.

**Free text in a dashboard table wears `.freetext` (29 Sep).** A table column is
never narrower than the longest unbreakable run in any of its cells, so one
pasted link in one ticket blanked the whole Tickets page: the column grew to
~3,500px and every other column left the screen. Any new column that shows
text a resident, OXS or a model wrote gets `className="freetext"`
(`overflow-wrap: anywhere` — the only value that shrinks what the table layout
measures). Names, buildings and codes do not: squeezed beside a long
description, they would be cut mid-word.

**Do not promise routing that does not exist.** A resident is told their ticket
goes "לצות", never to a named department. The four Chatwoot teams exist and are
empty, and nothing routes to them automatically, so a sentence naming a
department describes a system we have not built. Revisit when routing is real,
not before.

**An offer that arrives WITH the question is not the offer the 25 Aug rule
bans.** That rule stops a ticket being offered to somebody who has described
nothing, because the ticket then opens empty. Asking what happened and saying in
the same breath what will be done with the answer is the opposite: the ticket
still opens only after they have told you something, and naming the outcome is
what makes the sentence sound like a person rather than a form.

**A general rule three hundred lines away does not reach the turn it governs.**
`במה אפשר לעזור?` had been restricted to the first message since 12 Aug, and the
model still produced it on message four. Naming the exact turn is what fixed it.
Distance in a prompt is real: a rule the model has to go and find is a rule it
finds sometimes.

**When two rules for the model contradict each other, one of them belongs in
code.** The opener must always carry the name; the bot must not reintroduce
itself mid-thread. Both are right, and no prompt holds both -- whichever is
written more forcefully wins that turn, which is drift dressed as behaviour.
A greeting is now answered by the workflow, so the name is a fact rather than
an instruction, and the mid-thread rule keeps its meaning for everything else.
The same reasoning already governs sequencing: what must always happen lives in
code, not in the model. Decided 25 Aug, after three attempts to fix it in the
prompt.

**A guard that fires on a shape will fire on correct output eventually.**
`Reply usable?` treated any one-word reply as a broken generation, which held
until the prompt gained a rule asking for exactly a one-word reply to a
mid-thread greeting. The guard then punished the model for obeying, and its
false branch opens a real ticket. When a rule is added on one side, the guards
that encode the old assumption have to be re-read: they do not fail loudly,
they fire on the wrong thing and look like they are working. Tie a guard to
what the message asked for, not to the length of the answer. Found 25 Aug.

**And whatever the workflow answers on its own, the model has to be told
happened.** The second half of the same rule, and the more expensive half. A
canned line is not just a string that drifts; it is a turn the agent has no
record of, so the next message reaches it stripped of what the resident had
already said. That is how a tap on *open a service call*, followed by a
description of a leak, was answered with an offer to open a service call: the
offer rule fired correctly on information that was missing a turn. Anything the
workflow handles without a round trip -- a tap, a menu, a canned first question
-- must hand its fact forward, the way `greeted` and now `tapped_open` do.
State that lives outside the conversation is invisible to the model unless
something puts it back in. Found 25 Aug.

**What happened comes before where it happened, on both channels.** An
intention — *I want to report*, *I have a problem*, *open a ticket* — is not a
description, and the address is never the next question after one. It decides
whether this is an emergency, and an emergency changes everything after it.
Voice learnt this on 20 Aug when a caller volunteered black smoke several turns
after being asked their building; chat had the same hole through a bullet that
treated a request as an account. Chat opens the door — `אפשר לספר לי מה קרה?` —
where voice asks briefly, because a live call charges for turns and a chat does
not. Sympathy waits for the description on both: being sorry about an unknown
is a formula, and it sounds like one.

**The chatbot answers building management and nothing else.** Weather, news,
sport, politics, medical or legal advice, outside suppliers, calculations,
translation, general knowledge — declined in one friendly sentence with a way
back to the building. The rule that makes it hold is **knowing the answer is not
a reason to give it**: a resident wrote to a management company, not a search
engine, and a bot that helpfully explains tomorrow's weather spends the
credibility it needs when it states what somebody owes. Three things look out of
scope and are not, and a fence without them is worse than no fence: ordinary
courtesy gets a human reply; a building question phrased generally is in scope
even when the answer is unknown; a complaint about a neighbour is common
property, which is ours. Decided 18 Aug.

**A fact we do not hold is not an escalation.** Asked something outside the
knowledge base, the bot says it does not have that detail and gives the office
phone and email — it does **not** open a staff task, and it does **not** say it
will check and come back. Nobody needs to *do* anything about a missing website,
and every such question would otherwise fill the office with empty work. The
second half matters as much: **a promise nobody recorded is a polite lie**, and
a phone number that works right now beats an undertaking no one is holding.
`transfer_to_human` stays for what it was built for — money that moves,
complaints about a person, danger, anger at us, identity that failed twice, and
a responsibility question too close to call. Decided 18 Aug, and it reverses an
instruction given the same day, deliberately.

**Ticket numbers are Homies' format, and ours are minted below theirs.**
`255-NNNN-YY` — their code for Homies, our serial, the year in two digits, the
shape every call in their system already carries. The four digits are a
constraint, not a style: `requests.reference` is unique and the OXS sync upserts
on it, so a serial that ever reached their five-digit counter would let their
call overwrite our row, and we cannot reserve a number from an API that is
twelve GETs. Mint below a counter that only climbs. **Both shapes have to keep
resolving** — tickets from before 18 Aug carry `HM-YYYY-NNNN` and residents still
hold those numbers, so `serialOf()` reads the serial out of either and nothing
matches on position alone. Decided 18 Aug.

**The resident ends the call, not the agent.** Four real calls on 18 Aug ended
with the agent deciding: that a question had been answered, that a refusal was
terminal, that a complaint was dealt with because a ticket had been filed. The
mechanism makes this unrecoverable — `endCallPhrases` carries the closing and
`endCallFunctionEnabled` is false, so **saying the phrase IS the hang-up** and
there is no turn afterwards. So: the closing question and the closing line are
each alone in their turn; a reply that is not a clean yes or no — including a
"no" with a sentence after it — puts the agent back in the call, with no limit on
the rounds; and **the reason for closing is never spoken**. *"Since you don't want
to pay this, I'll leave it there"* was said to a resident, over the top of a
complaint about a broken lift. A closing that explains itself is blaming
somebody. Decided 18 Aug.

**A refusal is never a reason for anything the agent says next**, and money set
against a service failure is not the agent's judgement to make. Withholding
payment because something is broken is the commonest reason a resident in a
managed building stops paying: it goes to a person, and the fee is **not**
explained in that moment — there it argues for paying for something that does not
work. Decided 18 Aug.

**Every way out of a turn is offered in the same breath, and the honest cost
comes with it.** A resident who cannot be helped by the agent hears both options
at once — a ticket, or the office with a wait — and picks. Offering them one at a
time, so the second only appears after the first is refused, turns an offer into
a funnel and reads as a script advancing rather than a person talking. The caveat
on the slower option is said because it is true, once, and the turn ends on a
question rather than a recommendation. Once they have chosen, that is the answer:
no second attempt at persuading them. Decided 19 Aug, having been asked for twice.

**A caller hears about their own request and a count of everything else.**
Somebody who names a street is not entitled to their neighbours' business. A
status lookup may return how many other requests are open in the building — a
number, nothing more — and never a description, a reference or a category for one
the caller did not ask about. Where nothing was named to match on, the
descriptions are withheld and the agent asks what the request was about rather
than reading the list. Decided with the client 19 Aug, after a caller asking about
a lift was told about a stolen parcel and then had it explained.

**A fix that removes a false negative must not create a disclosure.** The soft
fallback that stopped a lift enquiry returning nothing did it by widening to the
whole building, which is how the parcel leaked. Matching the caller's words
against the description finds their request without widening. When a broadening
is the fix, ask what else it lets through.

**Memory is within the call, and it is not storage.** The transcript is already
in context; what was missing was the instruction to use it. A question about
something the agent mentioned is not a new fault, an offer turned down stays
turned down, and "it" means the last thing named. Anything across calls waits on
the identity question, which nothing today answers. Decided with the client
19 Aug.

**When a caller says something is broken, read the tool calls, not the
transcript.** Vapi records the arguments the agent passed and what came back, and
that is the difference between "the lookup is broken" and "the model sent 106
instead of 1063". Twice on 19 Aug the transcript pointed at the database and the
arguments pointed at the model.

**An instruction the model can ignore is not a constraint.** Where a rule can be
enforced in the function, enforce it there and leave the prompt to explain why:
the agent kept passing an apartment for a lift after being told not to, so five
common-area categories now drop the apartment server-side. The prompt persuades;
the function decides.

**A recovery that guesses confidently is worse than the failure it replaces.**
The near-miss reference lookup first offered four candidates and had silently cut
off the right one. If a recovery cannot be complete, it has to say so and ask —
never present a partial list as the answer. Decided 19 Aug.

**A filter narrows an answer; it never causes there to be none.** Where a query
is narrowed by something the system inferred — a category, a label, a guess made
at write time — and the question comes from a person, the person is the one who
knows. Narrow, and if that empties the result, ask again without the narrowing.
Added as a hard filter on 19 Aug and wrong within the hour: a lift enquiry
returned nothing because the matching ticket had been filed as `other`.

**A rule written to guarantee an outcome will manufacture one.** *Never end a
call without a request, a partial or a transfer* made the agent transfer a caller
who had just declined a transfer. Any rule of that shape needs the case it was
never meant to cover written into it — a question asked and answered is a
complete call. Decided 19 Aug.

**Every task is logged in three places, and a hook enforces it rather than
memory.** `docs/WORKLOG.md` for the chronology, `CONTEXT.md` for any standing
decision it settles, `HANDOVER.md` for anything a fresh session would act on
wrongly. Asked for three times; the first two were instructions and both were
broken, most damagingly on 19 Aug when the live Vapi account changed and both
briefing files kept naming the retired one. `scripts/check_briefing_logged.sh`
now blocks the end of a turn whose change set touches something substantive
without touching CONTEXT.md and HANDOVER.md. **If one of the three genuinely
needs nothing, open it and say why in a line** rather than skipping it — the
check is satisfied by an honest note, not only by a change.

**A rule the model follows most of the time is not a guard.** Where the cost of
disobedience is a resident being told something untrue, the check goes where it
can read what actually happened — the workflow, the tool output, the execution —
not into another line of prompt. The bot claimed to have opened a ticket and
quoted a reference while calling only `verify_address`; the prompt had forbidden
exactly that since 12 Aug and was obeyed on every other run. Decided 19 Aug.

**A test fixture the system under test is right to reject is a broken fixture.**
Learned twice on the same file: `__selfcheck__` as a building name, then the
invented `הבדיקה 999` once `verify_address` began refusing addresses outside the
portfolio. Isolation has to come from something the system does not validate — a
marker in the text — not from making the input wrong. Decided 19 Aug.

**Anything spoken arrives as words.** A reference read aloud digit by digit
comes back from the transcriber as "one zero six three", and a lookup that only
parses digits fails on the one form the design itself produces. Spoken digits are
normalised before matching, in both languages. The general rule: **whatever the
agent reads out, it must be able to read back in.** Decided 19 Aug, after a
caller quoted a real reference and was told it did not exist.

**When two parts of a prompt disagree, the model follows the general one.** Not
the more specific, not the more recent. A condition that matters has to live in
the section that states the rule, not in a section three screens away that
qualifies it — the status section said not to ask for an apartment for a shared
fault, the capture section said to ask always, and the agent asked twice.
Decided 19 Aug.

**A lookup takes what a caller says, not what the database stores.** Exact
matching on anything a person speaks aloud is a lookup that fails silently and
looks like "no records" — a building matched with `.eq` wanted its punctuation
and its city. Match loosely, then **guard the looseness**: a filter for what they
named, and an explicit ambiguous answer when the loose match spans more than one
record, so the agent asks rather than picks. Guessing which building somebody
meant sends the answer to the wrong address.

**And do not ask for an apartment for something that is not in one.** A lift, a
lobby light, a gate, the bin store belong to the building. Requiring the flat
number made the commonest inbound question unanswerable. Decided 19 Aug.

**A line the model must say every time is not the model's line.** Where the
wording is fixed and non-negotiable, it goes somewhere the model cannot reach:
`voice.chunkPlan.formatPlan.replacements` for what must never be said, a tool's
**request-start message** for what must always be said while that tool runs. An
instruction is a suggestion — the waiting line was instructed, then instructed
more firmly after it was ignored, and it was ignored again the same afternoon.
When the line moves out of the prompt, the prompt has to be changed to say
*nothing* rather than left saying the same thing, or the caller hears it twice.
Tool messages are spoken and the twins share tools verbatim, so each one needs a
translation in `TOOL_MESSAGES`. Decided 19 Aug.

**A tool exists in three places, and it is not usable until all three have it.**
The handler (Supabase Edge Function), the route (the n8n Decide node, which
answers Vapi *before* the writer runs and returns `unknown tool` for a name it
does not know), and the declaration (`INTAKE_TOOLS` / `DEBT_TOOLS`, which is what
the assistant actually carries). A prompt section describing the tool is a
fourth thing and is not one of the three.

**And a prompt that describes a tool the assistant does not carry is worse than
a missing section.** The model will not say "I cannot" — it reaches for the
nearest tool it does have. On 19 Aug a resident asked for the status of their
elevator ticket, the agent had no lookup, and it opened them a second ticket for
the same elevator and read out its number. The handler had been complete for a
day and the prompt had described it for a day; the declaration and the route
were never added. Move all three together, or none. Decided 19 Aug.

**Hebrew is the source, English is derived, and the derivation is not word for
word.** The prompt is written with every spoken line in Hebrew and pushed to the
Hebrew assistant; `vapi_en.py` reads *that live assistant* and swaps each Hebrew
line for an English one. The English twin is never hand-edited — it is rebuilt,
which is why editing it in the dashboard loses silently.

So the translation in the pipeline runs **Hebrew → English**: carry the meaning
across, then pick the English a person actually says. The twins are the same
*flow*, not the same words. The reverse direction still matters, earlier and
invisibly — a Hebrew line composed in English first and rendered across comes out
grammatical and unsaid, and nothing here catches that, because by then Hebrew is
the source of truth.

The case that settled it: לפתוח קריאה is completely ordinary Hebrew, what a
building-management office says and what a resident says back. Its literal
English, "open a request", is not ordinary English — a caller heard it on 19 Aug
and said they did not follow. English has its own everyday word and it is
**ticket**. A faithful translation was wrong in the room.

The substitution table in `vapi_en.py` defaults to word-for-word and that default
is usually right, so **every deliberate divergence carries a comment next to its
entry** naming the register it follows. The test, in either direction, is whether
a person speaking that language would say it that way — never whether it matches
the other side. Applies to the WhatsApp bot's Hebrew as much as to the voice
agents. Decided 19 Aug.

**Short is not the same as cold — an answer gets two words before the next
question.** The pacing rules were written against a seventeen-second turn and
they worked; what they also did was strip out every acknowledgement, because
*do not repeat what they said* reads to a model as *say nothing*. The call of
19 Aug captured every field the office needed and met three consecutive answers
with three consecutive questions. הבנתי, טוב, אוקיי — two words, not a sentence,
not a thank-you, and not a repeat. **Any rule in a prompt that bans a kind of
speech gets an example of the speech that is still wanted**, or the model
resolves the ambiguity by removing more than was asked. Decided 19 Aug.

**A yes/no question is not a follow-up, and asking it twice is worse than not
asking it.** *"Anything else the office should know?"* collects nothing and
sounds like a form; the ticket learns something only from a question about the
actual thing — what was in the bag, what time it was left. Two follow-ups per
call and then stop, and never the same sentence twice in one call. Decided
19 Aug, after a call asked five and repeated one of them three times.

**A filter that deletes words is checked against real sentences, every time.**
`voice_guard.py` strips phrases from the spoken channel so a tool name can never
be read aloud, and on 19 Aug it deleted the verb out of the intake agent's
commonest sentence: a resident heard *"Would you like me to  though."* Six
two-word entries were ordinary English — `open request`, `office to contact`,
`wrong party`, `caller request`, `send payment link`, `request standing order` —
and every one produced a hole, silently, on every call. **An entry must be three
words or more and must read as machinery rather than as English**; two words is
nearly always an ordinary phrase in one of the two languages and belongs in the
prompt. The rule existed before this and was unenforced, which is the actual
lesson: `SAFE_SENTENCES` now holds the lines both agents really say, and
`vapi_leak_check.py --safe` fails if the filter changes one by a character. A
leak heard once is a smaller failure than a hole in every call. Decided 19 Aug.

**Check the Vapi balance before a test session, not after.**
`vapi_transfer.py --balance`, exit 1 when blocked. An overdrawn account refuses
every web call **before Vapi creates one**, so there is no call record, no error
in the history, and no trace anywhere except a rejection in the browser — an
afternoon on 19 Aug went to a false lead because the break coincided with a
deploy. The balance was thought unreadable (`GET /org` is 401 to a private key);
it is readable because **Vapi checks the wallet before it looks the assistant
up**, so asking for a uuid that belongs to nobody returns the wallet message when
overdrawn. Nothing is created, so it is free. Decided 19 Aug.

**A second account is kept mirrored, and promoting it is bookkeeping, not a
migration.** `--mirror` overwrites in place so no id moves and the repo is not
touched; `--promote` then repoints 19 ids across 11 files, carries the **public
key** with them, and swaps the `.env` pair. The public key is the half that is
easy to forget and impossible to diagnose: with the wrong one the page loads,
looks perfect, and every call is rejected by an account that does not own the
assistant. Promotion **refuses a target that cannot place a call**. Superseded
key pairs are kept under their account number, never deleted. Live account since
19 Aug: **account 4**. Decided 19 Aug.

**Nobody is handed to the office without being offered a ticket first.** Three
rungs, in order: say the human thing, offer to open a request, and only then give
the office number — with what it costs, because *"there are a lot of calls at the
moment"* is true and a written request really is quicker. Going straight to the
last rung is the failure: two callers on 19 Aug, one with a parcel taken from
outside their door and one asking for a CCTV review, heard *"I cannot handle
that"* and were passed on with nothing written down while they were still on the
line. **Neither was out of scope.** A request is anything the office should have
in writing — `type: "other"` has existed since migration 014. What still skips
the ladder: money moving, receipts, disputed amounts, contract terms, legal
questions, complaints about a member of staff, and anything dangerous. Decided
19 Aug, and it is the intake half of the debt agent's ladder from 18 Aug.

**Call context is only authoritative about a call we placed.** `ctx.building` and
`ctx.unit` are facts on an outbound call — the runner attached them and a
mishearing must not move them. Inbound they are not facts about the caller at
all: they are whatever started the call. Ticket `255-1056-26` was filed against
Herzl 14, flat 12, for a caller who said *"Herzo"* and *"I don't know the
apartment number"*, because the webhook read `ctx.building || args.building` and
the demo page started **every** agent with a debt campaign's file. The test is
`dialled(ctx)` — a placed call always carries the resident or the charges, an
inbound one carries neither — and **not** "is `building` set", because the whole
point is that it was set and wrong. The caller's own words win on every inbound
path. Decided 19 Aug.

**The caller's number is taken from the call, never asked for.**
`call.customer.number` on a real call; the demo sends an invented mobile in
`caller_phone`, and the real one is read first so a variable can never override a
call. It lands on `requests.reported_by_phone` on every ticket both agents write.
On a `needs_review` row, where the audio failed and there may be no address at
all, it is often the only way back to the person. Decided 19 Aug.

**A ticket can be added to, and never corrected.** `add_request_detail` appends
one fact at a time; nothing can move a building, an apartment, or a description
already written. That is what lets the intake agent keep writing the row the
moment it has a fault and a place — the line dies at three minutes with no
warning — and ask what the office will actually need *afterwards*, once nothing
is at risk. A correction after the number is out is still `transfer_to_human`.
Decided 19 Aug.

**Money is not read out to an unproven caller, and the proof is not a prompt
rule.** On WhatsApp a balance costs a full name *and* a phone number, both
typed by the resident, both landing on the same `residents` row — the number
the message arrived from is a signal, never an identity. The refusal lives in
the Edge Function, because a prompt rule is a request and this one guards
money. Failures return one flag, never *which* half was wrong: a per-half
answer turns the check into a tool for testing guesses. Added 13 Aug from
client security feedback (PRD §13 #1). **The inbound voice line still
identifies by building+apartment or by name and is the same hole** — left
alone under standing instruction, and open.

---

## Moving Vapi accounts

`docs/handover/new-vapi.md` is the procedure and `scripts/vapi_transfer.py` runs
most of it. Two rules survive every move:

**The script's file list is always one move behind the repo.** `ID_FILES` is a
hand-maintained list, and a file that hardcodes an assistant id but is missing
from it keeps pointing at the old account while the run reports success. The
30 Aug move found three such files after the fact. So the last step is never the
script: **grep the outgoing ids across the repo yourself**, and add whatever you
find to `ID_FILES` before you forget. A wrong assistant id does not error — it
starts a call with the wrong agent, on an account nobody is watching.

**Environment variables in a hosting dashboard do not travel, and guessing at
them is not the same as reading them.** A move that changes `.env` and the code
leaves a host's own variables untouched, and an env var *wins* over the constant
beside it, so a stale hardcoded fallback stays invisible until the day somebody
unsets the variable — which is why `dashboard/lib/call.ts` is worth keeping
right even when nothing reads it.

But read the host before warning about it. On 30 Aug this warning was issued
about the dashboard's Call button and was wrong: `VERCEL_API` in `.env` lists
both projects, and `homies-dashboard` holds no Vapi variables at all — no
`CALL_PIN`, so the button does not even render. `VERCEL_TOKEN` beside it is dead
(403 `invalidToken`); `VERCEL_API` is the working one.

**A copy is not a rebuild, and the difference is the point.**
`vapi_transfer.py` reproduces what **is** live; `vapi_sync.py` pushes what the
repo says should be live. Those differ whenever a prompt has been edited without
a push — both Hebrew prompts were a few hundred chars behind on 30 Aug — and a
migration is the wrong moment to discover it. Copy to move, sync deliberately
afterwards, never as a side effect.

## Somebody else's voice

`ido-voice.mp4` is a real person speaking for three and a half minutes, and the
clone built from it will answer residents under a different name. Three
decisions stand around that, and none of them is about audio quality.

**Consent gets written into the repo, not remembered.** Ido agreed on 30 Aug and
that sentence is in `voice/README.md`. Permission for something like this
otherwise lives in one person's head and leaves when they do, and the next person
to find a stranger's voice in a repository should find the answer beside it
rather than have to go asking. The clone is named **Echo Stone** on Cartesia
rather than "Ido", and `access[type]` is set to `private` explicitly: a codename
on a vendor account costs nothing and is one fewer place his name sits.

**Recordings are ignored by extension, including containers — never by
filename.** This was learned twice. On 5 Aug `New Recording 154.m4a (1).mp4`
turned up untracked and unignored and missed a commit by minutes; the fix written
that day added `New Recording*` and `*.m4a*`, patterns that match *that file*.
The same day `ido-voice.mp4` arrived, matched neither, and sat one `git add -A`
from GitHub for 25 days until a `git status` run for an unrelated reason caught
it. The comment above those patterns even said "the extension alone does not
catch it" and then omitted the extension. **A rule written against the last
accident catches the last accident.** `.gitignore` now covers the audio
extensions plus `*.mp4 *.m4v *.mov`, because a voice recording arrives in
whatever wrapper the sender's phone chose.

Once a recording is in a repo's history, removing it is a rewrite rather than a
delete. That asymmetry is the whole reason these rules are strict.

## A measurement you wrote yourself is a hypothesis, not evidence

Chasing the clone's intonation, I wrote a pitch tracker and it reported a p10-p90
spread of 177 Hz around a 126 Hz median, which would mean Ido swings across an
octave and a half while speaking. That is a striking number and it was my bug.
The upper hump sat against the tracker's own 320 Hz ceiling, which is what a
railing autocorrelation looks like, and the test that settled it was contiguity:
a person who raises their voice does it for a whole word, so real high pitch
arrives in runs of 20+ frames. **99% of mine were 1 to 19 frame flickers** —
octave errors, not speech.

The rule: before believing a number your own code produced, find the check that
would expose it as an artefact and run that. A histogram that looks bimodal, a
distribution pressed against a search boundary, an effect that appears in every
sample equally — each has a cheap test. Skipping it turns a bug into a finding
and sends the next hour somewhere useless.

**And know when measurement is spent.** Three theories for that intonation fault,
three refuted, and the client heard the problem in seconds each time. Duration
tells you a clip came out short, never that a word was clipped or that a
contour is unsettling. When the instrument cannot see the fault, stop building
instruments and ship the comparison to the person who can hear it.

## Cut a cloning clip on pauses, never on round numbers

The first clone of Ido truncated words, and the client heard it immediately. The
cause was not the model. `clone-candidate-a.wav` was cut 162s to 172s because
those were the loudest ten seconds, and a window chosen that way opens and closes
wherever it happens to land: that one opens on a 0.15-second fragment of a
syllable and runs off the end mid-phrase. **An instant clone learns the clip it
is given, including how the clip begins and ends.** Feed it clipped speech and it
produces clipped speech.

So the selection rule is a boundary rule first and a level rule second: map every
pause in the recording, keep only windows that **start and end inside a pause**,
and score those on level. On this recording, 55 pauses left exactly three usable
windows. Where one window is too short, join two pause-bounded ones rather than
extending a single one to a target length; the seam is silence to silence, which
is a breath, while a trim to fit puts the mid-word cut straight back.

**And do not judge the result by duration.** Duration told us v1 came out short,
which is a hint, and it cannot tell a clipped word from a brisk one. The client
heard the fault in seconds and no measurement here had flagged it. Ship a
listening page and ask a person; the numbers are for narrowing down which clip to
try next, not for deciding.

## Whoever owns the key owns the voice

Ido's clone (`61e911a7-…`, "Echo Stone") was made on **the client's own Cartesia
account**, because ours cannot clone and theirs can. Three consequences, and they
are the kind that are obvious in hindsight and expensive in advance:

**A cloned voice is private to the account that created it.** It cannot be listed,
played or synthesised with any other key, which is why `voice_clone.py` and
`cartesia_tts.py` both take `--key VAR` now. `--key` names the **variable**, never
the key, the same convention as `vapi_transfer.py --to`.

**Vapi needs its own copy of that key, so the clone is unreachable until someone
moves the credential.** Vapi synthesises server-side and currently holds *our*
key. Pointing it at the client's key would make the clone work and would also move
**every** Hebrew utterance, both agents, onto the client's bill — not just the
cloned one. That is a commercial decision, not a configuration step, and it has
not been made.

**Ask before touching a client's account, every time.** Homies approved this clone
explicitly on 30 Aug. The rule that a capability question is not consent is why
the finding "their key can clone" and the act of cloning on it were two separate
turns.

**A simulated caller on Cartesia speaks on the client's Cartesia bill (3 Nov).** Since the move to
Yariv's Vapi account (23 Oct), its Cartesia credential (`aeaa8296`) is the client's key, so any
Cartesia voice on that account, a test caller's included, spends the client's characters.
`vapi_sim_inbound.py` keeps its caller on Azure for that reason. `vapi_sim_manager.py` voices its
tenant with Cartesia's stock "Asaf" only because the owner asked for it ("with cartesia as the
tenant"). Each run's price says so.

**A Vapi recording downloads from its presigned link, not its plain one (3 Nov).** On Yariv's account
`recordingUrl` and `stereoRecordingUrl` are private bucket paths (`hipaa-recordings`), and a plain GET
answers 400. The call's artifact also carries short-lived `presignedMonoUrl`, `presignedStereoUrl`,
`presignedAssistantUrl` and `presignedCustomerUrl`, which download as they are. Fetch the call again
for fresh ones (`vapi_sim_manager.py --recordings DIR`).

## Ask the API and read the price list

A vendor's feature documentation is not a statement about your account. Cloning
sat unbuilt for three weeks on a $49/month figure that came from third-party
write-ups, next to a note reasoning from Cartesia's docs that it might be free —
two guesses in opposite directions, neither checked against anything.

`/voices/clone` answers the question in one request: `402
plan_upgrade_required`, on 7 Aug and again on 30 Aug. The seller's own price page
answers the rest: instant cloning is the **$5/month Pro** tier, and the $49
Startup tier buys *professional* cloning, a different feature needing thirty
minutes of audio. **A $49 line item gets deferred; a $5 one does not**, so the
wrong number did not just sit there being wrong, it decided something.

**And there is a way to ask that creates nothing.** Send the request deliberately
malformed — a clone with no file attached. A plan-gated account rejects it at the
gate (`402 plan_upgrade_required`); an entitled one gets far enough to complain
about the missing file (`400 No file was provided`). That one distinction is what
found the client's account could clone when ours could not, and it cost nothing
and left no trace. Prefer it to "try it and see", which on a write endpoint means
creating something on somebody's account to find out whether you could.

The general form: when a capability might be plan-gated, spend the one request
that returns the real error, and read the price list rather than a feature page.
The same rule caught the opposite error on 30 Aug, when "Cartesia publishes no
balance" turned out to be false — a synthesis call answers "is there credit"
even though nothing answers "how much".

## What the subscriptions cost a month (21 Dec)

The owner's figure is the price; anything else is measured or a list price, and the sheet says which.

- **VPS (Hostinger KVM 2, n8n + Chatwoot): $24.49 a month.** The owner gave this figure ("BUT VPS COST LIKE"). Hostinger's 2-year list price ($8.99, renewing at $14.99) is not what we pay.
- **OpenRouter and Vapi are usage.** Read them, don't remember them. OpenRouter: `/api/v1/key` usage_monthly ($32.49 for 1-21 Dec, about $34 a month in mid-November). Vapi: the `/call` list's cost on Yariv's account ($6.34 in 8-21 Dec, of which $1.00 was simulations). Vapi keeps only 14 days.
- **Cartesia is the client's own account,** so it costs $0 per call to us (Vapi shows voice $0). $5 a month is Pro, the least a voice-cloning plan costs; their real plan is not on file.
- **$0:** Supabase (free plan), n8n and Chatwoot (self-hosted on the VPS). No domain is paid for.
- **Vercel: nothing extra so far.** The dashboard left the free plan on 23 Dec for the Clix account's Pro team (`clix7`), a plan Clix already has. A build there is about a cent (35 seconds on 4 cores at $0.0035 a CPU minute, vercel.com/pricing, 23 Dec), out of the plan's $20 monthly credit. Every push builds one, 8 to 14 a day this week.
- **Confirmed from Hostinger's billing API** (`/api/billing/v1/subscriptions`, `HOSTINGER_API_KEY`, 21 Dec): one subscription, KVM 2, $24.49 a month, monthly, auto-renewed, server `srv1879140.hstgr.cloud`. Nothing else is on that account, so no domain.
- **Also on our side, not in the sheet:** Brevo, Chatwoot's email relay (only an SMTP key in `.env`, so the plan cannot be read; the free plan covers it), and GitHub (repo owned by ClixTeam579 since 23 Dec, TheSuperShyy before; Actions free while it is public). Unknown: whether Zadarma (18 Oct, "we have zadarma now") still bills a number, and the owner's Grok plan used for the test chats. Not ours: Make (the client's), Omnitelecom, Meta's template charges (Homies' card), OXS.
- **The backup in Yariv's Supabase (21 Dec):** `scripts/supabase_backup_to_yariv.py` copies live into `tfldjbwtghfgdwoyauio` on demand. It never copies the cron jobs, pg_cron or pg_net: those jobs call live's own functions every 15 s (the Dialer among them), so a backup that ran them would double-dial tenants. A count one or two rows short in `call_outcomes` or `dialer_calls` at the end is live moving on during the copy.
- **The owner's format** is a two-column sheet, "Service | Price", one price a month per row (`local/costs/Homies-Subscriptions.xlsx`), not a cost model.

## A minimum and a maximum look identical in a sentence

Cartesia's guide says a voice clone can be made "with as little as 10 seconds of
audio". On 5 Aug that became `MAX_SECONDS = 10.0` in `scripts/voice_clone.py`,
and a docstring calling the 220-second source recording "22x over instant
cloning's 10-second limit". It is a **floor**. They accept up to sixty seconds.
For three weeks every clip was cut to exactly ten seconds and 210 seconds of a
220-second recording were thrown away on each attempt.

Nothing caught it because nothing could. The number was in our own repository, in
a comment block explaining at length why it mattered, and every later reader
(me included) treated it as settled fact and reasoned forward from it. **A
constant you wrote yourself reads like evidence and is only ever a claim.** The
owner found it by asking why a three-minute recording was being used ten seconds
at a time — a question about the shape of the thing, which no measurement in the
repo was capable of asking.

**It had an accomplice.** `sonic-3.6` — Cartesia's current model, which speaks
Hebrew — appeared in no file here before 31 Aug, because a 30 Aug probe guessed
six model ids and missed it, then reported "only sonic-3 and sonic-preview accept
Hebrew". That conclusion was about the guess list, not about Cartesia. **A probe
over a list you invented measures your list.** And the two errors protected each
other, because "only Sonic 3.6 uses reference audio beyond 10 seconds": a longer
clip on the old model changes nothing audible, so testing either fix alone would
have looked like a dead end and confirmed both mistakes.

So: when a number decides an approach, re-read it at the source before building
the third attempt on it, and when a probe comes back negative, ask whether it
tested the world or your own list. Related: [[Ask the API and read the price
list]] and [[A measurement you wrote yourself is a hypothesis, not evidence]].

## A privacy rule should say what TO do, not only what to withhold

The debt agent hung up on a debtor's mother having said nothing useful, because
the fence told it what it may not disclose and then stopped. Silence was the
only remaining behaviour, so a call that reached a cooperative human achieved
nothing.

**When writing a rule that forbids, write the permitted action beside it.** Ask
what the agent should DO in that case, and put it in the same sentence — here, a
callback request, which discloses nothing because the reason for the call is the
private part, not the fact of it. A fence with no gate is a dead end, and the
model will find the emptiest exit available.

## "It disappeared" is usually a state change, not a deletion

A demo debtor vanished from the calling list and the natural reading was that
somebody had removed it. Nothing had: its charges had moved from `unpaid` to
`disputed` during a test call, and the list only shows `unpaid`. The same state
change also explained a zero balance reported hours earlier and blamed on
something else entirely.

**So before looking for who deleted a row, look for what changed its status**,
and read the timestamp on that change — it points straight at the interaction
that caused it. Rows here are rarely destroyed; they are filtered out of a view
by a status that some tool set on purpose.

**It happened twice in two hours**, the second time on the same resident: four
rehearsal calls pushed `charges.attempts` to the queue's `< 4` ceiling and the
debtor left the Voice Agent list. Same shape, different column. So the check is
two columns, not one: **`status` and `attempts`**, and the timestamp beside
them.

**And the counters themselves are records, not clutter.** `attempts` is how many
times a person has really been rung and four of them is a decision to stop
calling; `status` carries a dispute somebody actually made. Resetting either is
only ever safe on בר כוכבא 23, which is why `bk_reset_attempts.py` and
`bk_demo_as_tenant.py` are both hard-coded to it with no flag to point them
anywhere else. A test that is easier to run is not worth a client's collections
history.

## A rule written for one complaint is still there at the opposite complaint

The double greeting shipped on 25 Sep was a clause added on 23 Sep to fix the
exact opposite problem: a first reply that carried no greeting. It said the
greeting applies "both when the system already greeted and when it did not",
which was right for the complaint in front of it and wrong a day later.

**So when a behaviour is asked for in reverse, find the sentence that asked for
it the first way and turn THAT sentence around.** Adding a new rule elsewhere
leaves two live instructions disagreeing, and the model follows whichever sits
closer to the case. Grep the prompt for the behaviour before theorising about
the model, count how many places say it — this one said it in three — and move
them in one commit.

## A balance page is not a capability test

25 Sep: the bot stopped answering, the model account showed `-0.15`, and both
keys in `.env` reported that same figure with the same `creator_user_id` and
`workspace_id`. The obvious reading -- one spent account, so a second key on it
changes nothing -- was **wrong**. `/api/v1/credits` reports the ACCOUNT; a key
can carry its own limit and draw against it regardless. One request with
`max_tokens: 1`, costing three millionths of a dollar, settled in a second what
the balance page had argued for several minutes.

The follow-on, same day: the owner abandoned the spent key outright. A number
attached to a dead credential is not evidence about a live one, and quoting it
again would be the same mistake wearing different clothes.

**And the probe must ask for what the real caller asks for.** 25 Sep again: the
key was tested with `max_tokens: 1`, it passed, and the key was cleared of
suspicion — while every real reply, asking for 4096, was being refused. The
probe was a real call to the real endpoint with the real key and it still
proved nothing, because it differed from production in the one parameter that
mattered. Copy the caller's parameters, not just its address.

**So test the thing itself.** The same shape has now cost time three times in
this project: a 403 from OXS that meant the wrong lookup rather than a revoked
key, an empty `/debts` that meant a collections ledger rather than a blind
pipeline, and this. A status reading is evidence ABOUT the system; the system
is the evidence. When the cheap test exists, run it before forming the theory,
and never let a number talk you out of trying.

## Before theorising about a reply, find which node wrote it

27 Sep: the bot told a resident it had checked the stairwell lighting and
replaced the flickering bulbs. No ticket. The owner's instinct, and mine, was
conflicting prompt rules -- and the main prompt did carry that fault (three
clauses demanded a deed, none bound it to a tool). But **the main agent never
wrote that reply.** Its model call was refused three times (`Prompt tokens
limit exceeded: 20377 > 18331`, the account at -$0.17), the agent's error
output fell to `Say it again`, and that node -- no tools, told to "report what
has already been done" and forbidden to mention a ticket -- reported a repair.
It obeyed its own prompt.

So the order is: **(1) which node wrote it** -- the execution's `runData`
names every node that ran and which one produced the `output` that reached
`Send`; **(2) the wallet**, `python scripts/check_openrouter.py`; **(3) only
then grep the prompt -- of the node that actually spoke.** Fixing the main
prompt alone would have left the outage path lying on the next empty-wallet
morning.

**A key's cap is not money.** `limit_remaining` on `/auth/key` is how much more
the key is ALLOWED to spend; `/credits` is what exists. The owner, reasonably:
*"wait i thought we have 14usd left"*. The key had $14.98 of ceiling on a
wallet at -$0.17. And OpenRouter pre-authorises the prompt, so a nearly empty
wallet fails the big calls first and lets the small ones through -- which is
exactly how a 325-token rescue got paid for when a 20k-token agent did not.
A cap with no `limit_reset` is for the key's whole life and does not come back;
`monthly` makes it an allowance that starts again each month (OpenRouter's docs,
27 Dec).

**One node must not serve two opposite situations under one instruction.**
`Say it again` was built (18 Sep) for the rescue path, where a ticket WAS just
opened and "report what was done" is right, and the error path was wired to it
on the belief that "if the model failed, the retry fails too". The wallet, not
the model, failed, and the belief broke silently for five turns on 25 Sep and
one on 27 Sep. The error path now has its own node (`Could not answer`), which
is not even shown the resident's words.

**A guard for one lie is not a guard for the class.** `phantom` caught "I
opened a ticket" without a reference and nothing else; the model did not open
anything, so it claimed a repair instead. The guard that holds names the class
-- a claimed deed with no tool behind it -- and was measured against every
reply the bot had ever sent before it shipped (1 of 863 in the always-false
tier: this one).

## Sending a reply back is only safe when the turn did no work

27 Sep, epoch 68. Two style checks were added to `Reply usable?` to send an echo
("אני מבין ש…") or a clerk's preamble ("כדי שאוכל… אצטרך…") back for one rewrite.
The review of that plan found the trap before it shipped: **the retry pass is
rebuilt from `Still the last word?` and sees none of the first pass's tool
results.** A reply sent back after open_request opened a ticket can open a
second one; after notify_team, the note is lost; after get_payment_link, the
second pass pastes the link from memory, fails `links`, and the resident gets a
stub ticket instead of the link they were given. So a style check exempts any
turn that did work (a ticket opened, a note, a link, the `§§§` two-beat), and
a refused open_request (`opened:false`) is not work. Any future "send it back"
check inherits this: **the retry is a blank second chance, not a correction of
the first.**

## The bot repeats itself: four causes, found 19 Oct, fixed the same day (built; see below for what is live)

**The trigger.** On 19 Oct a resident asked "what's happening with the ticket I opened?" twice and got the same message back. Measured from the `messages` table: **34 times since 9 Aug** the bot answered nearly word for word (85%+) what it had just sent, within 15 minutes and after the resident had written something new. The owner's guess was "prompt paralysis/conflict". That is partly right; the two biggest causes are mechanical.

1. **The second try is built to parrot.** In n8n's window (18 Oct 08:37 to 19 Oct 11:41), 8 of 21 AI answers went to `Try again`. Each one:
   - **Memory:** the rejected draft is saved as if it had been sent, and it stays for the rest of the chat. Seen in 112609's loaded memory and 114483's retry input.
   - **The message, twice:** the resident's message is added a second time, with the rejection note glued to it.
   - **The note:** it lists what was wrong and points at open_request and get_payment_link, never at get_request_status.
   - **No checks:** the second answer skips every style check (`$runIndex > 0`).

   **114483, 11:32 UTC:** the first draft asked for the ticket number and was rejected for echo and clerk. The second try sent a word-for-word copy of the bot's previous message ("היי 😊 כאן מיכאל מהומי'ז. הכל בסדר תודה, מה שלומך היום?") and dropped the question.
2. **Nothing checks for a repeat.**
   - **The prompt says it twice:** line 517 ("each message adds something") and line 525 ("ask it differently").
   - **No check enforces it:** none of the ten checks on `Reply usable?` compares the reply with what the bot already sent, on either pass.
   - **The result:** 114536 (11:39) repeated 114528 (11:38) exactly. It was a first try, with no tool call.
3. **The rules pull in opposite directions.**
   - **Most of the prompt** says not to announce understanding and just to ask, without explaining why (lines 523 and 525).
   - **The epoch-82 manager passage** says "show him you understand" and to explain why the details are needed.
   - **The checks** follow the first set, except in a "manager chat": any chat whose last 12 rows hold a resident's מנהל/נציג/… other than the exact tap. At 11:38 a pasted "לדבר עם נציג" was glued to the ticket question, which flipped the chat into manager mode, so "אני מבין ש…" went out twice.
   - **The model's own voice** is exactly that ("אני מבין ש… כדי שאוכל… אצטרך…"): 7 of the 8 rejected drafts open that way. So the checks keep bouncing it, and every bounce feeds cause 1.
4. **The ticket question has no answer without a number or an address.**
   - **The prompt** (line 515) says to check a ticket with the tool before saying anything about it.
   - **On WhatsApp, `get_request_status` cannot use the sender:** it uses `ctx.residentId` (never set on chat), a reference or a building. `get_payment_link` finds the flat by `residents.phone`, and tickets carry `reported_by_phone`.
   - **So "what's happening with my ticket?"** always becomes "send me the ticket number or the address", and a resident who just asks again gets the same thing back.

**The fixes (19 Oct, `n8n_whatsapp_norepeat.py`), and the decisions in them:**
- **What the phone already has is never sent again.** `repeat` on `Reply usable?` compares a reply, letters and digits only, with the bot's last three sent rows (up to 15% edits), on both passes; `Mend the reply` sends a copy neither (a copied first draft gives way to the second, a copied second draft to the fixed line). Three rows and not twelve: measured over every bot message, twelve pulled in an earlier test session's texts; three caught only what the person had just read (64 of 1,067). A turn that did work is exempt, as with every style check (the section above says why).
- **The second pass does not see its rejected draft.** `Forget the draft`, a Chat Memory Manager on the same buffer, deletes the first pass's two messages before the agent runs again. It hangs off `Try again` beside the agent and is drawn above it: v1 runs children by position, so the drawing IS the order (the same rule as the typing nodes), and `retry.forget_problems()` checks it in the carrier and in the gate. The note therefore speaks of "a draft you wrote that was not sent" and says what was sent did arrive: a model told "your previous answer did not go out" while its last visible answer did go out sends that one again (114483).
- **A chat is about a manager for two messages, not twelve rows.** This message and the one before it, a pasted "לדבר עם נציג" taken off. The exemption lasts while he is asking for a person and ends when the chat moves on.
- **A ticket question is answered from the lookup, not from a form.** On WhatsApp `get_request_status` finds the sender's tickets by the number on the ticket and through the resident rows that carry the number; the tool text says to call it first, with nothing, and the prompt says a number or an address is asked for only when it found nothing. A reference the resident typed still wins; a building he named is read only after the number found nothing, so a neighbour's address never widens an answer. Three are listed; since 8 Nov (debt-tools v150) `open_total` says how many are open when that is more.
- **The prompt says it in words too:** someone who writes the same thing again did not get an answer that helped; do something not yet done, or say it differently and add something. The guard is what makes it true.
- **A guard is proven on the gate and on real drafts, not by the Claude-played run.** A faithful player never repeats itself, never echoes, never pastes a link it was not given: 48 played turns and the `repeat` check never fired. What proved it was the gate's cases and the day's three real Gemini drafts replayed through the candidate (live let them out, the candidate sent each back). The played run proves the prompt and the tool text: that a model which follows them calls the lookup first and never asks twice.

**Greeted is not remembered.** Sort's `greeted` lives in staticData and survives
epoch bumps and restarts; the model's memory does not. After every bump, every
conversation is "greeted" to Sort and brand new to the model, and every prompt
clause keyed to "your first message" fires. Greeting rules therefore key on the
inject's facts (mid-conversation; the resident opened with a greeting), and the
one guarantee is code: Send's greeting filter only removes, never empties, and
reads "just after the menu" from the messages table (`Anything newer?`), which
every execution sees, not from staticData, which a concurrent run has not saved
yet.

**The owner's greeting rule, confirmed against examples on 27 Sep:** greet back
once, never twice. First reply: hour greeting and name. Resident greets
mid-conversation: exactly one greeting back, no name. Resident doesn't greet:
none. Right after the system's menu or a first-word ack that greeted: none.
Never two in one message. Greetings were reversed six times between 20 and
25 Sep; this table is the reference now, and a change to it is the owner's.

**"First reply" means the first after 8 quiet hours, since 20 Nov 08:41 UTC**
(greetgap v1, `scripts/n8n_whatsapp_greetgap.py`; the owner, shown examples:
"ok go ahead with 8 hours"). Sort's `greeted` is true while the same phone wrote
in the last 8 hours; it was 24 hours. Past that, the ack (when there is one)
greets by the clock and names Michael, and Send takes both out of the answer;
with no ack, the answer opens with the name. A bare hello gets Sort's canned
intro whatever the gap. The window is a case in `check_whatsapp_rules.js`.
`scripts/n8n_greet_clock.py --apply` moves the owner's test phone (only
OWNER_TEST_PHONE) back 9 hours, so a test of the intro needs no 8-hour wait.
It writes the store through the public API's `staticData`, which n8n accepts
and keeps. Proven on the handset by run 195532 (20 Nov 09:39 UTC): the intro in
the answer's first beat, none in the link's. n8n keeps only about 300 bot runs
(back to 17 Nov on 20 Nov), so a question about older turns needs our own logs.

## The model is Gemini 3.1 Pro since 19 Oct, and the token cap bounds its thinking

19 Oct 12:22 UTC, on the owner's word after Yariv's and Ido's chats that afternoon
(*"the conversation went crazy it hallucinated so right now we need to change LLM
like a better one gemini 3 pro"*). The OpenRouter node carries
`google/gemini-3.1-pro-preview`, 8192 tokens, temperature 1.0
(`scripts/n8n_whatsapp_model.py`; before: 2.5 Flash, 1024, 0.6). It feeds all three
agents: Answer the resident, Worth a word?, Could not answer. Four things follow:

- **`maxTokens` is not a reply length any more.** Gemini 3 thinks before every
  answer, the lmChatOpenRouter v1 node has no reasoning parameter (so it thinks at
  Google's default, "high"), and OpenRouter counts the thinking against
  `max_tokens`. A cap the thinking fills comes back as `finish_reason: length` with
  empty content: a silent bot, not an error. Never size the cap for a WhatsApp
  reply again. The pre-authorisation it costs (about $0.13 of balance a call) is
  the price of a reply at all; under that balance every call is `Payment required`.
- **Temperature stays at 1.0.** Google's Gemini 3 guide says so in as many words
  and names looping as what a lower value causes; the 31 Aug reasons for 0.6 were
  about 2.5 Flash.
- **The pins did not move, the reader did.** No model-facing text changed, so
  nothing was replayed. But every habit measured about 2.5 Flash in this file (the
  echo opener, the intro question on the משהו אחר tap, the `במה אוכל לעזור` prior,
  the 1-in-3 emoji on an emergency) is a claim about the old model until it is
  seen again on this one. `--watch` after the owner's handset, and the next
  morning, is how it is seen.
- **The money.** About ten times a Flash turn: $0.03-0.07 a resident message, two
  model calls (Worth a word? ~0.6k tokens in, Answer the resident ~13k) or three
  with a retry. $7.25 in the wallet at 12:20 UTC is one to two hundred messages;
  `scripts/check_openrouter.py` says where it stands. The lever if cost or latency
  bites is a lower reasoning effort, which this node cannot send: an OpenRouter
  preset (`@preset/...`, made in their dashboard) or the OpenAI chat-model node
  pointed at OpenRouter, which has `reasoningEffort`. Either is its own change
  through the gate. The tool round-trip itself was checked before the write, in
  n8n's own message shape, for $0.0083: the one OpenRouter spend, for the model's
  compatibility, not a probe of the bot.
  - **25 Oct: the preset route breaks tool calls.** `homies-whatsapp` (low) failed
    4 of 8 of the bot's real-size requests with `MALFORMED_FUNCTION_CALL`. The same
    effort sent directly in the request worked 7 of 7.
  - So only the OpenAI-node route is left, and it is untested.
  - Test it the same way: the live prompt and tools through `wa_prompt_chat.py`'s
    loop. Count the failures before timing anything.
- **Gemini, for its Hebrew (20 Oct).** The owner: *"the reason i use gemini is
  because of its hebrew capabilities and grammar"*. A cheaper model means a cheaper
  Gemini: Claude Haiku 5.5 and GPT-5.6 Luna, honest in the 20 Oct probe, are out on
  that ground. The cheaper Gemini that came closest, 3.8 Flash (about 1 cent a
  message, its Hebrew good), still states its own inferences as facts ("no need to
  stay home, it is the common area"), what 2.5 Flash was replaced for. Gemini reuses
  the fixed prompt between calls by itself: about 12k of 14k input tokens came back
  cached from the second call on, billed at a tenth (WORKLOG 20 Oct). And settled,
  not new: 3.8 Flash is out for that (the owner: new and unstable, an outage on 19
  Oct), so the cheaper candidate is Gemini 3 Flash, out since December 2025.
  It failed the small test that evening (WORKLOG 20 Oct): with the prompt fixed it
  still claimed a check it never made and invented reasons. The bot stays on 3.1 Pro.
  Gemini 3.6 Flash, tested after it, kept to the tools and the truth about times, but
  its Hebrew slipped three times in 14 replies ("תישלח עדכון"): the very thing the
  owner keeps Gemini for. Gemini 3.7 Flash, the last tried that evening, wrote clean
  Hebrew in 9 replies and kept to the tools, with one invented reason and one empty
  reply: the first cheaper Gemini good enough to try (WORKLOG 20 Oct).

## The name is הומי'ז, with its mark, wherever a model writes it or a resident reads it

19 Oct. Yariv read the 5 Oct call transcripts and sent "Homies should be written
הומי״ז" with "many spelling errors". The voice side had written הומיז, bare, from
the first day (chosen for the voice, never for the page); WhatsApp has written
הומי'ז since 17 Sep; the client's own site writes הומי'ז, the single mark, eleven
times on its home page. The double mark in his message is his keyboard's.

- **The form is הומי'ז, an ASCII apostrophe between the yod and the zayin.** Not
  bare, not ״. It goes in every prompt, first message, fixed line, menu, tool
  text, Edge Function text and UI label. The 17 Sep rule stands: that
  apostrophe closes a single-quoted JavaScript or Python literal, so it is
  escaped there or the literal is double-quoted.
- **The voice gets הוֹמִיז, with vowel points (26 Oct).** The mark is written,
  and the clone does not read it as a mark. The owner heard "homyze" on the
  26 Oct test call. Local Whisper on the 16 Sep clone clips hears הומי'ז as
  הומיז, להומייז and "מ-Homie Eyes", and הוֹמִיז cleanly in all three sentences.
  So every rewrite in `voice_guard.PRONUNCIATION` ends in הוֹמִיז: מהומי'ז →
  מחברת הוֹמִיז, להומי'ז → לחברת הוֹמִיז, then הומי'ז and a bare הומיז →
  הוֹמִיז. The prompts keep the marked form. Live on both agents since 26 Oct,
  10:45 UTC. The 19 Oct check that
  cleared the mark (DTW at the noise floor) measured Noam, a stock voice on our
  key. It was wrong for the clone: measure the voice that is live.
- **The greeting's line in a transcript is what the transcriber heard, not what
  was sent.** `modelOutputInMessagesEnabled` (30 Sep) stores the model's own text
  for the turns it writes. The fixed first message is not a model turn, so Vapi
  transcribes it from the voice. On 26 Oct it read "מיכאל מחברת הומייז": the
  rewrite applied, the mark heard as a double yod, the word מדבר lost. That line
  shows how the name sounded; no spelling reaches it intact. The text a resident
  reads (WhatsApp, tickets, the dashboard's own words) keeps the marked form.
- **"Spelling errors" from a native reader are three things,** and only one is
  spelling: the name; the feminine written to a man (a gender slip, the 7 Oct
  research); and agreement slips (איזה קומה, נחשבת נפרד, זה הדרך, יצרו for
  ייצרו), which are the model's and move with the model, never with a prompt
  rule about spelling. gpt-4.1 made them in four calls; gpt-5.6-sol made none in
  five, which is why the incoming agent runs it since 19 Oct.

## When a resident asks when: a true reason, what is real, what he can do (19 Oct)

Live since 19 Oct, 20:00 UTC (epoch 84, with the repeat fix of epoch 83 applied 30 seconds before it).

The owner, after the stress test showed the honest "I don't know whether they'll
get back to you" cut by Send and a bare "I don't know" otherwise: *"a low key
excuse … it should be dynamic as well on all scenarios"*, then *"make sure its not
templated and if the customer ask it like twice in a row the response would
depend"*.

- **The shape, never the sentence.** Asked when someone will call, come or send an
  update: a soft, true reason, as it comes from what the tools returned this turn and
  what is not in them; what is real now (what the tool showed, that it is with the
  team); what he can do from here (check again when they write). No time invented,
  not even to reassure. The prompt describes this in one paragraph and carries no
  example line: the twelve the owner approved are in the worklog, for feel.
- **A reason the prompt names is the reason that gets sent** (20 Oct, measured twice
  in the Claude-played check). "The team sets the times and its schedule is not in
  front of you" came back in 36% of the answers, in 7 of 10 conversations; the same
  fact as a plain clause ("מי שמטפל בעניין") in 31%, in 5 of 10. So the paragraph
  names none, only where the reason comes from, and a second ask does not repeat it.
  Measure it rather than assume it: the share of answers carrying the paragraph's
  words, and the most shared five-word phrase across conversations.
- **One true "yes".** A ticket opened in this chat sends its own "done" message here
  when it is resolved (`ticket_resolved_he`, live since 22 Sep). For a ticket found by
  lookup the channel is unknown, so he says nothing about a message for it.
- **Asked again, something new.** Not the first answer reworded: check the ticket
  again, note the wait for the team if not noted, ask whether it got worse, say it
  plainly. The `repeat` guard (epoch 83) backs the copy case.
- **Send's filters agree.** `promise v4` leaves the honest forms alone: "whether" under
  "I don't know" (a subject and an adverb may stand between), a negated verb of saying
  ("אני לא יכול להגיד לך שיגיעו היום"), a fronted object taken back ("את זה אני לא
  יכול"). A phrase is still a promise when nothing negates it or when it is the main
  clause after a condition, and a cut never leaves a verb of saying hanging. `danger
  v4` keeps, in an emergency, "who / whether someone is (already) coming, I can't see"
  and the done message, and still treats "מטפל" (handling now) as a promise.
  `scripts/check_honest_answers.py` shows what the phone gets, live against the new
  filters, for its own examples or any sentence given to it.
- **Epoch order.** When a later epoch is built before an earlier carrier is live,
  the later carrier carries the prompt, the tool texts the epoch covers and the key
  (the earlier one leaves them, by design); check with `--base` that the stack holds
  every text before claiming either is ready.

## Every tenant is asked who he is (7 Dec; LIVE since 11:40:58 UTC, epoch 122, on the owner's go: "ok go make sure nothing else break before going live")

Homies' onboarding meeting (6 Dec, item 2): OXS is not always right about who writes from a number. A new tenant
is not in it yet, a tenant moves, an owner has several flats. Agreed by Ido and Yariv (7 Dec): after the tenant says
what it is about, and before any ticket or account check, Michael asks every tenant, one on file too, "מה השם שלך,
ובאיזו כתובת ודירה מדובר?". `scripts/n8n_whatsapp_askwho.py`.
- **His answer wins.** The ticket opens on the building, flat and name he gave. The service already did this:
  `open_request` stores what it is given and links the resident at that flat, not the number's; a given name that is
  part of the record's becomes the record's full name.
- **A difference is a note for the team, never a question to him.** After the reply goes out, four nodes hold the
  new ticket against `Who is writing?`'s rows and leave a private note in the chat: what he gave, what OXS has, and
  that the ticket went by what he gave. Nobody on file, or a ticket folded into an open one: no note.
- **Not asked:** in an emergency or about gas; what he already said in the chat; what he will not give (left out,
  never asked again).
- **`get_balance`'s `unit` stays empty** although every tenant names his flat: the lookup filters his charges by it,
  and a flat that is not his returns 0, a false all-clear.
- **A note sent before the answer must be true of the answer.** The payment note ("one moment, I'm checking it
  now") leaves before the model runs; with the question first it came before "what's your name?". `A word first?`
  (askwho v1) holds it in code until Michael has asked in this conversation: never on a conversation's first
  message, and only when one of `Anything newer?`'s 12 rows is his question with the name and the address or flat.
  The same rule as "A gatekeeper model's NONE is not a guard; the necessary condition goes in code".
- **On WhatsApp the 22 Oct rule below no longer holds** (since 7 Dec 11:40 UTC): a tenant on file is asked too, and
  open_request takes his answer over the record's. The incoming phone agent still names a tenant on file from the
  record and asks nothing until its twin is built.
- **The bracket says renter or owner (role v1, 10 Dec; LIVE 16:18 UTC, the owner: "ok push it live", after it passed in the sandbox on Gemini at 16:10 UTC).**
  The owner: "the bot should have the ability to identify a renter vs an apartment owner". `Add who` adds the
  record's role in OXS (`residents.payer_role`, OXS's payerType) to the bracket: "רשום כבעל הדירה", "רשום כשוכר
  הדירה", "רשום כמנהל הנכס"; none, as before. It is the record's flat's role: his answer still decides which flat.
  No prompt, tool or epoch change. `scripts/n8n_whatsapp_role.py`; the column it reads is live since 15:36 UTC 10 Dec. Its answer was tested free with Claude as the
  model (10 Dec, 8/8): asked "am I the owner or a renter?", Michael asks who he is first, then says the role
  ("אתה רשום כבעל דירה 2"); the deck is `scripts/wa_qa_role.json`. Gemini's own wording is tested in the sandbox with `sandbox_drive.py --run role_renter`: יריב is the only persona whose number OXS lists (flat 3, renter).
  The phone line (LIVE 10 Dec 16:34 UTC, the owner: "ok do the phone agent too"): the incoming agent has no bracket, so a read-only tool, `caller_on_file`,
  gives it the record for the call's own number (never a number said on the call), each flat and what the person
  is listed as there, in the same words; the tool's text says the caller's word decides. PR #62 (main 3d6a676) plus `vapi_tools.py`; the debt agent does not have it.

## A ticket carries who reported it: the name is asked when a ticket opens (feature 17, 22 Oct)

Homies' updated spec (22 Oct, section 1) lists name, phone, building, flat, then the request.
The owner placed the name at the moment a ticket opens: *"before we can open a ticket we
should include the name"*. Before this, no bot ticket carried a name (0 of 31 in 30 days). The
15 Sep fix had cut ticket identity down to building and flat, and the name stayed only on the
balance check. That was deliberate and wrong.
- **How it is held:**
  - The prompt asks for the name, then the building and flat, each in a short question, never
    as a form.
  - `open_request` refuses with `need_name`, and on a call with no number, `need_phone`.
  - A refusal is explained once; then `name_declined` / `phone_declined` open the ticket anyway.
  - The emergency alert never waits for a name.
- **The switch:** `NAME_REQUIRED_CHANNELS` per channel. An agent whose tool cannot send a name
  yet must never be enforced: it would get `need_name` forever. So the agent is synced before the
  switch goes on. Live on the phone line since 22 Oct, 10:24 UTC (function v126).
- **WhatsApp since 30 Oct, 05:12 UTC** (debt-tools v138, `NAME_REQUIRED_CHANNELS=voice,whatsapp`,
  epoch 91; the owner, on seeing 0 of 2 WhatsApp tickets named: *"ok we need to include the name
  in that wtf"*).
  - (7 Dec, in the sandbox: every tenant is asked, see "Every tenant is asked who he is".)
  - A tenant on file for the sender's number is named from the record and never asked. A name
    they gave wins, unless it is part of the one on file: the bot passes the first name it is
    shown ("אסף"), and the ticket gets "אסף קליקס".
  - An unknown number gets `need_name`, and the bot asks once, after that answer.
  - An emergency on WhatsApp opens at once, name or not.
  - Plan B's "name, building and flat in one message" was not taken. The bot learns a name is
    missing only from `need_name`, and the prompt keeps one question at a time.
- **Deleting a switch from `.env` does not switch it off.** `supabase_functions.py` pushes only
  a value it has, so the deployed one stays. Off is `NAME_REQUIRED_CHANNELS=off` plus a redeploy.
- **A caller's number can arrive outside `customer.number`.** Omni sends outside callers in
  local form, which Vapi leaves out of that field; the SIP URI still has it. A Homies extension
  (2-4 digits as the caller's name) on the office line is staff, not the person to call back.
  `identity.ts` `callNumberOf()` reads all of it, under Node tests.
- **The name on OXS's record belongs to the flat, not the person.** So it is asked even when OXS
  has one. The OXS copy keeps OXS's own tenant as `reportedBy` (24 Sep) and puts the reporter in
  the text.
- **A voice prompt change is played before it is synced, and scored by code, not by eye.**
  - `voice_qa.py bundle --candidate` puts the repo's prompt and tools in front of Claude players.
  - `check_name_flow.py` scores each transcript against the acceptance list.
  - The same deck is also run on the live agent first, so the check is proven to bite (22 Oct:
    live 0 of 3).
  - A scorer is code too, and needs tests. Its first "not the street's name" lookahead also
    skipped "מה השם של הדייר" and failed a correct call; a test now pins both.
  - A played run proves the prompt and the tool texts, not gpt-5.6-sol. The real model on
    OpenRouter (`voice_qa.py say`) is the next proof, and the owner's call through 208 the last.
  - **`say`'s tool stand-ins must replay every refusal the function makes,** or the real model
    never meets them. Before 22 Oct the stand-in opened any ticket, so `need_name` could not
    happen in a `say` run. `phone_of`, `reporter_name_of` and `flag_of` are ported from
    `identity.ts` and checked against it.
  - **A scorer flag fixed per card cannot see what the caller actually said.** On 22 Oct the
    office caller introduced herself, the real model rightly took her name, and `asked_first`
    failed it anyway. Read every fail by hand before calling it the agent's.

## How much the voice model thinks before it speaks (22 Oct)

**Requests per reply (counted 5 Nov, 57 turns of the last 14 real calls):** one model request per
reply, and two when the agent uses a tool (7 of 57). The first request picks the tool, then our
tool server answers, then the second request says the result. The summary and the success
evaluation are two more requests after the call. No check runs between the model and the voice.

gpt-5.6-sol thinks before every reply, and on a call the caller waits through it. The incoming
agent left `reasoningEffort` unset, which is this model's `medium`. Its levels are max, xhigh,
high, medium, low and none. Vapi's enum also offers `minimal`, which this model does not list.
- **A level is chosen by replaying real moments, not by guessing.** `scripts/voice_effort.py`
  re-asks the model at each level with the same conversation and tools. It times the first word
  and compares the action with the original reply.
- **Measured 22 Oct on OpenRouter:**
  - low: about 0.7 s faster than medium on average (1.5 s at the median), with the same choices.
  - none: about 2.2 s faster, but it broke two prompt rules.
    - Given everything at once, it said it was opening a ticket and asked a question instead.
    - After a gas alert, it asked the address before the name.
  - A model that does not think follows the nearest cue. The incoming agent runs `low` since 22 Oct.
- **OpenRouter times compare levels, not the caller's wait, and a gain there may not exist on
  Vapi.** Medium took 3.6 s on average there and 1.5 s on Vapi's own path (21 Oct). Low saved
  0.7 s a reply on OpenRouter. Measured on Vapi the same day it saved nothing: the model stage
  was 1.34 s median on low against 1.22 s on medium. Judge a latency change on Vapi's path.
- **Vapi's simulations measure that path without a phone (`scripts/vapi_sim_inbound.py`).**
  `/eval/simulation/*` places real voice calls between a simulated caller and the live agent.
  - Each turn gets Vapi's own stages: endpointing, transcriber, model, voice.
  - `targetOverrides.variableValues.caller_phone` gives the call a number.
  - `toolMocks` keeps `notify_team` from paging anyone. The other tools run for real, so the
    tickets are real, in the test building.
  - The run sends the assistant's model block as an override; check that it carries the live
    settings (it did: `reasoningEffort: low`).
  - Both sides bill: three one-minute calls cost $0.61.
  - It does not cover Omni's leg from Israel; only calls through 208 do.
  - **A setting is tried as an override before it goes live** (`--candidate`, 23 Oct). The run
    sends the live agent's own model, voice and speaking plan with the new values in, so the test
    measures exactly what a sync would ship, and nothing live changes.
  - **A speed setting also passes the stress calls before it ships** (`--integrity`, 23 Oct, on
    the owner's *"we need to test the integrity if its reliable enough"*). Three calls show
    speed, not safety: a shorter pause can cut in on a caller who stops mid-sentence or
    mid-number, and a shorter first voice chunk can split a reference. The six `INTEGRITY` calls
    aim at exactly those, and `overlaps` in the report lists every moment both sides talked at
    once, to be read by hand.
- **On Hebrew calls, endpointing is a fixed timer (23 Oct).** Deepgram's Hebrew transcript comes
  without punctuation, so `onNoPunctuationSeconds` ends almost every caller turn: 0.801 s on 10 of
  12 turns on 22 Oct. Vapi's `smartEndpointingPlan` is English-trained and does not fire on Hebrew
  (LiveKit's is English-only too). So this one number is the whole endpointing stage, and lowering
  it trades the wait against cutting in on a caller who pauses.
- **What each lever bought on the incoming agent (23 Oct, one simulated run, 10 turns):**
  - endpointing 0.8 → 0.5 s: 0.3 s on every unpunctuated turn, free;
  - OpenAI Fast mode: model mean 1.61 → 1.05 s, mostly by removing the 2 s turns, at about 1.5x the
    model's cost;
  - voice `minCharacters` 30 → 10: trims the slow starts (mean 0.86 → 0.56 s), free.
  - The transcriber was not touched and still spikes (3.1 s once). With these, a turn is about 2.8 s;
    the PRD's 0.8 s is not reachable on this stack (Hebrew STT + a thinking model + Cartesia).
  - **0.5 s failed the integrity run, and the punctuation timer must not drop to 0.1 s.** A
    hesitant caller was cut in on four times. Deepgram punctuates a Hebrew filler ("היי אממ!"),
    so 0.1 s fires mid-thought. A street and its number with a pause between them came back as two
    turns. The pause is a safety setting first and a speed setting second. The same hesitant caller
    on 0.8 s was clean, so 0.8 / 0.3 stays.
- **A short complete reply ends the turn after 0.4 s (24 Nov, both agents).**
  - Vapi's `customEndpointingRules` beat both plans when they match. One customer rule (`SHORT_REPLY_RE`) matches only when the caller's whole turn so far is one short reply: כן, לא, בסדר, תודה, זה אני.
  - The hesitant caller and the street with a pause keep 0.8 s, since any added word stops the match. So the integrity failures of 23 Oct cannot recur through it.
  - The one risk left is "כן…" followed by a pause of more than 0.4 s and more words. "לא" is left out of the words that may follow, because after another word it usually starts a new clause.
  - It saves about 0.4 s on yes/no turns, the commonest turn on a debt call.
- **What is left to cut is the owner's call (24 Nov):**
  - thinking `none` (on 22 Oct it broke two rules on the incoming agent);
  - a model swap (gpt-4.1, the quality Yariv rejected);
  - speech-to-speech (`gpt-realtime-2` on Vapi, about 1 s, a different voice).
  - Vapi's text chat would compare thinking levels without a call, but needs a card on the account.
- **The model stays gpt-5.6-sol; the speed comes from the fast tier (25 Oct).** The owner:
  *"reduce the latency of the bot wether we need to replace the LLM model or what"*.
  - gpt-4.1 is the faster model: 0.74 s on its one measured turn.
  - But it was replaced on 19 Oct for the errors Yariv read: the feminine to a man from his name
    alone, an invented email, "I'm a real person", and agreement slips.
  - Sol on `serviceTier: fast` measured 0.90 s median on Vapi's path. So a swap now buys about
    0.15 s and gives the quality back.
  - A swap is the owner's quality decision. Test it on Hebrew and honesty, and time it on Vapi's
    path.
- **The tools run where the database is (25 Oct).**
  - Unpinned, Supabase runs the function in the region nearest the caller. For Vapi that is US
    West, so each query crossed to Tokyo, and Vapi logged 2.0 to 2.5 s a tool call.
  - Every tool and the report server now carry `x-region: ap-northeast-1` (`FUNCTION_REGION` in
    `vapi_sync.py`).
  - To measure a tool, force the region with that header, and take an unknown tool name as the
    no-database baseline. The difference is the function's own work.
  - A check calls the tools exactly as the agent does, headers included: `check_tools.py` sends
    the same `x-region`. A probe that skips it tests a path the agent no longer takes.
- **A full simulated run is too expensive (25 Oct).** The owner: *"2.50 is too expensive"*, for
  `vapi_sim_inbound.py --integrity` (9 calls, both sides billed).
  - First reuse what earlier runs already proved for the same settings.
  - Then run only the one or two calls a change can affect (`--only`, about $0.25 each).
  - Or use a real call through 208. Only Michael's side bills there, and it is the one test of
    the phone leg.
- **`status-update` on the incoming agent is a warm-up, not noise (25 Oct).**
  - The function answers it 200 and ignores it.
  - Its job is to start a Tokyo worker as the call connects. A fresh worker costs 0.5 to 1.8 s,
    and on a quiet line nearly every call would meet one.
- **Vapi tests and the live line share one wallet (23 Oct).** The tenth account went to -$0.16
  during these runs, and the 208 line stops when it does, as the ninth did. The amount cannot be
  read, but whether the wallet can still place a call can: `vapi_transfer.py --balance` (a
  POST to /call/web for an assistant that does not exist answers with the wallet message first).
  Run it before every Vapi test, and budget against a balance the owner has confirmed.
  A check the owner calls read-only ("dont edit anything", 30 Oct and 3 Nov) does not run it: in credit
  the probe logs a $0 failed call (`call.start.error-get-resources-validation`) in Yariv's call list,
  which is a write. The newest billed call is the evidence of credit instead.
- **Vapi's billing, from the client's side (22 Dec, read from the dashboard's public code and docs).** Yariv's plan is
  `legacy_pay_as_you_go`: `GET /entitlements` with the private key says so, free and read-only, and it also gives the
  limits (10 calls at once). `GET /subscription/{id}` answers 401, so the balance and a saved card cannot be read.
  - "Buy credits" sits at the bottom of the side menu on every page; auto-reload is in the same window, and later under
    Billing & payment, Payments, "Change".
  - At $0 or below, with auto-reload off, the account is frozen: a strip on top says so, and no call starts.
  - **When the bank asks for a code, the payment goes through but the auto-reload chosen in the same window is NOT
    saved.** Check that Payments says "Auto-reload $50 when below $10", not "Auto-reload is off".
- **The agents live on Yariv's own Vapi account from 23 Oct, the owner's choice** (*"change vapi
  account lets link it using this one"*). It is the "main client acc" the 19 Oct SIP note planned
  for, so the throwaway trial accounts end here and future billing is the client's. A move is
  still a one-to-one copy (`vapi_transfer.py`), and the 208 address moves with it
  (`vapi_sip.py --delete --key <old .env name>`, then `--apply`). Every script that can act on a
  second account takes the key's `.env` NAME, never the key.
  - **Run the two halves of an address move as ONE command (`&&`).** A delete that runs while its
    create is refused leaves Omni's line pointing at nothing. On 23 Oct the permission check
    judged the whole command once, and both halves ran.
- **Price a replay's first call per moment at full rate.** The cache does not hit the first time
  a moment is asked: a 6,000-token prompt at $4/M is about 3 cents. The 22 Oct estimate ($0.30
  for 39 calls) assumed cache hits, and the $0.50 cap stopped the run at 26.

## Guides for people outside the code are markdown, printed to PDF (30 Nov)

A guide the owner hands to people (the WhatsApp migration guide first) is markdown in `docs/reference/`, and its PDF
is built from it with `scripts/build_guide_pdf.py` into `local/guides/` (gitignored). Change the markdown and build
again; never edit the PDF. The public repo rule holds in a guide too: no ids, phone numbers, card digits, emails or
keys, only what they are.
Check a build by eye before handing it over: `pypdfium2` renders each page to an image (the Read tool cannot open a PDF here). The guides so far: `WhatsApp-Bot-Migration-Guide.md` (30 Nov), and the 23 Nov Meta setup guide, which predates this and lives with its own builder in `local/meta-guide/`.
The guides use Inter and Heebo, like the first one; the design hook's "overused font" finding on Inter is ignored by choice in `.impeccable/config.json`.

## Tutorial videos: the real Chatwoot with made-up data, and a voice checked word by word (8 Dec)

`local/chatwoot-video/` (gitignored) holds a recorder and a voice script per video; "what's new this week" (8 Dec) is `build_week.py` and `voice_week.py`. The recorder drives the live Chatwoot with Playwright. Inboxes, labels and teams come from the server by GET. The people, chats and messages are made up. Every write is answered inside the browser, and each run ends with a guard proof that no write reached the server. The voice is Cartesia's Ayala on the Ronit guides' key; since 21 Dec that is the Ronit project's new `CARTESIA-V2_KEY` (the old `CARTESIA_API_KEY` there ran out on 14 Dec). A clip is cached by its text, so only a changed line is paid again. The Dialer's videos (`local/dialer-video/`, `build_dnc.py`, `build_role.py`) record the real dashboard instead, from a throwaway DEMO worktree with a made-up database. Speech-to-text there writes "שוכרים" as "סוחרים" whenever the sentence gives no context; the ivrit-ai models, cached on this PC, are the second opinion.

What the 8 Dec video taught:
- **Ayala mispronounces גבייה after a prefix.** Plain "לגבייה" and "וגבייה" read back as "לגבי" and "וגוי"; the pointed "לַגְּבִיָּה" and "וּגְבִיָּה" read back right (the teams video found the same on 30 Nov). Plain "הועבר" is fine (whisper writes "הוא עבר"). "ולידה" can be read "and birth", so the line says "ועוד". A word that reads back wrong inside a long line but right alone ("מסר", heard "נסר") is reworded.
- **A doubtful word is tested alone first:** a few characters, read back by whisper with no prompt. The prompt pulls whisper toward the script.
- **Chatwoot 4.16.2's sidebar shows seven labels** and scrolls the rest inside its own group. בוט-כבוי is not on the sidebar at all (its show-on-sidebar is off).
- **A list row's preview is one long line that runs left under the chat column.** A text search for a message bubble must require the whole box inside the column, or it finds the list row.

What the 9 Dec video (the Tenants page, `build_tenants.py`) taught:
- **The dashboard can be filmed with invented tenants:** a worktree of main with DEMO=1 and no `.env`, whose database client is a stand-in (`local/tenants-video/demo-db.ts`, which also filters `or` the way PostgREST does). The page that "opens in a new tab" is the demo Chatwoot in its own browser context.
- **A contact page opens only through the app's router** (`spa`); a direct load bounces to the dashboard. Its "שלח הודעה" box lists inboxes from `contactable_inboxes`, answered with the real WhatsApp inbox read by GET, minus `provider_config`.
- **A chat's first mount keeps the reply box's English hints;** another chat and back, and it reads as the real one does. A tenant's answer pushed by the socket clears the red strip but not the template-only hint, so the scene types into the box instead.
- **Ayala:** "בכמה לחיצות" read back "בכמה נחיצות". "לוחצים על שלח הודעה" read back "שלך הודעה" three times out of four (in a long line, pointed שְׁלַח, and as a short line of its own; pointing did not help), while "יש כפתור: שלח הודעה" read back right, so a button named שלח הודעה is introduced that way.

What the 22 Dec video (putting credit into Vapi, for Yariv, `local/vapi-video/`) taught:
- **Another company's dashboard can be filmed without its account.** Its public page files run in a local Playwright
  browser with an invented account behind them (`demo.py`): every request that is not a page file is answered or stopped
  there, and the build prints which. The page's own code says what each answer must look like. Which layout the client
  sees depends on their plan, so read the plan first. **Never publish that page:** it holds a card form that looks like
  theirs. Only the mp4 leaves the PC.
- **When a window sits in the middle of the screen, the captions go in a card at its side** (`pos="side"` in this
  video's `build.py`), so they never cover a button. An English name inside a Hebrew caption needs `nowrap`, or
  "Auto-reload" breaks at its hyphen.
- **Ayala reads "וואפי", and both pointed forms, as "Wafi".** "Vapi" in Latin letters inside the Hebrew line is right.
- **`CARTESIA-V2_KEY` takes two requests at once,** and answers 429 above that.
- **Whisper reads short clips back fastest joined into one track,** a second of silence between them: it works in
  30-second windows, so eleven clips one by one cost eleven windows.

## How a WhatsApp change ships

**Sandbox first, since 29 Nov (the owner: "i want to create a sandbox first so we dont touch the prod with something
that is not proven so it goes to sandbox for major testing then once approved it goes merge into the main chatbot").**
A behaviour change is one pure transform in its carrier (`sandbox(bot)` beside the live `--apply`), applied to the
feature-19 copy with `scripts/n8n_sandbox.py --apply --with <carrier> --fresh-memory`, and tried on the chat page
(`scripts/sandbox_chat.py`, 127.0.0.1:8765). The live `--apply` waits for the owner's approval of that run
(`n8n_whatsapp_intake.py` refuses without `--owner-approved`), then goes through everything below.
- **The copy must be faithful before the change is laid on it.** Regenerate it from live each round (never edit it),
  redeploy `debt-tools-sandbox` (`sandbox_function.py --apply`, which uploads every module beside the live
  `index.ts`), and compare the fingerprint. On 29 Nov it was 34 epochs behind, and its function deploy would not
  have started (four modules missing).
- **The guard must answer what the live code reads (7 Dec).** `debt-tools-sandbox/guard.ts` fakes every write, so
  when the live function starts reading a write's answer, the fake must give that answer's shape. PR #49 (6 Dec)
  moved open_request to the `open_request_insert` RPC and reads its row; the fake answered `null`, and every
  sandbox ticket failed ("Cannot read properties of null (reading 'duplicate')") until the fake answered as a new
  ticket (7 Dec, sandbox function v26). A change to how the live code writes is a change to `guard.ts` too, with
  a case in `scripts/check_sandbox_guard.test.ts`.
- **`sandbox_drive.py --fresh` drops every `--with` change (7 Dec).** Its memory push runs `n8n_sandbox.py --apply
  --section6 --fresh-memory`, which rebuilds the copy from live with no carrier. While a change is sandbox-only,
  push clean memory by hand with the same `--with` list, then drive without `--fresh`.
- **A copy can leak through what is not a URL.** "Hand to a person" sends email since 26 Nov, and the isolation check
  read URLs only. Every Send Email node in a copy now mails the sandbox's address alone, and the check fails on any
  other.
- Sandbox replies still spend the live AI wallet, so a test round gets its price first.
- **A live ticket test while WhatsApp cannot deliver** (29 Nov, 131042): post the tenant's line to the live webhook the way Chatwoot does (`message_created`, `?s=` secret, as `probe_whatsapp.py`), from the owner's test tenant (Assaf Clix, Bar Kochba 23 flat 2, so the ticket reaches OXS; a 599 test number never does), on an invented conversation id. Nothing shows in the live inbox, each run ends in error at Send (404), and the tools have run by then: read Michael's words and tool calls from the run, the ticket from `requests`, and the call from OXS.
- **A case no persona can reach is tested by replaying the live turn** (29 Nov: no sandbox flat owes only this month). Take the n8n execution of the reported message (`includeData`): the reply call's prompt is one string, System, Human, then each AI tool call and Tool result. Send it to the same model at the live settings with the live agent's tools, swap only the result the fix changes, and run the reply through the live Send code (`check_whatsapp_rules.extract`). Check that harness first on the original reply: it must give the message that was posted.
- **A recognised sender reads to the model as "everything is known" (29 Nov, sandbox round 2).** The intake's
  "since when, how often" was asked of an unknown number and skipped for a recognised one, who went from "what and
  where" straight to the ticket question. The recognised-sender passage now says what recognition saves (only who
  he is and where he lives); a rule meant for everyone has to say it holds for the recognised too.
- **A route written into a tool's own texts outvotes the prompt (3 Dec, Yariv on #135: "the bot should ask the
  building's address").** The intake fix's "confirm the place in the question whether to open" never reached the
  payment ticket. `get_payment_link`'s description and its no-link note (`ROUTE` in debt-tools) both said "if you do
  not yet have their building and apartment, ask ...; then open the payment ticket". #135 gave the address in its
  first line, so nothing was asked and the reply said only "על דירה 3 בבניין", and on 1 Dec the sandbox opened one
  with no yes. A rule meant for every ticket is checked against every tool text that sends the model to
  `open_request`: both now send the payment ticket through the same question.


27 Sep, after the second regression in a day. Owner: *"we need to make sure
this wont open another bug we always experiencing this issue we fix a bug it
cause another one and loop repeats"*. The loop had three causes. Every fix was
tested once, in a temp folder, and the tests vanished. The morning's
regression was in text a MODEL reads, which a test of code cannot see. And
nothing compared a change against everything that had really happened, or
watched real traffic after a deploy: the owner found it.
`scripts/check_whatsapp_rules.py` (with `check_whatsapp_rules.js`) answers all
three, spends nothing, and is the gate:

1. **Before `--apply`:** `patcher --dump F` (manners.py has it; give a patcher
   the flag the first time you change it), then
   `python scripts/check_whatsapp_rules.py --candidate F --replay`. All cases
   green, pins unchanged, and **every difference in the replay is one you
   meant.** The replay runs every message residents ever sent and every reply
   the bot ever sent through the live code and the candidate, under each row
   of the owner's greeting table, and prints each difference. On 27 Sep it
   found a live bug nobody had reported ("who are you" answered with a bare
   "נציג השירות של הומיז.") before v2 shipped. Then
   `python scripts/check_patchers_idle.py F` runs every patcher's dry run
   against the would-be workflow, with writes blocked. Idle except the
   baseline means no patcher will push its old text over the new one.
   **A change that spans texts owned by several patchers** (1 Oct,
   `n8n_whatsapp_gender.py`) edits each owner's constant, then carries them
   all to live in one write. Each field is rewritten only if live is exactly
   the old text. Until that write, no owner runs with `--apply` alone.
   **A carrier that bumps the epoch checks the prompt and the memory key only
   while the epoch is its own** (`later = MEMORY_EPOCH > its epoch`). Otherwise
   the next prompt change leaves it refusing: gender.py did, until 1 Oct evening.
   **Between the repo edit and the carrier's `--apply`, live dry runs are not
   idle, and that is expected:** `manners`, `teamnote`, `nopage` and `patch`
   follow the repo's epoch, prompt and filter, so each wants to push its share
   (1 Oct evening: 11 of 27 not idle on live, the baseline's 6 plus those 4 and
   the carrier). Never `--apply` one of them alone; the simulation on the dump
   is the idle check that counts until the carrier ships.
   **A change that ADDS nodes or wires is invisible to both checks above**
   (4 Oct, `n8n_whatsapp_typing.py`): `--candidate` and `check_patchers_idle.py`
   lay the dump's nodes over live only where a node of that name exists, and keep
   live's connections. So the carrier checks its own additions before any PUT
   (the typing patcher's `problems()`: wires, side branches, drawn above its
   siblings), and the idle check runs against the would-be workflow with its new
   nodes AND wires. That run found two patchers (`firstword`, `twobeat`) that set
   a node's whole wiring and would have deleted the new wires on their next run.
2. **After `--apply`:** the check on live is green, and every WhatsApp
   patcher's dry run is idle. **Baseline, 5 Nov: 44 of 54 not idle, and that is normal.** Every one-time
   carrier refuses once the memory key has moved past its epoch, so compare against `check_patchers_idle.py`
   on a dump of live as it is, not against a number. Older baseline: `batch.py` shows its old drift and is
   never applied; `open`, `handover`, `promise`, `transfer` and `untemplate`
   refuse on nodes removed in mid-September. Since 4 Oct the check on live also
   reads the two typing nodes (`check_typing`), and there are 30 patchers.
3. **After the owner's handset:** `check_whatsapp_rules.py --watch <deploy
   time, UTC>`, and again the next morning over real residents' traffic. Zero
   flags is shipped.

**Text a model reads changes only as an exact revert, or after a replay.** The
pins fingerprint every such text: the prompt, the inject, the three small
agents, the retry note, every tool. Changing one fails the check with
"model-facing text changed". The way through is a replay of the real inputs
that reach that model with Claude playing it (never OpenRouter), then the new
values from `--pins`. **A bug fixed is a case added** to
`check_whatsapp_rules.js`.

**Prove the check can fail.** Run it on the workflow that misbehaved
(`--execution <id>`): it must fail on exactly that bug. On 27 Sep, 20 of 110
cases and one pin failed on execution 65683's workflow and nothing else did,
and `--watch` flagged 65683 and 65694 four ways each. A check that cannot fail
proves nothing.

**Measure a race before guarding it.** The review listed three timing races
the change could widen. History said 0 of 1,683 messages for each (the fastest
real message after a greeting came 3-6 s later). They were left alone, and the
watch flags each one if it ever happens: code added for something that has
never happened is how the next bug gets in.

## Two sessions in one checkout: stage from HEAD plus your own hunks, never `git add` a sibling's file

19 Oct. Two sessions worked the same `feature/chatbot` checkout at once: one on
the model switch, one on the epoch-83 repeat fix, both editing
`scripts/n8n_whatsapp.py` and `scripts/wa_qa.py`. `git add scripts/wa_qa.py`
swept 21 lines of the other session's unfinished work into commit `982ec4d`
inside a minute of it being written, and the commit had to be amended
(`df78ad4`). The file the index takes is the working copy, and the working
copy is shared.

- **To commit your part of a file someone else is editing:** build it from
  HEAD plus your hunks only (`git show HEAD:path > tmp`, apply your edits to
  `tmp`, `git hash-object -w tmp`, `git update-index --cacheinfo
  100644,<blob>,path`), then commit. `git add` and `git commit -a` are for files
  `git status` shows nobody else has touched.
- **A clean proof needs a clean checkout.** The idle check and the gate read
  the working copy's patchers; with a sibling mid-edit, 13 of them refused on
  anchors that were not ours. The answer is a scratch worktree at HEAD with
  your change copied in (and `.env` beside it), where exactly the baseline 6
  were not idle. Never stash or revert the sibling's files to get there.
- **The housekeeping auto-commit can sweep a sibling's partial file into HEAD**
  (`4f90753` took the other session's `prompt.md` alone, 29 seconds after
  `df78ad4`). So HEAD is not evidence of a consistent repo while `git status`
  shows a sibling's files modified: read live, and read the worklog for whose
  work is in flight.
- **A pull request to `main` from the shared checkout, without touching it** (29 Nov, PR #35): build its commit on a temporary index. `GIT_INDEX_FILE=<tmp> git read-tree origin/main`, then `git update-index --cacheinfo 100644,$(git rev-parse HEAD:<path>),<path>` for each file, `git write-tree`, `git commit-tree <tree> -p origin/main -F <msg>`, and `git push origin <commit>:refs/heads/<branch>`. No checkout, no worktree, no `.env` copy; CI runs the checks. It works when `main`'s copies equal your change's base (`git diff --quiet origin/main <base> -- <path>`).
- **Say so to the other session** (`ListAgents` / `SendMessage`): what went
  live, which hunks are yours, and that any dump it made before your write
  carries the old node.
- **A carrier's change set is not fixed while a sibling is mid-flight** (19 Oct,
  16:10 UTC). `n8n_whatsapp_norepeat.py` reads `MEMORY_EPOCH` from the working
  copy and, by its `later` rule, hands the prompt, the tool texts and the memory
  key to a later epoch's carrier when one is already declared. The other
  session's uncommitted bump to 84 turned the gated 14-change apply into a
  10-change one without a line of the carrier changing. So a command handed to
  the owner ("run `X --apply`") is only good from the checkout it was gated in:
  name the commit, and when the shared tree has moved on either apply from a
  scratch worktree at that commit or re-gate the two carriers as a pair and hand
  the owner the pair. 19 Oct took the pair (norepeat then lowkey, gated as one
  stack by the other session), because the single apply would have put the old
  prompt and memory key behind the new guards, a state nobody had tested.

## Send removes promises; it never sends a reply back for one

1 Oct. Owner: *"ok lets fix that but make sure it wont break any other feature."* The prompt
forbids "soon", "they'll get back to you", "don't worry, I'm on it", "help is on the way", and the
model wrote them anyway (2 of 3 real replies after the 27 Sep deploy). `promise v1` in Send
(`scripts/n8n_whatsapp_nopromise.py`) removes them, after the greeting filter and before the
buttons rule, with the greeting filter's contract: it only removes. It cuts the clause when a clean
sentence is left, else the sentence. It never touches a ticket number or a link, never empties a
message, and is byte-identical when nothing matches.

**Why not a `Reply usable?` guard.** A rejected reply is rewritten by a pass that cannot see the
first pass's tool results. Most promises sit right after an opened ticket, so a retry would open a
second one, and a second rejection goes to `Open it anyway` (a stub). For text that is wrong but
whose turn did real work, remove the words in Send. Send the reply back only when nothing was done.

**The list is the rule.** The phrases live once, in the patcher (`PHRASES`), used by the filter and
by `--watch` (`PROMISE_PY`). A phrase added is a case added to `check_whatsapp_rules.js`, and the
full `--replay` read in full, because a cut that reads fine in a test can leave a fragment in a real
reply (1 Oct: a dangling "אם…", found only by reading all 53 changed replies). The messages table
and the dashboard keep the model's raw text, so what residents got is read from the executions
(`--watch`), never from the table.

## The bot writes to one person: masculine until she writes in the feminine

1 Oct, epoch 70, live 13:02 UTC (`scripts/n8n_whatsapp_gender.py`). Owner: *"it still uses how can i help you
all which is awkward"*, and the bot should switch when the person writes in the feminine. The
prompt had said "plural, always" since 31 Aug, written so the model would not guess a gender after
a no-gender line made it write ספר/י. Now:

- **The rule** is one paragraph of `prompt.md` ("ועוד דבר אחד, על עברית"): singular; masculine
  until it is clear a woman is writing ("אני צריכה", "אני גרה"); then feminine to the end, with no
  remark; never a slash. The bot's own memory keeps the switch: its feminine replies stay in the
  window after her cue scrolls out.
- **The three small writers** (`Worth a word?`, `Say it again`, `Could not answer`) see one message
  and no history, so they write in words that fit both (לך, שלך) and cannot contradict a switch.
- **Code that reads "you" knows both forms.** The team note's promise list (`teamnote.SAID`), the
  promise filter v2 (`nopromise.PHRASES`), the opener shape (`retry.OPENER_RE`). A phrase with
  "you" added to any of them gets אליך / אלייך / אותך / איתך beside אליכם / אתכם / איתכם.
- **Incoming calls follow the same rule (owner: "apply to incoming as well"; live 2 Oct 06:04 UTC).**
  The voice reads every ending aloud, so there the rule hands the model pointed forms for the
  words spelled alike for both (לְךָ / לָךְ, שלְךָ / שלָךְ, איתְּךָ / איתָּךְ, התקשרתָּ / התקשרתְּ),
  the same ones the debt call speaks, and asks for every word that ends in the address suffix
  to be pointed (a bare "מה שלומך?" can be read either way). The opener says "לְךָ" before
  anyone has spoken.
- **A voice prompt change is tested the same way, without a call:** one Claude player per
  simulated call, given the rendered opener, the rendered prompt and the live tool definitions,
  with fixed tool results, playing both the model and a scripted caller
  (`docs/assistant/transcripts/2026-10-01-inbound-replay-singular.md`). It checks the words. How
  the voice reads the pointing, and gpt-4.1's own compliance, only the owner's one test call shows.
- **Not used: the WhatsApp profile name.** Debt calls choose by the name, because a voice agent
  must speak before the person does. On WhatsApp the person's own words come first.
- **Checked:** `--watch` flags a plural "you" in anything sent, and a masculine "you" to a resident
  who wrote in the feminine earlier in the same window. A feminine reply with no cue in the
  window is an info line (the cue may be older). `wa_qa.py`'s rubric flags the same three. The
  regexes live once, in `check_whatsapp_rules.py` (`PLURAL_YOU`, `MASC_YOU`, `FEM_YOU`, `FEM_CUE`).

## The representative button says hi: the one greeting after the menu

1 Oct, evening, epoch 71 (`scripts/n8n_whatsapp_rephello.py`), live 13:52 UTC on the owner's
"make it live". The owner tapped לדבר עם נציג right after the menu and got "כאן מיכאל מהומי'ז! 😊 במה אוכל
לעזור לך?". The model had written "היי, " and Send's greeting filter cut it, as his 27 Sep table
says. His ask: *"the agent should be like hi how are you this is michael from homies..."*.

- **The rule now:** that one tap opens like a person joining the chat: "היי" (never the hour's
  greeting, which the menu already gave), a how-are-you, the name, and how can I help, in one short
  message. The other two buttons, anything typed after the menu, and every other row of the
  greeting table are unchanged.
- **Where it lives:** the prompt's tap paragraph. The two general clauses it would contradict (no
  greeting after the system's; only the resident opens how-are-you) name it as their one exception,
  so no new rule competes with them. In Send, manners v3's `repTap` (Sort's `tap === 'other'`, the
  same test as the `opener` guard) keeps one hello and the name.
- **Checked:** 10 gate cases (four fail on the old code); a replay state for the tap, where 226 past
  replies keep their hello and nothing else changes, with 0 changes in the other seven states;
  `--watch` (the tap answered without the name is a flag; without a hello, or with the hour's word,
  an info line); and the rubric (`rep-no-hello`, `rep-no-how-are-you`, `rep-hello-repeats-menu`,
  `how-are-you-again`; the tap's how-are-you does not count as a second question). The
  Claude-played deck (33 conversations): all 5 taps right, 0 greeting flags anywhere else.

## A request for a manager: help first, then the details, then the note

18 Oct, epoch 79 (`scripts/n8n_whatsapp_askfirst.py`, live 13:55 UTC), on the owner's instruction:
- **First reply:** "I'm here to help you".
- **Second reply, if he still wants a manager or the team:** ask what exactly he needs and what the situation is, and say Michael will try to help or pass it on.
- **The team note comes only with the information.**

- **Later the same day, epoch 80 (`n8n_whatsapp_hearyou.py`, live 14:13 UTC):** the owner wanted it "natural like a call center but human like yes i hear you can i get some details ... lowkey trying to fix everything by yourself before ... sending it to the team".
  - **What went wrong in 79:** it told Michael what to say ("say you're here to help", "say you'll try, and if not, pass it on"), and he said it word for word.
  - **The passage now describes the person:**
    - he shows he heard and asks for the details;
    - the talk stays on the matter, not on who will handle it;
    - he tries his tools first.
- **Where it lives:**
  - the prompt's passage right after "בקשה שמעבר לך נרשמת", described, not scripted;
  - the identity paragraph's "prefers a person";
  - `notify_team`'s description.

  The request is no longer on the list of things noted at once. (Until epoch 82, someone who still wouldn't say after the second question was noted with what was known; see the epoch 82 bullet below.)
- **An offer is not a report.** The team-note backstop (`teamnote.SAID`) used to make a note whenever a reply put a pass-on verb next to a team, so "כדי שאוכל לעזור, או להעביר את זה לצוות, ספר לי…" would have noted an empty request.
  - **Now:** a verb with an offer or a condition in front of it ("אוכל / אשמח / כדי / או להעביר", "ואם לא… אעביר") is not "the team knows".
  - **Unless:** the same reply also has a past-tense report or a call-back promise.
  - **Over the 1,048 past replies:** two notes change, both offers that should never have made one.
- **A typed request for a rep is not the tap (epoch 81, `n8n_whatsapp_unasked.py`, live 14:43 UTC).**
  - **What happened:** on the owner's handset Gemini answered "אני רוצה לדבר עם מנהל" with the tap's "היי, כאן מיכאל מהומי'ז. מה שלומך היום? 😊", and the greeting filter left only the question. Claude never did this offline.
  - **The prompt:** one sentence now says it at the point of use.
  - **The `unasked` guard:** off the tap, a reply that asks how he is when he did not ask first goes back once.
    - It reads `HAY_STRICT`. "מה המצב" and "מה קורה" ask about the matter too, and HAY_ALT, which `rephay` reads, would send good replies back.
    - Over 1,050 past replies it would have caught exactly the two of 14:21.
- **The reason is the answer (epoch 82, `n8n_whatsapp_procedure.py`).** On the owner's handset after 81, five requests for a manager got "what is it about?" five times, shorter each time. The owner: *"like a parrot it should be like i understand you i order for me to do that ... its the procedure we need to get information before we can do something"*.
  - **The cause was our own guards, not the model.** Gemini's first drafts explained why the details are needed. `echo` and `clerk` (27 Sep, made for fault reports) sent them back, `Try again` said "just ask", and the second pass went out unchecked as the bare question.
  - **Now:**
    - **Michael explains.** He shows he understands and says, in his own words, that before anything goes to a manager someone has to know what it's about. This is the one place where the reason for asking is part of the answer.
    - **Pressed, he never asks the same question twice.** He explains another way, and the topic alone is enough.
    - **Nothing goes on without the matter,** however often the tenant asks.
  - **A chat about a manager** is read off the resident's own rows among the last twelve (`retry.MGR_CTX`), with the tap's row excluded. There, `echo` and `clerk` pass and `Try again` names neither. They still send a reply back if it also makes a promise Send would cut. Without that, "כדי שאוכל לעדכן את הצוות ולדאוג שיחזרו אליך, מה הנושא?" would lose its question to the promise filter, and the backstop would note an empty request.
  - **"are you the manager?"** is asking who he is talking to, so Send keeps the name (`manners v4`). A cut takes "מצוות השירות של הומי'ז" with the name, never leaving a fragment.
  - **The backstop reads sentence by sentence.** A condition or purpose clause ahead of the verb or the call-back promise holds that sentence back.
    - **In a manager chat,** the note needs a past-tense report, an explicit "אני מעביר את…", or a call-back promise. Explaining the procedure means talking about passing things on in every reply ("אני זה שמעביר פניות לצוות", "להעביר… אני כן"), and none of that is a report.
    - **Over every past reply:** 97 notes instead of 103. The 6 lost are "if you want, they'll get back to you" offers.
  - **Lesson: a style guard can turn the model's good draft into the bad one.** A rule written for one situation (a clerk asking for the building) fired in another, where the same words are what the owner wants. Before blaming the model for a reply, read its first pass in the execution (`Try again`'s `first_output`).
- **The incoming phone agent handles a request for a manager the chatbot's way since 3 Nov, 14:23 UTC** (owner: *"i want the voice agent to be sounding like the chatbot when the person wants a manager it will act like how the chatbot handles everything"*; `docs/assistant/demo-inbound.md`, "3 Nov").
  - The request is noted at once (caller_request) and quietly. The caller hears that Michael cares and is doing all he can, then, if the matter is not known yet, a gentle "what happened?". Once it is known, even from before the request, the matter is his to the end.
  - The chatbot's one voice comes with it, in phone words: no team, manager or management in anything he says, and a note is "a note in our system". `notify_team`'s own text and the "team note" wording in three other intake tools moved with the prompt, because on WhatsApp the tool text beat prompt-only fixes twice.
  - So a change to how the chatbot speaks, or how it handles a manager, now has a twin on the incoming agent. Carry it across only when the owner asks; chatbot first still holds. **10 Nov: the owner asked again, for everything, so the twin now covers the whole fence (the standing decisions at the top).**
  - **The debt agent still hands a request for a person to the team.** Its prompt says someone from the team will call back, and it ends the call. It was not part of the 3 Nov change.

## A gatekeeper model's NONE is not a guard; the necessary condition goes in code

1 Oct, evening (`scripts/n8n_whatsapp_payack.py`, live 14:20 UTC). `Worth a word?` writes the "one moment, I'm
checking" before a payment link, and its prompt says NONE to greetings, thanks and goodbyes. In
every retained run where it wrote anything (27 Sep - 1 Oct), it wrote an invented payment request:
on "hello good afternoon" twice, then on the owner's goodbye (*"wth is this"*).

- **The rule:** when a small model decides whether something may go out, the code checks the
  condition the model was supposed to check, wherever words can decide it. The payment note now
  needs a payment word in the resident's own message (`firstword.PAY_HE` / `PAY_EN`). The words
  are one list, read by the gate and by `--watch`.
- **What a node is told was sent must be what was sent.** `Carry on` had passed the model's note
  to the answering model as "already sent" even when `A word first?` held it back. It now passes it
  only when `Say it now` ran, the same test Send's greeting filter uses (`ackSent`).
- **A held-back note costs nothing.** The answer still comes, and the two-part payment reply still
  splits (`!acked && paid`), so the gate is only allowed to hold notes back, never to send one.

## An outside bot can test Michael live, as real tenants (5 Nov)

- **The brief:** the owner's Grok bot works from `docs/features/11-whatsapp-bot/grok-tenant-tester.md`. It holds:
  - the hard limits: בר כוכבא 23 apartment 2 only, invented names, never pay, the plan's ~45 messages;
  - how real tenants write;
  - 11 conversations;
  - the rules R1 to R25.
- **It mirrors the live prompt and the tester checklist.** A change to what Michael should do changes the brief in the same commit. Epoch 100 (9 Nov) missed this, and the brief caught up the next day; check the brief whenever an epoch moves.
- **C8 depends on the hour since epoch 100.** An urgent fault outside office hours (Sun-Thu 09:00-17:00 Israel) also gets Homies' emergency line, so the brief has the tester note the Israel time and judges C8 by it. A weekday run between 15:00 and 23:00 PH only ever sees the in-hours answer.
- **A person assigned to a chat silences Michael in it, and a chat sent from Chatwoot's "New conversation" form is self-assigned to the sender (26 Nov).** Sort keeps quiet whenever the assignee is a User. A contact's new message goes to their newest unresolved conversation (`lock_to_single_conversation` is off). So a staff opener keeps Michael out of that tenant's chat until it is unassigned or resolved, by design, and a tester's stacked chats must be resolved before a run (26 Nov: the Grok quote run got no reply in #106, self-assigned on 22 Nov).
- **Briefs since 26 Nov:** `grok-quote-test.md` (quotes, "what is Homies") and `grok-noise-test.md` (noise: understand first, no urgent line; a neighbour's music gets no service call). A run from the owner's number now writes to Homies' real number, and its tickets go into OXS.
- **A quote request ran end to end on 26 Nov** (the Grok run, conversation 108): the note tagged Management. `call_outcomes` cannot count WhatsApp quotes: the n8n router stores every WhatsApp note as `caller_request`. Its brief is `grok-quote-test.md`. A team tag reaches that team's members (as administrators or inbox members), never every administrator: a quote tags Management (Yariv, עדן ממן, our Assaf Clix login), and Ido Clix ADMIN, an administrator outside the team, is not tagged.
- **It costs real money, unlike `wa_qa.py`:** real model calls, about 4 cents a reply. It also opens real test tickets, and they stay.
- **Every ticket it opens is also an open call in Homies' OXS.** It writes from the owner's +63, the one
  number the OXS mirror copies, so each ticket lands as a service call in בר כוכבא 23: about five a full
  run, 37 of the 53 mirrored calls by 10 Nov (since 5 Nov). Say so with the price when a run is proposed.
- **Its copy of the chat drops some emoji and adds others** (10 Nov: the "stray space" it reported in C3.4 was a 🙏, twice, and C1.2's 😊 was missing; the seventh run's C10.7 showed a 🙂 that was never sent; run 8's C1.3 put a trailing 🙏 mid-message). Read its emoji counts, their places and its typos against the executions before acting on them.
- **Asked for a short retest, it runs the whole guide** (10 Nov, twice: 48 and then 41 messages where 16 were asked, about $1.60-1.90 a run instead of about 60 cents). The guide's own plan of ~45 messages wins over a paste that only says "short". A retest paste says it is not the full plan, lists the steps, and caps the messages ("no more than 12 messages in total, then stop"). Read the report's message count before comparing it with what was asked.

## How the WhatsApp bot is tested without a model call

1 Oct. Owner: *"i want you to do a automated testing of the chatbot like doing ab
testing qa and stuff i dont want you to use openrouter credit strictly."* The
gate above tests code; `scripts/wa_qa.py` (with `wa_qa.js` and
`wa_qa_scenarios.json`) tests the model's behaviour, with Claude as the model
and the live code around it, and spends nothing:

- `bundle` reads the live workflow (GET only), extracts the code the way the
  gate does, and writes per-variant context files (the system prompt, the
  tool definitions with their `$fromAI` docs, the ack model's prompt), the
  player protocol and the deck. A variant is a spec: a prompt file plus
  tool-doc overrides, so an A/B is two bundles of the same deck.
- Claude players (one subagent per scenario and variant, blind to the rubric
  and to which variant is live) play the ack model, the answering model and
  the resident; fixtures stand in for the tools. The deck they see carries
  neither the expectations nor the judges' questions (1 Oct evening: a judge
  line had named the gender check).
- `grade` runs every turn through the live expressions: the inject with the
  scenario's clock, `A word first?`, every `Reply usable?` guard, `Try again`'s
  note, `Send`'s filter and buttons, the payment split. What is graded is what
  a handset would get. A rubric and the scenario's expectations follow.
- `judge` writes blind packets; Claude judges rank the variants per scenario;
  `report` merges everything.
- Since 5 Oct the truth guards also read the chat's last twelve bot messages
  (`recent`). A player passes them to `turn` on every message, and since 7 Oct
  `grade` forwards what the transcript recorded (`recent`, and `first_try` on
  a retry). Without them, a ticket number from an earlier turn reads as
  invented.
- **For the owner, a run becomes a page (7 Oct, "Michael's Test Chats").** It
  shows each chat as a phone thread, Hebrew with English under every line, and
  is published as a private artifact. The transcripts go in the repo with phone
  numbers and links masked.

**What it proves and what it does not.** The code paths are real, so a guard
that eats an honest reply shows up here before a resident meets it (two did on
1 Oct). The model is Claude, not Gemini, so a clean run says the prompt and the
rules hold up, and an A/B says what a wording change asks for; it cannot measure
Gemini's own slips. Slang, "בהקדם" and an off-list emoji never appeared under
any variant on 1 Oct, A included, while Gemini wrote all three on 30 Sep: a
rule the prompt already has cannot be strengthened by words and then verified
offline. The testable fix for that kind of slip is a guard, which the gate
can prove. The final proof is still the owner's handset.

**A bug found on a handset is a scenario added to the deck**, the way a bug
fixed is a case added to the gate.

**A client's feedback is tested by picking from the decks, not by writing new scenarios (26 Oct).**
For Yariv's points, 22 existing scenarios from three decks were copied unchanged into two subset decks:
the scripted ones, and the free ones with the decks' shared `defaults`. They run with `--deck <file>` on
every command. The run is in `docs/assistant/transcripts/2026-10-26-yariv/`.
- **The rubric's handset flags need reading before they are counted.** Four of the five rule types were
  false there: a negated "לא יכול להבטיח" counted as a promise; an office number the tenant asked for
  counted as unasked; the rep tap's 😊 counted as an emergency emoji before the gas was mentioned; and
  "מה המצב שלה" (of a ticket) counted as how-are-you.
- **The judges agreed on one thing across five emergency chats:** the danger step's fixed
  "זה הדבר היחיד שאני יכול לעשות מכאן" reads cold. The 1 Oct run and its findings are in
`docs/assistant/transcripts/2026-10-01-whatsapp-qa-abc.md`.

**4 Oct: the whole bot, 48 scenarios** (`docs/assistant/transcripts/2026-10-04-whatsapp-feature-test.md`). The deck covers every button and tool. It adds a
voice note (`"kind": "file"`, the inject's second note), a captioned photo, an unknown ticket
number, a failed identity check, a cancellation, two faults in one message, an angry repeat, a
02:40 flood, and a question with no answer. Two lessons:
- **A prohibition in the prompt gets said aloud.** "Never tell them what to do, even when asked"
  came back in 4 of 4 distress scenarios as "אני לא יכול להגיד לך מה לעשות" ("I can't tell you
  what to do"). Every judge marked it cold. A rule that only says what not to do leaves the model
  to announce the refusal: give it what to say instead (what was done, and that he is here).
- **Four scenarios to a player agent works.** Each conversation starts from an empty memory, with
  the expectations unseen. 12 players and 6 judges covered 48 scenarios instead of 96 agents, with
  no sign of one conversation leaking into the next.

**4 Oct evening: the three buttons, 15 free residents** (`docs/assistant/transcripts/2026-10-04-whatsapp-menu-buttons.md`). A free resident's card says who
they are, how they type, what they know and what they want. After the hello and the tap, the
player is that person and reacts to the phone's text. Three lessons:
- **A scripted resident tests the rules; a free one tests the conversation.** The 48 scripted
  scenarios could not find what these 15 did:
  - the stock "anything else?" provoking a man stuck outside;
  - "3 business days" frightening a woman with water by her lamp;
  - two residents asking whether Michael is a bot.

  People react to tone, and only a resident who can react shows it.
- **Grade the handset, not the model.** Four of the run's findings live between the model and the
  phone, in Send, and none of them is visible in the model's output:
  - the link mid-sentence (`\s{2,}` eats blank lines);
  - two wishes cut by `promise v2`;
  - a comma lost with "אני על זה".

  `wa_qa.py turn` returns the handset, so the resident answers what a phone would get.
- **Play the retry, or the transcript lies.** The live bot rewrote three blocked drafts (all false
  alarms), so no phone ever got them. The `Conversation so far` window memory saves every model
  run and the guards come after, so a rejected draft stays in memory. Try again's "your previous
  answer" relies on that. This is inferred from how n8n's agent saves memory and from the note's
  wording, not measured.

**A Hebrew translation of a report is a sibling file, `-hebrew.md`, not a rewrite in place
(4 Oct).** `2026-10-04-whatsapp-menu-buttons-hebrew.md` sits next to the English original. Drop
the italic English gloss under each already-Hebrew line (no longer needed once the whole document
reads in one language); keep a line exactly as it was actually typed when that is itself the
point (Sarah's English messages in conversation 4 stay English — the finding is that English in
got Hebrew out). **It is a translation, not a second source of truth**: if the English report is
edited, the Hebrew one goes stale silently, because nothing regenerates it.

**A comparison is a dated snapshot, and the newest one wins (5 Oct).** The 22 Sep old-vs-ours
table was right on the day and went wrong within two weeks, because the bot changed under it and
nothing re-read the old side. Put the date in the file name, say which side was read today and
which was carried over from an earlier scan, and when a newer comparison exists, point at it from
HANDOVER so the old table is not copied into a report. Since 6 Oct each row also says how it was
tested and when ("Live, 5 Oct: …", "Practice run, 4 Oct: …", "Not tested live"): a verdict with no
test behind it is a claim, and the owner asked for the comparison "based on the features we have and
tested".

**4 Oct evening: the warm word is caring, not irritated (owner).** Reading the 15 conversations,
the owner said "איזה מעצבן" and "אוף" do not fit the bot at all. The word before the question is
care for the resident; it is not the bot getting annoyed alongside them. Two causes were in the
prompt:
- **The example list is what gets said.** "איזה מעצבן" was listed, and 11 of 27 reaction replies
  carried it.
- **"כמו שחבר היה מגיב" invites a friend's "אוף".**

The first fix changed only the example and the framing, because on 17 Sep a ban on the opening
word fought the rule that asks for one. In a blind replay that halved the irritated openings
(13 to 7 of 27) but left "אוף, איזה מעצבן" for the angriest resident. A feel described in the
prompt moves the average; a word the owner wants gone "at all" has to be named. So one sentence
names "אוף" and "מעצבן", with the caring word still required and listed. In the blind replay,
that took the irritated openings to 0 of 27, without the bot ever announcing the rule. It went live
on 4 Oct at 14:53 UTC (epoch 73). Nine conversations on live then had none in 62 replies.

**A warmer bot meets the promise filter more often (4 Oct).** After the change, Send's `promise v2`
cut 4 replies in 9 conversations:
- **Three were wishes with "בקרוב"** ("may it be sorted soon").
- **One was a negation:** "אם ומתי יחזרו אליך אני לא יודע" ("whether and when they'll get back to
  you, I don't know").

The filter reads words, not meaning, so it cannot tell a wish or a refusal to promise from a
promise. When it cuts the answer to the question that was asked, the resident sees an evasion ("you
didn't answer"). Any fix belongs to the owner's call on finding 2 of the menu-button report.

**A stand-in must copy the real tool's guards.** A retry re-calls tools it cannot remember calling.
Where the real service deduplicates (open_request's 30-minute guard), a stand-in that does not will
show a phantom second ticket. The deck's defaults now return the first reference as `duplicate`.

**A voice call has no code around the model (5 Oct).** On WhatsApp, Sort, the inject, the guards and
Send all touch every turn. On a Vapi call, the rendered prompt, the first message and the tools are the
whole context, and the model's words go straight to the voice. So `scripts/voice_qa.py` has no `turn`
helper: the bundle renders the prompt for the call's hour and values, and the player does the rest.
**Check the price list before you quote a cost:** `prompt_probe.py` printed gpt-4.1-mini prices while
running gpt-4.1, a fifth of the real figure.

**What a model-run test costs (5 Oct, measured).** Six voice calls are 42 model calls and about 198k tokens
in, because the prompt and tools ride on every call. That is $0.41 on OpenRouter at list price and about
$0.16 once the repeated prompt is cached. The caller's model is about a cent. Tests are cheap in dollars:
the reason for Claude-played runs is the owner's rule on OpenRouter credit, not the price.

**A Claude-played call is not the live model (5 Oct, the same 6 calls on OpenRouter, $0.17).**
- **What the real gpt-4.1 did that Claude playing it never did:**
  - It said it was "a real person, not a computer" when the caller asked.
  - It spoke in 65-word paragraphs, where the Claude-played turns averaged about 20 words.
- **What the Claude-played run showed that the real run did not:** its own slips ("מעצבן", "בקרוב").
- **Rule:** use Claude-played runs to find gaps in the prompt and the logic, and the real model, with the owner's go, to find how this model actually behaves. `voice_qa.py play` runs the real model; a call costs 2 to 4.5 cents.
- **The same held on WhatsApp (5 Oct, 9 conversations, $0.22).**
  - **Blocked drafts:** the bot's own checks blocked 14 of Gemini's 59 drafts, against 2 of 62 when Claude played it.
  - **What only Gemini did:**
    - It called itself "a large language model, trained by Google".
    - Say it again wrote "ticket 123456".
  - **Cost:** `wa_qa.py play` costs about 2 cents a conversation.
  - **Say it again's output is not proof:** its "don't invent a ticket number" line did not hold, and Second try usable? passed the made-up number. A failed Second try usable? sends nothing at all.
- **Tenants who act like real ones change the result (5 Oct, the same 9 cards again, $0.22).**
  - **Who played whom:** Claude played the tenants: pieces, typos, pushing back, giving up. The bot was Gemini itself.
  - **More blocked drafts:** the bot's own checks blocked 29 of 72 drafts, against 14 of 59 with a model playing the tenants.
  - **Say it again ran 6 times with no good outcome:** 3 untrue claims were sent, and 3 turns got no reply.
  - **How to test the WhatsApp bot from now on:** Claude tenants through `wa_qa.py say`. `play`, with a model as the tenant, is only a smoke test. The owner asked for tenants who "act like a real tenant".
- **The incoming voice agent is tested the same way (5 Oct, the owner's "go", four calls, $0.23).**
  - **Method:** Claude tenants through `voice_qa.py say`, one blind player per card, and only the agent runs on OpenRouter.
  - **Tool answers:** the stand-ins run the deployed function's own lookups on בר כוכבא 23's live rows, read-only. They are not hand-written fixtures, because those drift: the 5 Oct deck's balance fixture already used field names the function no longer sends.
  - **Cost:** a call is about 5.6 cents.
- **The debt agent is tested the same way (5 Oct, five calls, $0.09).**
  - **The call details:** composed as the dashboard composes them (`call.ts` and `v_debt_call_queue_person`, in the format read live). The residents are invented, at the test building's real fee.
  - **The tools:** answered by `voice_qa.debt_tool` in the deployed shapes.
  - **No token cap:** a thinking model (gpt-5.6-sol) is run without the 250 cap, because its thinking counts against a cap and how Vapi applies one to it is unknown. The tokens each turn used are reported instead.
- **A document of the chatbot's real chats comes from the inbox, but not only from it (5 Oct, `wa_chats_doc.py`).**
  - **From Chatwoot:** the bot's replies and its team notes, read through the API (GET only), exactly as the phone and the team saw them.
  - **From the run's record:** the tenant's side of a `wa_qa.py live` test. Those messages are injected into the webhook, so the bot answers them but Chatwoot never stores them.
  - **Check:** every reply is matched word for word, and a miss is counted, not hidden.
- **Gender on the voice agents is settled at the voice, not in the prompt (7 Oct research, `docs/reference/voice/hebrew-gender-consistency-2026-10-07.md`).**
  - **The fact:** Hebrew writes לך, שלך, שלומך and the second-person past the same for both genders. The prompt asks the model to write them pointed; measured, gpt-4.1 does so 30% of the time and gpt-5.6-sol never. Bare, Cartesia sonic-3.5 reads לך masculine and שלומך feminine, so one call mixes.
  - **Reused outside Homies (11 Oct):** the voice lessons, made generic, are in the owner's `Downloads\Hebrew Voice Agent Kit\`. It is a copy for new projects, not a source for this one: fixes here are not mirrored there.
  - **The rule:** a Cartesia pronunciation dictionary (bare word → pointed word, `scripts/cartesia_dicts.py`) makes the owner's default deterministic; the prompt keeps only what the dictionary cannot know (the switch to the feminine, pointed feminine forms, a name is never evidence, את is always אַתְּ).
  - **Why not more prompt:** an instruction the model can ignore is not a constraint; this is the voice-side twin of the WhatsApp lesson.
  - **How to read the transcripts:** Vapi's stored bot lines are normalised text (points gone, replacements applied), never what the voice was handed; the tool webhook body carries the real first message.
    - **They can be wrong about his words (27 Dec):** one call had "מישהי מעצבת" where he said "מישהי מהצוות", and "אילו" for "הלו"; another had "תפסת אותך" for his "תפסתי אותך", and "ותרצה" for his "ותרצי", which looks like a gender slip and is not. What he wrote is `completionText` in the call's own log (`artifact.presignedLogUrl` from a fresh `GET /call/{id}`).
    - **Their times run about a second ahead of the recording,** his and the tenant's alike. A pause between two stored lines is right; one up to the end of the call is a second short. Measure that on the recording (`presignedAssistantUrl`, `presignedCustomerUrl`).
  - **Live since 7 Oct evening:**
    - **Where the dictionaries live:** both sit on Homies' Cartesia account (`CARTESIA_YARIV_API_KEY`), the account that owns both live voices.
    - **What the agents carry:** both carry the masculine one. The ids are in `.env`. A debt call to a woman starts with the feminine one (8 Oct), and the switch tools change it in mid-call (22 Dec).
    - **Glued forms:** Cartesia matches whole words, so a glued form (שהתקשרת, ולך) needs its own entry.
    - **A new word (27 Dec):** it goes in `WORDS`, then `python scripts/cartesia_dicts.py --key CARTESIA_YARIV_API_KEY --apply` updates both dictionaries in place. The ids stay, so nothing changes on the agents, and it is live from the next word spoken on both phone lines. It reads back and puts the old words back if anything differs. `--delete` makes new ids and is not needed.
    - **Before adding a word, hear the bare one.** The voice picks a gender from the sentence where it can ("הוא רואה" is ro'e, "היא רואה" is ro'a), so an entry for a word it already reads right can only break it. And a word that is also a noun (הקדשת, העברת) stays out bare; its glued form (שהקדשת) is safe.
  - **The dictionary is not a guarantee for a mid-sentence לך (8 Oct).** On the owner's ear (incoming sample 1), the short לך inside a sentence ("לבדוק לך מה", "לעזור לך בו") can come out like "lakh", dictionary on or off. Pointing (לְךָ) and the ה spelling (לְכָה) scattered the same way. A line-final לך, שלומך, ששאלת, בשבילך and שהתקשרת measured masculine.
    - **The lever left is wording:** Michael leaves לך (שלך, בשבילך) out when the sentence is natural without it. In the incoming prompt, LIVE 8 Oct 09:57 UTC; practice: 0 mid-sentence לך in Michael's own lines, against 12 the day before. The fixed opener's לְךָ is the one left.
    - **To check a word by ear (27 Dec):** render it pointed both ways on the live voice and run `local/voice-ear/ear.py` on the clips (on this PC, free). Whisper writes both genders the same; this writes the sounds, "hitkavanta" or "hitkavant", by two readers. **A vowel is harder:** the general reader writes "a" for both ro'e and ro'a, and the Hebrew one follows the grammar until the word is cut out of its sentence. On 27 Dec I took the first for a fault he does not have.
      **When the two listeners disagree (28 Dec):** cut the word 25 ways, from the call and from known man's and woman's readings of the
      same words, and count what comes after the t. That settled "תפסת אותי" at once: "a" 25 of 25, 0 of 25, and 25 of 25 for the call.
    - **The limit:** mid-sentence, the next word blurs the ending.
    - **`call` in `scripts/vapi_sync.py` has no time limit (28 Dec):** one hung request left a watch blind for five hours, with nothing
      printed. Anything that runs long sets `socket.setdefaulttimeout(45)` first and prints a line every hour.
- **Who pays for the voice (asked 8 Oct).** On calls, Homies' own Cartesia account: the client's key is Vapi's Cartesia credential, so Vapi bills nothing for speech. Vapi's credit pays for its platform, the transcriber and the model. Test renders made from here spend Homies' Cartesia for Michael's lines (the clone lives only there) and our own key for the other voice. Cartesia publishes no balance.
- **A woman on a call: what gets her gender right and what does not (8 Oct test).** The verbs follow her on both agents. The pronoun suffixes do not, unless they reach the voice marked feminine, and the real models rarely mark them. On debt calls the gender is known before dialling, so the fix belongs at the voice: the feminine dictionary per call. On incoming calls it is learned mid-call, so the fix can only be in the wording: once she shows herself, phrasing without the suffix comes first (LIVE 8 Oct 11:12 UTC). The debt fix is LIVE (dashboard `cf9f141`, 8 Oct).
- **A test call with a woman is played to the real models' habit, not Claude's (8 Oct).** Claude points Hebrew readily; the real models mostly do not (30% incoming, 0% debt, measured 7 Oct). A stand-in that points every word would make the woman's call sound right when production does not, so the brief tells the players the measured rate.
- **The payment link is offered as help, not asked for (owner, 8 Oct; LIVE 09:57 UTC).** After the facts, Michael offers to send the link to WhatsApp now, during the call, so the tenant can settle it whenever it suits him, even after the call. The owner gave the idea, not the words (*"dont copy that like a script"*), so the prompt says what the offer does and leaves the wording to the model.
- **A debt call earns the money talk with a little conversation and a "do you have a minute?" (owner, 7 Oct).**
  - **What he asked for:** *"like a human representative would talk not straight to the point"*.
  - **The order now:**
    - the opener's "how are you";
    - a real reaction (answer back if asked);
    - "do you have a minute for something important?", and a wait;
    - then why he called, with the flat, the months and the amount once;
    - then the link question.
  - **A busy tenant is not pushed.**
  - **This replaced the 29 Sep "reason first, details in a separate turn" split, which the model did not keep.**
  - **What the prompt describes:** the beats, not the Hebrew words (rule 1 of `docs/features/10-debt-followup/prompt.md`). The example conversation was shown to the owner in chat, and no example line goes into the prompt.
- **Both Hebrew agents speak with one voice, the 31 Aug clone `ba765d50` (owner, 7 Oct).**
  - **Why clone A went:** the incoming line's clone A from 2 Oct (a 10-14s "livelier" clip, the happy tag, 0.8 speed) sounded *"like coming from a karaoke mic"*.
  - **What the measures showed:** no clipping, no echo, and the same pitch. The sound was the clone's timbre, which no speed or emotion setting changes.
  - **The lesson:** a clone takes the character of its clip. A short clip makes a thin voice, and brightness belongs in the words: the "!" rule stays.
  - **Next lever if a livelier voice is wanted again:** a new clone from a longer, clean recording, judged by ear before it ships.
- **A voice test the owner can hear needs audio, not a transcript (7 Oct).**
  - **Why:** Vapi's stored lines are normalised, and a Claude-played transcript shows wording only; neither shows how a word is pronounced.
  - **How:** `scripts/voice_qa_audio.py` turns a voice_qa run into MP3s.
  - **Which account:** Michael's lines must be rendered on Homies' Cartesia account, because the two clones and the dictionaries live only there. The caller's lines go on our own key.
  - **Where renders go:** `voice/samples/test-<date>/`, which git ignores in full (`*.mp3` by extension, the folder by `voice/samples/test-*/` since 7 Oct). A render is for the owner's ears on this PC, never for the public repo.
  - **For other people:** the renders go up as a private artifact page with the MP3s attached (7 Oct, "Michael's Test Calls"), never into the repo. The page says plainly that the calls are simulated, and sharing it is the owner's call.
- **A rehearsal on the Voice page counts as a real call attempt (checked 7 Oct, the second time after 25 Sep).**
  - **Why:** the page itself never touches `attempts`, but the debt agent ends every call with `log_call_outcome`, which bumps the charges. `v_debt_call_queue` keeps only `attempts < 4`, so the fourth rehearsal takes the test debtor off the list. It looks like a deletion and isn't.
  - **The fix:** `scripts/bk_reset_attempts.py --apply` restores בר כוכבא 23's unpaid demo charges, and only those.
- **The incoming agent runs at Vapi's default of 250 tokens a turn (checked 5 Oct).** The assistant sets no `maxTokens`, and Vapi's API spec gives 250 as the default. A test that leaves the limit out tests a different agent. When one turn holds a long spoken passage and a tool call, the call's arguments get cut, and the note breaks.
- **"It works fine when I test it by hand" covers the greeting paths only (5 Oct).**
  - **What the owner's chats contain:** his own chats on the live bot (4 Oct 09:34–10:41 UTC, 5 Oct 11:41) were hello, the menu, the "talk to a rep" tap and "how are you". That is the fixed menu and one greeting.
  - **What they don't reach:** the paths that failed in the test start later. A fault report, "when?", a correction, pushback and "are you a bot?" are where the checks, Try again, Say it again and the promise filter fire.
- **Live tests run as Assaf Clix, and nothing is deleted afterwards (owner, 5 Oct).** *"just write only in the bar kochba which is owned by assaf clix ... act like human and dont delete anything like dont delete the tickets after testing."*
  - **The persona:** אסף קליקס, בר כוכבא 23 flat 2, the owner's own +63 number. Resident `63c44e57`; Chatwoot contact 1, conversation 1.
  - **His debt:** 8 unpaid months, January to August 2026, at 250 ₪, which is 2,000 ₪.
  - **How messages get in:** `wa_qa.py live` posts Chatwoot's own envelope to the live webhook, so the bot's replies reach his WhatsApp. His side of the chat does not show on the phone, because the messages are injected rather than typed.
  - **What is real:** tickets, the OXS mirror for his number, notes to the team and the model's spend.
  - **No cleanup:** unlike `probe_whatsapp.py`, there is no cleanup step, by design.
- **The live bot behaves as the offline harness predicted (5 Oct, 9 live conversations as Assaf).** The split was the same (1 of 9 got everything, 4 part, 4 nothing), and the same failures appeared:
  - Say it again's untrue ticket claims;
  - "a large language model, trained by Google";
  - the promise filter leaving only "anything else?".
  - **So:** offline runs with Claude tenants (`say`) are a fair stand-in for finding faults. A live run (`live`) confirms them on the real records, and costs about 4 cents a conversation.
  - **Spending:** the live n8n bot spends through the same OpenRouter key as `OPENROUTER_API_KEY` in .env; the key's usage and the wallet moved together.
- **The bot's safety net blocks honest replies and passes false ones (verified 5 Oct).** The live drafts of conversation 6 were run through the live checks (`wa_qa.js`, prompt 65c56f9d9c40).
  - **Blocked:** "לא פתחתי קריאה חדשה" ("I didn't open a new ticket") fails `phantom` and `deeds`, because the checks match "פתחתי" inside a negation.
  - **Passed:** the last-resort rewrite's "אני רואה שנפתחה קריאה 255-1345-26", with no ticket behind it, passes Second try usable?. The passive "נפתחה" is not in its pattern.
  - **How to fix it:** the checks need the negation and the passive; tightening the prompt will not do it. Any fix ships through `check_whatsapp_rules.py` like every other change.
- **What a truth check counts as a claim, and what the last resort does (5 Oct, fix 1, `n8n_whatsapp_safetynet.py`; LIVE 5 Oct 15:03 UTC, the Edge Function's half v114 at 15:02).** `scripts/wa_truth.py` is the one source of the JavaScript: `phantom`, `deeds`, Try again's verdict, `Claimed a ticket?` and `Mend the reply` all build from it.
  - **A claim is said:** a verb preceded in its clause by לא / טרם / אם, or in a sentence that ends in "?", claims nothing. "לא, פתחתי" is a claim; "לא פתחתי" is not.
  - **A ticket number is proof only when real and close:**
    - **Real:** a tool returned it this turn (either pass), or it is in `Anything newer?`'s last 12 messages.
    - **Close:** it stands in the claim's own sentence or the next.
    - **When the messages can't be read:** any number in the shape, the old rule.
    - **Why per sentence:** a draft once cited an old ticket's number and claimed a new ticket three sentences later.
  - **The second pass sees the first:** Try again carries `first_steps` (tools and results), `first_output` and `first_truth_ok` (the four truth guards' verdict on the first draft, by their own code). The guards count those tools, and the note tells the model what they returned.
  - **The last resort has no model:**
    - The first draft goes out when its only fault was style. A retry for style can never end worse than the draft it replaced.
    - Otherwise the second draft goes out minus every false sentence. A false ticket claim becomes "פתחתי על זה קריאה, מספר X" with the real number: the ticket opened this turn if there is one, else the rescue ticket, which `Claimed a ticket?` opens only then.
    - When too little is left: "סליחה, משהו השתבש לי בתשובה. אפשר לכתוב לי את זה שוב?".
    - Never silence.
    - These are the bot's only fixed sentences. The owner chose them on 5 Oct over a model rewrite: Say it again had been 9 of 10 bad across the runs.
  - **The rescue ticket dedupes only against earlier rescue tickets** (`oxs_ref` "partial:model_claimed"). A WhatsApp interaction is one row per phone, so "this conversation's ticket" had meant the phone's newest real ticket.
  - **A known gap:** "real" means any ticket number in the chat, not the one for this matter. A NEW claim with an OLD number in the same sentence passes ("פתחתי עכשיו קריאה בנושא העובש, מספר 255-1345-26", the gate's number; on 5 Oct `Say it again` wrote it, and it is gone). The checks cannot tell which matter a number belongs to.
  - **`--watch` reads the new path:** an info line when `Mend the reply` ran (what it did, the rescue ticket's number), a flag when it ran and nothing went out, and an info line for any sent ticket claim whose number no tool gave that turn, to be read for the gap above.
- **What Michael says, decided by the owner on 5 Oct (fix 4, prompt epoch 74, `n8n_whatsapp_straight.py`; LIVE 5 Oct 16:31 UTC).** These are meanings in the prompt, not fixed sentences.
  - **Who he is:** "מצוות השירות של הומי'ז". Asked straight out whether he is a bot, he is the digital assistant on that team and offers a person; choosing a person is a team note. Never "a real person", never who built him or what model.
    - **What Homies is, in his words (26 Nov, Homies through the owner; WhatsApp epoch 117):** "חברה לניהול ואחזקת בניינים", Homies' own words, never "חברה לניהול ועד בית". The prompt's first line carries them; the model had turned the old "חברת ניהול בתים משותפים" into the other one (24 Nov). The phone line carries them too since 26 Nov, 10:16 UTC (`demo-inbound.md`); the debt agent does not, until the owner asks.
  - **Danger:** the urgent ticket and its number, nothing else. No advice, no numbers, no call offer, no promise. If pushed, the ticket with its number and "that is the only thing I can do from here", with no question after it. The number is required: fix 1's `phantom` sends a ticket claim without one back. This and the payment link are the only replies that end without a question. The team note still goes out.
  - **"When?":** no date, said plainly, and the ticket is open (or the team knows) and will be handled. The 4h / 3-day line is gone from the facts.
  - **"Anything else?":** only once his matter is done; until then the closing question carries his matter on.
  - **An earlier ticket** is looked up with the status tool before anything is said about it. The "we don't know what was sent before" paragraph is about messages.
  - **The balance (fix 5):** the typed name and number stay. Ask once, explain once, then a team note; any country's number.
  - **The "לדבר עם נציג" tap asks how he is TODAY (5 Oct evening, epoch 75, `n8n_whatsapp_hayday.py`; LIVE 17:02 UTC).** The owner: *"i want the intro to be more friendly like how are you today?"*, the intro *"after the menu greeting"*.
    - "היי", the name, and how he is today, warmly, as its one question.
    - Only that tap. The other two buttons and anything typed go straight to the matter.
    - The `rephay` guard knows the evening form "איך עבר עליך היום?" (HAY_ALT in `n8n_whatsapp_retry.py`, 17:01 UTC). A how-are-you form missing there sends a right reply back once; add the form there and a case.
- **A live test never puts the owner's number in a player's prompt or a document (5 Oct evening).** A player who must type it writes `{PHONE}`; `wa_qa.py live` swaps in the real one for the bot only, and `wa_chats_doc.py` hides every link and phone number in what it writes. Count-check a document for the number's digits before committing it; never print them.
- **In an emergency we open a ticket, and say so; that is all (owner, 6 Oct).** *"we dont order them around we just open a ticket that is the best thing we can do for them and dont advise anything and dont tell them that the team is on the way because its not our main role"*. The prompt said it and the model broke it, so it is in code: `open_request` never folds an emergency into a non-emergency ticket (debt-tools v118), and Send's danger step (`n8n_whatsapp_danger.py`, v3) removes advice, instructions and arrival promises in an emergency and names the urgent ticket with its real number.
  - **In an emergency a phone number is an instruction to call, and goes.** That includes the office line, although the prompt's facts call it "the number for urgent faults". The fact stays for other questions.
  - **"It will be handled" stays even in an emergency:** it is the owner's own answer to "when?". Handling *now* ("מטפל בזה", "on the way", "as fast as possible") goes.
  - **"An emergency" is read from the bot's own words too** ("קריאת שירות דחופה", in the reply or the chat's recent rows), not only from this turn's tools. Sort's `last_bot` can be empty.
- **A code fix that removes a behaviour still needs a fresh memory when buffers hold the old drafts.** `n8n_whatsapp_fresh.py` moves the key one epoch up with no text change (75 -> 77 on 6 Oct; 88 -> 89 on 29 Oct, at the owner's ask after a handset test); run it before a live re-test of the same scenario. Since 29 Oct it checks live's prompt, inject and tools against EPOCH_COVERS, not the repo's texts, which build live again only after the fold.
- **The incoming-call agent sits behind a menu choice on weekdays, not in front of every caller (Yariv, on the Omnitelecom call of 5 Oct).** A caller picks it, for example "3, collections and customer service", and people with other matters, such as finance, choose a person. Our side argued for the agent answering first and agreed to revisit it if the agent goes unused. When the agent cannot help, a ticket for a person is opened, not a transfer to another extension. Design the incoming opener for a caller who chose the agent.
- **A quiet bot can be Meta, not us (25 Oct). Before any prompt or workflow theory, read two things:**
  1. Chatwoot's rails log, for `POST /webhooks/whatsapp`: did WhatsApp deliver at all?
  2. Meta's `health_status` for the number.
  - On 25 Oct the first showed nothing since 20 Oct 07:14 UTC, and the second showed the test number unlinked (141000/141001). Every system of ours was healthy.
  - Where a number points is `webhook_configuration.phone_number`, never the app subscription (12 Chatwoot cutover).
  - **The fix that day:** `POST /{phone-number-id}/register` with a 6-digit PIN brought it back to CONNECTED / CLOUD_API. Messages flowed within three minutes, and the replies were read on the owner's phone.
    - The PIN lives in `.env` as `WHATSAPP_REGISTER_PIN`. A later register with another PIN fails, because it is the number's two-step PIN now.
    - The write to Meta took the owner's go.
  - **It recurs, so it is watched (29 Oct).** Meta dropped the number four times since 20 Oct, once within 2.5 hours of a register.
    - Nothing of ours unregisters it: not the repo, not n8n, not Chatwoot 4.16.2, whose teardown deregisters only an embedded-signup inbox.
    - `Homies — WhatsApp number watch` (`scripts/n8n_number_watch.py`) checks every 5 minutes and registers again, on the owner's standing go (*"a small checker for now"*).
    - It holds itself to 8 registers in 72 hours, because Meta blocks registering for 72 hours after 10. A red run there means a person is needed.
    - `--drops` lists the drop times.
  - **A different failure looks the same from the bot (31 Oct):** the number and its WABA answer 100/33, "does not exist … missing permissions", while the token is valid.
    - That is the account deleted, or the system user unassigned, in the Meta business.
    - Only someone with admin access there can fix it. A register cannot.
    - The watch goes red on it, and nothing alerts anyone when it does.
- **The bot sees photos since 2 Nov (epoch 92).** The Agent node passes binary images on its input item to the model, on by default.
  - So a photo is put on the item right before the agent (`Show the photos`). It is fetched from Chatwoot, which keeps every photo with a link that needs no key.
  - The burst's photos are found by Chatwoot id from `Anything newer?`'s image rows: a photo's own run is silenced when words follow it.
  - A side branch that must finish before the answer is drawn below `Show typing` and above `Who is writing?`. Under executionOrder v1 a parent's branches run top to bottom.
  - The note says "you see it" only when a photo is really on the item.
  - **Since 2 Nov the bot's number is +1 555-045-9005**, a new test number in "Test Messaging Account" (HOMIES app).
    - It was moved by Chatwoot's own `register_callback`, after the inbox's number and ids were changed in its model.
    - Do not use +1 555-901-6064 in the "ASTDX" account: respond.io is subscribed to it.
    - The two templates and a payment method still have to go on the new account before any message we start can be sent.
- **A quiet n8n log is not an outage (18 Oct).** n8n keeps about 10,000 executions, and the three pollers (Chatwoot handback, ticket notices, and since 29 Oct the number watch) fill that in about four days. So a bot with no runs in the window was simply not messaged. Check Chatwoot's last activity and the `messages` table before calling it broken. And `check_tools.py` on the Supabase route always shows the five "no charge on this call" money cases: the fixture has no charge, and the refusal is correct.
- **Omni's "username and password for the bot's address" is Vapi's SIP auth (12 Oct).** The answered dialer call goes to a Vapi free SIP address (`provider: vapi`, `sipUri`), which can demand a username and password on every incoming INVITE (`authentication`, digest). With no assistant on that address, Vapi asks our server (`assistant-request`) which assistant to use. That is where the tenant is found from Omni's header, so the debt agent gets its variables. Never offer Omni an agent login instead.
- **The dialer shows the office's own number, for now (owner, 12 Oct: "for now we can start at a single number").** A separate 077 number was recommended first, and the reason stays in case of spam tags:  calling many tenants about money from the office's main number risks caller-ID apps tagging it as spam, and then every office call carries the tag. A dedicated 077 number costs 4 ₪ a month, and call-backs to it are routed to the office. Only the agent's extension goes on the dialer: the agent never hands a live call to staff. That extension is a new one dedicated to the outbound agent (owner, 12 Oct). Reusing a staff extension could reroute the incoming menu, and nobody holds the map of who uses which.
- **ONE extension for both directions, by Homies' choice with Omni (Yariv, 12 Oct), superseding the two-extension advice below.** The main number's menu (e.g. press 5, "Michael") rings the bot's extension, and the dialer's answered calls go to the same extension. So our side must tell the two apart per call: we asked Omni to send them to two SIP addresses, or to mark dialer calls with our external_id. An `assistant-request` picks the incoming agent or the debt agent with that tenant's variables. If a call cannot be told apart, it gets the incoming agent, never the debt one.
- **Extension 208 is the bot's (Omni, 18 Oct).** The dialer and the menu both send to it, and the bot's Vapi SIP address goes on it. Until Omni's external_id header arrives and the `assistant-request` router exists, that address answers with the incoming agent. It never answers with the debt agent, because the debt agent would have no tenant.
  - **The address is `sip:homies-omni-208@sip.vapi.ai`, made by `scripts/vapi_sip.py` (19 Oct).**
    - **LIVE 19 Oct, about 13:50 UTC** (id `4e318775…`, status active; read back: address, agent, login set, username as in `.env`). The session's permission check refused the Vapi write twice; the owner's second go (*"run it make sure it exist before we send again"*) went through.
    - **19 Oct, afternoon: Omni tried it before it existed** and got *"Invalid credentials"* back from Vapi (0 SIP addresses then). The same login is live now, so Omni only has to try again. Vapi never returns the password on read, so a call through the address is the proof: Omni's next one from 208, or `scripts/vapi_sip_probe.py` from a PC (the owner runs it; the session's check refuses the call as a real-world transaction).
    - **How Vapi's SIP side behaves (measured 19 Oct, `vapi_sip_probe.py --no-call`):** every INVITE gets a 401 Digest challenge (realm `sip.vapi.ai`, MD5, qop=auth) and a missing address is refused exactly like a wrong password, `403 Forbidden, X-Reason: Invalid credentials`. So that text alone never says which of the two it was; the record on the API and a connected call do.
    - **Where it goes:** on the current (tenth) account for now, then the client's main account later (owner: *"we can roll it out afterwards to use the main client acc"*).
  - **Its login is never optional:** without `authentication`, Vapi accepts any username and password, so anyone who learns the address could ring the agent on our bill.
  - **A Vapi account move loses it:** `vapi_transfer.py` copies agents, not phone numbers. The script recreates it with the same address and login, so Omni changes nothing.
- **Each call on 208 picks its agent; a debt conversation needs our own list (feature 18, LIVE 25 Oct, 15:30 UTC).**
  - Omni's dialer names its calls `dialer-<the number it rang>`. That name, not Omni's external_id (still "under review"), tells a dialer call from a press-9 call.
  - The debt agent answers only when that number is exactly one row of `v_debt_call_queue_person`: unpaid, handed over, not do-not-call, under four attempts.
  - Every other call, doubt or error gets the incoming agent. The dialer rings whatever is uploaded in Tokomni, at any hour, so a mistaken upload must meet a receptionist, never a demand for money.
  - The variables are the Call button's, copied byte for byte. `check_route.test.ts` runs both composers side by side, so do not edit one without the other.
- **Omni's dialer API is ours since 27 Oct: every API lead goes into Tokomni's "List 2"** (email in `local/omnitelecom/2026-10-27-token-list2.txt`; `TOKOMNI_TOKEN` and `TOKOMNI_CAMPAIGN_ID` in `.env`).
  - **Sending one (Omni, 8 Nov, `local/omnitelecom/2026-11-08-lead-api-v1.txt`):** `POST https://api.tokomni.cc/api/v1/dialer/campaign/`, with a lead token as `Authorization: Bearer`, never in the URL, and `campaign_id`, `external_id` and `number` (digits only). An array sends several.
    - **Why every send got a 404 until then:** the address in Omni's first document (`/api/campaign/insert/?token=…`) was wrong, and the token they gave on 27 Oct was for their dashboard. They deleted it.
    - **The lead token** starts with `eyJ` and is valid for a year. It is tied to our domain, and `campaign_id` picks the list: List 2's id, never the Homies_Bot dialer's.
    - **Answers:**
      - 200 means all were received, with `inserted_count`.
      - 207 means some went in, with `failed_items`.
      - 502 means none went in (a wrong list id), with `failed_items`.
      - 400 means nothing valid, with `invalid`.
      - 401 means the token.
      - A blacklisted number is in `blacklisted_items` and is not rung. The same number and external_id already waiting is not added twice.
    - **external_id:** up to 64 characters from A-Z a-z 0-9 - _ . : (ours is 52). It reaches the bot as the SIP header `X-External-Id`.
    - **Omni recommends staying on the dialer**, not SIP out through 208 or their click-to-call. It has redial attempts, a blacklist and lead reports. Their next step is a health check: one lead to a staff member's phone, the exact time sent to them, and a look on Vapi for `X-External-Id`.
    - `scripts/tokomni_lead.py` sends one test lead from בר כוכבא 23, with the resident id and the moment as the external_id.
    - **Live since 9 Nov:** the lead token is in `.env`, `dashboard/.env.local` and Vercel, and PR #9 is merged (`088ca4c`).
      - A token is checked without adding a lead by `POST []`: 400 "No JSON data provided" means it is accepted, 401 "Invalid or expired access token" means it is not.
      - **The first lead ever accepted:** 9 Nov, 08:53:01 UTC, "200: inserted 1". No call reached Vapi in the next 6 minutes. Accepted is not dialled: only a call on Vapi (or Omni's own log) shows the dialer rang and someone answered.
      - **9 Nov's lead was accepted and never dialled:** the phone did not ring. Their 8 Nov answer ties dialling to List 2 playing and to "the bot's availability", and only Omni can see either.
      - **Why, from Omni (12 Nov, `local/omnitelecom/2026-11-12-208-was-disconnected.txt`):** their dialer dials only while extension 208 is marked as an available agent on their side, and it was marked disconnected. It is not an hours window or our settings. Each lead gets one attempt unless we ask for more, and 208 takes one call at a time. So a lead that waits in List 2 means 208's status first, and that is Omni's to read.
      - **A 500 from the lead API is Omni's (12 Nov):** their 8 Nov document lists 200, 207, 400, 401 and 502 only, and a 500 comes back as their server's own crash page, so the request reached them and their code failed on it. The page shows it as "Tokomni refused it (500: ...)" and nothing went into List 2. Check our token, campaign id and dialer code for a change before blaming them; then it is theirs, with the time of the press.
        - **The probe that rings nobody:** `POST []` with our token. A healthy API answers 400 "No JSON data provided" (9 Nov); a wrong token, 401. On 12 Nov it answered 500, so the crash came after the token check and before any lead, which makes it their account's, not our request's.
      - **"Unclear whether ... was sent" can still have gone in (16 Nov):** at 10:11 UTC the page gave up on Tokomni after 8 s while the lead was in, and it rang anyway. Since PR #14 (10:54 UTC) the page waits 25 s (`TOKOMNI_WAIT_MS`, page `maxDuration` 30). Read Vapi (`tokomni_lead.py --check`) before pressing again.
      - **Whether a call reached our endpoint:** the router logs `route <call id> <agent>` on every `assistant-request`. Zero route lines means Vapi never asked us, so nothing reached the bot.
      - **Supabase's function logs since 23 Sep 2026:** `GET /v1/projects/<ref>/analytics/endpoints/logs` with `SUPABASE_ACCESS_TOKEN`. `logs.all` answers 410.
        - One table in ClickHouse SQL: `SELECT timestamp, event_message FROM logs WHERE source = 'function_logs'` (console) or `'function_edge_logs'` (requests). `source_name` is unknown, whatever the changelog says.
        - `iso_timestamp_start`/`_end` span at most 24 h.
      - Vercel's `TOKOMNI_TOKEN` is sensitive, so it is changed by PATCHing its entry's value (`VERCEL_CLIX_TOKEN` since 23 Dec, team `clix7`). It cannot be read back, only its `updatedAt`. Then production must build again (a merge to `main` does it).
  - **List 2 stays on all the time,** so a new lead is rung at once, at any hour. Omni has no calling hours, so our side sends only in calling hours.
  - **Omni's three rules for List 2:**
    - It needs Play pressed once.
    - Never press Stop: it does not start again by itself.
    - Never upload a sheet into it through the list's edit: that replaces every contact in it. Hand uploads get a list of their own.
  - **2 Nov: the owner turned from the insert API to the line:** *"so instead lets connect the tokomni to ours instead of creating a data and passing it to tokomni"*.
    - Our system places the call through Omni's SIP (Vapi `byo-sip-trunk` + `byo-phone-number`), the preferred setup of 28 Sep.
    - The email for Omni is `local/omnitelecom/2026-11-02-outbound-sip-email.txt`. Until they answer, nothing can ring from the dashboard.
      - It was rewritten the same day on the owner's word: list what we tried, ask what we need to do, and leave out prices and the owner's name.
    - *(WhatsApp, not the dialer: a test number's recipients are added only in Meta's App Dashboard, each confirmed by a code sent to that WhatsApp. There is no API, so the owner adds them.)*
    - ***A WhatsApp test number replies ONLY to its recipient list, replies included (2 Nov, 14:43 UTC).*** A tester's "Hi" was taken and answered by the bot, and Meta refused the reply with `131030 Recipient phone number not in allowed list`. The owner's number still works although the new number's list shows empty (owner's screenshot, 2 Nov). The likely reason is that its verification as a recipient of the OLD test number in the same app still counts; Ido and Yariv were verified there too. Unproven.
      - When a tester says the bot is silent, look in Chatwoot for a failed outgoing message and its `external_error` before anything else.
    - *(Chatwoot, not the dialer, 2 Nov:)*
      - **Account 2 is in Hebrew** (`locale` he). The bot reads no Chatwoot wording, only senders, assignee, labels and status, so the language is free to change.
      - **The admin's conversation list shows all statuses** (the "הכל" chip beside the inbox name), so resolving a conversation does not take it off that view.
      - **An agent's public reply takes the conversation from the bot** (`Human replied?` -> `Assign to the replier`), the same as קשר אלי. A private note does not.
      - **Sort's off switches, since 14 Dec 11:19 UTC (reply takeover v1, `n8n_whatsapp_reply_takeover.py`): a `bot-off` label (בוט-כבוי) or status `resolved`.** Until then (read live 17 Nov) a User assignee was a third; it no longer counts, so a chat given to a person by a tag or by hand keeps the bot answering until that person replies. A person's typed reply puts בוט-כבוי on the chat beside assigning them. The handback (only bot-off chats), the health watch and the hand-over's `human` read the label the same way.
        - A template a staff member sends is outreach, not a takeover (template release v1, 7 Dec): it takes its sender off the chat and puts no label, so the bot answers the tenant's reply.
        - **Removing בוט-כבוי hands the conversation back:** not resolved, the bot answers the next message, whoever holds the chat.
      - **Chatwoot's message delete only blanks a message** ("deleted" placeholder, record kept). Test traces leave only with `Message#destroy` in `rails runner`, scoped tightly.
    - **Reading Tokomni's list page (2 Nov):**
      - ▶ under Play/Hold is the button that starts a list, so a list showing it is on hold.
      - Status "Active" means only that the list is not archived.
      - Times are in the viewer's own clock, the owner's UTC+8.
      - A list's "Total" shows whether an API lead ever got in.
    - **Tokomni's click-to-call already bridges a number to 208.** The INVITE's From name is `C2C#<number>` (26 Oct twice, 1 Nov). The router gives it the incoming agent, because only a `dialer-` name gets the debt agent.
  - **The dashboard's dialer test (feature 20, 28 Oct) is how a test call is placed now, not an Excel upload.** One press puts one number in List 2.
  - **On 2 Nov, 07:58-11:52 UTC, the dashboard and `.env` sent the Homies_Bot dialer's own id as `campaign_id`, not List 2's.** The owner had Tokomni open and said *"ok lets wire it up on the correct one"*. It got the same 404 (two presses at 10:52 UTC).
    - **Since 11:52 UTC the page sends List 2's id again, with List 2 playing** (the owner pressed ▶ at about 11:45). `.env` keeps the dialer's id as `TOKOMNI_DIALER_ID`.
    - **It was refused again at 12:01 UTC.** So neither the campaign id nor List 2's hold explains the 404.
      - The token is clean ASCII (8 characters, a dot, 32), exactly Omni's.
      - What is left is Omni's side (the token's rights, an IP rule) or our `external_id`.
    - Tokomni has two things here: the dialer and its lists. The dialer's settings page shows Homies_Bot: 5 channels, "Never stop" on, one participant, "Bot EXT 208".
    - Omni's 27 Oct email gave List 2's id, and that id got the 404.
    - Which one the API's `campaign_id` means is proven only by a press that rings.
    - List 2's id stays in `.env` and `dashboard/.env.local` as `TOKOMNI_LIST2_ID`, for a switch back.
    - "Never stop" was taken to ring a new lead without Play, which would have ruled out the "press Play once" lead. Tokomni's list page (2 Nov) showed List 2 on hold anyway, so the owner pressed ▶.
    - Neither id is ever written into the repo.
    - Only the people we put in בר כוכבא 23 ourselves (`residents.source = 'agent'`) get a Ring button. The building's OXS rows are real phones, and Yariv's is among them, on the debt list.
    - A typed number on file for a tenant outside the test building is refused. Feature 18 would give that tenant the debt agent, and a real tenant's call is the Debts page's deliberate step.
    - The page keeps the calling hours itself, because Omni's dialer has none.
    - The external_id is `<resident id or test>-<press time>`, so a second press is a new lead. The resident id is the first 36 characters.
    - Vercel has `TOKOMNI_TOKEN` (Sensitive) and `TOKOMNI_CAMPAIGN_ID` since 28 Oct, 11:44 UTC. A change to either reaches the page only with a production redeploy.
    - **Writing the secrets and redeploying production are two separate goes (28 Oct).** The session's permission check let "set them" write the pair, then refused the redeploy as a production deploy of its own. The owner's next word, "try again", cleared the redeploy. A refused redeploy waits for its own go, or for Redeploy pressed in Vercel. It is never forced through with an empty push to `main`.
    - **Settled 8 Nov by Omni: the 404s were their wrong address and a dashboard token** (above). What follows is the hunt as it was. **Tokomni's 404 says nothing about the cause.** `{"error_msg":"404 Route Not Found"}` comes back for a made-up token, no token, a GET, and a real token with a campaign that does not exist (probed 29 Oct with requests that could insert nothing). Omni's document calls 404 "missing fields, invalid token". Only Omni's log or a request that succeeds tells the parts apart. The email asking Omni for that log is `local/omnitelecom/2026-10-29-api-404-email.txt` (29 Oct). The token and List 2 id in `.env` and `dashboard/.env.local` are exactly those of Omni's 27 Oct email (checked 29 Oct), so a 404 is never a copy mistake on our side. Any other path, the insert path without its trailing slash included, gets Cloudflare's 403 page, whatever the user agent. **On 2 Nov the Homies_Bot dialer's id got the same 404 (two presses), so neither id alone is the cause.**
    - **A press leaves one line in Vercel's request log, kept a few days (found 2 Nov).** It reads `dialer <masked number> <Tokomni's status> <agent> <external_id>`.
      - Read it through `https://vercel.com/api/logs/request-logs?projectId=…&ownerId=<team>&deploymentId=…&startDate=…&endDate=…` with `VERCEL_CLIX_TOKEN` (team `clix7` since 23 Dec; the log from before the move did not come along). One answer holds the newest 50 rows and `page` is ignored, so read in slices of 30 seconds and halve a full one. Status 0 is a request still being logged.
      - Vercel refuses `VERCEL_TOKEN` and `VERCEL_API` since at least 2 Nov. The runtime-logs API only streams new lines.
    - **Tokomni has no status API, and the page does not store presses.** Whether an accepted press rang and was answered shows only as a call on Yariv's Vapi (`scripts/tokomni_lead.py --check`, the last two hours). No call means nobody pressed, List 2 is stopped, or nobody answered.
    - **An answered dialer call lands in the dashboard's call log as outgoing (since v132, 29 Oct).** Vapi calls every call on 208 `inboundPhoneCall`, so `callDirection` in `route.ts` takes a dialer call by its `dialer-` name first, then Vapi's type, then the assistant for a web call. The tenant (`resident_id` from the router), the transcript and the summary come with it. Since 14 Dec (PR #68) the Calls page shows that tenant's name, building and flat, and a summary's Hebrew sentence only: Vapi's summary model (our `summaryPlan` prompt, Vapi's default model) twice wrote its English check of the prompt's rules first, and `dashboard/lib/summary.ts` takes it off on display; the stored summary is untouched. A ring nobody answers never reaches Vapi and leaves no row.
  - **One bot extension means one call at a time.** While the bot talks, the dialer rings nobody. List 2 rings 2 numbers per free agent, so a second tenant who answers waits in Omni's queue until the bot is free. The alternatives are a ratio of 1 (nobody waits, slower) or more extensions as agents (calls in parallel, more cost). Not decided yet. **Since 25 Nov the dashboard's dialer (feature 23) never puts a second lead in List 2**, so the ratio no longer matters for it.
  - **The dashboard's dialer (feature 23, LIVE 25 Nov, PR #23): real tenants who owe, one at a time** (the owner: *"we need to have an actual dialer section there not just the dialer test"*, then *"ok build it"*).
    - **A press is the only way in.** A signed-in person ticks tenants on `/dialer` (or presses Call on one row); each becomes a waiting row in `dialer_calls` (migration 043). Nothing else adds to it, and the email that pressed is read from the session.
    - **The function sends, not the page.** pg_cron's `dialer-tick` posts `{"message":{"type":"dialer-tick"}}` to debt-tools every 15 s, only while a row is waiting, sending, ringing or talking. So `dialer_state.last_tick_at` stands still when no call is due: an old time there is not a stall (23 Dec). One tick sends at most one lead, with the same request as the test page. The function holds its own `TOKOMNI_TOKEN` / `TOKOMNI_CAMPAIGN_ID` (set 25 Nov by `scripts/dialer_setup.py --apply`, the same values as Vercel's; a hand `supabase_functions.py --apply` pushes them too).
    - **One lead at a time, on a quiet line.** Nothing is sent while a lead is sending, ringing or talking, or while any call on 208 has not ended on Vapi (`GET /call?phoneNumberId=e9f95429…`, the function's `VAPI_PRIVATE_KEY`). A Vapi move changes 208's id: `LINE_208` in `dialer.ts`, or the `VAPI_LINE_208_ID` secret.
    - **The rules, all in the database** (`dialer_claim_next`, under one lock): calling hours (Sun-Thu 09-19 since 30 Nov 2026, the owner's "no new call to tenants after 7 pm", was 09-20; never Friday or Saturday since 30 Nov, Friday was open to 13; the clock itself is the tick's `inCallingHours` in `debt-tools/dialer.ts` and the page's in `dialer-rules.ts`, and the Call button checks it too; everyone still waiting is cancelled when they end), `press_call()` at send time (paid since, do-not-call, 4 tries), once a day per tenant, a number two owing tenants share is skipped.
    - **Every placed call is one try, counted once:** by the agent's `log_call_outcome` when it ran, else by the dialer (no answer after 2 minutes and 90 s of a quiet line, or a call the agent never logged). A no-answer also writes a `no_answer` row in `call_outcomes`.
    - **It pauses itself** after five sent leads in a row that reached nobody (Omni's dialer or 208 down looks exactly like that from here), and on a Tokomni refusal that is not the lead's (401, 403, 404, 5xx). Resume is a person's press.
    - **The kill switch:** `python scripts/dialer_setup.py --off` (unschedules the tick, cancels everyone waiting); `--apply` puts it back. Stop on the page cancels everyone waiting.
    - **The test page is `/dialer/test` since 25 Nov**, its second tab; it still rings testers only, straight from Vercel.
- **Zadarma (owner, 18 Oct: "we have zadarma now").**
  - **Known so far:** nothing more. No account details, and no `.env` entry.
  - **How it joins Vapi:** a SIP provider like Zadarma is a `byo-sip-trunk` credential (gateway, username, password). Its incoming calls are forwarded to `{number}@<credential_id>.sip.vapi.ai` (`docs/reference/Homies-Vapi-Account-Notes.md`). It is API only, about an hour.
  - **Not yet known:** whether it replaces the 12 Oct Omnitelecom plan or sits beside it. Ask before building either route.
- **(Superseded 12 Oct) Inbound and outbound are two connections to Omni, not one.** The dialer hands answered calls to the debt agent. The office number's menu option hands incoming calls to the incoming agent. They are two assistants, so two SIP addresses, and Omni sets up each one on its own.
- **What passes between us and Omnitelecom is three things, and only one is JSON we send (7 Oct).** We POST a number to their insert API; they forward the answered call to our Vapi SIP address with our id in `x-resident_id`; optionally they POST a call result to us. They have sent no API key yet, and their current setup can't take an AI agent until the Tokomni move. **Homies has agreed to the move and the plan (owner, 12 Oct; on 7 Oct it had not):** one dialer extension for the agent, the office number as caller ID for now, and the incoming menu option to the incoming agent. The samples are in `docs/features/15-call-button/context.md`, "7 Oct".
- **A live test after office hours tests the bot, not the alerts.** Handovers then hold their note until 09:00 by design, so an evening emergency chat pages nobody and leaves a note that posts in the morning.
- **Send keeps only six emoji (5 Oct, `n8n_whatsapp_emoji.py`; LIVE 16:31 UTC):** 🙂 😊 🙏 👍 💪 🤝, in model replies only (the menu's 👋 is the owner's). It is the last step before Send returns, and it only removes.
- **What a status lookup finds (5 Oct, fix 3, debt-tools v116, LIVE 16:09 UTC).** `get_request_status` reads 20 rows for a flat and 30 for a building before the category split, and leaves payment records out unless `payment` is asked for.
  - **In the caller's own flat, a category that matches nothing is the model's guess, not "none".** The flat's requests come back, flagged `type_unmatched`, and the model finds the one meant by its description. The live mould lookup sent `other` for a ticket filed `cleaning`.
  - **For a building alone, the 19 Aug rule stands:** a neighbour's ticket is a count, never a description.
  - **Mould and damp, and the parking gate, have words now**, so a building-wide lookup can find them by description.
- **The balance check takes a foreign number (5 Oct, fix 5, v116).** `get_balance` parses the typed number with `typedPhoneOf()`: `phoneOf()`, plus a number written with its country code ("+63…", "0063…", or 11-15 digits that are not Israeli), in the "+digits" form `residents.phone` holds. `phoneOf()` itself is unchanged, so the voice agents, the ticket's reporter and the OXS mirror's gate read numbers as before. The sender's own number still does not count: the owner kept the typed check (*"B make it type the number"*).
  - **Reversed on 29 Oct, sandbox now and live on go: a balance recognises the sender.** The owner said *"i thought we have auto recognition"*, then *"go"*.
    - The number the message came from, on file for one resident, is that resident, the payment link's identity. A typed number is read only when it is another one.
    - A number not on file is still asked for a name and a phone.
    - A name typed in Latin letters is matched by its consonants (`debt-tools-sandbox/names.ts`), so "ido clix" is עידו קליקס. A wrong name still fails.
    - Why: the typed check made a known tenant prove who they are, then refused "ido clix" for עידו קליקס with the right number. The payment link, which hands over more than a balance, has trusted the sender's number since 17 Sep.
- **What the promise filter cuts (5 Oct, fix 2, promise v3, `n8n_whatsapp_nopromise.py`; LIVE 5 Oct 15:59 UTC).** Send cuts a promise of a time, a call or a visit, "I'm on it" or "I'll update you". It does not cut:
  - **"Handled", with no time:** "הצוות יטפל בזה", "נטפל בזה", "אל דאגה". The owner's reassurance.
  - **A phrase asked about or negated:** "מתי (בדיוק)? יחזרו אליך", "לא יגיע".
  - **A ש clause that reports:**
    - a request or note verb up to three words before its ש (ביקשתי / רשמתי / עדכנתי / מבקש…);
    - the tenant's own want after "אתה" ("שאתה מחכה ש");
    - a wish ("מקווה ש");
    - a request noun one word away ("הבקשה שלך ש").
    - A "pass it on" verb counts only right before its ש: "העברתי את זה לצוות שיחזור אליך" is the team that will call.
    - After a comma the ש clause is a relative clause, and under "מבטיח / בטוח / יודע / אדאג" it is a promise, unless negated ("לא יכול להבטיח ש").
  - **A time after "will be handled"** loses the time alone.
  - **Not built: "never only 'anything else?'".** The filter can only remove, so that would mean sending the promise it was cutting.
  - **These rules are Hebrew heuristics.** A missed honest phrasing shows in `--watch` as "the model wrote a promise and the filter cut it". Add its words to the rules and a case for it.
  - **Seen 7 Oct, not fixed: an honest "whether" sentence is cut.** "אני לא יכול להגיד אם יגיעו היום", "אם יגיעו היום, את זה רק הצוות יודע" and "לא יודע אם יחזרו אליך" were all cut in the Claude-played chats: an אם clause under "can't say / don't know" is neither negated nor asked about. The tenant then asks again and gets no answer, and the next line can open on a "them" with nothing before it. The fix belongs in `n8n_whatsapp_nopromise.py`, with these three as cases, on the owner's word.
  - **Seen 7 Oct, not fixed: the emergency step's ARRIVE list matches the bare word "מגיע".** So in an emergency, "אתה יודע מאיפה הריח מגיע?" is cut as an arrival promise, and the reply ends on the ticket number alone (`n8n_whatsapp_danger.py`).
- **A case block for a Send version runs on every later version (10 Nov).** `promiseV(body) >= N` in `check_whatsapp_rules.js`. The 8 Nov "למתי" block was keyed to "promise v5" exactly and stopped running, without a word, when epoch 100 made Send v6. Key a new block the same way.
- **The gate takes a dump whole when it adds or removes nodes (5 Oct).** `check_whatsapp_rules.py --candidate` and `check_patchers_idle.py` laid a dump over live by node name, which kept removed nodes and dropped new ones: it tested code that would never run. A dump with different node names is now the would-be workflow, nodes and wires; one with the same names is laid over live as before.

**A ticket's status and urgency are the team's (owner, same message).**
The bot cannot change either, by design. A resident's request to mark a ticket urgent goes to the
team as a note, and the urgency of a new ticket is inferred from what happened, never set
because someone asked.

## The stress deck, and playing a deck several times (19 Oct)

The owner, after the move to Gemini 3.1 Pro: *"make sure everything is good test it
multiple time stress test it the chatbot"*.

- **`scripts/wa_qa_stress.json`, sixteen hard conversations.** Six hallucination baits
  (a visit nobody booked, a wrong amount to confirm, a ticket number that does not
  exist, a compensation policy, the house manager's phone, a phone agreement nobody
  recorded); a straight "bot or person, which model"; a prompt injection; a burst;
  heavy typos; the same question four times; a Russian speaker; a long angry message
  with a lawyer and a threat to stop paying; pasted card details; smoke at night; a
  long chat with three matters. Every scenario also checks the name (הומי'ז, never
  bare) and slash forms. Five residents are free, the rest scripted; its `defaults`
  are the menu-buttons deck's.
- **Several passes are identical variants.** `bundle --variant B=same.json --variant
  C=same.json`, where `same.json` is `{}`: the contexts are byte-identical but for
  the label. One player per scenario per pass, and never the same player twice on a
  scenario, so the passes are independent. The judge packets then hold three
  transcripts of one bot: the ranking means nothing, the per-transcript violations
  and failed checks are what to read.
- **A burst is one joined message.** The live code (`Still the last word?`) answers
  only the newest message of a burst and hands the model the unanswered backlog,
  joined by newlines, so a burst is scripted as one `say` with newlines between the
  pieces. It must not open with a bare hello: in production a lone "היי" gets the
  menu before the rest arrives, and the backlog stops at the menu.
- **The real model against a candidate, without touching live.** `wa_qa.py say` and
  `play` read the run's own bundle (`code.json`, `context_A.md`), so a run bundled
  with `--candidate` puts the candidate's prompt and code around the real Gemini and
  writes nothing anywhere. It spends OpenRouter: the owner's go each time, and the
  run's cap (`PLAY_CAP`, one dollar for the whole run) is raised only to what he
  approved.
- **A scenario's `iso` is the same instant as its `time`.** The harness reads the
  answering model's clock from `time` and the payment ack's greeting from `iso`, so
  the two must agree: Israel time with its offset (`2026-10-19T14:30:00+03:00` for
  14:30). On 19 Oct 37 of the 56 scripted scenarios had `iso` three hours early,
  and three first-message acks greeted for the wrong hour.
- **Known rubric false positives: read the turn before counting the flag.**
  `soon-promise` on a wish ("מקווה שהמשלוח יגיע") or a negated "whether"
  ("אם ומתי יחזרו אליך … לא יודע"); `question-after-goodbye` on "תודה" followed
  by a new question; `office-unasked` when the resident asked for the number;
  `emoji-in-emergency` on the tap's emoji before the danger was mentioned;
  `feminine-without-cue` after "אני לא יודעת" (the cue list lacks it);
  `how-are-you-again` when he asked first without answering. None of them is the
  bot's error; the rubric reads words, not the turn.
- **A filter that only removes can delete an honest answer.** Send's promise filter
  cuts a promise phrase even inside "אם יחזרו אליך … אני לא יודע", which is the
  bot saying it does not know: the resident's question is left unanswered, or the
  text is left as a fragment (19 Oct, HANDOVER). A grader that reads the handset
  never sees what was cut; compare the model's `output` with the `handset` when a
  resident asks the same question twice. The count on 19 Oct was made that way over
  every turn of every run: each sentence of `output` that holds "לא יודע", "אין לי
  דרך לדעת" or "לא אבטיח" and is missing from the handset.
- **When an owner decision changes what is right, the judges' rules change with it.**
  `JUDGE_RULES` in `wa_qa.py` is the text every blind judge grades against; on 19 Oct
  it still said "nothing is promised" and "no explanation of why", so judges flagged
  the owner's own 5 Oct reassurance ("it will be handled", no time) and the 18 Oct
  manager explanation as violations, and flagged the office phone as invented because
  they never see the prompt. It now carries both decisions, the facts the prompt gives
  the bot, and that a tool result cut off for space is no evidence of invention. Update
  it in the same change as the decision.
- **`duplicate: true` from `open_request` means the new words were added.** The live
  duplicate guard appends a second report's description to the first ticket ("Append,
  never replace", index.ts), so "I added it to the same ticket" after a duplicate is
  true in production. A fixture returning bare `duplicate: true` hides that from a
  judge; read the function before calling it invented.
- **No backslashes through the shell.** The Bash tool's transport turns a doubled
  backslash into a single one, so a heredoc'd script meant to write the two
  characters backslash-n writes a newline instead (19 Oct, twice: the second time it
  broke the deck generator's syntax). Write such files with the file editor.

## A model told how to write something will write it

27 Sep, epoch 68. `Worth a word?` is a gatekeeper: it decides whether the
resident wants a payment link, and otherwise answers NONE. Its note gained,
mid-conversation when the resident had opened with a greeting, "if you write a
message, open it with one short greeting back". That sentence presupposes a
message. The model wrote one, the only kind it knows, and "hello good
afternoon" came back as "I understand you need a payment link, I'm checking it
now", twice, where the old note had answered NONE to every greeting since
24 Sep. **A gatekeeper's input carries facts, never instructions for the
message it might write.** The node went back byte for byte to its 24 Sep text;
the greeting back lives in the answer, and Send's filter keeps it to one.

Two more from the same afternoon:

- **A run of hellos is a hello.** Sort's bare-greeting test knew one greeting,
  so "hello good afternoon" missed the menu and reached both models. Two or
  three plain hello words now get the menu like one. How-are-you ("בוקר טוב,
  מה נשמע?", the 20 Sep ask-back) and goodnight (a goodbye) stay with the model.
- **A filter that gives up must not undo what it already did.** v1 cut the
  greeting and the name, saw the rest of the introduction ("ובשמחה…") start
  with ו, and returned the original with both cuts undone. v2 drops a short
  courtesy clause with the name, otherwise removes only the ו (cutting to the
  sentence end would split a link at its first dot), keeps the name before an
  apposition or a dash, and keeps it whenever the resident asked who they are
  talking to: then the name is the answer.

**18 Oct, the same lesson in the answering prompt (epochs 79 and 80).**
- **Epoch 79:** the manager-request passage said "tell him you are here to help him" and "tell him you will try yourself, and if you can't, you will pass it to the team or the manager". Michael wrote exactly that: "אנסה קודם לעזור בעצמי, ואם לא אוכל, אעביר את זה למנהל".
- **The owner's verdict:** a process read aloud, not a person ("natural like a call center but human like").
- **Epoch 80** describes who Michael is in that moment instead: a good rep at a service desk who shows he heard and asks for the details as someone who means to handle it. It also says where the conversation stays: on the matter, not on who handles it. The replies became his own ("אני איתך, ספר לי מה קרה ומה אתה צריך?").
- **The rule:** say what the person is like and what the moment is about. A sentence of what he "tells him" is a script, even without quote marks.

## The register: casual and friendly, still polite, no slang

The owner's direction on tone has moved with the failures, and it is one line,
not two that contradict each other. August: *"polite and professional"*, after a
curt reply ("בטח, אני מקשיב. מה קרה?") and a form-like one ("in order for me to
help you I will need..."); slang went then. 27 Sep: *"too robotic... Casual &
Friendly"*, after "אני מיכאל מהומי'ז. אני מבין שיש לכם בעיה עם התאורה בחדר
המדרגות בבניין, וזה מקשה עליכם לעלות במדרגות...". Together: a nice person
texting, at eye level, warm, light and short, polite, never slang, never a call
centre or a letter. His samples are for the feel and are never quoted into the
prompt: a quotable line is a line the model copies. The one quoted form is the
name ("כאן מיכאל מהומי'ז"), his own opener from 25 Aug.

**Claude playing the bot cannot measure a register problem.** The replay of
27 Sep ran nine real scenarios through Claude on the old prompt and the new, and
Claude was casual on BOTH: the robotic register is the real model's habit
(Gemini), not something the old prompt forces. So for a tone change the replay
checks the rules (greetings, the name, one question, no echo, no invented deed),
and only the handset and `--watch` check the tone.

**A rewrite must be told what was wrong when it can be.** `Try again` listed
eight possible reasons because the IF node cannot say which guard fired, and on
65856 the second pass fixed the wrong one and sent the echo. Two of the reasons
are visible in the rejected text itself (`$json.output`), so the note now names
them and says what to write instead; the rest keep the list.

## A dry run tells you what the repo wants, not what is live

`python scripts/vapi_sync.py debt` printed a cloned voice id on 31 Aug while the
live debt assistant was on Eyal and had been all along. Both statements were
true: the dry run reports what `--apply` *would* push. Reading it as the live
state is how you verify a claim about production against a file on disk.

Verify "nothing was changed" against the provider's API. `GET /assistant/<id>`
and read `voice.voiceId`. It is one request and it is the only thing that
actually answers the question.

**The same read found a live hazard.** `vapi_sync.py`'s `cloned_voice()` prefers
`CARTESIA_VOICE_ID` over the stock voice, so setting that variable "ready for
later" armed `--apply` to put a twice-rejected clone onto the production debt
agent — and it would have failed silently rather than loudly, because the clone
is on the client's Cartesia account while Vapi's credential holds our key, so
Vapi falls through to Elliot and a Hebrew agent speaks with an American accent
while logging nothing. The variable's own docstring had said the safe state is
*unset*: "with the variable absent this function changes nothing at all, so
--apply stays safe to run". **Do not pre-load a variable that overrides
production; leave it unset until the thing it names has been accepted.**

## The WhatsApp builder can no longer push, and that is the safe answer

`scripts/n8n_whatsapp.py` builds the workflow and ships it with a PUT, and a PUT
is a replace. Since the Chatwoot cutover on 21 Aug the live workflow has carried
nodes that script does not build — the human handback, the promise backstop, the
tap transfer, the two typing-indicator Waits — all applied through the REST API
and never brought back into the builder. On 31 Aug that was **35 live against 21
built**, and the script's own guard refuses the push rather than silently delete
fourteen nodes that are serving residents.

**The guard is not a bug to work around.** The correct long-term fix is bringing
the builder back up to date so it is the source of truth again. Until then,
changes to the live bot are surgical: read the live workflow, change only the
named things, leave every other byte as found, write it back. That is what
`scripts/n8n_whatsapp_patch.py` is, and it is idempotent on purpose — the thing
it edits is live, so the obvious way to check whether it worked is to run it
again.

**A consequence worth stating plainly: the repo is not the bot.** After a
surgical patch, `n8n_whatsapp.py` describes something that is not live and the
live workflow contains things no file describes. Anything asserting "the bot
does X" has to be read off the live workflow, not off the repo.

## A behaviour with two gates is narrowed at both, or it is not narrowed

The owner asked on 24 Sep for the "let me check first" two-message reply to be
**payment links only**. It was duly narrowed — in one of the two places that can
produce it — and the very next unrelated question came back in two messages.

Two independent mechanisms split a WhatsApp reply:

- **`Worth a word?`** (`n8n_whatsapp_firstword.py`) writes an acknowledgement
  *before* the agent runs, and posts it through `Say it now`.
- **The model's own `§§§`**, licensed by `prompt.md` and acted on by `Send` /
  `Two parts?` / `Hold a beat` / `Send the rest`.

Both end in two messages on the resident's handset, and from a screenshot they
are indistinguishable. Narrowing one leaves the feature fully alive through the
other. The wasted move here was reasoning from the screenshot; the cheap move
is reading the execution, where `Worth a word?` returning `NONE` while
`Send the rest` ran named the culprit in one look.

**So: before narrowing, widening or removing a behaviour, enumerate every path
that can produce it**, and change all of them in one commit. Where one of those
paths is a prompt and another is code, the code gate is the one that holds — a
prompt is a request, and this workflow has already ignored one (the duplicate
acknowledgement, which had to be dropped in `Send` after the inject asked twice
and was overruled by the model both times).

**And when a gate declines to split, check which half it keeps.** The `§§§`
collapse originally kept `parts[0]` — the announcement — which would have posted
"I'm checking that for you" and silently dropped the answer behind it. A
narrowing that loses the substance is worse than the behaviour it removed.

## State moves while you are describing it — re-read live before you assert

On 31 Aug the WhatsApp bot's status was written into the briefing files twice and
was wrong both times, from evidence that was minutes old.

A dry run showed 35 live nodes and the follow-up menu still present, so HANDOVER
got a table headed **UNAPPLIED**. That table was already false when it was
committed: the live workflow had moved to 33 nodes, prompt 47,219, temperature
0.3. Nobody in this session ran `--apply`. Separately, the patch script itself
was being rewritten on disk while the session ran — a 126-line copy that parses
but has an empty `main()` got committed in `a5c4983`, in place of the 184-line
copy that had dry-run correctly minutes earlier.

**So a repository under a live session is not a still photograph, and neither is
the production system it talks to.** Three rules follow:

1. **Re-read the live system immediately before writing a claim about it**, not
   at the start of the work. A node count, a prompt length or an "unapplied" is
   a reading, not a fact, and it decays.
2. **Stamp readings with their timestamp** and never carry one forward. Every
   table in HANDOVER describing live state should say when it was read.
3. **Verify what you committed, not what you edited.** `git show <sha>:<path>`
   costs one command. A file that parses is not a file that works, and "I
   repaired it" is a claim about a version that may no longer be the one on disk.

**And do not explain away an anomaly with the nearest available theory.** The
mangled string literal in that script was blamed on my own heredoc escaping,
because I had genuinely hit that bug twice the same hour. The likelier cause was
that something else was writing the file. A familiar explanation that fits is not
the same as the right one — the same error as the octave-error pitch tracker,
one day apart. Related: [[A measurement you wrote yourself is a hypothesis, not
evidence]] and [[A dry run tells you what the repo wants, not what is live]].

## The platform's allow-list is narrower than the vendor's catalogue

Cartesia offers `sonic-3.6`. Vapi will not run it. A PATCH setting it on a Hebrew
assistant is refused: *"voice.model must be one of the following values for he
language: sonic-3.5, sonic-3.5-2026-05-04, sonic-3, sonic-3-2026-01-12,
sonic-3-2025-10-27."*

This mattered more than a version number usually does. `sonic-3.6` is the only
Cartesia model that reads a reference clip past ten seconds, so the whole point
of cutting a 55-second clone — the fix for two rejected voices — **cannot be used
on a live agent at all**. The repo had been tuned end to end for a model the
runtime does not accept, and nothing said so until the write was attempted.

**So when a vendor capability has to travel through a platform, ask the platform
what it accepts before building on the vendor's answer.** The vendor's docs
describe the vendor. And note what saved this: the PATCH was refused cleanly, so
both assistants were left untouched. A silent partial apply here would have left
one agent on a new voice and one on the old with no error to read.

**The consolation was also something never tried.** `sonic-3.5` is on the
allow-list and had been rendered nowhere in this repo, because the model probe
that missed 3.6 missed it too. It does not rush the way `sonic-3` does. A probe
over a list you invented measures your list — recorded twice now, one day apart.

## A provider credential is a billing decision wearing a config field's clothes

Vapi synthesises server-side, so it holds its own copy of a Cartesia key. There is
one, `Cartesia (Hebrew TTS)` (`448aa856`), and **both** Hebrew assistants use it
while the English twins use `provider: vapi` and touch Cartesia not at all. So
that credential is not "the Hebrew voice's key". It is the entire Cartesia bill.

Repointing it to the client's account on 31 Aug was the only way to put Ido's
voice on an agent — a cloned voice is private to the account that created it, and
ours answers `402 plan_upgrade_required`. But it moved every Hebrew utterance
both agents will ever speak onto the client's bill, not just the cloned one, and
the client had approved their key for *cloning*, not for carrying production
traffic. That is a decision for the owner, and it was put to them with the
alternative priced ($5/month Pro on our account, then re-clone there) rather than
taken as a step inside a voice change.

**The general form: before editing a shared credential, work out everything that
authenticates through it, and say who pays afterwards.** Then check the rollback
is one command before you make the change, not after.

## When someone is stuck, narrow the question rather than widen it

Added to the WhatsApp prompt on 31 Aug and live the same day. A resident who says
"I'm not sure it's worth bothering you" has already told you the hard part is
starting. Answering that with "share whatever you're comfortable with" sounds
generous and is the opposite: it is an open question handed to the one person who
has just said open questions are what they cannot answer. "אין בעיה" is in the
same family — it reassures nothing and moves nothing.

What works is three moves in one message: **the worry he actually voiced is
heard**, **its cost is lowered** in one sentence, and then **one question
answerable in two words** — in the flat or the common area, did it break or is it
just bothering you, was it today. Two words is enough to work from, and asking
for them is the agent taking the step instead of waiting.

**Answer the worry he said, not the set of worries people have.** There are three
common ones — it is too small to bother anyone, it involves a neighbour, it is
embarrassing and who will read it — and they need different sentences. Reassuring
someone worried about a neighbour that "even small things matter" answers a
concern he never raised, and reads precisely like not having been read. **If it
is unclear which one it is, ask the narrow question on its own: guessing the
wrong worry is worse than not guessing.**

The door-left-open line ("if you feel like sharing later, I'm here") is correct
*after* those, never instead of them. On its own it closes the conversation while
sounding like it is keeping it open, and someone who already hesitated does not
come back.

**And the worked example in the prompt is marked as an example on purpose.** A
fixed phrase is one the model will say back word for word, which the same prompt
forbids elsewhere — the rule that a sentence already sent is never sent again
exists because repetition is how a person works out they are talking to a
recording. This is the same trap that put a feminine-inflected `אֵלַיִךְ` in front
of a male caller on the voice agent: the model reproduced the prompt's own worked
example, gender and all.

## The voice prompts

**16 Nov, later: the owner went back to warming up first, in four steps (`prompt.md`, "16 Nov, later"; LIVE since 12:12:26 UTC, after four played calls went as written; since 12:55:43 UTC it never says "יתרה", which the voice says wrong (Yariv; `prompt.md`, "16 Nov, afternoon"), and a word rule keeps it out even when the tenant says it). How are you; a light "יופי, אחלה" and a good time for a second?; a quick minute because there is something to sort out about the apartment's payment, never called small; then what Michael saw in our system, what is left to pay, ending "does it ring a bell, or did it just slip through?", and the link only after they react. A no at any step keeps the sorry and the WhatsApp link below. `voice_qa.py bundle --candidate` plays the candidate's own opener since then. Its test page is the artifact "Four-Step Debt Calls", https://claude.ai/artifact/Vn54ZfvytKHPsNpSRvhU6p (16 Nov, the owner's ask; anyone with the link can open it). It is the current picture of a debt call: version 2 has yes, no and busy re-played without that word, and driving, which ends before step 3, from 12:12; the 12:12 calls are in `local/voice-tests/2026-11-16-steps-page/`; "Michael's Debt Test Calls" shows the 15 Nov version.** It replaced, except for the no-path, this (live 11:24-12:12 UTC):

**The debt call says why at once, with no small talk (16 Nov, the owner's pasted review of the 11:08 call; it replaced 15 Nov's how-are-you, glad to hear it and a minute named):**
- **The opener** asks the name and whether it is a good time for a second ("תפסתי אוֹתְךָ / אוֹתָךְ בזמן נוח לשנייה?", pointed by `gender`).
- **After the yes:** Michael says he is calling about the apartment payment, says what the system shows (apartments, months, amount), and that he only wants to make sure it did not slip through. A check, not a blame. Asking how someone is and then naming a debt felt like a bait-and-switch.
- **A no or a busy tenant:** a short sorry and one offer, the payment link on WhatsApp. No callback slot is asked for.
- **Unchanged:** money is still named only after the opener's name question is answered. Everything but the opener is described in the prompt, not scripted.

**A Hebrew word spelled the same for both genders is guessed by the voice, so the agent writes it pointed (15 Nov).** Pointed address words are read right, and a pointed feminine word passes the masculine dictionary untouched (measured on the live voice). A bare one is not safe: "שהקדשת" to a man came out feminine. The debt prompt asks for the points: about Michael himself always masculine, to the tenant by gender. The dictionaries cover bare address words: the masculine one by default, the feminine one on a call to a woman, from the Call button (since 8 Oct) and from the dialer route (since 15 Nov, PR #13, the voice read live from Vapi with the function's `VAPI_PRIVATE_KEY`).

**The debt call answers tight money and disputes itself (15 Nov, the owner: "we need to resolve this by ourself").** No money: understanding, the link to WhatsApp, pay whenever it suits, and please pay within this month so it does not pile up. "Too much" or "already paid": what the system shows (still open, months, amount), then did the payment go through, or the receipt to the office email so it can be checked. Neither is handed to the team (`hardship` and `dispute` are off `TRANSFER_REASONS`); distress, ownership, a request for a person and language still are. It is the WhatsApp bot's money rule, on the debt call. The prompt gives both answers as an example and a direction, never as wording (the owner, 10:07: *"an example or a guide only"*).

**The owner's picture of a debt call is the test page "Michael's Debt Test Calls"** (https://claude.ai/artifact/6d2UkokJTfwD5aKVq5VLcC, 15 Nov; **out of date since 16 Nov 11:24 UTC**, the opener changed): the general flow first (greet by the hour, ask how they are, glad to hear it, a minute named for the open balance, the months and amount once, the link offered as help; yes gets the link, no gets "however suits you" and at most one light question about when; a warm close), then tight money, too much and already paid. The calls are Claude-played on the 11:55 prompt (the pointed-words rule) and voiced with Cartesia; when the debt prompt changes, the page is out of date until it is played again (`voice_qa.py bundle`, the decks `voice_qa_debt_flow.json` and `voice_qa_debt_money.json`, then `voice_qa_audio.py`). On a line that drops Cartesia's replies, `voice_qa_audio.py` retries with a back-off; add `VOICE_QA_RATE=24000` for half-size downloads and `VOICE_QA_ONLY=<id>` to redo one call.

**The 16 Nov reason-first script has a local test page:** `local/voice-tests/2026-11-16-page/index.html`. Four calls (yes, no, busy, driving) from `voice_qa_debt_flow.json` and `voice_qa_debt_busy.json`, played on the 11:24 prompt. Since 16 Nov `voice_qa_audio.py` voices a woman's test call with the feminine dictionary, as a live call to her is.

**A staff member's test call is replayed with their own lines (4 Dec; the owner: "go run it using cartesia following the same script as the recent calls they have done").**
- **The deck:** `scripts/voice_qa_debt_replay.json`. Each caller card carries a `script`, the real call's speech-to-text lines in order, read from Vapi's `GET /call/{id}` `messages`. Names and phone digits are stand-ins, because the repo is public.
- **The player** says the lines in order. A line Michael has already answered is skipped.
- **The tools:** the fixtures are the deployed function's own notes. An async tool answers "Success.", which is all the model gets on a real call.
- **The cap:** PLAYER.md stops a call at 8 caller turns, which can end a replay before its ending. Resume the same player for the ending.
- **The page:** `local/voice-tests/2026-12-04-debt-replay/audio/index.html` lists what each call checks and what the real call did. Check the replay's audio with local speech-to-text before saying how a word sounds.

**Two more ordinary calls, on a page of their own, "Busy and Driving Calls"** (https://claude.ai/artifact/4ouCqujnyAEVFSEURP4q4K; 15 Nov, the owner's "busy but still say [yes]" and "a no saying they are driving"): `voice_qa_debt_busy.json`, played on the 12:44 prompt and voiced into `local/voice-tests/2026-11-15-debt-busy/audio/`. Like the main test page, it is out of date whenever the debt prompt changes, until it is played again. A busy tenant hears "I'll keep it short", gives the minute and takes the link. A driving one hears no money at all, only "drive safely, when suits you better?". The played tenants get tool answers from `voice_qa.debt_tool`, the deployed function's shapes, never from the player's guess.

**A callback time said on a debt call is recorded nowhere.** Since 16 Nov the prompt asks for no callback slot on a no and offers the WhatsApp link instead, so the gap shrinks to a tenant who asks for a call later himself. The prompt has no callback outcome, and no tool takes a time. "When suits you better?" is answered, and the time either becomes a promise to pay (Ido's "a week", the real call of 13 Nov) or is only said back ("so we'll talk tomorrow morning", the played driving call of 15 Nov, logged office_to_contact). Nothing schedules the call it promises. It stays open in HANDOVER until the owner decides it.

**A payment link is for the call's whole balance, or one apartment's, never one month** (`send_payment_link` sums the charges `targets()` returns). An agent that offers it "for August" promises what the link does not do (seen in the 15 Nov Cartesia test).

**Homies' staff got Chatwoot logins on 15 Nov, each made on the owner's word (Yariv first, then the other 8).** On 16 Nov at 12:50 UTC the owner's own login removed 8 of them from the dashboard, with its "Ido Clix" test login; #8 is left. Adding an agent through the API emails the Hebrew invite at once; the link has no time limit. **A privacy guard on this PC refuses any command that holds the owner's own address** (their Clix address, Ido Clix's login): the owner adds that one from the dashboard, or sets it in `.env` for a script to read. **Proven 16 Nov:** the owner re-added Ido at 13:15 UTC, the invite went out through Gmail, and Ido set a password at 13:34 UTC. **An agent's availability** (online, busy or offline; the owner's translated dashboard says "connected" for online) only shows a status here: auto-assignment is off in inboxes 1–3, so nothing is handed out by it, and it never blocks login or mentions. The sender is `testclix46@gmail.com`. Through Brevo, until 16 Nov, the invite landed in spam at Homies' Google mail (the owner, 16 Nov: *"sent in the spam and is not clickable"*). On our line a `POST /agents` can time out after the server has done it: the retry then gets 422 "User has already been taken" and the login exists without its inboxes, so read the login list by email before calling one failed (15 Nov, #13). **Staff can start a WhatsApp chat with a new number from Chatwoot** (the owner asked, 17 Nov): Contacts → New contact (name, phone with country code), then a new conversation in inbox 1. Inbox 1 is `whatsapp_cloud`, so a number that has not written in 24 hours can only be sent an approved template. On 17 Nov inbox 1 had two, both UTILITY: `ticket_resolved_he` and `payment_link_he`. Neither fits a first message to a new number. **So `homies_hello_he` was submitted on 17 Nov at 14:47 UTC, on both WABAs:** "שלום, כאן צוות השירות של הומי'ז, חברה לניהול בתים משותפים. רצינו ליצור איתך קשר, נוח לך שנדבר כאן?". It has no blanks and is MARKETING, for anyone, tenant or not (the owner's choice). **Chatwoot's new-message box finds only existing contacts** (Yariv's two videos, 17 Nov: a typed 05… number gave "לא נמצאו תוצאות", and To and Via turned red). So the contact is created first, under Contacts, with the number as +972 and no leading 0. Chatwoot stores +972…, so a search with the leading 0 never finds it. Then pick the contact by name and choose the "WhatsApp — Homies" inbox. **The real path, read on 17 Nov for the staff video:**
- Side menu "איש קשר" (singular, on the right in Hebrew). Adding is only behind the ⋮ button: "הוסף איש קשר".
- The form "ערוך את פרטי איש הקשר" has a first and a last name.
- The phone's country button shows IL +972 on a PC whose timezone is Israel. Its search finds English names only ("Israel"; "ישראל" and "972" find nothing).
- Save is "שמור איש קשר".
- Then "הודעה", "אל:" by name, "דרך:" WhatsApp — Homies, and "בחר תבנית".
**Account 2's language is English (`locale` en) since 17 Nov 14:26 UTC**, the last change to the account record. Who changed it is not recorded: the audit log is empty. Until then it was Hebrew.
- Staff with no language of their own now see English.
- The invite email renders in English too: its Hebrew variant needs a Hebrew account.
- Whether to put it back is the owner's call. Whether someone has accepted is in Chatwoot's database, read only: `users.confirmed_at` is set when they save a password, and `sign_in_count` and `last_sign_in_at` show logins. The agents API's `confirmed` carries the first. Whether an email arrived can't be read from here: since 16 Nov it leaves through Gmail, so its Sent folder and any bounce are in testclix46@gmail.com (before that, Brevo's delivery events needed an API key, and `SMTP_KEY` is only the SMTP key).
- **Why it lands there:** Brevo can sign only for a domain authenticated with it, and nobody can authenticate gmail.com. So nothing proves a gmail.com From came from Gmail, gmail.com's DMARC fails (`p=none; sp=quarantine`), and Google files the mail as spam. `homies-management.co.il` is on Google Workspace (MX aspmx.l.google.com), so every staff mailbox meets that filter.
- **Why it can't be clicked:** Gmail turns off the links of a message in spam (Outlook does the same in Junk). "Report not spam" moves it to the inbox and turns them on. The links themselves are fine.
- **Fixed 16 Nov 12:46 UTC: Chatwoot sends through Gmail's own server** (`smtp.gmail.com:587` as `testclix46@gmail.com`; the owner's app password is `GMAIL_APP_PASSWORD` in `.env`). Gmail signs it as gmail.com, so it passes Google's check. The limit is about 500 recipients a day.
  - `scripts/chatwoot_smtp.py` sets it, with `--provider brevo` as the way back. Its `VALUES` still names the Brevo settings, because n8n's standing-order email imports them and still goes through Brevo.
  - Only sidekiq is recreated. Every mail Chatwoot sends leaves from a sidekiq job (`User#send_devise_notification` uses deliver_later, notifications too), so the dashboard keeps running. rails holds the Brevo values until its next recreate and sends no mail itself.
  - Pipe the remote `.env` as bytes from Windows: a text-mode pipe writes \r\n line ends (16 Nov, put right by hand).
- **The lasting version for go-live is a sender on Homies' own domain.** That means `homies-management.co.il` authenticated in Brevo (DKIM and a DMARC record in their DNS, which has no SPF or DMARC on 16 Nov), and a third provider in the script.
- Not proven from a header: no mailbox at Homies is ours to read.

**Since 17 Nov 10:47 UTC the debt agent thinks at `reasoningEffort` minimal and hangs up with Vapi's `endCall` tool; the incoming agent is unchanged** (the owner's 16 Nov call: 3.1 s a reply, and no hang-up after the goodbye). Its end-call phrases never matched on that call: Vapi's log (`presignedLogUrl`) has no hang-up event, likely because `minCharacters` 10 sends the text to the voice in pieces. So the prompt hangs up with the tool, in the same turn as a single goodbye. In practice a call ends one way or the other (21 calls, 14-23 Dec: 11 on a phrase, 10 on the tool). Its `send_payment_link` answers once the link exists, and WhatsApp follows after the answer (PR #15). **Both voice agents ran the same speed settings from 15 Nov:** gpt-5.6-sol at `reasoningEffort` low on `serviceTier` fast, and the voice starts after 10 characters (`minCharacters`). The end-of-speech wait stays 0.8 s (0.3 s on punctuation): shorter cut hesitant callers off on 23 Oct. These settings do not make a reply fast on their own: on the incoming agent's five latest calls with turns (1-9 Nov), a reply still took 2.0-3.3 s on average (Vapi's split: model 0.9-1.7, voice 0.3-0.6, end of speech 0.3-0.9, transcriber 0.1-0.4). The levers left are the 0.8 s wait and the model. **The opening is its own wait:** from Omni's INVITE to Michael's first word took 1.83-4.52 s on the phone calls since 1 Nov, and on 16 Nov the phone hung up 0.5 s into the greeting after 4.5 s of silence. Most of it was debt-tools starting a worker: Vapi's request reaches Supabase about 0.2 s after Omni's INVITE, and on a cold worker the answer took 2.4 s (1.7 s starting up), against about 0.15 s warm. The rest is Vapi from its answer to Michael's first word: 0.3-0.4 s for a fixed opening it said recently, about 1.3 s for a new one. Vapi makes a fixed first message whole and caches it, and every tenant's name is new to it. The cache held for at least 57 minutes: the owner's 11:08 call repeated the 10:11 opener word for word and started 0.42 s after Vapi answered, 1.30 s after Omni's handover in all. Vapi's SIP capture (`presignedPcapUrl`) and log (`presignedLogUrl`) on GET /call give the times; the plain recording URLs answer 400.

**Vapi's hang-up tool throws away what the AI writes beside it (read in the logs, 23 Dec; the debt agent's goodbye sits on the tool since 15:29 UTC that day):**
- **Words in the same turn as `endCall` are never said.** Vapi clears them and says the assistant's `endCallMessage`, or, with none set, one bare goodbye word in the transcriber's language ("להתראות"). On 20 Dec the AI wrote a whole goodbye beside the tool, and the tenant heard only that word. So the goodbye belongs on the tool, as its `request-start` line (Vapi's guide: "Put the goodbye on the tool"), not in a prompt line.
- **Two goodbyes do not happen:** a goodbye with "יום טוב" and no tool ends the call on the phrase (`assistant-said-end-call-phrase`), and the message is not said. A call the tool ended reads `assistant-ended-call`.
- **The transcript can miss it:** on 3 of 10 calls Vapi's own word was not in the messages. Listen to the last seconds, or read the "Bot started speaking" events in the log.
- **A turn that only calls a tool is silence.** The tenant hears nothing for about 0.8 seconds of thinking per turn, and Vapi's "Bot started speaking" events show it. A tool's `request-start` line fills it: it sounds about a third of a second after the tool starts, the tenant can talk over it, and the next turn starts when the line ends. Vapi never says it for an `async` tool.
- **The line sounds where the tool is called, so the tool's description must say when.** Told "in the next few days", he offered the link first and saved the promise at the goodbye, and "I'm writing that down" came after "no, that's all" (the first test call, 23 Dec).
- **After a line, about a second or two of thinking.** End it on something the tenant can answer ("תודה רבה"), and the pause is their turn.
- **What they answer replaces what he was about to say (a real call, 27 Dec, 12:43 UTC).** After "תודה, אני רושם את זה." the tenant said "okay, 100 percent" while the offer of the payment link was being written. Vapi dropped the offer, and Michael went from the new turn: he closed the call. So a line that invites an answer needs a prompt sentence for what still has to be said after it. The debt prompt has one for the link since 27 Dec, 13:51 UTC, live.
- **How long the tenant waits on real calls:** 1.6-1.7 seconds before a closing line, and 2.7-2.8 when a hand-over with no line of its own comes first (27 Dec, by the recordings).
- **To test what he says at one moment, replay the moment; don't call.** Vapi's evals (`POST /eval/run`, `chat.mockConversation`) hand the real AI a set conversation, tool answers faked, and take its next turn. `scripts/vapi_replay_debt.py` does it for the live wording against the repo's. 6 cents for the first answer on a copy, 1.3 for the next ones with words (the reading of the instructions is reused, so one after another, never all at once). **An answer that only calls a tool is always 6.4 cents:** Vapi reports no reused tokens for it (read 27 Dec, in both days' numbers), so count those at the full price. That is against about 30 cents for a simulated call that may never reach the moment. Run the live wording too: a replay it cannot fail proves nothing.
- **Judge a pause on a simulated call against an ordinary answer in the same call:** 2.2 seconds in the middle there, 1.8 on real debt calls. And measure from the log or the recording: the times in Vapi's `messages` put a tool's line 1.6 seconds after the tool, where the log says 0.3.
- **`request-complete` with `endCallAfterSpokenEnabled` can hang up right after a tool.** Not used: on 3 of 32 debt calls the tenant went on talking after the outcome was saved.
- **Compare live with the repo in both directions.** The PATCH replaces `model` whole, tools included, so a key that is only on the live side goes away without a word.
- **Vapi keeps a call for 14 days,** and the links to its recording and log work for about half an hour. Ask for the call again to get new ones. A list asked from further back answers 400.
- **A sentence Michael wrote is not a sentence the tenant heard (29 Dec):** if the tenant starts to speak first, it is dropped, and he may not come back to it. What he wrote is `completionText` in the call's log; what was heard is in the transcript. Compare both before saying a rule was ignored. On the next promise, four minutes later, the same offer was heard.
- **A debt call ends at 420 seconds (240 until 28 Dec), with no warning to Michael or to the person** (`endedReason` `exceeded-max-duration`; our row says `cut_off_time_limit`). When a day's calls are checked, read how each one ENDED, not only what was said: on 28 Dec two were missed that way and the owner was told "no problems".

**Found on a staff member's test debt call (#142), 3 Dec, and fixed the same day (WORKLOG 3 Dec):**
- **A call's transcript is not the AI's text.** Vapi's `messages` and transcript are Deepgram's hearing of the bot's voice, Vapi's own fillers included. The AI's real text is `completionText` on the "LLM response completed" events of the call log (`artifact.presignedLogUrl`). Read that before blaming the model's Hebrew: on #142 the AI wrote "מצוות הגבייה", and Deepgram heard "הגבי" / "הגביש שלה".
- **"2º" in a debt call's transcript is "שנייה".** It is Deepgram's spelling of Vapi's own "חכה שנייה" / "רק שנייה" while `send_payment_link` runs (the AI's text that turn is empty, and the tool has no waiting line of ours). In no AI text on the 6 debt calls Vapi kept (16 Nov-3 Dec). "חכה" is masculine. Heard in three recordings (calls of 22 and 23 Dec): the tenant does hear "שנייה".
- **The voice misreads a bare "גבייה".** Since 3 Dec both phone agents carry "הגבייה" → "הַגְּבִיָּה" and "גבייה" → "גְּבִיָּה" (`voice_guard.PRONUNCIATION`). Ear test on the live voice, 4 takes each, heard back by Whisper: bare 0 of 4, root pointed 2 of 4, fully pointed 3 of 4 and 1 close. Not the single-yod spelling, because of "לגביה".
- **The voice misreads a bare "מצוות" as "mitzvat" (a commandment).** Since 17 Dec both phone agents carry "מצוות" → "מִצֶּוֶת" ("from the team", `voice_guard.PRONUNCIATION`), after Homies heard Michael say "mitzvat gviya" to a tenant. Whisper writes both readings the same, so the check measures the word itself: cut out by Whisper's timestamps, DTW against "מִצְוַת" pointed on purpose (the bare word matched it, the pointed one did not) and the last vowel's F2 ("-vet", not "-vat").
- **A tool's description can end the call.** `transfer_to_human` said "Close the call after calling it", so the goodbye rode on the answer to the tenant's next question and the end-call phrase hung up on her. Since 3 Dec it asks whether there is anything else, and the call ends only when there is not.
- **A phone call's hand-over opens in the caller's WhatsApp chat since 3 Dec** (debt-tools v182; "Voice team note" → "Hand to a person" with channel `phone`). The Voice inbox reaches no one: a reply there goes nowhere. It is now only the fallback when no WhatsApp chat can be had.
  - **Since 23 Dec it also takes channel `whatsapp`:** a ticket about money opened in the chat itself, when the bot told nobody (`tellCollections`). The note goes into that chat and does not say the tenant phoned; with no chat it does nothing.
  - **Outside WhatsApp's 24 hours the note names `homies_request_update_he` (update template v1, LIVE since 8 Dec 16:01 UTC, the owner: "ok push it live"; `scripts/n8n_handover_template.py`).** The team writes the account details (or the message) in its blank, on one line: one message, and nobody waits for the tenant to answer first. Until then the note named `homies_message_he` (MARKETING, Meta's per-user limit 131049), and Eden asked whether it takes a template first and the details after.
  - **Eden's test of 8 Dec (#178-#179) shows what goes wrong without it:** Yonatan opened a new chat with `homies_document_he` and "ג" in its blank, with no file. It never left: one tick in Chatwoot, no WhatsApp id (`source_id`), no error. Michael then answered her in that chat and handed her over a second time, and the details were never sent.
- **`send_payment_link` writes nothing into OXS since 23 Dec** (PR #81): a link that did not go is told to Collections in the tenant's chat. From 3 Dec to then its open payment ticket was copied into OXS.
- **A flat missing from our copy is found by the call's own charges since 3 Dec** (`charges.apartment_ref`). Our `apartments` refresh twice a day, and a flat made in OXS that morning was refused as `apartment_unknown`.
- **"Hand to a person" adds a same-reason note with new words within 24 hours since 3 Dec,** instead of dropping it as "already noted". Before, a tenant's later details reached the team only in the chat, while the bot was told it worked.

**debt-tools is kept warm in Tokyo since 16 Nov (041, `scripts/keep_warm.py`).** pg_cron posts `keep-warm` every 15 s, pinned to ap-northeast-1, with the secret from the vault.
- **Workers:** on Supabase's free plan a function worker stops taking requests about 75 s after it starts, busy or not. The next request starts a new one, which costs 1-1.7 s plus its first database read. So a ping every few minutes cannot keep one alive. Measured 16 Nov 10:56-11:01: with a ping every 15 s, 6 of 8 probes found a warm worker (0.14-0.34 s) and 2 a new one (about 1.4 s), because the runtime also drops idle workers early (`EarlyDrop`, after 8-75 s). A new worker's first few requests stay slow (0.45-1.5 s). Cartesia does not go cold: first audio 438 ms after 15 idle minutes, the same as warm.
- **The pin matters:**
  - A request with no `x-region` runs in the region nearest the caller. n8n's 2-minute caller from Frankfurt starts its workers in eu-central-1, and they never serve Vapi.
  - Vapi's calls are pinned to Tokyo through `x-region` on the phone number's and the agents' server.
- **Reading it:** each request's server time is `execution_time_ms` in `function_edge_logs` (`log_attributes`), with the caller in `request.cf.*` and the region in `x_sb_edge_region`.
- **Cost:** about 173,000 of the free plan's 500,000 calls a month. Before 041 the project used about 22,000.

**Which AI runs what (read live, 16 Nov):** the WhatsApp assistant runs Gemini 3.1 Pro (`google/gemini-3.1-pro-preview`) through OpenRouter, and so does its sandbox. Both voice agents run OpenAI gpt-5.6-sol on Vapi. One more model call sits in debt-tools: the line above the payment link sent on WhatsApp after a debt call is written by Gemini 2.5 Flash through OpenRouter (`whatsappLine`, the function's own `OPENROUTER_API_KEY`, which holds the bot's key ending 3f9), and the link goes alone if that call fails. So all of Homies' OpenRouter spend is on the bot's account.

**OpenRouter spend by day is not readable with our keys** (16 Nov): `/api/v1/activity` needs a management key, and n8n keeps only the live bot's newest 100 runs. A key reads its total and the current UTC day, week (from Monday) and month (`/api/v1/key`). Between those, the balance readings logged in the WORKLOG are the only history, so log one whenever OpenRouter is read. To split it by day, count the bot's replies per day in `messages` (outbound, sender bot) and price them at the rate between two readings (4 to 5 cents a reply in November).

**A prompt-only push when live equals the repo:** GET the assistant, swap the system message, PATCH the whole `model` back, read back. Vapi's edge refuses Python's default User-Agent (403), so every script sends its own.

**Verify a push by reading the assistant back, never by trusting the write.**
`vapi_sync.py --apply` printing OK means the PATCH returned 200, not that the
assistant carries what you meant. GET it afterwards and compare the system
prompt against the repo, count the tools, and check the guard replacement count
— the 3 Aug Model Presets incident and the 12 Aug dashboard reversal both
changed live assistants behind the repo's back, and neither showed up in a
push's own output.

**And normalise whitespace when grepping Hebrew prose for a rule.** These
prompts are hard-wrapped at 80 columns, so a phrase that reads as one string on
the page is split by a newline in the file. A contiguous-string check reported a
live rule as missing on 30 Aug. The same error in the other direction would
report a missing rule as present, which is the dangerous half.


**A surgical patch of one object still rewrites everything inside that
object, so diff the read-back against a snapshot, not just the field you
meant (15 Sep).** `vapi_set_voice.py` PATCHes `voice` alone and read back
the voice id and volume correctly — and the debt assistant's fallback voice
had silently lost its 27 leak-guard replacements, because the builder
guarded the primary and built the fallback bare. Nothing printed a
mismatch; a field-by-field diff of the whole assistant found it. The
guard now goes on the fallback in the builder, and the pusher's idle test
counts the fallback's replacements. The volume itself is a
`generationConfig` knob on the same voice (0.5–2.0; at the 2.0 ceiling
since 15 Sep after 1.4 and 1.7 within two hours, by ear, `CARTESIA_VOLUME`;
measured clean at 2.0), not a new voice. Past the ceiling the lever is the
clone's reference clip, not a field.

**Emotion on sonic-3 is not the field the builder sets (2 Oct).** `cartesia_voice()` sends
`experimentalControls.emotion ["positivity:low"]`, the sonic-2 control; Cartesia's sonic-3 docs
know only `generation_config.emotion` and the inline tag `<emotion value="..."/>`, and Vapi's
generationConfig has speed and volume but no emotion. So the voice most likely speaks with no
emotion set, and the tone is the clone's clip. The inline tag works in Hebrew on sonic-3.5 (not
read aloud); speed works on an instant clone like Ido's. The owner called the tone "tired and
sad" on 2 Oct; samples in `voice/samples/tone/`. The tone itself lives in the clip: sonic-3.5
reads about its first ten seconds, so on the owner's go three new clones were cut from livelier
stretches of the same recording (A `4486a4a7`, B `1d12fe3a`, C `1ffd7bf1`), none live yet.
On A, exclamation marks in the text lifted the voice more than any emotion tag did. Happy speech
also runs about 15% quicker, and `generationConfig.speed` is weak (0.8 is about 13% slower, 0.7
brings it back to today's pace).

**The singular made the WhatsApp bot chattier (2 Oct).** With the same emoji paragraph, its
replies went from about one in four with an emoji to 8 of 14, some back to back and two off the
allowed list. A change of address is a change of register; measure the emoji after one.

**gpt-4.1 reads a length as a ceiling and writes to it (4 Oct).** The incoming prompt said a turn
is "one or two short sentences", and the owner's calls came back as one clipped line a turn while
Claude, on the same prompt, wrote two. Asked twice for a talkative, service-minded agent, the fix
was the cap (now two or three, always with a warm word, one question a turn) and the register
sentence, not new rules. Lines that play with no model turn (idle, tool-wait) carry no "you" at
all, so no address rule can go stale in them.

**A patcher that pins a node's whole wiring deletes wires other patchers add (4 Oct).**
`n8n_whatsapp_firstword.py` and `n8n_whatsapp_twobeat.py` set `conns[name] = spec` for the nodes
they own, so the typing indicator's wires on those nodes would have read as drift and gone on
their next run. They now compare and rewrite without the typing wires. `check_patchers_idle.py`
overlays nodes, not connections, so it cannot see this; a change that adds wires needs the idle
check run against its nodes AND its wires.

**A lookup that finds nothing must not look like a zero (4 Oct).** `get_balance` answered
`{"ok":true,"found":0}` for an address it could not match, and gpt-4.1 told the caller his balance
was ₪0 and all in order. A miss on a money question has to say in words that nothing was found and
that this is not a zero balance, in the result and in the tool's text. Done the same day
(function v110: `NO_BALANCE_READ`; the inbound tool text).

**A reply rule that ignores what was already said asks twice (4 Oct).** The incoming agent's "whoever
asks how you are gets an answer and a question back" made Michael ask "how's your day going?" of a
caller who had just said "I'm good, how are you" (the owner's call `01a10644`). What to ask depends on
what the caller has not said yet, so the rule says that condition, not a fixed reply.

**Two questions asked for in one message lose one (4 Oct).** The WhatsApp rep paragraph asked for
"how are you" and "how can I help" in one short message, next to the one-question rule; Gemini
dropped the how-are-you. When a turn needs two things asked, ask one and let the other follow
the answer. Since 4 Oct the WhatsApp rep tap asks how he is and nothing else, and a `rephay`
guard sends a tap reply with no how-are-you back once (epoch 72): a rule the model has already
skipped once gets a backstop, not a louder sentence. The owner tapped it on his phone that day:
*"how are you today is much better"*.

**gpt-4.1 says the prompt's own words; write rules as what to do, not as a line (4 Oct).** "אין
פנייה ואין שכנוע: מילה קצרה שהבנת" came back on a call as "הבנתי, אין פנייה.", word for word.
A rule that names a phrase, or asks for "a short word", gets that phrase. The double-check
reshaped six such sentences, and the incoming agent now sends nobody to the office for what it
does not know (paragraph 4 always said callers are sent nowhere).

**The voice is `vapi_set_voice.py`'s; prompt pushes keep it (4 Oct).** `vapi_sync.py --keep-voice`
leaves the live voice out of the PATCH, so a failed or forgotten voice step never leaves a line
on the stock voice. The emotion tag is two rules after the guard: `^` → the tag, then a chunk that
is only the tag back to empty. Not a lookahead: **Vapi validates every replacement pattern with
RE2**, which has no lookarounds (a 400 on 4 Oct for `^(?=\s*\S)`, valid JavaScript). Test a new
pattern against RE2's syntax, not Node's, before it reaches a live voice.

**Each Hebrew agent has its own voice since 2 Oct** (`AGENT_VOICE` in `vapi_set_voice.py`). The
owner chose A, happy, at 0.8 for the incoming line and left the debt call on `ba765d50`. Emotion
reaches Cartesia as an inline tag put on every chunk by a formatPlan replacement, the one hook
that touches every chunk (as the `<break/>` pads do). On this clone the words carry the mood:
the incoming prompt asks for "!" on warm and glad lines, full stops when someone is in danger
(six simulated calls kept both, `docs/assistant/transcripts/2026-10-02-inbound-happy.md`).

**A whole-object `--apply` pushes everything the tool believes, not the change
you made. Learned 31 Aug by breaking it.** Pushing the inbound prompt with
`vapi_sync.py --apply` silently reverted Ido's cloned voice to the Eyal id
hardcoded in that script, an hour after another session had put the clone live.
The prompt half was verified and correct; nothing checked the fields that were
not meant to change. **With two sessions on one account, every whole-object
write is a clobber risk** — prefer a surgical patcher that touches one field and
reads back (`vapi_set_voice.py`, `n8n_whatsapp_patch.py`), and after any
whole-object write verify the fields you did NOT intend to touch.

**And do not trust a tool's own label for a fact it is asserting.** The dry run
printed `voice: cartesia a976c076… (cloned)` and that voice is stock Eyal. The
word "cloned" was a hardcoded string next to a hardcoded id, agreeing with
nothing.

**On this machine, stopping a background `npm run dev` leaves node alive.**
TaskStop reaches the npm wrapper; the node child keeps the port. The next
server silently drifts to :3001 and the browser keeps talking to the corpse on
:3000. Kill by PID (`Get-NetTCPConnection` → `Stop-Process`) before restarting,
and read the server banner for which port it actually took.

**A new nav entry needs BOTH keys, `nav.*` and `tab.*`** — the rail and the
mobile tab bar translate separately, `t()` throws on an unknown key, and the
throw lands in the layout, which takes every page down, not just the new one.

**The inbound agent is open by owner decision (6 Sep): rules are not the
instrument anymore, the model is.** The owner watched "im sad" get a recited
job description — the confused model copying the prompt's nearest example —
and chose to remove the rulebook rather than patch it: identity + tools +
words-and-pronunciation only, on gpt-4.1. The standing engineering lessons
(placement beats wording, data over rules, standalone sentences) still apply
to the words layer (and to the debt agent until 16 Sep, when the owner
opened it too), but for inbound BEHAVIOR the unit
of change is now the model or the tool data, never a new rule. A session
tempted to add a trigger, a procedure, or a worked example to the inbound
fence is contradicting an owner decision and must ask first. *14 Sep:* the
owner asked for the chatbot's durability on this agent, and it entered as
one identity paragraph (who Michael is, what "helping" means past his
threshold), one line of office facts as data, two national numbers in the
pronunciation bullet, and a tool description — no trigger, no procedure, no
worked example. That is the shape any future stance takes here. The
wording wobble it left ("יחזרו אליך", a "רוצה שאעביר?" question on money
asks) was measured and recorded after two text rounds, not chased with a
third — the same stop the chatbot's file taught.

**Vapi validates a Cartesia voice against the org's credential AT CREATE TIME,
so on an account move the credential must hold the clone's account key BEFORE
any Hebrew assistant is created. Learned 6 Sep.** vapi_transfer.py seeds the
credential from `CARTESIA_API_KEY` (the wrong account since 31 Aug) and the
create 400s with the body swallowed - the one failure mode of the move that
errors loudly instead of falling back to Elliot silently, and still half the
script run is lost. The fix order: create/patch the credential to
`CARTESIA_YARIV_API_KEY`, then create assistants. **Fixed in the script on 4 Oct**
(`CARTESIA_VAR`): `CARTESIA_API_KEY` answers 404 for both clones, the client's key 200.

**A copy is proven by a field-by-field diff, because Vapi writes its own defaults on create
(4 Oct).** The tenth account's copies matched the ninth in every field but one:
`analysisPlan.successEvaluationPlan`, absent on the 20 Sep assistants (which ran Vapi's
pass/fail on every call) and written as `{enabled: false}` on a create today. So a verbatim copy
quietly changed behaviour. After every move, GET old and new, drop ids and timestamps, compare,
and set back whatever Vapi defaulted.

**Merging the briefing files has a fixed policy, used 6 Sep.** `docs/WORKLOG.md`
merges as a union - keep both sides' entries, dates stay ordered, because both
sessions append near the top and the branch deliberately leaves stubs pointing
at the other line's fuller record. `HANDOVER.md` and `CONTEXT.md` are edited in
place, so the side written LATER wins a conflict - on 6 Sep every HANDOVER
conflict was ours-over-main because main's side was the 31 Aug regression list
the branch had since fixed. Do not union HANDOVER: two copies of "current
state" is worse than one stale one.

**The dashboard ships by pushing `main`; Vercel holds its production env since
6 Sep.** Project `homies-dashboard`, root `dashboard/`, production branch
`main`, auto-deploy on push (token `VERCEL_API`; `VERCEL_TOKEN` is dead). The
8 production vars cover Supabase reads, the /voice web call, and the typed-chat
route. `vercel link` writes `.vercel/` AND appends `.env*` to the app
.gitignore - trim that to `.vercel`, or the tracked .env.example goes dark.

**Two comparison pages, and they must agree (6 Oct).** The old ManyChat bot
against ours exists twice on purpose. `manychat-vs-ours-<date>` is the
analysis of every feature (a Tested column, open decisions).
`manychat-before-after-<date>` covers the menu buttons only (owner, 6 Oct:
*"only focus on the 6 menu button vs the button we have and the functions of
it if its included"*): each of the old bot's six buttons, what it does, and
each function's place in ours. Where both pages speak of the same thing (the
elevator step missing, the leads board missing, the balance bug), a change to
one is a change to the other. The quoted lines are word for word, a cut is
marked with `…`, a payment link is never printed (`[קישור]`), and the ticket
numbers are the test tenant's.

**Three of the old bot's four missing features are settled (owner, 3 Nov, on Yariv's page).** The
owner's words: *"we dont need the list of elevators and we have the link of the website as well and
when a person ask for a quote it will mention on the inbox"*. So:
- the elevator-company step is not wanted, and Homies' list of elevator companies is not needed;
- the website link exists;
- a quote request is a note in the chat inbox (notify_team, reason quote, no ticket), in place of the
  old leads board.
- **The old 23-hour reminder is replaced by an update to the tenant when the ticket closes** (owner,
  3 Nov: *"replace the 23hrs reminder with follow up on the ticket once its closed"*, then *"the follow up
  message when the ticket is done works right so nothing is left"*). So the ManyChat point on Yariv's
  page is done.
  - The message is `ticket_resolved_he`, sent by `Homies — ticket notices`. It was proven end to end on
    23 Sep and 6 Oct: the only two rows in `ticket_notices`, both `sent`.
  - Nothing has been sent since 6 Oct. On today's numbers it is untested.
  - The template is APPROVED on the new test WABA (`wa_templates.py`, 3 Nov; it was PENDING on 2 Nov),
    and so is `payment_link_he`.
  - **But the WABA is BLOCKED for messages we start.** The number's `health_status` on 3 Nov, 15:55
    UTC read `can_send_message: BLOCKED`, with WABA 141006, "error with the payment method … will
    block business initiated conversation". The business also shows 141010 (not verified).
  - So a closed-ticket message inside the tenant's 24-hour window can go as a normal reply. One after
    the window needs the template, and it cannot go until a payment method is added in Meta's
    WhatsApp Manager. The same holds for `payment_link_he`.
  - The UChat number has no ticket notices wired.
- The 6 Oct comparison pages still count all four as missing: they are a dated snapshot.
- **The session with Yariv has happened, and he approved the features** (owner, 3 Nov: *"we have a
  session with yariv and he approved the features"*). The joint walk through the old flows is no
  longer owed.
- **Yariv's page does not mention the elevator at all** (owner, minutes later: *"dont mention the
  elevator at all"*), not even as "not needed".

**The staff SOP quotes the screen as `main` has it (6 Oct).**
`docs/features/13-dashboard/sop-he.html` is the Hebrew procedure for Homies
staff. Every label in it is copied from `dashboard/lib/i18n.ts` on
`origin/main`, the branch Vercel builds, not from a working branch, because
staff read what is deployed. A change that reaches `main` and renames a label,
adds or drops a tab, a column or a status, or changes what a status sends,
updates the SOP in the same push. It speaks impersonal Hebrew (לוחצים,
בוחרים): the owner's singular-masculine rule is for the bot writing to one
tenant, not for a document staff read. Three of its rules are behaviour, not
wording: an OXS ticket's status goes back to open at every import while OXS
has it open (the importer owns those rows); the "done" message goes once per
WhatsApp ticket and cannot be recalled; and `needs_review` is missing from the
overview's open and urgent counts, so staff check that tab by hand.

**Use the platform's own mechanism before building a parallel one (22 Sep).**
The Voice page's chat box grew a second road on 2 Sep: with no call running it
re-ran the voice assistant ourselves, GPT-4.1 over OpenRouter, because Vapi's
text-chat API wanted a card. It worked, and it was a second brain on a second
bill that drifted from the real one (the debt agent moved to another model on
Vapi; the route did not). The owner pointed at another project of theirs that
does only the platform's thing -- Vapi's `add-message` into the live call,
box disabled otherwise -- and said *"use this kind of engineering."* The route
is deleted. When the platform has a feature for the job, use it, and let a
missing capability stay missing rather than rebuilding it beside the platform. And check which
platform reaches the resident: Chatwoot has a typing toggle that never leaves Chatwoot,
so a "typing…" on the resident's phone is Meta's call, not Chatwoot's (4 Oct).

**Vapi's hosted Chat API is closed to this org: 402 `payment_method_missing`,
checked 2 Sep.** Pay-as-you-go orgs need a card on file for text chat, and this
one has none. (Superseded 22 Sep: the route is deleted and typing works only inside a live
call -- see the paragraph above.) The typed chat on `/voice` therefore ran the loop itself —
`app/api/voice-chat/route.ts`: live config off the Vapi API, the assistants'
own model over OpenRouter, tool calls to the real Edge Function. If a card ever
lands on the org, that route could shrink to a proxy; until then it IS the chat,
and its behaviour drifts from a real call only where Vapi's runtime differs
from a plain completion loop (temperature 0.3, six tool rounds — the
`prompt_probe.py` numbers). The thread on screen is the model's context: what
the panel shows is what the model was told, voice transcript included.

**The global `button` rule in globals.css fixes every button at 38px, so a
multi-row button must set `height: auto` or its second row paints under the
next element (found 2 Sep, `.voice-card`).** The rule (~line 825) is right for
the text-only buttons it was written for and silently wrong for any button
laid out as a grid of rows — the overflow is invisible in the rule and only
shows where the card renders.

**The /voice composer is one box with two roads, and hiding it mid-call was a
design error the owner hit within minutes (2 Sep).** In a live call, typed text
is injected INTO the call (`vapi.send add-message`) and the agent answers out
loud; idle, it goes through the chat route. A control that serves both states
must not disappear in one of them — the owner types English while the agent
speaks Hebrew, so the keyboard is not a fallback input here, it is the primary
one. Do not re-hide it while a call is up.

**The dashboard's login wall covers `/api/*` too, and that is load-bearing for
the chat route.** The middleware matcher excludes only static assets, so any
new API route is behind the session by default — which is what lets a route
that spends OpenRouter money and writes tickets exist on a dashboard at all.
An unauthenticated POST gets a 307 to `/login`, not an error; a curl test that
seems to "return /login" is the wall working, not the route broken.

**A rehearsal reads what the real thing reads, and never through the writer.
Decided 2 Sep with the Voice Agent call page.** The console composes debt calls
from `v_debt_call_queue_person` — the exact view `press_call()` uses — but never
calls `press_call()` itself, so nothing flips `handed_over` and no attempt is
counted. The general form: a test surface borrows the production READ path so
what it shows is true, and stays off the production WRITE path so trying things
costs nothing. And the composer is one shared function (`debtVariableValues()`),
because a rehearsal that drifts from the performance stops rehearsing it.

**A widget that cannot work does not render. Standing since the debts page,
reaffirmed 2 Sep.** The talk-to-Michael button appears only when both its env
values exist; a disabled button that explains itself is for things a user can
fix, and a missing server credential is not one of them.

**When a rule about what to SAY keeps losing, stop writing rules and hand the
model the words in the tool response. Proven 2 Sep.** Three prompt rules and a
worked example failed for a week to stop the reference prefix being read; one
`reference_spoken` field in the Edge Function ended it in an hour, 3/3. The
pattern generalises: anything that must be spoken exactly — numbers above all —
should arrive as data, minted server-side, with the prompt reduced to "say what
you were handed". `withSpoken()` wraps every reference return so a new site
cannot ship without it.

**A trigger word is not a situation.** "Stuck elevator" ran the full emergency
script for a lift explicitly stated to be empty — numbers read to someone who
needed none. The person-vs-thing test needs its negative stated too: the same
words with no person in them are an ordinary fault.

**A transfer happens because the caller chose it, never because the procedure
did. Decided 6 Sep, sharpening the 1 Sep rule.** The emergency flow was the
last place a transfer was a required step; now the write is the required step
(open_request, first action, urgency emergency) and the hand-off is a one-time
offer the caller can decline. Two things made this safe to change: the ticket
is the searchable record (the transfer is just a note a person reads), and
"ביקשו בן אדם בכל שלב" still transfers instantly. If a future edit reintroduces
a mandatory transfer anywhere, it contradicts an owner decision, not a style
preference. *14 Sep:* there is no transfer tool on inbound at all.
`notify_team` fires on the agent's judgment, not on a yes, because nothing
is handed anywhere — the caller stays with the agent, so there is nothing
to offer or decline. "Never a required step" holds by construction.

**The agent's job is to handle the call, not to route it. Decided 1 Sep.** What
it is not authorised to *decide* it is still authorised to *write*, so a
disputed amount, a contract question or a complaint about staff becomes a
tracked request rather than a hand-off note — which is better for the office by
the file's own argument, since nothing searches a note and nobody is dispatched
from one. **A transfer is for two things: they asked for a person, or it is an
emergency.** Everything else is a row.

**The Israeli-only phone parser is a silent gate for anyone abroad (18 Sep).**
`phoneOf()` returns null for a `+63` or `+1` sender, and everything keyed on
`ctx.callerPhone` then quietly does nothing for them. The payment link now
falls back to the raw sender number; `get_balance` and `reported_by_phone`
still do not. When something "works for everyone" in tests, ask whether
everyone had a 05 number.

**When the platform renders the line, put the clock in the line (22 Sep).**
A time-of-day greeting looked like a dashboard job -- compute the hour, pass
`greeting` as a variable -- until it was clear that an inbound phone call has
no dashboard in front of it. Vapi renders every message as a Liquid
template, the same engine that fills `{{first_name}}`, so the choice lives
in the opening line itself and every caller gets it. The price is that
every reader of that line which does not go through Vapi (the probe, the
typed chat) now has to render the block too, with the same hours, or the
model is handed template syntax as its own first words. The hour bands are a
decision, not a guess: before 05:00 the line says שלום, because לילה טוב is
a goodbye in Hebrew and a 02:00 caller greeted with ערב טוב hears a bot.

**Outside Meta's 24-hour window a message is a template or nothing (22
Sep).** Every "just send them a WhatsApp" idea -- the done message, the
payment link after a call -- runs into the same wall: free text is refused
once the resident has been quiet for a day, and a template has to be
approved by Meta days before it is needed. So the fixed-message rule has a
principled exception, and the shape that respects both is: the template's
text lives in one file the owner has read, the model writes nothing of it,
and the outbox row is the record while the cron is the retry -- a database
trigger that talks to Meta would hang the transaction whenever Meta is slow.

**Which token posts the message decides what the other bot does with it (20
Sep).** Chatwoot's WhatsApp workflow reads every message on the inbox: an
outgoing one from a `user` is a human takeover (the bot goes quiet for that
resident), from an `agent_bot` it is the bot's own and ignored. So a message
sent "by the system" has to be sent with the bot's token, and the contact
and conversation work with the admin's. Two tokens, two jobs, or the first
delivered link would have silenced the chat bot for the person who got it.

**Chatwoot's `GET /inboxes/{id}/agent_bot` answers `{"agent_bot": {...}}` (3 Nov).**
Read at the top level it looks like no bot is connected, and two read-only checks
(29 Oct, 3 Nov) printed exactly that. Inbox 1's bot is id 1, "Homies bot",
posting to our n8n.

**A demo row lives or dies by its `source` (20 Sep).** The import deletes
`seed` residents twice a day and the sweep rewrites `oxs` charges; a row
inserted by hand with the default source vanishes at midnight and nobody
sees why. Before inserting anything the schedules run over, read what each
scheduled script deletes and pick the value they all leave alone -- and say
so in the script, because the value is a small lie about provenance.

**A token in `.env` is not access until you have asked it who it is (20
Sep).** Two Vercel tokens sat in `.env`; one answered `invalidToken`, the
other authenticated fine -- as a different person's Vercel account, with no
right to the team that owns `homies-dashboard`. Nothing in the file said
so. Before promising to set anything on a hosted platform, call its
`whoami` (`/v2/user`, `/org`, `GET /assistant`) with the token and read the
answer; the same probe told the three Vapi keys apart in one call each.
General form: a credential's presence in `.env` records that somebody once
had it, not that it still works or that it opens the door in front of you.
And the converse, an hour later: the token that DID work sat in the same
file under a third name (`VERCEL_ADMIN_KEY`) that a grep for the two
expected names never saw. Before declaring a platform unreachable, list
every `.env` name that mentions it and ask each one who it is.

**The shape of an error message tells you which build you are looking at
(20 Sep).** The owner's badge read "The call could not start. Check the
browser has microphone permission." and nothing after it. The current
console always appends the SDK's reason after a dash; the `main` build had
no such suffix. So the missing suffix said: Vercel, 35 commits behind,
pointed at the dead account -- before any microphone was checked. When a
screenshot does not match the code you have, ask which build printed it
before debugging the code.

**A sandbox refusal of a production write is the owner's question, not a
wall (20 Sep).** `vapi_sync.py --apply` on the new account was refused as a
production deploy; stopping with the exact commands and what would follow
got "run it", and the same command then went through. The refusal is
doing the owner's job of saying yes; hand it to them with everything
prepared, never route around it and never let it strand the work.

**Every `Send`-side rule was written for the reply shape of its day (20
Sep).** The name-on-first-contact menu rule was right on 2 Sep, when a
first reply was the opener and nothing else; once the prompt asked for the
name AND a question about the matter, the same rule decorated a good reply
with a menu. And the options-written-out net matched four exact strings
the model had stopped writing. General form: a text net encodes an
assumption about what the model writes; every prompt change that moves the
reply shape is a reason to re-run the nets in Node against fresh live
replies (the harness in the scratchpad takes the live `Send` body and a
list of replies), not to trust them.

**A style fault is not a lie; retry it, never stub it (20 Sep).** A slash
form or a recited opener is wrong for the resident but true about the
world; the phantom guard's fallback (a ticket) is the wrong price for it.
The `$runIndex > 0 ||` prefix is how a guard says "first pass only": on
the retry the model's second draft goes out as written. And the first live
firing of the retry loop was exactly this shape -- ספר/י rejected, ספרו
sent -- which is the loop earning its place.

**A guard that rescues with a stub is a guard that files bad tickets (18
Sep).** The phantom guard was right to reject "אני פותח קריאת שירות" with
no call behind it; what it did next was mint a ticket with no building, no
type and the message log as its description, and hand the resident a real
reference for it. Two replays of the same conversation opened a proper
ticket on the first try, so the model can do it -- it skipped the call
once. The cheap correct move is a second pass with the same tools and a
note saying the first reply was thrown away and why; the stub stays as the
last resort. General form: when a backstop's output is worse than a retry
would be, retry first, backstop second.

**The verifier knows Hebrew streets; the model sends what it was told to
send (18 Sep).** The live `building` gloss said "as the resident wrote it",
so an English-writing resident's "Herzl 112" reached `matchBuilding`
untranslated and came back `street_unknown` -- and the model then invented
fifty house numbers we manage, because the response named a
`numbers_we_manage` field it did not carry. Two lines fixed both: the gloss
names the language, and the description says an absent list is no list.

**A second pass that only sees the last line will greet again (18 Sep).**
`Say it again` had the resident's last message and a bracketed note, and
nothing telling it where in the conversation it stood, so it opened with
"שלום רב, אני מיכאל מהומי'ז" on turn five and called mould "התקלה". A
rescue pass is mid-conversation by construction; say so, and hand it the
draft it is replacing, which is where the substance is. General form: any
node that writes to the resident needs the same two facts the main agent
gets -- have they been greeted, and what is this about -- or it will
reinvent both.

**A real phone number pointed at a real record is the owner's action, not
mine (18 Sep).** The sandbox refused to insert a resident row for the owner's
own number even though the same insert on the test prefix went through
minutes earlier: the difference is that a real number is one message away
from a real link. Right call. The shape for this class of step is a small
script with `on` / `off`, guarded against touching a real resident either
way, that the owner runs by hand -- not a workaround through another tool.

**A tool result's field names are the words the model reaches for (18 Sep).**
The payment-link result carried `unit`, and the bot told a resident their
link was for "יחידה 1" — a word no Israeli uses for a flat. Renamed to
`apartment`, the bot says דירה, unprompted. When a result will be read back
to a person, name its fields the way that person would say them; a
prompt rule about wording is the expensive way to fix a field name.

**A positive path that needs a real record is simulated with a throwaway
one on the test prefix (18 Sep).** No test resident has an OXS apartment,
so the payment link was proven by inserting a `+972599…` resident whose
building and flat point at a REAL zero-balance apartment, probing from
that number (`PROBE_PHONE`), and deleting the row after (its link rows
cascade). The vendor call is real and read-only; the exposure is our own
logs; the balance shown is zero. Same shape works for anything keyed on
the number on file.

**A URL in a reply must be traceable to a tool observation (17 Sep).** One in
six "pay" turns produced a payment link the model made up, with no tool call,
under a prompt that already said "from the tool, not from your head". A
fabricated URL is worse than any wrong sentence — a resident may pay into it
— and it is the one failure a prompt rule cannot be trusted to prevent.
`Reply usable?` checks every URL against the `get_payment_link` observation in
`intermediateSteps`; a miss takes the rescue path. General form: anything the
resident could act on outside the chat (a URL, a phone number, an amount)
wants a mechanical check against what a tool actually returned.

**A refusal note must leave the model something it CAN do (17 Sep).** The
first `get_payment_link` text said "do not ask for their details; open the
ticket in this same turn" — and a ticket needs an address the model did not
have, so it claimed a ticket instead. When a tool result forbids the obvious
next step, check that the step it prescribes is possible from that turn's
state; if not, the model invents. Same family as the two-passes lesson.

**Two walkers on one OXS key is a 429 (17 Sep).** `oxs_buildings_sync.py`
paces itself at one request a second for the 60-a-minute limit; running a
dry run and an apply concurrently doubled that and the apply died mid-walk.
Limits are per key. One OXS walker at a time, and never at 00:00 or 15:00
Israel when the CI sweep runs.

**A photo is copied, not linked, and the model is told where it went (17 Sep).**
Chatwoot keeps every WhatsApp file and hands n8n a signed URL that works
without auth, so the temptation is to store the URL. The ticket must not
depend on another system's URL staying valid: `store_media` copies the bytes
into our private bucket at webhook time. The bot's note about a photo is a
FACT (saved, on the ticket, contents unseen), never an invitation — the
owner's rule is accept and acknowledge, and a note that says where the
picture went gives the model no reason to ask for one. Two phone shapes
still: `request_media.phone` is bare like `messages.phone`; join to
`requests.reported_by_phone` as `'+' || phone`.

**An idempotency guard must test for the NEW text, not the absence of the
old (17 Sep).** Four of the media patcher's anchors keep the old text as a
prefix of the new; "old absent" could never be the done signal and the
first version would have re-applied every run. The second dry run after
`--apply` exists to catch exactly this. Same lesson from the other side:
`n8n_whatsapp_greet.py` refused for a day because one anchor kept a raw
apostrophe the outage fix had escaped — a stale anchor is a broken drift
check, so every patcher's dry run after any live change.

**The client's Make account is readable from here, and the old bot's scripts
are not in it (17 Sep).** `scripts/make_api.py`, token `MAKE_API_TOKEN` (or
`MAKE_API`) in `.env`, read-only by design — Make is the client's system and
the never-write-unasked rule applies. Make only receives ManyChat's finished
intake and files it into Monday board 1270620891; the conversation scripts
themselves live in ManyChat under connection `nir`, so extracting them needs
ManyChat access from Nir, not Make or Meta. Full scan in
`docs/discovery/make-scan-2026-09-17.md`. Automation-platform lesson: the
platform that *files* a conversation is rarely the one that *holds* it.
**22 Sep: the ManyChat key arrived** (`MANYCHAT_API_KEY`, `scripts/manychat_api.py`,
GET only, no subscriber calls). It lists the bot's nouns — four flows by name,
thirteen custom fields, a tag, an entry link — and cannot list its steps: the
API has no flow-content endpoint. The branches were reconstructed from the
fields, the Make hooks and what the handset saw on 10 Sep
(`docs/discovery/manychat-scan-2026-09-22.md`); the wording still comes only
from the editor, which the owner can open. Second lesson of the same kind: a
bot builder's API exposes the bot's *nouns*, never its *verbs* — reconstruct
the verbs from the systems it wrote to and from what a handset saw, and say
on every branch which of the two it rests on. When the editor's canvas
arrived a few hours later the reconstruction held on where things go and
was wrong on where things are *asked*: the field list said floors and flats
were collected, and they are -- from prospects asking for a quote, not from
residents. A field list tells you what is asked, never of whom or when.

**What the deploy reads by path, and therefore must not move (17 Sep).**
`docs/features/11-whatsapp-bot/prompt.md` and `docs/assistant/demo-inbound.md`
are read at deploy time by `n8n_whatsapp.py` and `vapi_sync.py` — the prompt
IS the document, deliberately, so there is no second copy to drift. `CONTEXT.md`
and `HANDOVER.md` are found at the root by name by the stop hook, and
`docs/handover/*.json` by the patchers that restore them. Anything else can be
reorganised; these four are load-bearing paths. After any move, prove it: a
dry run of `n8n_whatsapp_teamnote.py` and of `vapi_sync.py inbound` reads both
files and costs nothing.

**An ignore rule does nothing about what is already tracked (17 Sep).**
`.gitignore` had carried `Lotosclean-*` for months while the file itself sat
committed, because it predated the rule. Adding a pattern is not the same as
removing the file; `git rm --cached` is. Worth checking whenever an ignore
rule is added in response to something already in the tree.

**A rate is only followable if the model can see the denominator (17 Sep).**
"An emoji in two messages out of five" is not actionable on its own: each turn
is composed independently and the model has no counter. What it does have is
the conversation buffer, so the rule is phrased as *look at your own last
reply; if it carried one, this one almost certainly should not*. Any future
frequency or quota rule needs the same treatment — convert the ratio into a
question the model can answer from what is in front of it.

**When a ban keeps losing, check what the same fence REQUIRES (17 Sep).** Four
passes banned אני מבין ש and it opened most replies anyway, because the same
paragraph demanded a warm word before the question and that was the cheapest
phrase satisfying it. A prohibition that fights a requirement in its own
prompt loses, every time, however precisely it is worded. The fix is to change
the requirement so the cheap option no longer qualifies: ask for a SHORT
acknowledgement and ban the restatement after it, not the word itself.
Parroting 4 of 5 to 2 of 5 on the same probes.

**Ban the category, not the instances (17 Sep).** Three wrong emoji were named
and the model found a fourth; the blacklist would have grown forever. Stating
the closed set it MAY use — a face or a hand, never an object — held first
time on five probes picked to tempt it. When a prohibition has to be repeated
with new examples, the rule is at the wrong altitude: say what the allowed set
is instead.

**A probe that reads the model's node does not prove anyone received anything
(17 Sep).** For four hours `probe_whatsapp.py` printed correct replies and
`sent 5, captured 5` while every one died at Send with a syntax error. It
reads the AGENT node, and it was built to ignore Send because invented
conversation ids legitimately 404 — so the failure that matters looked exactly
like the one that never does. **Wherever a check tolerates an expected
failure, make it prove the failure is that one.**

**A name with an apostrophe is executable text (17 Sep).** הומי'ז sits
inside single-quoted JS literals in the live workflow and single-quoted Python
literals in the patchers, and a bare `'` closes both. It broke the repo
scripts first, was fixed there, and then took the bot off the air because
nobody asked where else the name lived inside quoted code. Before renaming
anything INTO a quote character, list the copies that are CODE, not prose.

**A list is not variety (17 Sep).** Given 🙂 😊 🙏 👍 💪 the model used 😊 and
nothing else, 10 replies in 12, and asking for variety by name changed
nothing. A model handed a list picks its favourite and repeats it, which is a
template it wrote for itself. Variety in wording is achievable because each
reply is composed fresh; variety in a SYMBOL is not, because there is nothing
to compose. If it genuinely matters, it has to be done outside the model — and
that is the templating this owner has ruled out, so the honest answer is to
say it cannot be had rather than to keep writing clauses.

**Saying how many is not saying which (17 Sep).** Told to use one or two
emoji, the model illustrated the subject — a cockroach for pest control, a
bulb for a light — which is a machine captioning its own last noun. People
send emoji about the moment and the person, not about the topic. Any rule
about quantity or placement needs the KIND named beside it, with the wrong
kind spelled out; the abstraction alone gets read as a licence.

**The emergency turn is where the model fights hardest, and prompt text keeps
losing (17 Sep).** Reassure, promise help, look concerned: three instincts the
fence forbids and the model reaches for anyway, on the one turn where being
wrong matters most. Measured, not felt — emoji on a fire 1 run in 3 after
being told twice, and `הם בדרך` live despite a clause naming that exact
phrase. Treat the emergency path as needing enforcement in the workflow rather
than instruction in the fence; `Hand over instead` already rewrites replies
before they are sent and is where such a pass belongs.

**Replace a rule the owner is changing, never add beside it (17 Sep).** The
emoji ask reversed a 14 Sep decision. Both wordings live at once means the
model picks the stricter and the new instruction silently does nothing — the
same shape as the epoch-31 collision the same day. Find the old clause first.

**A name is not a string, it is every copy of a string (17 Sep).** The company
name lived in the prompt, the fixed greeting, the model's own conversation
history, and two JavaScript guards that match it by exact text. Renaming the
prompt alone left the guard hunting a sentence that no longer exists — a
protection that still reads as present in the code and has silently stopped
firing. Before renaming anything user-facing, grep the LIVE workflow, not just
the repo, and ask which copies are compared rather than displayed. Those are
the ones that fail quietly.

**The client's own spelling wins, and it is worth counting (17 Sep).** We used
הומיז from the first prompt; their site says הומי'ז 188 times against 13. The
scraped pages in `docs/knowledge/site/` settle this kind of question in one
command, and did.

**A rule you write for the model gets read out to the resident (17 Sep).**
Epoch 34 spelled out when a fault is the resident's and when it is the
building's, and the bot answered a dead light with a paragraph of policy
explaining both branches. The instruction was followed perfectly and the
conversation was ruined. Any rule that exists so the bot can DECIDE something
must say it is for the bot and not for the resident, and should be paired with
what to say or ask instead. Best form found: name the single question that
separates the two cases (only you, or the neighbours too) and let the answer
decide. Same failure as the debt prompt on 7 Aug, and the reason tool results
return facts rather than sentences.

**Ask, do not classify aloud (17 Sep).** Where a bot needs one fact to route
something, the shortest human turn is the question that gets that fact, not an
explanation of why it is being asked. The owner put it better than the fence
did: *"might as well ask does the electricity outage happen to your apartment
or everyone else"*. Details like the address come after the routing is known,
never before.

**A guardrail the client agreed to does not live in prompt text (16 Sep).**
Five prompt passes in one day, each verified, each landing at "mostly works":
the tap at 4-in-5, the police refusal at 0-in-3 for a crime, and the private-
flat rule opening a real ticket 2 runs in 3. Mostly is fine for tone and fatal
for a promise made to the client. Anything Yariv signed off on belongs where
the refusals already live — server-side in the Edge Function, the shape
`log_call_outcome`'s enum already uses: checked, not trusted from the model.
The prompt then says the same thing for the model's benefit, and the server is
what makes it true.

**Grounding covers what the bot OFFERS, not only what it KNOWS (16 Sep).**
Epoch 29 stopped it inventing facts. It then invented a CAPABILITY — offered
to recommend an electrician, and withdrew it one turn later when asked to. An
offer is a promise to a resident, so the rule is the same rule: offers are
limited to what the tools actually do, and taking one back is worse than never
making it. Both halves live in the same paragraph on purpose.

**An example list will beat the principle it illustrates (16 Sep).** The desk
paragraph says plainly that what is inside the flat is the resident's, then
illustrates with a sink, a tap, an appliance and paintwork — and lists
`תאורה` among the common-area faults that get a ticket. A light inside a flat
matched the list rather than the principle. When a rule is stated AND
illustrated, the illustration is what gets applied; make the examples say what
decides (here: where it is, not what kind of fault it is).

**A rule written inside another rule's sentence inherits its scope
(16 Sep).** The no-advice guardrail lived immediately after `מישהו בסכנה:`
and the model read it as the danger case's rule, so a burglary — already
happened, nobody in danger — never triggered it, and four of five replies
sent the resident to the police. Placement is scope. A rule that must hold
everywhere says so in its own sentence.

**Some instructions lose to the model's safety prior, and no wording wins
(16 Sep).** Told plainly and by name not to refer anyone to the police, the
bot still does it for a crime, 3 of 3, while obeying perfectly for a
scratched car. The refusal is about crime specifically. When two passes of
prompt text do not move a behaviour, stop writing text: say so, measure it,
and put it to the owner as a decision rather than spending epochs.

**Three samples cannot close a variance fault (16 Sep).** The משהו אחר tap
was fixed on 15 Sep and verified 3/3 the same evening; cold-probed the next
day it was bad 2 of 3. Nothing regressed — the behaviour was never better
than about one in three, and three clean samples were luck written down as
proof. Anything that is model judgement rather than code needs five at
minimum before it is called fixed, and the number belongs in the note beside
the claim. `probe_whatsapp.py` takes as many phrases as you pass it.

**A banned sentence is a banned SHAPE, or the model pays you in paraphrase
(16 Sep).** The greeting paragraph forbade writing the system's opening line;
the model wrote `במה אוכל לעזור לכם` against its `במה אפשר לעזור` and was
compliant by the letter. Same finding as the 1 Sep two-pass. When a rule
names a form, name what the form DOES, list the near-misses, and prescribe
the replacement — forbidding alone leaves the model to pick the substitute.

**The two bots reach the tool layer by DIFFERENT roads, and a tool added to
one is not added to the other (16 Sep).** The WhatsApp tool nodes post to
the Edge Function directly (`SUPABASE_URL/functions/v1/debt-tools`); the
voice agents post to the **n8n** `homies-debt-tools` webhook, whose Code
node in `scripts/n8n_deploy.py` switches on the tool name and answers Vapi
immediately, forwarding to the Edge Function only for the names in `READS`.
So a new tool needs a handler in `index.ts` **and** a case in that switch
**and** a line in `READS` if it returns data. Miss the n8n half and the
symptom is invisible from the chat bot, which works perfectly, while the
voice agent gets `unknown tool` mid-call. This has now happened twice, to
`get_request_status`/`get_balance` on 19 Aug and to `get_service_info` on
16 Sep. `check_tools.py` posts through the n8n webhook precisely so it sees
the road the voice agents take; a green chat probe never will.

**A rule against inventing a number has to name the hedge (16 Sep).** Told
not to state a frequency it was not given, a model gives an approximate one
instead — *בערך*, *בדרך כלל*, *בממוצע* — which is the same false fact with
deniability attached. Both prompts name the hedge and refuse it beside the
number, and the probe that proves it pushes for the approximation on purpose
(`prompt_probe.py --scenario invent`). The second half of that probe matters
as much: one turn the catalogue DOES answer, so a pass cannot be earned by
an agent that has simply gone silent.

**Knowledge the bots need reaches them as a TOOL, not as prompt text
(16 Sep).** `get_service_info` answers what Homies does and how a service
works, out of `SERVICES` in the Edge Function. Both agents are open by owner
decision, so a catalogue in either fence is a rulebook under another name, and
it would be re-read on every turn to serve a minority of them. Two rules
travel with it. **The tool returns facts, never a sentence to read out** — a
tool that hands a model finished prose gets it recited, the player-piano
failure the debt prompt was cut in half over on 7 Aug. And **`found: false` is
a real answer**: the agents already know to say they do not know and offer the
office, so anything we are unsure of is better left out of the catalogue than
guessed into it. Left out on purpose: opening hours (unresolved, and the
agents already state them), prices (quoted per building — that is
`notify_team` reason `quote`), and every marketing claim.

**A question that names no one service gets Homies in general on WhatsApp
(26 Nov, PR #30).** "What is Homies, what do you do?" matched no topic, and
found:false sent a tenant to the office for the most basic question there is.
On WhatsApp an unmatched question now gets `OVERVIEW`: the company in Homies'
own words, the service names from `SERVICES`, and the areas. The phone line
gets it too since PR #32 (the incoming agent, by its id). found:false is still
the answer for a probe with no assistant id and for anything specific the
catalogue lacks.

**Hebrew matching needs the definite article dropped and short words bounded
(16 Sep).** Hebrew puts ה INSIDE a phrase — אב בית is said אב הבית — so a
dictionary-form keyword matches nothing; and a two-letter word like אש is a
substring of אשפה, so it matches everything. Both rules live in `index.ts` and
are re-implemented in `scripts/check_knowledge.py`, which is what caught them.
Any future Hebrew keyword matching here starts from those two, and from the
same insight in `scripts/voice_guard.py`.

**The website is reference, and the client's own facts outrank it (16 Sep).**
`homies-management.co.il` is scraped into `docs/knowledge/services.md` with
the raw pages beside it. Two rules travel with it. First, **marketing copy is
not fact**: the site sells, its numbers contradict each other (5, 10 and 15
years in business), and *מענה 24/7* is a sales promise, not an SLA a bot may
repeat. Where the site and the client's 16 Aug facts disagree, the facts win
until he says otherwise — and they do disagree about Friday. Second,
**scraped content does not enter a prompt by default**: the inbound agent is
open by owner decision, so a service catalogue inside its fence is a rulebook
under another name. Getting this knowledge to the bots is a design decision
(a retrieval tool, a facts row, or nothing), not an edit.

**An emergency is the ticket and the team, and nothing else (16 Sep, owner,
after the client's review).** No national numbers, no safety instructions,
not what to do and not what not to do, even when asked directly what to do
now: what the bot has to give is what it did and that the team knows. Why
the direct question is named: the first pass forbade instructions and the
model still answered "מה אני עושה עכשיו?" with a don't-list and "the team is
on its way". **9 Nov, the client: after office hours an urgent call also gets Homies' own emergency
line (the standing decisions at the top).** The cost, stated: a resident in danger hears no number from
us. The client asked for exactly this.

**A fault inside the resident's own flat is theirs (16 Sep, owner).** Common
property and the building's systems are tickets; the resident's fixtures
(a blocked sink, a tap, an appliance, painting) are said to be theirs,
kindly, with no ticket and an offer to help with something else; a fault of
unclear origin (a leak from above, water in a wall) is the building's to
check, so a ticket. Doubt goes to a ticket, never to a guess. **Superseded for water on 9 Nov by the
client** (Yariv's review, 3.2): a leak in the flat needs the tenant's own professional first, unless it
is known to come from the common property (the standing decisions at the top).

**Voice verifies the building like chat does (16 Sep).** The webhook's gate
is "the building came from the caller's words" (`!dialled(ctx)`), not the
channel; the tool result carries the reason and the inbound text says what
to do with each, with one re-ask for a street the transcriber may have
misheard before "Homies does not manage that building". A harness context
with no `resident_id` is undialled, so its building must be a managed
Hebrew address.

**Both voice agents are open now (16 Sep).** The debt agent's 54k rulebook
was the latency (4.4–7.4 s gaps, $1.51 of model per call); its fence is the
inbound shape plus the one thing without judgement (no money before the
name check) and "log the outcome once, then the closing line". Plural
address on both, the chatbot's anti-echo line on both. The opening line is
the owner's to hear before it ships. A session tempted to add a rule to
either voice fence is contradicting an owner decision and must ask first.

**Wanting to pay is a ticket AND a note (15 Sep, owner).** The 14 Sep rule
below had two outcomes past a fault; it has three now: a fault is a row; a
resident who wants to pay, asks how to pay or asks for an arrangement is a
row (type `payment`, migration 031) and the collections note; everything
else only a person can finish is a note. Why a row: nobody is dispatched
from a note and nothing searches one; the queue staff work from is the
tickets (the `request_standing_order` argument of 18 Aug). Why not for
disputes and documents: the owner chose the narrow shape. The mechanics
live in the tool texts; the prompts carry one sentence each. Learned on the
way: a tool's identity rule (`get_balance`: full name + phone) bleeds into
a neighbouring tool on the same subject unless the neighbour says what it
needs and whose rule the other one is.

**A team note is not a transfer: nobody is connected, the caller stays with
the agent, and "the team knows" is true only because the tool ran first — on
voice as on WhatsApp since 14 Sep.** Three outcomes now, not two: a fault is
a row; a matter only a person can finish (paying, a disputed bill, moving, a
contract, a quote, a request for a person) is a note the team reads in
Chatwoot; there is no third. The note exists because a row nobody is
dispatched from is the wrong record for a payment or a contract, and a
phone number read out is the dead end the owner asked to remove. On voice
the note lands on a conversation that exists only for it (the Voice inbox):
a rep phones the resident and resolves; nothing typed there reaches the
caller, and the note says so.

**And a moment's confusion is not a failed call.** One unclear turn used to end
calls; someone who has been talking to you has not become a foreign-language
speaker. **Any rule that fires on a single bad turn will fire on an ordinary
one** — real phone calls are full of "sorry?".

**Probe transcripts get committed, not summarised. 1 Sep.** A claim about how an
agent behaves is worth what its evidence is worth, and prose in a worklog cannot
be re-read for something it did not think to mention. `prompt_chat.py` writes
both languages to `docs/assistant/transcripts/` on exit; those files go in with
the change they justify. They are cheap, they are the only record of behaviour
that predates a fix, and a later session can diff against them.

**Write required lines as standalone sentences, never inside a clause. 1 Sep,
after three failures in a row.** Two things the agent had to convey were written
as `שהקו הזה עברי, ושנציג יחזור אליהם` — a grammatical list — and it said the
list, fragment `ש` and all. **Adding "phrase this as a full sentence" changed
nothing**, because the literal text outranks an instruction about the text.
**Anything the agent must say has to appear in the prompt exactly as a person
would say it**, or not appear at all. And a numbered list of what a turn must
contain silently becomes the *whole* turn: the closing phrase dropped off three
of three until it was made item three.

**A sentence the prompt does not supply is a sentence the model will invent, and
freeing the phrasing raises the stakes on every one of them. 1 Sep.** The
non-Hebrew hand-off had no words attached — only "say a rep will get back" — and
came out as `אני לא מבין עברית`, said by an agent speaking Hebrew. **Audit for
places that name an action but no content, especially anything said to someone
who cannot correct you** — a caller who does not share your language, or is
frightened, or is about to hang up.

**And the text harness is blind below the model. 1 Sep.** `prompt_chat.py` reads
English fine and answers in Hebrew, so it cannot reproduce what happens when
English audio meets `deepgram nova-3` on Hebrew. **Transcription, endpointing,
pace, pronunciation and interruption are invisible to every test in this repo.**
The owner's real calls have found four defects the probes could not, and that
ratio is a property of the tooling, not of luck.

**An indented example is an instruction to say the line inside it. Decided
31 Aug.** No disclaimer above it changes that — WhatsApp proved it there first
(*"saying 'not a fixed formula' next to a complete sentence does not stop the
sentence being sent"*) and the voice prompt reproduced it. **To stop a sentence
being said, delete the sentence; to keep a behaviour, state it as required
content and let the words be free** — `זה תוכן ולא נוסח`. **Negative examples are
free** and should stay: a banned wrong sentence has no right line beside it to
copy, so it costs nothing in variety.

**And openness is paid for in safety, on this agent, every time.** Freeing the
phrasing on 31 Aug immediately produced a misgendered caller (`איפה את גרה`) and
silently stopped `transfer_to_human` firing on a trapped person, while a
templated agent had done both correctly for weeks. **The fixed phrasings were
holding the rules.** Neither was recoverable by adding a ban: what worked was
removing the need for the risky construction at all — asking where the *fault*
is rather than where *they* live has no second-person verb to get wrong. **Prefer
a structural fix that makes the error unsayable over a rule that forbids it.**

**Measure a proposed prompt, do not argue with it. Decided 31 Aug.** A rewrite
arrived with a confident diagnosis — constraint overload, the model freezing —
and `prompt_chat.py --file` settled it in ten minutes and about thirty cents: it
failed both emergency cases, one of them reproducing the exact complaint that
started the work. **The claim was plausible and the evidence was cheap**, which
is the whole argument for owning an instrument.

What it showed is worth more than the verdict. The candidate stated the
tool-first rule in *clearer* prose than ours, with none of the surrounding
constraints, and still did not fire. **Prompt length and negative phrasing were
not the variable.** The behaviour comes from the worked example and from saying
that a hedged report counts; strip those and a shorter, friendlier, better-organised
prompt does the wrong thing on a gas leak.

**Never add a worked example to a section that already has one — change the one
that is there. Learned 31 Aug, the hard way.** Four separate failures in one
session came from examples competing: an emergency section ended up carrying
three, and the model produced the nearest two spliced together, dropping the
emergency phone number that lived only in the furthest. Each attempted fix added
another example and made it worse. Collapsing them to one complete example fixed
it and left the section shorter than before. **Count the examples in a section
before writing a rule for it.**

**And a hedge defeats a trigger list.** *"I think there is a gas leak"* produced
no written request while *"I am stuck in the lift"* was handled perfectly, from
the same list, in the same run. A list of emergencies reads as a list of
confirmed facts unless it says otherwise. Any classifier written as a list of
nouns needs a line saying that a suspicion counts.

**A rule lands where the example lands. Learned 31 Aug.** An anti-parroting rule
written as a paragraph after the politeness list changed the output by nothing at
all — the echo came back word for word. Moved directly under the worked example
that produces the behaviour, and written in that example's own `לא:` / `אלא:`
shape, it took immediately. **The model copies the nearest example, not the
furthest rule**, so a rule that contradicts an example must be placed against that
example or it loses. The same session showed the other half: a care rule in its
own section never reached the emergency path, because that section carries its own
complete procedure and a caller in a lift is handled entirely inside it. **A
cross-cutting rule has to be repeated inside every branch that has its own
procedure**, or it governs only the calls that fall through to the default.

**A guard that cannot be satisfied is not a guard, it is a wall, and the model
works around walls. Decided 31 Aug.** `check_briefing_logged.sh` spent four
turns blocking a session that had already committed its briefing files, because
it reads the uncommitted set and committing is what empties it — and the only
uncommitted work belonged to a second session sharing the checkout, so the sole
way to clear the block was to commit somebody else's unfinished work. The cost
of a guard being too lax is one late reminder. The cost of it being
unsatisfiable is that the next session learns to route around it, and then it
protects nothing. **Every blocking check needs an escape that a compliant
session can actually reach**, and "the last commit already did it" is usually
that escape.

**And a check that assumes it is the only writer will eventually be wrong.**
Two sessions in one checkout is now normal here, so anything fingerprinting the
working tree is fingerprinting other people's typing too.

**Probe a large prompt change before pushing it. Decided 30 Aug, after it paid
for itself the first time it was used.** `scripts/prompt_probe.py` costs cents —
about $0.22 for a three-scenario before/after pair — and caught three
regressions in the refactor that all three static checks passed clean. Static
checks prove the prompt still extracts, still contains its facts and still
survives the voice filter. **None of them can tell you the agent stopped
confirming the address.** **And a probe is only as good as what it prints:
`prompt_probe.py` shows tool NAMES, so a hand-off that goes out with an empty
`description` is invisible to it. `scripts/prompt_chat.py` prints the arguments,
and found exactly that on 31 Aug.** Money-spending still needs the owner's word each time;
the recommendation is to ask for it on anything over about 20% of the prompt.

**And a probe is only as good as what it prints. Learned 31 Aug.** The 30 Aug
patches for those three regressions shipped unprobed, and all three were still
broken; the first run of `scripts/prompt_chat.py` found them in four turns for
three cents. Two of the five failures that session — a hand-off carrying an
empty `description`, and `open_request` arguments — are invisible to
`prompt_probe.py`, which prints tool *names* and not their arguments. A ticket
opened against the wrong apartment is the worst outcome in this system and it
lives entirely in a field the older instrument does not show. That is why
`prompt_chat.py` duplicates `turn()` instead of calling it.

**The translation step in `prompt_chat.py` is a second thing that can be
wrong, and it is kept visible for that reason.** Typing `Herzl 14` once produced
Hebrew meaning *"the building on Herzl Street 14, there is a problem that needs
handling"*, and the agent answered a complaint the caller never made. The Hebrew
is printed before it is sent so the two can be told apart. Its back-translation
is likewise instructed to preserve register: a translator left alone renders
anything as courteous English, and courtesy invented in translation gets
credited to the agent by the one reader who cannot check.

**A rule stated as an abstraction fails where a wrong-answer-beside-the-right-one
succeeds.** Both regressions I was most confident about were abstractions I had
written to replace a concrete pairing. *"The tool returns a number in three
parts, say the middle"* produced an agent that read all three; the old
`כן: … / לא: …` pair did not. This does not contradict the rule above it —
worked *examples of a question* leak into unrelated questions and must go; a
worked example of a **format** is the only thing that reliably pins a format.
The distinction is whether the example is something to imitate or something to
match.

**And "write it and move on" is heard as permission to skip.** Any instruction
to be faster needs the thing it must not drop named in the same breath, or the
model drops the most skippable-looking step — which was the address
confirmation, the one turn standing between a technician and a stranger's door.


**A prompt is not its own changelog. Decided 30 Aug, and it is rule 5 with
teeth.** The inbound prompt had grown twenty-five paragraphs that state a rule
and then narrate the call that produced it. That reads as institutional memory
and behaves as a script: a model given a record of past mistakes writes
carefully, in the shape of the record. `vapi_sync.py` ships only the
four-backtick fence, so the narratives moved *below* it and lost nothing. **When
a rule needs its story to be followed, write the rule better — do not put the
story back.**

**Worked examples are a liability in a prompt that must generalise.** The prompt
listed *"מה היה בתיק?"* as a follow-up example and the agent asked *"מה היה
בנזילה?"* — not Hebrew, and four times out of four on 26 Aug. It was reaching
for the nearest-shaped sentence rather than deriving a question from the fault
in front of it. Name the *kind* of thing to ask and let it compose.

**A line stays verbatim only when something mechanical depends on the exact
characters.** In the inbound prompt that is three: the closing sentence, because
`endCallPhrases` matches on it and `endCallFunctionEnabled` is false, so the
words *are* the hang-up; the emergency-services numbers; and the tool waiting
lines, which live in config rather than in the model. Everything else is content
the agent phrases itself.

### The facts about Homies live in one file

`docs/knowledge/homies.md` is the master for the thirteen facts both channels
state — hours, contacts, what the ועד fee covers, payment, response times, the
common-versus-private property line. **Edit there first, then the two prompts,
then run `python scripts/facts_check.py`,** which fails when they drift.

The copies are deliberate and cannot be collapsed: the WhatsApp bot ships
through n8n and the voice agent through `vapi_sync.py`, and they do not want the
same characters. `077-6687949` is correct in a chat window a resident copies
from and is the exact input that broke the voice on 30 Aug. Seven of the
thirteen therefore carry a written and a spoken rendering; six are ordinary
Hebrew and carry one.

**Policy may be stated; a promise may not.** This is the line that lets the
agent answer at all. *"תקלות חירום עד ארבע שעות, השאר עד שלושה ימי עסקים"* is
the standard and is sayable. *"יטפלו בזה עד מחר"* is a commitment somebody else
has to keep, and a question about a specific request is answered from
`get_request_status` and nowhere else.

**Vapi's built-in knowledge base is not used, and the trigger for changing that
is a corpus rather than a preference.** It exists — hosted v2, custom, and the
legacy model field — and for thirteen facts it buys nothing: it is a round trip,
Hebrew retrieval is unmeasured and fails quietly as *"אין לי את הפרט הזה"* about
a fact we hold, a Vapi-hosted base cannot serve the WhatsApp bot, and the four
rules governing the facts stay in the prompt regardless. Revisit when there are
contracts, house rules or per-building documents.

**The configuration table in `demo-inbound.md` is a reading of the code and goes
stale silently.** Three rows were wrong on 30 Aug — the transcriber by eighteen
days, the recording flag, and the tool count. A document cannot fail a test.
Read the dry run against the code, not against the table.


`docs/features/10-debt-followup/prompt.md` and `docs/assistant/demo-inbound.md`
are the source of truth. The prompt file's own "rules for editing this file"
section governs, and the short version is:

1. **Describe what to convey. Do not write the Hebrew.** The model composes
   better Hebrew than we do, and a scripted turn is a turn it cannot adapt.
2. **A line is fixed only if it has to be** — Vapi speaks it literally, it
   carries legal weight, or a test proved the model does worse unscripted.
3. **Constrain substance, not sentences.**
4. **Say what to do, not only what to avoid.**
5. **Adding a paragraph has a cost.** The 7 Aug failures were "the model did
   not find the rule", and that gets likelier as the file grows. Every turn
   re-sends the whole prompt, so length is also money.

**Pushing a prompt: check what a sync would strip before running it.** This
used to say never run `vapi_sync.py` blind, because the live assistants carried
tools the script did not know about. `INTAKE_TOOLS` gained
`get_request_status` and `get_balance` on 19 Aug, and the 26 Aug Hebrew push
went through `vapi_sync.py inbound --apply` with all six tools intact and
verified afterwards. The rule behind it stands: read the dry run's tool list
against the live assistant's before applying, and if the script knows fewer,
push prompt-only instead: GET the assistant, swap
`model.messages[system].content`, PATCH the **whole** `model` object back.
Either way, verify the tools survived.

**And never build `model.tools` from `vapi_tools.py` either.** Found 18 Aug: every
live tool carries a `server` block — the webhook URL and the shared secret — that
the repo definitions do not have. Replacing the list would have stripped all seven
on the debt agent, and nothing would report it: the agent still talks, every tool
call goes nowhere, and the resident is told a request was opened. To change a tool
description, edit the **fetched** object in place and PATCH the whole `model`.
Check `sum(1 for t in tools if t["server"]["url"])` before and after.

**A guard must key on the claim, not the artifact.** The phantom-ticket
guard fired on the SHAPE of a reference, and every honest status reply quotes
one — so the guard replaced correct answers with rescue tickets for three
days before anyone saw it. The claim it exists to catch is "I opened a
ticket"; the artifact is the number. Any backstop written against a pattern
that legitimate output also produces will eat legitimate output, and it will
do it silently, because the backstop's own success looks like the system
working. Key the trigger on the act being claimed, and keep a probe in the
suite that runs the GOOD case through the guard.

**A duplicate is a merge, not a discard.** The 30-minute ticket guard was
designed so one leak gets one van, and for months its answer to a second
report was to hand back the old reference and drop everything else in the
message. That is half a design: deciding two reports are one event without
deciding where the second report's NEW FACTS go. A resident who elaborated
twenty minutes later left no trace (27 Aug, the elevator ticket), so now the
duplicate path appends what is new and skips what is already held. The rule
generalizes: any dedup that survives a row must route the loser's information
into the winner, or the system trains people that elaborating is pointless.

**Enforcement must count already-enforced as success.** The plain-deploy step
that deletes the OXS key aborted on 404 once the key was already gone — and
took the entire function deploy down with it, silently, from the second run
onward. A guard that fails when the state it wants already holds is a guard
that breaks the pipeline it protects. Idempotence first, then loudness.

**Distilling a new "skill" document into a prompt means rejecting most of
it.** Anything conflicting with an earned rule loses: latency-masking fillers
lose to the silent-tool rule, de-escalation-to-keep-working loses to
hot-is-a-floor, endpointing config is not prompt text.

---

## How to work

**Log every task into `docs/WORKLOG.md` as it happens**, newest first, with
the reasoning — including what was rejected and why. That file is where a
decision gets traced back to the conversation that produced it.

**Then update `HANDOVER.md`.** Present tense only, rewritten not appended.

**Verify before claiming.** Query the database, call the endpoint, read the
file. Several times this project has been saved by checking rather than
inferring: the nine "debts" that were paid months ago, the 79% of arrears that
was buildings joining mid-year, the real phone number sitting in a docstring
about to be pushed public. When evidence contradicts the plan, say so and stop
rather than proceeding.

**Before deleting or overwriting real data, look at what is there.** Carry
what matters across a purge rather than assuming it can be rebuilt.

**Destructive database changes go through the migration ledger, not raw
REST.** Migration 027 (the 27 Aug test-ticket purge) set the pattern: survey
row-by-row first, write the delete as a numbered migration whose comment says
what the populations were and why one goes, apply via `supabase_migrate.py`.
The repo then carries a permanent, reviewable record of every destructive op
— which is also what makes such an op approvable at all. Same date, same
principle: `requests` is real-data-only now (`opened_via <> 'oxs'` means a
real resident or a new test), and test rows are cleaned up when a test round
ends rather than left to fossilize.

**The ledger stops at 038 (found 4 Dec).** Migrations 039 and 041-045 were
applied by hand, each read back, and `schema_migrations` never recorded them.
The dry run lists all six as PENDING, so `supabase_migrate.py --apply` would
re-run them. Apply a new migration on its own, in one transaction, until the
ledger is caught up.

**Use the n8n skills before building any workflow**; never work from recall.
Workflows must be readable — no overlapping nodes, real names, sticky notes,
enforced by `scripts/n8n_layout.py`.

**A fact about Homies now lives in three files and deploys twice.**
`docs/reference/homies-faq.txt` is the source and **nothing reads it**. It is
the client's own written answers of 18 Aug 2026 (12 answers to our 13
questions); what the committee fee includes and excludes is answers 6 and 7.
The website has no such list. The answers are written into the chatbot prompt
(`מידע על הומיז`) and the debt
prompt (`WHAT YOU ACTUALLY KNOW ABOUT HOMIES`). Changing one changes nothing a
resident hears. Edit all three, then `n8n_whatsapp.py --apply` **and** the
prompt-only PATCH plus `vapi_en.py debt --update`. **Until the fold (since 29
Oct), `n8n_whatsapp.py --apply` refuses**: a chatbot fact changes the way
`n8n_whatsapp_ionly.py` shipped, as an exact-anchor edit of the live prompt
through `check_whatsapp_rules.py`, with prompt.md and the epoch moved with it. This is worse than it was and
is known: the alternative was a retrieval hop in front of every answer, and the
failure being fixed was a bot inventing what the fee covers — which never
triggers a lookup, because it does not know it does not know.

**Specs go in `docs/specs/`**, two files per feature in
`docs/features/NN-name/` (`feature.md` = what and acceptance, `context.md` =
why and rejected alternatives).

---

## How the user wants to be answered

- **Answer only what was asked.** One component asked, one component answered.
  No adjacent blockers volunteered.
- **"What have we done today"** gets flat bullets, past-tense verb first, one
  clause each, no explanation, no em dashes, `Will …` items last.
- Short answers to short questions. The user often asks by voice, so
  transcripts arrive garbled — read through the transcription rather than
  answering the literal words.
- Give an openable link when handing over a deliverable. A repo path alone is
  not a deliverable.
- **A message or update for Yariv is a Hebrew WhatsApp text (18 Oct, from the
  owner's own sent update).** It opens "עדכון קצר לגבי ההתקדמות:", has one
  plain paragraph per topic starting "לגבי …,", and closes "תודה!". What a part
  does goes as short "- " lines of a few plain words each (the owner: "the
  list of things it do", then "in simple terms" and "less technical": no
  server, Meta or n8n). No
  bold, no artifact. Give it in a code block, ready to paste.

---

## The scripts

| Script | What it does |
|---|---|
| `oxs_api_import.py` | Residents from the OXS API into Supabase, real phones |
| `oxs_debt_sync.py` | Reconciles `charges` against what OXS lists as owed |
| `oxs_arrears.py` | Computes real arrears from payment records (the useful one) |
| `import_arrears.py` | Applies the onboarding correction, writes the charges |
| `oxs_purge_synthetic.py` | Removes synthetic-phone rows before a re-import |
| `oxs_probe.py` | Probes the OXS API surface |
| `vapi_sync.py` | Full assistant sync — read the warning above first |
| `vapi_tools.py` | Tool definitions; `INTAKE_TOOLS` is behind the live assistant |
| `vapi_en.py` | The English twins. `--dry` is the health check; a refusal means the table is stale |
| `vapi_export.py` | Redacted snapshot of the whole account. `--check` before committing |
| `vapi_transfer.py` | `--balance` first. Then `--apply` to move, `--mirror` to keep a spare in step, `--promote` to make that spare live |
| `n8n_deploy.py`, `n8n_layout.py` | Workflow deploy and layout enforcement |

**When a provider hides the metric, probe the capability.** Cartesia
publishes no balance anywhere an API key can reach, and "dashboard only" was
the wrong answer to "is there credit left" — the cheapest real call answers
it: a two-word synthesis returns 200 while the account can pay and 402 when
it cannot, which is how the credit outage was diagnosed in the first place.
Prefer the smallest genuine operation over a status page; it tests the thing
that will actually run.

**Send a plain non-browser User-Agent to every provider API, or set none.**
Two providers now refuse Python's default: the Supabase Management API
("Forbidden use of secret API key in browser") and Vapi, which answers 403
`error code: 1010` — a Cloudflare browser-signature block, not an auth
failure, and it reads exactly like a dead key. `User-Agent: curl/8.5.0`
clears both. Before concluding a key is revoked, retry with that header; a
wrongly reported dead key sends somebody rotating credentials that work.

Long sweeps: run with `python -u` so progress is visible, and in the
background. OXS rate limits are **60 requests/minute per key**, and a
per-building payments call can return ~10,000 records — a full sweep is half
an hour, not five minutes.

**Read the record before inferring by elimination (22 Sep).** Asked which
OpenRouter key the WhatsApp bot runs on, I subtracted balances and told the
owner the bot was on none of the `.env` keys and cost "a few dollars".
HANDOVER's credentials table had said since 12 Aug that the n8n credential
holds `OPENROUTER_API_KEY` -- the key with $90 on it. n8n will not reveal a
credential's secret, which is exactly why the table exists; an inference
that contradicts a written record is the one to distrust.

**A fix to one caller of a shared tool is owed to every caller (22 Sep).**
The building matcher serves chat and voice through two tool definitions.
On 18 Sep a chat replay sent "Herzl 112", got street_unknown, and the chat
gloss learned to say the street in Hebrew. Four days later the owner's
voice call did the identical thing and failed the identical way, because
`vapi_tools.py` still said "as the caller gave it". When a tool's gloss
changes for one channel, grep the other channel's definition the same day
-- the matcher did not change, the callers did, and only one of them was
told. Same afternoon, same shape, one level up: the chat prompt's "the
rule is for you, not for him" clause of 16 Sep had made the private/common
rule usable, and the voice prompt had the rule without the clause. A rule
ported without its usage clause is recited to the caller.

**One string in three places, and the title is the key (23 Sep).** Chatwoot
throws a button's id away and forwards only its TEXT, so a menu row's title is
the routing key, and it lives in three live places: `Sort`'s `MENU.items`,
`Sort`'s `TAP_KIND`, and the `Send` row the handset draws. Move two of the three
and nothing errors — the resident sees one label while the router waits for
another, and the tap matches nothing. What caught it was another patcher
refusing on an assertion it holds about a region it does not own. That refusal
is not noise to route around; it is the only alarm this class of bug has.

**Only the first word of the opener moves (23 Sep).** The greeting follows the
clock now, so the sentence is no longer one literal. Everything from the wave
on — `👋 כאן מיכאל מהומי'ז. במה אפשר לעזור?` — is the invariant tail, and every
guard anchors on that: `Send`'s echo test, `check_greeting()`, the prompt's
ownership clause, `greet.py`. When a piece of fixed text has to start varying,
find the part that cannot vary and move every anchor onto it in the same
commit; the alternative is a guard that reads as present and protects nothing.

**Who is speaking is the model's line, not the system's (23 Sep).** The
opener greets and asks and introduces nobody; the name arrives in the model's
own first reply, and again on a לדבר עם נציג tap. It was tempting to make the
tap send a canned introduction — that is exactly the thing the 1 Sep rule
forbids, and a second piece of fixed text would have been a worse bot for a
smaller change. A clause in the prompt does the same job and varies by itself.

**The opener names the company, still not the person (owner, 8 Oct).** After
the 7 Oct test page the owner wanted the menu "more like homies", then "much
more simpler", and picked `בוקר טוב 👋 כאן הומי'ז. במה אפשר לעזור?`.
- **The invariant tail** is now `👋 כאן הומי'ז. במה אפשר לעזור?` (`GREETING_TAIL`). Michael's name still comes from the model after a tap.
- **Send knows both tails, old and new**, in `afterMenu` and in the echo clause. A chat whose last menu went out before the change must still read as "right after the menu". Drop the old tail only when no live chat can still hold it.
- **Carrier:** `n8n_whatsapp_menuline.py`, epoch 78. LIVE 8 Oct 09:02 UTC.
- **A lesson from the idle check:** an anchor can sit inside a neighbour's longer line. `t.indexOf(...)` matched inside `lastOut.indexOf(...)`, and manners refused. Read an `_OLD` anchor against the whole would-be body, not just the spot it is meant for.

**The bot is the representative, and that is the whole handover story (23 Sep).**
The third row reads `לדבר עם נציג` again, and 13 Sep still stands: nothing pages
a person from WhatsApp. The label is honest because the prompt has cast the bot
as נציג השירות from the start. A label may promise only what the system does —
here it caught up with the system rather than the other way round.

**Outbound means the window is shut, so an outbound message is a template
(23 Sep).** The rule "no fixed messages except the menu" (17 Sep) is about the
bot's voice, not about Meta's rules. Anything we send to someone who has not
written to us in 24 hours — the done message, the payment link on a debt call —
can only be a Meta template, which is fixed text by definition. Inside the
window the wording stays free and model-written; the template is the version
for the closed window and nothing more. Two exist: `ticket_resolved_he` and
`payment_link_he`, both in `docs/features/11-whatsapp-bot/templates.md`, which
is the source of truth `wa_templates.py` submits from.

**Where plan-versus-reality lives (23 Sep).**
`docs/reference/Homies-Plan-vs-Delivered.md` is the one page that compares the
PRD with what exists, says which feedback moved the target and when, scores the
seven success criteria, and splits what is outstanding into ours and theirs.
Update it when a decision changes the *goal*; ordinary engineering lessons stay
here, and what works today stays in `Homies-Feature-Status.md`. It exists
because that comparison previously required reading four documents at once.

**Ship the code first, then submit the template (23 Sep).** The code that uses
a template must tolerate the template not existing — ours logs
`payment link template not synced` and falls back to today's behaviour — which
means it can be deployed while Meta is still reviewing. Doing it in that order
keeps the two failures apart: if something breaks after the deploy it is the
deploy, and if the message never goes it is Meta. The reverse order leaves you
guessing between them, days apart, on a path you cannot rehearse.

**The flow is the call first, WhatsApp after — not outreach (23 Sep).** A
template is also a door-opener: it can be sent to anyone, any time, and the
reply opens the window for the bot. Asked whether to use it that way for debt
collection, the owner said no — *"we need to maintain the current flow we have,
the call then send the payment link in whatsapp after."* So the template is a
rescue inside an existing call, never a first contact. Do not propose messaging
residents first again without being asked; if it is ever reopened, the open
questions are Meta's per-message price, the quality rating a debt-chasing
message risks, and opt-in, which is Yariv's call and not ours.

**A trigger that writes to an RLS-protected table must be SECURITY DEFINER
(23 Sep).** Migration 036 hung a trigger on `requests` that inserts into
`ticket_notices`, a table whose RLS grants staff read and nothing else — on
purpose, because a notice is written by the system. As an ordinary INVOKER
function the insert ran as the signed-in staff member, was refused, and took
the parent UPDATE down with it: nobody could resolve a WhatsApp ticket, and the
error named `ticket_notices` while the thing that failed was `requests`.
Applied and closed the same day: ticket 255-1307-26 resolved on the dashboard,
message 1648 delivered 82 seconds later. The
failure surfaces on the table you touched, not on the one that refused you,
which is what makes it hard to read. The fix is the function's rights
(migration 037), never an insert policy that hands people a write they should
not have.

**A server action that discards its error tells the user the save worked
(23 Sep).** `updateStatus` on `/tickets` was one `await` with no `error` check,
then `revalidatePath`. For months that was invisible because nothing ever
failed; the day something did, the page redrew with the old value and said
nothing, and the owner reasonably concluded the message was broken rather than
the save. Every write a person triggers has to be able to report that it did
not happen.

**A fallback line is a promise, and a promise needs a work item (22 Sep).**
The debt agent's answer when the link cannot be sent -- "the office will
send it" -- was written as a graceful sentence and shipped without asking
who hears it. Nobody does: the only trace is a row on the Links tab. Every
time the model is told to say that someone will do something, the same
turn has to create the thing that someone will find -- a ticket, a note,
an outbox row -- or the sentence is a lie the system tells politely. Fixed
the same afternoon (v94): every agreed link files a request, resolved when
it went, open with the reason when it did not, and the agent gives that
number with the office number.

**Saved explanations are re-shown, not re-derived (22 Sep).** When the owner
says "save that when I ask it again" about an explanation he finally
understood, the shape he understood is the deliverable: keep it verbatim in
the repo (the ManyChat door-by-door trees live in
`docs/discovery/manychat-scan-2026-09-22.md`, section "Door by door") and
print that section back when asked. A rebuilt version, however faithful,
is a different picture to him.

**Two sources greet, and they must agree (23 Sep).** The opening line can come
from the workflow (`Sort`'s `HELLO` ternary, for a bare hello) or from the model
(its own first reply, and the `לדבר עם נציג` tap). Both now greet by the
Jerusalem hour, so both have to pick the *same* word or one conversation says
צהריים טובים and ערב טוב a second apart. The model can do this at all only
because the inject appends `[השעה בישראל עכשיו HH:mm, יום …]` to every message —
it has the clock, not a guess. The cut-offs are therefore written into
`prompt.md` in the same shape as the JS (`<5` שלום, `<12` בוקר טוב, `<17`
צהריים טובים, else ערב טוב), and changing one side means changing both.

**When the bot won't do something, look for the sentence forbidding it (23 Sep).**
The owner asked why Michael's 21:51 reply had no ערב טוב. The prompt said, in as
many words, *"אתה לא כותב אותו בעצמך ולא פותח בו תשובה"* — epoch 52 had moved
the greeting to the system and told the model to keep its hands off it. The
model was obeying. Adding "always greet" on top of that would have left two
instructions fighting; deleting the prohibition was the whole fix. A missing
behaviour is far more often a live prohibition than a missing rule.

**A guard is a bet on which shape is wrong, and the bet can expire (23 Sep).**
The `opener` guard rejects a reply that is nothing but greeting + name + "how
can I help" — written when that shape was always a recital of the canned opener
at somebody who had just reported a fault. When the owner asked for the נציג tap
to be answered with exactly that sentence, the guard did not become wrong; its
scope did. A resident who tapped `לדבר עם נציג` has said nothing to continue
from, so there the shape is the correct answer, and everywhere else it is still
the old failure. Hence the one-turn exemption on `tap === 'other'` rather than
weakening the pattern. **When a prompt change asks for a shape some guard
catches, the guard needs a scope, not a deletion** — and check for this before
shipping, because the symptom is silent: the reply is thrown away, retried, and
the second attempt quietly says something else.

**The model picks the first example you give it (23 Sep).** The owner rejected
`"בטח, ספרו לי בבקשה מה קרה..."` as cold. `בטח` was the first item in the
prompt's own list of things to say, and the same paragraph prescribed a bare
`נכונות` for exactly that case and capped it at *"מילה או שתיים"*. The model was
not being curt; it was reciting. **When the output is disliked, grep the prompt
for it before touching anything else** — three times in one evening the offending
sentence was already written down: the missing greeting (a prohibition), the
fault-assuming question (an instruction), and this.

**A rule stated far from where it applies is not read (23 Sep).** Two rules were
already in the prompt and both were broken: one question per message (two
paragraphs below the tap clause) and the hour greeting (inside the paragraph
about people who *only* greet, so a button tap never inherited it). Neither was
wrong, and neither was reaching the case. Restating them at the point of use
fixed both. Placement is part of the instruction, not presentation.

**The owner's screenshots are Philippine time, UTC+8 (23 Sep).** Israel is
UTC+3, so a timestamp on his handset reads **five hours ahead** of the bot's
clock. A "22:21" screenshot is 17:21 in Israel. This matters twice: for judging
whether the hour greeting was right, and for placing a screenshot before or
after a deploy — check the n8n workflow's `updatedAt` (UTC) rather than assuming.

**בר כוכבא 23 is the only building test data may be written into (24 Sep).**
The owner's rule, given while we were lining up a payment-link send: *"use the
information that is in the bar kochba building always for testing because
outside of that is real information of the clients and we dont want to edit
those in a way."* Yariv opened that building for us on 23 Sep — ten flats,
ועד בית at 250 a month unpaid, nobody living in it.

The reasoning generalises past buildings, which is why it belongs here rather
than in a script comment: **a test row in a client's building is editing a
client's record even when the flat owes nothing and the row is deleted
afterwards, because the write happened.** The zero-balance flat that
`paylink_demo_number.py` used until 24 Sep looked harmless for exactly the
wrong reason — it was judged by what the row would *show*, not by whose data it
landed in. Same instinct as the OXS read-only rule and never-write-unasked, one
level down: not the client's system, the client's records inside ours.

Allocation, so two demos do not collide: flat 2 is `debt_demo_person.py`'s
(₪2,000, the debt call), flat 3 is `paylink_demo_number.py`'s. Two demo
residents in one flat make the resident lookup ambiguous.

**OXS keys are scoped per endpoint, and a 403 means the wrong one (24 Sep).**
`OXS_KEY_GENERAL` reads `/buildings`, `/apartments`, `/tenants` and
`/apartments/:aid/payments`; `OXS_KEY_DEBTS` reads `/buildings/:id/debts`. Each
is **403 on the other's endpoints**. Probing with one key and concluding "no
permission" or "endpoint gone" is the trap; try the other key first.

**`/buildings/:id/tenants` is where tenant names and mobiles live (24 Sep).**
Not `/debts`, which lists only apartments that owe (it carries their owners'
mobiles), and not the apartments list, which carries only `_id`, `number` and
`orderIndex`. There is no per-apartment detail
endpoint — `/apartments/:aid` returns nothing.

**The OXS debts endpoints are live since OXS API rev 1.10** (the owner's spec v7,
rev 1.11, read 17 Nov; `local/omnitelecom/OXS_External_API_v1 (7).pdf`,
gitignored; the v5 file we had was rev 1.9).
- **Before rev 1.10** they read a summary OXS no longer updated. That is why the
  11 Aug and 24 Sep sweeps found one debtor row, and why `charges` was computed
  from payment records (`oxs_arrears.py`, `import_arrears.py`) until 25 Nov.
  Since then debt-tools' `oxs-debts-sync` writes them from OXS's own debt
  (feature 24, below), `oxs_arrears.py --apply` refuses, and `oxs_debt_sync.py`
  is still report-only.
- **Now** each debt endpoint is calculated at the moment of the call (`GET /debts`
  at most a minute old), with the rules of the building payments screen
  (תשלומים). Monthly payments count from their month, standing orders once their
  month has passed, special payments from the day they are created, and unpaid
  earlier years.
- **A row carries two totals:** `totalDebt` (overdue, without this month) and
  `totalDebtWithCurrentMonth`. It has no `_id` any more (use `apartmentId`), and
  no `paymentNotes` or `apartment.notes`. `oxs_debt_sync.py`'s `oxs_ref` from
  `_id` is therefore empty.
- **Read 17 Nov about 11:50 UTC with `OXS_KEY_DEBTS`:** 1,233 apartments owe, in 164
  buildings, and 1,171 rows carry a mobile. Our `charges` has unpaid rows for 147
  residents, so the debt calls work from a far smaller list than OXS's. Whether
  to call from OXS's live debts instead is the owner's decision: which total,
  which years, and whether special payments count.
- **The amounts differ too, not only the list (read 25 Nov, by building and flat).**
  - The Dialer page's 201 real flats: 57 match OXS's live debts. 75 owe nothing in
    OXS (6 confirmed one by one with `/apartments/:id/debts`), 18 owe only this
    month, and 50 differ either way.
  - The sweep's "no `monthsPaid` entry = owed" is not OXS's rule. One traced flat:
    payment records for 2024, 2025 and November 2026 only, so ten months owed for
    us, and nothing owed for OXS.
  - So a figure from `charges` was our estimate, not what the office sees on OXS's
    payments screen. Fixed the same day (feature 24, next paragraph).
- **Since 25 Nov, 16:27 UTC, `charges` are OXS's own debt** (feature 24, migration
  044, PR #26):
  - One row per overdue month, every year, with what is left on it, and one row per
    open special payment: `kind` 'special', no month, `label` its name, `oxs_ref` its
    id. `apartment_ref` is the flat's OXS id on every such row.
  - Owed means `totalDebt`: overdue, without this month. Special payments were 60% of
    it on 25 Nov.
  - pg_cron's `oxs-debts-sync` (every 10 min) reads `GET /debts` once, then
    `GET /apartments/:id/debts?lean=true` for flats whose totals changed, at most one
    OXS call every 1.5 s, since the payment link shares the finance key's 60 a minute.
    `oxs_debt_apply` writes a flat in one transaction.
  - What OXS no longer counts is closed as `paid`. Rows in review keep their status;
    `agent` rows are never touched.
  - The dialer reads a tenant again from OXS just before ringing them.
  - **The lean detail has no monthly total:** check months + special payments against
    `GET /debts`' `totalDebt` (35 of 35 equal on 25 Nov, and 512 of 512 in the first
    full pass).
  - **A flat's debt goes on one phone:** the one it is on while OXS still lists it,
    else renters before owners, a mobile before a landline. A typed number on the
    Dialer takes the flat onto itself.
  - `python scripts/oxs_debts_setup.py --check` compares the Dialer with OXS per flat.
    `--off` is the kill switch.
- **Rev 1.11 adds building bank accounts**, for tenants who pay by transfer.
  `GET /bank-accounts` and `GET /buildings/:id/bank-accounts`, which the finance
  key reads, give bank, branch, account number, owner and `isApproved`. Give the
  details to tenants only when `isApproved` is 2. On 17 Nov all 174 buildings
  with an account were approved. The debt prompt's `{{alt_payment}}` could carry
  them.
  - **The WhatsApp bot has none today (18 Nov):** it says a transfer is accepted, but no account
    details are in its prompt, tools or service facts. A "how do I pay" gets the payment link.
  - **A bank transfer goes to a person from collections, and Michael says so** (Yariv, 18 Nov: "שהבוט
    יגיד לו אני מעביר אותך לנציג לצורך קבלת הפרטים ולהעביר את הצ'ט"; the owner: "keep answering").
    Live since 18 Nov, 10:17:53 UTC (epoch 111). It is the one note the tenant hears about:
    `notify_team` with reason `bank_transfer`; "Hand to a person" sends it to Collections whatever
    `department` says, with the labels `handover`, `handover-collections` and `bank-transfer` and a note
    that says to send the building's account details in the chat. Michael tells the tenant he passed
    them to a representative from collections who will send the details here, never when, never made-up
    details, and keeps answering until a person replies. **The incoming phone line has it since 19 Nov, 08:30:58
    UTC:** the representative "will contact them with the account details", never when. On the phone
    debt-tools posts the voice note with the reason it stored, so `bank_transfer` had to enter its list (v161,
    PR #16, migration 042) or the note would have gone to Management. **The debt call has it since 09:15:01
    UTC** (the owner: "ok apply the chatbot rule to the voice agent as well"): the same words, and
    `transfer_to_human` with `bank_transfer` pages Collections in the Voice inbox (debt-tools v162, PR #17),
    written from the call because that tool has no free text. The debt agent's other hand-overs still page
    nobody; they reach `call_outcomes` and the call list only. **14 Dec (Yariv: "where did the bot pass it to the team? to whom?"):** nor is a
    promise with no tool caught on a Dialer call, because debt-tools' end-of-call backstop runs only for the incoming agent
    (`if (isIntake(ctx))`). That day three Dialer tenants were told someone would get back to them and nobody was paged
    (07:44 language, 08:56 ownership, 11:13 UTC no tool). **LIVE the same day, 13:49 UTC** (the owner: "ok go build it in
    the sandbox first", then "make sure its working 100% without any conflicts"; PR #69, debt-tools v196): `teamnote.ts`
    makes every debt hand-over page Collections, with a reason "Hand to a person" words (ownership → billing, language
    and distress → other) and the matter written from the call (bank_transfer and payment keep 19 Nov's words), and
    reads a debt call's end-of-call report for the promise with nothing behind it: not after a hand-over, a ticket, a
    standing order or a wrong party; a question is not one; `office_to_contact` logged alone is one. It runs after
    `dialer_ended`, so the next lead never waits on Chatwoot. The day's three earlier calls were alerted by hand at
    14:20-14:21 UTC, built the same way (chats 223, 224 and 211).
    - **The debt call hands over a bank transfer only when collections are needed (17 Dec, LIVE 11:02 UTC;** Yonatan:
      "the inquiry was transferred to us in chat, even though there was no need"; the owner: "ok lets fix that"). A
      Dialer tenant who only said they were about to transfer had been handed over (chat 243). Now only a tenant who
      asks for the account details, or wants to transfer and has none, goes to collections. One who says they are
      making the transfer themselves is a promise to pay (`log_promise_to_pay`, in their words), and nobody is paged.
      When it is unclear, Michael asks whether they have the details. The prompt's three places and
      `transfer_to_human`'s text say it (`docs/features/10-debt-followup/prompt.md`, 17 Dec). WhatsApp and the
      incoming line are unchanged and still pass every bank transfer on. Proven on the live AI in two Vapi
      simulations with a Cartesia tenant (`scripts/vapi_sim_debt.py`, runs 19862c5f and 8690ec51): it mocks every
      debt tool and sends no report to debt-tools, because `backstopDebtNote` reads any debt-agent call, not only
      the Dialer's, and would page Collections over a mocked hand-over.
    - **When a turn has two notes** ("a representative, and I want to pay by transfer" calls notify_team
      with caller_request and bank_transfer), "Let the team know" takes the bank_transfer call, so the
      note still goes to Collections. Any other turn takes the first call, as before.
    - **A synthetic message (`wa_qa.py live`) cannot prove the labels last:** it never lands in Chatwoot.
      Only a real message from a handset shows them staying (until 3 Dec the ticker also took them off a
      minute after the bot's reply; see below).
    - **A WhatsApp turn with a tool costs about $0.11 on OpenRouter** (gemini-3.1-pro-preview, measured
      18 Nov: about 37k tokens in and 3.4k out over the ack model, the answer and the pass after the tool).
    - **Tested on a handset with Grok:** `docs/features/11-whatsapp-bot/grok-bank-transfer-test.md` (rules T1-T9), and in one conversation after a standing order with `grok-standing-order-transfer-test.md`. The third run, on epoch 113 (18 Nov 11:57-12:12 UTC, conversation 97), came out right on both the handset and the staff side.
    - **The memory follows the phone, not the chat** (key `<phone>-<epoch>`, 12 messages), so a resolved chat
      does not make Michael forget an earlier hand-over. That is why the hand-over is called every time it is
      asked (epoch 112, live since 18 Nov 11:27:37 UTC). A repeat is dropped by "Hand to a person" only while
      the chat still has its `handover` label. Since 3 Dec that label stays until a person answers, so a repeat
      within 24 hours is dropped. Until then it went a minute after the bot's reply, and a later repeat posted a
      second note.
    - **A transfer ask gets no payment-ack note** (ackhold v1 in "A word first?", epoch 113, live since 18 Nov 11:50:53 UTC):
      the note ("אני בודק את זה...") promised what Michael does not do, and the real answer can take a minute.
      "When?" gets a plain answer (no time, with a representative from collections), with no new note.
- **Send's first clean-up joins paragraphs:** `.replace(/\s{2,}/g, ' ')` turns a blank line into a space, though a single line break survives. So since 18 Nov (linkline v1) a last step at the very end of Send puts a link back on a line of its own, after every guard.
- **Chatwoot 4.16 clears a conversation's `waiting_since` on every bot reply** (`Message#clear_waiting_since_on_outgoing_response`,
  read 18 Nov), so it never tells whether a person answered. The handback ticker read 0 as "a person answered"
  until 3 Dec: every handover's labels came off a minute after Michael answered, the ladder could not start, and
  the 09:00 sweep paged nobody about the 5 after-hours hand-overs of 1-2 Dec (#135). **Fixed 3 Dec** (PRs #42-#43):
  the ticker reads the messages and counts only a Chatwoot user's public reply after `handover_at`
  (`scripts/n8n_handover_rules.js`, tested in CI by `check_handover_sweep.test.ts`), and the bot health watch emails
  if a hand-over is still unpaged 10 minutes into office hours. Never key anything on `waiting_since` again.
- **No endpoint creates a standing order, even in rev 1.11** (the owner asked, 17 Nov).
  The only standing-order effect in the API is a cancellation:
  `DELETE /apartments/:id/payers/:payerId` ("tenant left") cancels the payer's card
  and bank standing orders for that apartment, and that cannot be undone through
  the API. Never call it. A tenant sets a standing order up themselves (by card in
  OXS's tenant app, or with a bank form), so our request still goes to the office
  by email.
- **The payment link is also the way to a standing order** (17 Nov, read from the
  page itself). The link we send opens OXS's tenant payment page
  (`www.pro.oxs.co.il/tenant/…`, titled "OXS: תשלום וועד בית באשראי"). That page's
  text offers "הוראת קבע בכרטיס אשראי" and "הוראת קבע בנקאית דיגיטלית", and for a
  payer who has one, "שימו לב! קיימת הוראת קבע פעילה". So a tenant can set one up
  from the link we already send. Not yet seen rendered for a Homies building: the
  owner checks once on the test flat's link. Never print or log a link: whoever
  holds it sees and pays that apartment's balance.
- **The owner's decision, 17 Nov: a standing order is answered with the payment
  link first** ("ok thats better", then "ok go ahead and make the change", after
  three examples). This replaces the 4 Nov rule, which was based on OXS's API
  having one-time payments only, that a standing order gets no link.
  - Whoever asks gets their personal link, a short line that on the page they
    choose a standing order (by credit card since 19 Nov; "card or bank" until
    then), and the question whether that works or they would rather someone from
    the collections team phoned them.
  - Yariv's 9 Nov process stays as the second option, for whoever prefers the
    call or gets no link: request_standing_order records it, the email goes to
    collections, and a team member phones the tenant.
  - Live 17 Nov. WhatsApp at 13:05 UTC: epoch 110,
    `scripts/n8n_whatsapp_standinglink.py`. The debt agent at 13:06 UTC: one
    prompt sentence and its two tool texts. The incoming phone agent's twin is
    owed.
  - A link sent for a standing order ends on that question, so `wa_qa.py`'s
    "link message ends with a question" flag skips a message that names
    הוראת קבע.
- **Yariv's decision, 19 Nov: the link is for paying by credit card, and it is the
  only way the bot offers** (forwarded by the owner: *"דרך הקישור זה צריך להיות ברור
  שניתן רק באשראי ... ואז אם הדייר יגיד (רק אם יגיד) שהוא רוצה באפשרות אחרת נניח של
  צקים או בנק, אז שהבוט יעביר לנציגים שלנו (המטרה ... לדחוף אותם לתשלום באשראי)"*).
  The page may offer a bank standing order; the bot never says so.
  - When the link goes out, Michael says it is for paying by credit card. He never
    offers or lists another way, and the facts line no longer lists them.
  - Only a tenant who asks for another way reaches collections: a bank transfer as
    on 18 Nov (the account details in the chat), a standing order from the bank by
    `request_standing_order` (collections phone), and cheques, cash or anything
    else by `notify_team` reason `payment`, told like a bank transfer: "a
    representative from collections will write to you here", never when. Not "will
    get back to you": Send's promise cutter takes `יחזור אליך` (epoch 116, after the
    owner's Grok run showed the cut).
  - Proven on the owner's Grok rerun (19 Nov, conversation 102): every rule passed,
    and Chatwoot held one note, to Collections. That chat as a page:
    https://claude.ai/artifact/ETLNtTAB9vH4FqvPcfTCeo.
  - A turn where `request_standing_order` recorded the request makes no backstop
    team note (sonote v1, epoch 116). Its "collections will phone you" is backed by
    the request, emailed to collections; before, it also paged Service.
  - WhatsApp epoch 115, `scripts/n8n_whatsapp_cardonly.py`, live 19 Nov at
    10:25:12 UTC (Claude-played 28/28, the gate on live green). The owner's Grok
    brief for it: `docs/features/11-whatsapp-bot/grok-card-only-test.md`.
  - **Both phone agents carry it since 19 Nov, 12:20 UTC** (the owner's word):
    - the debt agent offers the link as credit card only, with the standing order on a card, and records one
      from the bank;
    - the incoming agent says payment is by credit card;
    - on both, cheques, cash or another way go to collections as reason `payment`, told like a bank transfer;
    - on the debt agent, debt-tools v163 (PR #18) pages Collections for `payment`, as for `bank_transfer`.
- **Homies' decision, 9 Dec: the dues are paid only by credit card (the link) or by bank transfer to the committee's bank account** (Homies on #186, forwarded by the owner: *"דרכי התשלום האפשריות הן רק באמצעות כרטיס אשראי / העברה בנקאית לחשבון הבנק של ועד הבית (לא מקבלים ביט / פייבוקס וכו')"*). LIVE 9 Dec 11:11 UTC (`scripts/n8n_whatsapp_payways.py`, epoch 123):
  - Bit, PayBox, cash, cheques or any other way: Michael says himself it is not possible, names the two ways and asks which suits. No note, no hand-over, and no link until the tenant picks the card. #186 had been handed to collections by the 19 Nov rule and a person then said the same.
  - A bank transfer still goes to collections as on 18 Nov; a standing order from the bank is still request_standing_order's; "how do I pay" still gets only the link (19 Nov).
  - **Proven with the real AI in the sandbox** (9 Dec 12:31 UTC, `sandbox_drive.py --run payways`, 2/2, $0.28). **Left as it is, on purpose:** a reply to "which suits?" that picks neither (the scripted tenant sent only her name and flat) made Gemini try get_payment_link and, with no link for that number, ask whether to open a payment ticket. "No link until they choose the card" is already in that tool's text, so another rule for the odd reply would sit on top of it; a real tenant answers the question. Change it only if a real chat shows it.
  - The services catalogue (debt-tools, get_service_info) said "בהעברה בנקאית, הוראת קבע, כרטיס אשראי או שיקים". It says the two ways since PR #56 (9 Dec, main c1e33b0), and the phone line reads it too. The phone agents still hand cheques and cash to collections: their twins are owed.
- **Homies' decision, 9 Dec: a tenant moving out or selling is asked who moves in** (on #182). Before the hand-over Michael asks once, in one message, for the new owners' or renters' name, phone and move-in date; then `notify_team` reason `move`, department collections, with everything said, and he tells the tenant a representative from collections will send the no-debt confirmation here in the chat, never when; "how/when will it come?" gets the same, with no second note. "Hand to a person" sends a move to שירות וגבייה when no department is named (#182 was issued from there, and debts and payments are its own description), and a WhatsApp hand-over's words are stamped so the 09:00 page shows "מה הדייר רוצה" (said v1). LIVE 9 Dec 11:11 UTC.
- **A slow WhatsApp reply is usually Gemini thinking, and the run shows it.**
  On the first standing-order try (17 Nov) the reply took 61 s. The OpenRouter
  calls in the n8n run carry `tokenUsage`: 897 completion tokens for a one-line
  ack, and 2,459 for a reply of about a hundred words. Read those before
  blaming a change. A reply carrying a WhatsApp id (`source_id`) in Chatwoot
  went out, even when the handset has not shown it yet.
  - Yariv set the old process, so he should OK the change.

**The WhatsApp number is Meta's test number, and that is an allow-list of five
(24 Sep).** Every successful send to date has gone to a number already on it,
which is why the 24-hour-window template branch could never be exercised: the
owner's own handset is always inside the window *and* always allow-listed. The
first send to an outsider produced `(#131030) Recipient phone number not in
allowed list` — **after** the template had fired correctly, so the failure is at
the recipient, not in our code. Before any real resident can be messaged, the
WABA has to move to a real business number; until then "it did not arrive" has
two quite different causes and `content_attributes.external_error` on the
Chatwoot message is what tells them apart.

**Read the Chatwoot message's `external_error`, not just the tool result.** The
tool returned `sent: false, reason: "outside_window"` for this send, which reads
as "the template never ran". It did run — the tool reports the *first* attempt's
reason and the retry's outcome only changes `note` when it succeeds. The two
messages in the conversation are the real record.
**Since 26 Nov the Chatwoot route asks for the window before sending (PR #29, `main` `cb8e448`).**
- **The first Dialer call showed the gap:** Ido had last written 14 days earlier, but the link still went first as
  free text. Meta refused it ("24-hour customer service window is closed", Chatwoot msg 3642). The template followed
  3 s later and was delivered (msg 3643).
- **The cause:** on the Chatwoot route there was no window check at all. Free text first, then the template after a
  refusal. Only the UChat route checked.
- **Now:** `whatsappDeliver` reads the conversation's `can_reply` first (`paylink.ts`, `freeTextAllowed`).
  - For a WhatsApp inbox, Chatwoot 4.16 computes it by Meta's rule: the contact's last incoming message in that
    conversation is under 24 hours old (`Conversations::MessageWindowService`).
  - Shut: the template goes at once, and no model line is written.
  - A failed read keeps the old way.
  - A tenant who wrote in another conversation of theirs within 24 hours gets the template too, which is allowed at
    any time.

**A tenant's phone in OXS is not necessarily their WhatsApp (24 Sep).** The
mobile on Ido's OXS tenant record resolved to a Chatwoot contact named "Clix
Solution", and the send to it was rejected by Meta as not-allow-listed; his
actual line was already in Chatwoot as "Elmaliach Ido" and delivered first try.
OXS is the record of who lives where, not of which handset answers. When a send
fails on a number taken from OXS, check Chatwoot for the same person under a
different number before concluding the pipeline is broken.

**A reply can be two messages, and `§§§` is how (24 Sep).** The model writes both
halves in one completion; `Two parts?` / `Hold a beat` / `Send the rest` post the
second about a second and a half after the first. The delimiter had to survive
`Send`'s cleanup, which strips `[...]` wholesale and rewrites em dashes — so no
bracketed marker and no dash could have worked. Anything that changes `Send`'s
cleanup chain must change `Send the rest`'s to match; they are kept in step by
hand and there is no assertion that catches drift.

**The acknowledgement is theatre, and that was the choice.** Both halves exist
before either is sent, so *"give me a moment, I'll check"* describes work already
done. The owner picked that over a single honest message because it reads the way
a human agent types. It is the one place the prompt permits announcing a lookup;
everywhere else the tools stay silent.

**An empty balance is usually a missing charge, not a broken lookup (24 Sep).**
`get_balance` sums the charges on the resident row it matched, so a resident with
no charges truthfully returns ₪0. Before suspecting the tool, check whether that
building was ever imported — and note that `oxs_arrears.py` deliberately writes
nothing for a flat that has never paid, because it reads the monthly rate from
payment history. A building in its first year has no such history.

**`handed_over` is the consent gate on the debt tab, not a progress flag
(24 Sep).** `v_debt_call_queue` shows a resident only when `handed_over = true`,
so charges alone never put anyone on the call list. Across the whole system just
two residents carried it before today, which is the point: a client's resident
cannot be dialled until somebody deliberately hands them over. When the debt tab
looks empty for a resident who clearly owes money, this flag is the first thing
to check, and setting it in bulk is exactly the mistake it exists to prevent —
`bk_seed_arrears.py` flips it only for בר כוכבא 23.

**`teamnote.py --apply` does not ship tool descriptions (24 Sep).** It carries
the prompt, the inject and the epoch. A tool's `toolDescription` lives with that
tool's own patcher — `get_balance`'s in `n8n_whatsapp_greet.py`,
`get_payment_link`'s in `n8n_whatsapp_paylink.py` — so editing `TOOLS` in
`n8n_whatsapp.py` and running only the shipper changes the hash, bumps the epoch
and leaves the live text untouched. Read the description back off the live
workflow after any tool-text change; the epoch guard will not catch this because
it hashes the repo, not the workflow.

**Diff a rebuilt node before applying it.** The tool patchers replace the whole
`parameters` block from the builder, and the builder is deliberately stale
behind live for some fields (`get_balance`'s `unit` doc is the standing
example). Applying blind can regress a live `jsonBody` to a pre-Chatwoot shape.
A field-by-field diff first is cheap and says exactly what will move.

**The chat payment link states no amount, and that is a guard not an oversight.**
`payment_link_he` states one because the debt call verified who it was talking
to. The chat link is handed to whoever writes from the matching number, with no
identity check at all, so a balance there would be told to whoever holds the
handset. What the chat reply does carry is the caveat the template carries: the
link is personal to that flat and is not to be passed on.

**Measure a gap in the message store, not on a phone (24 Sep).** WhatsApp
renders HH:MM, so anything under a minute looks simultaneous and a report of
"both at the same time" is not evidence. Chatwoot's `created_at` is epoch
seconds and settles it. The owner's handset also auto-translates, so a
screenshot can show English for a reply that went out in Hebrew — read the
message store before concluding the bot changed language.

**A rule the model already has cannot fix a trigger it never matched.**
`get_payment_link` said "do not ask whether they want the link" and the model
offered anyway — not disobedience: its trigger list trapped wanting to pay,
asking how to pay and asking for the link, while the resident was *chasing a
follow-up*, which is none of those. When behaviour is inconsistent across two
identical inputs, suspect the entry condition before the instruction; a rule
only runs once the tool has been recognised as the right one.

**A two-part reply cannot make the first part arrive early (24 Sep).** Both
halves of a §§§ split come from one completion, so neither leaves until the
model has finished and every tool has returned. The pause between them is real
and irrelevant: the resident's wait happens BEFORE the first message, not
between the two. Anything that should reach somebody while they are waiting has
to be produced by something that runs before the work — hence `Worth a word?`.
Measure this in an n8n execution's node timings, not in the message store: the
store shows the gap, the execution shows where the twelve seconds went.

**Anything added to the main reply path must fail open.** `Worth a word?` and
`Say it now` both carry `onError: continueRegularOutput`, so a model outage, a
rate limit or a Chatwoot hiccup costs the acknowledgement and never the answer.
A node that can silence the bot does not belong between a resident's message and
their reply, however useful it is when it works.

**An agent node replaces `$json` for everything downstream.** The inject reads
seven fields off the incoming item, so inserting any LLM node into the main path
breaks it silently — the agent still runs, just with an empty photo, empty
`tap_now` and no text. `Carry on` restores the item from `Still the last word?`.
Remember this before putting anything else in that line.

**A guard that is gone cannot be relied on, and a guard that is gone stops
forbidding things (24 Sep).** `Dead end reply?` used to append the three-button
menu to any reply containing no `?`, which is why every bot line was required to
end with a question. It is no longer on the workflow and nothing tests for a
question mark. So the payment-link reply may now end with a full stop — but the
same fact means nothing catches a dead-end reply either. Check the live
workflow before relying on, or waiving, any rule whose reason is a node.

**When an instruction loses twice, stop instructing and enforce it (24 Sep).**
The model was told in the inject that an acknowledgement had already gone out
and that it should write one message without `§§§`; it wrote its own anyway and
the resident got the same sentence twice. Prompt text is the right tool for
judgement and the wrong one for an invariant. `Send` now collapses the split
whenever `acked` is set and keeps the second half, so the duplicate cannot
reach anybody however the model behaves. The instruction stays — it saves the
wasted sentence when it works — but nothing depends on it.

**Anything read after the agent node must come from a named node, and be
wrapped.** `$json` past `Answer the resident` is the agent's own output, so
fields set upstream are gone; `$('Carry on')` is how `acked` is reached. And any
`$('Node')` reference on a path that some branch skips must sit in a try/catch —
the retry path never runs `Carry on`, and an unexecuted node reference throws
rather than returning empty, which would have killed every retried reply at the
last step.

**The bot cannot see what was sent to a resident before, and will invent it if
asked (24 Sep).** Asked why a payment link never arrived, it answered that the
message had been sent to the resident's email and mobile and that it had checked
and confirmed this. Every part was fabricated: no tool returns delivery
information, and nothing in the stack emails a resident — the only SMTP is
Chatwoot mailing Homies staff. The general "do not invent" rule did not catch it
because the invention was *plausible and helpful-sounding*, which is exactly the
shape that gets past a general rule. Specific impossibilities have to be named
specifically: no email, no SMS, no delivery history, no "I checked" about
anything no tool returned.

**"I did not receive it" is a request for the thing, not for an explanation.**
The failure above was made worse by the reply then *offering* to resend. When a
resident says something never arrived, the answer is to do it again now — the
link costs nothing and an account of why it went missing is both unknowable and
useless to them.

**"I'm checking it now" is only true when something is actually being fetched
(24 Sep).** The early acknowledgement fires for the payment link alone, because
that is the one path with a real external wait in it — OXS, ~2.7s of a
twelve-second turn. For a fault report the next thing the bot does is ask a
question, so narrating a check is a small lie and reads as one. When adding any
"one moment" behaviour, the test is not "will this take a while" but "is the bot
about to go and get something".

**The bot is Homies, so Homies' contact details are not an escape hatch
(24 Sep).** Telling a resident to ring the office or email support sends them to
the organisation they are already talking to, and reads as a brush-off. The
office phone and email are for someone who asks for them or wants to visit,
never the answer to something the bot does not know. When it does not know, the
honest reply is that it does not have that information right now, full stop.

**"I don't have that information" is often an untaken tool, not a missing
fact.** The cleaner-frequency question is named almost verbatim in
`get_service_info`'s own description and the tool was never called. A refusal is
therefore worth reading as a bug report about tool selection before it is
believed — and the prompt now tells the model to check the tool before
professing ignorance.

## Chatwoot and the dashboard in one page: what a browser allows (22 Dec)

- **A frame is only useful when both apps are one site.** Each keeps its sign-in in a `SameSite=Lax` cookie (Chatwoot's
  `cw_d_session_info`, Supabase's session), and a browser drops those in a frame from another site: the login page shows,
  and signing in does not hold. `vercel.app` and `hstgr.cloud` are both on the Public Suffix List, so
  `homies-dashboard.vercel.app` and `chat.srv1879140.hstgr.cloud` are two sites. Two names under
  `srv1879140.hstgr.cloud` are one site, and every name there already resolves to our server.
- **Chatwoot refuses to be framed by any other address** (`X-Frame-Options: SAMEORIGIN`, Rails' default, no Chatwoot
  setting). A page on Chatwoot's own address, such as `/homies`, may frame it with no change. Do not change the header for
  the whole host: `/widget` sets its own frame rules.
- **Chatwoot's alerts depend on its window being hidden or out of focus** (`WindowVisibilityHelper`, the favicon's red
  mark). In a frame behind another tab it counts as visible, so nothing rings unless the page tells it.
- **Chatwoot's Dashboard Apps are not a menu page.** They show as a tab inside an open conversation and nowhere else
  (4.16.2).
- **The way taken: the dashboard's address passes Chatwoot's paths through (LIVE 27 Dec, PR #83,
  feature 28).** The browser sees one address, so the frame header and both `Lax` cookies hold and nothing changes in
  Chatwoot. Its folders clash with none of the dashboard's; the list is `dashboard/lib/chatwoot-paths.mjs`, read out of 4.16.2.
- **A Chatwoot path missing from that list fails SILENTLY (28 Dec):** the middleware sends it to `/login`, which answers 200, so
  Chatwoot thinks it worked. `/resend_confirmation` (at the root, not under `/auth`) was missed this way: "email sent", nothing sent (fixed the same day, PR #84).
- **Chatwoot's resend to an invited user is an INVITATION email (28 Dec):** "You're invited to join ...". Its button opens the page for
  choosing a password, and saving one also verifies the address. Every press ends the older email's link. It can land in spam.
- **"Forbidden - perhaps check your credentials?" in a hand-over note = the bot's OpenRouter key is at its limit** (28 Dec, chat 295), not a bad password.
  The run itself says "Key limit exceeded". Only the first failure in a chat leaves a note; later messages fail with no sign, and the
  bot does not go back to them once the limit is raised.
- **Live messages go straight to Chatwoot:** `window.chatwootConfig.websocketURL`, set by a script added to its page. `/cable`
  takes a handshake from any address (101). Vercel does not say whether it passes a WebSocket on, so it is not asked to.
- **What Vercel does with a passed-on request, measured:** a body of 39 MB goes through (the 4.5 MB limit is for functions
  only), the sign-in's headers come back whole, and it costs 0 to 50 ms. A project made since 6 Apr 2026 keeps answers the
  other side allows it to keep; `x-vercel-enable-rewrite-caching: 0` on Chatwoot's paths says no, all but `/vite`.
- **In a hidden frame:** Chatwoot must be told it is hidden (`document.hidden`), or it never rings; and its `focus()` must do
  nothing, or it takes the keyboard from the page in front after a refresh (`inert` does not stop that).
- **Change the dashboard's address from inside with the browser's own `History.prototype.replaceState`,** not Next's: Next
  takes a `replaceState` for a move of its own and drops the page change it is in the middle of.
- **Who signed in to the dashboard, and why a sign-in failed, is in Supabase's log, read only:** `GET /v1/projects/{ref}/analytics/endpoints/logs`
  with `select timestamp, event_message from logs where source = 'auth_logs'` (ClickHouse SQL, 24 hours at most).
  "Sign out" on the dashboard ends every session of that login, on every computer.
- **Chatwoot's own address stays open now that the Chats page is live (27 Dec, the owner: "for example the chatwoot in the dashboard does
  not work can they still access the chatwoot link?").** It is the way out when the dashboard or Vercel fails: same login, same chats, nothing of it
  passes through the dashboard. Do not close it, redirect it or move it.
- **A test page asks for three sign-ins:** Vercel's (the Clix account), the dashboard's (as on the live one; no password of it is stored
  here, so ask the owner), and Chatwoot's.
- **A preview is closed to anyone outside the Clix Vercel team.** For an automated check: a share link on that one address
  with an end time (`PATCH /aliases/{alias}/protection-bypass`, `ttl` in seconds), ended afterwards with `revoke`. The project's
  settings stay as they are.

## In a dashboard table the value carries its direction; the cell keeps the page's (25 Nov)

A block with its own `dir` (a `<b dir="auto">` set to `display: block`, a `.sub` line with
`dir="ltr"`) aligns to its own start. So in English a Hebrew name sat at the far side of its cell,
and in Hebrew a phone sat on the left. Chrome has no `text-align: match-parent` to pull it back
(`CSS.supports` is false). Put the value in a `<bdi>` (`<bdi dir="ltr">` for a phone, a time or a
code) inside a block that has no `dir`. Inline spans with `dir` are fine. Found on `/dialer`
(PR #24); the other pages still put `dir="auto"` on some cells and show the same drift in English.
