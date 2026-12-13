# -*- coding: utf-8 -*-
"""Michael speaks for himself: a ticket "waiting for them to handle it" (13 Dec, voice v6; the owner: "ok fix the
wording slip in the sandbox").

    python scripts/n8n_whatsapp_voice6.py               # dry run against live
    python scripts/n8n_whatsapp_voice6.py --dump F      # dry run, plus the would-be live workflow in F
    python scripts/n8n_whatsapp_voice6.py --sandbox     # patch the CURRENT sandbox bot copy in place
    python scripts/n8n_sandbox.py --apply --with n8n_labels_he,n8n_whatsapp_voice6   # or with a rebuild
    python scripts/n8n_whatsapp_voice6.py --apply --owner-approved   # live, only after the owner approved
    python scripts/n8n_whatsapp_voice6.py --restore     # put the live snapshot back

WHY. Execution 255274, 12 Dec 17:41 UTC (flagged by the 13 Dec watch): a tenant answered "כן תרשום ותפתח על הדירה
שלי" about a ticket already open. get_request_status answered the facts only (status "open", nothing about anyone
handling it), and Michael's retry wrote "הקריאה כבר נפתחה ומחכה שיטפלו בה". "שיטפלו" is someone other than Michael
acting, the voice the owner ruled out (one voice, 29 Oct). The prompt already says nobody else appears as the one
who handles ("אף אחד אחר לא מופיע בהודעות שלך כמי שבודק, רואה, מטפל ..."), so, like voice v1-v5, the reply is
mended in code. Every bot reply since August has this shape once: this one (the `messages` table, 13 Dec).

WHAT CHANGES. Send's voice block only (voice v5 -> v6): a waiting verb (מחכה, ממתינה, ממתין, מחכים, ממתינים,
מחכות, ממתינות; with ו or ש before it) followed by "ש" and a third person handling it becomes the status:
  "מחכה שיטפלו בה" / "שיטפל" / "שיתחילו לטפל" / "שיתייחסו" (+ בה, בו, בזה, בהם, בהן, אליה, אליו, לזה) -> "מחכה לטיפול"
  "ממתינה שיבדקו אותה" / "שיבדוק" (+ אותה, אותו, את זה, אותם, אותן)                         -> "ממתינה לבדיקה"
A noun after a handling verb stays ("מחכה שיטפלו בתקלה" -> "מחכה לטיפול בתקלה"). A noun after "שיבדקו את" is left as
it is, so nothing reads "לבדיקה את". The resident's own wait for him ("מחכה שתשלח") is no third person and stays.
Nothing else in Send, no prompt, no tool, no memory: the epoch stays. scripts/check_whatsapp_rules.js holds
255274's line (the tenant's name changed) and what must stay.

EVERY LIVE CHANGE HERE SHIPS THROUGH scripts/check_whatsapp_rules.py (--candidate F --replay before --apply).
"""
import copy
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
import n8n_whatsapp_nopromise as NP  # noqa: E402
from n8n_whatsapp_ionly import WORKFLOW_ID, once, snapshot, restore  # noqa: E402
from n8n_sandbox import LIVE_IDS  # noqa: E402

SNAPSHOT = os.path.join(W.ROOT, "local", "n8n-whatsapp-live-before-voice6.json")
MARK = "const vv = 'voice v6'"
BS = chr(92)  # a backslash, spelled so no editor turns an escape in this file into the character itself
Q = BS + "u0022" + BS + "u0027"  # the voice block writes its quotes as JS escapes, like the rest of Send
END = "(?=[" + BS + "s,.!?:;)" + Q + "]|$)"
WAIT = "(מחכה|ממתינה|ממתין|מחכים|ממתינים|מחכות|ממתינות)"
NEXT = " out = out.replace(/(^|[^א-ת])(ו?)נשלח (לך|אליך|אלייך)"  # v5's last replace, kept after the new two
NEW = (" out = out.replace(/(^|[^א-ת])(ו?ש?)" + WAIT + " ש(?:יטפלו|יטפל|יתחילו לטפל|יתייחסו)"
       "(?: (?:בה|בו|בזה|בהם|בהן|אליה|אליו|לזה))?" + END + "/gu, (m, a, v, w) => a + v + w + ' לטיפול');"
       " out = out.replace(/(^|[^א-ת])(ו?ש?)" + WAIT + " ש(?:יבדקו|יבדוק)"
       "(?: (?:אותה|אותו|את זה|אותם|אותן))?(?!" + BS + "s+את" + BS + "s)" + END
       + "/gu, (m, a, v, w) => a + v + w + ' לבדיקה');")
EDITS = (
    ("const vv = 'voice v5'", MARK),
    (NEXT, NEW + NEXT),
)
CHANGED = ["Send"]
assert "}}" not in NEW and "{{" not in NEW


def voice6(wf):
    """The workflow (live, or a sandbox copy of it) with Send's voice block at v6. Nothing else."""
    out = copy.deepcopy(wf)
    send = {n["name"]: n for n in out["nodes"]}["Send"]["parameters"]
    if MARK not in send["jsonBody"]:
        body = send["jsonBody"]
        for old, new in EDITS:
            body = once(body, old, new)
        send["jsonBody"] = body
    return out


def sandbox(bot):
    """For scripts/n8n_sandbox.py --with ...,n8n_whatsapp_voice6: the same edit, on the SANDBOX copy."""
    return voice6(bot)


def patch_sandbox_in_place():
    """The sandbox bot copy as it stands (other modules' edits kept), with this edit; never a live id."""
    wid = W.env().get("SANDBOX_N8N_BOT_ID", "").strip()
    if not wid or wid in LIVE_IDS or wid == WORKFLOW_ID:
        sys.exit("REFUSING: SANDBOX_N8N_BOT_ID is missing or names a live workflow.")
    bot = W.api("GET", "/api/v1/workflows/%s" % wid)
    if MARK in {n["name"]: n for n in bot["nodes"]}["Send"]["parameters"]["jsonBody"]:
        print("Nothing to do: the sandbox bot (%s) already carries voice v6." % wid)
        return
    new = voice6(bot)
    changed = [n["name"] for n, o in zip(new["nodes"], bot["nodes"]) if n != o]
    if changed != CHANGED:
        sys.exit("REFUSING: unexpected nodes would change in the sandbox: %s" % changed)
    W.api("PUT", "/api/v1/workflows/%s" % wid, {"name": bot["name"], "nodes": new["nodes"],
                                                "connections": bot["connections"], "settings": bot.get("settings", {})})
    back = W.api("GET", "/api/v1/workflows/%s" % wid)
    ok = MARK in {n["name"]: n for n in back["nodes"]}["Send"]["parameters"]["jsonBody"]
    print("sandbox  : %s (%s, active=%s): Send %s" % (back["name"], wid, back.get("active"), "as written" if ok else "DIFFERS"))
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
        sys.exit("REFUSING: this reaches live only after the owner approves the sandbox run (29 Nov: sandbox "
                 "first). Test it with --sandbox first.")
    live = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    by = {n["name"]: n for n in live["nodes"]}
    if MARK in by["Send"]["parameters"]["jsonBody"]:
        print("Nothing to do. Live already carries voice v6.")
        return
    new = voice6(live)
    nb = {n["name"]: n for n in new["nodes"]}
    changed = [n["name"] for n in new["nodes"] if n != by[n["name"]]]
    if changed != CHANGED:
        sys.exit("REFUSING: unexpected nodes would change: %s" % changed)
    print("workflow : %s  (%s, active=%s)" % (live["name"], live["id"], live.get("active")))
    print("changed  : Send's voice block v5 -> v6 (%d -> %d characters); prompt, tools and memory unchanged"
          % (len(by["Send"]["parameters"]["jsonBody"]), len(nb["Send"]["parameters"]["jsonBody"])))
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
    print("\nwritten  : %d nodes, active=%s" % (len(back["nodes"]), back.get("active")))
    print("  Send: %s" % ("as written" if bb["Send"]["parameters"] == nb["Send"]["parameters"] else "DIFFERS"))
    print("Re-run without --apply to confirm it reports nothing to do.")


if __name__ == "__main__":
    main()
