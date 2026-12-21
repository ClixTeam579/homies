# -*- coding: utf-8 -*-
"""A payment with no link is a payment request, never a service call, and Homies has a tenants' app (21 Dec; Homies:
Yonatan on Chatwoot conversation 258; the owner: "ok lets fix that").

    python scripts/n8n_sandbox.py --apply --with n8n_whatsapp_payreq --fresh-memory
                                                          # into the SANDBOX bot copy only
    python scripts/n8n_whatsapp_payreq.py                 # dry run against live
    python scripts/n8n_whatsapp_payreq.py --texts DIR     # the would-be prompt and tool texts, for a Claude-played check
    python scripts/n8n_whatsapp_payreq.py --dump F        # dry run, plus the would-be live bot in F
    python scripts/n8n_whatsapp_payreq.py --doc           # write the prompt edits into prompt.md (at the live step)
    python scripts/n8n_whatsapp_payreq.py --apply --owner-approved   # live, only after the owner approved
    python scripts/n8n_whatsapp_payreq.py --restore       # put the live snapshot back

WHY. Conversation 258, 20 Dec 17:18-17:22 UTC (runs 278640-278677), a number not in OXS: a tenant moving into
רחובות הנהר 8 רמת גן. "מעוניין להוריד את האפליקציה": get_service_info("אפליקציה") matched no topic, the overview's
note said not to guess, and Michael said "הומי'ז לא עובדת עם אפליקציה, אנחנו כאן בוואטסאפ לכל דבר שצריך". Then "אני
רוצה לשלם על הדירה שלי": Worth a word? said "אני בודק את זה ממש עכשיו ומכין לך את הקישור" before any lookup;
get_payment_link answered number_not_on_file with the payment-ticket route; Michael wrote "אני רוצה לפתוח קריאה כדי
שנסדר את התשלום בשבילך. לפתוח אותה על רחובות הנהר 8, דירה 8?", Send cut the promise and left "אני רוצה לפתוח קריאה",
and flat 8 was the house number. On "דירה 11" it opened 255-1501-26 (type payment), which OXS_MIRROR_TYPES copied into
OXS as a service call. Yonatan, 21 Dec: the bot told him Homies has no app, "מידע שגוי לחלוטין", and "התחיל בתהליך
של פתיחת קריאת שירות, שבכלל לא הייתה נחוצה"; sharpen the difference between a payment request and a service call.
Or, in the same chat the next morning, gave Homies' answer: the full details of whoever moves in (full names, phone,
email, move-in date), then the system is updated and the app link is sent.

WHAT CHANGES. Two halves, live together:
  1. debt-tools (branch fix/payment-request, a PR to main): get_payment_link's no-link note says payment request,
     never a ticket or a קריאה, and an apartment they did not give is asked for, never filled in; a WhatsApp payment
     request is never mirrored into OXS (the debt call's still is, as Homies asked on 3 Dec); get_service_info has an
     `app` topic, read by the phone line too.
  2. Here:
     The prompt   the facts bullet on what is recorded: a payment with no link is a payment request and a note, not
                  a service call, and called that; then one new bullet, the tenants' app: there is one, its link
                  comes once the tenant's details are in our system, and a tenant who asks for it is asked once for
                  the details Or asked for, told what they are for, and they are recorded like any move-in. The words
                  are the new buildings' line's (1 Dec, Homies' own), which already pass Send.
     The tools    get_payment_link's no-link paragraph and its arrangement line, open_request's payment paragraph,
                  its `type` gloss and notify_team's parenthesis: "payment request" where they said ticket.
     Worth a word?  its one line says nor that you are preparing a link: it goes out before the lookup.
     Memory       one epoch up on live (from whatever live is on when it goes); a new memory round in the sandbox.
  Not changed: the route (the question, the yes, open_request type payment, the note), Send and every guard.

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

SNAPSHOT = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-payreq.json")
DOC = os.path.join(W.ROOT, "docs", "features", "11-whatsapp-bot", "prompt.md")
KEY_RE = re.compile(r"^=\{\{ \$json\.to \}\}-(\d+)$")

# ---------------------------------------------------------------------------
# The prompt
# ---------------------------------------------------------------------------
RECORDED_OLD = "הסדרי תשלום, ותשלום שלא יצא לו קישור, נרשמים גם כקריאת שירות וגם כהערה."
RECORDED_NEW = ("הסדרי תשלום, ותשלום שלא יצא לו קישור, נרשמים כבקשת תשלום וגם כהערה. זאת בקשת תשלום, לא קריאת "
                "שירות, וכך אתה גם קורא לה.")
APP_HE = (
    "- **האפליקציה לדיירים:** להומי'ז יש אפליקציה לדיירים, ואת הקישור להורדה שלה מקבל דייר שהפרטים שלו מעודכנים "
    "אצלנו במערכת. דייר שמבקש את האפליקציה מתבקש ממך פעם אחת בשיחה, בהודעה אחת, לשלוח את הפרטים המלאים: השמות "
    "המלאים שלו ושל מי שגר איתו בדירה, מספר טלפון, כתובת מייל ותאריך הכניסה לדירה. כאן, בשונה מפרט שחסר לך לקריאה, "
    "אתה כן אומר לו בשביל מה הם: כדי לעדכן את הפרטים שלו במערכת ולשלוח לו קישור להורדת האפליקציה. כשהפרטים מגיעים, "
    "אתה רושם אותם בבקשה עם הכלי שיש לך לזה, כמו כל כניסה לדירה, עם הבניין והדירה, ואומר לו שרשמת אותם.")
PROMPT_EDITS = ((RECORDED_OLD, RECORDED_NEW + "\n" + APP_HE),)

# ---------------------------------------------------------------------------
# The tools and Worth a word?: (node, path, old, new); path is a key list into the node's parameters
# ---------------------------------------------------------------------------
TOOL = ("toolDescription",)
EDITS = (
    ("get_payment_link", TOOL,
     "The route is a payment ticket, through the question every ticket gets: ask them in one short question whether "
     "to open it, and name in that same question the building and apartment you will record, even if they told you "
     "already; if you do not have them yet, ask for them in it. Only on their yes, open it (open_request, type "
     "payment) and leave a note (notify_team, reason payment). A ticket exists only once open_request has returned "
     "its number; never say one is open before that.",
     "The route is a payment request (בקשת תשלום), not a service call, and you call it that, never a ticket or a "
     "קריאה, in the question and once it is recorded. It goes through the question every ticket gets: ask them in "
     "one short question whether to record it, and name in that same question the building and apartment you will "
     "record, even if they told you already; one they did not give you is asked for in it, never filled in. Only on "
     "their yes, record it (open_request, type payment) and leave a note (notify_team, reason payment). A payment "
     "request exists only once open_request has returned its number; never say one is recorded before that."),
    ("get_payment_link", TOOL,
     "that is the ticket and the note.",
     "that is the payment request and the note."),
    ("open_request", TOOL,
     "A resident who wants to pay gets get_payment_link first, not a ticket. Only when that returned no link do they "
     "get one: type payment, their words, their building and apartment. That is all it needs, the same as any "
     "ticket: any identity check belongs to get_balance, for reading a balance, and is not part of opening this. A "
     "payment ARRANGEMENT is a ticket without trying the link first, once they say yes. The note (notify_team, "
     "reason payment) goes with the ticket; both happen, either order.",
     "A resident who wants to pay gets get_payment_link first, not this. Only when that returned no link do they get "
     "a payment request: type payment, their words, their building and apartment. That is all it needs, the same as "
     "any ticket: any identity check belongs to get_balance, for reading a balance, and is not part of recording "
     "this. A payment ARRANGEMENT is a payment request without trying the link first, once they say yes. Type "
     "payment is a payment request, not a service call: you call it a payment request (בקשת תשלום), never a ticket "
     "or a קריאה, in the question and once it is recorded. The note (notify_team, reason payment) goes with it; "
     "both happen, either order."),
    ("open_request", ("jsonBody",),
     "A question about how much is owed is not a payment ticket, that is get_balance.",
     "A question about how much is owed is not a payment request, that is get_balance."),
    ("notify_team", TOOL,
     "(both also a ticket, open_request with type payment; put its number in this description when you have it)",
     "(both also a payment request, open_request with type payment; put its number in this description when you "
     "have it)"),
    ("Worth a word?", ("options", "systemMessage"),
     "אין בה שום תוצאה: לא סכום, לא מספר, לא קישור, לא מה מצאת, ולא הבטחה תוך כמה זמן. היא יוצאת לפני הבדיקה ולא "
     "אחריה, אז היא לא יכולה לדעת כלום.",
     "אין בה שום תוצאה: לא סכום, לא מספר, לא קישור וגם לא שאתה מכין או שולח לו קישור, לא מה מצאת, ולא הבטחה תוך "
     "כמה זמן. היא יוצאת לפני הבדיקה ולא אחריה, אז היא לא יכולה לדעת כלום, גם לא אם ייצא לו קישור."),
)
CHANGED = ["Answer the resident", "Worth a word?", "get_payment_link", "notify_team", "open_request"]


def edit_text(text, edits):
    for old, new in edits:
        text = once(text, old, new)
    return text


def payreq(wf):
    """The workflow (live, or a sandbox copy of it) with the prompt, tool and Worth a word? edits. Not memory."""
    out = copy.deepcopy(wf)
    by = {n["name"]: n for n in out["nodes"]}
    opts = by["Answer the resident"]["parameters"]["options"]
    if APP_HE in opts["systemMessage"]:
        return out
    opts["systemMessage"] = edit_text(opts["systemMessage"], PROMPT_EDITS)
    for node, path, old, new in EDITS:
        holder = by[node]["parameters"]
        for key in path[:-1]:
            holder = holder[key]
        holder[path[-1]] = once(holder[path[-1]], old, new)
    return out


def sandbox(bot):
    """For scripts/n8n_sandbox.py --with n8n_whatsapp_payreq: the same change, on the SANDBOX bot copy."""
    return payreq(bot)


def texts(path):
    """The would-be prompt and tool descriptions, one file each, for a Claude-played check (no OpenRouter)."""
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    new = payreq(live)
    os.makedirs(path, exist_ok=True)
    io.open(os.path.join(path, "system.txt"), "w", encoding="utf-8").write(prompt_of(new))
    by = {n["name"]: n for n in new["nodes"]}
    io.open(os.path.join(path, "worth_a_word.txt"), "w", encoding="utf-8").write(
        by["Worth a word?"]["parameters"]["options"]["systemMessage"])
    for n in new["nodes"]:
        d = n["parameters"].get("toolDescription")
        if n["type"].endswith("Tool") and d:
            io.open(os.path.join(path, "tool_%s.txt" % n["name"]), "w", encoding="utf-8").write(d)
    print("texts    : %s (system.txt, worth_a_word.txt and one tool_*.txt per tool)" % path)


def doc():
    """Write PROMPT_EDITS into prompt.md, inside the System prompt section only (at the live step)."""
    raw = io.open(DOC, encoding="utf-8", newline="").read()
    head, sep, fence = raw.partition("## System prompt")
    if not sep:
        sys.exit("REFUSING: no '## System prompt' heading in prompt.md.")
    if APP_HE in fence:
        print("prompt.md already carries the edits.")
        return
    io.open(DOC, "w", encoding="utf-8", newline="").write(head + sep + edit_text(fence, PROMPT_EDITS))
    print("prompt.md: %d edit written into the System prompt section." % len(PROMPT_EDITS))


def changed_nodes(new, old):
    ob = {n["name"]: n for n in old["nodes"]}
    return sorted(n["name"] for n in new["nodes"] if n["name"] in ob and n != ob[n["name"]])


def main():
    if "--restore" in sys.argv:
        return restore(SNAPSHOT)
    if "--texts" in sys.argv:
        return texts(sys.argv[sys.argv.index("--texts") + 1])
    if "--doc" in sys.argv:
        return doc()
    apply = "--apply" in sys.argv
    if apply and "--owner-approved" not in sys.argv:
        sys.exit("REFUSING: this reaches live only after the owner approves the sandbox run (29 Nov: sandbox "
                 "first). Test it with scripts/n8n_sandbox.py --apply --with n8n_whatsapp_payreq first.")
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    by = {n["name"]: n for n in live["nodes"]}
    key = by["Conversation so far"]["parameters"].get("sessionKey") or ""
    m = KEY_RE.match(key)
    if not m:
        sys.exit("REFUSING: the memory key %r is not the epoch form. Read live first." % key)
    if APP_HE in prompt_of(live):
        print("Nothing to do. Live already carries the payment-request and app texts, epoch %s." % m.group(1))
        return
    epoch = int(m.group(1)) + 1
    new_key = "={{ $json.to }}-%d" % epoch

    new = payreq(live)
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
    for name in ("get_payment_link", "open_request", "notify_team"):
        print("  %-17s %d -> %d characters" % (name, len(by[name]["parameters"]["toolDescription"]),
                                              len(nb[name]["parameters"]["toolDescription"])))
    print("worth    : %d -> %d characters" % (len(by["Worth a word?"]["parameters"]["options"]["systemMessage"]),
                                             len(nb["Worth a word?"]["parameters"]["options"]["systemMessage"])))
    print("memory   : %s -> %s (every buffer starts fresh)" % (key, new_key))
    print("changed  : %s" % ", ".join(changed + ["Conversation so far"]))
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        NP.dump(new["nodes"], new["connections"], path)
        print("dumped   : %s (the would-be bot, secret replaced)" % path)
    if not apply:
        print("\nDry run. The live step is --doc, the epoch and pins, then --apply --owner-approved, after the sandbox "
              "run and with debt-tools' fix/payment-request merged.")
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
