# -*- coding: utf-8 -*-
"""A person's reply turns the bot off, not a name on the chat (14 Dec 2026, reply takeover v1).

    python scripts/n8n_whatsapp_reply_takeover.py                  # dry run against live: what would change, where
    python scripts/n8n_whatsapp_reply_takeover.py --dump F         # dry run, plus the would-be live bot in F
    python scripts/n8n_whatsapp_reply_takeover.py --sandbox        # patch the SANDBOX bot and hand-over copies in place
    python scripts/n8n_whatsapp_reply_takeover.py --prove          # end to end on the sandbox, no model call
    python scripts/n8n_whatsapp_reply_takeover.py --apply --owner-approved   # live: four workflows, then the backfill
    python scripts/n8n_whatsapp_reply_takeover.py --restore        # put the four live snapshots back

WHY. 14 Dec, the owner: "can we make when its assigned to a person the bot can still answer until the person
starts to reply". It came with the tag fix (scripts/n8n_service_tag_email.py: a tag gives a chat nobody holds to
the person tagged). Until now a person ON the chat was the takeover: Sort's switch went quiet the moment a chat was
assigned to anyone, so a chat given to Eden by a tag, or to anyone by hand, went silent before she had said a word.

WHAT CHANGES, the same rule in every place that read "a person holds it" as "the bot is off":
  1. The WhatsApp bot ("Homies — WhatsApp bot"):
     - Sort's switch reads the bot-off label and the resolved status only (botStaysQuiet), not who holds the chat.
     - A person's typed public reply still assigns them (claimFor, template release v1) and now also puts the
       bot-off label (בוט-כבוי) on the chat: Sort hands "A typed reply?" the labels to write (withReplyLabels), and
       "Turn the bot off: a person replied" writes them with the bot's token. A template is no reply and adds none.
       The rule is scripts/n8n_whatsapp_reply_takeover.js, tested by scripts/check_reply_takeover.test.ts.
  2. "Homies — Chatwoot handback" (`Quiet for 15 minutes?`): hands back only chats labelled bot-off. A chat a person
     holds without having replied is already the bot's, so it is left alone and stays under that person's "שלי".
     Handing back is unchanged: unassign, then the label goes.
  3. "Homies — Bot health watch" (`Decide what to tell`): a tenant waiting in a chat a person holds counts as
     waiting on the bot, unless the chat is labelled bot-off, resolved or snoozed.
  4. "Homies — Hand to a person" (`Decide the routing`): a waiting hand-over counts as taken (`human`, so a new one
     is not folded into it) once a person replied (bot-off), not when a name is on the chat. The bot can now hand
     over in a chat a person holds, and the same matter twice must still make one note.
  5. The backfill, at --apply: a chat a person holds whose last public word from our side is that person's typed
     reply gets bot-off, so nobody mid-conversation is talked over at the switch (0 such chats at 10:35 UTC).

EVERY LIVE CHANGE HERE SHIPS THROUGH scripts/check_whatsapp_rules.py (--candidate F --replay before --apply), and
live only on the owner's word (--owner-approved).
"""
import copy
import io
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
import n8n_handover as H  # noqa: E402
from n8n_whatsapp_ionly import WORKFLOW_ID, once, snapshot as bot_snapshot  # noqa: E402
from n8n_sandbox import LIVE_IDS  # noqa: E402

MARK = "reply takeover v1"
JS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "n8n_whatsapp_reply_takeover.js")
SNIPPET = io.open(JS, encoding="utf-8").read().replace("\r\n", "\n").strip()
assert SNIPPET.startswith("// " + MARK)
BOT_OFF_HE = "בוט-כבוי"

HANDBACK_ID, WATCH_ID, HANDOVER_ID = "IVNR5iNn7bQS8JgP", "XHtzbfuDC6X1Rv5L", "oB66atFlWwtkSGgN"
LOCAL = os.path.join(W.ROOT, "local")
SNAP = {WORKFLOW_ID: os.path.join(LOCAL, "n8n-whatsapp-live-before-reply-takeover.json"),
        HANDBACK_ID: os.path.join(LOCAL, "n8n-handback-live-before-reply-takeover.json"),
        WATCH_ID: os.path.join(LOCAL, "n8n-health-watch-live-before-reply-takeover.json"),
        HANDOVER_ID: os.path.join(LOCAL, "n8n-handover-live-before-reply-takeover.json")}

# --- 1. The bot --------------------------------------------------------------------------------------------------
CLAIM_OLD = "{ const claim = claimFor(body); if (claim) return [{ json: claim }]; }"
CLAIM_NEW = SNIPPET + "\n{ const claim = claimFor(body); if (claim) return [{ json: withReplyLabels(claim, body) }]; }"
DOC_OLD = "//   assigned to somebody  - taking a conversation is taking it over\n"
DOC_NEW = ("//   a person's reply      - reply takeover v1 (14 Dec): the reply puts `bot-off` on the chat (above,\n"
           "//                           withReplyLabels); a name on the chat no longer silences the bot\n")
GATE_OLD = "if (humanHasIt || labels.includes('bot-off') || conv.status === 'resolved') {"
GATE_NEW = ("// reply takeover v1 (14 Dec): who holds the chat is not read here any more (humanHasIt above is kept for\n"
            "// the record); a person's reply puts bot-off on it instead.\n"
            "if (botStaysQuiet(conv, labels)) {")
TYPED = "A typed reply?"
LABEL = "Turn the bot off: a person replied"


def bot_edit(wf, bot_cred):
    """The bot (live, or a sandbox copy of it): Sort's three edits and the two nodes after "Human replied?"."""
    out = copy.deepcopy(wf)
    by = {n["name"]: n for n in out["nodes"]}
    sort = by["Sort"]["parameters"]
    if MARK not in sort["jsCode"]:
        code = once(sort["jsCode"], CLAIM_OLD, CLAIM_NEW)
        code = once(code, DOC_OLD, DOC_NEW)
        sort["jsCode"] = once(code, GATE_OLD, GATE_NEW)
    if LABEL not in by:
        assign = by["Assign to the replier"]
        url = assign["parameters"]["url"]
        assert url.endswith("{{ $json.conv_id }}/assignments"), url
        taken = [tuple(n["position"]) for n in out["nodes"] if n["type"] != "n8n-nodes-base.stickyNote"]

        def free(x, y):
            while any(abs(x - px) < 240 and abs(y - py) < 120 for px, py in taken):
                y += 120
            taken.append((x, y))
            return [x, y]

        x0, y0 = assign["position"]
        gate = H.if_node(TYPED, (x0, y0 + 120), "={{ Array.isArray($json.claim_labels) }}", "reply-takeover-typed")
        gate["position"] = free(x0, y0 + 120)
        label = {"id": "reply-takeover-label", "name": LABEL, "type": "n8n-nodes-base.httpRequest",
                 "typeVersion": 4.2, "position": free(x0 + 256, gate["position"][1]),
                 "retryOnFail": True, "maxTries": 3, "waitBetweenTries": 3000,
                 "parameters": {"method": "POST", "url": url[:-len("assignments")] + "labels",
                                "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
                                "sendBody": True, "specifyBody": "json",
                                "jsonBody": "={{ JSON.stringify({ labels: $json.claim_labels }) }}",
                                "options": {"timeout": 15000}},
                 "credentials": bot_cred}
        out["nodes"] += [gate, label]
        main = out["connections"]["Human replied?"]["main"]
        main[0] = list(main[0]) + [{"node": TYPED, "type": "main", "index": 0}]
        out["connections"][TYPED] = {"main": [[{"node": LABEL, "type": "main", "index": 0}], []]}
    return out


# --- 2. The handback ---------------------------------------------------------------------------------------------
HB_DOC_OLD = ("// The bot is off on a conversation that is assigned or labelled bot-off (the\n"
              "// same two signals the WhatsApp workflow's gate reads -- keep them in step).")
HB_DOC_NEW = ("// The bot is off on a conversation labelled bot-off (reply takeover v1, 14 Dec: a\n"
              "// person's reply puts it there; a name on the chat no longer counts). The same\n"
              "// signal the WhatsApp workflow's gate reads -- keep them in step.")
HB_OLD = ("  // A bot-inbox conversation is assigned to the AGENT BOT by Chatwoot itself;\n"
          "  // that is not a handover and must not be \"handed back\" every 15 minutes.\n"
          "  const a = c.meta?.assignee;\n"
          "  const t = c.meta?.assignee_type;\n"
          "  const assignee = a && (t ? t === 'User' : !a.outgoing_url) ? a : null;\n"
          "  const labels = (c.labels ?? []).map(labelKey);\n"
          "  if (!assignee && !labels.includes('bot-off')) continue;   // bot already on")
HB_NEW = ("  // reply takeover v1 (14 Dec): only bot-off means the bot is off. A chat a person holds without having\n"
          "  // replied is the bot's already, so there is nothing to hand back, and it stays under that person's \"שלי\".\n"
          "  const labels = (c.labels ?? []).map(labelKey);\n"
          "  if (!labels.includes('bot-off')) continue;   // bot already on")

# --- 3. The health watch -----------------------------------------------------------------------------------------
HW_OLD = ("    const person = !!meta.assignee && (meta.assignee_type || 'User') === 'User';\n"
          "    // 6 Dec: labels carry Hebrew names; labelKey() (the rules, pasted above) reads either name.\n"
          "    const off = person || (c.labels || []).map(labelKey).includes('bot-off') || ['resolved', 'snoozed'].includes(c.status);")
HW_NEW = ("    // 6 Dec: labels carry Hebrew names; labelKey() (the rules, pasted above) reads either name.\n"
          "    // reply takeover v1 (14 Dec): a name on the chat no longer silences the bot, so it is no excuse to wait.\n"
          "    const off = (c.labels || []).map(labelKey).includes('bot-off') || ['resolved', 'snoozed'].includes(c.status);")

# --- 4. The hand-over --------------------------------------------------------------------------------------------
HO_OLD = "const human = !!a && (a.type ? a.type === 'user' : (t ? t === 'User' : !a.outgoing_url));"
HO_NEW = ("// reply takeover v1 (14 Dec): a person has the matter once they REPLIED (Sort puts bot-off on the chat); a\n"
          "// name on the chat does not, since the bot answers there now, and the same matter twice is one note.\n"
          "const human = labels.includes('bot-off');")

NODE_EDITS = {HANDBACK_ID: ("Quiet for 15 minutes?", [(HB_DOC_OLD, HB_DOC_NEW), (HB_OLD, HB_NEW)]),
              WATCH_ID: ("Decide what to tell", [(HW_OLD, HW_NEW)]),
              HANDOVER_ID: ("Decide the routing", [(HO_OLD, HO_NEW)])}


def code_edit(wf, node, edits):
    """A workflow with one Code node's anchors replaced, each exactly once; untouched if already done."""
    out = copy.deepcopy(wf)
    n = {x["name"]: x for x in out["nodes"]}[node]
    code = n["parameters"]["jsCode"]
    if MARK not in code:
        for old, new in edits:
            code = once(code, old, new)
        n["parameters"]["jsCode"] = code
    return out


def body_of(wf):
    return {"name": wf["name"], "nodes": wf["nodes"], "connections": wf["connections"],
            "settings": wf.get("settings", {})}


def node_check(code, label):
    """The edited Code parses: wrapped as n8n wraps it, in an async function, and handed to `node --check`."""
    path = os.path.join(LOCAL, "reply-takeover-check-%s.js" % secrets.token_hex(4))
    os.makedirs(LOCAL, exist_ok=True)
    io.open(path, "w", encoding="utf-8").write("(async function () {\n" + code + "\n});\n")
    try:
        import subprocess
        r = subprocess.run(["node", "--check", path], capture_output=True, text=True)
        if r.returncode:
            sys.exit("%s does not parse:\n%s" % (label, r.stderr[:800]))
    finally:
        os.remove(path)


def plan(live_bot, cred):
    """Every edited workflow, keyed by id, and what changed, for a dry run or a write."""
    out, said = {}, []
    bot = bot_edit(live_bot, cred)
    node_check({n["name"]: n for n in bot["nodes"]}["Sort"]["parameters"]["jsCode"], "Sort")
    out[WORKFLOW_ID] = bot
    said.append("%s: Sort (switch, reply labels), + %r, + %r" % (live_bot["name"], TYPED, LABEL))
    for wid, (node, edits) in NODE_EDITS.items():
        wf = W.api("GET", "/api/v1/workflows/%s" % wid)
        new = code_edit(wf, node, edits)
        node_check({n["name"]: n for n in new["nodes"]}[node]["parameters"]["jsCode"], node)
        out[wid] = new
        said.append("%s: %s" % (wf["name"], node))
    return out, said


def snapshot(wid, wf):
    path = SNAP[wid]
    if wid == WORKFLOW_ID:
        return bot_snapshot(wf, path)
    if os.path.exists(path):
        return False
    os.makedirs(LOCAL, exist_ok=True)
    json.dump(dict(wf, staticData="<stripped: runtime state>"), io.open(path, "w", encoding="utf-8"),
              ensure_ascii=False, indent=1)
    return True


def restore():
    secret = W.env().get("N8N_WEBHOOK_SECRET", "").strip()
    import n8n_whatsapp_nopromise as NP
    for wid, path in SNAP.items():
        if not os.path.exists(path):
            print("no snapshot for %s (%s): left as it is" % (wid, path))
            continue
        text = io.open(path, encoding="utf-8").read()
        if wid == WORKFLOW_ID:
            if not secret:
                sys.exit("N8N_WEBHOOK_SECRET is not in .env; refusing to restore the bot with a placeholder.")
            text = text.replace(NP.PLACEHOLDER, secret)
        W.api("PUT", "/api/v1/workflows/%s" % wid, body_of(json.loads(text)))
        print("restored %s from %s" % (wid, path))


# --- The backfill: nobody mid-conversation is talked over at the switch ---------------------------------------------
def cw_live():
    e = W.env()
    return ("%s/api/v1/accounts/%s" % (e["CHATWOOT_URL"].strip().rstrip("/"), e["CHATWOOT_ACCOUNT_ID"].strip()),
            e["CHATWOOT_API_TOKEN"].strip())


def cw(base, tok, method, path, body=None):
    req = urllib.request.Request(base + path, method=method,
                                 data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
                                 headers={"api_access_token": tok, "Content-Type": "application/json",
                                          "User-Agent": "homies/1.0"})
    raw = urllib.request.urlopen(req, timeout=60).read()
    return json.loads(raw) if raw else None


def person_holds(c):
    m = c.get("meta") or {}
    a = m.get("assignee") or {}
    t = m.get("assignee_type")
    return bool(a) and (a.get("type") == "user" if a.get("type") else (t == "User" if t else not a.get("outgoing_url")))


def mid_conversation(base, tok):
    """Chats a person holds (open, pending, snoozed) whose last public word from our side is a person's typed
    reply: the chats the old switch kept quiet because someone answered. Each with the labels it would get."""
    found = []
    for status in ("open", "pending", "snoozed"):
        page = 1
        while True:
            data = (cw(base, tok, "GET", "/conversations?status=%s&assignee_type=all&page=%d" % (status, page))
                    or {}).get("data") or {}
            convs = data.get("payload") or []
            for c in convs:
                labels = [str(x) for x in (c.get("labels") or [])]
                if not person_holds(c) or BOT_OFF_HE in labels or "bot-off" in labels:
                    continue
                msgs = (cw(base, tok, "GET", "/conversations/%s/messages" % c["id"]) or {}).get("payload") or []
                ours = [m for m in msgs if m.get("message_type") == 1 and not m.get("private")]
                last = max(ours, key=lambda m: m["id"]) if ours else None
                typed = (last is not None and (last.get("sender") or {}).get("type") == "user"
                         and not ((last.get("additional_attributes") or {}).get("template_params") or {}).get("name"))
                if typed:
                    found.append((c["id"], labels + [BOT_OFF_HE]))
            if len(convs) < 25:
                break
            page += 1
    return found


def backfill(apply):
    base, tok = cw_live()
    found = mid_conversation(base, tok)
    print("backfill : %d chat(s) a person holds mid-conversation%s" % (len(found), ": %s" % [f[0] for f in found]
                                                                         if found else ""))
    for cid, labels in found if apply else []:
        cw(base, tok, "POST", "/conversations/%s/labels" % cid, {"labels": labels})
        print("           chat %s: %s added" % (cid, BOT_OFF_HE))


# --- The sandbox ---------------------------------------------------------------------------------------------------
def sandbox_ids():
    e = W.env()
    ids = {"bot": e.get("SANDBOX_N8N_BOT_ID", "").strip(), "handover": e.get("SANDBOX_N8N_HANDOVER_ID", "").strip()}
    for k, v in ids.items():
        if not v or v in LIVE_IDS:
            sys.exit("REFUSING: the sandbox %s id is missing or a live one." % k)
    return ids, {"httpHeaderAuth": {"id": e["SANDBOX_N8N_CRED_BOT"].strip(), "name": "SANDBOX Chatwoot bot"}}


def patch_sandbox():
    ids, cred = sandbox_ids()
    bot = W.api("GET", "/api/v1/workflows/%s" % ids["bot"])
    new = bot_edit(bot, cred)
    node_check({n["name"]: n for n in new["nodes"]}["Sort"]["parameters"]["jsCode"], "Sort (sandbox)")
    W.api("PUT", "/api/v1/workflows/%s" % ids["bot"], body_of(new))
    print("sandbox  : %s patched (%s)" % (bot["name"], ids["bot"]))
    ho = W.api("GET", "/api/v1/workflows/%s" % ids["handover"])
    new = code_edit(ho, "Decide the routing", [(HO_OLD, HO_NEW)])
    W.api("PUT", "/api/v1/workflows/%s" % ids["handover"], body_of(new))
    print("sandbox  : %s patched (%s)" % (ho["name"], ids["handover"]))


def prove():
    """End to end on the sandbox account, no model call: a bare hello is answered by Sort's canned greeting."""
    e = W.env()
    ids, _ = sandbox_ids()
    bot = W.api("GET", "/api/v1/workflows/%s" % ids["bot"])
    if MARK not in {n["name"]: n for n in bot["nodes"]}["Sort"]["parameters"]["jsCode"]:
        sys.exit("The sandbox bot does not carry %r: --sandbox first." % MARK)
    acct = e["SANDBOX_CW_ACCOUNT_ID"].strip()
    if acct == e["CHATWOOT_ACCOUNT_ID"].strip():
        sys.exit("REFUSING: the sandbox account is the live one.")
    root = e["CHATWOOT_URL"].strip().rstrip("/")
    base, tok = "%s/api/v1/accounts/%s" % (root, acct), e["SANDBOX_CW_ADMIN_TOKEN"].strip()
    writer_tok = e["CHATWOOT_API_TOKEN"].strip()          # the owner's login, an administrator of the sandbox too
    seat = int(e["SANDBOX_CW_ADMIN_USER_ID"])
    pub = "%s/public/api/v1/inboxes/%s" % (root, e["SANDBOX_CW_INBOX_IDENTIFIER"].strip())
    stamp = time.strftime("%H%M%S")
    contact = cw(pub, "", "POST", "/contacts", {"identifier": "reply-takeover-" + stamp,
                                                "name": "Reply takeover test %s" % stamp,
                                                "phone_number": "+972502%06d" % secrets.randbelow(1000000)})
    src = contact["source_id"]
    conv = cw(pub, "", "POST", "/contacts/%s/conversations" % src, {})["id"]
    print("sandbox  : chat %d, a made-up tenant" % conv)
    since = time.strftime("%Y-%m-%dT%H:%M:%S", time.gmtime(time.time() - 5))

    def ours():
        msgs = (cw(base, tok, "GET", "/conversations/%d/messages" % conv) or {}).get("payload") or []
        return [m for m in msgs if m.get("message_type") == 1 and not m.get("private")]

    def tenant_says(text, expect_answer):
        before = {m["id"] for m in ours()}
        cw(pub, "", "POST", "/contacts/%s/conversations/%d/messages" % (src, conv), {"content": text})
        new = []
        for _ in range(12 if expect_answer else 8):
            time.sleep(2.5)
            new = [m for m in ours() if m["id"] not in before and (m.get("sender") or {}).get("type") != "user"]
            if new and expect_answer:
                break
        return new

    def state():
        c = cw(base, tok, "GET", "/conversations/%d" % conv)
        m = c.get("meta") or {}
        return (m.get("assignee") or {}).get("id") if person_holds(c) else None, c.get("labels") or []

    good = True

    def verdict(ok, what, said):
        nonlocal good
        good = good and ok
        print("%s %s: %s" % ("PASS" if ok else "FAIL", what, said))

    try:
        cw(base, tok, "POST", "/conversations/%d/assignments" % conv, {"assignee_id": seat})
        holder, labels = state()
        verdict(holder == seat, "the chat given to a person (as a tag or a hand does)", "held by user %s" % holder)
        got = tenant_says("היי", True)
        verdict(bool(got), "held by a person who has not replied: the bot answers",
                "%d reply(ies)%s" % (len(got), (": " + got[0]["content"][:50]) if got else ""))
        cw(base, writer_tok, "POST", "/conversations/%d/messages" % conv,
           {"content": "בדיקה: כאן נציג, אני ממשיך מכאן", "message_type": "outgoing", "private": False})
        for _ in range(12):
            time.sleep(2.5)
            holder, labels = state()
            if BOT_OFF_HE in labels:
                break
        verdict(BOT_OFF_HE in labels, "a person's typed reply puts %s on the chat" % BOT_OFF_HE,
                "labels %s, held by user %s" % (labels, holder))
        got = tenant_says("היי", False)
        verdict(not got, "after the person's reply: the bot stays quiet", "%d reply(ies)" % len(got))
        cw(base, tok, "POST", "/conversations/%d/labels" % conv,
           {"labels": [x for x in labels if x != BOT_OFF_HE]})
        got = tenant_says("היי", True)
        verdict(bool(got), "the label taken off (as the handback does): the bot answers again",
                "%d reply(ies)" % len(got))
        runs = W.api("GET", "/api/v1/executions?workflowId=%s&limit=40&includeData=true" % ids["bot"]).get("data", [])
        mine = [r for r in runs if r.get("startedAt", "") >= since]
        model = [r["id"] for r in mine if "Answer the resident" in
                 (((r.get("data") or {}).get("resultData") or {}).get("runData") or {})]
        failed = [r["id"] for r in mine if r.get("status") not in ("success", "running", "waiting")]
        verdict(not model and not failed, "no model call and no failed run in the sandbox bot's %d runs" % len(mine),
                "model %s, failed %s" % (model, failed))
    finally:
        cw(base, tok, "POST", "/conversations/%d/toggle_status" % conv, {"status": "resolved"})
        print("cleanup  : chat %d resolved" % conv)
    print("\nRESULT: %s" % ("a name on the chat leaves the bot answering, a person's reply turns it off, and the "
                            "label is the switch" if good else "NOT as it should be, see FAIL"))
    if not good:
        raise SystemExit(1)


def main():
    if "--restore" in sys.argv:
        return restore()
    if "--sandbox" in sys.argv:
        return patch_sandbox()
    if "--prove" in sys.argv:
        return prove()
    live_bot = W.api("GET", "/api/v1/workflows/%s" % WORKFLOW_ID)
    edited, said = plan(live_bot, H.BOT_CRED)
    for line in said:
        print("would change : %s" % line)
    if "--dump" in sys.argv:
        path = sys.argv[sys.argv.index("--dump") + 1]
        json.dump(edited[WORKFLOW_ID], io.open(path, "w", encoding="utf-8"), ensure_ascii=False)
        print("dumped the would-be live bot to %s" % path)
    if "--apply" not in sys.argv:
        backfill(False)
        print("Dry run. --apply --owner-approved writes it.")
        return
    if "--owner-approved" not in sys.argv:
        sys.exit("Live only on the owner's word: --apply --owner-approved.")
    for wid, wf in edited.items():
        live = live_bot if wid == WORKFLOW_ID else W.api("GET", "/api/v1/workflows/%s" % wid)
        if snapshot(wid, live):
            print("snapshot : %s" % SNAP[wid])
    for wid, wf in edited.items():
        W.api("PUT", "/api/v1/workflows/%s" % wid, body_of(wf))
        back = W.api("GET", "/api/v1/workflows/%s" % wid)
        codes = " ".join(n["parameters"].get("jsCode", "") for n in back["nodes"])
        print("written  : %s (%s), active=%s, marked=%s" % (back["name"], wid, back.get("active"), MARK in codes))
    backfill(True)


if __name__ == "__main__":
    main()
