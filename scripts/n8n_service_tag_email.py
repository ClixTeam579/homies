# -*- coding: utf-8 -*-
"""Build "Homies — Service email on a tag": a private note in Chatwoot that tags Gila or Yonatan emails the service mailbox,
and (14 Dec) a note that tags a person gives a chat nobody holds to that person.

    python scripts/n8n_service_tag_email.py                     # dry run
    python scripts/n8n_service_tag_email.py --apply             # create, or update in place
    python scripts/n8n_service_tag_email.py --apply --publish   # ...and switch it on
    python scripts/n8n_service_tag_email.py --hook              # Chatwoot account 2 posts each new message to it
    python scripts/n8n_service_tag_email.py --prove             # end to end on a temporary copy and the SANDBOX
                                                                # Chatwoot account: nothing emailed, nothing live touched
    python scripts/n8n_service_tag_email.py --runs [N]          # the live workflow's last N runs: emailed? assigned?
    python scripts/n8n_service_tag_email.py --unhook            # rollback: Chatwoot stops posting to it
    python scripts/n8n_service_tag_email.py --deactivate        # rollback: the workflow is switched off

WHY (13 Dec 2026, Yonatan in the Homies group; the owner: "ok build the service email alert")
"במייל של השירות אשמח שיהיו התראות אם מתייגים את גילה או יונתן, במה שקשור למחלקת השירות בלבד, וזאת על מנת
שלא יתפספס וטיפול אונליין לא ייפול בין הכיסאות." Chatwoot emails a tag only to the person tagged (if they turned
it on), and the service mailbox's login (#24, מחלקת גבייה כללי) sits in שירות וגבייה, so natively it could only
ever get every tag of that whole team, which Yonatan asked not to have (10 Dec). So the tag is read here and the
email is ours.

WHY THE CHAT GOES TO THE PERSON TAGGED (14 Dec 2026, Eden in the Homies group; the owner: "can we fix that")
"אני רואה שיונתן הקצה לי שיחה, בפועל היא מופיעה תחת "לא הוקצתה" ולא תחת שיחות "שלי"." Chat 207: the bot handed it
to the שירות וגבייה team (team assigned, team tagged, no person), and Yonatan tagged Eden. A tag assigns nothing in
Chatwoot, and "שלי" lists only chats assigned to you, so it sat under "לא הוקצתה" until Yonatan assigned it by hand.
Now a private note written by a person that tags someone gives the chat to the first person tagged (never the
writer), when no person holds the chat (the agent bot holding it, as Chatwoot does on a bot inbox, is no person). A
chat a person already holds is never taken, team tags and the bot's own notes assign nothing, and the assignment is
the bot's (the activity reads "...על ידי Homies bot"), which also sends Chatwoot's own "assigned to you" notice.
A chat a person holds is a chat the WhatsApp bot stays quiet in (Sort's gate), exactly as when Yonatan assigns by
hand; "Homies — Chatwoot handback" gives it back after 15 quiet minutes, or, while a hand-over waits (its label),
once a person has answered the tenant.

THE SHAPE
  Chatwoot account webhook, message_created only (one per account; --hook)
  -> "Chatwoot: a new message" (Webhook, basic auth from n8n's credential store, 200 on receipt)
  -> "Read the note" (Edit Fields: is it a private note that tags Gila or Yonatan? the email's subject and text;
                      and does it tag a person on a chat nobody holds?)
  -> "Tags Gila or Yonatan?" (If; anything else ends here)
     -> "Email the service mailbox" (SMTP, Brevo, three tries five seconds apart)
  -> "Tags a person on a chat nobody holds?" (If, the second branch, run after the email's)
     -> "Give the chat to the person tagged" (Chatwoot's assignments API, the bot's token, three tries)
A run that fails goes to "Homies — Bot error alert" (feature 25), which emails ALERT_EMAIL.

WHAT COUNTS
A private note (Chatwoot's tags work in notes only) in account 2 whose text carries `mention://user/25/`
(Yonatan) or `mention://user/26/` (Gila), written by someone other than the person tagged (Chatwoot does not
notify a self-tag either). A team tag does not count: the bot's hand-over notes tag the whole שירות וגבייה team
(`mention://team/4/...`, scripts/n8n_handover.py), and whether those should reach the service email is Homies'
call (asked 13 Dec). TEAM_TAGS below turns them on. An edited note (message_updated) is not posted at all.

THE AUTH
Chatwoot's account webhook posts to a fixed URL with no header of ours, so the password rides in the URL's
userinfo (https://chatwoot:<secret>@host/webhook/...): Chatwoot's HTTP client sends it as Basic auth, and the
Webhook node checks it against the "Homies service tag webhook" credential (httpBasicAuth). No secret sits in any
node, and a wrong one is refused before a run starts. The secret is N8N_SERVICE_TAG_SECRET in .env, never printed.

WHO GETS IT
SERVICE_EMAIL in .env: the service mailbox, the address on the מחלקת גבייה כללי login (#24, the shared collections
and service mailbox; the same address as COLLECTIONS_EMAIL), written into the node at --apply. The sender is the
relay's verified one, the same as Chatwoot's and the standing-order email's.
"""
import base64
import json
import os
import secrets
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import n8n_whatsapp as W  # noqa: E402
import n8n_handover as H  # noqa: E402
from chatwoot_smtp import VALUES as BREVO  # noqa: E402

WF_NAME = "Homies — Service email on a tag"
WEBHOOK_PATH = "homies-service-tag"
HOOK_USER = "chatwoot"
CRED_NAME = "Homies service tag webhook"
ERROR_WF = "Homies — Bot error alert"
HOOK = "Chatwoot: a new message"
READ = "Read the note"
GATE = "Tags Gila or Yonatan?"
MAIL = "Email the service mailbox"
ASSIGN_GATE = "Tags a person on a chat nobody holds?"
ASSIGN = "Give the chat to the person tagged"
CHATWOOT_BASE = H.CHATWOOT.split("/api/", 1)[0]
LIVE_ACCOUNT = 2
# Chatwoot user id -> the name used when the tag's own text has none. Ids from GET /agents (13 Dec).
TARGETS = {"25": "יונתן", "26": "גילה"}
# Team id -> name, for team tags that should email too. Empty until Homies say so (13 Dec); 4 is שירות וגבייה.
TEAM_TAGS = {}

# One expression, in Edit Fields (n8n-code-nodes: data shaping, no Code node). It returns {send: false, why}
# for anything that is not a private note tagging one of TARGETS, else the email's subject and text.
READ_JS = r"""={{ (() => {
  const TARGETS = __TARGETS__;
  const TEAM_TAGS = __TEAMS__;
  const ACCOUNT = __ACCOUNT__;
  const BASE = __BASE__;
  const b = $json.body || {};
  const content = String(b.content || '');
  if (b.event !== 'message_created' || b.private !== true || Number((b.account || {}).id) !== ACCOUNT) {
    return { send: false, why: 'not a private note in account ' + ACCOUNT };
  }
  const writer = b.sender || {};
  const self = writer.type === 'user' ? String(writer.id) : '';
  const tagged = [];
  const seen = {};
  const re = /\[([^\]]*)\]\(mention:\/\/(user|team)\/(\d+)\/[^)]*\)/g;
  let m;
  while ((m = re.exec(content)) !== null) {
    const key = m[2] + m[3];
    const known = m[2] === 'user' ? TARGETS[m[3]] : TEAM_TAGS[m[3]];
    if (!known || seen[key] || (m[2] === 'user' && m[3] === self)) continue;
    seen[key] = true;
    tagged.push(m[1].replace(/^@/, '').trim() || known);
  }
  if (!tagged.length) return { send: false, why: 'no tag of ' + Object.values(TARGETS).join(' or ') };
  const who = tagged.length > 1 ? tagged.slice(0, -1).join(', ') + ' ו' + tagged[tagged.length - 1] : tagged[0];
  const conv = b.conversation || {};
  const contact = (conv.meta || {}).sender || {};
  const name = String(contact.name || '').trim();
  const phone = String(contact.phone_number || '').replace(/^\+972/, '0');
  const chat = [name, phone && phone !== name ? phone : ''].filter(Boolean).join(', ') || ('שיחה ' + conv.id);
  const inbox = String((b.inbox || {}).name || '').trim();
  const note = content.replace(/\[([^\]]*)\]\(mention:\/\/(?:user|team)\/\d+\/[^)]*\)/g, '$1').trim().slice(0, 3000);
  return {
    send: true,
    conversation: conv.id,
    subject: 'תיוג של ' + who + ' בשיחה עם ' + (name || phone || ('שיחה ' + conv.id)),
    text: [
      "תיוג חדש בהערה פנימית בצ'אט של הומי'ז.",
      '',
      'תיוג של: ' + who,
      'מאת: ' + (String(writer.name || '').trim() || 'לא ידוע'),
      'השיחה: ' + chat + (inbox ? ' (' + inbox + ')' : ''),
      '',
      'ההערה:',
      note,
      '',
      "לפתיחת השיחה בצ'אט:",
      BASE + '/app/accounts/' + ACCOUNT + '/conversations/' + conv.id,
      '',
      "המייל נשלח אוטומטית על כל תיוג של " + Object.values(TARGETS).join(' או של ') + " בהערה בצ'אט.",
    ].join('\n'),
  };
})() }}"""


# 14 Dec: the second question about the same note (see WHY THE CHAT GOES TO THE PERSON TAGGED). It returns
# {to: null, why} for anything else, else {to: <user id>, conversation: <display id>}.
ASSIGN_JS = r"""={{ (() => {
  const ACCOUNT = __ACCOUNT__;
  const b = $json.body || {};
  if (b.event !== 'message_created' || b.private !== true || Number((b.account || {}).id) !== ACCOUNT) {
    return { to: null, why: 'not a private note in account ' + ACCOUNT };
  }
  const writer = b.sender || {};
  if (writer.type !== 'user') return { to: null, why: 'not written by a person' };
  const conv = b.conversation || {};
  const meta = conv.meta || {};
  const a = meta.assignee;
  const t = meta.assignee_type || conv.assignee_type;
  // Only a PERSON holds a chat: Chatwoot gives a bot-inbox chat to the agent bot itself. The same three-way test as
  // the hand-over's and the handback's (scripts/n8n_handover.py).
  if (a && (a.type ? a.type === 'user' : (t ? t === 'User' : !a.outgoing_url))) {
    return { to: null, why: 'a person already holds the chat' };
  }
  const re = /\[[^\]]*\]\(mention:\/\/user\/(\d+)\/[^)]*\)/g;
  let m;
  while ((m = re.exec(String(b.content || ''))) !== null) {
    if (m[1] !== String(writer.id)) {
      return { to: Number(m[1]), conversation: conv.id, why: 'a person tagged on a chat nobody holds' };
    }
  }
  return { to: null, why: 'no tag of a person' };
})() }}"""


def assign_expr(account):
    body = ASSIGN_JS.replace("__ACCOUNT__", str(int(account)))
    assert "}}" not in body[:-2], "a '}}' inside the expression would end it early"
    return body


def read_expr(account, targets=None, teams=None):
    body = (READ_JS.replace("__TARGETS__", json.dumps(targets or TARGETS, ensure_ascii=False))
            .replace("__TEAMS__", json.dumps(TEAM_TAGS if teams is None else teams, ensure_ascii=False))
            .replace("__ACCOUNT__", str(int(account)))
            .replace("__BASE__", json.dumps(CHATWOOT_BASE)))
    assert "}}" not in body[:-2], "a '}}' inside the expression would end it early"
    return body


def workflow(to, smtp_id, cred_id, account=LIVE_ACCOUNT, error_wf=None, conversations=None, cw_cred=None):
    conversations = conversations or H.CHATWOOT      # .../accounts/2/conversations/
    cw_cred = cw_cred or H.BOT_CRED                  # the agent bot's token: the activity says "Homies bot"
    nodes = [
        {"id": "svctag-sticky", "name": "Why the service mailbox gets an email",
         "type": "n8n-nodes-base.stickyNote", "typeVersion": 1, "position": [0, -300],
         "parameters": {"width": 960, "height": 260, "color": 4, "content":
             "### Service email on a tag (13 Dec), and the chat to the person tagged (14 Dec)\n"
             "Yonatan: the service email should be told when Gila or Yonatan is tagged, so nothing handled "
             "online falls through. Chatwoot's account webhook posts every new message here (basic auth) and a "
             "private note that tags Gila (user 26) or Yonatan (user 25), by someone else, becomes one email to "
             "SERVICE_EMAIL with the note and the chat's link. Team tags do not count (Homies to say).\n"
             "Eden: a tag sat under 'unassigned', since a tag assigns nothing. So a person's note that tags "
             "someone gives a chat no person holds to the first one tagged (never the writer, never a chat "
             "someone holds). Built by scripts/n8n_service_tag_email.py."}},
        {"id": "svctag-webhook", "name": HOOK, "type": "n8n-nodes-base.webhook",
         "typeVersion": 2, "position": [0, 0], "webhookId": "homies-service-tag-v1",
         "parameters": {"httpMethod": "POST", "path": WEBHOOK_PATH,
                        "authentication": "basicAuth", "responseMode": "onReceived", "options": {}},
         "credentials": {"httpBasicAuth": {"id": cred_id, "name": CRED_NAME}}},
        {"id": "svctag-read", "name": READ, "type": "n8n-nodes-base.set", "typeVersion": 3.4,
         "position": [240, 0],
         "parameters": {"assignments": {"assignments": [
             {"id": "alert", "name": "alert", "type": "object", "value": read_expr(account)},
             {"id": "assign", "name": "assign", "type": "object", "value": assign_expr(account)}]},
             "includeOtherFields": False, "options": {}}},
        H.if_node(GATE, (480, 0), "={{ $json.alert.send === true }}", "svctag-gate"),
        {"id": "svctag-mail", "name": MAIL, "type": "n8n-nodes-base.emailSend",
         "typeVersion": 2.1, "position": [720, 0],
         "retryOnFail": True, "maxTries": 3, "waitBetweenTries": 5000,
         "parameters": {"fromEmail": BREVO["MAILER_SENDER_EMAIL"], "toEmail": to,
                        "subject": "={{ $json.alert.subject }}", "emailFormat": "text",
                        "text": "={{ $json.alert.text }}", "options": {"appendAttribution": False}},
         "credentials": {"smtp": {"id": smtp_id, "name": "Homies Brevo SMTP"}}},
        H.if_node(ASSIGN_GATE, (480, 240), "={{ $json.assign.to != null }}", "svctag-assign-gate"),
        {"id": "svctag-assign", "name": ASSIGN, "type": "n8n-nodes-base.httpRequest",
         "typeVersion": 4.2, "position": [720, 240],
         "retryOnFail": True, "maxTries": 3, "waitBetweenTries": 5000,
         "parameters": {"method": "POST",
                        "url": "=" + conversations + "{{ $json.assign.conversation }}/assignments",
                        "authentication": "genericCredentialType", "genericAuthType": "httpHeaderAuth",
                        "sendBody": True, "specifyBody": "json",
                        "jsonBody": "={{ JSON.stringify({ assignee_id: $json.assign.to }) }}",
                        "options": {"timeout": 15000}},
         "credentials": cw_cred},
    ]
    link = lambda name: [{"node": name, "type": "main", "index": 0}]  # noqa: E731
    settings = {"executionOrder": "v1", "timezone": "Asia/Jerusalem"}
    if error_wf:
        settings["errorWorkflow"] = error_wf
    return {"name": WF_NAME, "nodes": nodes, "settings": settings,
            "connections": {HOOK: {"main": [link(READ)]}, READ: {"main": [link(GATE) + link(ASSIGN_GATE)]},
                            GATE: {"main": [link(MAIL), []]}, ASSIGN_GATE: {"main": [link(ASSIGN), []]}}}


def find(name=WF_NAME):
    for w in W.api("GET", "/api/v1/workflows?limit=250").get("data", []):
        if w["name"] == name:
            return w
    return None


def ensure_cred(e):
    """The webhook's basic-auth login, created once; its password and id live in .env and are never printed."""
    cred = e.get("N8N_SERVICE_TAG_CRED_ID", "").strip()
    if cred:
        return cred
    secret = e.get("N8N_SERVICE_TAG_SECRET", "").strip() or secrets.token_urlsafe(32)
    W.set_env("N8N_SERVICE_TAG_SECRET", secret)
    cred = W.api("POST", "/api/v1/credentials", {"name": CRED_NAME, "type": "httpBasicAuth",
                                                 "data": {"user": HOOK_USER, "password": secret}})["id"]
    W.set_env("N8N_SERVICE_TAG_CRED_ID", cred)
    print("credential: %s created" % CRED_NAME)
    return cred


def hook_url(e, path=WEBHOOK_PATH):
    """The URL Chatwoot posts to, with the login in its userinfo. Never printed whole."""
    u = urllib.parse.urlsplit(e["N8N_BASE_URL"].strip().rstrip("/"))
    return "%s://%s:%s@%s/webhook/%s" % (u.scheme, HOOK_USER, e["N8N_SERVICE_TAG_SECRET"].strip(), u.netloc, path)


def shown(url):
    """A webhook URL as it may be printed: no login."""
    u = urllib.parse.urlsplit(url)
    return "%s://%s%s" % (u.scheme, u.hostname, u.path)


def cw_call(base, token, method, path, body=None):
    req = urllib.request.Request(base + path, method=method,
                                 data=json.dumps(body, ensure_ascii=False).encode() if body is not None else None,
                                 headers={"api_access_token": token, "Content-Type": "application/json",
                                          "User-Agent": "homies/1.0"})
    raw = urllib.request.urlopen(req, timeout=60).read()
    return json.loads(raw) if raw else None


def webhooks(base, token):
    return (cw_call(base, token, "GET", "/webhooks") or {}).get("payload", {}).get("webhooks", [])


def add_webhook(base, token, url, name):
    out = cw_call(base, token, "POST", "/webhooks",
                  {"webhook": {"url": url, "subscriptions": ["message_created"], "name": name}})
    return (out.get("payload") or {}).get("webhook") or out


def live_cw(e):
    return ("%s/api/v1/accounts/%s" % (e["CHATWOOT_URL"].strip().rstrip("/"), e["CHATWOOT_ACCOUNT_ID"].strip()),
            e["CHATWOOT_API_TOKEN"].strip())


def ours(hooks, path=WEBHOOK_PATH):
    return [h for h in hooks if urllib.parse.urlsplit(h.get("url", "")).path == "/webhook/" + path]


def hook(e):
    """Point Chatwoot account 2 at the live workflow: one account webhook, message_created only."""
    live = find()
    if live is None or not live.get("active"):
        sys.exit("%r is not switched on yet: --apply --publish first." % WF_NAME)
    base, tok = live_cw(e)
    url = hook_url(e)
    mine = ours(webhooks(base, tok))
    if mine and any(h.get("url") == url and h.get("subscriptions") == ["message_created"] for h in mine):
        print("Chatwoot  : already posts to %s (webhook %s)" % (shown(url), mine[0]["id"]))
        return
    for h in mine:  # an older one of ours with another login or other events: replaced
        cw_call(base, tok, "DELETE", "/webhooks/%s" % h["id"])
        print("Chatwoot  : removed the older webhook %s" % h["id"])
    made = add_webhook(base, tok, url, "Homies service tag email")
    back = [h for h in webhooks(base, tok) if h.get("id") == made.get("id")]
    print("Chatwoot  : webhook %s -> %s, events %s" % (made.get("id"), shown(url),
                                                       back[0].get("subscriptions") if back else "NOT READ BACK"))


def unhook(e):
    base, tok = live_cw(e)
    mine = ours(webhooks(base, tok))
    for h in mine:
        cw_call(base, tok, "DELETE", "/webhooks/%s" % h["id"])
        print("Chatwoot  : removed webhook %s (%s)" % (h["id"], shown(h.get("url", ""))))
    if not mine:
        print("Chatwoot  : no webhook of ours. Nothing to do.")


def run_view(run):
    """One run, read back: the message id, what "Read the note" decided, and whether the email node ran."""
    ran = (((run.get("data") or {}).get("resultData") or {}).get("runData") or {})

    def out(node):
        r = (ran.get(node) or [{}])[-1]
        return ((((r.get("data") or {}).get("main") or [[]])[0] or [{}])[0] or {}).get("json", {})

    body = out(HOOK).get("body") or {}
    return {"id": run.get("id"), "status": run.get("status"), "msg": body.get("id"), "body": body,
            "alert": out(READ).get("alert") or {}, "mailed": MAIL in ran, "mail": out(MAIL),
            "assign": out(READ).get("assign") or {}, "assigned": ASSIGN in ran, "assigned_to": out(ASSIGN),
            "error": ((((run.get("data") or {}).get("resultData") or {}).get("error") or {}).get("message"))}


def runs(wid, limit=50):
    data = W.api("GET", "/api/v1/executions?workflowId=%s&limit=%d&includeData=true" % (wid, limit)).get("data", [])
    return [run_view(r) for r in data]


def show_runs(e):
    live = find()
    if live is None:
        sys.exit("%r does not exist yet." % WF_NAME)
    n = int(sys.argv[sys.argv.index("--runs") + 1]) if len(sys.argv) > sys.argv.index("--runs") + 1 else 20
    rs = runs(live["id"], n)
    print("%s (%s, on=%s): last %d runs" % (WF_NAME, live["id"], live.get("active"), len(rs)))
    for r in rs:
        a = r["alert"]
        g = r["assign"]
        print("  run %s %-7s message %-8s %s | %s" % (r["id"], r["status"], r["msg"],
              ("EMAILED, chat %s, accepted=%s" % (a.get("conversation"), bool(r["mail"].get("accepted"))))
              if r["mailed"] else ("no email: %s" % (a.get("why") or r["error"] or "-")),
              ("CHAT %s GIVEN to user %s" % (g.get("conversation"), g.get("to"))) if r["assigned"]
              else ("no assignment: %s" % (g.get("why") or "-"))))


def prove(e):
    """End to end on a temporary copy pointed at the SANDBOX Chatwoot account. Nothing is emailed.

    14 Dec: the email's notes go on a chat the writer already holds, so the new branch leaves them alone; then a
    second part writes as the owner's login (user 2, an administrator of the sandbox too) and tags the sandbox's own
    admin seat, so the assignment's notices go to our own seats only, and reads each chat's holder back.

    The copy's email node is a pass-through of the same name and its webhook has a path of its own; a temporary
    account webhook in the sandbox account posts to it; both are deleted at the end. The notes tag users 25 and 26,
    who are not in the sandbox account, so Chatwoot notifies nobody. Then made-up posts straight to the copy for
    what Chatwoot will not produce on demand (a wrong login, an edit, another account, a self-tag)."""
    acct = e["SANDBOX_CW_ACCOUNT_ID"].strip()
    if acct == e["CHATWOOT_ACCOUNT_ID"].strip():
        sys.exit("REFUSING: the sandbox account is the live one.")
    base = "%s/api/v1/accounts/%s" % (e["CHATWOOT_URL"].strip().rstrip("/"), acct)
    tok = e["SANDBOX_CW_ADMIN_TOKEN"].strip()
    inbox = int(e["SANDBOX_CW_INBOX_ID"])
    members = {a["id"] for a in cw_call(base, tok, "GET", "/agents")}
    if {int(k) for k in TARGETS} & members:
        sys.exit("REFUSING: a tagged user is in the sandbox account, so the test would notify them.")
    cred = ensure_cred(e)
    e = W.env()

    path = "homies-service-tag-test-" + secrets.token_hex(6)
    wf = workflow("service@example.invalid", "UNUSED", cred, account=int(acct),
                  conversations="%s/api/v1/accounts/%s/conversations/" % (CHATWOOT_BASE, acct),
                  cw_cred={"httpHeaderAuth": {"id": e["SANDBOX_N8N_CRED_BOT"].strip(), "name": "SANDBOX Chatwoot bot"}})
    for n in wf["nodes"]:
        if n["name"] == MAIL:
            n.clear()
            n.update({"id": "svctag-mail", "name": MAIL, "type": "n8n-nodes-base.noOp", "typeVersion": 1,
                      "position": [720, 0], "parameters": {}})
        elif n["name"] == HOOK:
            n["parameters"]["path"] = path
            n["webhookId"] = str(uuid.uuid4())
    wf["name"] = "Homies — service tag email test (temporary)"
    W.check(wf["nodes"], wf["name"])

    stamp = time.strftime("%H%M%S")
    made = cw_call(base, tok, "POST", "/contacts", {"name": "Service tag test %s" % stamp, "inbox_id": inbox,
                                                    "phone_number": "+972500%06d" % (int(stamp) % 1000000)})["payload"]
    contact = made["contact"]["id"]
    source = ((made.get("contact_inbox") or {}).get("source_id")
              or made["contact"]["contact_inboxes"][0]["source_id"])
    conv = cw_call(base, tok, "POST", "/conversations", {"source_id": source, "inbox_id": inbox,
                                                         "contact_id": contact, "status": "open"})["id"]
    seat = int(e["SANDBOX_CW_ADMIN_USER_ID"])       # the sandbox's own admin seat, who writes the email's notes
    cw_call(base, tok, "POST", "/conversations/%d/assignments" % conv, {"assignee_id": seat})
    print("sandbox  : test contact, chat %d, held by the writer (user %d)" % (conv, seat))
    gila = "[@גילה](mention://user/26/%D7%92%D7%99%D7%9C%D7%94)"
    yonatan = "[@יונתן ניוברג](mention://user/25/%D7%99%D7%95%D7%A0%D7%AA%D7%9F)"
    notes = [  # (what, text, emails?, names the email must carry)
        ("a note tagging Gila", gila + " בדיקה: אפשר לחזור לדייר לגבי הנזילה?", True, ["גילה"]),
        ("a note tagging Yonatan and Gila", yonatan + " " + gila + " בדיקה לשניהם", True, ["יונתן ניוברג", "גילה"]),
        ("a note tagging someone else", "[@אור אלי](mention://user/19/x) בדיקה", False, []),
        ("a note tagging a team", "[@שירות וגבייה](mention://team/999999/service) בדיקה", False, []),
        ("a note with no tag", "בדיקה בלי תיוג", False, []),
    ]
    hid = W.api("POST", "/api/v1/workflows", wf)["id"]
    hook_id = None
    good = True
    chats = [conv]
    try:
        W.api("POST", "/api/v1/workflows/%s/activate" % hid)
        time.sleep(2)
        hook_id = add_webhook(base, tok, hook_url(e, path), "service tag test (temporary)").get("id")
        ids = {}
        for what, text, _, _ in notes:
            ids[what] = cw_call(base, tok, "POST", "/conversations/%d/messages" % conv,
                                {"content": text, "message_type": "outgoing", "private": True})["id"]
        by_msg = {}
        for _ in range(20):
            time.sleep(3)
            by_msg = {r["msg"]: r for r in runs(hid)}
            if all(i in by_msg for i in ids.values()):
                break
        if not by_msg:
            print("FAIL Chatwoot's posts started no run: the login in the URL did not reach n8n")
            good = False
        first = None
        for what, text, mails, names in notes:
            r = by_msg.get(ids[what])
            if r is None:
                ok, said = False, "no run for this note"
            elif not mails:
                ok, said = (not r["mailed"] and r["status"] == "success"), "no email (%s)" % r["alert"].get("why")
            else:
                a = r["alert"]
                link = "%s/app/accounts/%s/conversations/%d" % (CHATWOOT_BASE, acct, conv)
                ok = (r["mailed"] and r["status"] == "success" and a.get("conversation") == conv
                      and all(nm in a.get("subject", "") and nm in a.get("text", "") for nm in names)
                      and link in a.get("text", "") and "mention://" not in a.get("text", "")
                      and "Service tag test" in a.get("subject", ""))
                said = "email: %s" % a.get("subject")
                first = first or r
            good = good and ok
            print("%s %s: %s" % ("PASS" if ok else "FAIL", what, said))
        if first is None:
            raise SystemExit("\nRESULT: NOT as it should be, see FAIL")
        b = first["body"]
        print("payload  : event=%s private=%s account=%s sender.type=%s conversation.id=%s contact name=%s inbox name=%s"
              % (b.get("event"), b.get("private"), (b.get("account") or {}).get("id"), (b.get("sender") or {}).get("type"),
                 (b.get("conversation") or {}).get("id"),
                 bool(((b.get("conversation") or {}).get("meta") or {}).get("sender", {}).get("name")),
                 bool((b.get("inbox") or {}).get("name"))))
        print("\nThe email for the first note, as it would go:\nSubject: %s\n%s\n" % (first["alert"]["subject"],
                                                                                    first["alert"]["text"]))

        # Made-up posts, built from Chatwoot's real one.
        url = "%s/webhook/%s" % (e["N8N_BASE_URL"].strip().rstrip("/"), path)

        def post(body, password=None):
            auth = base64.b64encode(("%s:%s" % (HOOK_USER, password or e["N8N_SERVICE_TAG_SECRET"].strip())).encode())
            req = urllib.request.Request(url, data=json.dumps(body, ensure_ascii=False).encode(), method="POST",
                                         headers={"content-type": "application/json",
                                                  "authorization": "Basic " + auth.decode()})
            try:
                with urllib.request.urlopen(req, timeout=20) as resp:
                    return resp.status
            except urllib.error.HTTPError as err:
                return err.code

        def variant(n, **change):
            v = json.loads(json.dumps(b))
            v["id"] = 990000000 + n
            for k, val in change.items():
                v[k] = val
            return v

        both = by_msg[ids["a note tagging Yonatan and Gila"]]["body"]["content"]
        gila_user = {"id": 26, "name": "גילה", "type": "user"}
        made_up = [  # (what, body, emails?, must name, must not name)
            ("an edited note (message_updated)", variant(1, event="message_updated"), False, [], []),
            ("a public message", variant(2, private=False), False, [], []),
            ("another account", variant(3, account={"id": 999}), False, [], []),
            ("Gila tagging herself", variant(4, sender=gila_user), False, [], []),
            ("Gila tagging Yonatan and herself", variant(5, sender=gila_user, content=both), True,
             ["יונתן ניוברג"], ["וגילה"]),
        ]
        status = post(variant(0), password="wrong-" + secrets.token_hex(4))
        before = {r["msg"] for r in runs(hid)}
        ok = status in (401, 403) and 990000000 not in before
        good = good and ok
        print("%s a wrong login: refused with %s, no run" % ("PASS" if ok else "FAIL", status))
        for what, body, _, _, _ in made_up:
            post(body)
        seen = {}
        for _ in range(10):
            time.sleep(2)
            seen = {r["msg"]: r for r in runs(hid)}
            if all(body["id"] in seen for _, body, _, _, _ in made_up):
                break
        for what, body, mails, must, must_not in made_up:
            r = seen.get(body["id"])
            if r is None:
                ok, said = False, "no run"
            else:
                a = r["alert"]
                ok = (r["status"] == "success" and r["mailed"] == mails
                      and all(nm in a.get("subject", "") for nm in must)
                      and not any(nm in a.get("subject", "") for nm in must_not))
                said = ("email: %s" % a.get("subject")) if r["mailed"] else "no email (%s)" % a.get("why")
            good = good and ok
            print("%s %s: %s" % ("PASS" if ok else "FAIL", what, said))
        quiet = [r for r in seen.values() if r["assigned"]] + [r for r in by_msg.values() if r["assigned"]]
        ok = not quiet
        good = good and ok
        print("%s the email's notes, on a chat someone holds, assigned nothing%s"
              % ("PASS" if ok else "FAIL", "" if ok else ": %s" % [r["msg"] for r in quiet]))

        # 14 Dec, the second branch, on real Chatwoot posts.
        live_tok = e["CHATWOOT_API_TOKEN"].strip()
        writer = cw_call(e["CHATWOOT_URL"].strip().rstrip("/"), live_tok, "GET", "/api/v1/profile")["id"]
        if writer == seat or writer not in members or seat not in members:
            raise SystemExit("REFUSING: the writer and the seat tagged must be two people of the sandbox account")
        team = json.loads(e["SANDBOX_CW_TEAMS"])["service"]

        def new_chat(label):
            made2 = cw_call(base, tok, "POST", "/contacts", {
                "name": "Service tag assign test %s %s" % (label, time.strftime("%H%M%S")), "inbox_id": inbox,
                "phone_number": "+972501%06d" % secrets.randbelow(1000000)})["payload"]
            src2 = ((made2.get("contact_inbox") or {}).get("source_id")
                    or made2["contact"]["contact_inboxes"][0]["source_id"])
            return cw_call(base, tok, "POST", "/conversations", {"source_id": src2, "inbox_id": inbox,
                                                                 "contact_id": made2["contact"]["id"],
                                                                 "status": "open"})["id"]

        def holder(chat):
            """The PERSON holding the chat, or None (Chatwoot gives a bot-inbox chat to the agent bot itself)."""
            meta = (cw_call(base, tok, "GET", "/conversations/%d" % chat) or {}).get("meta") or {}
            a = meta.get("assignee") or {}
            person = a and (a.get("type") == "user" if a.get("type") else meta.get("assignee_type") == "User")
            return a.get("id") if person else None

        chat_a, chat_b = new_chat("A"), new_chat("B")
        chats += [chat_a, chat_b]
        cw_call(base, tok, "POST", "/conversations/%d/assignments" % chat_a, {"team_id": team})
        print("sandbox  : chat %d with a team and no person (chat 207's case), chat %d with neither; writer user %d,"
              " the seat tagged user %d" % (chat_a, chat_b, writer, seat))
        seat_tag = "[@בדיקה](mention://user/%d/x)" % seat
        self_tag = "[@אני](mention://user/%d/x)" % writer
        real = [  # (what, chat, text, given to)
            ("a tag of a person on a chat with a team and no person", chat_a, seat_tag + " בדיקה: השיחה אמורה לעבור אליך",
             seat),
            ("a team tag on a chat nobody holds", chat_b, "[@צוות](mention://team/999999/x) בדיקה", None),
            ("a note with no tag on a chat nobody holds", chat_b, "בדיקה בלי תיוג", None),
            ("a self-tag on a chat nobody holds", chat_b, self_tag + " בדיקה", None),
        ]
        aids = {}
        for what, chat, text, _ in real:
            aids[what] = cw_call(base, live_tok, "POST", "/conversations/%d/messages" % chat,
                                 {"content": text, "message_type": "outgoing", "private": True})["id"]
        got = {}
        for _ in range(20):
            time.sleep(3)
            got = {r["msg"]: r for r in runs(hid)}
            if all(i in got for i in aids.values()):
                break
        for what, chat, text, to in real:
            r = got.get(aids[what])
            if r is None:
                ok, said = False, "no run"
            else:
                now = holder(chat)
                g = r["assign"]
                ok = (r["status"] == "success" and r["assigned"] == (to is not None) and now == to
                      and (to is None or (g.get("to") == to and g.get("conversation") == chat)))
                said = (("given to user %s; Chatwoot now shows user %s" % (g.get("to"), now)) if r["assigned"]
                        else ("nothing assigned (%s); Chatwoot shows %s" % (g.get("why"), now)))
            good = good and ok
            print("%s %s: %s" % ("PASS" if ok else "FAIL", what, said))
        first_a = (got.get(aids[real[0][0]]) or {}).get("body")
        if not first_a:
            raise SystemExit("\nRESULT: NOT as it should be, see FAIL")

        def avariant(n, **change):
            v = json.loads(json.dumps(first_a))
            v["id"] = 990000100 + n
            for k, val in change.items():
                v[k] = val
            return v

        held = json.loads(json.dumps(first_a.get("conversation") or {}))
        held.setdefault("meta", {})["assignee"] = {"id": writer, "name": "x", "type": "user"}
        held["meta"]["assignee_type"] = "User"
        made_up_a = [  # (what, body, given to)
            ("the bot's own note tagging a person", avariant(1, sender={"id": 1, "type": "agent_bot"}), None),
            ("a tag of a person on a chat someone holds", avariant(2, conversation=held), None),
            ("a public message tagging a person", avariant(3, private=False), None),
            ("the writer tags himself, then the seat", avariant(4, content=self_tag + " " + seat_tag), seat),
        ]
        for _, body, _ in made_up_a:
            post(body)
        seen_a = {}
        for _ in range(10):
            time.sleep(2)
            seen_a = {r["msg"]: r for r in runs(hid)}
            if all(body["id"] in seen_a for _, body, _ in made_up_a):
                break
        for what, body, to in made_up_a:
            r = seen_a.get(body["id"])
            if r is None:
                ok, said = False, "no run"
            else:
                g = r["assign"]
                ok = r["status"] == "success" and r["assigned"] == (to is not None) and g.get("to") == to
                said = ("given to user %s" % g.get("to")) if r["assigned"] else "nothing assigned (%s)" % g.get("why")
            good = good and ok
            print("%s %s: %s" % ("PASS" if ok else "FAIL", what, said))
        ok = holder(chat_a) == seat
        good = good and ok
        print("%s chat %d is still the seat's after the second assignment: user %s" % ("PASS" if ok else "FAIL",
                                                                                      chat_a, holder(chat_a)))
    finally:
        if hook_id:
            cw_call(base, tok, "DELETE", "/webhooks/%s" % hook_id)
        W.api("DELETE", "/api/v1/workflows/%s" % hid)
        for c in chats:
            cw_call(base, tok, "POST", "/conversations/%d/toggle_status" % c, {"status": "resolved"})
        print("cleanup  : sandbox webhook and temporary workflow deleted, chats %s resolved" % chats)
    print("\nRESULT: %s" % ("a tag of Gila or Yonatan emails, a person's tag gives a chat nobody holds to the person"
                            " tagged, and nothing else does either" if good
                            else "NOT as it should be, see FAIL"))
    if not good:
        raise SystemExit(1)


def main():
    e = W.env()
    if "--prove" in sys.argv:
        return prove(e)
    if "--runs" in sys.argv:
        return show_runs(e)
    if "--hook" in sys.argv:
        return hook(e)
    if "--unhook" in sys.argv:
        return unhook(e)
    if "--deactivate" in sys.argv:
        live = find()
        if live and live.get("active"):
            W.api("POST", "/api/v1/workflows/%s/deactivate" % live["id"])
        print("%s: switched off" % WF_NAME if live else "%s does not exist." % WF_NAME)
        return
    apply = "--apply" in sys.argv
    to = e.get("SERVICE_EMAIL", "").strip()
    if "@" not in to:
        sys.exit("SERVICE_EMAIL is not in .env: the service mailbox's address.")
    smtp_id = e.get("N8N_BREVO_SMTP_CRED_ID", "").strip()
    if not smtp_id:
        sys.exit("N8N_BREVO_SMTP_CRED_ID is not in .env: run scripts/n8n_standing_order_email.py --apply first.")
    cred = e.get("N8N_SERVICE_TAG_CRED_ID", "").strip() or "PENDING"
    if apply:
        cred = ensure_cred(e)
    elif cred == "PENDING":
        print("credential: would create %r" % CRED_NAME)
    alert = find(ERROR_WF)
    if alert is None:
        print("WARNING  : %r not found, so a failed run alerts nobody" % ERROR_WF)
    wf = workflow(to, smtp_id, cred, error_wf=alert["id"] if alert else None)
    W.check(wf["nodes"], WF_NAME)
    live = find()
    if live is None:
        print("%s: does not exist yet -> would CREATE (%d nodes)" % (WF_NAME, len(wf["nodes"])))
    else:
        have = {n["name"]: n for n in live["nodes"]}
        for n in wf["nodes"]:
            if "webhookId" in have.get(n["name"], {}) and "webhookId" not in n:
                n["webhookId"] = have[n["name"]]["webhookId"]
        same = (H.dumps(live["nodes"]) == H.dumps(wf["nodes"])
                and H.dumps(live["connections"]) == H.dumps(wf["connections"])
                and (live.get("settings") or {}).get("errorWorkflow") == wf["settings"].get("errorWorkflow"))
        print("%s: exists as %s (%d nodes, on=%s) -> %s" % (WF_NAME, live["id"], len(live["nodes"]),
              live.get("active"), "already matches" if same else "would UPDATE"))
        if same:
            if apply and "--publish" in sys.argv:
                H.publish(live["id"])
            return
        for n in wf["nodes"]:
            if n["name"] not in have:
                print("  new     : %s" % n["name"])
            elif H.dumps(have[n["name"]]) != H.dumps(n):
                print("  CHANGED : %s" % n["name"])
    print("errors   : %s" % ("-> %s" % ERROR_WF if alert else "nowhere"))
    if not apply:
        print("Dry run. Re-run with --apply to write it.")
        return
    out = (W.api("POST", "/api/v1/workflows", wf) if live is None
           else W.api("PUT", "/api/v1/workflows/%s" % live["id"], wf))
    back = W.api("GET", "/api/v1/workflows/%s" % out["id"])
    print("written  : %s (%s)" % (back.get("name"), back.get("id")))
    print("verify   : %d nodes, connections %s, error workflow set: %s"
          % (len(back["nodes"]), {k: [c["node"] for br in v["main"] for c in br] for k, v in back["connections"].items()},
             bool((back.get("settings") or {}).get("errorWorkflow"))))
    if "--publish" in sys.argv:
        H.publish(out["id"])


if __name__ == "__main__":
    main()
