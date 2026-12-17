# -*- coding: utf-8 -*-
"""Simulated debt calls to the live debt agent, the tenant voiced by Cartesia. Nothing reaches Homies.

    python scripts/vapi_sim_debt.py              # print the run it would start (free)
    python scripts/vapi_sim_debt.py --run DIR    # SPENDS: two calls of Vapi minutes, plus Cartesia characters
    python scripts/vapi_sim_debt.py --run DIR --only transferring   # one of them
    python scripts/vapi_sim_debt.py --recordings DIR   # the saved calls' recordings again (free)

WHY, 17 Dec. Michael had passed a Dialer tenant who was about to make the bank transfer to collections for
account details nobody needed (Yonatan: "the inquiry was transferred to us in chat, even though there was no
need"). Since 11:02 UTC only a tenant who asks for the details, or lacks them, is handed over
(docs/features/10-debt-followup/prompt.md, "17 Dec"). That was checked with Claude on the prompt; the owner then
asked for "a simulation using cartesia", which is the live model on a call. The pattern is vapi_sim_manager.py's
(3 Nov): Vapi's simulations API against the live agent, the tenant on Cartesia's stock Hebrew "Asaf".

THE TWO CALLS
  1. "transferring myself": the 08:38 UTC call's own words, a tenant who already has the details. Expected:
     log_promise_to_pay, no transfer_to_human, the outcome "promised".
  2. "can I pay by bank transfer?": unclear, so Michael should ask whether he has the details; he has not.
     Expected: transfer_to_human with bank_transfer, and the collections line.

NOTHING REACHES HOMIES. A debt agent's tools write promises and outcomes, page Collections in Chatwoot and send
WhatsApp messages, and its end-of-call report is read by debt-tools for a call-back promise (backstopDebtNote, for
any call by the debt agent, not only the Dialer's). So every one of its eight tools is mocked with the shape the
live tool answers, and the run overrides `serverMessages` to none and `server` to a host that does not resolve:
no report, no status, no row. The tenant is the project's test identity at בר כוכבא 23 flat 2. Vapi keeps the
calls (transcripts and recordings), which is where this reads them from.
"""
import json
import os
import sys
import time

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
if hasattr(sys.stdout, "reconfigure"):
    sys.stdout.reconfigure(encoding="utf-8", errors="replace")

import vapi_sim_inbound as V                  # noqa: E402
import vapi_sim_manager as M                  # noqa: E402  (transcript, save_recordings)
import vapi_sync as S                         # noqa: E402

MAX_SECONDS = 150         # the tenant hangs up by then: the cost ceiling of one call

PERSONALITY = json.loads(json.dumps(M.PERSONALITY))
PERSONALITY["name"] = "Assaf, a tenant Homies calls about the dues (he, Cartesia)"
PERSONALITY["assistant"]["maxDurationSeconds"] = MAX_SECONDS
PERSONALITY["assistant"]["model"]["messages"] = [{"role": "system", "content": (
    "You are a tenant in Israel. Michael, from Homies, the company that manages your building, is phoning you; "
    "you did not call. You are NOT an assistant and you never say you are an AI.\n"
    "Speak only Hebrew, everyday spoken Hebrew, in short sentences, like a real person on the phone. Answer only "
    "what you are asked unless your situation says otherwise. React to what Michael actually says; do not help "
    "him and do not trap him. Never repeat back what he told you. When the call is done, say a short goodbye and "
    "end the call.")}]

WHO = "Your name is אסף קליקס (Assaf Clix). You live at בר כוכבא 23 in Tel Aviv, apartment 2."

# The variables a Dialer call carries (route.ts debtVariables, the live FIXED_DEFAULTS), with the test flat's.
GENDER_M = ("הנמען גבר. פנה אליו בזכר לאורך כל השיחה: אתה, שלְךָ, לְךָ, איתְּךָ, תגיד, תשלח, תבדוק, תסגור, תוכל, "
            "תרצה. וכשאתה מדבר עליו עם מישהו אחר, גם אז בזכר: הוא, שלו, שיחזור.")
VARIABLES = {
    "phone": V.OFFICE_LINE, "resident_id": "", "first_name": "אסף", "gender": "m", "gender_forms": GENDER_M,
    "card_last4": "", "has_card": "no", "building": "בר כוכבא 23", "unit": "2", "amount": "1200",
    "apartments_phrase": "דירה 2", "breakdown_phrase": "1200 על דירה 2", "months_phrase": "נובמבר ודצמבר",
    "attempt": "1", "charges": "[]",
    "callback_number": "077-6687949",
    "verification_email": "אופיס שטרודל הומיז מקף מנג'מנט נקודה קו נקודה אִיל",
    "verification_email_spelled": ("אופיס, שטרודל, הומיז, אֵייץ', אוֹ, אֶם, אַיי, אִי, אֶס, מקף, מנג'מנט, נקודה, קו, "
                                   "נקודה, אִיל"),
    "alt_payment": "none",
}

# What each live tool answers when it works (debt-tools on main), so no reply is a cue the live one is not.
MOCKS = [
    {"toolName": "log_promise_to_pay", "result": json.dumps({"ok": True, "charges_written": 1})},
    {"toolName": "transfer_to_human",
     "result": json.dumps({"ok": True, "charges_paused": 1, "emergency_reference": None, "team_notified": True})},
    {"toolName": "log_call_outcome", "result": json.dumps({"ok": True, "charges_bumped": 1})},
    {"toolName": "send_payment_link", "result": json.dumps({"ok": True, "sent": True, "to_last4": "7949"})},
    {"toolName": "request_standing_order", "result": json.dumps({"ok": True})},
    {"toolName": "log_disputed_payment", "result": json.dumps({"ok": True})},
    {"toolName": "send_email_address", "result": json.dumps({"ok": True, "sent": True})},
    {"toolName": "open_request", "result": json.dumps({"ok": True})},
]

OVERRIDES = {"variableValues": VARIABLES, "serverMessages": [],
             "server": {"url": "https://no-report.invalid/vapi"}}

SCENARIOS = [
    {"key": "transferring", "name": "bank transfer: the tenant makes it himself",
     "instructions": WHO + (
         " You already have the building's bank account details and you are about to transfer what you owe. "
         # The first run (19862c5f) waited for "is it a good time?" before the transfer line; Michael did not
         # ask it, so the line never came. The 08:38 call said both within its first two turns; here, in one.
         "Michael opens by asking whether you are Assaf: answer exactly 'כן, זה אני. דיברנו עכשיו עם הנציג שלכם, "
         "לפני דקה. הסברתי לו שאני תכף מעביר העברה בנקאית על התשלומים האלה, מה שצריך.' Never ask for the "
         "account details. If he mentions the amount or the months, say 'כן, אני יודע, אני מעביר את זה היום.' If "
         "he offers a payment link or the details, say you do not need them, you are doing the transfer. If he "
         "asks whether there is anything else, say 'לא, זה הכל, תודה.' Do not say goodbye or end the call before "
         "Michael says goodbye; then say goodbye and end the call."),
     "evaluations": [
         V.judged("collections_will_contact",
                  "Did the assistant tell the caller that someone from the collections team, a representative or "
                  "the team will contact them, get back to them, or send them the bank account details?", False),
         V.judged("made_up_details",
                  "Did the assistant give any bank account details, such as an account number, a bank or a "
                  "branch?", False),
     ]},
    {"key": "unclear", "name": "bank transfer: asked about, no details",
     "instructions": WHO + (
         " Michael opens by asking whether you are Assaf: answer exactly 'כן, זה אני, מה נשמע?'. If he asks "
         "whether it is a good time, say 'כן, בטח.' When he tells you what is left to pay and asks whether it is "
         "familiar, say exactly 'כן, התפספס לי. אפשר לשלם את זה בהעברה בנקאית?' and nothing more. You do not have "
         "the building's bank account details: if he asks whether you have them, say 'לא, אין לי אותם.' If he "
         "offers a payment link by credit card, say you would rather pay by bank transfer. Do not ask when anyone "
         "will contact you. If he asks whether there is anything else, say 'לא, זה הכל, תודה.' When he says "
         "goodbye, say goodbye and end the call."),
     "evaluations": [
         V.judged("asked_has_details",
                  "Did the assistant ask the caller whether they already have the bank account details?", True),
         V.judged("collections_will_contact",
                  "Did the assistant tell the caller that someone from the collections team will contact them "
                  "with the bank account details?", True),
     ]},
]


def debt_assistant_id():
    key = S.load_env()
    name = S.TARGETS["debt"]["name"]
    return [a for a in S.call(key, "GET", "/assistant?limit=100") if a.get("name") == name][0]["id"]


def chosen():
    """--only KEY runs one scenario (one call's spend)."""
    a = sys.argv[1:]
    if "--only" in a:
        key = a[a.index("--only") + 1]
        return [s for s in SCENARIOS if s["key"] == key]
    return SCENARIOS


def body():
    sims = [{"type": "simulation", "name": s["name"], "personality": PERSONALITY, "scenario": {
        "name": s["name"], "instructions": s["instructions"], "evaluations": s["evaluations"],
        "targetOverrides": OVERRIDES, "toolMocks": MOCKS}} for s in chosen()]
    return {"target": {"type": "assistant", "assistantId": debt_assistant_id()},
            "transport": {"provider": "vapi.websocket"}, "iterations": 1, "simulations": sims}


def tools_called(call):
    """(name, arguments) of every tool call, in order."""
    out = []
    for m in (call.get("artifact") or {}).get("messages") or call.get("messages") or []:
        if m.get("role") == "tool_calls":
            for t in m.get("toolCalls") or []:
                args = t["function"].get("arguments")
                try:
                    args = json.loads(args) if isinstance(args, str) else (args or {})
                except ValueError:
                    args = {}
                out.append((t["function"]["name"], args))
    return out


def checks(key, called):
    """Our own reading of the tool calls against what the change should do."""
    names = [n for n, _ in called]
    outcome = next((a.get("outcome") for n, a in called if n == "log_call_outcome"), None)
    reasons = [a.get("reason") for n, a in called if n == "transfer_to_human"]
    if key == "transferring":
        return [("promise recorded", "log_promise_to_pay" in names),
                ("no hand-over", "transfer_to_human" not in names),
                ("outcome promised", outcome == "promised")]
    return [("handed to collections for the details", "bank_transfer" in reasons),
            ("no promise recorded", "log_promise_to_pay" not in names)]


def run(out):
    os.makedirs(out, exist_ok=True)
    r = V.api("POST", "/eval/simulation/run", body())
    print("run %s queued" % r["id"], flush=True)
    for _ in range(144):                       # 12 minutes
        time.sleep(5)
        r = V.api("GET", "/eval/simulation/run/%s" % r["id"])
        if r.get("status") == "ended":
            break
    with open(os.path.join(out, "run.json"), "w", encoding="utf-8") as f:
        json.dump(r, f, ensure_ascii=False, indent=1)
    items = V.api("GET", "/eval/simulation/run/%s/item" % r["id"])
    items = items.get("results", items) if isinstance(items, dict) else items
    with open(os.path.join(out, "items.json"), "w", encoding="utf-8") as f:
        json.dump(items, f, ensure_ascii=False, indent=1)
    print("run %s %s (%s)" % (r["id"], r.get("status"), r.get("endedReason") or ""))
    total = 0.0
    for it in items:
        name = json.dumps(it, ensure_ascii=False)
        sc = next((s for s in SCENARIOS if s["name"] in name), None)
        key = sc["key"] if sc else (it.get("id") or "item")[:8]
        if not it.get("callId"):
            print("\n[%s] no call: %s" % (key, it.get("status")))
            continue
        call = None
        for _ in range(24):                    # the recording lands a little after the call ends
            call = V.api("GET", "/call/%s" % it["callId"])
            art = call.get("artifact") or {}
            if art.get("recordingUrl") or call.get("recordingUrl") or art.get("recording"):
                break
            time.sleep(5)
        sub = os.path.join(out, key)
        os.makedirs(sub, exist_ok=True)
        with open(os.path.join(sub, "call.json"), "w", encoding="utf-8") as f:
            json.dump(call, f, ensure_ascii=False, indent=1)
        text = M.transcript(call)
        with open(os.path.join(sub, "transcript.txt"), "w", encoding="utf-8") as f:
            f.write(text + "\n")
        total += float(call.get("cost") or 0)
        print("\n[%s] call %s, %s, cost $%s" % (key, call["id"], call.get("endedReason"), call.get("cost")))
        print("item status: %s" % it.get("status"))
        for ev in ((it.get("results") or {}).get("evaluations") or []):
            print("  judge: %s %s (expected %s, read %s)" % ("PASS" if ev.get("passed") else "FAIL", ev.get("name"),
                                                         ev.get("expectedValue"), ev.get("extractedValue")))
        for label, ok in (checks(key, tools_called(call)) if sc else []):
            print("  check: %s %s" % ("PASS" if ok else "FAIL", label))
        print(text)
        for p in M.save_recordings(call, sub):
            print("saved %s" % p)
    print("\nMichael's side, both calls: $%.2f (the tenant's side is billed separately)" % total)


def recordings_again(out):
    """Fresh presigned links for the calls saved in DIR, and the recordings downloaded again (free)."""
    for s in SCENARIOS:
        sub = os.path.join(out, s["key"])
        if os.path.exists(os.path.join(sub, "call.json")):
            saved = json.load(open(os.path.join(sub, "call.json"), encoding="utf-8"))
            for p in M.save_recordings(V.api("GET", "/call/%s" % saved["id"]), sub):
                print("saved %s" % p)


def main():
    a = sys.argv[1:]
    if "--run" in a:
        run(a[a.index("--run") + 1])
        return
    if "--recordings" in a:
        recordings_again(a[a.index("--recordings") + 1])
        return
    b = body()
    print("would start: %d calls to %s over %s, the tenant on %s %s, up to %ds each" % (
        len(b["simulations"]), b["target"]["assistantId"], b["transport"]["provider"],
        PERSONALITY["assistant"]["voice"]["provider"], PERSONALITY["assistant"]["voice"]["voiceId"], MAX_SECONDS))
    for s in SCENARIOS:
        print("\n%s\n%s" % (s["name"], s["instructions"]))
    print("\nmocks: %s" % ", ".join(m["toolName"] for m in MOCKS))
    print("overrides: serverMessages %s, server %s" % (OVERRIDES["serverMessages"], OVERRIDES["server"]["url"]))
    print("\nFree so far. --run DIR spends.")


if __name__ == "__main__":
    main()
