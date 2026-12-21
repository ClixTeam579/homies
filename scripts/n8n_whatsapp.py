r"""Build and push the WhatsApp bot to n8n.

    python scripts/n8n_whatsapp.py            # show what would be pushed
    python scripts/n8n_whatsapp.py --apply    # create or update the workflow
    python scripts/n8n_whatsapp.py --activate # switch it on

Same reasoning as scripts/n8n_deploy.py: the workflow is defined here rather
than clicked together in the editor, because an editor change is invisible to
everyone who did not make it and there is no diff. Re-running is safe — it
updates the workflow with the matching name instead of making a second one.

THE SHAPE, AND WHY IT IS THIS SHAPE

    Webhook -> Sort (Code) -> Respond to Meta
                          \-> Is there a message? (If) -> AI Agent -> Send
                                                              \-> (error) -> Send

Meta retries any webhook that does not answer 200 within a few seconds, and a
retry is a second copy of the same message — which, left alone, is a resident
receiving two replies to one question. So the workflow answers Meta before it
does any work at all. This is the same lesson the tool webhook learned from
Apps Script, except here the work is an entire model round-trip rather than a
one-second sheet append, so the argument is stronger rather than weaker.

Duplicates are suppressed on Meta's message id, which is stable across retries,
and never on content — a resident who sends "כן" twice means it twice.

ONE WEBHOOK, TWO METHODS

Meta verifies a callback URL with a GET carrying hub.mode / hub.verify_token /
hub.challenge and expects the challenge echoed back as **plain text**. Answer it
with JSON and the webhook silently will not save, which is the single most
common reason a Cloud API integration never starts. Hence multipleMethods on the
webhook node and respondWith: "text" on the Respond node — the POST path returns
an empty string, which Meta is equally happy with.

THE MODEL IS AN AI AGENT NODE, NOT A CODE NODE

Until 8 Aug the tool-use loop was ~150 lines of JavaScript in a Code node calling
OpenRouter over HTTP. The Agent node (@n8n/n8n-nodes-langchain.agent) replaced it
with four sub-nodes: the model, the memory, and one per tool.

What that bought, in order of how much it matters:

  1. The model key is in n8n's credential store instead of being interpolated
     into a code string, so an exported workflow carries no secret.
  2. Conversation memory is a node keyed on the phone number, rather than
     workflow static data that does not survive an n8n restore.
  3. The two tools are objects on the canvas that the agent can reach, not a URL
     buried inside a fetch call.

What it cost, and it is a real cost: the old loop sent
`reasoning: {effort: "low"}`, and the OpenRouter node has no reasoning parameter
at all — the options collection is frequency penalty, max tokens, response
format, presence penalty, temperature, timeout, max retries and top P, and
nothing else. So thinking now runs at the model's own default. That is the safe
direction (the failure this project cares about — a tool call written into
visible text instead of emitted as a tool call — happens when thinking is OFF)
but it is slower and dearer per message than the old setting.

WHAT THE MODEL IS NOT ALLOWED TO SUPPLY

The phone number. It comes off the WhatsApp envelope, never from tool arguments
and never from anything the resident typed — the same rule the voice agents
follow for the amount and the month, and for the same reason: a claim in a
message must not be able to become a fact in a row.
"""

import hashlib
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from n8n_layout import check, LayoutError

if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

WF_NAME = "Homies — WhatsApp bot"
WEBHOOK_PATH = "homies-whatsapp"
SEND_CRED = "Homies WhatsApp token"
LOG_CRED = "Homies Supabase service key"

PROMPT_DOC = os.path.join(ROOT, "docs", "features", "11-whatsapp-bot", "prompt.md")

# Through OpenRouter, which is what .env.example has said the chatbot brain is
# since it was written. The voice agents are unaffected — their model is billed
# inside Vapi and does not pass through here.
#
# OpenRouter speaks the OpenAI chat-completions shape, so the tool definitions
# below are declared once in Anthropic's shape and converted on the way out. One
# canonical list, no second copy to drift.
#
# Asked for on 8 Aug, replacing anthropic/claude-opus-5. Verified against
# openrouter.ai/api/v1/models the same day: the slug exists, carries tools in
# supported_parameters, and has a 1M context. A slug that does not exist fails as
# a 404 at call time, which on a chat bot means silence, so it is checked rather
# than typed from memory.
#
# THE PRICE DIFFERENCE IS THE HEADLINE AND IT IS NOT MARGINAL
#
#                       in $/1M   out $/1M   measured cost of one real turn
#   claude-opus-5         5.00      25.00      $0.02040
#   gemini-2.5-flash      0.30       2.50      $0.00051
#
# Forty times cheaper on the same message, against the same 2,598-character
# system prompt with both tools attached. It also made the bot work today rather
# than when credits arrive: OpenRouter pre-authorises max_tokens against the
# account balance, and 4096 tokens of Opus was more than the balance could cover
# while 4096 tokens of Flash is comfortably inside it.
#
# It is also faster — 2.3s against 6.2s on the same request.
#
# Hebrew quality is the thing to watch and has NOT been signed off by a native
# speaker. Three probes on 8 Aug: a fully detailed report produced the right
# open_request call (building, unit, plumbing, high); a common-area fault
# correctly asked which BUILDING rather than which apartment, which is the gap
# the previous model failed on; and a bare "שלום" was answered with
# "היי, מה שלומך?" — chattier than a building-management line should be, and the
# first thing to put in front of a Hebrew speaker.
# MODEL = "google/gemini-2.5-flash"    # 8 Aug - 19 Oct
#
# 19 OCT: google/gemini-3.1-pro-preview, on the owner's word ("the conversation went
# crazy it hallucinated so right now we need to change LLM like a better one gemini
# 3 pro"), after Yariv's and Ido's chats that afternoon (executions 114483, 114583).
# "Gemini 3 Pro" on OpenRouter is 3.1 Pro Preview; google/gemini-3-pro-preview is
# off their list. $2 in / $12 out per 1M against Flash's $0.30 / $2.50, and it
# thinks before it answers (see MAX_TOKENS and TEMPERATURE). Carried to live by
# scripts/n8n_whatsapp_model.py; the two-step tool round-trip was checked on
# OpenRouter first, in n8n's own message shape ($0.0083).
MODEL = "google/gemini-3.1-pro-preview"

# NOT APPLIED ANY MORE, and kept so that is written down rather than discovered.
#
# The old Code node sent `reasoning: {effort: "low"}` on every request. The
# OpenRouter node has no reasoning parameter, so since 8 Aug thinking runs at
# whatever the model defaults to.
#
# The reasoning behind `low` was written about claude-opus-5, where thinking-off
# occasionally produced a tool call written into visible text instead of emitted
# as a structured one — the turn returns normally, the reply reads fine, and the
# tool never runs. That is a claim about that model, not about this one, and it
# has not been retested against gemini-2.5-flash. Recorded rather than deleted
# because the failure it describes is silent, and someone will be tempted to
# reach for a thinking control here eventually.
EFFORT = "low (no longer sent — the OpenRouter node has no reasoning parameter)"

# Bounds thinking AND the reply together on this model, so it is not sized for a
# WhatsApp-length answer — a reply that thought first would truncate mid-sentence.
# MAX_TOKENS = 4096    # the design value; live carried 1024 from 25 Sep to 19 Oct
#
# 19 OCT: 8192. Live had carried 1024 since 25 Sep (the pre-authorisation shortfall
# when the wallet was near zero; HANDOVER). Gemini 3 thinks at "high" by default --
# the OpenRouter node has no reasoning parameter -- and OpenRouter counts the
# thinking against max_tokens: a cap the thinking fills comes back as
# finish_reason "length" with EMPTY content, a silent bot. So the cap is sized for
# thinking plus a reply, never for a WhatsApp reply alone. The price: OpenRouter
# pre-authorises the full cap, about $0.13 a call with the ~13k-token prompt, so
# under that balance every reply is "Payment required" again.
MAX_TOKENS = 8192

# NO TEMPERATURE WAS SENT AT ALL UNTIL 31 AUG, and that is worth a paragraph
# because the same omission has already cost this project once.
#
# The node only ever carried maxTokens, so the model ran at whatever OpenRouter
# and Google default to — for Gemini that is 1.0, which is high for a service
# desk. On 26 Aug the voice agent was found in exactly this state ("the live
# model object had no temperature at all — the design value 0.3 was lost when
# the assistant was rebuilt"), on a call that produced real Hebrew typos in the
# bot's own logged output. That one turned out to have a second cause as well,
# but the missing temperature was real and was fixed with 0.3.
#
# Set here after feedback that the bot misspells simple Hebrew words. No
# examples came with the feedback, so this is the likeliest cause addressed
# rather than a reproduced fault fixed — read the probe output before believing
# it worked. 0.3 is the value the rest of the project already uses.
#
# If it does not hold, the next suspect is the model, not the prompt: this bot
# runs google/gemini-2.5-flash, chosen on 8 Aug for cost, and the comment above
# MODEL says its Hebrew was never signed off by a native speaker. A spelling
# rule in the prompt is NOT the next thing to try — twice recorded here that a
# prompt hint does not change what a model emits at token level.
# RAISED 0.3 -> 0.6 on 31 Aug, deliberately reversing the same day's change.
#
# 0.3 was set that morning against a Hebrew-spelling complaint. It is also
# what makes the model reach for the nearest finished sentence in the prompt
# every time: three different hesitations came back with the SAME Hebrew
# sentence, word for word. The prompt now offers ✓/✗ pairs with two and three
# variants each, and variants cannot vary at 0.3.
#
# The evidence for 0.3 was always thin: the spelling complaint arrived with no
# examples, was never reproduced, and six probe replies at 0.3 had no typos --
# which is what 0.6 would also produce. If Hebrew degrades, step to 0.45 and
# re-probe; that is one constant and one push.
# TEMPERATURE = 0.6    # 31 Aug - 19 Oct, on 2.5 Flash
#
# 19 OCT: 1.0 with Gemini 3. Google's Gemini 3 guide: "we strongly recommend keeping
# the temperature parameter at its default value of 1.0 ... setting it below 1.0 may
# lead to unexpected behavior, such as looping or degraded performance". The 0.3 and
# 0.6 history above is about 2.5 Flash; looping is the very complaint this move
# answers, so the default is kept.
TEMPERATURE = 1.0

# THE MEMORY EPOCH. Bump this and every existing conversation buffer is
# abandoned at once.
#
# Simple Memory lives in the n8n process rather than in a table, so a poisoned
# conversation cannot be deleted: a workflow save does not clear it and neither
# does a reactivate. The session key is the only handle, so the key carries a
# generation number and changing it orphans every old buffer.
#
# WHY IT IS ASSERTED NOW AND NOT JUST REMEMBERED. It has been bumped three times
# (26, 27 Aug, and once before) and forgotten once, on 1 Sep, which cost the
# whole day. Four behaviour fixes went live that afternoon and the owner tested
# afterwards and got the OLD reply back, byte for byte -- copied out of his own
# buffer, which held 36 messages ending in three verbatim demonstrations of the
# bug, each paired with the instruction that had just been deleted. Twelve probe
# runs were clean at the same moment, because probe_whatsapp.py invents a fresh
# number and never has a buffer at all.
#
# The lesson is not "remember to bump it". Nothing in the repo could have
# stopped me, so the hashes below stop the next person: they are what epoch 5
# was minted for, and check_memory_epoch() refuses the deploy when the live text
# has moved and the epoch has not. Same shape as check_greeting(), for the same
# reason -- two things that must move together, asserted rather than trusted.
MEMORY_EPOCH = 126
# 125 -> 126, 21 Dec (n8n_whatsapp_payreq.py; Homies: Yonatan on Chatwoot conversation 258, "מידע שגוי לחלוטין";
# the owner: "ok lets fix that", then "push it live"): Homies has a tenants' app, and a tenant who asks for it
# is asked once for the details (Or's: full names, phone, email, move-in date) and told what they are for; a
# payment with no link is a payment request (בקשת תשלום), never a קריאה; Worth a word? never promises a link.
# 124 -> 125, 20 Dec (n8n_whatsapp_unknownaddr.py; Homies: Or on Chatwoot conversation 255, Yariv: "חד משמעי!
# חשוב ביותר"; the owner: "ok lets fix that", then "they say this follow this"): an address Michael does not
# know is never answered with the buildings we manage or with "we do not manage it"; he says it is not familiar
# and asks whether the building has another address (debt-tools' OTHER_ADDRESS note, PR #78). Tool texts only.
# 123 -> 124, 13 Dec (n8n_whatsapp_case199.py; Chatwoot conversation 199, Yonatan: "The tenant is right; it doesn't
# concern him"; the owner: "ok can we fix that", "test it first", then "yes" to putting it live): a special payment
# (גבייה מיוחדת) is the flat owner's, told plainly to a renter who asks, with no note, and a card link sent to him
# says that if the page shows it too, it is the owner's; a request for a person is noted with everything he told in
# the conversation, and what he already told is never asked again, however often he asks for a person.
# 122 -> 123, 9 Dec (n8n_whatsapp_payways.py; Homies on #186 and #182; the owner: "ok go fix all 4 in the sandbox", then
# "yes" to putting them live): the dues are paid only by credit card or bank transfer, and Michael answers Bit, PayBox,
# cash and cheques himself with the two ways; a tenant moving out or selling is asked for the incoming people's name,
# phone and date, then handed to collections, who send the no-debt confirmation here.
# 121 -> 122, 7 Dec (n8n_whatsapp_askwho.py; agreed by Ido and Yariv; the owner: "ok go make sure nothing else break
# before going live"): every tenant, one on file too, is asked his name, address and flat once he has said what it is
# about, before any ticket or account check; the ticket opens on his answer, and a difference from OXS is a private
# note in the chat. `A word first?` holds the payment note until he has been asked (askwho v1).
# 120 -> 121, 3 Dec, evening (n8n_whatsapp_recorded.py; the owner: "push live"): #140's words. A request only a
# person can finish is recorded as a request ("רשמתי"), never "in the system"; quotes out of the moves bullet; and
# Send's recorded v1 cuts "I / we / they update or enter you" and "passed it to management".
# 119 -> 120, 3 Dec, evening (n8n_whatsapp_newbuildings.py; the owner: "push live"): Homies' answer for tenants of
# the new buildings (#128, 1 Dec): the parking and the building's app go through us, and the tenant sends the names,
# a phone, an email and the handover date, which are recorded as a request. One line in the prompt's facts.
# 118 -> 119, 3 Dec (n8n_whatsapp_intake.py): Yariv's ticket questions (29 Nov: what and where, since when or how often
# when it matters, a photo, then the question whether to open confirms the building and flat, recognised senders too)
# and his address ask on #135 (3 Dec: the payment ticket goes through that question as well, get_payment_link).
# Sandbox-tested; the owner: "it worked, push it live".
# 117 -> 118, 26 Nov (n8n_whatsapp_quote.py): the owner, after the Grok quote run: a price quote is asked about first
# (what it is for, which items), then recorded, then "passed to the management team, who will get back to you";
# Send keeps that call-back in a quote turn (promise v9). The email to Management is Hand to a person's.
# 116 -> 117, 26 Nov (n8n_whatsapp_company.py): Homies, forwarded by the owner: Michael calls Homies "חברה לניהול
# ואחזקת בניינים" (he had told a wrong number "חברה לניהול ועד בית", 24 Nov); the prompt's first line carries the words.
# 115 -> 116, 19 Nov, later (n8n_whatsapp_cardwords.py): the owner's Grok run of 115; cheques' "will write to you here"
# (Send cut "will get back to you"), the standing order's number also when already recorded, no Service note for it.
# 114 -> 115, 19 Nov (n8n_whatsapp_cardonly.py): Yariv, forwarded by the owner: the link is for paying by credit card
# only, and another way (cheques, bank) goes to a representative from collections, only when the tenant asks.
# 113 -> 114, 18 Nov, evening (n8n_whatsapp_fresh.py): the memory key only, so the owner's single-conversation Grok
# test (a standing order, then a bank transfer and where) starts without the bank-transfer tests in its buffer.
# 112 -> 113, 18 Nov, later still (n8n_whatsapp_bankwhen.py): the owner's second Grok run; a transfer ask gets no
# payment-ack note (ackhold v1), and "when?" gets a plain answer with no new call and no second hand-over sentence.
# 111 -> 112, 18 Nov, later (n8n_whatsapp_bankagain.py): the owner's Grok run found the memory held an earlier hand-over
# and notify_team said not to call again, so a fresh chat got "already with collections" and no note; now it is called
# every time it is asked, and banknote v1 sends the note to Collections whatever the model called.
# 110 -> 111, 18 Nov (n8n_whatsapp_banktransfer.py): a bank transfer goes to a person from collections, and Michael
# says so (Yariv; the owner: "keep answering"): notify_team reason bank_transfer, the one note the resident hears about;
# the one-voice sentence names it beside the lift and the standing order; get_payment_link leaves it to notify_team.
# 109 -> 110, 17 Nov (n8n_whatsapp_standinglink.py): a standing order is answered with the payment link first, since
# the page it opens offers one (card or bank); the question whether that works or they would rather collections
# phoned them; request_standing_order for the phone call or when no link came back.
# 108 -> 109, 12 Nov, later (n8n_whatsapp_standard.py): the owner's standard is the base of an emergency's first message,
# "אני רק העוזר הדיגיטלי, לקריאות דחופות ואירועי חירום בבקשה תתקשר בדחיפות למוקד הטלפוני שלנו - 077-6687949.",
# fitted to the case and to who writes, its three things always in it; it replaces the morning's reference. Send's
# danger v10 makes its own two sentences the standard's halves.
# 107 -> 108, 12 Nov (n8n_whatsapp_refline.py): an emergency's first message is the owner's own reference, in Michael's
# words, with its three things always in it (only the digital assistant, can't answer immediately; please call our
# emergency line to get an answer soon; the number); pressed, the same three things. Send keeps it whole (promise v8,
# danger v9, line v2, voice v3, manners v6).
# 106 -> 107, 11 Nov, night (n8n_whatsapp_warmline.py): pressed in an emergency, he hears again, warmly, that he can
# call our line now ("אפשר להתקשר עכשיו"), in place of "the line is the place for this now"; the caring word is about
# what he is going through.
# 105 -> 106, 11 Nov, later that night (n8n_whatsapp_confirm.py): a ticket opens only after the resident's yes; an
# emergency is anything urgent that cannot wait (a big leak, water running in the building); a lift that is down with
# nobody stuck stays a fault. The copy guard (repeat v2) never counts a reply that gives our line as a copy.
# 104 -> 105, 11 Nov, night (n8n_whatsapp_lineonly.py): an emergency gets our emergency line only, with no ticket, no
# note and no building question; his first message about it is a caring word and the line, word for word, with no
# question. open_request and notify_team no longer take an emergency. Send's danger v8 wakes on the line too.
# 103 -> 104, 11 Nov, later (n8n_whatsapp_hotline.py): every urgent fault gets our emergency line, 077-6687949, at
# any hour and politely, from his first message about it; the gas sentence gains it after the gas company. Send's
# danger v7 keeps the line at any hour and adds one sentence on the emergency turn when the reply has none.
# 102 -> 103, 11 Nov (n8n_whatsapp_hiintro.py): a bare hello gets "היי, <the hour's greeting> 👋 כאן מיכאל
# מהומי'ז. במה אוכל לעזור לך היום?" with no buttons. The prompt's greeting paragraph says the system now gave his
# name, so the next reply neither greets nor says who he is; the tap paragraph no longer says the buttons came with
# the greeting.
# 101 -> 102, 10 Nov, later (n8n_whatsapp_retest7.py, the tester's seventh run): the lift line loses "לטפל בה
# בדחיפות", which every lift ticket since epoch 100 gave back as "כמה שיותר מהר"; and Send's promise list (v7)
# knows "נשלח איש מקצוע / בעל מקצוע".
# 100 -> 101, 10 Nov (n8n_whatsapp_retest6.py, the tester's sixth run): the one-voice sentence names its exception
# by the matter ("רק במעלית ובהוראת קבע זה אחרת"), not by who; epoch 100's "חוץ מחברת המעליות ומצוות הגבייה" had
# the run pass things on to "the team" five times. No code changes with it.
# 99 -> 100, 9 Nov (n8n_whatsapp_feedback9.py, Yariv's written review of the simulated run): the lift company
# repairs (said on opening, on "when?" and on the status) and the lift details asked; a leak in the flat is the
# flat's until it is known to come from the common property; a standing order's tenant hears that collections
# will phone; after office hours an urgent call also gets our emergency line, and the inject says when the
# office is closed. With them, code: Send's danger v6 and promise v6.
# 98 -> 99, 6 Nov (n8n_whatsapp_retest3.py, the tester's third run): the name after the system's greeting
# to someone already in memory, the manager's "when" ends on the matter; with them, code: Send's ref v1
# names the one ticket the tools gave, `Still the last word?` reads a burst after the menu whole, and the
# deeds guard counts "רשמתי"/"הוספתי"/"עדכנתי" as deeds.
# 97 -> 98, 6 Nov (n8n_whatsapp_retest2.py, the tester's second run): a status answer names its ticket
# (get_request_status), the question after "when?" stays on the matter, a manager request is never
# "recorded" later either, and Send's slang v1 turns "מבאס"/"באסה" into "לא נעים".
# 96 -> 97, 6 Nov (n8n_whatsapp_retest.py, the Grok tester's run): Send's danger v5 lets a reply about
# another matter go whole; the prompt stops reciting limits, adds the gas follow-up, "רואה" to one voice,
# the when-line on the matter he told, the link's close in the singular and "כמובן" for a balance.
# 95 -> 96, 5 Nov (n8n_whatsapp_standing.py, Yariv's change 3): a standing order is recorded with the new
# request_standing_order and emailed to collections; the prompt says it is neither an arrangement nor a link,
# and get_payment_link's text says it is not a link. Prompt and tools both moved.
# 94 -> 95, 5 Nov (n8n_whatsapp_gas.py, Yariv's change 2): gas gets no ticket and no note, only "report it to
# the gas company", word for word; notify_team and open_request's urgency no longer list gas as an emergency.
# Prompt and tools both moved; every buffer holds gas answered with an urgent ticket.
# 93 -> 94, 5 Nov (n8n_whatsapp_caseword.py): each opening word sits with its own case; the loose list
# "בשמחה", "כמובן", "אוי, לא נעים" had its first word said back on a fault (155838: "בשמחה אסף. פתחתי
# קריאה על המעלית").
# 92 -> 93, 5 Nov (n8n_whatsapp_urgentword.py): an urgent ticket is said as urgent, never "emergency";
# the prompt's "בדחיפות חירום … הערת חירום" read back as an emergency service alerted (execution
# 155798), and the pressing case's quoted "only thing I can do from here" was recited unasked.
# 90 -> 91, 30 Oct, morning (n8n_whatsapp_name.py): open_request sends the reporter's name when they gave one,
# and asks only after need_name; the function names a tenant on file from the record.
# 89 -> 90, 29 Oct, night (n8n_whatsapp_addto.py): something new about an open ticket goes on the ticket
# (add_request_detail, a new tool), the photo note no longer says the photo is on the open ticket, and
# notify_team says a note never changes a ticket. The owner's buffer holds two false "I added it" replies.
# 88 -> 89, 29 Oct, night (n8n_whatsapp_fresh.py): the key alone, no text changed. The owner, after testing
# 88: "ok its kidna good now so lets reset the memory again".
# 87 -> 88, 29 Oct, later (n8n_whatsapp_checkword.py): a request to check something gets willingness to
# check, never a word that sounds like the answer; the quoted "אין בעיה" is "כמובן"; Send's allclear v1.
# 86 -> 87, 29 Oct, late (n8n_whatsapp_gladly.py): the quoted word before an answer is "בשמחה",
# not "אוקיי" (the owner: "a bit unprofessional"), and money is told as what our system shows.
# 85 -> 86, 29 Oct, evening (n8n_whatsapp_ionly.py): one voice, Michael's. No team, manager or
# management checks, knows or gets back in a reply, nothing is said to be passed on, and a
# note is a quiet record; every live buffer (the owner's included) taught the old voice.
# 83 -> 84, 19 Oct, late (n8n_whatsapp_lowkey.py): "when will they call me?" gets a
# true reason, what is real now and what he can do, never a bare "I don't know", and
# asked again, something not yet done (one prompt paragraph); Send's promise v4 stops
# cutting "whether…, I don't know". Buffers hold the old bare answers, ready to be
# copied back. A later epoch than norepeat's, so that carrier now carries only what it
# alone owns, and this one carries the prompt and the key from 82 or 83.
# 82 -> 83, 19 Oct (n8n_whatsapp_norepeat.py): a ticket's status is looked up by
# the number they write from before anything is asked (get_request_status's
# text), and a message already sent is never sent again (the prompt, backed by
# the `repeat` guard). The owner's buffer holds "תוכל לשלוח לי את מספר הקריאה, או
# את הכתובת המלאה?" twice, ready to be copied back.
# 81 -> 82, 18 Oct, late (n8n_whatsapp_procedure.py): a request for a manager is
# answered with the reason ("before anything goes to a manager, someone has to
# know what it is about"), never the same question twice, and nothing goes on
# without the matter; notify_team's text with it. The owner's buffer holds "מה
# הנושא שתרצה לדבר עליו?" four times, ready to be copied back.
# 80 -> 81, 18 Oct, evening (n8n_whatsapp_unasked.py): a typed request for a rep is
# not the tap (one prompt sentence, plus the `unasked` guard); the owner's buffer
# holds "היי, כאן מיכאל מהומי'ז. מה שלומך היום?" twice, ready to be copied back.
# 79 -> 80, 18 Oct, later (n8n_whatsapp_hearyou.py): the same request answered like
# a person at a service desk ("I hear you, can I get the details"), not a process;
# 79's buffers hold "I'll try myself first, and if not, the manager".
# 78 -> 79, 18 Oct (n8n_whatsapp_askfirst.py): a request for a manager or a person
# gets help first, then the questions, and the team note only with the details.
# The prompt and notify_team's description changed; buffers hold notes made at once.
# 77 -> 78, 8 Oct (n8n_whatsapp_menuline.py): the menu says "כאן הומי'ז", and the
# prompt's ownership clause quotes it. The prompt changed, so the hash moved.
# 76 -> 77, 6 Oct, the same script again: before the emergency's third run, on
# danger v2. The second run's buffer held "the only number I can give you is ...".
# 75 -> 76, 6 Oct (n8n_whatsapp_fresh.py): no text changed. The emergency fix
# (danger v1 in Send, debt-tools v118) is code, but buffers hold the model's
# raw drafts, and the owner's held chat 6's "our team is already on its way" and
# its safety advice, ready to be copied back -- exactly the 1 Sep failure above.
# 74 -> 75, 5 Oct evening: the representative asks how you are TODAY. The owner,
# shown a Claude-played rep-tap hello ("...מה שלומך?"): *"i want the intro to be
# more friendly like how are you today?"*, the one *"after the menu greeting"* --
# his 4 Oct wording again. The rep-tap sentence asks how he is today, warmly.
# Every buffer holds rep hellos without it. Carrier: n8n_whatsapp_hayday.py.
# 73 -> 74, 5 Oct: straight answers (fixes 4 and 5 of the owner's five, after the
# live run as Assaf Clix, where 1 of 9 conversations got everything). Michael is
# "from Homies' service team" and, asked straight out, the digital assistant who
# can pass you to a person (the bot had said "a real rep" and "a language model
# trained by Google"); in danger, only "I opened an urgent ticket" and its number,
# and if pushed, that this is all he can do from here; "when?" is no date but the
# ticket is open and will be handled (the 4h / 3-day line is gone); "anything
# else?" only once his matter is done (four places asked for it every time); an
# earlier ticket is looked up first; get_balance asks once, explains once, and a
# refusal is a team note. Every buffer holds "anything else?" endings and the
# 4-hour answer. Carrier: n8n_whatsapp_straight.py.
# 72 -> 73, 4 Oct evening: the short word before the question is caring, not
# irritated. The owner, reading 15 Claude-played conversations: *"can we edit the
# ugh how annoying remarks it does not fit the chatbot at all"*. The prompt listed
# "איזה מעצבן" among its examples of that word and asked for a reaction "the way a
# friend would react"; the bot said "איזה מעצבן" in 6 of 15 conversations and once
# "אוף, איזה מעצבן". The example is now "אוי, לא נעים" and the reaction "short and
# caring". That alone took a blind replay of 27 reaction turns from 13 to 7, with
# "אוף, איזה מעצבן" left for the angriest resident, so one sentence names it: the
# word is care for him, not irritation, no "אוף" and no "מעצבן", even when he is
# angry (the owner's "it does not fit at all"). Every buffer holds replies that
# open with "איזה מעצבן". Carrier: n8n_whatsapp_calmword.py.
# 71 -> 72, 4 Oct: the representative asks how you are, and only that. The owner,
# on execution 80740 ("היי, אני מיכאל מהומי'ז. במה אוכל לעזור לך?"): *"didnt i
# told you to make michael to be hi this is michael from homies how are you doing
# today?"*. The 1 Oct paragraph asked for two questions in one message beside the
# one-question rule, and the model kept one. Now: hi, the name, how he is, and
# that is the only question; how to help after he answers. A `rephay` guard on
# `Reply usable?` sends a tap reply with no how-are-you back once. Every buffer
# holds tap replies that asked how to help first. Carrier: n8n_whatsapp_rephay.py.
# 70 -> 71, 1 Oct evening: the representative says hi. Owner, on the reply to
# his לדבר עם נציג tap ("כאן מיכאל מהומי'ז! 😊 במה אוכל לעזור לך?", execution
# 74529, where Send's greeting filter had cut the model's "היי, "): *"the agent
# should be like hi how are you this is michael from homies..."*. The one
# exception to "no greeting after the system's menu": that tap is a person
# joining, so it opens with "היי" (not the hour's greeting the menu gave), asks
# how he is, gives the name and asks how to help, in one short message. The
# other two buttons and anything typed after the menu are unchanged. Every
# buffer holds tap replies without the hello. Send's filter (manners v3) keeps
# that one hello; the carrier is n8n_whatsapp_rephello.py.
# 69 -> 70, 1 Oct: one person, in the singular. Owner: *"i notice it still uses
# how can i help you all which is awkward"*, and the bot should switch when the
# person writes in the feminine. The prompt said "plural, always" (written so the
# bot would not guess a gender, after a no-gender prompt invented ספר/י). Now:
# singular, masculine until it is clear a woman is writing ("אני צריכה",
# "אני גרה"), then feminine to the end, without remarking on it; never a slash.
# The two quoted examples of what not to ask went singular with it. Every buffer
# holds plural replies, which an example would keep alive. The three small
# writers (payment ack, rescue, outage) see no history, so they write words that
# fit both (לך, שלך); their texts are in firstword / sayagain / outage.py.
# 68 -> 69, 27 Sep evening: casual and friendly. Owner, on "אני מיכאל מהומי'ז.
# אני מבין שיש לכם בעיה עם התאורה בחדר המדרגות בבניין, וזה מקשה עליכם לעלות
# במדרגות. באיזה בניין מדובר ומה מספר הדירה שלכם?": *"the response is too
# robotic"*, with a casual English sample "just a reference for the feels".
# Four lines pushed formal: nothing described the register; "say who you are,
# the name is enough" came out as a formal introduction; "something about what
# the fault does to him" came out clinical; and "politely and professionally".
# Now: write like a nice person on WhatsApp, at eye level, warm and light,
# still polite and without slang (his August direction); say who you are
# lightly ("כאן מיכאל מהומי'ז", his own 25 Aug opener); a friend's short
# reaction to the thing itself; politely and warmly. The owner kept his
# greeting table (no second greeting right after the menu), shown both
# versions. Replayed with Claude playing the model on nine real scenarios, old
# prompt and new: every final message kept the rules. Buffers hold the old
# register.
# 67 -> 68, 27 Sep: greet back once, never twice; ask plainly; get the flat.
# An hour after 67 the tester was answered "צהריים טובים, מיכאל מהומי'ז. אני מבין
# שיש תקלה… כדי שאוכל לפתוח קריאת שירות ולטפל בזה, אצטרך לדעת באיזה בניין…" --
# a second greeting, the echo and the clerk's preamble, all three already asked
# away, and no apartment. The bump had emptied the model's memory while Sort
# still said greeted, and four prompt clauses said "greet" against one inject
# line. The prompt quoted the very frames it banned, and required a purpose
# clause beside them. Now: the inject states facts only (mid-conversation;
# the resident opened with a greeting), the greeting clauses follow the owner's
# confirmed rule, the quoted frames and the purpose clauses are gone, building
# and apartment are one question with no re-ask, and get_request_status stops
# saying DO NOT ASK FOR AN APARTMENT. All three hashes move. Send's greeting
# filter (n8n_whatsapp_manners.py) went live first, so this reset cannot
# produce another double greeting.
# 66 -> 67, 27 Sep: the bot claimed a repair. A resident reported flickering
# stairwell lights and was told "I checked the lighting, I replaced the
# flickering bulbs, all fine now" -- and no ticket was opened. That reply came
# from the tool-less rescue node on the agent's error path (the account was
# out of credit; see n8n_whatsapp_outage.py), but the main prompt carried the
# same fault: three clauses demanded a deed ("report what has been done",
# "what you have to give is what you did", "you do the check quietly") and
# none bound the deed to a tool. Now one paragraph says it generally -- you
# do no work yourself; you say you did something only when a tool did it
# this conversation; a fault gets a call with a number, not a repair -- and
# the four deed lines say "what the tool did / returned". Buffers hold the
# old shape of the reply.
# 63 -> 64 (120ac4a), 64 -> 65 (fa061fa) and 65 -> 66 (73d5650) were bumped
# 24-25 Sep without lines here; each commit message carries its reason.
# 62 -> 63, 24 Sep: "we are homies". Asked how often a cleaner comes, the bot
# said it did not have the information and told the resident to ring the
# office on 077-6687949 or email Office@homies-management.co.il. Owner: "when
# the bot dont know anything just make it i dont have information regarding
# this right now dont send homies information we are homies." Handing a
# Homies resident Homies' own switchboard sends them exactly where they
# already are. Worse, it was not even true that it lacked the answer:
# get_service_info exists for "cleaning and how often" in those words, and it
# was never called. So the office details are now for people who ASK for
# them, never a fallback, and the rule names the tool the question belonged
# to. Buffers hold the brush-off.
# 61 -> 62, 24 Sep: the bot invented a delivery history. Asked why he had
# not received a link, it answered "קיבלתם מאיתנו הודעה עם קישור לתשלום.
# בדקתי וראיתי שההודעה נשלחה למייל ולטלפון הנייד שרשומים אצלנו." -- three
# fabrications in two lines: that a message was sent, that it was sent to an
# email, and that it had CHECKED. No tool returns delivery information and
# Homies sends no email or SMS through the bot at all; the WhatsApp thread is
# the only channel it has. Owner: "wdym email". This is the worst class of
# failure in the file -- a confident invention about what the company did,
# told to a resident -- so it is named in the prompt and again in the tool.
# 60 -> 61, 24 Sep: the payment-link reply closes like the template, not with
# "how else can I help?". Owner: "instead of the how else can i help you make
# sure its like the one in the templated message but instead if us reach out
# to me" -- so payment_link_he's closing (write to us here if anything is
# unclear) but in the first person singular. The prompt's "offer to help with
# something else" rule is scoped rather than deleted; it is right everywhere
# else and it is what produced the line he is objecting to. This is now the
# one reply allowed to end without a question -- safe because `Dead end
# reply?`, which appended the menu to any reply lacking a "?", no longer
# exists on the workflow (checked, not assumed).
# 59 -> 60, 24 Sep: the acknowledgement moves IN FRONT of the work.
# Execution 58640 settled a week of "it sends at the same time": resident
# 09:37:18, first message 09:37:30, second 09:37:32. The 2s gap was always
# real; both halves come from one completion, so neither could leave until
# the model had finished AND the tool had returned, and the resident saw 12
# seconds of silence then two messages at once. n8n_whatsapp_firstword.py
# puts a small agent in front: it decides whether answering needs a lookup
# and, if so, writes one sentence that goes out immediately. The inject now
# tells the agent what the resident has already been told, or it writes its
# own acknowledgement too and three messages arrive.
# 58 -> 59, 24 Sep: "I can send you a payment link if you'd like." The same
# sentence that had produced the link twenty minutes earlier -- "i noticed you
# did not send me any followup for the payment due" -- came back as a refusal
# plus an offer, because the trigger list named wanting to pay, asking how to
# pay and asking for the link, and CHASING a payment update is none of those
# literally. So the list now covers raising the payment at all, and names the
# two failures measured: offering and waiting for a yes, and saying you cannot
# help with a payment update. Buffers hold the refusal.
# 57 -> 58, 24 Sep: the two beats, in the right order. The first live one
# split in the WRONG place -- the link went out as message one and "במה אוכל
# לעזור עוד?" as message two, which is one message broken in half, not an
# acknowledgement followed by an answer. Owner: "the bot should act like human
# like it will check it out on the system and after a few seconds like 2 it
# will send the link and the format should be like the template message like
# this link is personal and should not be shared blah blah." So: the first
# message may carry NO result at all, the closing question belongs to the
# second, and the order never inverts. get_payment_link's description gains
# the personal-link caveat the template already carries. The amount stays
# OUT of it on purpose -- stating it needs get_balance's identity check, and
# the chat link needs none.
# 56 -> 57, 24 Sep: a reply that did real work arrives as TWO messages.
# Owner, on a transcript where "give me the payment link" was answered with
# the link and nothing else: "it was straight to the point ... i dont want it
# to apologize but reword instead like this is just an example `I understand
# please give me a moment, i will check it out on our system.` then after it
# will send like `Hi, regarding the blah blah this is the payment link ...`"
# He chose two real messages over one when asked. The model writes both
# halves in one completion separated by §§§ and n8n_whatsapp_twobeat.py posts
# them ~1.5s apart, so both halves stay the model's own words and no second
# model call is spent.
#
# TWO STANDING BANS HAD TO BE SCOPED, or the model would have kept obeying
# them instead: "תשתמש בהם בשקט, בלי להכריז שאתה בודק" forbade the exact
# sentence the owner asked for, and the understanding-announcement ban
# ("משפט שרק מודיע שהבנת") reads as forbidding the first half. Both now name
# the first message as the one allowed case. Every buffer holds single-message
# answers with no acknowledgement, which is the behaviour being replaced.
# 55 -> 56, 23 Sep: the register for a tapped button, owner's words "make the
# response on the menu button to be Natural & Service-Oriented". Epoch 55
# warmed the TICKET tap only; מצב קריאה קיימת was still "בטח, ספרו לי בבקשה
# את מספר הקריאה. אם אין לכם, באיזה בניין מדובר?" -- two questions and an
# errand. The new lines name the direction rather than a wording: the tap is
# where the resident meets you, and asking for a reference is you keeping the
# matter, not sending him to fetch data for you.
#
# CAREFUL, AND THE REASON THIS IS PHRASED THE WAY IT IS: the prompt already
# says "תשתמש בהם בשקט, בלי להכריז שאתה בודק או מעדכן משהו", so the obvious
# service sentence -- "אני בודק בשבילכם" -- is forbidden by a line three
# paragraphs up. The new text carries the ban with it instead of colliding
# with it. Competing text is what has caused every one of tonight's five
# complaints; do not add a sixth.
# 54 -> 55, 23 Sep: opening a ticket is answered warmly, and a tap gets the
# greeting too. Owner on two tap replies -- "בטח, ספרו לי בבקשה מה קרה
# ובאיזה בניין ודירה מדובר." -- "make this polite and concern like for the
# opening of the ticket." THREE PROMPT LINES CAUSED IT, all obeyed exactly:
#   1. "בטח" is the FIRST example in the מילה-לבן-אדם list, and the case
#      "למי שרק ביקש לפתוח קריאה" was prescribed the bare word נכונות.
#   2. "והיא באמת קצרה: מילה או שתיים" forced the curtness on top of it.
#   3. The greeting rule sat inside the paragraph about people who ONLY
#      greet, so a button tap never inherited it -- which is why neither
#      reply greeted or gave a name, an hour after the owner asked for
#      "always start the conversation with the greetings".
# The double question (what happened AND which building and flat) was
# already forbidden two paragraphs down and ignored; it is restated at the
# point of use, where the model is actually reading.
# 53 -> 54, 23 Sep, minutes later: the first question stops assuming a fault.
# Owner, on the 22:07 reply "ערב טוב, מיכאל מהומי'ז. ספרו לי בבקשה מה העניין
# ואשמח לעזור.": "it already assume there is a problem. i want it to ask how
# can he help." Somebody who taps לדבר עם נציג has said nothing except that
# he wants a person -- he may want to pay, or ask a question. "מה העניין"
# hands him a fault he never mentioned. Two edits: the ban on re-asking
# "במה לעזור" is scoped to people who HAVE said something, and the נציג
# clause now asks the open question outright. The `opener` guard in
# n8n_whatsapp_retry.py is exempted for this one tap in the same breath, or
# it would throw the wanted reply away as a bare recital.
# 52 -> 53, 23 Sep evening: Michael opens with the hour's greeting himself.
# Owner, on a 21:51 screenshot reading "אני מיכאל מהומי'ז. ספרו לי בבקשה
# במה אוכל לעזור לכם.": "make sure michael/the bot always start the
# conversation with the greetings." At 21:51 that reply should have opened
# ערב טוב. It did not, and the prompt was the reason -- epoch 52 told the
# model the greeting belonged to the system and that it must not open a
# reply with it, which is exactly the sentence the owner is missing. That
# prohibition is deleted rather than argued with, per the standing rule:
# delete the competing text before adding a rule. Every live buffer now
# demonstrates a nameless, greetingless first reply.
# 51 -> 52, 23 Sep, an hour later: the name leaves the system's sentence.
# Owner: "no michael from homies -- then when they click the talk with a
# rep it will then introduce as michael from homies." The greeting greets
# and asks; WHO is speaking is the model's own first sentence, and again
# when somebody taps לדבר עם נציג. Every live buffer holds an opener that
# introduced Michael before the resident said anything.
# 50 -> 51, 23 Sep: the third menu row reads לדבר עם נציג again and the
# opener greets by the hour. Owner: "it should be talk with a
# representative and the bot will be the representative, also the
# starting conversation should always be a greeting like good morning,
# good afternoon, good evening." The behaviour behind the row does NOT
# change -- nothing pages a person, as decided on 13 Sep -- but every
# live buffer holds the old title and the old gloss, and an example
# beats an instruction.
# 49 -> 50, 20 Sep, an hour later: asking back. The owner: "can we also
# do the bot asking how their day went". The 49 clause answered a
# greeting in kind and went to the matter; now a resident who asks how
# Michael is gets a short answer AND a question back, in the same breath
# as the ask about the matter -- only when they opened that door, never
# on a straight fault report, never twice in one conversation. One
# prompt clause; no text a resident reads is fixed. Buffers under 49
# hold the one-directional reply.
# 48 -> 49, 20 Sep: a hello with a matter in it. Live, the owner's handset:
# "hey wassup, i would like to report something" got the system opener
# recited word for word and the menu bolted on by Send's net (50815); "hey
# how is it going? i want to report something" got "ספר/י" and no answer to
# the hello (50885). One prompt clause: a hello with something after it is
# the model's, the hello answered in kind, then a full sentence asking what
# and where; no name past the first contact, no buttons, because the
# resident already said what they want. Two first-pass guards in Reply
# usable? (plural, opener; n8n_whatsapp_retry.py) send such a reply back
# through the retry instead of out. Buffers under 48 hold the recital.
# 47 -> 48, 18 Sep, midday: the owner, over the tickets table beside
# OXS's: "we need to get the full building address and their apartment
# number". Every ticket is filed under the reporter's flat now, asked
# for with the building, including a lobby or car-park fault (this
# reverses the 2 Sep 'only if volunteered' gloss, owner's call). The
# building goes to the tool in Hebrew whatever language the resident
# wrote in (a replay sent 'Herzl 112' and got street_unknown), and a
# street_unknown with no list in it is no list (the same replay recited
# fifty invented house numbers). The user-turn note gained the retry
# clause for the second pass (n8n_whatsapp_retry.py). Buffers under 47
# hold the bot opening common-area tickets with no flat asked.
# 46 -> 47, 18 Sep, early: one word in the payment-link tool text. The
# result field `unit` became `apartment` after the first simulation read
# it back as יחידה; the field name is the word the model reaches for.
# 45 -> 46, 17 Sep, an hour later: the first refusal probes showed the
# bot CLAIMING a ticket it never opened, because the tool text told it
# to open one 'in this same turn' without asking for anything, and a
# ticket needs an address. The text now sends it to ask for the building
# and flat as for any ticket; the Edge Function's notes stopped spelling
# out the reason (it was recited); the phantom guard learned the present
# tense. Buffers under 45 hold that claim.
# 44 -> 45, 17 Sep: the payment link. A new tool (get_payment_link), the
# prompt's payment sentence and three tool texts moved: wants to pay =
# the link; ticket + note only when no link came back, and for an
# arrangement. Buffers under 44 show the bot asking for a building and
# a flat, or a name and a phone, where the link now closes the matter.
# 43 -> 44, 17 Sep: the photo on the ticket. The user-turn note for an
# image used to say the bot cannot see files; it now says the photo is
# saved and on the resident's ticket. A buffer minted under 43 holds
# the bot telling somebody it only reads text, which is exactly the
# demonstration the new note contradicts.
# 42 -> 43, 17 Sep: frequency. Owner wants an emoji on about 2 messages
# in 5, not on nearly every one -- epoch 37 specified one or two PER
# MESSAGE and never said how often, so warmth became wallpaper. Written
# so the model can act on it: it sees its own earlier replies in the
# buffer, so 'did my last message carry one' is answerable where a bare
# ratio is not. Epoch 40's variety sentence deleted in the same pass --
# it never moved anything and the frequency rule covers it.
# 41 -> 42, 17 Sep: the owner diagnosed what four passes of mine had not.
# The fence banned the opening WORD while the same paragraph required a
# warm word before the question, so it forbade the cheapest thing that
# satisfied its own requirement and the ban lost every time. The word was
# never the fault. What kills the turn is the resident's own sentence
# handed back after it. Short acknowledgement is now named and wanted;
# the RESTATEMENT is what is banned.
# 40 -> 41, 17 Sep: a mould reply opened with a water droplet. Epoch 39
# named three wrong emoji and the model found a fourth -- naming
# instances teaches the instances. What they share is that they PICTURE
# THE SUBJECT, so the rule is a closed category now: always a face or a
# hand, never an object, animal or natural phenomenon. A blacklist grows
# forever; a category does not.
# 39 -> 40, 17 Sep: epoch 39 listed 🙂 😊 🙏 👍 💪 and the model settled on
# 😊, four of four. A list is not variety: given one, a model picks its
# favourite and that becomes a template it wrote for itself. Owner asked
# for 'face emoji and some likes', which is both kinds and varied.
# 38 -> 39, 17 Sep: epoch 37 said how MANY emoji and where, and never
# said WHICH, so the model picked the kind a bot picks -- a cockroach on
# pest control, a bulb on a light, a tree on gardening. Owner: 'just use
# simple emoji like human and how israeli talk with each other'. An
# emoji that illustrates the noun is a machine captioning itself; the
# everyday social ones are what people actually send. The three it
# produced are named, because naming the near-miss is the only thing
# that has held in this file.
# 37 -> 38, 17 Sep: epoch 37's one absolute exclusion broke on the first
# fire probe -- a burning stairwell answered with a worried face. The
# clause said 'serious, and nothing', and a sad emoji reads to the model
# as seriousness rather than as decoration, so it complied with the word
# and broke the rule. The near-miss is named now.
# 36 -> 37, 17 Sep: emoji. Owner: 'also add some emoji on the responses
# like one to two'. The 14 Sep clause said the opposite -- one, sometimes,
# never in the first reply, never on a refusal -- so it is REPLACED rather
# than added to: a model handed both takes the stricter and the ask
# vanishes. One exclusion kept and made absolute, on the owner's call:
# nothing when someone is in danger. Old buffers demonstrate the bare
# register the owner has now objected to three times.
# 35 -> 36, 17 Sep: the company's own name. We have written הומיז
# everywhere since the start; the client writes הומי'ז on their own site,
# 188 times against 13, and the owner read our spelling back as 'homiz
# not homies'. Renamed inside the live fence and in the fixed greeting.
# CHAT ONLY: the same change in the voice fences alters what Cartesia
# says, nobody has heard those agents since 16 Sep, and the 15 name
# samples are still waiting on the owner's ear. History comments keep
# the old spelling, because they record what we actually did.
# 34 -> 35, 17 Sep: epoch 34 made the ownership rule explicit and the
# model started READING IT OUT -- a paragraph of policy at the resident,
# both branches spelled out, and the address asked for before anyone
# knew there was a call to open. Owner: 'this is too long and its super
# robotic, might as well ask does the electricity outage happen to your
# apartment or everyone else'. A rule handed to a model gets recited;
# this one is now marked as being for the bot and not for the resident,
# with the one separating question in its place.
# 33 -> 34, 16 Sep: the owner's electrician screenshot. The bot offered
# to recommend an electrician, then said Homies does not recommend
# tradespeople, then offered a SERVICE CALL for a fault inside the flat
# one sentence after saying such faults are the resident's. Three fixes:
# (a) epoch 29 grounded what the bot KNOWS and nothing grounded what it
# OFFERS, so the same paragraph now limits offers to what the tools
# actually do; (b) `תאורה` sat in the common-area list while the private
# list named a sink, a tap, an appliance and paintwork but no
# electricity, so a light in a flat matched the wrong list -- WHERE
# decides now, not what kind of fault; (c) the echo opener restated as a
# first-word constraint. Buffers hold a promise the bot then broke.
# 32 -> 33, 16 Sep: the no-advice guardrail was written INSIDE the
# 'someone in danger' sentence, so the model scoped it to danger. A
# burglary has already happened, so it never fired: four of five live
# replies sent the resident to the police, minutes after the owner ruled
# that out. Declared general now, with the live leaks named (police,
# insurance, council, lawyer), and my duplicate of the same rule deleted
# from the warmth floor -- one rule, one place.
# 31 -> 32, 16 Sep: the owner's burglary screenshot -- 'this is too
# robotic... i dont want any templated message whatsoever'. An
# adversarial review of the fence confirmed, on three lenses, that 31's
# own sentence ('your first message starts with what you need from
# them') contradicted the 14 Sep floor two paragraphs down ('a word for
# the person first, the ask only after') -- the floor the owner asked
# for after calling the bot 'direct to the point'. I added a rule
# without deleting the competing text, which is the one thing the
# standing rule forbids. That sentence is deleted. The floor gained the
# case it never had, someone reporting a bad thing that is not Homies'
# business, and the anti-echo ban now names the live openers instead of
# only the category. Buffers hold the burglary answer itself.
# 30 -> 31, 16 Sep: 30's clause banned 'the question in it, in any
# wording' and then listed an INTRODUCTION among the examples, which is
# not a question. Muddled, and three replies of five still opened with a
# banned form. The system's line does two jobs, introduce and ask; both
# are named as two facts now, with the first message's opening
# prescribed rather than only forbidden.
# 29 -> 30, 16 Sep: the owner's screenshot of the משהו אחר tap, for the
# SECOND time, answered with the intro's own question back. Epoch 26
# rewrote that tap's clause and verified 3/3 that evening; re-probed
# today it is bad 2 of 3, so 26 fixed the wording of the rule and not
# the behaviour. The paragraph that owns the greeting banned writing
# THAT SENTENCE; the model writes a paraphrase and is compliant by the
# letter. Now the question itself is named in every wording, with the
# replacement beside it -- the 1 Sep shape. The plural rule rides along:
# ספר/י is how a model obeys 'plural, always' and hedges the gender.
# 28 -> 29, 16 Sep: grounding. The owner asked that the bot answer only
# from what it was given and invent no promotion and no duration, so the
# knowledge rule in the prompt gained the numbers-and-promises clause and
# the get_service_info text gained the line that says a found topic does
# not license an unfound number. Prompt and tools both move, so both
# hashes do. But the buffers are the real reason: they hold turns where
# the bot already answered with a number it made up, and 1 Sep is the
# precedent for the model copying its own last answer over the new
# instruction, byte for byte.
# 27 -> 28, 16 Sep: the services lookup. `get_service_info` is a new tool,
# so the tools hash moves, and the prompt gained the sentence that says the
# lookup exists. Old buffers carry "I don't have that" answers to questions
# the bot can now answer -- pest control, the אב בית, the generator.
# 26 -> 27, 16 Sep: the client's review. The national numbers left the
# prompt (no numbers, no safety advice: an emergency is the ticket and
# the note, at once), a fault inside the resident's own flat is theirs
# and not a ticket, and the notify_team / open_request texts moved with
# it. Old buffers carry "call 101 first" answers and sink tickets.
# 25 -> 26, 15 Sep evening: the owner's screenshot of the "something
# else" tap answered with a bare "how can I help you?" -- the one tap
# clause the tone pass never touched still said "one question, what is
# it about", and the model read it literally. It invites now, like the
# other taps.
# 24 -> 25, 15 Sep, twenty minutes later: the first live probe of 24 had
# the bot asking for a full name and phone before a payment ticket --
# get_balance's identity rule read as the ticket's. The open_request
# text now says a payment ticket needs the building and apartment and
# nothing else. Tools hash moved, so the epoch moves.
# 23 -> 24, 15 Sep: wanting to pay is a ticket too (migration 031, type
# payment), beside the team note. Prompt sentence + three tool texts
# (open_request, notify_team, get_balance). Old buffers show a note-only
# answer to "I want to pay", which is exactly the demonstration to drop.
# 22 -> 23, 14 Sep evening: the owner found the menu tap answered with a
# bare "what happened?" and asked for a word of concern first, in the
# bot's own words, plus a situational emoji. The prompt now puts a floor
# in the one-question paragraph (a short word about the thing, sized to
# it, never an announcement, never in place of the tool), drops the
# literal from the tap paragraph, and allows one emoji sometimes. Old
# buffers are full of two-word questions with no word before them.
# 21 -> 22, 14 Sep, an hour later, off the first probes of 21 (execs
# 40747-40766): the model called notify_team once in five and WROTE that
# it had told the team the other four times, promising a call-back in
# three of them. So the prompt now says that saying is not doing (the
# tool is what tells the team; the sentence without it is a lie), that
# the sentence ends at "the team knows" because what happens next is
# unknown, that nobody is asked to confirm first, that no help is "sent"
# in an emergency, and that a declined ticket is not argued for. The
# backstop regex learned the intent and call-back shapes.
# 20 -> 21, 14 Sep: "I've let the team know", and it is true. The prompt's
# "you handle it; office matters are the office's, here is the phone"
# paragraph became "you note it for the right team and keep going; office
# details only when asked; never who or when"; transfer_to_human came
# back as notify_team with matter-shaped reasons. Every buffer older than
# this holds the bot ending a dues question with a phone number, which is
# the dead end the owner asked to remove.
# 19 -> 20, 13 Sep: nothing pages a person. The prompt's "one service,
# transfers between us" paragraph became "you handle it; office matters
# are the office's, with its details; promise nobody a call", the third
# button became משהו אחר, and show_menu stopped offering a person. Every
# buffer older than this holds the bot announcing handovers that no
# longer happen -- the exact example that would beat the new rule.
# 17 -> 18, 3 Sep: the handover became real. transfer_to_human gained a
# `department` argument and its description stopped saying routing does not
# exist; the prompt's matching sentence went; the injected template carries
# the time of day so the bot knows when the office is closed. Every buffer
# older than this holds handovers announced against a routing that was not
# there.
# 16 -> 17, 2 Sep night: the layer audit. The owner called it: a layer
# rule was lying. The tool return promised a list no relay could deliver;
# transfer and get_balance both claimed the plain balance question;
# reporter_unit demanded the flat the other tools ban asking for; the
# mid-matter ban had no exit for a stuck resident. Signal rides the
# agent's returnIntermediateSteps output now - text-free, template-free.
# 14 -> 15, 2 Sep evening: the balance row came back out of show_menu's
# description with the row itself (4 rows collapse WhatsApp's buttons).
# 12 -> 13 -> 14, 2 Sep: the show_menu rounds. 12 minted the tool and the
# orientation line; 13 reworded the line after "the list exists for this"
# was read as an invitation to recite the options in words; 14 sharpened the
# tool description at the decision moment ("about to write the options out
# in words? stop"). The recital net in Send is not hashed - it reads output.
# 9 -> 10 -> 11, 1 Sep late: understanding is shown, not announced. 10
# banned the content-free comprehension announcement; the model dodged by
# paraphrasing the resident back behind the same verb, so 11 bans the
# playback too.
# 8 -> 9: how a matter ends went into the prompt (offer more, then a warm
# parting), so buffers holding dead-stop ticket confirmations retire.
# 7 -> 8: the owner's thread holds three worked examples of the get_balance
# apartment interrogation, which the schema fix below this epoch removes.
# 6 -> 7, same evening: the quoted opener grew its ownership clause after
# being pasted whole into four replies. Buffers under 6 hold those echoes.
# 5 -> 6, 1 Sep evening: the never-guess / never-volunteer prompt lines went
# in, so every buffer holding the digit-storm answers and the invented
# building lists is a demonstration of exactly what they forbid. First bump
# the check below forced rather than a person remembered.

# 12 exchanges, down from 30 (owner, 1 Sep). Long enough for one fault report
# end to end, short enough that a bad turn ages out inside the same conversation
# instead of teaching for days. The 30-deep window is also what let one
# building's fault details reach another building's ticket on 27 Aug: two
# separate incidents were in view at once and the model blended them.
MEMORY_TURNS = 12

# sha256[:12] of the two texts a buffer can contradict. Update BOTH the epoch
# and the hash it covers, together; check_memory_epoch prints the new value.
EPOCH_COVERS = {
    "prompt": "e7833f8ca4db",   # docs/features/11-whatsapp-bot/prompt.md (21 Dec, epoch 126,
    # n8n_whatsapp_payreq.py: the tenants' app line, and a payment with no link recorded as a payment request).
    # Before: 890e69eb1b24 (13 Dec, epoch 124,
    # n8n_whatsapp_case199.py: a special payment is the flat owner's; a told matter is never asked again). Before:
    # 82df19ca65c0 (9 Dec, epoch 123,
    # n8n_whatsapp_payways.py: the two ways to pay, and the move-out asked about first). Before: c32462ad6409 (7 Dec, epoch 122,
    # n8n_whatsapp_askwho.py: every tenant is asked his name, address and flat). Before: 6daf6df4850c (3 Dec, evening,
    # epoch 121, n8n_whatsapp_recorded.py: a request is recorded as a request, #140). Before: 03b347284eae (epoch 120,
    # n8n_whatsapp_newbuildings.py: the new buildings' line, #128). Before: 0c10c8536828 (3 Dec, epoch 119, n8n_whatsapp_intake.py: the
    # picture before any ticket, and the question whether to open confirms the building and flat). Before: 5736a83e9646
    # (26 Nov, later, epoch 118: a price quote is asked
    # about first, then recorded and passed to the management team, who will get back). Before: a70004f02b0e (26 Nov,
    # epoch 117: Homies is "חברה לניהול ואחזקת בניינים", Homies' own words, in the first line). Before: 89c2cc1bd0cd (19 Nov, later, epoch 116: cheques' "will
    # write to you here", which Send keeps). Before: 6eceba0a40ef (19 Nov, epoch 115, the link is for paying
    # by credit card only, and another way goes to collections only when asked; Yariv). Before: 7960ab31d1a1
    # (18 Nov, epoch 111, a bank transfer goes to
    # a person from collections, and Michael says so). Before: 2c95b2d3aaa6 (17 Nov, epoch 110, a standing order is
    # answered with the payment link first). Before: fe1f06ca0f84 (12 Nov, later, epoch 109, the owner's
    # standard is the base of an emergency's first message). Before: 504d924d3419 (12 Nov, epoch 108, the owner's
    # reference in Michael's words); f1bd90ad0259 (11 Nov, night, epoch 107, pressed in an
    # emergency: the line again as a warm invitation); df3d9bf635d0 (11 Nov, later that night, epoch 106, a
    # ticket only after his yes; anything urgent is an emergency); 4770de1fc59a (11 Nov, night, epoch 105, an
    # emergency gets our line only, no ticket); 682eb096d52a (11 Nov, later, epoch 104, our emergency line at any hour, gas
    # too); a5b5db23f7ca (11 Nov, epoch 103, the greeting introduces Michael, no buttons);
    # 8546b335b582 (10 Nov, later, epoch 102, the lift line without "urgently");
    # ce596f4e9f9a (10 Nov, epoch 101, the one-voice exception by the matter);
    # fbca40b23dd0 (9 Nov, epoch 100, Yariv's review)
    "inject": "fd710a52a21b",   # LIVE's (9 Nov, epoch 100: the clock line says when the office is closed;
    # n8n_whatsapp_feedback9.py). Before: 3670f71d14b9 (2 Nov, epoch 92: the photo is seen when Show the photos put it on the
    # item; n8n_whatsapp_photo.py). Before: 29 Oct, night, epoch 90, addto's true photo note. AGENT_NEW in
    # n8n_whatsapp_untemplate.py is not folded yet
    # The five tool descriptions, via tools_text(). Added 1 Sep evening: a
    # tool-text change poisons buffers exactly the way a prompt change does
    # -- the interrogation above is three examples deep in one thread --
    # and nothing covered it. Parameter docs in the live jsonBody are NOT
    # hashed; when one changes, bump by hand. Recorded limit, not an
    # oversight.
    # 23 Sep: show_menu now names the third row "talk to a representative".
    # 27 Sep: get_request_status no longer forbids asking for an apartment.
    # 5 Oct: get_balance asks once, explains once; a refusal is a team note.
    # 18 Oct: notify_team waits for the details on a request for a manager;
    # later the same day, worded as a service rep would, not as a process.
    # 18 Oct, late: and says the reason, never the same question twice, never an
    # empty note (n8n_whatsapp_procedure.py).
    # 19 Oct: get_request_status is called first, with nothing; the number they
    # write from finds their tickets (n8n_whatsapp_norepeat.py).
    "tools": "a5706f5b1b35",  # 21 Dec, epoch 126 (n8n_whatsapp_payreq.py): get_payment_link, open_request and
    # notify_team call a payment with no link a payment request (בקשת תשלום), never a ticket or a קריאה, and a flat
    # the tenant did not give is asked, never filled in.
    # Before: c3220e17db92, 20 Dec, epoch 125 (n8n_whatsapp_unknownaddr.py): verify_address and open_request no
    # longer offer the numbers we manage; never name a building they did not give, never "we do not manage it".
    # Before: bbabf1bc7874, 13 Dec, epoch 124 (n8n_whatsapp_case199.py): notify_team: a renter's special payment
    # is the owner's, told with no note, a caller_request note carries every matter told, and a told matter is not
    # asked again; get_payment_link: a renter who said he is charged a special hears the page may show it, the owner's.
    # Before: d263d4d7df44, 9 Dec, epoch 123 (n8n_whatsapp_payways.py): get_payment_link and notify_team say another
    # way to pay is not possible and no note, and a move-out is asked about first, then handed to collections.
    # Before: 47696a7d8de3, 7 Dec, epoch 122 (n8n_whatsapp_askwho.py): open_request takes the name and flat the
    # tenant gave; get_balance, get_payment_link and get_request_status are called once the question is answered.
    # Before: 09a99c6d4bb6, 3 Dec, epoch 119 (n8n_whatsapp_intake.py): open_request opens once the picture is there,
    # the place confirmed and the yes given; get_payment_link's no-link route goes through the same question, naming
    # the building and flat even when the tenant gave them (Yariv on #135).
    # Before: 37d512e861f8, 26 Nov, later, epoch 118 (n8n_whatsapp_quote.py): notify_team asks about a quote first,
    # records it with a summary, and says the management team will get back; the quote leaves the at-once list.
    # Before: 75209bb26f32, 19 Nov, later, epoch 116 (n8n_whatsapp_cardwords.py): notify_team's cheques line says
    # "will write to them here"; request_standing_order gives the number also when already recorded.
    # Before: 5f1ff18896a1, 19 Nov, epoch 115 (n8n_whatsapp_cardonly.py): get_payment_link is card only and
    # offers no other way; request_standing_order also for a standing order from the bank; notify_team hands cheques,
    # cash or another way to collections, told like a bank transfer.
    # Before: cc6616c65c25, 18 Nov, later still, epoch 113 (n8n_whatsapp_bankwhen.py): "when?" gets a plain answer,
    # no new call and no second hand-over sentence.
    # Before: af9086ec97c8, 18 Nov, later, epoch 112 (n8n_whatsapp_bankagain.py): notify_team calls the bank-transfer
    # hand-over every time it is asked, and a request for a person about it gets the same words.
    # Before: e2bc35955dd0, 18 Nov, epoch 111 (n8n_whatsapp_banktransfer.py): notify_team hands a bank transfer to
    # collections and says so; get_payment_link leaves it to notify_team.
    # Before: 244f68113181, 17 Nov, epoch 110 (n8n_whatsapp_standinglink.py): get_payment_link is the first answer
    # to a standing order. Before: b10df5bd95db, 11 Nov, later that night, epoch 106 (n8n_whatsapp_confirm.py): open_request only after
    # the resident's yes, and never for anything urgent; notify_team: anything urgent gets no note.
    # Before: "3ce12829999d", 11 Nov, night, epoch 105 (n8n_whatsapp_lineonly.py): open_request, notify_team and
    # verify_address no longer take an emergency; it gets our line only.
    # Before: "81322f5daf6b", 6 Nov, epoch 98: get_request_status names each ticket by its reference.
    # Before: "ba8a80ac42ff", 5 Nov, epoch 96: LIVE's tools after n8n_whatsapp_standing.py (get_payment_link: a
    # standing order is not a link). request_standing_order is outside this hash, like add_request_detail.
    # Before: "60094344bcd8", 5 Nov, epoch 95: LIVE's tools after n8n_whatsapp_gas.py (notify_team: never for gas).
    # Before: "0c42f56920b2", 30 Oct, morning, epoch 91: LIVE's tools (section 6, one voice, addto's notify_team
    # clause, then name's open_request paragraph). TOOLS below is NOT folded yet, so every patcher refuses at check_memory_epoch until it is
    # (n8n_whatsapp_section6.py, n8n_whatsapp_ionly.py). add_request_detail is not in TOOLS, so its text is
    # outside this hash: the gate's pin holds it, and a change to it bumps the epoch by hand.
}

# The Meta Graph API version the send call is pinned to. Meta deprecates versions
# on a schedule; pinning means the bot breaks on a date we can look up rather
# than on a morning we cannot explain.
GRAPH_VERSION = "v21.0"

# What a resident hears when the model cannot answer — an empty balance, a
# provider outage, a malformed reply. It appeared three times inside the old
# Brain's JavaScript; now it is the error branch's only content, so it is a
# constant. Masculine first person, matching the voice agents: Hebrew marks the
# speaker's gender on the verb, so this is grammar, not tone.
HANDOVER_LINE = "אני מעביר את זה לצוות, נחזור בהקדם."

# HEBREW ONLY, ASKED FOR 12 AUG: *"i want the english to be removed 100% for
# now"*. The English half of every line, the English menu, the English row and
# the whole language-switch path are gone — not disabled behind a flag, removed,
# because a switch that nobody can reach is a thing the next person has to read
# and rule out. What is left is `lang`, pinned to 'he': it is written on every
# `messages` row and the dashboard reads it, so the field stays even though it
# now has one value.
#
# What went with it: HANDOVER_LINE_EN, SWITCH_LINE and MEDIA_LINE's English
# twin (both added 8 Aug, when a fixed line fixed in one language came back in
# the other), the lang_en / lang_he menu rows, and Sort's switch detection.
# `git log` has them if English is ever wanted back — and the prompt section
# that goes with them is in the same commit.

# The one line for a message that carries no words. It is quoted in
# docs/features/11-whatsapp-bot/prompt.md as one of the bot's two fixed lines,
# and until 8 Aug the two copies had drifted apart — the prompt documented
# "אני קורא כאן רק טקסט" while the code sent "אני יכול לקרוא רק טקסט כרגע".
# The code is the one a resident actually reads, so the code was made to match
# the document rather than the other way round.
MEDIA_LINE = {
    "he": "אני קורא כאן רק טקסט. אפשר לכתוב לי מה קרה?",
}

# What a tap on 'open' or 'status' gets, without a model round-trip. Before
# 9 Aug those taps went to the agent as bare row titles — "Open a service call"
# — and the model, handed four words with no verb of the resident's own,
# re-introduced itself and asked what's up, which is a menu answering a menu.
# The tap already says what they want; the only useful reply is the first
# question of that flow, and that question is the same every time — which is
# the definition of a canned line. 'human' and 'balance' still go to the
# agent: 'human' becomes transfer_to_human, and 'balance' now opens with the
# identity question (13 Aug).
#
# Balance is the one flow whose first question is fixed and still is NOT canned,
# which is worth the sentence. A canned line never reaches the model, so the
# agent has no record of having asked it — and the answer to *this* question is
# a name and a number, which on their own could belong to any flow. So the model
# asks this one itself, and remembers it.
#
# THIS COMMENT USED TO GO ON to say 'open' and 'status' get away with it because
# their answers say what they are, a fault description or a reference number.
# Wrong, and it cost 26 Aug: a resident asked for a reference number answered
# "אין לי", which says what it is not. The reasoning held for the answers that
# were imagined and not for the one that arrived. `said()` in the Sort node now
# carries every canned line forward regardless, so the argument no longer has to
# be right — which is the point of not making it.
#
# Same grammar rule as every other fixed line: nothing addresses the resident
# in a gendered form.
# DEAD SINCE 31 AUG, AND KEPT ONLY AS A RECORD. The owner asked for nothing
# templated, so the 'open' and 'status' taps stopped being answered by the
# workflow and now reach the model like any other message. Nothing reads this
# any more — the SORT template's tap branch went with it. Do not wire it back
# in without saying so: these sentences are the ones the owner pointed at.
TAP_LINE = {
    # The fault only, and not the building with it. Tapping this row IS the
    # explicit request, so the offer the prompt now opens with ("shall I open a
    # ticket?") would re-ask a question already answered — which is the one case
    # the offer is skipped. What follows is the model asking building and
    # apartment together, so asking for the building here would split that pair
    # across two messages and leave the apartment dangling on its own.
    #
    # WARMED 27 AUG, asked for off a handset screenshot, and it is the same
    # change as `status` below a day later: "בטח. אפשר לספר לי מה קרה?" was two
    # clipped fragments, correct and cold, with nothing saying anyone intends
    # to help. The first worked example in the prompt's "וככה שואלים" list is
    # this sentence and moved with it — THE TWO ARE ONE CHANGE, same as status.
    "open": {
        "he": "בטח, אשמח לעזור. אפשר לספר לי מה קרה?",
    },
    # WARMED 26 AUG, on the owner's reading of the live reply: "בטח. מה מספר
    # הקריאה?" is correct, short and cold. Two clipped fragments land on someone
    # who has just asked for help without one word saying anybody is going to
    # help them. The first half of the sentence is what makes it service rather
    # than a form, and it is not redundant just because helping is obvious.
    # The same sentence is in the prompt, under "מצב של קריאה קיימת", because
    # the model produces it on the typed path and this canned copy produces it
    # on the tap path. THE TWO ARE ONE CHANGE.
    "status": {
        "he": "בטח, אשמח לבדוק בשבילך. יש לך את מספר הקריאה?",
    },
}

# BOTH LINES WERE REWRITTEN ON 25 AUG, off a screenshot from a real handset.
#
# `status` read "מה מספר הקריאה? אפשר גם רק את הספרות האחרונות — ואם אין מספר,
# בניין ודירה." Three options in one breath, and the prompt has forbidden
# exactly that since 24 Aug: the status opener is one question, and a resident
# with no number will say so. Worse, it is where the owner first saw the em
# dash, and it was never the model writing it -- this line is canned, so no
# amount of prompt work could have reached it.
#
# `open` read "בסדר. מה התקלה?" -- the flat "what is the problem" the 25 Aug
# prompt pass replaced everywhere else. A tap is still an explicit request, so
# the offer is still skipped; only the wording changed, to the same open
# invitation the prompt now uses.

# The menu, sent ONLY when someone opens with a bare greeting.
#
# A list rather than reply buttons because reply buttons cap at three and the
# client asked for five options. Meta's limits, which are hard: row title 24
# characters, description 72, the button that opens the list 20, and ten rows
# across all sections.
#
# Every row works now. `balance` was the last holdout — it handed over to a
# human until 9 Aug, when get_balance arrived. The identity question that kept
# it there (PRD §13 #1) is answered as of 13 Aug: a balance needs a full name
# and a phone number, typed by the resident, landing on the same record. The
# WhatsApp envelope, a name alone and building+apartment alone were all enough
# before, and all three are things somebody else knows. Reading amounts is all
# it does; paying, receipts and disputes still reach the team. `status` came
# off the handover path the same day get_request_status arrived.
#
# The Hebrew here obeys the same rule the prompt does: nothing addresses the
# resident with a gendered form. "אפשרויות" rather than "בחר", which is
# masculine imperative, and "הצוות יחזור בהקדם" rather than "יחזור אליך".
# THE BODY IS THE GREETING, AND IT IS THE SECOND COPY OF IT.
# A bare "היי" never reaches the model — the GREETING regex in the Sort node
# short-circuits and this list message is sent by the workflow. So the opener
# lives in two places that cannot share a value: the system prompt in
# docs/features/11-whatsapp-bot/prompt.md, and here. They must say the same
# thing, and on 13 Aug they did not: the prompt was rewritten to
# "היי, כאן שירות הלקוחות של הומיז. במה אפשר לעזור?" and this line was left at
# the old "היי, כאן הומיז. מה קרה?", so every resident who opened with a plain
# hello got the old greeting from a prompt that no longer contained it. Verified
# live on 14 Aug from a real handset. Change both or neither.
# The half of the opener that never changes. Since 23 Sep the first word is
# chosen by the hour in Israel inside the live Sort node, so this tail is the
# only part that can be matched, and everything that used to match the whole
# sentence matches this instead.
# 23 Sep, later the same day: the NAME came out of it. Owner: "no michael from
# homies — then when they click the talk with a rep it will then introduce as
# michael from homies." The system greets and asks; who it is comes from the
# model, in its own words, on its first reply and on a נציג tap. So the tail is
# shorter again, and every guard that matched the old one moved with it.
# 8 Oct: the company comes back into it, not the name. Owner, after the test
# page: "it should be more like homies", then "much more simpler", picking
# "בוקר טוב 👋 כאן הומי'ז. במה אפשר לעזור?". Michael still introduces
# himself after a tap (the 23 Sep rule). Carried by n8n_whatsapp_menuline.py;
# live Send also keeps knowing the old tail, for chats whose last menu went
# out before the change.
# 11 Nov: the greeting introduces Michael and carries no buttons (owner: "lets remove the button each hi so
# every opening message will receive the intro only", then "Hi good morning or good afternoon. this is michael
# from homies how can i help you today"). "היי, " and the clock's word go before the wave ("היי" alone before
# 05:00). Carried by n8n_whatsapp_hiintro.py; live Send and Still the last word? keep knowing the 8 Oct tail,
# for chats whose last menu went out before the change.
GREETING_TAIL = "👋 כאן מיכאל מהומי'ז. במה אוכל לעזור לך היום?"
GREETING_TAIL_OCT = "👋 כאן הומי'ז. במה אפשר לעזור?"     # 8 Oct - 11 Nov
GREETING_TAIL_BEFORE = "👋 במה אפשר לעזור?"   # 23 Sep - 8 Oct

MENU = {
    "he": {
        "type": "list",
        # Must stay character-for-character identical to the opener in
        # prompt.md — check_greeting() below fails the deploy if they drift, and
        # they did drift once, on 13 Aug. Name restored 24 Aug.
        # 7 Sep: the wave is the owner's ask ("i want to add some emoji in
        # the intro"; wave only, intro only — buttons stay plain because
        # their titles are the tap-routing keys). Every copy of this
        # sentence moved in the same commit: here, the prompt's ownership
        # clause, live Sort's MENU.content and Send's echo clause.
        # 23 Sep: the first word follows the clock (בוקר טוב / צהריים טובים /
        # ערב טוב, שלום before 05:00), so the sentence is no longer ONE
        # literal and cannot be asserted as one. GREETING_TAIL below is the
        # part that never moves, and it is what every guard anchors on now:
        # check_greeting(), live Send's echo clause, the prompt's ownership
        # clause. The text here is a worked example of the noon form.
        "body": {"text": "היי, צהריים טובים " + GREETING_TAIL},
        "footer": {"text": "אפשר גם לבחור מהרשימה"},
        "action": {
            "button": "אפשרויות",
            "sections": [{"title": "אפשרויות", "rows": [
                {"id": "open", "title": "פתיחת קריאת שירות",
                 "description": "נזילה, חשמל, מעלית, לובי, שער"},
                {"id": "status", "title": "מצב קריאה קיימת",
                 "description": "מה קורה עם קריאה שכבר נפתחה"},
                {"id": "balance", "title": "יתרה ותשלומים",
                 "description": "יתרה, חוב, קבלה, אמצעי תשלום"},
                # 13 Sep: "לדבר עם נציג" became "משהו אחר". Nothing pages a
                # person from WhatsApp any more (owner's call; see
                # n8n_whatsapp_nopage.py). This copy is the pre-Chatwoot
                # shape and is dead for the menu -- the live one is
                # Chatwoot-shaped inside Sort -- but it must not carry a
                # title that no longer exists anywhere.
                # 23 Sep: the title goes back to "לדבר עם נציג" and the
                # behaviour does NOT. Nothing still pages anyone; the bot is
                # the representative, which is what the prompt has called it
                # all along. Owner: "it should be talk with a representative
                # and the bot will be the representative."
                {"id": "other", "title": "לדבר עם נציג",
                 "description": "לדבר עם מיכאל על כל דבר אחר"},
            ]}],
        },
    },
}


# THE FOLLOW-UP MENU IS GONE, AND THAT IS THE POINT OF THIS COMMENT.
#
# Until 31 Aug the options list was sent a second time after every completed
# flow — body "עוד משהו?", same four rows — fired by an If that asked
# whether the outgoing reply contained a question mark. Asked for on 9 Aug, on
# the reasoning that a resident should not be left with a reference number and
# silence.
#
# What it actually did was end every conversation with a dropdown. A ticket
# opened, the reply carried a reference and no question mark, and the last thing
# the resident saw was a widget. Someone who declined a ticket got the same
# widget after the closing line. It was also byte-identical every time, which is
# the one thing the prompt forbids the model from doing — the rule that a
# sentence already sent is never sent again exists because a repeat is how you
# know you are talking to a recording, and the workflow was breaking it on the
# model's behalf.
#
# The prompt had been bent around it, too: it used to tell the model NOT to say
# "עוד משהו?" itself, because the workflow would. That paragraph is now
# inverted — the bot closes its own conversations, warmly and in its own words.
#
# The GREETING menu stays. It is a guide for someone who opens with a bare
# "היי" and does not know what the number is for, and it is sent once.


def env():
    return dict(
        l.strip().split("=", 1)
        for l in open(os.path.join(ROOT, ".env"), encoding="utf-8")
        if l.strip() and not l.startswith("#") and "=" in l
    )


# Collected rather than raised one at a time, so a first run prints the whole
# setup list instead of making someone discover it four runs in a row.
MISSING = []
PENDING = []


def need(e, key, why):
    v = e.get(key, "").strip()
    if not v:
        MISSING.append((key, why))
        return "<%s>" % key
    return v


def later(e, key, why):
    """Needed to SEND, and not needed to deploy. The distinction is the order.

    Meta will not save a callback URL until it has already GET-verified it, and
    that handshake needs only WHATSAPP_WEBHOOK_VERIFY_TOKEN. The phone number id
    and the access token are used on the reply, which cannot happen before the
    handshake. Requiring all three up front blocks the one step that has to come
    first, and there is no way out of that ordering — it is Meta's.

    So the workflow deploys with a placeholder here and the send fails loudly
    until the value arrives. Safe only because nothing can reach the webhook yet:
    a number that has not been connected in the Meta app receives nothing.
    """
    v = e.get(key, "").strip()
    if not v:
        PENDING.append((key, why))
        return "<%s>" % key
    return v


def set_env(key, value):
    """Write one key back into .env, in place, keeping the rest untouched."""
    path = os.path.join(ROOT, ".env")
    lines = open(path, encoding="utf-8").read().splitlines()
    for i, l in enumerate(lines):
        if l.split("=", 1)[0].strip() == key:
            lines[i] = "%s=%s" % (key, value)
            break
    else:
        lines.append("%s=%s" % (key, value))
    open(path, "w", encoding="utf-8").write("\n".join(lines) + "\n")


def ensure_send_cred(e):
    """Put the access token in n8n's credential store, not in the workflow.

    The Send node used to carry `Authorization: Bearer <token>` as a plain
    header parameter, which writes the token into the workflow JSON — visible
    to anyone with n8n access and carried into every export and backup. It is
    the same mistake the Crypto node stopped us making with APP_SECRET on
    8 Aug, except n8n refused to publish that one and nothing refuses this one.

    Deleted and recreated on every --apply rather than reused. n8n's public API
    can create and delete a credential but not update one, and the token this
    was built for is Meta's TEST token, which expires roughly every 24 hours.
    Reusing the id would mean silently sending yesterday's token; recreating
    means the value in .env is always the value in n8n.
    """
    token = e.get("WHATSAPP_ACCESS_TOKEN", "").strip()
    if not token:
        return ""
    old = e.get("N8N_WHATSAPP_CRED_ID", "").strip()
    if old:
        try:
            api("DELETE", "/api/v1/credentials/%s" % old)
        except urllib.error.HTTPError as ex:
            if ex.code != 404:
                raise
    cid = api("POST", "/api/v1/credentials", {
        "name": SEND_CRED, "type": "httpHeaderAuth",
        "data": {"name": "Authorization", "value": "Bearer " + token},
    })["id"]
    set_env("N8N_WHATSAPP_CRED_ID", cid)
    print("credential: %s -> %s (token stored in n8n, not in the workflow)"
          % (SEND_CRED, cid))
    return cid


def token_report(e):
    """Say what the send token actually is, and when it dies.

    Worth a network call on every deploy because the failure it catches is
    silent: an expired token does not break the workflow, it breaks one node,
    and the resident simply never gets an answer. The whole reason for moving
    off the API Setup token is that it expires in ~24 hours — so "never
    expires" is a claim to verify, not to take on trust.

    Read through debug_token with the app token rather than the send token
    inspecting itself, because a dead token cannot report its own death.
    """
    token = e.get("WHATSAPP_ACCESS_TOKEN", "").strip()
    app, secret = e.get("APP_ID", "").strip(), e.get("APP_SECRET", "").strip()
    if not (token and app and secret):
        return
    url = ("https://graph.facebook.com/v21.0/debug_token?input_token=%s"
           "&access_token=%s" % (token, "%s|%s" % (app, secret)))
    try:
        d = json.load(urllib.request.urlopen(url))["data"]
    except (urllib.error.HTTPError, urllib.error.URLError, KeyError) as ex:
        print("token    : could not be checked (%s)" % ex)
        return
    exp = d.get("expires_at", 0)
    when = ("never expires" if not exp else
            time.strftime("expires %Y-%m-%d %H:%M UTC", time.gmtime(exp)))
    scopes = [s for s in d.get("scopes", []) if s.startswith("whatsapp")]
    print("token    : %s, %s%s  [%s]"
          % (d.get("type", "?").lower(), when,
             "" if d.get("is_valid") else "  ** NOT VALID **",
             ", ".join(scopes) or "no whatsapp scopes"))
    if exp and exp - time.time() < 3600:
        print("           under an hour left — replies will start failing.")


def ensure_log_cred(e):
    """The Supabase key that writes the chat log, in n8n's credential store.

    Supabase's gateway accepts `apikey` on its own — checked, 200, where
    Authorization alone is a 401 — which matters because an n8n httpHeaderAuth
    credential carries exactly one header. Two headers would have meant putting
    the second one in the workflow JSON, and this is the SERVICE ROLE key:
    full read and write over every table, including the residents' real names,
    phones and debts.

    Deleted and recreated on each --apply for the same reason as the WhatsApp
    token: the public API can create and delete a credential but not update one,
    so reuse would silently keep an old value after a rotation.
    """
    key = e.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not key:
        return ""
    old = e.get("N8N_SUPABASE_CRED_ID", "").strip()
    if old:
        try:
            api("DELETE", "/api/v1/credentials/%s" % old)
        except urllib.error.HTTPError as ex:
            if ex.code != 404:
                raise
    cid = api("POST", "/api/v1/credentials", {
        "name": LOG_CRED, "type": "httpHeaderAuth",
        "data": {"name": "apikey", "value": key},
    })["id"]
    set_env("N8N_SUPABASE_CRED_ID", cid)
    print("credential: %s -> %s" % (LOG_CRED, cid))
    return cid


def ensure_status_cred(e):
    """The Edge Function's shared secret, in n8n's credential store.

    get_request_status calls the Supabase Edge Function directly, and the
    function admits callers on an X-Homies-Secret header. Same rule as the two
    credentials above: a secret as a plain header parameter is a secret written
    into the workflow JSON, so it goes into the store instead. And the same
    delete-and-recreate dance, for the same reason — the public API cannot
    update a credential, and reuse would silently outlive a rotation.
    """
    secret = e.get("TOOL_SECRET", "").strip()
    if not secret:
        return ""
    old = e.get("N8N_TOOLSECRET_CRED_ID", "").strip()
    if old:
        try:
            api("DELETE", "/api/v1/credentials/%s" % old)
        except urllib.error.HTTPError as ex:
            if ex.code != 404:
                raise
    cid = api("POST", "/api/v1/credentials", {
        "name": "Homies tool secret", "type": "httpHeaderAuth",
        "data": {"name": "x-homies-secret", "value": secret},
    })["id"]
    set_env("N8N_TOOLSECRET_CRED_ID", cid)
    print("credential: Homies tool secret -> %s" % cid)
    return cid


def check_env():
    if MISSING:
        print("\nMissing from .env - nothing can be pushed until these exist:\n")
        for key, why in MISSING:
            print("  %-28s %s" % (key, why))
        print("\nAdd them to .env (which is gitignored) and re-run.")
        sys.exit(1)
    if PENDING:
        print("\nDeploying WITHOUT the ability to send. Still empty in .env:\n")
        for key, why in PENDING:
            print("  %-28s %s" % (key, why))
        print("\nThe webhook will verify with Meta and the bot will think, and then")
        print("the reply will fail. Fill these in and re-run --apply to finish it.")
        print("Nothing can reach the webhook until a number is connected in the")
        print("Meta app, so there is no window where a resident is left unanswered.")


def system_prompt():
    """The prompt is the document, not a copy of it.

    Same rule as the voice assistants: two copies of a prompt is how they drift.
    """
    body = open(PROMPT_DOC, encoding="utf-8").read()
    m = re.search(r"^## System prompt\s*$(.*?)(?=^## |\Z)", body, re.M | re.S)
    if not m:
        sys.exit("No '## System prompt' section in %s" % PROMPT_DOC)
    text = m.group(1).strip()
    if len(text) < 500:
        sys.exit("System prompt is %d chars — that is too short to be right." % len(text))
    check_greeting(text)
    return text


def check_greeting(prompt):
    """The menu body and the prompt's opener must be the same sentence.

    A bare "היי" never reaches the model: the GREETING regex in the Sort node
    short-circuits and MENU is sent by the workflow. That makes the opener the
    one line living in two places, and on 13 Aug they drifted — the prompt was
    rewritten and MENU was not, so anyone starting with a plain hello got an
    opener the prompt no longer contained, from a workflow that had just been
    deployed and verified. Verifying the system prompt could not have caught it,
    because the system prompt was correct.

    So it is asserted rather than remembered. The prompt carries the opener as a
    worked example, verbatim, which is exactly what makes this checkable: if the
    two stop matching, the deploy stops.

    23 Sep: the first word now follows the clock, so what is asserted is
    GREETING_TAIL — the part from the wave onwards, which does not move. The
    check is weaker by exactly one word and no weaker anywhere else: the 13 Aug
    drift rewrote the whole sentence and would still be caught here.
    """
    if GREETING_TAIL not in prompt:
        sys.exit(
            "The menu greeting and the prompt's opener have drifted.\n"
            "  TAIL  : %s\n"
            "  ...is not in %s\n"
            "A bare greeting is answered by the workflow, not by the model, so\n"
            "the prompt has to quote the sentence the workflow sends. Only the\n"
            "first word varies, by the hour; the tail must match. Fix whichever\n"
            "is stale, then re-run."
            % (GREETING_TAIL, os.path.relpath(PROMPT_DOC, ROOT)))


NOT_COVERED = "\n".join([
    "",
    "Memory epoch %d does not cover the current %s.",
    "  covers : %s",
    "  now    : %s",
    "",
    "Every live buffer still demonstrates the old behaviour, and an example",
    "beats an instruction. Deploying this without bumping ships it to nobody",
    "who has already talked to the bot.",
    "",
    "In scripts/n8n_whatsapp.py set:",
    "  MEMORY_EPOCH = %d",
    "  EPOCH_COVERS[%r] = %r",
    "",
    "then re-run. Everyone mid-conversation starts fresh; that is the price",
    "and it is the point.",
])


def tools_text():
    """The five descriptions, canonical order, for the epoch hash."""
    return "\n---\n".join(t["name"] + ": " + t["description"] for t in TOOLS)


def epoch_hash(text):
    return hashlib.sha256(text.encode("utf-8")).hexdigest()[:12]


def check_memory_epoch(prompt=None, inject=None, tools=None):
    """Refuse to deploy new behaviour on top of buffers that teach the old.

    The agent's memory is a second source of instructions and it outranks the
    first, because a worked example beats a rule -- that is the finding of
    31 Aug, and it does not stop being true when the example is the bot's own
    last answer instead of a line in prompt.md.

    So a live buffer is not neutral storage. It holds the resident's turns, the
    bot's replies, AND the bracketed context that was injected at the time, all
    of it presented to the model as how this conversation goes. Change the
    prompt or that injected text and every existing buffer becomes a
    demonstration of behaviour that no longer exists, argued at close range
    against one line of new instruction. It wins. Measured on 1 Sep: three
    identical taps in the window, and the next tap came back byte-identical to
    them nineteen minutes after the fix went live.

    Bumping MEMORY_EPOCH is the only way to discard them, and the cost is real:
    everyone mid-conversation starts fresh. That is why this refuses rather than
    bumping by itself. A person decides when to spend it; the machine only
    refuses to let it be forgotten.

    Each caller checks the field it owns, which is also what keeps
    n8n_whatsapp.py from importing the patchers that import it.
    """
    for name, text in (("prompt", prompt), ("inject", inject), ("tools", tools)):
        if text is None:
            continue
        got = epoch_hash(text)
        want = EPOCH_COVERS.get(name)
        if got == want:
            continue
        sys.exit(NOT_COVERED % (MEMORY_EPOCH, name, want, got,
                                MEMORY_EPOCH + 1, name, got))


def api(method, path, body=None):
    e = env()
    req = urllib.request.Request(
        e["N8N_BASE_URL"].strip() + path,
        method=method,
        data=json.dumps(body).encode("utf-8") if body is not None else None,
        headers={
            "X-N8N-API-KEY": e["N8N_API_KEY"].strip(),
            "Content-Type": "application/json",
            "Accept": "application/json",
            "User-Agent": "homies/1.0",
        },
    )
    try:
        return json.loads(urllib.request.urlopen(req, timeout=60).read() or b"{}")
    except urllib.error.HTTPError as exc:
        sys.exit("HTTP %s on %s %s\n%s" % (exc.code, method, path, exc.read().decode()[:600]))


# ---------------------------------------------------------------------------
# The tools offered to the model
# ---------------------------------------------------------------------------
# Deliberately five. The tool webhook answers more, but this slice is inbound
# support only — every tool that MOVES money still goes to a person. Reading a
# balance stopped waiting on PRD §13 #1 on 13 Aug, when the identity method was
# settled (a full name and a phone number, checked in the Edge Function); paying
# has not, and a payment flow behind an identity check built for reading is
# worse than no payment flow. `verify_address` joined 13 Aug: it is read-only,
# returns nothing about any person, and is what lets the bot refuse a building
# we do not manage instead of filing a ticket against it. get_request_status
# joined on
# 9 Aug: it is read-only and returns nothing money-shaped, which is why it does
# not wait for the identity decision — the same call the voice agents already
# make. It goes STRAIGHT at the Edge Function rather than through the n8n tool
# webhook, because that webhook answers locally and forwards writes async — the
# right shape for a write, and exactly wrong for a lookup that needs a real
# synchronous answer.
#
# The descriptions say WHEN to call, not just what the tool does. On this model
# that is worth real accuracy: it reaches for tools conservatively, and a
# description that only states a capability under-triggers.

def tool(name):
    """One tool definition, by name.

    By name and not by index. These were `TOOLS[0]`, `TOOLS[1]`, `TOOLS[3]`
    until 13 Aug, and inserting `verify_address` into the middle of the list
    silently repointed two nodes at the wrong descriptions — a bug that
    deploys cleanly and shows up as a model that calls the wrong tool.
    """
    for t in TOOLS:
        if t["name"] == name:
            return t
    raise KeyError("no tool named %r" % name)


TOOLS = [
    {
        "name": "open_request",
        "description": (
            # 1 Sep. An emergency handover leaves no ticket — `transfer_to_human`
            # writes a note, and nothing searches notes. Live: somebody fallen
            # on the stairs, a handover on turn two, the building and flat given
            # on turn three, and the reply was "I am updating the team on the
            # location" with no call to anything. The model believed the matter
            # was already handled, and the address is exactly the fact it had
            # been waiting for.
            "Letting the team know does NOT open a ticket. If you already "
            "called notify_team and the address only arrives afterwards — "
            "which is what an emergency looks like, because the person comes "
            "before the address — that is the moment to call this.\n"
            # 15 Sep, owner: wanting to pay is a ticket too, beside the note
            # (migration 031). The gloss on `type` keeps a how-much question
            # out of it. 17 Sep: the link came first. A resident who wants
            # to pay gets get_payment_link; the ticket is what happens when
            # that returned no link, and for an arrangement, which no link
            # can settle.
            "A resident who wants to pay gets get_payment_link first, not a "
            "ticket. Only when that returned no link do they get one: type "
            "payment, their words, their building and apartment. That is all "
            "it needs, the same as any ticket: the full-name-and-phone "
            "identity check belongs to get_balance, for reading a balance, "
            "and is not part of opening this. A payment ARRANGEMENT is a "
            "ticket straight away. The team note (notify_team, reason "
            "payment) goes with the ticket; both happen, either order.\n"
            "Open a maintenance or service ticket. Call it as soon as you "
            "know WHAT is wrong and WHERE — it verifies the address itself, "
            "inside the same call: a building Homies does not manage opens "
            "nothing, and the response says why (building_found false, with "
            "reason street_unknown / number_not_on_street plus "
            "numbers_we_manage / need_number / need_building / ambiguous plus "
            "candidates) so you can tell the resident and ask again. What you "
            "may tell them about which buildings we manage is only what that "
            "response carries: when it has no numbers_we_manage and no "
            "candidates, there is no list, and you do not make one. You do "
            "NOT need verify_address before this — there is no step before "
            "this. When it opens, the response carries the real reference "
            "number, the only source of one: never invent a number, and never "
            "say a ticket exists before this returns a reference."
            # Added 31 Aug: with the prompt stripped, the model answered a
            # menu tap with a four-point numbered form. This is the lever
            # that works -- a tool description, in English, with no Hebrew
            # sentence in it to recite.
            " Collect what is missing the way a person would, in a "
            "sentence, taking the most useful thing first — not as a "
            "numbered list of requirements. A resident who is handed a "
            "four-point form usually answers none of it."
            # TRIED AND REVERTED, 1 Sep, and worth recording so it is not tried
            # again. To somebody trapped in a lift the model kept justifying the
            # address question with "so we can send help to the right place",
            # so a true reason was added here — the address decides which
            # building the ticket is filed against. It bought nothing: the
            # dispatch wording was still live on two turns of four afterwards,
            # and the one live run of the ask-for-address path came back with a
            # numbered markdown form, which is the failure the sentence above it
            # exists to prevent. Diluting the lever that works, to no measured
            # gain, is the trade this file has already lost once.
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "description": {
                    "type": "string",
                    "description": "What the resident said is wrong, in Hebrew, in their own words.",
                },
                # The same eleven the voice agents use, and the same eleven
                # migration 014 allows: Homies' own categories, taken off their
                # live service calls. `security` and `structural` were ours and
                # are gone; existing rows carrying them were mapped to `other`
                # and `maintenance` by that migration.
                "type": {
                    "type": "string",
                    "enum": ["plumbing", "electrical", "lighting", "elevator",
                             "cleaning", "gardening", "pest_control",
                             "locksmith", "fire_safety", "maintenance",
                             "other", "complaint", "payment"],
                    # 15 Sep: `payment` is ours (migration 031), and the
                    # gloss is the whole difference between "I want to pay"
                    # (a ticket) and "how much do I owe" (get_balance).
                    "description": "The eleven building categories are faults; "
                                   "complaint is a person's account of something; "
                                   "payment is a resident who wants to pay, asks "
                                   "how or where to pay, or wants a payment "
                                   "arrangement. A question about how much is "
                                   "owed is not a payment ticket, that is "
                                   "get_balance.",
                },
                # 18 Sep: a replay from an English-writing resident sent
                # "Herzl 112" and the verifier, which knows Hebrew streets,
                # answered street_unknown. The gloss names the language.
                "building": {"type": "string",
                             "description": "Street and number, written in Hebrew as the "
                                            "street is written in Israel, whatever language "
                                            "the resident wrote in: Herzl 112 is הרצל 112. "
                                            "The whole sentence is fine; this tool checks it."},
                # Two apartment fields, because there are two facts and they are
                # not the same one. `unit` is where the fault is; a lift and a
                # lobby belong to nobody, so it is empty for them. `reporter_unit`
                # is where the person lives, and is always sent — it is who
                # reported this, and on chat there is no caller ID to tell us.
                #
                # The model does not have to keep both straight: it sends
                # `reporter_unit` plus `fault_location`, and the server decides
                # what `unit` becomes. That is deliberate — the old design had
                # the model express "this is a common-area fault" by OMITTING a
                # field, and an implicit branch is the kind this file has been
                # burned by before.
                # 18 Sep, owner, over the tickets table beside OXS's (every OXS
                # ticket reads "address · flat"): every ticket is filed under
                # the reporter's flat, so it is asked for with the building.
                # This reverses the 2 Sep gloss ("only if they volunteered
                # it"), which n8n_whatsapp_menu.py wrote and
                # n8n_whatsapp_payment.py now replaces by anchor.
                "reporter_unit": {
                    "type": "string",
                    "description": "The apartment the person reporting LIVES in. "
                                   "Every ticket is filed under the reporter's "
                                   "apartment, so ask for it together with the "
                                   "building, in the same question, every time: "
                                   "for a fault in the lobby, the lift or the car "
                                   "park as much as for one inside a flat. Send "
                                   "it whenever they gave it. A resident who will "
                                   "not give it still gets the ticket.",
                },
                "fault_location": {
                    "type": "string",
                    "enum": ["apartment", "common"],
                    # 16 Sep, the client's review ("a dirty sink in a private
                    # apartment is not a ticket"): the gloss now says which
                    # in-flat faults are the building's and which are the
                    # resident's own. The prompt carries the same line.
                    "description": "Where the FAULT is, not where they live. "
                                   "'apartment' for a building-caused fault that "
                                   "shows inside a flat: a leak from the riser or "
                                   "the flat above, a blocked main stack; "
                                   "'common' for a lift, lobby, stairwell, "
                                   "roof, car park, gate or yard. A resident's own "
                                   "fixtures, a blocked sink, a tap, an appliance, "
                                   "are theirs and not a ticket at all.",
                },
                "urgency": {
                    "type": "string",
                    # These four are a check constraint on requests.urgency, not
                    # a preference. Anything else is rejected by Postgres at
                    # insert time and comes back to the model as an English
                    # constraint error mid-Hebrew-conversation.
                    "enum": ["low", "normal", "high", "emergency"],
                    "description": "Infer this; never ask the resident for it. "
                                   "Use emergency only for flooding, fire, gas "
                                   "or someone trapped in a lift.",
                },
            },
            "required": ["description"],
        },
    },
    {
        "name": "verify_address",
        "description": (
            "Check a building — and an apartment, if there is one — against the "
            "list of buildings Homies actually manages, WITHOUT opening "
            "anything. Use it only when the address itself is the question: a "
            "resident asking whether we manage their building, or grounding a "
            "location during an emergency. It is NOT a step before "
            "open_request — open_request verifies on its own; for tickets call "
            "open_request directly. Pass building exactly as they wrote it; "
            "the whole sentence is fine. Pass unit only for a fault inside a "
            "flat. Returns building_found, the canonical address when the "
            "building is real, and when it is not — why, with the numbers we "
            "do manage on that street so you can offer them."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "building": {"type": "string",
                             "description": "The building as the resident wrote "
                                            "it — street and number, in any "
                                            "phrasing. Required."},
                "unit": {"type": "string",
                         "description": "Apartment number. Only for a fault "
                                        "inside a flat. Omit for common areas."},
            },
            "required": ["building"],
        },
    },
    {
        "name": "get_request_status",
        # 19 Oct: on WhatsApp the number they write from finds their tickets, so
        # the lookup comes first and a reference or an address is asked for only
        # when it found nothing. Until then "what is happening with my ticket?"
        # always became "send me the number or the address" (114528, 114536).
        "description": (
            "Call when the resident asks about an existing service call — its "
            "status, a follow-up, what happened to it, \"what's happening with my "
            "ticket?\". Call it at once, with whatever they gave, even nothing: "
            "the number they write from finds their own tickets, so you never "
            "ask for a reference, a building or an apartment before calling. "
            "Pass the reference if they quoted one, in any form: the whole "
            "thing, an older HM-prefixed one, or just the serial; the building "
            "if they named one (the apartment only narrows it). Name the type "
            "when they named it. Returns reference, status (open / in_progress / "
            "resolved / cancelled), dates and description, newest first; "
            "`by_phone` true when their number found them. `found` 0 means "
            "nothing on record for them, and only then do you ask for the "
            "reference or the building; or `ambiguous_building` with the names "
            "when what they typed fits more than one, and then you ask which "
            "rather than choosing. Read-only; the answer is live from the system."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "reference": {"type": "string",
                              "description": "The reference the resident quoted, as written."},
                "building": {"type": "string",
                             "description": "Street and number, if they named one. "
                                            "A partial name is fine — the match is loose. "
                                            "Empty otherwise: their number finds their tickets."},
                "unit": {"type": "string",
                         "description": "Apartment number. Leave out for a fault that is "
                                        "not inside a flat."},
                "type": {"type": "string",
                         "enum": ["plumbing", "electrical", "lighting", "elevator",
                                  "cleaning", "gardening", "pest_control", "locksmith",
                                  "fire_safety", "maintenance", "other", "complaint"],
                         "description": "What they named, if they named it — "
                                        "'the elevator' is elevator."},
            },
            "required": [],
        },
    },
    {
        # `notify_team`, since 14 Sep. Until 13 Sep this was `transfer_to_human`:
        # "hand this conversation to a person", called for money disputes,
        # anger, a request for a person, and "whenever unsure". On 13 Sep the
        # owner took every paging path out ("the bot won't turn off but would
        # mention the office"), and on 14 Sep refined it: the bot is 100% of
        # customer support; past its threshold it must not dead-end the
        # resident on a phone number, it says "I'll let the right team know"
        # -- and a Chatwoot mention "like regular" is what makes that true.
        # Same wire as feature 16 (a private note that @mentions the team),
        # new words: the bot NOTES a matter for its own team and keeps the
        # conversation. It never says who will call or when.
        #
        # The name is a prompt. "transfer" primed the model to step back and
        # announce a handover; "notify" is what actually happens. The jsonBody
        # still calls the debt-tools handler by its old name -- that handler is
        # the voice agents' too and writes the call_outcomes row and the
        # emergency ticket backstop. tools_text() hashes this list; see
        # EPOCH_COVERS.
        "name": "notify_team",
        "description": (
            "Let the right Homies team know about something you cannot finish "
            "yourself, and keep the conversation. This is not a transfer: you "
            "stay the one talking to the resident, and the team reads the note "
            "in its own time.\n"
            "Call it the moment the resident's ask is past your threshold: "
            "paying dues when get_payment_link returned no link, or arranging "
            "payments (both also a ticket, open_request with type payment; "
            "put its number in this description when you have it), a bill "
            "they dispute, a document "
            "they need (invoice, receipt, confirmation), moving in or out or a "
            "change of tenant, a contract, a price quote, the committee's own "
            "business, or anything else that "
            "only a person at Homies can complete. A plain how-much-do-I-owe "
            "question is get_balance's; a fault is open_request's; a ticket's "
            "status is get_request_status's. Those you do yourself.\n"
            # 18 Oct, the owner: a request for a manager gets help first, then
            # the questions, and the note only with the details in it.
            # 18 Oct, late (n8n_whatsapp_procedure.py): and the reason is said,
            # never the same question twice; nothing goes on without the matter.
            "A request for a manager or a person is not one of these yet: it "
            "does not say what they need. Answer like a good service rep: show "
            "you understand them, say plainly that before anything goes to a "
            "manager someone has to know what it is about, ask what happened, "
            "and try to sort it out yourself with your tools. If they insist, "
            "never the same question in the same words: explain again another "
            "way and make it easy (the topic alone is enough). Call it only for "
            "what is really past you, with the details in `description` (reason "
            "caller_request, unless the matter itself has a reason above). A "
            "request with nothing in it is never a note, however often they ask.\n"
            # 16 Sep, the client's review: no national numbers and no safety
            # instructions from the bot. The note and the ticket are the
            # whole response to an emergency, so they come first.
            "Call it for a PERSON in a bad state, the moment you hear it, "
            "before anything that can wait: somebody shut in a lift, on a roof, in a "
            "stairwell or a car park; somebody hurt, alone, frightened or "
            "panicking; anybody reporting gas, fire, flooding, or water near "
            "electricity. Reason `emergency`. It does not open the ticket and "
            "does not replace it; go on and open the ticket too.\n"
            "CALL IT BEFORE the reply that tells them the team knows. That "
            "sentence must never be written without this call behind it: "
            "calling this is the only thing that tells the team; writing "
            "that you told them tells nobody. Do not ask them to confirm "
            "first; for a matter past your threshold, the ask itself is the "
            "reason to call.\n"
            "Once per matter, not per message: a second question about the same "
            "thing is not a second note. A different matter later in the same "
            "conversation is.\n"
            "What the resident hears from you afterwards: that you have let the "
            "team know, in your own words, and what you can still do for them "
            "now. Never who will get back to them, never when, never a promise "
            "of what the team will do. Never the office phone unless they ask "
            "how to reach the office. Never which department; `department` is "
            "your judgment and is not spoken."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                # The reasons name the MATTER, because the note is what the
                # team reads. `distress` stays out (1 Sep): the debt-tools
                # backstop writes its needs_review ticket for `emergency` only,
                # and on WhatsApp a person in distress IS the emergency case.
                "reason": {
                    "type": "string",
                    "enum": ["payment", "billing", "move", "contract", "quote",
                             "emergency", "caller_request", "other"],
                    "description": "payment = paying dues, a payment "
                                   "arrangement, instalments; billing = a "
                                   "disputed charge or a document they need; "
                                   "move = moving in or out, a change of "
                                   "tenant; contract = a contract; quote = a "
                                   "price quote; emergency = a person in "
                                   "danger; caller_request = they asked for a "
                                   "person; other = anything else past you.",
                },
                # ADDED 1 Sep, so the note (and the backstop's row) is readable.
                "description": {
                    "type": "string",
                    "description": "What the resident wants, in Hebrew, in "
                                   "their own words. Send it every time: it is "
                                   "what the team reads, and on an emergency "
                                   "it is the only account that reaches them.",
                },
                # Which of the four teams gets the note. The model decides
                # from what the resident said -- no keyword table, the
                # owner's rule -- and the sub-workflow fills a default from
                # the reason when this is missing or not one of the four.
                # Never spoken to the resident.
                "department": {
                    "type": "string",
                    "enum": ["collections", "operations", "management", "service"],
                    "description": "Which team should read this: "
                                   "collections = money, payments, receipts, "
                                   "debt; operations = faults, technicians, "
                                   "works, emergencies; management = "
                                   "complaints, contracts, quotes, moving, "
                                   "the committee; service = anything else, "
                                   "or when unsure. Leave it out and the "
                                   "reason picks the team.",
                },
            },
            "required": ["reason", "description"],
        },
    },
    {
        "name": "get_balance",
        "description": (
            "Call when the resident asks about their balance, their debt, or "
            "how much they owe. "
            "IDENTITY FIRST: this needs the resident's full name "
            "AND their phone number, both typed by them in this conversation. "
            "Do not call it without both, do not use the number they are "
            "messaging from (not even when they say it is the same one: this "
            "is a security check, and it stays), and never fill either from a "
            "guess. A number from any country is fine, written with its "
            "country code. If they have not given both yet, ask once — one "
            "message, both facts, in your own words. If they push back, "
            "explain once, in one short sentence, that it is a security check "
            "that protects their details, and ask again. If they still will "
            "not type them, do not ask again: a team note (notify_team) that "
            "they asked for their balance and did not confirm their identity, "
            "then tell them the team knows. "
            # 5 Oct (fix 5): the owner, *"B make it type the number"*. On the
            # live run as Assaf Clix the bot asked for the number again and
            # again, the tenant wrote "I already told you twice, I'm writing
            # from my number", and a typed +63 number could never pass
            # (phoneOf() read it as not given; get_balance now uses
            # typedPhoneOf(), which takes a country code).
            # 1 Sep evening: an optional `unit` parameter documented as a
            # condition ("only if they asked about one specific apartment")
            # became a three-round interrogation — "עבור דירה מסוימת, או
            # באופן כללי?" — capped with "המערכת דורשת שאציין". No tool had
            # run; the question came from the schema. The schema is a prompt
            # too, and an optional field must say what to do in the normal
            # case, not name the rare one and leave the rest open.
            "The lookup finds the resident's own apartment by itself: never "
            "ask which apartment or whether they mean a specific one. Returns "
            "the resident's name, apartment, total owed and the unpaid months, or "
            "`identity_failed` when the name and the number do not belong to "
            "the same resident. Read-only — it cannot take a payment. Anyone "
            "who wants to actually pay gets their link from get_payment_link, "
            "which needs no name or number; a payment arrangement is a ticket "
            "(open_request, type payment) and a team note (notify_team); a "
            "receipt or a disputed amount is a team note."
        ),
        "input_schema": {
            "type": "object",
            "properties": {
                "name": {"type": "string",
                         "description": "The resident's full name, as they typed "
                                        "it. First name and surname, both."},
                "phone": {"type": "string",
                          "description": "The phone number as they typed it, "
                                         "digits and all. Not the number the "
                                         "message arrived from."},
                "unit": {"type": "string",
                         "description": "Apartment number, only when they asked "
                                        "about one specific apartment."},
            },
            "required": ["name", "phone"],
        },
    },
    {
        # 2 Sep: the owner's "idk" screenshot. Not knowing what you need is
        # not needing nothing, and the fix is a decision the MODEL makes, not
        # a keyword trigger — his words: "we input rules using keywords for
        # trigger and we created a dumb bot i want to prevent that from
        # happening again." The tool writes a staticData flag keyed by the
        # execution id; `Send` reads it back in the same run and attaches the
        # option rows under the model's own reply text. isExecuted is
        # spuriously true and was never an option; concurrent runs cannot see
        # each other's staticData (snapshot), and a later run's id differs,
        # so the flag cannot leak in either direction. Lives on the live
        # workflow as a Code tool, deployed by n8n_whatsapp_menu.py.
        "name": "show_menu",
        "description": (
            "Shows the resident the standard options list — open a service "
            "ticket, check an existing one, talk to a representative — "
            "attached by the system underneath your NEXT message. "
            "Use it whenever the resident does not know what they want, asks "
            "what you can do, or the conversation would stall with nothing "
            "concrete to act on. If you are about to write the options out in "
            "words — a list, bullets, 'you could open a ticket or check a "
            "balance' — stop: that is this tool's job. Call it and keep your "
            "message to the one short line that goes above the buttons. Never "
            "ask whether they would like to see the options and never "
            "announce that you are about to show them — the question costs "
            "the resident a whole round-trip; call this and show them in the "
            "same breath. Never use it while the matter is moving forward. "
            "But when the resident cannot answer what you asked and the "
            "matter is stuck — they say they do not know, and saying it "
            "differently did not help — showing the choices IS the way "
            "forward: one clarifying question, then this. Not twice in a "
            "row: once the options are in front of them, another list is "
            "noise. Takes no parameters."
        ),
        "input_schema": {"type": "object", "properties": {}, "required": []},
    },
    # 16 Sep: the client's own website as a lookup. The entries live in the Edge
    # Function (SERVICES in index.ts), not here and not in the prompt -- the
    # catalogue is ~4k characters and the prompt is 8.5k, so pasting it in would
    # grow the thing by half to answer a minority of turns.
    {
        "name": "get_service_info",
        "description": (
            "Call when the resident asks WHAT Homies does or HOW a service works, rather than reporting a fault: cleaning and how often, the bin room, the car park wash, pest control, gardening, the אב בית and what he does on a visit, inspections, the generator, fire detection, smoke fans, water pumps and the tank disinfection, how the committee's budget and collection work, renovations, managing a flat they own, short-term lets, or which areas Homies works in. One short topic in their own words is enough.\n"
            'It answers with facts, not a sentence to read out: put them in your own words, and only the ones they asked about.\nWhat came back is the whole answer. A frequency, a duration, a guarantee, an amount or a deadline that is not in those facts is not something you have: the topic coming back does not mean the number did, and how often is usually the very thing the catalogue says is agreed per building. Do not approximate it, do not average it, do not soften it into a roughly or a usually. Homies runs no promotions, discounts or free trials: never offer or imply one.\n'
            '`found` false means it is not there. Then say you do not have that and offer the office, the same as anything else you do not know — do not guess and do not reason it out from the name of the service.\n'
            'It holds no prices and no opening hours. Homies quotes per building, so a price question is a matter for the team (notify_team, reason quote); the hours you already know.'
        ),
        "input_schema": {
            "type": "object",
            "properties": {"topic": {"type": "string", "description": 'What they are asking about, in their own words, in Hebrew. Their phrasing is better than your summary of it.'}},
            "required": ["topic"],
        },
    },
    # 17 Sep: the payment link. OXS External API rev 1.3 returns the short
    # payment link per apartment on the finance read-only key, and the Edge
    # Function fetches it for the SENDER: identity is the number the chat
    # comes from, matched to residents.phone, by owner decision -- the link
    # shows and pays that apartment's balance, so it is the one read the
    # envelope number is allowed to unlock. Nothing typed is read; the only
    # argument is their words, kept beside the row. A link that came back
    # closes the matter (no ticket, no note); every found:false reason and
    # every arrangement keeps the 15 Sep route.
    {
        "name": "get_payment_link",
        "description": (
            "Call the moment a resident wants to pay, asks how or where to pay, "
            "asks for their payment link, or says after a balance that they will "
            "settle it. It needs NOTHING from them: the number they are writing "
            "from is matched to their apartment on our side. Do not ask for a "
            "name, a phone number, a building or an apartment first, do not call "
            "get_balance first, and do not ask whether they want the link; call "
            "this, then answer. It also covers a resident who RAISES the payment "
            "without naming a link: chasing a reminder or a follow-up they never "
            "got, saying they were meant to pay, asking what is happening with "
            "their payment. The link is the answer to all of those, and it is "
            "the WHOLE answer: you cannot see what was sent to them before, on "
            "any channel, so never account for why it did not arrive, never say "
            "it went to an email or an SMS — Homies sends neither through you, "
            "and this WhatsApp thread is your only channel — and never say you "
            "checked and found that it was sent. Measured on 24 Sep, invented "
            "whole. Three things "
            "you never do here, both measured on 24 Sep: offering it and waiting "
            "for a yes (\"I can send you a payment link if you'd like\") — it "
            "costs nothing, so send it; and answering that you cannot help with a "
            "payment update — you can, and this tool is how.\n"
            "`found` true: `link` is the resident's own payment link, and "
            "`building` and `apartment` say which flat it is for. Put the link "
            "in your reply exactly as returned, on a line of its own, inside a "
            "message of your own words: never alone, never retyped, shortened, "
            "described instead of given, or wrapped in markdown. It opens that "
            "apartment's balance and pays it. Say which flat it is for, and "
            "tell them in your own words that the link is personal, meant for "
            "their apartment only, and not to be passed on — the same care the "
            "payment_link_he template takes, because it is the same link and "
            "whoever opens it can pay against that flat. The amount is not in "
            "the result and you do not state one: how much they owe is "
            "get_balance's question, with its own identity check. A delivered "
            "link completes the matter: no ticket and no team note. Close it "
            "the way payment_link_he closes — invite them to write to you here "
            "if anything is unclear — and NOT with an offer of further help. "
            "\"How else can I help?\" reopens a matter that is finished and "
            "hands them a second decision when they only wanted the link. In "
            "the FIRST PERSON SINGULAR, unlike the template: write to ME here, "
            "not to us. This is the one reply that may end without a "
            "question.\n"
            "`found` false: `reason` is for you, not for them: do not explain it, "
            "and do not ask for a name or a phone number. The ticket route is "
            "unchanged: if you do not yet have their building and apartment, ask "
            "for them the way you would for any ticket; then open the payment "
            "ticket (open_request, type payment) and let the team know "
            "(notify_team, reason payment). A ticket exists only once "
            "open_request has returned its number; never say one is open "
            "before that.\n"
            "A payment ARRANGEMENT, instalments, a spread, a partial payment or a "
            "date is not this tool: that is the ticket and the note. Read-only on "
            "OXS; asked again, it returns the same stored link."
        ),
        "input_schema": {
            "type": "object",
            "properties": {"said": {"type": "string", "description": "What the resident wrote about paying, in Hebrew, in their own words. Kept beside the link for the team."}},
            "required": ["said"],
        },
    },
]


# ---------------------------------------------------------------------------
# Sort — decide what Meta gets back, and whether there is any work to do
# ---------------------------------------------------------------------------

SORT = r"""
// n8n hands the webhook body, query and headers on one item.
const item  = $input.first().json;
const q     = item.query   || {};
const body  = item.body    || {};
const head  = item.headers || {};

const VERIFY_TOKEN = __VERIFY_TOKEN__;
const APP_SECRET   = __APP_SECRET__;

// --- Meta's callback verification -----------------------------------------
// A GET with hub.mode=subscribe. The challenge must come back as PLAIN TEXT.
// Returning JSON here is why a Cloud API webhook silently refuses to save.
if (q['hub.mode'] === 'subscribe') {
  const ok = String(q['hub.verify_token'] || '') === VERIFY_TOKEN;
  return [{ json: { _reply: ok ? String(q['hub.challenge'] || '') : 'forbidden',
                    _work: false } }];
}

// --- Is this actually from Meta? -------------------------------------------
// Every POST Meta sends carries X-Hub-Signature-256: an HMAC-SHA256 of the raw
// body keyed on the app secret. Without checking it, this URL is a public
// endpoint that files service tickets for anybody who finds it — a forged
// envelope is indistinguishable from a resident, and the phone number in it
// decides whose ticket gets opened.
//
// The Crypto node hashes the RAW bytes. Re-serialising the parsed body does
// not reproduce them - key order, spacing and unicode escaping all differ -
// and the HMAC then fails on a payload that is otherwise perfectly valid.
// That is why the webhook node sets rawBody.
//
// Fails CLOSED. An unsigned or wrongly-signed POST is answered 200 — Meta must
// never be told to retry, and a caller who is not Meta learns nothing from the
// response — and then dropped.
//
// THE HMAC IS COMPUTED BY THE CRYPTO NODE UPSTREAM, NOT HERE.
// require('crypto') throws "Module 'crypto' is disallowed" on this instance:
// the Code node runs in a task-runner sandbox with builtins blocked, and that
// is a server setting we cannot reach. The Crypto node is native, needs no
// module, and keeps the secret in n8n's credential store rather than baked into
// this source - which is where it belonged anyway.
if (APP_SECRET) {
  const sent = String(head['x-hub-signature-256'] || '');
  const mine = 'sha256=' + String(item.signature || '');

  if (!sent.startsWith('sha256=')) {
    return [{ json: { _reply: '', _work: false, _rejected: 'unsigned' } }];
  }
  if (sent.length !== mine.length || sent !== mine) {
    return [{ json: { _reply: '', _work: false, _rejected: 'bad signature' } }];
  }
}

// --- A change notification -------------------------------------------------
const entry   = (body.entry || [])[0] || {};
const change  = (entry.changes || [])[0] || {};
const value   = change.value || {};
const msg     = (value.messages || [])[0];

// Delivery receipts and read receipts arrive on this same webhook and are not
// messages. Answer 200 and do nothing — Meta only needs the acknowledgement.
if (!msg) {
  return [{ json: { _reply: '', _work: false } }];
}

const from = String(msg.from || '');
const id   = String(msg.id || '');

// --- Duplicate suppression -------------------------------------------------
// On Meta's message id, which is stable across retries — never on content,
// because a resident who sends the same word twice means it twice.
const store = $getWorkflowStaticData('global');
store.seen = store.seen || {};
const now = Date.now();

// Evict anything older than the 24h window before testing, so the map cannot
// grow without bound.
for (const k of Object.keys(store.seen)) {
  if (now - store.seen[k] > 86400000) delete store.seen[k];
}
if (store.seen[id]) {
  return [{ json: { _reply: '', _work: false } }];
}
store.seen[id] = now;

// --- What the resident actually sent ---------------------------------------
// FOUR shapes carry words, not one. Plain text, a reply-button tap, a pick from
// a list menu, and Meta's older template-button payload.
//
// The two interactive shapes are new and they had to be handled the moment the
// menu existed: an `interactive` message carries NO `text` field, so under the
// previous parser a resident who tapped a button we ourselves had sent was told
// "I can only read text". Sending someone a menu and then not understanding
// their answer is worse than having no menu.
let text = '';
let tapped = '';
// The inbound message and the outbound reply are DIFFERENT strings, and on two
// of the three branches below `text` ends up holding the reply. Logging one as
// the other would put our own words in a resident's mouth in the transcript,
// so the inbound is carried separately from here on.
let inText = null;
if (msg.type === 'text' && msg.text) {
  text = String(msg.text.body || '');
} else if (msg.type === 'interactive' && msg.interactive) {
  const pick = msg.interactive.button_reply || msg.interactive.list_reply || {};
  tapped = String(pick.id || '');
  text   = String(pick.title || '');
} else if (msg.type === 'button' && msg.button) {
  text = String(msg.button.text || '');
}
inText = text.trim() ? text : null;
const msgType = tapped ? 'interactive' : String(msg.type || 'text');

// --- Which language to answer in -------------------------------------------
// There is one. Hebrew.
//
// The history, because this field looks vestigial and is not: language was the
// model's job until 8 Aug and it did not hold (an English row tapped, the Hebrew
// handover line back anyway, twice, from a real handset), so it moved into code
// as a per-phone preference with script detection. Script detection then kept
// firing on things that are not a language — a resident quoting HM-2026-1013 at
// a Hebrew conversation got answered in English — so on 12 Aug it was removed
// and Hebrew became the default with an explicit request as the only way out.
// Later the same day the request was to remove English entirely, so the way out
// went too.
//
// `lang` stays as a constant because it is written on every `messages` row and
// the dashboard reads it. One value today; the column does not have to change
// if a second language ever comes back.
const lang = 'he';

// --- Has this handset already been spoken to? ------------------------------
// The menu, the two tap lines and the switch line are all sent WITHOUT the
// model, so none of them are in the agent's memory. On 12 Aug that produced
// exactly the fault the prompt forbids: "היי" was answered with the menu, the
// resident wrote what broke, and the agent — looking at what it had every
// reason to read as the first message of the conversation — introduced itself
// a second time. No prompt rule can fix that, because from where the model
// sits it IS the first message. So the fact is carried in on the turn, the
// same way the language is.
store.greeted = store.greeted || {};
const greeted = store.greeted[from] === true;
store.greeted[from] = true;

// --- And WHAT it said, not just that it spoke -------------------------------
// `greeted` above is a flag, and a flag only fixes the case it was written for.
// The same hole was patched again on 25 Aug with `tapped_open`, and found a
// THIRD time on 26 Aug: a resident tapped "מצב קריאה קיימת", was asked for a
// reference number by the canned line below, answered "אין לי", and got
// "אני מבין. על מה אפשר לעזור?" back. The model had no question in front of
// it, so an answer read as an opening, and it opened. TAP_LINE's own comment
// argued this could not happen -- that a reference number says what it is --
// and it is right about the number and wrong about "I don't have one".
//
// So carry the SENTENCE. Every canned line leaves this node through said(),
// which means a line added later is covered by having been said, with nobody
// remembering to add a flag for it.
//
// Half an hour, and spent on the next message: it describes the turn the
// resident is answering, not a standing state. After that the agent's own
// memory holds the thread, because from there on the bot's turns are its own.
store.lastBot = store.lastBot || {};
for (const k in store.lastBot) {
  if (Date.now() - (store.lastBot[k].at || 0) > 60 * 60 * 1000) delete store.lastBot[k];
}
const said = (t) => { store.lastBot[from] = { text: t, at: Date.now() }; return t; };

// Media, location, stickers and reactions get the did-not-understand line
// without touching the model. A voice note is the interesting case and is
// deliberately out of this slice.
if (!text.trim()) {
  // A canned reply — flat `to`/`text`, because it goes to the same Send node
  // the agent feeds and that node reads them at the top level.
  return [{ json: {
    _reply: '', _work: false, _canned: true, _menu: false,
    to: from, lang, text: said(__MEDIA_LINE__[lang]),
    in_text: inText, msg_type: msgType, message_id: id,
  } }];
}

// --- A menu row that starts a flow ------------------------------------------
// 'open' and 'status' get the first question of their flow directly — the tap
// already said what the resident wants, and a model round-trip here produced a
// re-greeting on a real handset. 'human' and 'balance' fall through to the
// agent: 'human' becomes transfer_to_human, 'balance' becomes get_balance.
// The 'open' and 'status' taps were answered here with a canned line until
// 31 Aug, when the owner asked for nothing templated. They fall through to the
// model now, which answers the tap in its own words. The tap is then in the
// conversation memory, so store.tapped is no longer needed to stop the 25 Aug
// re-ask: the model can see for itself that a ticket was already asked for.

// --- A greeting, and nothing else ------------------------------------------
// This is the only case that gets the menu. Someone who opens with "שלום" has
// told us nothing, so offering choices is genuinely useful. Someone who opens
// with "there's a leak in the lobby" has told us everything, and answering that
// with a menu would undo the rule we just spent the morning writing: do not ask
// what happened when you have already been told.
//
// Anchored and whole-string, so "שלום, יש נזילה" is NOT a greeting — it has a
// fault in it. Trailing punctuation and an emoji or two are stripped first
// because "היי!!" is the same message as "היי".
const bare = text.trim()
  .replace(/[\p{Extended_Pictographic}️]/gu, '')
  .replace(/[\s!?.,־-]+$/u, '')
  .trim().toLowerCase();
const GREETING = new RegExp(
  '^(שלום|שלום רב|היי|הי|אהלן|אהלן וסהלן|יו|מה נשמע|מה קורה|בוקר טוב|צהריים טובים|' +
  'ערב טוב|לילה טוב|hi|hii|hey|hello|yo|good morning|good afternoon|good evening|' +
  'shalom|ahlan)$', 'u');

if (!tapped && GREETING.test(bare)) {
  // The menu body is what the resident reads, so that is what is remembered.
  // The Send menu node puts it on the wire; this node is where it is chosen.
  said(__MENU__[lang].body.text);
  return [{ json: {
    _reply: '', _work: false, _canned: false, _menu: true,
    to: from, text, lang, message_id: id,
    in_text: inText, msg_type: msgType,
    menu: __MENU__[lang],
  } }];
}

// `tapped` is the row id, and it is carried through NOT for routing — the agent
// reads the title like any other message — but so an execution can be read back
// later and tell a tap from someone typing the same words.
//
// Spent on the first message after the tap and then forgotten: it says what
// the resident just did, not a standing state. Half an hour, because somebody
// who taps and answers tomorrow is starting again. Stale entries are swept so
// the map cannot grow without limit.
store.tapped = store.tapped || {};
for (const k in store.tapped) {
  if (Date.now() - (store.tapped[k].at || 0) > 60 * 60 * 1000) delete store.tapped[k];
}
const lastTap = store.tapped[from];
const tappedOpen = !!lastTap && lastTap.kind === 'open'
  && (Date.now() - lastTap.at) < 30 * 60 * 1000;
if (lastTap) delete store.tapped[from];

// The line the resident is answering, when the workflow is what said it.
// Same half hour as the tap, and spent the same way.
const prevBot = store.lastBot[from];
const lastBot = prevBot && (Date.now() - prevBot.at) < 30 * 60 * 1000 ? prevBot.text : '';
delete store.lastBot[from];

// Always false on this branch -- a bare greeting returned the menu above and
// never reaches the model here -- but the field has to exist, because the
// "Reply usable?" guard reads it and an undefined there would make a one-word
// reply unjudgeable rather than merely wrong.
return [{ json: { _reply: '', _work: true, _canned: false, _menu: false,
                  to: from, text, tapped, lang, greeted, message_id: id,
                  tapped_open: tappedOpen, greeting: GREETING.test(bare),
                  last_bot: lastBot,
                  in_text: inText, msg_type: msgType } }];
"""


# ---------------------------------------------------------------------------
# Brain — the model, the tool loop, and the conversation so far
# ---------------------------------------------------------------------------

def from_ai(name, description):
    """One argument the model is allowed to fill in.

    `$fromAI` is how a tool-mode node declares a parameter to the agent: the name
    and the description become the tool's schema, so the description is prompt
    text and not a comment. Anything NOT wrapped in this is fixed by us and the
    model cannot touch it — which is how the phone number stays off the model.

    `get_balance` has a `phone` argument, and it is not that phone. The one this
    docstring means is the sender's, minted into the call id from the envelope
    and untouchable. The argument is a number the resident *typed*, which is
    half of proving who they are — and it is only worth anything because the
    model cannot substitute the envelope one for it.
    """
    return "$fromAI('%s', %s, 'string')" % (name, json.dumps(description, ensure_ascii=False))


# The envelope the tool webhook already speaks, so WhatsApp and both voice agents
# write through one router and one writer.
#
# `$('Sort').first().json.to` rather than `$json.to`: a tool runs inside the
# agent's execution, where the current item is the agent's own, and item pairing
# back to the trigger is not guaranteed. `.first()` on a named node is
# deterministic — and the phone must be deterministic, because it decides whose
# ticket this is.
TOOL_BODY = ("={{ JSON.stringify({ message: { call: {"
             " id: 'wa:' + $('Sort').first().json.to,"
             " assistantOverrides: { variableValues:"
             " { phone: $('Sort').first().json.to } } },"
             " toolCalls: [{ id: 'wa', function: { name: '%s',"
             " arguments: { %s } } }] } }) }}")


def js(src, **subs):
    for k, v in subs.items():
        src = src.replace("__%s__" % k, json.dumps(v, ensure_ascii=False))
    return src


def workflow(e):
    node = lambda **kw: dict({"parameters": {}, "typeVersion": 1}, **kw)

    verify = need(e, "WHATSAPP_WEBHOOK_VERIFY_TOKEN",
                  "any string you choose; you paste the same one into the Meta app.")
    key = need(e, "OPENROUTER_API_KEY", "the chatbot's model key. openrouter.ai -> Keys.")
    # Soft: an empty secret turns the signature check off rather than blocking a
    # deploy. That is the right default only because it is loud — the dry run
    # prints "signature: OFF" every time, so nobody can leave it off by accident.
    app_secret = e.get("APP_SECRET", "").strip()
    crypto_cred = e.get("N8N_CRYPTO_CRED_ID", "").strip()
    phone_id = later(e, "WHATSAPP_PHONE_NUMBER_ID",
                     "Meta app -> WhatsApp -> API Setup -> 'Phone number ID'.")
    later(e, "WHATSAPP_ACCESS_TOKEN",
          "Meta app -> WhatsApp -> API Setup -> temporary access token.")
    send_cred = e.get("N8N_WHATSAPP_CRED_ID", "").strip()
    log_cred = e.get("N8N_SUPABASE_CRED_ID", "").strip()
    log_url = e.get("SUPABASE_URL", "").strip().rstrip("/") + "/rest/v1/messages"
    status_cred = e.get("N8N_TOOLSECRET_CRED_ID", "").strip()
    fn_url = e.get("SUPABASE_URL", "").strip().rstrip("/") + "/functions/v1/debt-tools"
    base = e["N8N_BASE_URL"].strip().rstrip("/")

    return {
        "name": WF_NAME,
        "settings": {"executionOrder": "v1"},
        "nodes": [
            node(
                id="webhook", name="WhatsApp", type="n8n-nodes-base.webhook",
                typeVersion=2, position=[0, 0],
                # n8n registers the production webhook against this id, not the
                # path. Created without one, the workflow reports active:true and
                # every request still 404s "not registered".
                webhookId="homies-whatsapp-v1",
                parameters={
                    # Meta verifies with GET and delivers with POST, on the same
                    # URL. Both have to land here.
                    "multipleMethods": True,
                    "httpMethod": ["GET", "POST"],
                    "path": WEBHOOK_PATH,
                    "responseMode": "responseNode",
                    # rawBody keeps the exact bytes Meta signed, as binary,
                    # alongside the parsed body. Re-serialising the parsed
                    # object does not reproduce them, so without this the
                    # signature check below can only ever fail.
                    "options": {"rawBody": True},
                },
            ),
            # Between the webhook and Sort, because Sort cannot do this itself.
            # Writes the hex digest of the raw body to `signature`; Sort compares
            # it against Meta's header.
            #
            # alwaysOutputData so a GET, which carries no body to hash, still
            # produces an item and reaches Sort. Without it the verification
            # handshake dies here and the callback URL can never be saved.
            node(
                id="sign", name="Sign the raw body", type="n8n-nodes-base.crypto",
                # V2, not V1. V1 takes the secret as a plain node parameter,
                # which would write APP_SECRET into the workflow JSON — and n8n
                # itself refused the publish with "Missing or invalid required
                # parameters: secret" when this was set to 1. V2 reads it from
                # the crypto credential, which is where a secret belongs.
                typeVersion=2, position=[240, 0],
                parameters={
                    "action": "hmac",
                    "type": "SHA256",
                    "binaryData": True,
                    "binaryPropertyName": "data",
                    "dataPropertyName": "signature",
                    "encoding": "hex",
                },
                credentials={"crypto": {"id": crypto_cred, "name": "Homies Meta app secret"}},
                alwaysOutputData=True,
                onError="continueRegularOutput",
            ),
            node(
                id="sort", name="Sort", type="n8n-nodes-base.code",
                typeVersion=2, position=[480, 0],
                parameters={"jsCode": js(SORT, VERIFY_TOKEN=verify,
                                         APP_SECRET=app_secret,
                                         MEDIA_LINE=MEDIA_LINE, MENU=MENU,
                                         TAP_LINE=TAP_LINE)},
            ),
            node(
                id="respond", name="Answer Meta",
                type="n8n-nodes-base.respondToWebhook", typeVersion=1.1,
                position=[720, -180],
                parameters={
                    # text, not json — Meta's verification wants the bare
                    # challenge and rejects it wrapped in quotes.
                    "respondWith": "text",
                    "responseBody": "={{ $json._reply }}",
                    "options": {},
                },
            ),
            node(
                id="haswork", name="Is there a message?", type="n8n-nodes-base.if",
                typeVersion=2, position=[720, 60],
                parameters={"conditions": {
                    "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose"},
                    "conditions": [{
                        "id": "w",
                        "leftValue": "={{ $json._work }}",
                        "rightValue": "",
                        "operator": {"type": "boolean", "operation": "true", "singleValue": True},
                    }],
                    "combinator": "and",
                }},
            ),
            node(
                id="iscanned", name="Canned reply?", type="n8n-nodes-base.if",
                typeVersion=2, position=[720, 240],
                parameters={"conditions": {
                    "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose"},
                    "conditions": [{
                        "id": "c",
                        "leftValue": "={{ $json._canned }}",
                        "rightValue": "",
                        "operator": {"type": "boolean", "operation": "true", "singleValue": True},
                    }],
                    "combinator": "and",
                }},
            ),
            # --- The chat log -------------------------------------------
            # Two nodes, both fire-and-forget, both on the error-tolerant
            # setting: a log that can break a conversation is worse than no log.
            # If Supabase is down the resident still gets answered and the row
            # is simply missing, which the dashboard shows as a gap.
            #
            # Fed from the three If nodes rather than from Sort, because those
            # three branches are exactly the real inbound messages — a
            # verification GET, a duplicate and a rejected signature reach none
            # of them, so no extra condition is needed to exclude them.
            node(
                id="loginbound", name="Log inbound", type="n8n-nodes-base.httpRequest",
                typeVersion=4.2, position=[960, -180],
                parameters={
                    "method": "POST", "url": log_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    # in_text, NOT text. On the media and menu branches `text`
                    # holds the reply we are about to send, and logging that as
                    # the resident's message would put our words in their mouth.
                    "jsonBody": "={{ JSON.stringify({"
                                " phone: $json.to, direction: 'inbound',"
                                " sender: 'resident', body: $json.in_text,"
                                " message_type: $json.msg_type,"
                                " external_id: $json.message_id,"
                                " lang: $json.lang, source: 'n8n' }) }}",
                    "options": {"timeout": 10000},
                },
                credentials=({"httpHeaderAuth": {"id": log_cred, "name": LOG_CRED}}
                             if log_cred else {}),
                onError="continueRegularOutput", alwaysOutputData=True,
            ),
            # Runs BESIDE Send, not after it, and that is the only way the text
            # is reachable: after Send, $json is Meta's response and the words we
            # sent are gone. Sharing Send's input means the same item is in hand.
            #
            # Positioned ABOVE Send on purpose. executionOrder v1 walks the
            # canvas top to bottom, and when Send failed first — a recipient off
            # the test number's allow-list — the run aborted and this node never
            # ran at all. A send failure is exactly the moment the log matters
            # most, so it cannot sit downstream of one.
            #
            # The three sources put the reply in three different fields —
            # `output` from the agent, `text` from a canned line or the
            # handover, and the menu's own body — so all three are read. The
            # menu is checked FIRST: on that branch `text` still holds the
            # resident's greeting, and testing it first logged their own words
            # back as our reply.
            node(
                id="logreply", name="Log reply", type="n8n-nodes-base.httpRequest",
                typeVersion=4.2, position=[1200, -60],
                parameters={
                    "method": "POST", "url": log_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": "={{ JSON.stringify({"
                                " phone: $('Sort').first().json.to,"
                                " direction: 'outbound', sender: 'bot',"
                                " body: $json.menu ? $json.menu.body.text :"
                                " ($json.output || $json.text),"
                                " message_type: $json.menu ? 'interactive' : 'text',"
                                " lang: $('Sort').first().json.lang,"
                                " source: 'n8n' }) }}",
                    "options": {"timeout": 10000},
                },
                credentials=({"httpHeaderAuth": {"id": log_cred, "name": LOG_CRED}}
                             if log_cred else {}),
                onError="continueRegularOutput", alwaysOutputData=True,
            ),
            node(
                id="ismenu", name="Menu?", type="n8n-nodes-base.if",
                typeVersion=2, position=[720, 600],
                parameters={"conditions": {
                    "options": {"caseSensitive": True, "leftValue": "", "typeValidation": "loose"},
                    "conditions": [{
                        "id": "m",
                        "leftValue": "={{ $json._menu }}",
                        "rightValue": "",
                        "operator": {"type": "boolean", "operation": "true", "singleValue": True},
                    }],
                    "combinator": "and",
                }},
            ),
            # A SECOND send node rather than a conditional body on the first.
            #
            # A text message and an interactive one are different payloads —
            # `type: text` with `text.body` against `type: interactive` with a
            # whole `interactive` object — and folding both into one expression
            # produces a ternary spanning two payload shapes that nobody can read
            # and no execution log explains. Two nodes cost one node and are
            # obvious on the canvas.
            #
            # The payload itself is built in Sort, not here, so the menu's
            # wording lives in one place next to the language that chose it.
            node(
                id="sendmenu", name="Send menu", type="n8n-nodes-base.httpRequest",
                typeVersion=4.2, position=[960, 600],
                parameters={
                    "method": "POST",
                    "url": "https://graph.facebook.com/%s/%s/messages" % (GRAPH_VERSION, phone_id),
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": "={{ JSON.stringify({ messaging_product: 'whatsapp',"
                                " to: $json.to, type: 'interactive',"
                                " interactive: $json.menu }) }}",
                    "options": {"timeout": 20000},
                },
                credentials=({"httpHeaderAuth": {"id": send_cred, "name": SEND_CRED}}
                             if send_cred else {}),
            ),
            # The agent, and its four sub-nodes. Replaced a Code node that ran
            # the tool-use loop by hand against OpenRouter's HTTP API.
            #
            # What the Code node did better: the loop was 40 readable lines with
            # its iteration cap on line one, and a 402 from OpenRouter was caught
            # in a try/catch that answered with the handover sentence.
            #
            # What this does better, and why it wins: the model key now lives in
            # n8n's credential store instead of being interpolated into a code
            # string, conversation memory is a node rather than workflow static
            # data that does not survive a restore, and the two tools are visible
            # on the canvas as things the agent can reach rather than a URL buried
            # in a fetch call. The failure path is rebuilt below as a real error
            # branch, which is the one thing that had to be replaced rather than
            # inherited.
            node(
                id="agent", name="Answer the resident",
                type="@n8n/n8n-nodes-langchain.agent",
                typeVersion=3, position=[960, 60],
                parameters={
                    "promptType": "define",
                    # The turn opens with the language directive even now that
                    # there is only one language, because the failure it guards
                    # against is not a choice between two — it is a model
                    # answering an English-looking message in English out of
                    # habit. A resident who writes "ok" gets Hebrew back.
                    #
                    # A directive inside the user turn rather than in the system
                    # prompt on purpose: the system prompt is constant and this
                    # is not, and a constant instruction is exactly what the
                    # model was already failing to apply against live context.
                    #
                    # `greeted` rides beside it and is a fact the agent cannot
                    # see for itself: Sort knows a menu or a tap line went out
                    # without a model round-trip, and without being told, the
                    # agent introduces itself again on what it reads as message
                    # one.
                    #
                    # THIS LINE OUTRANKS THE SYSTEM PROMPT, and that cut both
                    # ways on 25 Aug. A dashboard edit of 23 Aug had made the
                    # first-message branch say "name, then a polite offer of
                    # help, and THEN address the body" -- so a balance question
                    # got the whole opener pasted above it, and a mid-thread
                    # "היי" got a full reintroduction, while the system prompt
                    # said the opposite in both places and lost 11 times out of
                    # 11 in the probe fan-out. Whatever the first message must
                    # do, it is said HERE, in one sentence per branch, and the
                    # prompt agrees with it rather than the other way round.
                    # Mirrors the live node exactly; see prompt.md.
                    #
                    # NO DASH IN HERE EITHER (25 Aug). This string is
                    # appended to EVERY resident message, so six em
                    # dashes sat beside every turn the model ever saw
                    # -- a stronger example than any rule in the system
                    # prompt, and the reason the prompt cleanup alone
                    # would not have held. Colons and full stops carry
                    # the same meaning; the branches are unchanged.
                    "text": "={{ '[ענה על ההודעה הזאת בעברית, תמיד, גם אם"
                            " ההודעה באנגלית.]'"
                            " + ($json.greeted"
                            " ? ' [אתם כבר באמצע שיחה. לא מציגים את עצמך שוב"
                            " ולא כותבים \"במה אפשר לעזור\". אם ההודעה היא רק"
                            " ברכה: ברכה קצרה בחזרה וממשיכים מאיפה שהפסקתם."
                            " אם יש בה תוכן: בלי פתיח בכלל, ישר לעניין.]'"
                            " : ' [זו ההודעה הראשונה בשיחה. פתח בשם: היי, כאן"
                            " מיכאל מהומי'ז. אם ההודעה היא רק ברכה (גם \"מה נשמע\""
                            " ו\"מה המצב\" הן ברכה, לא שאלה. לא עונים עליהן ולא"
                            " מחזירים אותן), הוסף הצעת עזרה אחת: במה אפשר לעזור?"
                            " אם יש בהודעה תוכן, בלי \"במה אפשר לעזור\" בכלל:"
                            " השם, ואז ישר מטפלים במה שנכתב, באותה הודעה.]')"
                            # A tap on "פתיחת קריאת שירות" IS the request, so
                            # the offer would re-ask an answered question. The
                            # model cannot know the tap happened -- the line it
                            # was answered with was canned -- so Sort tells it.
                            " + ($json.tapped_open ? ' [הדייר כבר ביקש לפתוח"
                            " קריאה, וכבר אמרנו לו לספר מה קרה. אל תציע לפתוח"
                            " קריאה, הוא כבר ביקש. אחרי שסיפר, שאל באיזה בניין"
                            " ואיזו דירה גרים.]' : '')"
                            # The turn the resident is answering, when the
                            # workflow said it rather than the model. Stated as
                            # a fact and nothing more: what the sentence means
                            # and what to do about it is the prompt's job, and
                            # the prompt already has a section on every one of
                            # these lines. An instruction here would be a second
                            # prompt nobody reads beside the first.
                            " + ($json.last_bot ? ' [ההודעה הזאת היא תשובה. מה"
                            " שנכתב לדייר לפני כן נשלח על ידי המערכת ולא על ידך,"
                            " ולכן אין לו זכר בזיכרון שלך: ' + $json.last_bot"
                            " + ']' : '')"
                            " + String.fromCharCode(10) + $json.text }}",
                    "options": {"systemMessage": system_prompt()},
                },
                # A model error must not take the workflow down. OpenRouter 402s
                # on every call while the balance is empty, and a resident who
                # gets silence is worse off than one told a person will follow up.
                onError="continueErrorOutput",
                # Absorbs a transient provider blip before it reaches a resident.
                # It does NOT cover the 11 Aug failure — see "Reply usable?",
                # where the generation errored and the node still reported
                # success — but it covers the failures that do throw.
                retryOnFail=True, maxTries=3, waitBetweenTries=5000,
            ),
            node(
                id="model", name="OpenRouter", type="@n8n/n8n-nodes-langchain.lmChatOpenRouter",
                typeVersion=1, position=[960, 420],
                parameters={"model": MODEL, "options": {"maxTokens": MAX_TOKENS,
                                                        "temperature": TEMPERATURE}},
                credentials={"openRouterApi": {"id": e.get("N8N_OPENROUTER_CRED_ID", "").strip(),
                                               "name": "Homies OpenRouter"}},
                retryOnFail=True, maxTries=3, waitBetweenTries=5000,
            ),
            # Keyed on the phone number off the WhatsApp envelope, which is the
            # same rule as everywhere else here: never anything the resident
            # typed. A hardcoded key would cross every resident's conversation
            # into one thread.
            node(
                id="memory", name="Conversation so far",
                type="@n8n/n8n-nodes-langchain.memoryBufferWindow",
                typeVersion=1.3, position=[1200, 420],
                # THE `-2` IS A MEMORY EPOCH, and it is deliberate. Simple
                # Memory lives in the n8n process, not in a table, so there is
                # no way to delete one poisoned conversation: a workflow save
                # does not clear it and neither does a reactivate. On 26 Aug one
                # test handset had four identical
                # "אין לי" → "אני מבין. על מה אפשר לעזור?" pairs sitting in its
                # window, which is a three-shot demonstration of the exact fault
                # being fixed, and it would have argued with the fix. Bumping
                # the suffix abandons every old buffer at once. Bump it again
                # the next time a bad turn has to be forgotten; the cost is that
                # everyone mid-conversation starts fresh, which is cheap.
                # Bumped to -3 on 27 Aug: the test handset's buffer held a full
                # day of elevator test runs, so the model imitated its own old
                # turns (skipping the new ask-what-happened rule) and imported
                # one building's fault details into another building's ticket.
                # Bumped to -5 on 1 Sep, and this time the deploy asserts it:
                # see MEMORY_EPOCH and check_memory_epoch() at the top. Four
                # behaviour fixes shipped that afternoon without a bump and the
                # owner's own handset kept answering out of a 36-message buffer.
                parameters={"sessionIdType": "customKey",
                            "sessionKey": "={{ $json.to }}-%d" % MEMORY_EPOCH,
                            "contextWindowLength": MEMORY_TURNS},
                # 12 until 8 Aug. Raised because the language choice now lives
                # HERE and nowhere else: a resident who asks for English is
                # remembered only for as long as that request is still inside
                # the window, and at 12 messages it scrolls out mid-conversation
                # and the bot silently reverts to Hebrew. 30 covers any service
                # conversation; at gemini-2.5-flash prices the extra context is
                # a rounding error. A hard per-phone language field belongs in
                # an n8n Data Table, which this instance supports and which is
                # the right fix when the toggle needs to survive indefinitely.
            ),
            # Both tools POST the Vapi-shaped envelope the tool webhook already
            # speaks, so WhatsApp and the voice agents write through one router
            # and one writer. The phone is interpolated from the item, NOT a
            # placeholder — a placeholder is something the model fills in, and
            # the model must never be able to choose whose ticket this is.
            node(
                id="tool_open", name="open_request",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[1440, 420],
                parameters={
                    "method": "POST",
                    "url": base + "/webhook/homies-debt-tools",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "open_request",
                        "description: %s, type: %s, building: %s, reporter_unit: %s,"
                        " fault_location: %s, urgency: %s" % (
                            from_ai("description", tool("open_request")["input_schema"]["properties"]["description"]["description"]),
                            from_ai("type", (tool("open_request")["input_schema"]["properties"]["type"].get("description", "") + " ").lstrip()
                                    + "One of " + "/".join(tool("open_request")["input_schema"]["properties"]["type"]["enum"])),
                            from_ai("building", tool("open_request")["input_schema"]["properties"]["building"]["description"]),
                            # `unit` is deliberately NOT offered to the model.
                            # The server derives it from these two, so there is
                            # no way for the model to pin a lobby leak to a flat
                            # by filling the wrong field.
                            from_ai("reporter_unit",
                                    tool("open_request")["input_schema"]["properties"]["reporter_unit"]["description"]),
                            from_ai("fault_location",
                                    tool("open_request")["input_schema"]["properties"]["fault_location"]["description"]
                                    + " One of apartment/common."),
                            from_ai("urgency", tool("open_request")["input_schema"]["properties"]["urgency"]["description"]
                                    + " One of low/normal/high/emergency."),
                        )),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("open_request")["description"],
                },
            ),
            # The node name is what the model calls; the function name inside
            # the body is what debt-tools dispatches on, and that handler is
            # shared with the voice agents, so it keeps its old name.
            node(
                id="tool_transfer", name="notify_team",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[1680, 420],
                parameters={
                    "method": "POST",
                    "url": base + "/webhook/homies-debt-tools",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "transfer_to_human",
                        ", ".join((
                            "reason: %s" % from_ai(
                                "reason",
                                tool("notify_team")["input_schema"]["properties"]["reason"]["description"]
                                + " One of "
                                + "/".join(tool("notify_team")
                                           ["input_schema"]["properties"]["reason"]["enum"]) + "."),
                            "description: %s" % from_ai(
                                "description",
                                tool("notify_team")["input_schema"]
                                ["properties"]["description"]["description"]),
                            "department: %s" % from_ai(
                                "department",
                                tool("notify_team")["input_schema"]
                                ["properties"]["department"]["description"]),
                        )),
                    ),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("notify_team")["description"],
                },
            ),
            # The one tool that skips the n8n router. The router answers Vapi
            # locally and forwards writes async — right for a write, wrong for
            # a lookup that needs a real synchronous answer. Same envelope,
            # same Edge Function the voice agents' status tool calls, secret
            # in the credential store.
            node(
                id="tool_status", name="get_request_status",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[1920, 420],
                parameters={
                    "method": "POST",
                    "url": fn_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "get_request_status",
                        "reference: %s, building: %s, unit: %s, type: %s" % (
                            from_ai("reference",
                                    "The reference the resident quoted, exactly as "
                                    "written, whether that is the whole reference, an "
                                    "older HM-prefixed one, or just the serial. "
                                    "Empty if none was quoted."),
                            from_ai("building", "Street and number, if they named one. "
                                                "A partial name is fine. Empty otherwise: "
                                                "their number finds their tickets."),
                            # Empty for anything shared. Since 19 Aug the handler
                            # no longer requires it, and requiring it here would
                            # put the unanswerable question back one layer down.
                            from_ai("unit", "Apartment number. Empty for a lift, a lobby "
                                            "light, a gate — anything not inside a flat."),
                            from_ai("type", "One of plumbing/electrical/lighting/elevator/"
                                            "cleaning/gardening/pest_control/locksmith/"
                                            "fire_safety/maintenance/other/complaint, if they named "
                                            "the thing. Empty otherwise."),
                        )),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("get_request_status")["description"],
                },
                credentials=({"httpHeaderAuth": {"id": status_cred,
                                                 "name": "Homies tool secret"}}
                             if status_cred else {}),
            ),
            # Same direct-to-Edge-Function route as the status lookup, for the
            # same reason: a balance answer has to be synchronous and live.
            #
            # Both identity fields come from the model, which means they come
            # from what the resident typed — that is the point. The envelope
            # number stopped being an identity on 13 Aug: the function no
            # longer looks at it for a balance, so there is nothing here to
            # take off the Sort item. The check is the function's, not this
            # node's; a model that calls the tool with a blank name gets
            # `need_identity` back and has to go and ask.
            node(
                id="tool_balance", name="get_balance",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[2160, 420],
                parameters={
                    "method": "POST",
                    "url": fn_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "get_balance",
                        "name: %s, phone: %s, unit: %s" % (
                            from_ai("name",
                                    "The resident's full name exactly as they "
                                    "typed it in this conversation — first name "
                                    "and surname. Required."),
                            from_ai("phone",
                                    "The phone number exactly as they typed it "
                                    "in this conversation. NOT the number the "
                                    "message arrived from. Required."),
                            from_ai("unit",
                                    "Apartment number, only if they asked about "
                                    "one specific apartment. Empty otherwise."),
                        )),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("get_balance")["description"],
                },
                credentials=({"httpHeaderAuth": {"id": status_cred,
                                                 "name": "Homies tool secret"}}
                             if status_cred else {}),
            ),
            # Straight at the Edge Function for the third time, and for the
            # same reason as the other two: this is a lookup a resident is
            # waiting on, not a write that can be forwarded async.
            #
            # It reads nothing about any person — buildings and apartment
            # numbers only — so unlike the balance tool it has no identity
            # question to answer. What it does have is a job to do BEFORE
            # open_request, which is the one ordering the prompt has to enforce
            # and this node cannot.
            node(
                id="tool_address", name="verify_address",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[2400, 420],
                parameters={
                    "method": "POST",
                    "url": fn_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "verify_address",
                        "building: %s, unit: %s" % (
                            from_ai("building",
                                    "The building as the resident wrote it — "
                                    "street and number, any phrasing. The whole "
                                    "sentence is fine. Required."),
                            from_ai("unit",
                                    "Apartment number, only for a fault inside "
                                    "a flat. Empty for a lift, lobby, stairwell "
                                    "or anything in the common areas."),
                        )),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("verify_address")["description"],
                },
                credentials=({"httpHeaderAuth": {"id": status_cred,
                                                 "name": "Homies tool secret"}}
                             if status_cred else {}),
            ),
            # 16 Sep: the client's own website, as a lookup. Fourth straight
            # call to the Edge Function, and the only one that reads no data
            # about anybody -- the answer is the same for every resident, which
            # is exactly why it does not belong in the prompt where it would be
            # re-read on every turn to serve a minority of them.
            #
            # `topic` is the resident's own wording, deliberately. The matcher
            # on the other side works on substrings with the definite article
            # collapsed, so it copes with Hebrew's glued prefixes -- and a
            # model's tidy summary of a question loses the very words it
            # matches on.
            node(
                id="tool_services", name="get_service_info",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[2640, 420],
                parameters={
                    "method": "POST",
                    "url": fn_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "get_service_info",
                        "topic: %s" % from_ai(
                            "topic",
                            tool("get_service_info")["input_schema"]
                                ["properties"]["topic"]["description"]),
                    ),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("get_service_info")["description"],
                },
                credentials=({"httpHeaderAuth": {"id": status_cred,
                                                 "name": "Homies tool secret"}}
                             if status_cred else {}),
            ),
            # 17 Sep: the payment link, direct to the Edge Function like the
            # other reads. TOOL_BODY puts the sender's number in the call id
            # and in variableValues.phone, so the model cannot choose whose
            # link this is; the only $fromAI is their words.
            node(
                id="tool_paylink", name="get_payment_link",
                type="n8n-nodes-base.httpRequestTool",
                typeVersion=4.2, position=[2880, 420],
                parameters={
                    "method": "POST",
                    "url": fn_url,
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    "jsonBody": TOOL_BODY % (
                        "get_payment_link",
                        "said: %s" % from_ai(
                            "said",
                            tool("get_payment_link")["input_schema"]
                                ["properties"]["said"]["description"]),
                    ),
                    "options": {"timeout": 25000},
                    "descriptionType": "manual",
                    "toolDescription": tool("get_payment_link")["description"],
                },
                credentials=({"httpHeaderAuth": {"id": status_cred,
                                                 "name": "Homies tool secret"}}
                             if status_cred else {}),
            ),
            # The error branch. Not a nicety: this is the sentence the Code node
            # used to produce from its own catch block, and without it a model
            # failure is a resident who is never answered at all.
            node(
                id="handover", name="Hand over instead", type="n8n-nodes-base.set",
                typeVersion=3.4, position=[1200, 240],
                parameters={"assignments": {"assignments": [
                    {"id": "to", "name": "to", "type": "string",
                     "value": "={{ $('Sort').item.json.to }}"},
                    # A literal, not an expression: one language, one line. It
                    # picked between two on `lang` until 12 Aug.
                    {"id": "text", "name": "text", "type": "string",
                     "value": HANDOVER_LINE},
                ]}, "options": {}},
            ),
            node(
                id="send", name="Send", type="n8n-nodes-base.httpRequest",
                typeVersion=4.2, position=[1440, 60],
                parameters={
                    "method": "POST",
                    "url": "https://graph.facebook.com/%s/%s/messages" % (GRAPH_VERSION, phone_id),
                    # The token is a credential, not a header parameter — see
                    # ensure_send_cred(). The phone number id stays in the URL
                    # because it identifies the sender and is not a secret.
                    "authentication": "genericCredentialType",
                    "genericAuthType": "httpHeaderAuth",
                    "sendBody": True, "specifyBody": "json",
                    # NO DASH LEAVES THIS WORKFLOW, whoever wrote the sentence.
                    #
                    # The prompt forbids "—" and 220 instances of it were taken
                    # out of the prompt on 25 Aug, because a rule that argues
                    # with its own examples loses. That makes the model unlikely
                    # to type one; this makes it impossible. Every outgoing
                    # message passes through here, canned lines and model
                    # replies alike, so one expression covers all of them. A
                    # comma is the substitution because that is what the dash
                    # was standing in for in every line we had.
                    # AND NEITHER DOES A BRACKET.
                    #
                    # Every instruction the model reads on a turn arrives inside
                    # square brackets: the language line, the mid-conversation
                    # line, the tap line, and since 26 Aug the last_bot line. On
                    # 26 Aug a probe came back
                    # "אוקיי, תודה. [The user said they live in building 12...]"
                    # -- the model's own reasoning, in English, formatted like
                    # the instructions beside it, addressed to nobody and about
                    # to be sent to a resident. Intermittent, so it cannot be
                    # tested away; two more runs of the same turn were clean.
                    # A bracketed span is never something a service agent types,
                    # so it comes off here for the same reason the dash does.
                    "jsonBody": "={{ JSON.stringify({ messaging_product: 'whatsapp',"
                                " to: $('Sort').item.json.to, type: 'text',"
                                " text: { body: String($json.output || $json.text || '')"
                                r".replace(/\[[^\]]*\]/g, ' ')"
                                r".replace(/\s*[—–]\s*/g, ', ')"
                                r".replace(/,\s*,/g, ',').replace(/\s+,/g, ',')"
                                r".replace(/,\s*\./g, '.')"
                                r".replace(/\s{2,}/g, ' ').trim() } }) }}",
                    "options": {"timeout": 20000},
                },
                credentials=({"httpHeaderAuth": {"id": send_cred, "name": SEND_CRED}}
                             if send_cred else {}),
            ),
            # --- The options, again, after a dead-end reply -----------------
            # Chained AFTER Send, which is the only ordering Meta respects: two
            # parallel HTTP calls can arrive swapped, and a menu that lands
            # before the reply reads as changing the subject.
            #
            # The test was a reference number in the reply, and it was too
            # narrow: "אוקיי." to a pasted sentence, and the handover line,
            # are both dead ends and both left the resident staring at a wall
            # — on a real handset, twice, with a prompt rule against it that
            # history outvoted. The deterministic version: a reply that asks a
            # question is mid-flow and gets no menu; a reply that asks nothing
            # has nowhere to go, so the options follow it. This covers the
            # reference replies the old test caught, the bare acknowledgements
            # it missed, and the handover line.
            #
            # Reads the text from whichever node produced it — Hand over
            # instead on the error branch FIRST, because on that branch the
            # agent's main output is empty and .first() on it throws. Canned
            # branches produce neither, evaluate to '', and fail notEmpty —
            # correctly, since every canned line ends with a question anyway.
            # --- Is what the model produced actually a reply? ---------------
            # On 11 Aug a resident asked for their balance, gave their name,
            # and was sent the single word "אני". The tool had worked:
            # get_balance returned ₪9,984 across two months. What failed was the
            # generation *after* it — OpenRouter returned
            # finish_reason "error" with one completion token, and the agent
            # node reported success carrying that one word as its answer.
            #
            # This is why onError and retryOnFail are not enough on their own.
            # Neither fires, because nothing threw. The node succeeded; it
            # succeeded with a fragment.
            #
            # The test is word count, not length. Every reply this agent has any
            # business sending is a sentence — it answers a question or asks
            # one — and the canned one-liners are on other branches entirely. A
            # single word is a broken generation whatever the word is, and
            # "אני" is exactly as long as a legitimate Hebrew word, so length
            # cannot tell them apart.
            #
            # THAT LAST CLAIM WAS FALSE, and cost a resident a service call on
            # 25 Aug. Write הי twice inside a day and the mid-thread rule is to
            # answer with a short greeting and nothing else -- "היי." -- one
            # word, correct, and read here as a broken generation. The rescue
            # fired, opened a ticket, and told them it was with the team. One
            # word is only evidence of failure when the message being answered
            # asked for more than one, so a greeting is exempt. Empty still
            # fails, and a one-word answer to anything else still fails.
            #
            # Failing this sends the handover line instead, which is the honest
            # answer: we could not produce one, and a person will follow up.
            node(
                id="usable", name="Reply usable?", type="n8n-nodes-base.if",
                typeVersion=2, position=[1200, 60],
                parameters={"conditions": {
                    "options": {"caseSensitive": True, "leftValue": "",
                                "typeValidation": "loose"},
                    "conditions": [{
                        "id": "words",
                        "leftValue": "={{ (() => { const w = String($json.output"
                                     r" || '').trim().split(/\s+/).filter(Boolean).length;"
                                     " if (w >= 2) return true;"
                                     " return w === 1 && $('Sort').first().json.greeting === true;"
                                     " })() }}",
                        "rightValue": "",
                        "operator": {"type": "boolean", "operation": "true",
                                     "singleValue": True},
                    }, {
                        # THE PHANTOM TICKET, caught 19 Aug with the run in front
                        # of me. The agent answered an address with "\u05e4\u05ea\u05d7\u05ea\u05d9 \u05e7\u05e8\u05d9\u05d0\u05d4
                        # \u05e2\u05dc \u05e0\u05d6\u05d9\u05dc\u05ea \u05de\u05d9\u05dd \u05d1\u05dc\u05d5\u05d1\u05d9, \u05de\u05e1\u05e4\u05e8 255-1048-26" and the
                        # execution shows one tool call, verify_address. No row
                        # was written, and the number it read out belongs to
                        # somebody else's ticket. The resident is left believing
                        # a request exists, holding a reference that will resolve
                        # to a stranger's fault if they ever quote it.
                        #
                        # Known since 12 Aug as defect 5 and left to the prompt,
                        # which already forbids it and was obeyed on every other
                        # run. A rule the model follows most of the time is not a
                        # guard; this is, because it reads the execution rather
                        # than the intention.
                        #
                        # False sends the reply to "Hand over instead" — the same
                        # branch a degenerate answer takes — so the resident gets
                        # a person instead of a number that is not real.
                        "id": "phantom",
                        "leftValue":
                            # TWO THINGS THIS EXPRESSION HAS TO SURVIVE, both of
                            # which bit on 19 Aug and neither of which is about
                            # the logic:
                            #
                            # 1. `}}` ANYWHERE INSIDE ENDS THE EXPRESSION. n8n
                            #    closes on the first `}}` it meets, so an arrow
                            #    function's `}` next to the closing brace \u2014 the
                            #    natural `}})()` \u2014 truncates the whole thing and
                            #    the node reports "invalid syntax". Every brace
                            #    that would touch another has a space in it.
                            #
                            # 2. The backslashes are SINGLE. Written `\\b` in
                            #    Python source they reach n8n as `\\b`, which in
                            #    a JS regex is a literal backslash followed by b
                            #    \u2014 a valid pattern that matches nothing here. A
                            #    raw string keeps them as the word boundaries
                            #    they are meant to be.
                            r"={{ (() => {"
                            r" const t = String($json.output || '');"
                            # A REFERENCE ALONE IS NOT A CLAIM \u2014 learned live
                            # on 27 Aug. Every status reply quotes a reference
                            # (including OXS's five-digit serials, hence
                            # \d{3,6}), so testing for the number alone made
                            # the guard kill correct status answers and let
                            # the rescue mint junk tickets whose description
                            # is the transcript (255-1130-26, plus two purged
                            # rows from 24 Aug). A claim is the OPENING
                            # language: the exact "X \u05e7\u05e8\u05d9\u05d0\u05d4" phrases, or a
                            # first-person \u05e4\u05ea\u05d7\u05ea\u05d9/\u05e4\u05ea\u05d7\u05e0\u05d5 anywhere near a
                            # reference. "\u05e0\u05e4\u05ea\u05d7\u05d4 \u05d1\u05be26.8" in a status reply
                            # matches neither.
                            # WIDENED 1 SEP, after it missed by one letter. The
                            # bot wrote "\u05e4\u05ea\u05d7\u05ea\u05d9 \u05e7\u05e8\u05d9\u05d0\u05ea \u05e9\u05d9\u05e8\u05d5\u05ea" \u2014 the construct
                            # form \u05e7\u05e8\u05d9\u05d0\u05ea, not \u05e7\u05e8\u05d9\u05d0\u05d4 \u2014 called no tool, and the
                            # resident was told a ticket existed that did not.
                            # Same failure as the transfer guard missing \u05d4\u05e2\u05d1\u05e8\u05ea\u05d9:
                            # an exact-phrase list cannot cover a language that
                            # inflects. Now: the verb, optionally an indirect
                            # object, then the noun in either form.
                            #
                            # STILL VERB-FIRST ONLY, deliberately. A status reply
                            # says "\u05d4\u05e7\u05e8\u05d9\u05d0\u05d4 \u05e0\u05e4\u05ea\u05d7\u05d4 \u05d1\u05be26.8" \u2014 noun then verb \u2014 and
                            # matching that order would kill correct status
                            # answers, which is exactly the 27 Aug regression
                            # described above.
                            " const claims = /(\u05e4\u05ea\u05d7\u05ea\u05d9|\u05e4\u05ea\u05d7\u05e0\u05d5|\u05e0\u05e4\u05ea\u05d7\u05d4|\u05e0\u05e4\u05ea\u05d7\u05d5)( (\u05dc\u05da|\u05dc\u05db\u05dd|\u05dc\u05db\u05df|\u05db\u05d1\u05e8|\u05d0\u05ea))* ?\u05d4?\u05e7\u05e8\u05d9\u05d0[\u05d4\u05ea]/.test(t)"
                            ";"
                            " if (!claims) return true;"
                            # DO NOT ASK THE TOOL NODE WHETHER IT RAN. Both ways
                            # of asking are wrong, and each was live for a while
                            # on 1 Sep. `isExecuted` is spuriously true — it
                            # describes the node being reachable — so the guard
                            # never fired and phantoms went out. `.all()` throws
                            # from inside this If, so the guard fired on EVERY
                            # ticket confirmation, replacing correct answers with
                            # the canned line in "Hand over instead" and calling
                            # the rescue on tickets that already existed.
                            #
                            # The reply itself carries the honest signal. A
                            # reference only exists because open_request returned
                            # one, and ours have a fixed shape. A claim with no
                            # reference in that shape is a phantom — including
                            # the invented `HM-20240703-12345` seen on 1 Sep,
                            # which is why the old HM form is not accepted here.
                            r" return /\b\d{3}-\d{3,6}-\d{2}\b/.test(t);"
                            " } )() }}",
                        "rightValue": "",
                        "operator": {"type": "boolean", "operation": "true",
                                     "singleValue": True},
                    }],
                    "combinator": "and",
                }},
            ),
        ],
        "connections": {
            # TWO OUTPUTS, NOT ONE. `multipleMethods` gives the webhook node one
            # output per method in the order they are listed — GET on 0, POST on
            # 1 — and this connected only the first.
            #
            # The result passes every check you would think to run. Meta's
            # verification is a GET, so the callback URL saves and the dashboard
            # shows a verified webhook. Then every actual message arrives as a
            # POST on output 1, lands on nothing, and the execution ends
            # `success` having run one node. No error, no retry, no reply — the
            # resident is simply never answered.
            #
            # Caught 8 Aug by posting a real message envelope at the live URL
            # before anything was connected in Meta. It would not have been
            # caught by the verification handshake, which is the test everybody
            # runs.
            "WhatsApp": {"main": [
                [{"node": "Sign the raw body", "type": "main", "index": 0}],  # GET
                [{"node": "Sign the raw body", "type": "main", "index": 0}],  # POST
            ]},
            "Sign the raw body": {"main": [[{"node": "Sort", "type": "main", "index": 0}]]},
            # Answering is never gated on there being work. A delivery receipt,
            # a duplicate and a photo all write nothing and all still have to
            # return 200, or Meta retries them forever.
            "Sort": {"main": [[
                {"node": "Answer Meta", "type": "main", "index": 0},
                {"node": "Is there a message?", "type": "main", "index": 0},
                {"node": "Canned reply?", "type": "main", "index": 0},
                {"node": "Menu?", "type": "main", "index": 0},
            ]]},
            "Is there a message?": {"main": [[
                {"node": "Answer the resident", "type": "main", "index": 0},
                {"node": "Log inbound", "type": "main", "index": 0}]]},
            # Media with no text answers without touching the model. It reaches
            # the same Send node, which is why Sort emits flat to/text for it.
            "Canned reply?": {"main": [[
                {"node": "Send", "type": "main", "index": 0},
                {"node": "Log inbound", "type": "main", "index": 0},
                {"node": "Log reply", "type": "main", "index": 0}]]},
            # The menu is its own send node — a list payload is not a text one.
            "Menu?": {"main": [[
                {"node": "Send menu", "type": "main", "index": 0},
                {"node": "Log inbound", "type": "main", "index": 0},
                {"node": "Log reply", "type": "main", "index": 0}]]},
            # main[0] is the answer, main[1] is the error output opened by
            # onError. Both end at Send, because either way the resident gets a
            # message — that is the whole point of having a second branch.
            #
            # main[0] no longer goes straight to Send: a generation can fail
            # without throwing, so the answer is checked before it is sent.
            "Answer the resident": {"main": [
                [{"node": "Reply usable?", "type": "main", "index": 0}],
                [{"node": "Hand over instead", "type": "main", "index": 0}],
            ]},
            # true — a real sentence, send it. false — a fragment, so join the
            # error branch and send the handover line. Both ends already exist;
            # this only decides which one a degenerate reply takes.
            "Reply usable?": {"main": [
                [{"node": "Send", "type": "main", "index": 0},
                 {"node": "Log reply", "type": "main", "index": 0}],
                [{"node": "Hand over instead", "type": "main", "index": 0}],
            ]},
            "Hand over instead": {"main": [[
                {"node": "Send", "type": "main", "index": 0},
                {"node": "Log reply", "type": "main", "index": 0}]]},
            # `Send` is a leaf. It used to feed "Dead end reply?", which asked
            # whether the outgoing reply contained a question mark and sent the
            # options list after every reply that did not — so a ticket number
            # was always followed by a dropdown. Removed 31 Aug; the bot closes
            # its own conversations now. See the FOLLOW-UP MENU note at the top.
            # Sub-nodes connect UP into the agent on their own connection types,
            # and the direction is the part that catches people out: the model,
            # the memory and each tool are the SOURCE, the agent is the target.
            "OpenRouter": {"ai_languageModel": [[
                {"node": "Answer the resident", "type": "ai_languageModel", "index": 0}]]},
            "Conversation so far": {"ai_memory": [[
                {"node": "Answer the resident", "type": "ai_memory", "index": 0}]]},
            "open_request": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
            "get_request_status": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
            "notify_team": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
            "get_balance": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
            "verify_address": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
            "get_service_info": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
            "get_payment_link": {"ai_tool": [[
                {"node": "Answer the resident", "type": "ai_tool", "index": 0}]]},
        },
    }


def find():
    for w in api("GET", "/api/v1/workflows?limit=100").get("data", []):
        if w["name"] == WF_NAME:
            return w
    return None


def main():
    e = env()
    # Before workflow(), because the Send node references the credential id, and
    # only on --apply: a dry run must not create anything in n8n.
    if "--apply" in sys.argv:
        ensure_send_cred(e)
        ensure_log_cred(e)
        ensure_status_cred(e)
        e = env()
    wf = workflow(e)
    check_env()
    existing = find()
    base = e["N8N_BASE_URL"].strip().rstrip("/")

    try:
        check(wf["nodes"], WF_NAME)
    except LayoutError as ex:
        sys.exit("\n%s\n" % ex)

    print("workflow : %s" % WF_NAME)
    print("nodes    : %s" % ", ".join(n["name"] for n in wf["nodes"]))
    print("callback : %s/webhook/%s" % (base, WEBHOOK_PATH))
    # temperature is printed because the last time it went missing nobody saw.
    print("model    : %s via OpenRouter  effort=%s  max_tokens=%d  temp=%s"
          % (MODEL, EFFORT, MAX_TOKENS, TEMPERATURE))
    print("tools    : %s" % ", ".join(t["name"] for t in TOOLS))
    token_report(e)
    print("signature: %s" % ("ON — X-Hub-Signature-256 checked against APP_SECRET"
                              if e.get("APP_SECRET", "").strip()
                              else "OFF — anyone with the URL can forge a resident"))
    print("prompt   : %d chars from %s"
          % (len(system_prompt()), os.path.relpath(PROMPT_DOC, ROOT)))
    print("target   : %s" % (("update " + existing["id"]) if existing else "create new"))

    if "--activate" in sys.argv:
        if not existing:
            sys.exit("Nothing to activate — run with --apply first.")
        api("POST", "/api/v1/workflows/%s/activate" % existing["id"])
        print("\nactivated. Paste this into the Meta app as the callback URL:")
        print("  %s/webhook/%s" % (base, WEBHOOK_PATH))
        return

    if "--apply" not in sys.argv:
        print("\nDry run. Re-run with --apply to push.")
        return

    if existing:
        # A PUT IS A REPLACE, AND THIS SCRIPT IS BEHIND THE LIVE WORKFLOW.
        #
        # Since the Chatwoot cutover on 21 Aug the live workflow has carried
        # eight nodes this file does not build -- the human handback (Human
        # replied?, Assign to the replier, Carry the reply, Show it in Open,
        # Open it anyway) and the promise backstop (Promised a transfer, made
        # none?, Transfer it anyway, The promise backstop) -- plus a Sort node
        # that parses Chatwoot's envelope rather than Meta's, all applied
        # through the REST API and never brought back here. On 24 Aug an
        # --apply to change one greeting would have deleted all of it, and was
        # caught only because the dry run prints the node list. So it is
        # refused here, by name, until either the script catches up or the
        # caller says --force and means it.
        live = api("GET", "/api/v1/workflows/%s" % existing["id"])
        ours = {n["name"] for n in wf["nodes"]}
        extra = [n["name"] for n in live["nodes"] if n["name"] not in ours]
        if extra and "--force" not in sys.argv:
            sys.exit(
                "\nREFUSING TO PUSH. The live workflow has %d node(s) this script "
                "does not build, and a PUT would delete them:\n%s\n\n"
                "Bring the script up to date first, or pass --force to replace "
                "the live workflow anyway. A backup of the live one as of 24 Aug "
                "is in docs/handover/n8n-whatsapp-live-24aug-before-intro.json."
                % (len(extra), "".join("  - %s\n" % n for n in extra)))
        api("PUT", "/api/v1/workflows/%s" % existing["id"], wf)
        wid = existing["id"]
        print("\nupdated %s" % wid)
    else:
        wid = api("POST", "/api/v1/workflows", wf)["id"]
        print("\ncreated %s" % wid)
    print("%s/workflow/%s" % (base, wid))

    # Read the state back rather than asserting one. This printed "Not active
    # yet. Run with --activate" unconditionally, including after updating a
    # workflow that was already live and stayed live — which on 13 Aug read as
    # "the deploy just took the bot down" and cost a scare and a round of
    # checking. A PUT does not deactivate anything; the line was simply never
    # true on the update path.
    state = api("GET", "/api/v1/workflows/%s" % wid)
    if state.get("active"):
        print("\nActive. The change is live now — n8n reloads the workflow on save.")
    else:
        print("\nNot active. Run with --activate, then add the callback URL in Meta.")


if __name__ == "__main__":
    main()
