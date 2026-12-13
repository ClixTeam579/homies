# -*- coding: utf-8 -*-
"""Chatwoot conversation 199: a special payment is the owner's, and what a tenant already said is not asked again
(13 Dec; the owner: "check this out", then "ok can we fix that").

    python scripts/n8n_sandbox.py --apply --with n8n_labels_he,n8n_whatsapp_everynote,n8n_whatsapp_case199 --fresh-memory
                                                          # into the SANDBOX bot copy only
    python scripts/n8n_whatsapp_case199.py                # dry run against live
    python scripts/n8n_whatsapp_case199.py --texts DIR    # the would-be prompt and tool texts, for a Claude-played check
    python scripts/n8n_whatsapp_case199.py --doc          # write the prompt edits into prompt.md (at the live step)
    python scripts/n8n_whatsapp_case199.py --dump F       # dry run, plus the would-be live bot in F
    python scripts/n8n_whatsapp_case199.py --apply --owner-approved   # live, only after the owner approved
    python scripts/n8n_whatsapp_case199.py --restore      # put the live snapshot back

WHY. Chatwoot conversation 199, 13 Dec 10:48-11:05 UTC (runs 257196-257311). A renter wrote three things at once:
his number is not up to date, the flat is charged for cameras though they rent, and they want to put in a new card.
Yonatan (Homies' service) in the group: "He asked not to pay the special charge, and Michael sent him a payment link.
The tenant is right; it doesn't concern him", and on the phone he told the tenant "it's for the flat owners, not
related to him".
  1. Michael knew he rents (the bracket: "רשום כשוכר הדירה"), and our data already gives that special to the owner
     (the 11 Dec split, Yonatan's word on 10 Dec). But nothing told Michael whom a special payment belongs to, so he
     noted the camera charge for collections and sent the card link, whose page shows the flat's whole debt: the
     950 ₪ "מצלמות לבניין" was the only unpaid charge on it.
  2. He then asked for a person four times. Michael noted it with only "can you transfer me to a human?" in it, asked
     "what's bothering you?" and "what is it about?" though all of it was in the first message, then "anything to
     add?" three times. The prompt asked him, after any request for a person, "שואל אותו בעדינות מה מטריד אותו", and
     if he insisted, again in other words; `notify_team` said "with whatever they have said". He did as told.

WHAT CHANGES. Text only: the prompt, `notify_team` and `get_payment_link`.
  1. A special payment (גבייה מיוחדת: cameras, a lift, a renovation, not the monthly committee fee) is the flat
     owner's, not the renter's. A renter who asks about one, or says he is charged one, hears that plainly: it is no
     disputed charge and no note. A card link sent to him in that conversation says that if the page shows the
     special payment too, it is the owner's.
  2. A request for a person is noted with everything he has already told in the conversation, not his last line.
     "What's bothering you?" is asked only when he has not said what it is about. What he already told is never
     asked again, even when he asks for a person again and again: Michael says where each matter stands, what he
     did and found, and goes on with what is still missing. The one-voice rule stays: nobody else is in it.
  Memory one epoch up on live; a new memory round in the sandbox.

NOT CHANGED: the phone agents (their twins are owed, chatbot first); debt-tools; OXS, whose link still opens the
flat's whole debt; Hand to a person. A turn's second note is scripts/n8n_whatsapp_everynote.py's.

EVERY LIVE CHANGE HERE SHIPS THROUGH scripts/check_whatsapp_rules.py.
"""
import copy
import io
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
import n8n_whatsapp_nopromise as NP  # noqa: E402
from n8n_whatsapp_ionly import WORKFLOW_ID, once, prompt_of, tools_of, snapshot, restore  # noqa: E402
from n8n_whatsapp_patch import layout_complaints  # noqa: E402

SNAPSHOT = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-case199.json")
DOC = os.path.join(W.ROOT, "docs", "features", "11-whatsapp-bot", "prompt.md")
KEY_RE = re.compile(r"^=\{\{ \$json\.to \}\}-(\d+)$")

# ---------------------------------------------------------------------------
# The prompt
# ---------------------------------------------------------------------------
SPECIAL = (
    "גבייה מיוחדת, תשלום על משהו מסוים בבניין כמו מצלמות, מעלית או שיפוץ, ולא דמי ועד הבית החודשיים, משלם בעל "
    "הדירה ולא השוכר. שוכר ששואל על תשלום כזה, או אומר שמחייבים אותו בו, שומע ממך בפשטות שזה תשלום של בעל הדירה "
    "ולא שלו: זאת לא מחלוקת על חיוב, ואתה לא רושם עליו כלום. ואם באותה שיחה אתה שולח לו את הקישור לתשלום, אתה "
    "אומר לו באותה הודעה שאם הדף מראה גם את התשלום המיוחד, הוא של בעל הדירה.")
TOLD = (
    "אבל מה שכבר סיפר לך בשיחה הזאת אתה לא שואל שוב, גם כשהוא מבקש בן אדם שוב ושוב: אתה אומר לו, במילים שלך, מה "
    "המצב של כל עניין שהעלה, מה עשית ומה מצאת, וממשיך איתו במה שעוד חסר בו.")
MARK = "גבייה מיוחדת, תשלום על משהו מסוים בבניין"

PROMPT_EDITS = (
    # 1. Whom a special payment belongs to, right after what the link is for.
    ("כשאתה שולח אותו אתה אומר שהוא לתשלום בכרטיס אשראי, ודרך תשלום אחרת אתה לא מציע ולא מונה מעצמך.",
     "כשאתה שולח אותו אתה אומר שהוא לתשלום בכרטיס אשראי, ודרך תשלום אחרת אתה לא מציע ולא מונה מעצמך. " + SPECIAL),
    # 2. A request for a person: noted with all he told, "what's bothering you?" only while he has not said, and what
    #    he said never asked again.
    ("ורושם אותה מיד, עם הכלי שיש לך לזה, עם מה שכבר סיפר.",
     "ורושם אותה מיד, עם הכלי שיש לך לזה, עם כל מה שכבר סיפר לך בשיחה הזאת על מה שהוא צריך, ולא רק עם ההודעה "
     "האחרונה שלו."),
    ("ובאותה הודעה אתה אומר לו בפשטות שכדי שתוכל לעזור לו כמה שיותר מהר יעזור לשמוע ממנו מה קרה, ושואל אותו "
     "בעדינות מה מטריד אותו.",
     "ובאותה הודעה, אם עוד לא סיפר במה מדובר, אתה אומר לו בפשטות שכדי שתוכל לעזור לו כמה שיותר מהר יעזור לשמוע "
     "ממנו מה קרה, ושואל אותו בעדינות מה מטריד אותו."),
    ("ושואל שוב, בדרך אחרת ולא באותן מילים.",
     "ושואל שוב, בדרך אחרת ולא באותן מילים. " + TOLD),
)


def edit_prompt(text):
    for old, new in PROMPT_EDITS:
        text = once(text, old, new)
    return text


# ---------------------------------------------------------------------------
# The tools: (node, field, old, new)
# ---------------------------------------------------------------------------
TOOL_EDITS = (
    ("notify_team", "toolDescription",
     "even when they say it is wrong, is get_balance's: what it returns is the answer;",
     "even when they say it is wrong, is get_balance's: what it returns is the answer; a special payment (גבייה "
     "מיוחדת) a renter says he is charged is the flat owner's, and you tell him so yourself, with no note;"),
    ("notify_team", "toolDescription",
     "Call this right away (reason caller_request, with whatever they have said).",
     "Call this right away (reason caller_request, and in the description what they need as they have told you in "
     "this conversation, every matter of it, not only their last message)."),
    ("notify_team", "toolDescription",
     "After a manager request, and after the note that adds its matter: ask what is going on with it, or do it, as "
     "the one handling it.",
     "After a manager request, and after the note that adds its matter: ask what is going on with it, or do it, as "
     "the one handling it. What they already told you in this conversation is never asked again, even when they ask "
     "for a person again and again: tell them where each of their matters stands with you, what you did and found, "
     "then what is still missing."),
    ("get_payment_link", "toolDescription",
     "This is the one reply that may end without a question.",
     "This is the one reply that may end without a question. A renter who said in this conversation that he is "
     "charged a special payment (גבייה מיוחדת), which is the flat owner's, also hears in that message that if the "
     "page shows it too, it is the owner's."),
)
CHANGED = ["Answer the resident", "get_payment_link", "notify_team"]


def case199(wf):
    """The workflow (live, or a sandbox copy of it) with the prompt and tool texts. Not memory."""
    out = copy.deepcopy(wf)
    by = {n["name"]: n for n in out["nodes"]}
    opts = by["Answer the resident"]["parameters"]["options"]
    if MARK in opts["systemMessage"]:
        assert TOLD in opts["systemMessage"], "the prompt has the special payment but not the told matter"
        return out
    opts["systemMessage"] = edit_prompt(opts["systemMessage"])
    for node, field, old, new in TOOL_EDITS:
        p = by[node]["parameters"]
        p[field] = once(p[field], old, new)
    return out


def sandbox(bot):
    """For scripts/n8n_sandbox.py --with ...,n8n_whatsapp_case199: the same change, on the SANDBOX bot copy."""
    return case199(bot)


def texts(path):
    """The would-be prompt and tool descriptions, one file each, for a Claude-played check (no OpenRouter)."""
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    new = case199(live)
    os.makedirs(path, exist_ok=True)
    io.open(os.path.join(path, "system.txt"), "w", encoding="utf-8").write(prompt_of(new))
    for n in new["nodes"]:
        d = n["parameters"].get("toolDescription")
        if n["type"].endswith("Tool") and d:
            io.open(os.path.join(path, "tool_%s.txt" % n["name"]), "w", encoding="utf-8").write(d)
    print("texts    : %s (system.txt and one tool_*.txt per tool)" % path)


def doc():
    """Write the prompt edits into prompt.md, inside the System prompt section only (at the live step)."""
    raw = io.open(DOC, encoding="utf-8", newline="").read()
    head, sep, fence = raw.partition("## System prompt")
    if not sep:
        sys.exit("REFUSING: no '## System prompt' heading in prompt.md.")
    if MARK in fence:
        print("prompt.md already carries the edits.")
        return
    io.open(DOC, "w", encoding="utf-8", newline="").write(head + sep + edit_prompt(fence))
    print("prompt.md: %d edits in the System prompt section." % len(PROMPT_EDITS))


def changed_nodes(new, old):
    ob = {n["name"]: n for n in old["nodes"]}
    return sorted(n["name"] for n in new["nodes"] if n["name"] in ob and n != ob[n["name"]])


def main():
    if "--restore" in sys.argv:
        return restore(SNAPSHOT)
    if "--doc" in sys.argv:
        return doc()
    if "--texts" in sys.argv:
        return texts(sys.argv[sys.argv.index("--texts") + 1])
    apply = "--apply" in sys.argv
    if apply and "--owner-approved" not in sys.argv:
        sys.exit("REFUSING: this reaches live only after the owner approves the sandbox run (29 Nov: sandbox "
                 "first). Test it with scripts/n8n_sandbox.py --apply --with n8n_whatsapp_case199 first.")
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    by = {n["name"]: n for n in live["nodes"]}
    key = by["Conversation so far"]["parameters"].get("sessionKey") or ""
    m = KEY_RE.match(key)
    if not m:
        sys.exit("REFUSING: the memory key %r is not the epoch form. Read live first." % key)
    if MARK in prompt_of(live):
        print("Nothing to do. Live already carries conversation 199's two changes, epoch %s." % m.group(1))
        return
    epoch = int(m.group(1)) + 1
    new_key = "={{ $json.to }}-%d" % epoch

    new = case199(live)
    nb = {n["name"]: n for n in new["nodes"]}
    changed = changed_nodes(new, live)
    if changed != sorted(CHANGED) or len(new["nodes"]) != len(live["nodes"]):
        sys.exit("REFUSING: unexpected nodes would change: %s" % changed)
    if new["connections"] != live["connections"]:
        sys.exit("REFUSING: the wires would change.")
    worse = sorted(layout_complaints(new["nodes"]) - layout_complaints(live["nodes"]))
    if worse:
        sys.exit("REFUSING:\n  " + "\n  ".join(worse))
    if W.MEMORY_EPOCH != epoch:
        print("note     : n8n_whatsapp.MEMORY_EPOCH is %d; the live step moves it to %d with the new fingerprints."
              % (W.MEMORY_EPOCH, epoch))
        if apply:
            sys.exit("REFUSING: move the repo's epoch first.")
    elif prompt_of(new) != W.system_prompt():
        sys.exit("REFUSING: the would-be prompt is not docs/features/11-whatsapp-bot/prompt.md's. Run --doc first.")
    else:
        W.check_memory_epoch(prompt=prompt_of(new), tools=tools_of(new))
    nb["Conversation so far"]["parameters"]["sessionKey"] = new_key
    print("workflow : %s  (%s, active=%s)" % (live["name"], live["id"], live.get("active")))
    print("prompt   : %s -> %s (%d -> %d characters)" % (W.epoch_hash(prompt_of(live)), W.epoch_hash(prompt_of(new)),
                                                        len(prompt_of(live)), len(prompt_of(new))))
    print("tools    : %s -> %s" % (W.epoch_hash(tools_of(live)), W.epoch_hash(tools_of(new))))
    for name in ("notify_team", "get_payment_link"):
        print("  %-17s %d -> %d characters" % (name, len(by[name]["parameters"]["toolDescription"]),
                                              len(nb[name]["parameters"]["toolDescription"])))
    print("memory   : %s -> %s (every buffer starts fresh)" % (key, new_key))
    print("changed  : %s" % ", ".join(changed + ["Conversation so far"]))
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        NP.dump(new["nodes"], new["connections"], path)
        print("dumped   : %s (the would-be bot, secret replaced)" % path)
    if not apply:
        print("\nDry run. The live step is --doc, the epoch and pins, then --apply --owner-approved, after the "
              "sandbox run.")
        return
    if snapshot(live, SNAPSHOT):
        print("snapshot : %s" % os.path.relpath(SNAPSHOT, W.ROOT))
    W.api("PUT", "/api/v1/workflows/%s" % live["id"], {
        "name": live["name"], "nodes": new["nodes"], "connections": new["connections"],
        "settings": live.get("settings", {})})
    back = W.api("GET", "/api/v1/workflows/%s" % live["id"])
    bb = {n["name"]: n for n in back["nodes"]}
    print("\nwritten  : %d nodes, active=%s" % (len(back["nodes"]), back.get("active")))
    for node in CHANGED + ["Conversation so far"]:
        print("  %s: %s" % (node, "as written" if node in bb and bb[node]["parameters"] == nb[node]["parameters"]
                            else "DIFFERS"))
    print("Re-run without --apply to confirm it reports nothing to do.")


if __name__ == "__main__":
    main()
