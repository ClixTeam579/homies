# -*- coding: utf-8 -*-
"""Teach the minute ticker to page waiting handovers, and never to steal them.

    python scripts/n8n_handback_escalate.py                            # dry run
    python scripts/n8n_handback_escalate.py --apply --owner-approved   # write it (live only on the owner's word)
    python scripts/n8n_handback_escalate.py --restore                  # put the latest snapshot back

14 DEC 2026, RECEIPTS V1 (chats 223 and 224)
On WhatsApp a person's reply ends a hand-over only once WhatsApp delivered it
(its receipt reads delivered or read). Two Dialer hand-overs went to tenants who
had never written on WhatsApp; a person sent each a template, WhatsApp accepted
it ("sent") and never delivered it (223's was refused, then a late "sent" notice
overwrote the refusal), and the sweep closed both a minute later, labels and all.
The rule is reachedResident() in scripts/n8n_handover_rules.js. --apply snapshots
live first (docs/handover/n8n-handback-live-14dec-before-receipts.json), and
--restore puts that back: the 3 Dec snapshot predates the Hebrew labels and
reply takeover v1, so it is kept for the record only.

WHY
"Homies — Chatwoot handback" runs every minute and hands a quiet conversation
back to the bot after 15 minutes. That rule is right for a thread a person took
and left. It is exactly wrong for a thread a resident ASKED to have a person on
and nobody has picked up: handing that back to the bot is the PRD's "thrown to
a robot". So the ticker gains a second job, and a fence around the first.

WHAT IT CHANGES

  1. `Quiet for 15 minutes?` keeps its rule, and never touches a conversation
     that still carries the `handover` label: only the row below can tell that
     a person answered, and it strips the labels when one has. When it does
     hand a thread back, the handover labels go with bot-off.
  2. A second row: `Fetch waiting handovers` (open conversations carrying the
     `handover` label, every page) -> `Handovers to check` (the ones whose
     answer can change this minute) -> `Read the messages` (each one's latest
     20) -> `Waiting for a person?` -> `Hand to a person` with the mode:
       served     a person sent the resident a public reply after the handover,
                  and on WhatsApp WhatsApp delivered it (14 Dec), at any
                  hour: the handover is over and its labels go;
       page       never paged and nobody answered, in office hours: the 09:00
                  sweep of everything that arrived out of hours;
       escalate1  an emergency paged 10 minutes ago that nobody answered;
       escalate2  15 more at level 1, and stop.
     The sub-workflow re-stamps handover_paged_at on every page, so a tick
     never repeats an action, and a failed stamp re-pages a minute later --
     loud, not silent.
  3. The workflow's error workflow is "Homies — Bot error alert": a run that
     fails becomes an email instead of nothing.

3 DEC 2026, THE FIX THIS SCRIPT NOW CARRIES (chat #135)
"Answered" used to be Chatwoot's `waiting_since` being empty. Chatwoot 4.16.2
clears it on the agent bot's replies too, and the bot keeps answering while a
handover waits, so the 09:00 sweep marked every after-hours handover served and
paged nobody (5 dropped on 1-2 Dec). The rules now live in
scripts/n8n_handover_rules.js, are pasted into both Code nodes, and are tested
by scripts/check_handover_sweep.test.ts in CI. The bot health watch runs the
same file's neverPaged() and emails if a handover is still unpaged 10 minutes
into office hours.

The office-hours line lives in the rules file and in the sub-workflow, the same
line in both: Sunday to Thursday, 09:00-17:00 Israel time. Change one, change
both.

Idempotent. Running it twice reports nothing to do.
"""
import copy
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
from n8n_whatsapp_patch import layout_complaints  # noqa: E402
import n8n_handover as H  # noqa: E402

WORKFLOW_ID = "IVNR5iNn7bQS8JgP"
# 3 Dec's snapshot is kept for the record only: it predates the Hebrew labels and reply takeover v1, so putting
# it back now would undo both. --apply writes a fresh one first, and --restore puts the newest back.
SNAPSHOT_3DEC = os.path.join(W.ROOT, "docs", "handover", "n8n-handback-live-03dec-before-sweepfix.json")
SNAPSHOT = os.path.join(W.ROOT, "docs", "handover", "n8n-handback-live-14dec-before-receipts.json")
ALERT_WF_NAME = "Homies — Bot error alert"
CHATWOOT = "https://chat.srv1879140.hstgr.cloud/api/v1/accounts/2"
ADMIN_CRED = {"httpHeaderAuth": {"id": "1qfgfvxwZ4MsUBBh",
                                 "name": "Chatwoot admin (api_access_token)"}}

# The rules both Code nodes run, and the one line each node adds. The test
# (scripts/check_handover_sweep.test.ts) reads these two lines out of this file
# and runs rules + line, so what is tested is what goes live.
RULES_PATH = os.path.join(os.path.dirname(os.path.abspath(__file__)), "n8n_handover_rules.js")
PICK_CALL = "return handoversToCheck($input.all(), Date.now());"
WAITING_CALL = "return waitingActions($('Fetch waiting handovers').all(), $input.all(), Date.now());"


def rules():
    # A Windows checkout has CRLF; what goes live is the same either way.
    return open(RULES_PATH, encoding="utf-8").read().replace("\r\n", "\n").strip("\n")


KEEP_OLD = "keep_labels: labels.filter(l => l !== 'bot-off'),"
KEEP_NEW = ("// A person answered, so the handover is served: its labels go with bot-off.\n"
            "    keep_labels: labels.filter(l => l !== 'bot-off' && l !== 'after-hours' "
            "&& l !== 'escalated' && !l.startsWith('handover')),")

# A handover NOBODY has answered must survive the handback, or the labels the
# escalation ladder filters on are stripped and the thread goes quiet for good.
# Someone clicking "assign to me" without replying was enough to trigger it.
GUARD_ANCHOR = "  if (!assignee && !labels.includes('bot-off')) continue;   // bot already on"
# 3 Sep's guard, live until 3 Dec. Wrong: the bot's own replies clear waiting_since.
GUARD_3SEP = (GUARD_ANCHOR + "\n"
              "  // A name on the thread is not an answer. waiting_since is cleared only by\n"
              "  // a human agent's public reply, so while it is set the handover is still\n"
              "  // waiting and must keep its labels, its team and its place in the ladder.\n"
              "  if (labels.includes('handover') && Number(c.waiting_since ?? 0)) continue;")
GUARD_NEW = (GUARD_ANCHOR + "\n"
             "  // A handover keeps its labels, its team and its place in the ladder until a\n"
             "  // person ANSWERS it, and only the row below can tell: it reads the messages\n"
             "  // and marks it served, which strips the labels. A name on the thread is not\n"
             "  // an answer, and waiting_since is no sign of one (3 Dec: Chatwoot clears it\n"
             "  // on the bot's replies too).\n"
             "  if (labels.includes('handover')) continue;")
# reply takeover v1 (14 Dec, scripts/n8n_whatsapp_reply_takeover.py) replaced GUARD_ANCHOR with its own line
# (only bot-off means the bot is off) and kept the guard below it, so the guard is in place when this follows any
# line at all.
GUARD_TAIL = GUARD_NEW[len(GUARD_ANCHOR):]


def wanted_nodes(sub_id):
    src = "$('Waiting for a person?').item.json"
    fetch = {
        "id": "hb-fetch-waiting", "name": "Fetch waiting handovers",
        "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "position": [240, 660],
        "parameters": {
            "url": CHATWOOT + "/conversations",
            "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
            "sendQuery": True,
            # 6 Dec: the handover label's Hebrew name (labelHe('handover'), scripts/n8n_labels_he.py).
            "queryParameters": {"parameters": [{"name": "status", "value": "open"},
                                               {"name": "labels[]", "value": "הועבר-לנציג"}]},
            # Chatwoot lists 25 to a page, most recent activity first. Every page,
            # so a busy weekend's 26th handover is not the one left unpaged.
            "options": {"timeout": 15000, "pagination": {"pagination": {
                "paginationMode": "updateAParameterInEachRequest",
                "parameters": {"parameters": [
                    {"type": "qs", "name": "page", "value": "={{ $pageCount + 1 }}"}]},
                "paginationCompleteWhen": "other",
                "completeExpression": "={{ ($response.body.data?.payload ?? []).length < 25 }}",
                "limitPagesFetched": True, "maxRequests": 20}}},
        },
        "credentials": ADMIN_CRED,
        "retryOnFail": True, "maxTries": 3, "waitBetweenTries": 3000,
    }
    pick = {
        "id": "hb-pick", "name": "Handovers to check", "type": "n8n-nodes-base.code",
        "typeVersion": 2, "position": [480, 660],
        "parameters": {"jsCode": rules() + "\n\n" + PICK_CALL},
    }
    read = {
        "id": "hb-read-messages", "name": "Read the messages",
        "type": "n8n-nodes-base.httpRequest", "typeVersion": 4.2, "position": [720, 660],
        "parameters": {
            "url": "=" + CHATWOOT + "/conversations/{{ $json.conv_id }}/messages",
            "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
            "options": {"timeout": 15000},
        },
        "credentials": ADMIN_CRED,
        "retryOnFail": True, "maxTries": 3, "waitBetweenTries": 3000,
        # One unreadable conversation must not stop the others; it is read again
        # next minute, and the health watch emails if a handover stays unpaged.
        "onError": "continueRegularOutput",
    }
    decide = {
        "id": "hb-waiting", "name": "Waiting for a person?", "type": "n8n-nodes-base.code",
        "typeVersion": 2, "position": [960, 660],
        "parameters": {"jsCode": rules() + "\n\n" + WAITING_CALL},
    }
    call = {
        "id": "hb-hand-to-person", "name": "Hand to a person",
        "type": "n8n-nodes-base.executeWorkflow", "typeVersion": 1.2, "position": [1200, 660],
        "parameters": {
            "workflowId": {"__rl": True, "value": sub_id, "mode": "id"},
            "workflowInputs": {
                "mappingMode": "defineBelow",
                "value": {"conv_id": "={{ %s.conv_id }}" % src, "phone": "={{ %s.phone }}" % src,
                          "reason": "", "department": "", "description": "", "source": "",
                          "mode": "={{ %s.mode }}" % src, "now_override": ""},
                "matchingColumns": [],
                "schema": [{"id": n, "displayName": n, "required": False, "defaultMatch": False,
                            "display": True, "canBeUsedToMatch": True, "type": t}
                           for n, t in H.INPUTS]},
            "mode": "each",
            "options": {"waitForSubWorkflow": True},
        },
        "onError": "continueRegularOutput",
    }
    sticky = {
        "id": "hb-sticky-escalation", "name": "Waiting handovers", "type": "n8n-nodes-base.stickyNote",
        "typeVersion": 1, "position": [240, 840],
        "parameters": {"width": 1180, "height": 200, "color": 4, "content":
            "### Waiting handovers\n"
            "Second job, same tick. Open conversations labelled `handover`, every page. A person "
            "ANSWERING (a Chatwoot user's public reply to the resident after the handover) ends it, "
            "at any hour -> `served`, which strips the handover labels. On WhatsApp only once "
            "WhatsApp DELIVERED it (receipt delivered or read; `sent` is only accepted, 14 Dec, "
            "chats 223-224). Not `waiting_since`: "
            "Chatwoot clears that on the bot's replies too, and that dropped 5 after-hours "
            "handovers on 1-2 Dec. Still waiting, in office hours: never paged -> page (the "
            "09:00 sweep). An EMERGENCY only (14 Sep): 10 quiet minutes -> escalate1 (team + "
            "Management); 15 more -> escalate2 (every team). A name on the thread is NOT an "
            "answer. Rules: scripts/n8n_handover_rules.js, tested in CI; built by "
            "scripts/n8n_handback_escalate.py, so edit there."},
    }
    return [fetch, pick, read, decide, call, sticky]


ROW2 = (("Fetch waiting handovers", "Handovers to check"),
        ("Handovers to check", "Read the messages"),
        ("Read the messages", "Waiting for a person?"),
        ("Waiting for a person?", "Hand to a person"))


def ensure_link(conns, src, dst, index=0):
    branches = conns.setdefault(src, {}).setdefault("main", [])
    while len(branches) <= index:
        branches.append([])
    if any(t.get("node") == dst for t in branches[index]):
        return False
    branches[index].append({"node": dst, "type": "main", "index": 0})
    return True


def only_link(conns, src, dst):
    """src's output goes to dst and nowhere else. True if that changed anything."""
    want = {"main": [[{"node": dst, "type": "main", "index": 0}]]}
    if conns.get(src) == want:
        return False
    conns[src] = want
    return True


def sync_node(have, want):
    """Make a live node match the wanted one (its live id is kept). True if it changed."""
    changed = False
    for key, value in want.items():
        if key == "id":
            continue
        if json.dumps(have.get(key), sort_keys=True, ensure_ascii=False) != \
                json.dumps(value, sort_keys=True, ensure_ascii=False):
            have[key] = value
            changed = True
    return changed


def alert_workflow_id():
    for w in W.api("GET", "/api/v1/workflows?limit=250").get("data", []):
        if w["name"] == ALERT_WF_NAME:
            if not w.get("active"):
                sys.exit("%r is not active -- a failing tick would email nobody." % ALERT_WF_NAME)
            return w["id"]
    sys.exit("No workflow named %r -- refusing to guess." % ALERT_WF_NAME)


def restore():
    if not os.path.exists(SNAPSHOT):
        sys.exit("No snapshot at %s (--apply writes it). Not putting 3 Dec's back: it would undo the Hebrew "
                 "labels and reply takeover v1." % SNAPSHOT)
    snap = json.load(open(SNAPSHOT, encoding="utf-8"))
    W.api("PUT", "/api/v1/workflows/%s" % WORKFLOW_ID, {
        "name": snap["name"], "nodes": snap["nodes"],
        "connections": snap["connections"], "settings": snap.get("settings", {})})
    print("restored %s from %s (%d nodes)" % (WORKFLOW_ID, SNAPSHOT, len(snap["nodes"])))


def main():
    if "--restore" in sys.argv:
        return restore()
    apply = "--apply" in sys.argv

    sub = H.find()
    if sub is None:
        sys.exit("The sub-workflow %r does not exist yet. Run "
                 "`python scripts/n8n_handover.py --apply` first." % H.WF_NAME)

    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    pristine = copy.deepcopy(live)          # what --restore puts back; the edits below change `live` in place
    nodes, conns = live["nodes"], live["connections"]
    by = {n["name"]: n for n in nodes}
    for need in ("Every minute", "Fetch open conversations", "Quiet for 15 minutes?",
                 "Unassign", "Strip the bot-off label"):
        if need not in by:
            sys.exit("No %r node on the live handback workflow -- refusing to guess." % need)

    before_layout = layout_complaints(nodes)
    changes = []

    # 1. served handovers lose their labels on the way back to the bot
    code = by["Quiet for 15 minutes?"]["parameters"]["jsCode"]
    if KEEP_OLD in code:
        code = code.replace(KEEP_OLD, KEEP_NEW, 1)
        changes.append("Quiet for 15 minutes?: strip handover labels on handback")
    elif "startsWith('handover')" not in code:
        sys.exit("Anchor missing in `Quiet for 15 minutes?` -- refusing to guess:\n  %s" % KEEP_OLD)

    # 1b. a handover is never handed back while it carries its label
    if GUARD_TAIL not in code:
        if GUARD_3SEP in code:
            code = code.replace(GUARD_3SEP, GUARD_NEW, 1)
        elif GUARD_ANCHOR in code and "waiting_since" not in code:
            code = code.replace(GUARD_ANCHOR, GUARD_NEW, 1)
        else:
            sys.exit("Anchor missing in `Quiet for 15 minutes?` -- refusing to guess:\n  %s" % GUARD_ANCHOR)
        changes.append("Quiet for 15 minutes?: leave every conversation labelled handover to the row below")
    if "waiting_since" in code.replace(GUARD_TAIL, ""):
        sys.exit("`Quiet for 15 minutes?` still reads waiting_since somewhere -- refusing to guess.")
    by["Quiet for 15 minutes?"]["parameters"]["jsCode"] = code

    # 2. the second row
    for want in wanted_nodes(sub["id"]):
        have = by.get(want["name"])
        if have is None:
            nodes.append(want)
            by[want["name"]] = want
            changes.append("add node %r" % want["name"])
        elif sync_node(have, want):
            changes.append("update node %r" % want["name"])
    if ensure_link(conns, "Every minute", "Fetch waiting handovers"):
        changes.append("wire Every minute -> Fetch waiting handovers")
    for src, dst in ROW2:
        if only_link(conns, src, dst):
            changes.append("wire %s -> %s (and nothing else)" % (src, dst))

    # 3. a failing tick is an email
    settings = dict(live.get("settings") or {})
    alert_id = alert_workflow_id()
    if settings.get("errorWorkflow") != alert_id:
        settings["errorWorkflow"] = alert_id
        changes.append("settings: error workflow -> %s (%s)" % (ALERT_WF_NAME, alert_id))

    print("workflow : %s  (%s, active=%s)" % (live["name"], live["id"], live.get("active")))
    if not changes:
        print("\nNothing to do. Live already matches.")
        return
    print("\nchanges:")
    for ch in changes:
        print("  - %s" % ch)

    worse = sorted(layout_complaints(nodes) - before_layout)
    if worse:
        sys.exit("REFUSING TO PATCH. This would introduce placement problems "
                 "that are not already there:\n    " + "\n    ".join(worse))

    if not apply:
        print("\nDry run. Re-run with --apply --owner-approved to write it.")
        return
    if "--owner-approved" not in sys.argv:
        sys.exit("Live only on the owner's word: --apply --owner-approved.")
    if not os.path.exists(SNAPSHOT):
        os.makedirs(os.path.dirname(SNAPSHOT), exist_ok=True)
        json.dump(dict(pristine, staticData="<stripped: runtime state>"), open(SNAPSHOT, "w", encoding="utf-8"),
                  ensure_ascii=False, indent=1)
        print("\nsnapshot : %s" % SNAPSHOT)

    W.api("PUT", "/api/v1/workflows/%s" % live["id"], {
        "name": live["name"], "nodes": nodes, "connections": conns, "settings": settings})
    back = W.api("GET", "/api/v1/workflows/%s" % live["id"])
    print("\nwritten: %d nodes, active=%s, error workflow %s. Connections now:"
          % (len(back["nodes"]), back.get("active"), (back.get("settings") or {}).get("errorWorkflow")))
    for src in ("Every minute",) + tuple(s for s, _ in ROW2):
        print("  %s -> %s" % (src, json.dumps(back["connections"].get(src), ensure_ascii=False)))
    print("Re-run without --apply to confirm it reports nothing to do.")


if __name__ == "__main__":
    main()
