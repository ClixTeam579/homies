# -*- coding: utf-8 -*-
"""Every note of a turn reaches Chatwoot, not only the first (13 Dec, every note v1).

    python scripts/n8n_whatsapp_everynote.py               # dry run against live
    python scripts/n8n_whatsapp_everynote.py --dump F      # dry run, plus the would-be live workflow in F
    python scripts/n8n_whatsapp_everynote.py --sandbox     # add it to the CURRENT sandbox bot copy in place
    python scripts/n8n_sandbox.py --apply --with n8n_labels_he,n8n_whatsapp_everynote   # or with a rebuild
    python scripts/n8n_whatsapp_everynote.py --apply --owner-approved   # live, only after the owner approved
    python scripts/n8n_whatsapp_everynote.py --restore     # put the live snapshot back

WHY. Chatwoot conversation 199, 13 Dec 10:53 UTC (run 257217; Yonatan in the Homies group, the owner: "check this
out", then "ok can we fix that"). A renter wrote three things in one message. Michael called notify_team twice in
one reply, the phone number to service and the camera charge to collections, both answered ok, and he told the tenant
both were recorded. Only the phone number's note reached Chatwoot: `Let the team know` hands Hand to a person one call
a turn, the bank transfer's or else the first (`all.find(... 'bank_transfer') || all[0]` in each of its inputs). The
second note reached nobody, and Michael said twice more that it was "registered".

WHAT CHANGES. A fifth branch off `Reply usable?`'s yes, drawn below its other four so executionOrder v1 runs it last,
after the reply has gone out and the first note's run has finished:
    `The other notes`             scripts/n8n_whatsapp_everynote.js (scripts/check_everynote.test.ts): every
                                  notify_team call of the turn but the one `Let the team know` took, one item each, in
                                  Michael's order, with what `Let the team know` sends (conv_id, phone, reason,
                                  department, description, address). Fewer than two calls: no item, and nothing runs.
    `Let the team know the rest`  the same Hand to a person, once per item, waiting for each, so two notes never race
                                  for the conversation's labels and stamps.
Hand to a person already keeps one note per matter: a different reason gets its own note, the same reason with new
words is added to the open hand-over, the same words again are skipped (14 Sep, 3 Dec). `Let the team know` and its
inputs are unchanged, so a turn with one note runs exactly as before. No prompt, tool or memory change: the epoch stays.

EVERY LIVE CHANGE HERE SHIPS THROUGH scripts/check_whatsapp_rules.py (--candidate F --replay before --apply).
"""
import copy
import io
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
import n8n_whatsapp_nopromise as NP  # noqa: E402
from n8n_whatsapp_ionly import WORKFLOW_ID, snapshot, restore  # noqa: E402
from n8n_whatsapp_patch import layout_complaints  # noqa: E402
from n8n_sandbox import LIVE_IDS  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
SNAPSHOT = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-everynote.json")
MARK = "every note v1"
JS = io.open(os.path.join(HERE, "n8n_whatsapp_everynote.js"), encoding="utf-8").read().replace("\r\n", "\n")
assert JS.startswith("// " + MARK)

FROM, FIRST = "Reply usable?", "Let the team know"
OTHERS, REST, STICKY = "The other notes", "Let the team know the rest", "Every note of a turn"
ADDED = (OTHERS, REST, STICKY)
WIRES = [FROM, OTHERS]
# What `The other notes` gives each item, read straight into Hand to a person's inputs. The rest are what
# `Let the team know` always sends for a tool's note.
FROM_ITEM = ("conv_id", "phone", "reason", "department", "description", "address")
FIXED = {"source": "tool", "mode": "new", "now_override": ""}
STICKY_TEXT = (
    "## Every note of a turn (13 Dec)\n"
    "Let the team know hands Hand to a person one note a turn, the bank transfer's or else the first. When Michael "
    "leaves two or more notes in one reply (Chatwoot conversation 199: the phone number, then the camera charge), The "
    "other notes gives every other one, and Let the team know the rest hands each to Hand to a person, one at a time. "
    "Drawn below Reply usable?'s other branches, so it runs last, after the reply. "
    "Owned by scripts/n8n_whatsapp_everynote.py.")


def new_nodes(by):
    """Built from `Let the team know` in the workflow given, so a sandbox copy (its Hand to a person already swapped
    by scripts/n8n_sandbox.py) hands its notes to its own copy."""
    first = by[FIRST]
    p = first["parameters"]
    assert p.get("mode") == "once" and p.get("options") == {"waitForSubWorkflow": False}, (p.get("mode"), p.get("options"))
    have = set(p["workflowInputs"]["value"])
    assert have == set(FROM_ITEM) | set(FIXED), sorted(have)
    # A tool's note is always `new` and never back-dated; its `source` is `tool` (an expression there, for the backstop).
    assert [p["workflowInputs"]["value"][k] for k in ("mode", "now_override")] == ["new", ""], p["workflowInputs"]["value"]
    inputs = copy.deepcopy(p["workflowInputs"])
    inputs["value"] = dict({k: "={{ $json.%s }}" % k for k in FROM_ITEM}, **FIXED)
    x, y = 1680, 1020  # on the 240 x 60 grid (n8n_layout.py), below Reply usable?'s other branches and every node there
    return [
        {"id": "everynote-others", "name": OTHERS, "type": "n8n-nodes-base.code", "typeVersion": 2,
         "position": [x, y], "parameters": {"jsCode": JS}},
        {"id": "everynote-rest", "name": REST, "type": first["type"], "typeVersion": first["typeVersion"],
         "position": [x + 240, y], "onError": "continueRegularOutput",
         "parameters": {"workflowId": copy.deepcopy(p["workflowId"]), "workflowInputs": inputs, "mode": "each",
                        "options": {"waitForSubWorkflow": True}}},
        {"id": "everynote-sticky", "name": STICKY, "type": "n8n-nodes-base.stickyNote", "typeVersion": 1,
         "position": [x, y - 180], "parameters": {"width": 480, "height": 320, "color": 4, "content": STICKY_TEXT}},
    ]


def everynote(wf):
    """The workflow (live, or a sandbox copy of it) with the two nodes and the note. Nothing else."""
    out = copy.deepcopy(wf)
    by = {n["name"]: n for n in out["nodes"]}
    if OTHERS in by:
        assert MARK in by[OTHERS]["parameters"]["jsCode"], "The other notes is there, but not %s" % MARK
        return out
    assert not any(name in by for name in ADDED), "a node of this change is already there"
    out["nodes"] += new_nodes(by)
    c = out["connections"]
    c[FROM]["main"][0].append({"node": OTHERS, "type": "main", "index": 0})
    c[OTHERS] = {"main": [[{"node": REST, "type": "main", "index": 0}]]}
    return out


def problems(wf):
    """What would make the branch run at the wrong time, hand notes elsewhere, or go on somewhere."""
    by = {n["name"]: n for n in wf["nodes"]}
    out = []
    kids = [t["node"] for t in wf["connections"][FROM]["main"][0]]
    if OTHERS not in kids:
        out.append("%s does not hang from %s's yes" % (OTHERS, FROM))
    elif FIRST not in [t["node"] for t in wf["connections"].get("Team note this turn?", {}).get("main", [[]])[0]]:
        out.append("Team note this turn? no longer leads to %s" % FIRST)
    elif any(by[k]["position"][1] >= by[OTHERS]["position"][1] for k in kids if k != OTHERS):
        out.append("%s is not drawn below %s's other branches, so it would not run last" % (OTHERS, FROM))
    if [t["node"] for t in wf["connections"].get(OTHERS, {}).get("main", [[]])[0]] != [REST]:
        out.append("%s does not lead to %s alone" % (OTHERS, REST))
    if wf["connections"].get(REST):
        out.append("%s leads somewhere" % REST)
    if MARK not in by.get(OTHERS, {}).get("parameters", {}).get("jsCode", ""):
        out.append("%s does not carry %s" % (OTHERS, MARK))
    rest = by.get(REST, {}).get("parameters", {})
    if rest.get("workflowId") != by[FIRST]["parameters"]["workflowId"]:
        out.append("%s does not call the Hand to a person %s calls" % (REST, FIRST))
    if rest.get("mode") != "each" or rest.get("options") != {"waitForSubWorkflow": True}:
        out.append("%s does not run once per note, waiting for each" % REST)
    return out


def sandbox(bot):
    """For scripts/n8n_sandbox.py --with ...,n8n_whatsapp_everynote: the same nodes, on the SANDBOX copy."""
    out = everynote(bot)
    bad = problems(out)
    assert not bad, bad
    return out


def patch_sandbox_in_place():
    """The sandbox bot copy as it stands (other modules' edits kept), with this change; never a live id."""
    wid = W.env().get("SANDBOX_N8N_BOT_ID", "").strip()
    if not wid or wid in LIVE_IDS or wid == WORKFLOW_ID:
        sys.exit("REFUSING: SANDBOX_N8N_BOT_ID is missing or names a live workflow.")
    bot = W.api("GET", "/api/v1/workflows/%s" % wid)
    have = {n["name"]: n for n in bot["nodes"]}
    if OTHERS in have and MARK in have[OTHERS]["parameters"]["jsCode"]:
        print("Nothing to do: the sandbox bot (%s) already carries %s." % (wid, MARK))
        return
    if have[FIRST]["parameters"]["workflowId"]["value"] in LIVE_IDS:
        sys.exit("REFUSING: the sandbox bot's %s calls a live workflow." % FIRST)
    new = sandbox(bot)
    W.api("PUT", "/api/v1/workflows/%s" % wid, {"name": bot["name"], "nodes": new["nodes"],
                                                "connections": new["connections"], "settings": bot.get("settings", {})})
    back = W.api("GET", "/api/v1/workflows/%s" % wid)
    ok = not problems(back) and all(n in {x["name"] for x in back["nodes"]} for n in ADDED)
    print("sandbox  : %s (%s, active=%s): %s" % (back["name"], wid, back.get("active"),
                                                 "the branch as written" if ok else "DIFFERS"))
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        NP.dump(back["nodes"], back["connections"], path)
        print("dumped   : %s (the sandbox bot as it now stands, secret replaced)" % path)


def main():
    if "--restore" in sys.argv:
        return restore(SNAPSHOT)
    if "--sandbox" in sys.argv:
        return patch_sandbox_in_place()
    apply = "--apply" in sys.argv
    if apply and "--owner-approved" not in sys.argv:
        sys.exit("REFUSING: this reaches live only after the owner approves (29 Nov: sandbox first). "
                 "Test it with --sandbox first.")
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    by = {n["name"]: n for n in live["nodes"]}
    if OTHERS in by and MARK in by[OTHERS]["parameters"]["jsCode"]:
        print("Nothing to do. Live already carries %s." % MARK)
        return
    new = everynote(live)
    changed = sorted(n["name"] for n in new["nodes"] if n["name"] in by and n != by[n["name"]])
    added = sorted(n["name"] for n in new["nodes"] if n["name"] not in by)
    if changed or added != sorted(ADDED):
        sys.exit("REFUSING: unexpected nodes would change: %s, added %s" % (changed, added))
    wires = sorted(k for k in set(new["connections"]) | set(live["connections"])
                   if new["connections"].get(k) != live["connections"].get(k))
    if wires != sorted(WIRES):
        sys.exit("REFUSING: unexpected wires would change: %s" % wires)
    bad = problems(new)
    worse = sorted(layout_complaints(new["nodes"]) - layout_complaints(live["nodes"]))
    if bad or worse:
        sys.exit("REFUSING:\n  " + "\n  ".join(bad + worse))
    print("workflow : %s  (%s, active=%s)" % (live["name"], live["id"], live.get("active")))
    print("added    : %s" % ", ".join(added))
    print("wires    : %s's yes gains %s (drawn last); %s -> %s" % (FROM, OTHERS, OTHERS, REST))
    print("unchanged: every existing node, Let the team know included; prompt, tools and memory")
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        NP.dump(new["nodes"], new["connections"], path)
        print("dumped   : %s (the would-be workflow, secret replaced)" % path)
    if not apply:
        print("\nDry run. The live step is --apply --owner-approved, after the sandbox run.")
        return
    if snapshot(live, SNAPSHOT):
        print("snapshot : %s" % os.path.relpath(SNAPSHOT, W.ROOT))
    W.api("PUT", "/api/v1/workflows/%s" % live["id"], {
        "name": live["name"], "nodes": new["nodes"], "connections": new["connections"],
        "settings": live.get("settings", {})})
    back = W.api("GET", "/api/v1/workflows/%s" % live["id"])
    bb = {n["name"]: n for n in back["nodes"]}
    nb = {n["name"]: n for n in new["nodes"]}
    print("\nwritten  : %d nodes, active=%s" % (len(back["nodes"]), back.get("active")))
    for name in ADDED:
        print("  %s: %s" % (name, "as written" if name in bb and bb[name]["parameters"] == nb[name]["parameters"]
                            else "DIFFERS"))
    print("  wires: %s" % ("as written" if all(back["connections"].get(k) == new["connections"].get(k)
                                              for k in wires) else "DIFFER"))
    print("Re-run without --apply to confirm it reports nothing to do.")


if __name__ == "__main__":
    main()
