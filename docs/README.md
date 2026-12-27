# Homies — documentation

Everything that describes what we are building and why. Code lives elsewhere;
this directory is the argument for the code.

## Layout

```
docs/
├── README.md                      you are here
├── WORKLOG.md                     what was done, decided and found, by date
├── assistant/                     what is actually live in Vapi
│   ├── demo-inbound.md            week-3 intake assistant: config, prompt, tools
│   └── debt-followup.md           outbound collection assistant: config only
├── features/                      one folder per shippable unit
│   ├── _template/                 copy this to start a new feature
│   ├── 01-identity/
│   ├── 02-intake/
│   ├── 03-recall/
│   ├── 04-interruption-pacing/
│   ├── 05-messy-input/
│   ├── 06-boundaries/
│   ├── 07-partial-ticket/
│   ├── 08-instrumentation/
│   ├── 09-sheets-mirror/
│   ├── 10-debt-followup/          outbound — release 2, not the week-3 demo
│   └── 11-whatsapp-bot/           the second front door — release 2
├── specs/                         designs, one per milestone
│   └── 2026-08-02-demo-design.md  the week-3 demo
├── prd/                           what we told the client we would build
│   ├── Homies-PRD-v2.md           current
│   └── archive/Homies-PRD-v1.md   superseded, kept for the diff
├── discovery/                     what the client told us
│   ├── Homies-Clarifying-Questions.md
│   ├── Homies-Clarifying-Questions-GDocs.txt
│   ├── Homies-Feature-Clarification.txt
│   ├── homies.txt                 the original scoping note
│   ├── call-transcripts-extracted.txt   4 real collection calls, English column
│   └── source/                    originals, untranslated and translated
├── diagrams/
│   ├── Homies-Call-Flow.excalidraw       what a resident experiences — show this one
│   ├── Homies-Debt-Followup-Flow.excalidraw  outbound collection (release 2)
│   ├── Homies-Gantt-Simple.excalidraw    the 6-week phase chart
│   ├── Homies-Inbound-Flow.excalidraw    inbound voice flow (stale — see below)
│   └── gen_*.py, check_*.py              regenerate and validate the two flows
└── reference/
    ├── Homies-Build-Stack-Checklist.md
    ├── Homies-Vapi-Account-Notes.md   cost, retention, account state
    └── WhatsApp-Bot-Migration-Guide.md   moving a number off an old bot; PDF by scripts/build_guide_pdf.py
```

Schema and seed data are not here — they are executable and live in
[supabase/](../supabase/). The assistant is pushed to Vapi by
[scripts/vapi_sync.py](../scripts/vapi_sync.py), which reads
[assistant/demo-inbound.md](assistant/demo-inbound.md) directly — so that
document is the assistant, not a description of it.

`Homies-Inbound-Flow.excalidraw` still shows the bot deleting payment information,
which is a flow we decided against. Do not show it to anyone until it is
regenerated.

The direction of the top three folders is worth noticing: **discovery** is what
the client said, **prd** is what we committed to, **specs** and **features** are
what we are building. A disagreement between any two of them is a real problem,
and having them adjacent is what makes it findable.

## The two-file rule

Every feature folder holds exactly two documents, and they answer different
questions for different readers.

**`feature.md` — what to build.** Behaviour, tool contract, data written,
acceptance criteria, what is deliberately excluded, estimate. Written so that
someone who has never seen this project can implement it and know when they are
finished. If you are coding, this is the file.

**`context.md` — why it is like this.** The decisions behind the behaviour, the
constraints that forced them, the failure modes we already know about, and the
questions still open. Written so that someone changing this feature in three
months does not re-litigate a settled argument or repeat a solved mistake. If
you are about to disagree with `feature.md`, read this first.

Keeping them apart matters. Mixed together, the rationale swamps the
instructions and the instructions get stale because nobody wants to edit a wall
of prose. Apart, `feature.md` stays short enough to keep current.

Anything else a feature needs — SQL, prompt text, sample transcripts — goes in
its own folder alongside those two files.

## Where the feature list comes from

The nine features are the week-3 demo backlog from
[the demo design](specs/2026-08-02-demo-design.md). They are numbered in build
order, not priority order: identity before intake because you cannot open a
request for nobody, intake before recall because you cannot look up a request
that was never created.

Release-2 work gets a folder when it gets a design. Outbound debt calls (10) and
the WhatsApp bot (11) have one; the metrics CRM and the live OXS bridge do not.

## Status

| # | Feature | Est. | State |
|---|---|---|---|
| 01 | [Identity](features/01-identity/feature.md) | 1.5d | not started |
| 02 | [Intake](features/02-intake/feature.md) | 1.5d | not started |
| 03 | [Recall](features/03-recall/feature.md) | 1d | not started |
| 04 | [Interruption & pacing](features/04-interruption-pacing/feature.md) | 2d | not started |
| 05 | [Messy input](features/05-messy-input/feature.md) | 3d | not started |
| 06 | [Boundaries](features/06-boundaries/feature.md) | 2d | not started |
| 07 | [Partial ticket](features/07-partial-ticket/feature.md) | 1d | not started |
| 08 | [Instrumentation](features/08-instrumentation/feature.md) | 1d | not started |
| 09 | [Sheets mirror](features/09-sheets-mirror/feature.md) | 0.5d | not started |

13.5 person-days, plus 1 day of adversarial rehearsal, against the 24 the
[phase chart](diagrams/Homies-Gantt-Simple.excalidraw) budgets for weeks 1–3.

### Beyond the demo

| # | Feature | Est. | State |
|---|---|---|---|
| 10 | [Outbound debt follow-up](features/10-debt-followup/feature.md) | 4d | prompt drafted |
| 11 | [WhatsApp bot](features/11-whatsapp-bot/feature.md) | 3d | live on the Meta test number, through Chatwoot |
| 12 | [Chatwoot inbox](features/12-chatwoot/feature.md) | 2d | live in the message path since 21 Aug |
| 13 | [Dashboard](features/13-dashboard/feature.md) | 3d | live on Vercel |
| 14 | [One call per resident](features/14-one-call-per-resident/feature.md) | 1d | view + demo, no runner by decision |
| 15 | [Call button](features/15-call-button/feature.md) | 1d | built 25 Aug; waits for the Israeli number and a PIN in Vercel |
| 16 | [Human handover](features/16-human-handover/feature.md) | 1d | built and wired live 3 Sep; pages a department team in Chatwoot; waits for the seats |
| 17 | [Name and number before a ticket](features/17-name-before-ticket/feature.md) | 2d | live on the phone line 22 Oct (Homies' updated spec, section 1); WhatsApp (Plan B) not built |
| 18 | [Who answers on the 208 line](features/18-dialer-routing/feature.md) | 1d | LIVE 25 Oct, 15:30 UTC (function v130); the first real calls are Ido's |
| 19 | [WhatsApp sandbox](features/19-whatsapp-sandbox/feature.md) | 2d | built 26 Oct, production fingerprint unchanged; the paid acceptance run waits on the owner's go. An independent copy (Chatwoot account 3 in Hebrew, three n8n copies, `debt-tools-sandbox`, a local chat page) running Yariv's section 6 changes |
| 20 | [Dialer test on the dashboard](features/20-dialer-test/feature.md) | 0.5d | page LIVE 28 Oct on `/dialer` (`main` `c97eca3`); connected to Tokomni since the 12:33 UTC redeploy; **since 25 Nov at `/dialer/test`**, the second tab of feature 23's dialer |
| 21 | [Moving to UChat, if ever needed](features/21-uchat-migration/feature.md) | 13-19d | prepared 3 Nov; **the UChat version of the bot is built (3 Nov)**: the live bot regenerated with UChat in front through a Chatwoot-speaking translator (`scripts/n8n_uchat.py`), live tools, test phones only; waits for the "Michael" sub flow in UChat's dashboard. No number moved |
| 22 | [CI/CD: checks before `main`, the function deploys from `main`](features/22-ci-cd/feature.md) | 0.5d | **LIVE 5 Nov**: `checks` in front of `main` (protected, admins included), the function deploys itself from `main` code-only (v143 the first); PR #1 `33651ba`, PR #2 `46bae91` |
| 23 | [The dialer on the dashboard](features/23-dialer/feature.md) | 1d | **LIVE 25 Nov** (PR #23, `main` `6cb70ec`): `/dialer` lists who owes, staff tick tenants and the function calls them through Omni's dialer one at a time (migration 043 applied, the function's Tokomni pair set); the first real press is owed |
| 26 | [The chat shortcut: from OXS to the tenant's chat](features/26-oxs-chat-shortcut/feature.md) | 1d | built 6 Dec, 15 browser checks green: OXS's WhatsApp icon opens the tenant's chat in Chatwoot (or their contact page, or a new contact), and a PDF becomes a 7-day link for the `homies_document_he` template; **the link endpoint LIVE 6 Dec** (PR #51, `main` `1c78b22`), the extension once loaded on the staff computers (`local/homies-chat-shortcut.zip`) |
| 27 | [Message a tenant from the dashboard](features/27-dashboard-message/feature.md) | 0.5d | **LIVE 9 Dec** (PRs #57-#59, function v190): the Tenants page's button opens the tenant's WhatsApp chat in Chatwoot |
| 28 | [Chatwoot inside the dashboard](features/28-chats-in-dashboard/feature.md) | 1d | built 27 Dec, on a private test page (the branch's preview on Vercel), not live: the Chats page is Chatwoot itself, whole, on the dashboard's address |

Feature 11 is inbound support on WhatsApp, in Hebrew, reusing the tool webhook
the voice agents already call. Everything but the channel is written and
verified; the model key is in and a full request has been served against it, so
what remains is a Meta developer app. `python scripts/n8n_whatsapp.py` prints
exactly which values it is waiting for.

Feature 10 is **Phase 7 work, weeks 6–8** — it is not part of the week-3 demo,
and features 01–09 are written against inbound intake. It was drafted early
because four real collection recordings arrived and the reasoning was worth
capturing while they were fresh. Its prompt is the only spoken-behaviour document
in the repo, and it needs a schema (`004`) that does not exist yet.

## Credentials

None, ever, in this directory or any other tracked file. Keys live in the n8n
credential store, in environment variables, or in a password manager. Three keys
were pasted in plaintext during design and must be treated as compromised until
rotated: Telnyx, Retell, Vapi.
