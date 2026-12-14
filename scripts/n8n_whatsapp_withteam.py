# -*- coding: utf-8 -*-
"""A matter the bot says is "with the team" pages the team when no hand-over waits in the chat (14 Dec 2026,
withteam v1).

    python scripts/n8n_whatsapp_withteam.py                  # dry run against live: what would change
    python scripts/n8n_whatsapp_withteam.py --dump F         # dry run, plus the would-be live bot in F
    python scripts/n8n_whatsapp_withteam.py --sandbox        # patch the SANDBOX bot copy in place
    python scripts/n8n_whatsapp_withteam.py --sandbox --dump F   # ...and write the patched sandbox copy to F
    python scripts/n8n_whatsapp_withteam.py --apply --owner-approved   # live
    python scripts/n8n_whatsapp_withteam.py --restore        # put the live snapshot back

WHY. 14 Dec, the owner's screenshot of chat 217 under "לא הוקצתה", then "ok go". A contractor's matter had been
handed to management in chats 213 and 215, and staff closed both. Her "אשמח לתשובה" opened chat 217, and the model,
from its memory of the earlier hand-overs, answered that her request and quote are "already recorded in the system
and with the management team" (run 260852) and called no tool. The backstop in `Team note this turn?` pages the team
when the bot says it TOLD the team or promises a call-back; a matter said to BE with the team was none of its shapes
("אצל צוות ההנהלה" has no "לצוות/להנהלה", and the closing "שאעדכן?" is on its offer list). So nobody was paged, the
chat had no team and no person, and it showed only under "לא הוקצתה" until a staff member saw it 9 minutes later.
The same thing happened on 18 Nov for a bank transfer (Grok 190483: "already with collections" in a fresh chat), and
banknote v1 fixed it for that one subject only.

WHAT CHANGES. One more clause in `Team note this turn?` (an n8n If, expression only; Sort, the prompt, the tools and
every model-facing text are untouched, so no epoch and no pin moves): a sentence that puts the matter WITH a team
("אצל הצוות", "אצל צוות ההנהלה", "אצל נציג מצוות הגבייה", "אצל מחלקת התפעול"...) makes the note, unless
  - a hand-over already waits in this chat (its label, הועבר-לנציג, is on the conversation the message came in on):
    the claim is true and a second note would be noise;
  - the sentence holds it back before the words: a condition or a question anywhere before them ("אם", "האם", "כש",
    "ברגע ש", "כדי ש", "לפני ש", "אחרי ש", "עד ש"), or a no within the two words before them ("עוד לא אצל",
    "לא נמצא כרגע אצל"; chat 217's own sentence has an earlier "אין לי לתת לך" that must not hold it);
  - request_standing_order recorded it this turn (its own note goes, as for the told-shapes);
  - the reply is about a service call: a ticket tool ran this turn (open_request, get_request_status,
    add_request_detail), or the reply names a call (קריאה, קריאות, קריאת) or a call's number anywhere. A call is
    in OXS with its own notices, and "הקריאה פתוחה, היא אצל הצוות" is true. The replay found 10 such replies among
    the 14 the clause first caught (14 Dec); the other four are the ones meant: chat 217 and three "already with
    collections" follow-ups (18 Nov's case, outside a transfer). A reply that mixes a call with another matter
    "with the team" is let go too: rare, and the model calls notify_team for a new matter.
The note itself is the backstop's as ever: "Let the team know" -> "Homies — Hand to a person", source `backstop`, the
tenant's words as the description, so the chat gets the team and the team's tag.

EVERY LIVE CHANGE HERE SHIPS THROUGH scripts/check_whatsapp_rules.py (--candidate F --replay before --apply), and live
only on the owner's word (--owner-approved).
"""
import copy
import io
import json
import os
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
from n8n_whatsapp_ionly import WORKFLOW_ID, snapshot as bot_snapshot  # noqa: E402
from n8n_sandbox import LIVE_IDS  # noqa: E402

MARK = "withteam v1"
NODE, COND = "Team note this turn?", "teamnote"
SNAP = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-withteam.json")

# The clause, an n8n expression fragment: never "{{" or "}}" inside it (n8n would end the expression there).
CLAUSE = (
    "(() => { const wtv = '" + MARK + "'; "
    "try { const lb = (((($('WhatsApp').first() || { }).json || { }).body || { }).conversation || { }).labels || []; "
    "if (lb.some((l) => l === 'הועבר-לנציג' || l === 'handover')) return false; } catch (e) { } "
    "try { if (($('Answer the resident').first().json.intermediateSteps || []).some((s) => ((s.action || { }).tool) "
    "=== 'request_standing_order' && /\\\\*\"(?:recorded|already_recorded)\\\\*\"\\s*:\\s*true/"
    ".test(String(s.observation || '')))) return false; } catch (e) { } "
    "try { if (($('Answer the resident').first().json.intermediateSteps || []).some((s) => ['open_request', "
    "'get_request_status', 'add_request_detail'].indexOf((s.action || { }).tool) !== -1)) return false; } catch (e) { } "
    "const t = String($json.output || ''); "
    "if (/קריא(ה|ות|ת)(?![א-ת])|\\d{3}-\\d{3,6}-\\d{2}(?!\\d)|HM-\\d{4}-\\d+/.test(t)) return false; "
    "const WITH = /אצל (ה)?(צוות|הנהלה|הנהלת|גבייה|תפעול|שירות|מחלקה|מחלקת|נציג|נציגה|נציגי|נציגת|עמית|עמיתה)(?![א-ת])/; "
    "const IFS = /(^|[^א-ת])ו?(אם|האם|ברגע ש|כש|לפני ש|אחרי ש|עד ש|כדי ש)/; "
    "const NOT = /(^|[^א-ת])(לא|אין|אינו|אינה|אינם)(\\s+[א-ת]+){0,2}\\s*$/; "
    "return t.split(/[.!?:;\\n]+/).some((p) => { const k = p.search(WITH); "
    "return k !== -1 && !IFS.test(p.slice(0, k)) && !NOT.test(p.slice(0, k)); }); })()"
)
assert "{{" not in CLAUSE and "}}" not in CLAUSE


def condition(wf):
    n = {x["name"]: x for x in wf["nodes"]}[NODE]
    conds = n["parameters"]["conditions"]["conditions"]
    c = [x for x in conds if x.get("id") == COND]
    assert len(c) == 1, "%s: condition %r not found exactly once" % (NODE, COND)
    return c[0]


def edit(wf):
    """The workflow with the clause OR'ed onto the team-note expression; untouched if already there."""
    out = copy.deepcopy(wf)
    c = condition(out)
    v = c["leftValue"]
    head = " || (() => { const wtv = '" + MARK + "';"
    if head in v:
        # Already there: the same clause leaves it alone, an earlier draft of it is replaced (the sandbox, 14 Dec).
        k = v.index(head)
        if v[k:].rstrip() == " || " + CLAUSE + " }}":
            return out, False
        v = v[:k] + " }}"
    s = v.rstrip()
    assert s.startswith("={{") and s.endswith("}}"), "%s: the expression's shape changed" % NODE
    assert "banknote v3" in s, "%s: not the expression this was built on (banknote v3 missing)" % NODE
    c["leftValue"] = s[:-2].rstrip() + " || " + CLAUSE + " }}"
    return out, True


def compiles(wf, label):
    """The new expression compiles as the gate compiles it: `return (<inside the braces>);` in a function."""
    inner = condition(wf)["leftValue"].strip()[3:-2]
    path = os.path.join(W.ROOT, "local", "withteam-check.js")
    os.makedirs(os.path.dirname(path), exist_ok=True)
    io.open(path, "w", encoding="utf-8").write("(function ($json, $) { return (" + inner + "); });\n")
    try:
        r = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        if r.returncode:
            sys.exit("%s does not compile:\n%s" % (label, r.stderr[:800]))
    finally:
        os.remove(path)


def body_of(wf):
    return {"name": wf["name"], "nodes": wf["nodes"], "connections": wf["connections"],
            "settings": wf.get("settings", {})}


def sandbox_id():
    v = W.env().get("SANDBOX_N8N_BOT_ID", "").strip()
    if not v or v in LIVE_IDS or v == WORKFLOW_ID:
        sys.exit("REFUSING: the sandbox bot id is missing or a live one.")
    return v


def dump(wf, path):
    json.dump(wf, io.open(path, "w", encoding="utf-8"), ensure_ascii=False)
    print("dumped   : %s" % path)


def restore():
    if not os.path.exists(SNAP):
        sys.exit("No snapshot at %s: nothing to restore." % SNAP)
    secret = W.env().get("N8N_WEBHOOK_SECRET", "").strip()
    if not secret:
        sys.exit("N8N_WEBHOOK_SECRET is not in .env; refusing to restore the bot with a placeholder.")
    import n8n_whatsapp_nopromise as NP
    text = io.open(SNAP, encoding="utf-8").read().replace(NP.PLACEHOLDER, secret)
    W.api("PUT", "/api/v1/workflows/%s" % WORKFLOW_ID, body_of(json.loads(text)))
    print("restored %s from %s" % (WORKFLOW_ID, SNAP))


def main():
    if "--restore" in sys.argv:
        return restore()
    path = sys.argv[sys.argv.index("--dump") + 1] if "--dump" in sys.argv else None
    if "--sandbox" in sys.argv:
        sid = sandbox_id()
        wf = W.api("GET", "/api/v1/workflows/%s" % sid)
        new, changed = edit(wf)
        compiles(new, "the sandbox's %s" % NODE)
        if changed:
            W.api("PUT", "/api/v1/workflows/%s" % sid, body_of(new))
        back = W.api("GET", "/api/v1/workflows/%s" % sid)
        print("sandbox  : %s (%s) %s; carries %r: %s" % (back["name"], sid, "patched" if changed else "already patched",
                                                         MARK, MARK in condition(back)["leftValue"]))
        if path:
            dump(back, path)
        return
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    new, changed = edit(live)
    compiles(new, NODE)
    print("would change : %s: %s" % (live["name"], ("%s, one clause OR'ed on (%r)" % (NODE, MARK)) if changed
                                     else "nothing, already carries %r" % MARK))
    if path:
        dump(new, path)
    if "--apply" not in sys.argv:
        print("Dry run. --apply --owner-approved writes it.")
        return
    if "--owner-approved" not in sys.argv:
        sys.exit("Live only on the owner's word: --apply --owner-approved.")
    if not changed:
        return
    if bot_snapshot(live, SNAP):
        print("snapshot : %s" % SNAP)
    W.api("PUT", "/api/v1/workflows/%s" % WORKFLOW_ID, body_of(new))
    back = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    running = json.dumps((back.get("activeVersion") or {}).get("nodes") or [], ensure_ascii=False)
    print("written  : %s (%s), active=%s, marked=%s, running version marked=%s"
          % (back["name"], WORKFLOW_ID, back.get("active"), MARK in condition(back)["leftValue"], MARK in running))


if __name__ == "__main__":
    main()
