# -*- coding: utf-8 -*-
"""An address Michael does not know: he never names the buildings we manage; he says it is not familiar and asks
whether the building has another address (20 Dec; Homies: Or on Chatwoot conversation 255; the owner: "ok lets fix
that").

    python scripts/n8n_sandbox.py --apply --with n8n_whatsapp_unknownaddr --fresh-memory
                                                          # into the SANDBOX bot copy only
    python scripts/n8n_whatsapp_unknownaddr.py            # dry run against live
    python scripts/n8n_whatsapp_unknownaddr.py --texts DIR   # the would-be prompt and tool texts, for a Claude-played check
    python scripts/n8n_whatsapp_unknownaddr.py --dump F   # dry run, plus the would-be live bot in F
    python scripts/n8n_whatsapp_unknownaddr.py --apply --owner-approved   # live, only after the owner approved
    python scripts/n8n_whatsapp_unknownaddr.py --restore  # put the live snapshot back

WHY. Conversation 255, 20 Dec 13:26-13:29 UTC (runs 278110-278154). A tenant of החשמונאים 22, רמת גן reported a leak
from a fire-sprinkler pipe "ארלוזורוב 47 קומת חניה תחתונה": a corner building, and ארלוזורוב 47 is its other address.
verify_address answered number_not_on_street with numbers_we_manage [13, 17], and Michael said twice: "הומי'ז לא
מנהלת את ארלוזורוב 47. בארלוזורוב אנחנו מנהלים את הבניינים 13 ו-17". The ticket opened only once the tenant wrote
החשמונאים 22 himself. Or (Homies) in the group, tagging Yariv: the bot does not need to tell people which addresses
we manage or not; when it does not know an address, it says the address is not familiar and asks whether it has
another name.

WHAT CHANGES. Two halves, live together:
  1. debt-tools (branch fix/unknown-address, a PR to main): no answer carries numbers_we_manage any more, and an
     address we do not know (street_unknown, number_not_on_street) comes back with a note: do not say whether
     Homies manages it, never name the buildings or numbers we manage, say it is not familiar and ask whether the
     building has another address (a corner building often has two). need_number keeps only the street.
  2. Here, text only: the two tool descriptions that told Michael what to do with the numbers. verify_address
     ended "with the numbers we do manage on that street so you can offer them"; open_request listed
     numbers_we_manage among the reasons and allowed "only what that response carries". Both now say the opposite,
     in one place each. The prompt is not changed: it says nothing about which buildings we manage.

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

SNAPSHOT = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-unknownaddr.json")
KEY_RE = re.compile(r"^=\{\{ \$json\.to \}\}-(\d+)$")
MARK = "Never name a building they did not give you"

# ---------------------------------------------------------------------------
# The tools: (node, field, old, new)
# ---------------------------------------------------------------------------
TOOL_EDITS = (
    ("verify_address", "toolDescription",
     "and when it is not — why, with the numbers we do manage on that street so you can offer them.",
     "and when it is not — why, and a note on what to tell them when the address is not one we know."),
    ("open_request", "toolDescription",
     "a building Homies does not manage opens nothing, and the response says why (building_found false, with reason "
     "street_unknown / number_not_on_street plus numbers_we_manage / need_number / need_building / ambiguous plus "
     "candidates) so you can tell the resident and ask again.",
     "an address we do not know opens nothing, and the response says why (building_found false, with reason "
     "street_unknown / number_not_on_street / need_number / need_building / ambiguous plus candidates) and what to "
     "say, so you can ask again."),
    ("open_request", "toolDescription",
     "What you may tell them about which buildings we manage is only what that response carries: when it has no "
     "numbers_we_manage and no candidates, there is no list, and you do not make one.",
     MARK + ", and never tell them Homies does not manage theirs."),
)
CHANGED = ["open_request", "verify_address"]


def unknownaddr(wf):
    """The workflow (live, or a sandbox copy of it) with the two tool texts. Not memory."""
    out = copy.deepcopy(wf)
    by = {n["name"]: n for n in out["nodes"]}
    if MARK in by["open_request"]["parameters"]["toolDescription"]:
        return out
    for node, field, old, new in TOOL_EDITS:
        p = by[node]["parameters"]
        p[field] = once(p[field], old, new)
    return out


def sandbox(bot):
    """For scripts/n8n_sandbox.py --with n8n_whatsapp_unknownaddr: the same change, on the SANDBOX bot copy."""
    return unknownaddr(bot)


def texts(path):
    """The would-be prompt and tool descriptions, one file each, for a Claude-played check (no OpenRouter)."""
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    new = unknownaddr(live)
    os.makedirs(path, exist_ok=True)
    io.open(os.path.join(path, "system.txt"), "w", encoding="utf-8").write(prompt_of(new))
    for n in new["nodes"]:
        d = n["parameters"].get("toolDescription")
        if n["type"].endswith("Tool") and d:
            io.open(os.path.join(path, "tool_%s.txt" % n["name"]), "w", encoding="utf-8").write(d)
    print("texts    : %s (system.txt and one tool_*.txt per tool)" % path)


def changed_nodes(new, old):
    ob = {n["name"]: n for n in old["nodes"]}
    return sorted(n["name"] for n in new["nodes"] if n["name"] in ob and n != ob[n["name"]])


def main():
    if "--restore" in sys.argv:
        return restore(SNAPSHOT)
    if "--texts" in sys.argv:
        return texts(sys.argv[sys.argv.index("--texts") + 1])
    apply = "--apply" in sys.argv
    if apply and "--owner-approved" not in sys.argv:
        sys.exit("REFUSING: this reaches live only after the owner approves the sandbox run (29 Nov: sandbox "
                 "first). Test it with scripts/n8n_sandbox.py --apply --with n8n_whatsapp_unknownaddr first.")
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    by = {n["name"]: n for n in live["nodes"]}
    key = by["Conversation so far"]["parameters"].get("sessionKey") or ""
    m = KEY_RE.match(key)
    if not m:
        sys.exit("REFUSING: the memory key %r is not the epoch form. Read live first." % key)
    if MARK in by["open_request"]["parameters"]["toolDescription"]:
        print("Nothing to do. Live already carries the unknown-address texts, epoch %s." % m.group(1))
        return
    epoch = int(m.group(1)) + 1
    new_key = "={{ $json.to }}-%d" % epoch

    new = unknownaddr(live)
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
        sys.exit("REFUSING: the would-be prompt is not docs/features/11-whatsapp-bot/prompt.md's.")
    else:
        W.check_memory_epoch(prompt=prompt_of(new), tools=tools_of(new))
    nb["Conversation so far"]["parameters"]["sessionKey"] = new_key
    print("workflow : %s  (%s, active=%s)" % (live["name"], live["id"], live.get("active")))
    print("prompt   : unchanged (%s)" % W.epoch_hash(prompt_of(new)))
    print("tools    : %s -> %s" % (W.epoch_hash(tools_of(live)), W.epoch_hash(tools_of(new))))
    for name in CHANGED:
        print("  %-17s %d -> %d characters" % (name, len(by[name]["parameters"]["toolDescription"]),
                                              len(nb[name]["parameters"]["toolDescription"])))
    print("memory   : %s -> %s (every buffer starts fresh)" % (key, new_key))
    print("changed  : %s" % ", ".join(changed + ["Conversation so far"]))
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        NP.dump(new["nodes"], new["connections"], path)
        print("dumped   : %s (the would-be bot, secret replaced)" % path)
    if not apply:
        print("\nDry run. The live step is the epoch and pins, then --apply --owner-approved, after the sandbox run "
              "and with debt-tools' fix/unknown-address merged.")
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
