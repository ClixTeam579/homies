"""What each assistant is allowed to do, as Vapi function definitions.

Two lists: DEBT_TOOLS (eight, outbound) and INTAKE_TOOLS (six, inbound). They
share one webhook and one `open_request`, which is the reason they share a file.

Kept beside vapi_sync.py rather than inside it because these are a contract with
three other places at once — the TOOLS section of
docs/features/10-debt-followup/prompt.md, the tool table in feature.md, and the
handlers in supabase/functions/debt-tools/index.ts. When one changes all four
have to, and that is easier to see when this is its own file.

WHAT IS DELIBERATELY ABSENT FROM EVERY PARAMETER LIST
No tool takes an amount, a month, a charge id or a resident id. Those come from
the variableValues attached to the call, which the model can read but cannot
change. If a parameter for the amount existed, a model that misheard — or a
resident who insisted the figure was different — could write the wrong number
into a payment ticket. There is no such parameter, so it cannot.

`unit` IS THE ONE EXCEPTION, AND IT IS NOT ONE (added 11 Aug, feature 14)
A call now covers every apartment a resident owes on, so a write has to be able
to mean one of them. The agent passes an apartment NUMBER — a thing the resident
said out loud — and the webhook maps it to a charge id against the list attached
to the call, refusing anything absent from it. So the agent still supplies no
identifier and can still reach no debt it was not handed. It selects; it does
not supply.
"""


def _fn(name, description, properties=None, required=None, wait=False, waiting=None):
    """wait=True means the agent needs the answer before it can speak.

    Only two tools do. `open_request` hands back a real reference that gets read
    aloud, and the agent is forbidden from inventing one. `send_payment_link`
    can refuse — no amount on the call, a link already sent — and the agent must
    not tell a resident a link is coming when nothing was requested.

    Everything else is a write nobody is waiting on, and marking those `async`
    is what makes a slow tool host survivable. Measured on Apps Script: a cold
    call takes 13 SECONDS and sometimes 404s, warm about 2. A 4 Aug test call
    died exactly there — the agent said "this will just take a sec", then "sorry,
    a few more seconds", twice, then gave up and hung up on the resident. Vapi
    fires an async tool and moves on, so that silence disappears for six of the
    eight and the write still lands.
    """
    tool = {
        "type": "function",
        "function": {
            "name": name,
            "description": description,
            "parameters": {
                "type": "object",
                "properties": properties or {},
                "required": required or [],
            },
        },
    }
    if not wait:
        tool["async"] = True

    # `waiting` is what Vapi SAYS when the call starts, in place of whatever the
    # model would have improvised.
    #
    # Only sync tools get one, because only a sync tool has a gap to fill. The
    # prompt used to carry this job — "while a tool runs, say רגע, אני רושם" —
    # and the model ignored it twice on 19 Aug in favour of "this will just take
    # a sec", a sentence about the machine and how long it needs said to somebody
    # waiting to hear whether their problem was written down. The instruction was
    # tightened after the first time and the second happened anyway.
    #
    # A line the model is told to say is a suggestion; a request-start message is
    # spoken by Vapi and the model never gets the turn. That is the difference,
    # and it is why the prompt now tells the agent to stay QUIET here rather than
    # what to say — two sources for one line would be heard as a stutter.
    #
    # The string is Hebrew because the Hebrew assistant is the source. The
    # English twin translates it in vapi_en.py, alongside every other spoken
    # line; a tool message left untranslated is the one place Hebrew could reach
    # an English caller's ear, since the twins share their tools verbatim.
    if waiting:
        tool["messages"] = [{"type": "request-start", "content": waiting}]
    return tool


POSTURE = {
    "type": "string",
    "enum": ["open", "friction", "hot"],
    "description": "The highest posture the call reached, not the current one. Hot is a floor.",
}

# 15 Nov, the owner: "we need to resolve this by ourself". Money that is tight and
# a disputed balance are the call's own to handle (the debt prompt says how: the
# link, pay this month; what the system shows, then did it go through or the
# receipt), so `hardship` and `dispute` are no longer reasons to hand a call over.
# Offered, they were taken: a reason on the list is an invitation.
TRANSFER_REASONS = [
    "distress", "language", "not_understood", "caller_request",
    # 11 Aug. "That flat is not mine", "I have no keys", "the protocol was never
    # signed" — one shape, and the one that replaced flag_not_handed_over. The
    # agent does not act on the claim; the apartment is paused and a person
    # checks it. It is the only reason that changes anything besides the record,
    # which is why it is a reason and not a separate tool.
    "ownership",
    # 19 Nov (the owner: "ok apply the chatbot rule to the voice agent as well"): a tenant who wants to pay by bank
    # transfer, or asks for the account details, is passed to collections, who send them. debt-tools pages
    # Collections for this reason on the debt agent (its other hand-overs page nobody, as before); migration 042
    # stores it.
    "bank_transfer",
    # 19 Nov, later (the owner: "apply the card only rule to the voice agents as well"; Yariv: the link is credit
    # card only, another way only when asked, to collections): cheques, cash or another way but a card. debt-tools
    # pages Collections for it on the debt agent as for bank_transfer (PR #18); migration 030 stores it.
    "payment",
]

# The apartment a write is about, on a call that covers more than one.
#
# Left out means the whole call, which is the common case — 117 of the 119
# residents with arrears hold one flat — so the agent reaches the right
# behaviour by saying nothing. It is never required and never guessed: an
# apartment that is not on the call is refused by the webhook rather than
# widened back to everything, because a mishearing on "I paid for four" must not
# dispute a flat the resident never mentioned.
UNIT_ON_CALL = {
    "unit": {
        "type": "string",
        "description": (
            "Apartment number, digits only, only if the resident named ONE apartment "
            "for this. Leave it out for the whole balance. Never guess it."
        ),
    },
}

# Where the request happened. The inbound tool takes both; the outbound one takes
# the apartment only and never the building, and the asymmetry is the point.
#
# On an outbound call the BUILDING is always known — it rides on the call as a
# variableValue, which the model can read and cannot change. Giving it a
# parameter would hand it a way to overwrite a fact it was given, which is the
# same mistake as a parameter for the amount. That has not changed.
#
# The apartment stopped being always-known on 11 Aug. A call covering several
# flats sends `unit` empty because no single value is true, so the outbound tool
# takes one — checked against the apartments on the call, ctx winning wherever it
# is present, so the single-apartment call behaves exactly as it did.
#
# On an inbound call nothing is known. There is no caller ID on a web call and
# no lookup behind it, so the only source for either field is what the caller
# just said. The webhook resolves this the same way round: variableValues win
# when they exist, and these fill the gap when they do not.
LOCATION = {
    "building": {
        "type": "string",
        # 22 Sep: the owner's call gave "herzl 112" in English and the matcher,
        # which knows Hebrew streets only, said street_unknown on a managed
        # building. The chat gloss has said this since 18 Sep; this one did not.
        "description": "Street and number, written in Hebrew as the street is written "
                       "in Israel, whatever language the caller spoke: Herzl 112 is "
                       "הרצל 112. The whole sentence is fine; this tool checks it.",
    },
    "unit": {
        "type": "string",
        "description": "Apartment number, digits only. Leave out rather than guess.",
    },
}


def _open_request(location):
    """The one tool both assistants carry, differing only in LOCATION.

    Written once because it writes one row into one tab. Two definitions of a
    tool the same webhook serves is how the two ends stop agreeing, and nothing
    would report it — the agent would simply read out a reference for a row with
    an empty building.
    """
    props = {
        "description": {
            "type": "string",
            "description": "What is wrong, in Hebrew, in their words where possible.",
        },
        # HOMIES' OWN CATEGORIES, not ours. Until 12 Aug this was four invented
        # values and the WhatsApp bot declared a different seven, so the same
        # fault was filed under two vocabularies depending on the channel.
        # These eleven are what their dispatchers actually use, read off their
        # live service calls, and migration 014 constrains the column to them.
        "type": {
            "type": "string",
            "enum": ["plumbing", "electrical", "lighting", "elevator",
                     "cleaning", "gardening", "pest_control", "locksmith",
                     "fire_safety", "maintenance", "other", "complaint"],
        },
        "urgency": {
            "type": "string",
            "enum": ["low", "normal", "high", "emergency"],
        },
    }
    if location == "full":
        props.update(LOCATION)
        # 23 Nov (the owner: "ok apply the emergency and ticket rules to the phone line"): the chatbot's
        # epochs 105-106 on the phone. Anything urgent that cannot wait is an emergency and never a ticket, so
        # the incoming agent is no longer offered `emergency`. The debt agent keeps the four.
        props["urgency"] = {
            "type": "string",
            "enum": ["low", "normal", "high"],
            "description": "Infer this; never ask the caller for it. Anything urgent that cannot wait is an "
                           "emergency and never a ticket, and neither is gas; a lift that is down with nobody "
                           "inside is high.",
        }
        # 30 Sep, inbound only, the owner: a gate-lock report got a ticket
        # offer and an address question, and nobody asked which gate or where.
        # The prompt now has Michael understand the fault first; this says the
        # ticket carries the where as well as the what.
        props["description"] = {
            "type": "string",
            "description": "What is wrong and where exactly in the building, in "
                           "Hebrew, in their words where possible.",
        }
        # 15 Sep, inbound only: a resident who wants to pay is a ticket too
        # (migration 031), beside the team note. The gloss is what keeps a
        # how-much question out of it. The debt agent got its own `payment` on
        # 23 Dec, below, for another reason.
        props["type"] = {
            "type": "string",
            "enum": props["type"]["enum"] + ["payment"],
            "description": "The eleven building categories are faults; complaint is "
                           "a person's account of something; payment is a resident "
                           "who wants to pay, asks how or where to pay, or wants a "
                           "payment arrangement. A question about how much is owed "
                           "is not a payment ticket, that is get_balance.",
        }
        # 22 Oct, feature 17: no ticket without who reported it. The webhook
        # refuses with need_name / need_phone (NAME_REQUIRED_CHANNELS), so
        # none of these is `required` here: a required field the model cannot
        # fill yet is a field it invents.
        props["reporter_name"] = {
            "type": "string",
            "description": "The name of the person reporting, as they said it on "
                           "this call. Leave out rather than guess.",
        }
        props["name_declined"] = {
            "type": "boolean",
            "description": "true only when they were asked for their name, heard once "
                           "that it is so the request is under their name, and still "
                           "would not give it.",
        }
        props["reporter_phone"] = {
            "type": "string",
            "description": "Only after this tool answered need_phone: the number they "
                           "gave to reach them, in digits.",
        }
        props["phone_declined"] = {
            "type": "boolean",
            "description": "true only when they would not give a number after need_phone.",
        }
    elif location == "unit":
        # Outbound, since feature 14. The building is still a fact on the call
        # and stays absent, but a call covering several apartments sends `unit`
        # empty on purpose — no single value is true — so a leak reported by a
        # two-flat owner has no apartment on it unless the agent can pass what
        # they said. The webhook only accepts an apartment already on the call,
        # and drops anything else to empty rather than sending a technician to a
        # guessed address.
        props["unit"] = LOCATION["unit"]
        # 23 Dec: a money matter gets its own word here too. On a Dialer call a tenant asked what a special
        # payment was for; with no word for it Michael filed a complaint (255-1509-26), and it went into OXS
        # beside the faults instead of to Collections in the chat (Homies: "ייפתחו בצ'אט שיהיה מרוכז במקום אחד,
        # ולא באוקס"). debt-tools reads the words as well (isMoneyTicket, teamnote.ts), so a wrong label does not
        # send one there; this is for the money matter whose words name no money. Which matters get a request
        # is the prompt's, and stays as it was.
        props["type"] = {
            "type": "string",
            "enum": props["type"]["enum"] + ["payment"],
            "description": "The building categories are faults; complaint is a person's account of something. "
                           "payment is anything about money, and it goes to the collections team: what a charge "
                           "or a special payment is for, a paper about one (a receipt, the minutes of the meeting "
                           "that decided it, photos of the work), a question or a complaint about what they are "
                           "asked to pay. It changes nothing about when to open one: a balance they dispute you "
                           "still settle on the call, and paying another way is transfer_to_human.",
        }
    lead = ""
    if location == "full":
        # 14 Sep, the WhatsApp pattern (n8n_whatsapp.py, open_request): a
        # person comes before an address, so on an emergency the team note
        # often fires first and the ticket is what is still to do when the
        # building finally arrives. Inbound only: the debt agent has no
        # notify_team, and a description naming a tool the assistant does
        # not carry is the 19 Aug failure (see the intake list below).
        # 23 Nov: the chatbot's epochs 105-106 (n8n_whatsapp_confirm.TOOL_EDITS) in phone words. An
        # emergency is no longer a note first and a ticket once the address arrives: it is our line only.
        lead = ("Never for an emergency, which is anything urgent that cannot wait: a person in danger or "
                "hurt, someone trapped in a lift, fire, smoke, flooding, a big leak or water running in the "
                "building, water near electricity. It gets our emergency line only, with no ticket and no "
                "note, even when it is a fault in the common parts. A lift that is down with nobody inside is "
                "a fault, not an emergency. Neither is gas a ticket.\n"
                "Never without the caller's yes: before opening a ticket, ask them briefly whether to open "
                "it, and call this only once they say yes. Someone who asked you in so many words to open one "
                "has said yes. A note (notify_team) does NOT open a ticket.\n"
                "A resident who wants to pay, asks how or where to pay, or wants a "
                "payment arrangement gets a ticket too, once they say yes: type `payment`, their words, "
                "their building and apartment. The note (notify_team, reason "
                "payment) goes as well; both happen, either order.\n"
                # 16 Sep, the client's review. The webhook verifies the address
                # on voice now, as on WhatsApp since 23 Aug (index.ts, the
                # `!dialled(ctx)` gate), and answers with the same reasons; on a
                # phone line the first miss may be the transcriber, so one
                # re-ask before the refusal. The private-fault line is the
                # owner's answer to "a dirty sink in a private apartment".
                # 20 Dec (Homies, Or, on WhatsApp chat 255; the chatbot's twin): an
                # address we do not know is answered with a note, never with the
                # numbers we manage; the caller is never told which buildings
                # Homies manages, or that it does not manage theirs.
                "It verifies the address itself, inside the same call: an address "
                "we do not know opens nothing, and the response says why "
                "(building_found false, with reason street_unknown / "
                "number_not_on_street / need_number / need_building / ambiguous "
                "plus candidates) and what to say. On a phone line a street that "
                "does not resolve may have been misheard: ask for the street once "
                "more, and if it still does not resolve, do as the response's note "
                "says, and open nothing. Never name a building the caller did not "
                "give you, and never tell them Homies does not manage theirs. Never "
                "say a ticket exists before this returns a reference.\n"
                # 10 Nov, the chatbot's epoch 100 (Yariv's 3.2): water inside a flat
                # starts as the flat's, so "anything of unclear origin" is gone.
                "A fault in the resident's own fixtures, a blocked sink, a tap, an "
                "appliance, the flat's own electricity or lighting, is theirs and not a "
                "ticket; common property and the building's systems are. Water inside a "
                "flat, even from the ceiling or out of a wall, starts as the flat's: a "
                "ticket only once it is known to come from the common property (the main "
                "pipe, the roof).\n"
                # 10 Nov (Yariv's 2.1): what the lift company needs.
                "A lift ticket carries what the lift company needs as well: which lift "
                "when the building has more than one, and the floor it is stuck on. What "
                "they tell you after it opened goes on with add_request_detail.\n"
                # 10 Nov: the chatbot's 5 Nov "already open" answer, said in words,
                # because this agent gets `duplicate` and nothing that explains it.
                "duplicate true means a request for this fault was already open and what "
                "they said was added to it: tell them there is already an open request, "
                "with that number, never that you opened one.\n"
                # 22 Oct, feature 17: the two new refusals.
                "It also needs who is reporting. Without reporter_name it opens "
                "nothing and answers need_name: ask for their name and call again. "
                "need_phone means this call came with no number of its own: ask for "
                "a number to reach them, read it back in words, and call again with "
                "it as reporter_phone. Someone who will not give a name or a number, "
                "after hearing once that it is so the request is under their name, "
                "still gets the ticket: name_declined or phone_declined true.\n")
    # 23 Nov: on the incoming line a fault is the cue to ask, and the yes is the cue to call. The debt agent's
    # sentence is unchanged, byte for byte.
    when = ("Call once the caller has said yes: they asked outright for a request to be opened, or said yes "
            "when you asked whether to open one. A maintenance issue raised on the call is your cue to ask, not "
            "to call this. " if location == "full" else
            "Call when the resident raises a maintenance issue during the call, asks "
            "outright for a request to be opened, or accepts the offer of one. ")
    return _fn(
        "open_request",
        lead + when +
        "Wait for "
        "the reference this returns before telling them a request was opened. Say "
        "nothing while it runs — the waiting line is spoken for you.",
        props,
        ["description"],
        wait=True,
        waiting="רגע, אני רושם את זה.",
    )


DEBT_TOOLS = [
    _fn(
        "send_payment_link",
        # 20 Sep, owner: the link goes to WhatsApp during the call, and the
        # agent says so -- where it went, which number, please complete it --
        # in its own words. The result carries `sent` and never a URL.
        # 17 Nov (written straight to live that day, captured here on 19 Nov): a standing order is set up from
        # the same link, and the link is "on its way" once the tool answers (PR #15 sends after the answer).
        # 19 Nov, later (Yariv's card-only rule): the page's standing order is on a credit card, and the link is
        # offered as credit card only.
        "Call once the resident has agreed to get the link, to pay now or when it suits them, or to set up a "
        "standing order on the page it opens (on a credit card), and once per call. It is paid by credit card: "
        "say so when you offer it, and never offer another way to pay. The payment "
        "link goes to their WhatsApp, at the number Homies has on file for them; "
        "nothing is charged and no card is involved. The result says whether it is on its way "
        "(sent true) or not (sent false). When it is on its way, tell them in your own words where it "
        "is going -- WhatsApp, the number we have -- and ask them to complete it when it arrives; when it "
        "did not, say the office will send it and give the office number, without "
        "saying why. Never read a link aloud: the result never contains one. Either "
        "way a request is filed for the office: when the link went it is filed as "
        "done and you say nothing about it; when it did not, it stays open and the "
        "result carries its number (reference, and reference_spoken for saying it) "
        "-- give the resident that number with the office number, so they can ask "
        "about it.",
        # `unit` and nothing else. It had an optional `note` and on 5 Aug the
        # model SPOKE IT: the resident heard "Note," and then, as a separate
        # utterance, "resident asked how to proceed and was sent the payment link
        # after agreeing to settle." Tool arguments leaking into the voice channel
        # is a recurring failure on this stack — gpt-5.4-mini did it with harmony
        # syntax on 4 Aug — and a FREE-TEXT field is the easiest thing for it to
        # leak. That is the specific risk, and it is why `note` is still gone.
        #
        # An apartment number is the opposite kind of field: a digit or two, from
        # a fixed list, which the agent has already said out loud in this call.
        # Leaked, it costs one stray "four" in a sentence. Absent, a resident who
        # agrees to clear one flat and not the other gets a link for both, which
        # is a link they did not ask for about money they are disputing.
        dict(UNIT_ON_CALL),
        None,
        # Sync, again. It was briefly async because Apps Script took 13 seconds
        # and its 404s made the model retry three times on one call — 82,018
        # prompt tokens, three stalls. n8n answers in ~700ms with no cold start,
        # so waiting is affordable and the refusal is worth having: a call with
        # no amount gets told so, instead of the resident being promised a ticket
        # that was never valid.
        #
        # Worth being precise about what this does and does not guarantee. The
        # workflow answers from its Code node *before* touching the sheet, so a
        # sync response confirms the decision, not the row. Validation is real;
        # durability is not. Only a datastore in the request path would give that,
        # and that is a Supabase argument, not an n8n one.
        #
        # It replaced open_payment_ticket on 4 Aug. That tool took a spoken
        # authorisation to charge a card on file, which made the call recording
        # the authorisation for a payment — with a 14-day retention window and an
        # unanswered consent question sitting under it. A link moves the consent
        # to the moment the resident taps it, and Homies' own system is what
        # sends it.
        wait=True,
    ),
    _fn(
        "log_promise_to_pay",
        "Call when the resident gives a date they will pay by. Never invent or round "
        "the date. If they were vague, leave promised_date out and put what they said "
        "in `said`.",
        {
            "said": {
                "type": "string",
                "description": "Their own words for when they will pay, in Hebrew, as they said it.",
            },
            "promised_date": {
                "type": "string",
                "description": "YYYY-MM-DD, only if they named a date clearly enough to be sure.",
            },
            **UNIT_ON_CALL,
        },
        ["said"],
    ),
    _fn(
        "request_standing_order",
        # 17 Nov (written straight to live that day, captured here on 19 Nov): the link comes first.
        "Call once per call, only when the resident wants a standing order and would rather someone from the "
        "collections team phoned them than set it up from the payment link on WhatsApp, wants it from their bank "
        "account rather than on a credit card, or when send_payment_link "
        "did not send the link. Never after a decline. This records the request; it does not set one up.",
    ),
    _fn(
        "log_disputed_payment",
        # 15 Nov: "Do not ask when or how" is gone. The owner wants the agent to
        # ask whether the payment went through, or for the receipt.
        "Call when the resident says they have already paid. "
        "Do not send anything alongside this. If they named one apartment, pass it as "
        "`unit` so only that apartment is disputed.",
        dict(UNIT_ON_CALL),
    ),
    _fn(
        "send_email_address",
        # 26 Nov, the owner, after the call to Ido: "say it in one go and if asked say it again spell it
        # slowly and if you want i can send it via whatsapp". On that call the tenant could not catch the
        # address, asked for it on WhatsApp, and was told it could not be sent: there was no tool for it.
        # No arguments, so nothing can be said aloud by mistake; the function writes the address (PR #31).
        "Call once per call, when the resident wants the email for the payment receipt sent to them on "
        "WhatsApp. It goes to the number Homies has on file for them, written out so they can copy it. The "
        "result says whether it is on its way (sent true) or not (sent false). On its way: tell them in your "
        "own words that it is on its way to their WhatsApp. Not sent: say the email once more, slowly and "
        "spelled, without saying why, and do not offer WhatsApp again.",
        wait=True,
    ),
    _open_request(location="unit"),
    # `flag_not_handed_over` was here until 11 Aug and is retired, the same way
    # open_payment_ticket was on 4 Aug and for the same reason: a tool the agent
    # should not be deciding to use is a tool it should not be offered.
    #
    # It set residents.handed_over = false and waived the charge on an unverified
    # verbal claim made to an automated caller. That made "this flat was never
    # mine" the sentence that ends any call about money. It was also on the
    # RESIDENT, so flagging one flat stopped calls about every other flat that
    # owner holds — the bug migration 012 fixed for charges, one table over.
    #
    # The path now is `transfer_to_human` with reason `ownership`: the apartment
    # is paused, a person checks it, and nothing about who holds it moves on a
    # phone call. The handler survives in the Edge Function, defanged, so a stale
    # assistant gets an answer rather than an error.
    _fn(
        "transfer_to_human",
        # 7 Aug: this used to say the call stays open, which is what the debt
        # prompt told the agent to do — say "stay on the line" and wait. There is
        # nothing to wait for. This is a function, not a transferCall, and there
        # is no destination configured anywhere; the resident got twenty seconds
        # of silence and then a dropped line. The intake twin has said the honest
        # thing since it was written and this now matches it.
        # 3 Dec (Homies' report on a test debt call; the owner: "go ahead and fix
        # all of them"): "Close the call after calling it" sent the agent straight
        # to its goodbye while the tenant was still talking, and the goodbye's
        # end-call phrase cut her off. It now asks whether there is anything else;
        # the prompt's closing rule (the outcome, the goodbye, the hang-up) runs
        # only once there is nothing more.
        # 17 Dec (Yonatan in the group: "the inquiry was transferred to us in chat, even
        # though there was no need"; the owner: "ok lets fix that"): a tenant on a Dialer
        # call said only that they were about to make the bank transfer, and this text's
        # "when they want to pay by bank transfer" sent it to collections for account
        # details nobody needed, opening a WhatsApp chat staff could only send a template
        # in. Now only someone who asks for the details, or lacks them, is handed over; one
        # who makes the transfer themselves is a promise to pay, and nobody is paged.
        "Call after telling the resident a representative will get back to them, never "
        "before and never on its own. This hands the call to the office in writing; it "
        "does not connect anyone to anyone, so do not say you are putting them through "
        "and never ask them to hold. Then ask whether there is anything else; the call "
        "ends only once they have nothing more. Use reason "
        "`ownership` when they say an apartment is not theirs or was never handed over "
        "to them, and pass that apartment as `unit`. Use reason `bank_transfer` when they "
        "ask for the account details, or want to pay by bank transfer and do not have them: "
        "you do not have them either and never make them up. What you tell them is that you "
        "passed their request to a "
        "representative from the collections team, who will contact them with the account "
        "details, never when; this pages that team with their number. Asked only when, "
        "there is no second call: say you do not have a time for it, and that it is with "
        "the collections team. Someone who says they are making the bank transfer themselves "
        "already has the details: that is a promise to pay, for log_promise_to_pay in their "
        "own words, not this tool, and nobody is paged; if it is unclear whether they have "
        "them, ask. Use reason `payment` when, of their own accord, they want to pay by "
        "cheques, in cash or any other way but a credit card or a bank transfer: tell them you "
        "passed their request to a representative from the collections team, who will contact "
        "them about it, never when; this pages that team too.",
        {
            "reason": {"type": "string", "enum": TRANSFER_REASONS},
            "posture_reached": POSTURE,
            **UNIT_ON_CALL,
        },
        ["reason"],
    ),
    _fn(
        "log_call_outcome",
        "Call at the end of every single call without exception, including voicemail, "
        "wrong party and no answer. Once: a second call on the same call is a "
        "duplicate. Include the highest posture the call reached.",
        {
            "outcome": {
                "type": "string",
                "enum": [
                    "authorized", "promised", "disputed", "refused", "transferred",
                    "voicemail", "wrong_party", "not_handed_over", "no_answer",
                    "office_to_contact",
                ],
            },
            "posture_reached": POSTURE,
            # 16 Sep: the first offline run of the open fence logged
            # `authorized` with a transfer_reason on a call that transferred
            # nobody. A field with no gloss gets filled.
            "transfer_reason": {"type": "string", "enum": TRANSFER_REASONS,
                                "description": "Only when the outcome is transferred: "
                                               "the reason you gave transfer_to_human. "
                                               "Leave it out otherwise."},
        },
        ["outcome"],
    ),
]


# The inbound agent's transfer reasons, which are not the outbound ones. Nothing
# inbound is about money, so hardship, dispute and distress have no meaning here;
# out_of_scope and emergency have no meaning outbound. `language` and
# `caller_request` are the only two that belong to both.
#
# The n8n and Apps Script routers validate against a single combined list, so an
# unknown reason silently becomes `caller_request` — which is why these strings
# have to be added there as well as here. A reason that fails validation does not
# error; it just quietly records the wrong thing forever.
INTAKE_TRANSFER_REASONS = [
    "out_of_scope", "emergency", "caller_request", "repeated_failure", "language",
]

# 14 Sep: the inbound agent no longer transfers; it NOTES a matter for its
# team and keeps the call. The reasons name the matter, because the note is
# what the team reads -- the WhatsApp bot's eight plus `language`, which
# voice keeps for a caller it cannot understand. `out_of_scope` and
# `repeated_failure` retired with the transfer; INTAKE_TRANSFER_REASONS stays
# above for the record and for migration 021. `distress` stays out: the
# server's emergency backstop keys on `emergency` alone. The Edge Function's
# allow-list and migration 030's CHECK carry these words; when they drift,
# every note is stored as caller_request without complaint (021's lesson).
INTAKE_NOTE_REASONS = [
    "payment", "billing", "move", "contract", "quote",
    "emergency", "caller_request", "language", "other",
    # 19 Nov (the owner: "ok give the phone line the same transfer as whatsapp"): a bank transfer, handed to
    # collections and told to the caller. debt-tools v161 (PR #16) and migration 042 store it as itself.
    "bank_transfer",
]

# 23 Nov: what notify_team offers the incoming agent. `emergency` stays in the list above, which the server's
# allow-list and migration 030 mirror, but it is no longer offered: an emergency gets our line only and no note
# (the chatbot's epoch 105, where neither tool offers `emergency` any more).
INTAKE_NOTES_OFFERED = [r for r in INTAKE_NOTE_REASONS if r != "emergency"]

# Six tools: four writes and two reads.
#
# THE READS ARRIVED LATE, AND THE GAP WAS VISIBLE FROM THE OUTSIDE.
# This list said "three tools, all writes" and explained that `get_request_status`
# was absent because there was no read path — true when it was written. The
# handler landed in the Edge Function on 18 Aug and the prompt gained a whole
# "Status of an existing request" section the same day. This list was not
# touched, and n8n had no route for the name either, so the agent had a section
# telling it how to answer a question and no way to ask one.
#
# What that looks like on a call, 19 Aug: a resident rang to ask where their
# elevator ticket stood. The agent had nothing to look it up with, so it did the
# only thing it could — took the building, took the apartment, and opened them a
# second ticket for the same fault. The caller had to say "I don't want to create
# a ticket" to a system that had already created one.
#
# A prompt that describes a tool the assistant does not carry is worse than a
# missing section: the model will not say "I cannot", it will find the nearest
# tool it does have. So the rule is that these three move together or not at all
# — the handler, the route in n8n, and this list.
#
# `identify_resident` is still absent, and still for the original reason: the
# n8n handler is a stub that returns "lookup not implemented".
INTAKE_TOOLS = [
    _open_request(location="full"),
    _fn(
        "save_partial_request",
        "Call when the call is going to end without a complete request — the line is "
        "too noisy to continue, or the caller is running out of time. Send whatever you "
        "did capture, however little. A call that produces nothing is the one outcome "
        "that is not allowed, with one exception (23 Nov): an emergency or gas gets our line or the gas "
        "company's only, and nothing is saved, not even this.",
        {
            "description": {
                "type": "string",
                "description": "Whatever was understood, in Hebrew. Partial is fine; empty is fine.",
            },
            "reason": {
                "type": "string",
                "enum": ["audio", "time_limit", "caller_left"],
            },
            **LOCATION,
        },
        ["reason"],
        # Async, and it matters here more than anywhere. This fires at the moment
        # a call is already failing — bad line, or seconds left on the clock —
        # and making the agent wait for a write would spend the little time left
        # on silence. The row lands either way.
    ),
    _fn(
        "add_request_detail",
        "Call after open_request, to add something the caller told you afterwards. One "
        "fact per call, in their words. Use it for the answers to your follow-up "
        "questions — what the item was, where they left it, when they noticed. It adds "
        "to the ticket and never replaces anything already on it.",
        {
            "reference": {
                "type": "string",
                "description": "The reference open_request returned.",
            },
            "detail": {
                "type": "string",
                "description": "The one thing to add, in the caller's own words.",
            },
        },
        ["reference", "detail"],
        # Async, deliberately. The ticket already exists and already has its
        # number read out; the agent is enriching a row, not waiting on one, and
        # a caller who has just answered a question should hear the next one
        # rather than a pause. A failed append costs a line of detail. A pause
        # here costs the same three minutes every other async tool exists to
        # protect.
    ),
    # 14 Sep: notify_team, in place of transfer_to_human. That one said "call
    # after telling the caller a representative will get back to them ...
    # close the call after calling it" -- a promise plus a hang-up, the
    # opposite of staying with the caller. The name is a prompt: "transfer"
    # primed a step-back; "notify" is what happens (the Edge Function aliases
    # it onto the same handler). Async, like its predecessor: nothing in the
    # reply is needed to speak the next sentence. Behind it, on the intake
    # assistant only, the server posts the note into Chatwoot -- the same
    # team mention the WhatsApp bot makes -- so "the team knows" is true.
    #
    # 3 Nov: one voice, and a request for a manager the chatbot's way (owner:
    # "i want the voice agent to be sounding like the chatbot when the person
    # wants a manager it will act like how the chatbot handles everything").
    # The 14:04 UTC call asked for a manager and heard "עדכנתי את הצוות ...
    # ויכול גם לפתוח עכשיו פנייה", which is what this text asked for ("what the
    # caller hears from you afterwards: that you have let the team know"). The
    # WhatsApp bot's notify_team has said since 29 Oct (epoch 86,
    # n8n_whatsapp_ionly.NOTE_EDITS) that a note is a quiet record and nobody
    # else is in the reply; this is that, in phone terms. The server side is
    # unchanged: the note still reaches Chatwoot.
    _fn(
        "notify_team",
        "Leave a note in Homies' system about something you cannot finish yourself "
        "on this call, and keep the call. A note is a quiet record, not a transfer "
        "and not a message to anyone: nobody is connected, nobody is put through, and "
        "you stay the only one the caller deals with.\n"
        "Call it the moment the caller's ask is past you: paying dues by credit card or arranging a "
        "payment (that one is also a ticket, open_request with type `payment`; put "
        "its number in this description when you have it), a "
        "document they need (invoice, receipt, "
        "confirmation), moving in or out or a change of tenant, a contract, a price "
        "quote, the committee members' own business (not the monthly committee fee, "
        "which is yours), a "
        "caller you cannot understand and who cannot understand you (reason "
        "`language`), or anything else only a person at Homies can complete. A "
        "how-much-do-I-owe question, and why they are charged what they are, even "
        "when they say it is wrong, is get_balance's: what it returns is the answer; "
        "a fault is open_request's; a ticket's status is get_request_status's; a "
        "standing order is request_standing_order's. Those you do yourself. So is a "
        "payment or a refund they say the record does not show: you check it with "
        "them against the balance, and this records it, once, with what they told "
        "you (how much, when, how); no correction or refund is promised.\n"
        "A request to speak with a manager or a person: call this right away (reason "
        "caller_request, with whatever they have said). Like every note it is quiet: "
        "what they hear from you is that you care and are doing all you can to help "
        "them, never that someone has been told, and never that their request for a "
        "manager was recorded, also not later when they ask when someone will get "
        "back to them.\n"
        # 19 Nov: the WhatsApp bot's bank-transfer paragraph (epochs 111-113), in phone terms: the details come
        # later from collections, not "here in the chat", and it is never a ticket.
        # 19 Nov, later (Yariv's card-only rule, the owner: "apply the card only rule to the voice agents as
        # well"): payment is by credit card, no other way is offered, and any other way the caller asks for
        # himself is handed to collections and told, like a bank transfer.
        "Payment is by credit card, and that is the only way you mention: never offer or list another way. A "
        "payment by anything but a credit card is the one note the caller hears about, and only when they ask to "
        "pay that way themselves. You do not have the account details and never "
        "make them up. A caller who wants to pay by bank transfer, or asks for the account details to transfer "
        "to, is handed to the collections team with this call, at once: reason bank_transfer, department "
        "collections, with what they asked and how to reach them if they said it. It is not a ticket. Then tell "
        "them, in your own words, that you have passed their request to a representative from the collections "
        "team, who will contact them with the account details: never when, nothing more promised, then whether "
        "there is anything else you can help with meanwhile. The same for a caller who wants to pay by cheques, "
        "in cash or any other way but a credit card: reason payment, department collections, with the way they "
        "named; tell them you passed their request to a representative from the collections team, who will "
        "contact them about it, never when. Every time they ask to pay by transfer, for the details or another way "
        "but a card, call this again; asked only when the details will come, there is no new call and no new "
        "hand-over sentence: say plainly that you have no time for it, and that it is with a representative "
        "from collections.\n"
        # 16 Sep, the client's review: no national numbers and no safety instructions from the bot.
        # 23 Nov (the owner: "ok apply the emergency and ticket rules to the phone line"): the chatbot's
        # epoch 105. An emergency was a note and an urgent ticket here; now it is our emergency line only.
        "Never for an emergency, which is anything urgent that cannot wait: a person in danger or hurt, "
        "someone trapped in a lift, fire, smoke, flooding, a big leak or water running in the building, water "
        "near electricity. It gets our emergency line only, as the prompt says, with no note and no ticket. "
        "Never for gas either: a gas report gets no note and no ticket, only the line about the gas company.\n"
        "Saying that you recorded something records nothing: only this call does, so "
        "it comes before any sentence about it. Do not ask them to confirm first; the "
        "ask itself is the reason to call.\n"
        "Once per matter, not per turn: a second question about the same thing is "
        "not a second note. A different matter later in the same call is. And if "
        "they tell you afterwards how to reach them — a number, the building and "
        "apartment — call it again with the same reason and that in the "
        "description: the team sees the addition, nothing is duplicated.\n"
        "What the caller hears from you afterwards is about you and their matter, in "
        "your own words, in the same turn. After a manager request: ask what is going "
        "on, or do it, as the one handling it. After a matter only a person at Homies "
        "can finish: that you have recorded their request, then what is still missing "
        "from it (when, how much, what exactly), one question at a time; only when "
        "nothing is left to ask, what else you can do now. Apart from a payment that is not by credit card, nobody "
        "else is in it: no "
        "team, no manager, no one who will check, handle or get back to them, nothing "
        "passed on to anyone, no when, no promise, and never that help is on the way. "
        "Never the office phone unless they ask how to reach the office. `department` "
        "is your judgment and is not spoken. This ends nothing: do not say goodbye on "
        "it.",
        {
            "reason": {
                "type": "string",
                "enum": INTAKE_NOTES_OFFERED,
                "description": (
                    "payment = paying dues, a payment arrangement, instalments, or paying by cheques, in cash or "
                    "another way but a card (department collections); "
                    "billing = a payment or a refund the record does not show, or a "
                    "document they need; move = "
                    "moving in or out, a change of tenant; contract = a contract; "
                    "quote = a price quote; "
                    "caller_request = they asked for a person; bank_transfer = they want to pay by "
                    "bank transfer or ask for the account details (department collections); language = you and "
                    "the caller do not share a language; other = anything else "
                    "past you."
                ),
            },
            # Required, as on WhatsApp: a note that says only `other` is
            # unreadable, and gpt-4.1 fills free text reliably. If the probes
            # ever show a missed call over this, the 20 Aug argument (a
            # required field the model cannot fill is a call that never
            # happens) is the fallback -- drop it to optional then, not before.
            "description": {
                "type": "string",
                "description": (
                    "What the caller wants, in Hebrew, in their own words — and how "
                    "to reach them, if they said it: a phone number in digits (tool "
                    "arguments are never spoken; the words-only rule is for what you "
                    "say), or the building and apartment. Send it every time. It is "
                    "what the team reads, and a web call carries no caller number, so "
                    "what you write here is the only way back to them."
                ),
            },
            # 22 Oct, feature 17: the note opens with who called.
            "caller_name": {
                "type": "string",
                "description": "The caller's name, if they said it on this call. "
                               "Leave out rather than guess.",
            },
            "department": {
                "type": "string",
                "enum": ["collections", "operations", "management", "service"],
                "description": (
                    "Which team should read this: collections = money, payments, "
                    "receipts, debt; operations = faults, technicians, works, "
                    "emergencies; management = complaints, contracts, quotes, "
                    "moving, the committee; service = anything else, or when "
                    "unsure. Leave it out and the reason picks the team."
                ),
            },
            # The address, when they gave it: it is who the Chatwoot contact
            # is (voice:<building>/<unit>, so the same apartment calling twice
            # lands on one thread), and on an emergency with no ticket yet it
            # is what the server's backstop ticket is written against.
            **LOCATION,
        },
        ["reason", "description"],
    ),
    _fn(
        "get_request_status",
        "Call when the caller asks what is happening with a request they already made. "
        "Never open a new one to answer this. Pass the reference exactly as they said "
        "it — whole, or just the digits — and the lookup is forgiving. With no "
        "reference, the building and apartment find their recent requests. What comes "
        "back is everything you know: it does not say when a technician will come or "
        "who is handling it. When you tell them what it shows, name the request by "
        "its number.",
        {
            "reference": {
                "type": "string",
                "description": "As the caller said it. Any form. Leave out if they have none.",
            },
            # The apartment is OPTIONAL here and that is the point: a lift, a
            # lobby light or a gate is not in a flat. Building alone is a
            # complete question when the fault is a shared one.
            **LOCATION,
            "type": {
                "type": "string",
                "enum": ["plumbing", "electrical", "lighting", "elevator",
                         "cleaning", "gardening", "pest_control", "locksmith",
                         "fire_safety", "maintenance", "other", "complaint"],
                "description": "What the caller named, if they named it — 'the elevator' is elevator.",
            },
        },
        [],
        # Sync. The agent is about to say a status out loud and is forbidden from
        # stating one it did not just get back, so there is nothing for it to do
        # while this runs. Same reason open_request waits.
        wait=True,
        # Checking, not writing — the caller asked a question and nothing is
        # being recorded, so a line about writing would be a small lie.
        waiting="שנייה, אני בודק.",
    ),
    _fn(
        "get_balance",
        "Call when the caller asks how much is owed on an apartment, whether the "
        "building fee is paid, or why they are charged what they are, and when they "
        "say an amount is too high or wrong: what it returns is the record, and the "
        "record is your answer (which months are open, how much each, the total). "
        "Building and apartment identify them; a full name works "
        "if they offer one. Read the amounts as words. You can read a balance and you "
        "cannot touch one: read it if they asked how much, and then, if they want to "
        "pay or arrange payments, that is a ticket (open_request, type `payment`) and "
        "a note (notify_team); a standing order is request_standing_order; a receipt "
        "they need is a note. A payment they say the record does not show is checked "
        "with them against what this returns, then noted (notify_team, reason "
        "billing) with how much, when and how they paid. Do not send "
        "them to the office. found 0 means no apartment matched and nothing was read: "
        "that is not a zero balance. Say you could not find it and check the address "
        "with them.",
        {
            "name": {
                "type": "string",
                "description": "Full name, only if the caller offered one.",
            },
            **LOCATION,
        },
        [],
        wait=True,
        waiting="שנייה, אני בודק.",
    ),
    # 16 Sep: the client's own website, turned into a lookup. Inbound only --
    # the debt agent calls about money and a services catalogue is not its
    # conversation. The entries live in the Edge Function (SERVICES in
    # index.ts) rather than in this fence, because both agents are open by
    # owner decision and a catalogue in a prompt is a rulebook by another name.
    # 21 Dec (Homies: Yonatan on WhatsApp conversation 258, the bot said Homies has no app; the owner: "ok lets fix
    # that"): the catalogue has the tenants' app since debt-tools' fix/payment-request, so the list names it and the
    # agent looks it up rather than answering from nothing. The WhatsApp bot's prompt carries the app line itself.
    _fn(
        "get_service_info",
        "Call when the caller asks WHAT Homies does or HOW a service works, rather than reporting a fault: cleaning and how often, the bin room, the car park wash, pest control, gardening, the אב בית and what he does on a visit, inspections, the generator, fire detection, smoke fans, water pumps and the tank disinfection, how the committee's budget and collection work, renovations, managing a flat they own, short-term lets, the tenants' app and how to get it, or which areas Homies works in. One short topic in their own words is enough.\nIt answers with facts, not a sentence to read out: put them in your own words, and only the ones they asked about.\nWhat came back is the whole answer. A frequency, a duration, a guarantee, an amount or a deadline that is not in those facts is not something you have: the topic coming back does not mean the number did, and how often is usually the very thing the catalogue says is agreed per building. Do not approximate it, do not average it, do not soften it into a roughly or a usually. Homies runs no promotions, discounts or free trials: never offer or imply one.\n`found` false means it is not there. Then say you do not have that, the same as anything else you do not know — do not guess and do not reason it out from the name of the service.\nIt holds no prices and no opening hours. Homies quotes per building, so a price question is a note (notify_team, reason quote); the hours you already know.",
        {"topic": {"type": "string", "description": 'What they are asking about, in their own words, in Hebrew. Their phrasing is better than your summary of it.'}},
        ["topic"],
        # Sync, like the other two reads: the caller asked a question and there
        # is nothing for the agent to say until the answer is back.
        wait=True,
        waiting="שנייה, אני בודק.",
    ),
    # 8 Nov, Yariv's change 3 on the phone, after WhatsApp's (5 Nov): OXS has
    # one-time payments only, so a standing order is recorded and emailed to
    # collections (debt-tools standingOrderByCall). The debt agent's own tool
    # above takes no arguments: it rings a tenant it already knows. This one
    # asks for what an incoming call does not carry, the way open_request does.
    _fn(
        "request_standing_order",
        "Call when the caller asks to pay the monthly building fee by standing order "
        "(הוראת קבע), or asks whether they can pay that way. It records the request for "
        "the collections team, who set it up with them. It is the whole answer: no ticket "
        "(open_request), no note (notify_team), and nothing asked about a card or a bank "
        "account. What they hear is that you recorded it, and that someone from the "
        "collections team will phone them about it.\n"
        "A caller whose number is on file is found by it and asked nothing. Otherwise it "
        "records nothing yet and answers what is missing, one thing at a time: need_name "
        "(ask for their full name), need_phone (this call came with no number of its own: "
        "ask for a number to reach them, read it back in words), need_building (ask for "
        "the building and the apartment in one question), or building_found false with "
        "open_request's reasons (on a phone line ask for the street once more). Call "
        "again with what they said. Someone who will not give a name or a number, after "
        "hearing once that it is so the request is under their name, still gets it: "
        "name_declined or phone_declined true.\n"
        "recorded_now true: say you recorded their request, read the reference back, and "
        "say that someone from the collections team will phone them about it. "
        "already_recorded true: it was already recorded, with that reference, and the "
        "same call from collections stands. Never when, and nothing about how it is set "
        "up.",
        {
            "said": {
                "type": "string",
                "description": "What they asked, in Hebrew, in their words.",
            },
            "reporter_name": {
                "type": "string",
                "description": "Their full name as they said it on this call, only after "
                               "need_name. Leave out rather than guess.",
            },
            "name_declined": {
                "type": "boolean",
                "description": "true only when they heard why and still would not give it.",
            },
            "reporter_phone": {
                "type": "string",
                "description": "Only after need_phone: the number they gave, in digits.",
            },
            "phone_declined": {
                "type": "boolean",
                "description": "true only when they would not give a number after need_phone.",
            },
            **LOCATION,
        },
        ["said"],
        wait=True,
        waiting="רגע, אני רושם את זה.",
    ),
    # 10 Dec (role v1 on the phone; the owner: "ok do the phone agent too"): WhatsApp's `Add who` says
    # under every message whether the sender is the flat's renter or its owner (n8n_whatsapp_role.py).
    # A call has no such bracket, so the agent asks the record when it matters. debt-tools
    # caller_on_file reads the call's own number only, never one said on the call, and gives no name.
    _fn(
        "caller_on_file",
        "Call when it matters whether the caller is the flat's renter or its owner, or when they ask how "
        "they are registered with us. It reads what our records list for the number this call is coming "
        "from, and only that number: a number said on the call is never looked up. It needs nothing "
        "from them.\n"
        "It returns each flat on file for that number, its building and apartment, and what the person "
        "is listed as there: שוכר הדירה, בעל הדירה or מנהל הנכס; null when the record does not say. "
        "That is the record, not the caller: tell them what it shows, in your own words, and what they "
        "tell you about themselves and their flat decides. `found` false means the number is not on "
        "file, or the call came with no number: say you do not see it on the number they are calling "
        "from, and go on with what they tell you.",
        wait=True,
        waiting="שנייה, אני בודק.",
    ),
]


# How long Vapi waits for a tool that needs more than its default, in seconds,
# written on the tool's own server so no other setting decides it.
#
# 10 Nov, send_payment_link. On the first real debt call (26 Oct, 01a17807) the
# tenant said yes, the tool took about 12 s, and Vapi gave up at 10: "Your server
# rejected `tool-calls` webhook. Error: timeout of 10000ms exceeded". The only 10
# anywhere was the 208 number's own server (vapi_sip.py, the router), and the
# tool's server said nothing, so the number's limit governed the tool. The model
# was told the tool had failed and improvised "the office will send it" with a
# wrong office number, while the function was still sending.
#
# The function now answers in about 4 s (debt-tools v152: lookups together, no
# model line when the template is the message). This is the margin above that:
# UChat, OXS or WhatsApp having a slow moment must not turn a link that was sent
# into "it was not".
SERVER_TIMEOUTS = {"send_payment_link": 20}


def with_server(tools, url, secret, mode="header", region=None):
    """Point every tool at whichever host is standing up the webhooks.

    mode="header" — Supabase Edge Function. The secret is a request header,
    where it belongs. `region` adds Supabase's `x-region` header, which runs the
    function in that region instead of the one nearest the caller.

    mode="query" — Apps Script. It cannot read custom request headers at all, so
    the secret has to ride in the URL, where it is written to logs on every
    request. That is tolerable for ten fictional residents and for nothing else:
    the moment a real Homies row exists, the secret is regenerated AND the data
    moves to Supabase. Those are the same moment, not two chores.
    """
    out = []
    for t in tools:
        t = dict(t)
        if mode == "query":
            joiner = "&" if "?" in url else "?"
            t["server"] = {"url": "%s%skey=%s" % (url, joiner, secret)}
        else:
            headers = {"x-homies-secret": secret}
            if region:
                headers["x-region"] = region
            t["server"] = {"url": url, "headers": headers}
            wait = SERVER_TIMEOUTS.get(t["function"]["name"])
            if wait:
                t["server"]["timeoutSeconds"] = wait
        out.append(t)
    return out
