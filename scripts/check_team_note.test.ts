// What a phone call tells the team (supabase/functions/debt-tools/teamnote.ts, 14 Dec).
//   node --test scripts/check_team_note.test.ts
//
// Every hand-over of the debt agent pages Collections, with a reason "Hand to a person" words, and so does
// Michael's promise that the team will get back to the tenant when no tool stands behind it. The tenants and
// their words are made up; Michael's line is the one from the Dialer's 14 Dec 11:13 UTC call.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  debtNoteReason, debtNoteText, debtPromise, debtPromiseText, saidTeamKnows,
} from "../supabase/functions/debt-tools/teamnote.ts";

const MICHAEL_1113 = "הבנתי, הדירה שלך, אבל התשלום אמור לעבור לדיירת. אין לי כאן אפשרות לראות למה זה עוד מופיע עליך. אבל מישהו מהצוות יחזור אליך לבדוק ולעדכן.";

// The reasons "Hand to a person" words (its REASON, read from the live workflow on 14 Dec). Any other reason
// is printed as its English code in the note.
const WORDED = new Set(["payment", "billing", "bank_transfer", "move", "contract", "quote", "emergency",
  "caller_request", "other", "out_of_scope", "not_understood", "system_error"]);

test("every reason the debt agent can send reaches the note as one the hand-over words", () => {
  // The debt agent's enum, as vapi_tools.py pushes it (and as live read on 14 Dec).
  const src = readFileSync(new URL("./vapi_tools.py", import.meta.url), "utf8");
  const block = /TRANSFER_REASONS = \[([\s\S]*?)\n\]/.exec(src);
  assert.ok(block, "TRANSFER_REASONS not found in vapi_tools.py");
  const reasons = [...block[1].replace(/#.*$/gm, "").matchAll(/"([a-z_]+)"/g)].map((m) => m[1]);
  assert.ok(reasons.length >= 7, reasons.join(","));
  for (const r of reasons) assert.ok(WORDED.has(debtNoteReason(r)), `${r} -> ${debtNoteReason(r)}`);
});

test("debtNoteReason: a flat that is not theirs is a charge they do not accept; the rest as the hand-over says it", () => {
  assert.equal(debtNoteReason("ownership"), "billing");
  assert.equal(debtNoteReason("dispute"), "billing");
  assert.equal(debtNoteReason("hardship"), "payment");
  assert.equal(debtNoteReason("bank_transfer"), "bank_transfer");
  assert.equal(debtNoteReason("payment"), "payment");
  assert.equal(debtNoteReason("caller_request"), "caller_request");
  assert.equal(debtNoteReason("not_understood"), "not_understood");
  assert.equal(debtNoteReason("language"), "other");
  assert.equal(debtNoteReason("distress"), "other");
  assert.equal(debtNoteReason("anything else"), "other");
});

test("debtNoteText: a bank transfer and another way to pay keep 19 Nov's words exactly", () => {
  // The expression index.ts had until 14 Dec, run beside the new one.
  const before = (reason: string, who: string | null, owed: number) => ((who ? who + ": " : "")
    + (reason === "bank_transfer" ? "לשלם בהעברה בנקאית" : "לשלם בדרך אחרת מכרטיס אשראי (למשל צ'קים או מזומן)")
    + (owed ? ` את ${owed} ש"ח שנשארו לשלם` : "") + ". זה עלה בשיחת גבייה שלנו.");
  for (const reason of ["bank_transfer", "payment"]) {
    for (const who of ["דייר לדוגמה", null]) {
      for (const owed of [2000, 0]) {
        assert.equal(debtNoteText({ reason, who, owed, unit: "2" }), before(reason, who, owed));
      }
    }
  }
});

test("debtNoteText: the other hand-overs say what the tenant wants, from the call", () => {
  assert.equal(debtNoteText({ reason: "ownership", who: "דייר לדוגמה", owed: 1022, unit: "5" }),
    "דייר לדוגמה: אומר שדירה 5 לא שלו, או שלא נמסרה לו, ולכן החוב עליה לא שלו. נשארו לשלם 1022 ש\"ח. זה עלה בשיחת גבייה שלנו.");
  assert.equal(debtNoteText({ reason: "ownership", who: null, owed: 0, unit: "" }),
    "אומר שהדירה לא שלו, או שלא נמסרה לו, ולכן החוב עליה לא שלו. זה עלה בשיחת גבייה שלנו.");
  assert.equal(debtNoteText({ reason: "language", who: "דייר לדוגמה", owed: 450, unit: "3" }),
    "דייר לדוגמה: לא הצלחנו להבין אחד את השני בשפה, אז צריך לחזור אליו בשפה שלו. נשארו לשלם 450 ש\"ח. זה עלה בשיחת גבייה שלנו.");
  assert.match(debtNoteText({ reason: "caller_request", who: null, owed: 0, unit: "" }), /^ביקש לדבר עם בן אדם\./);
  assert.match(debtNoteText({ reason: "distress", who: null, owed: 0, unit: "" }), /^נשמע במצוקה בשיחה\./);
  assert.match(debtNoteText({ reason: "not_understood", who: null, owed: 0, unit: "" }), /^הבוט לא הבין מה הוא רוצה\./);
  assert.match(debtNoteText({ reason: "something new", who: null, owed: 0, unit: "" }), /^צריך מישהו מכם\./);
});

test("saidTeamKnows, moved unchanged: a promise, a passing-on and 'the team knows' count; an offer does not", () => {
  assert.equal(saidTeamKnows(MICHAEL_1113), true);
  assert.equal(saidTeamKnows("העברתי את הבקשה שלך לנציג מצוות הגבייה, שייצור איתך קשר עם פרטי החשבון."), true);
  assert.equal(saidTeamKnows("הצוות כבר יודע, והם יטפלו בזה."), true);
  assert.equal(saidTeamKnows("רוצה שאעביר את זה לצוות הגבייה?"), false);
  assert.equal(saidTeamKnows("אשמח אם תמסור לו שהתקשרנו מהומי'ז, ושנשמח שיחזור אלינו."), false);
  assert.equal(saidTeamKnows("שלחתי לך עכשיו את הלינק לתשלום בוואטסאפ."), false);
});

// The 11:13 UTC call's shape: Michael promised, no tool ran, the tenant hung up.
const CALL_1113 = [
  { role: "system", message: "prompt" },
  { role: "bot", message: "היי, טוב. צהריים טובים. מדבר מיכאל מהצוות של הומיז. מה נשמע?" },
  { role: "user", message: "אני בעבודה, משהו דחוף?" },
  { role: "bot", message: "תודה. בקצרה, על הדירה נשאר לשלם ועד בית לנובמבר ודצמבר." },
  { role: "user", message: "ביקשתי מכם כבר להעביר את זה לשוכרת" },
  { role: "bot", message: MICHAEL_1113 },
];

test("debtPromise: the 11:13 call is caught, with Michael's line and the tenant's words", () => {
  const got = debtPromise(CALL_1113, [], "caller_hung_up");
  assert.ok(got);
  assert.equal(got.promise, MICHAEL_1113);
  assert.equal(got.said, "אני בעבודה, משהו דחוף? / ביקשתי מכם כבר להעביר את זה לשוכרת");
  assert.deepEqual(debtPromise(CALL_1113.map((m) => m.role === "bot" ? { ...m, role: "assistant" } : m), [], ""), got);
});

test("debtPromise: not after a hand-over, a ticket, a standing order or a wrong party", () => {
  assert.equal(debtPromise(CALL_1113, [{ name: "transfer_to_human", arguments: { reason: "ownership" } }], ""), null);
  assert.equal(debtPromise(CALL_1113, [{ name: "notify_team" }], ""), null);
  assert.equal(debtPromise(CALL_1113, [{ name: "open_request" }], ""), null);
  assert.equal(debtPromise(CALL_1113, [{ name: "request_standing_order" },
                                       { name: "log_call_outcome", arguments: '{"outcome":"office_to_contact"}' }], ""), null);
  assert.equal(debtPromise(CALL_1113, [], "transfer:language"), null);
  assert.equal(debtPromise(CALL_1113, [{ name: "log_call_outcome", arguments: { outcome: "wrong_party" } }], ""), null);
  assert.equal(debtPromise(CALL_1113, [{ name: "log_call_outcome", arguments: '{"outcome":"wrong_party"}' }], ""), null);
  // Another outcome, or the link sent, leaves the promise standing.
  assert.ok(debtPromise(CALL_1113, [{ name: "log_call_outcome", arguments: { outcome: "disputed" } },
                                    { name: "send_payment_link" }], "assistant-ended-call"));
});

test("debtPromise: 'the office will contact him', logged alone, is the promise itself and is caught", () => {
  // The agent logged office_to_contact with no standing order three times (the last on 26 Oct); nobody was told.
  const call = CALL_1113.slice(0, 5).concat([{ role: "bot", message: "בסדר, מישהו מהמשרד ייצור איתך קשר בנושא." }]);
  const got = debtPromise(call, [{ name: "log_call_outcome", arguments: '{"outcome":"office_to_contact"}' }], "");
  assert.ok(got);
  assert.equal(got.promise, "בסדר, מישהו מהמשרד ייצור איתך קשר בנושא.");
});

test("debtPromise: no promise, an offer, or the tenant's own words are not caught", () => {
  const noPromise = CALL_1113.slice(0, 5).concat([{ role: "bot", message: "שלחתי לך את הלינק לתשלום בוואטסאפ." }]);
  assert.equal(debtPromise(noPromise, [], "caller_hung_up"), null);
  const offer = CALL_1113.slice(0, 5).concat([{ role: "bot", message: "רוצה שאעביר את זה לצוות הגבייה?" }]);
  assert.equal(debtPromise(offer, [], "caller_hung_up"), null);
  const tenantSaysIt = CALL_1113.slice(0, 5).concat([{ role: "user", message: "שמישהו מהצוות יחזור אליך? לא, אליי" }]);
  assert.equal(debtPromise(tenantSaysIt, [], "caller_hung_up"), null);
  // 16 Nov 11:08 UTC, the one other Dialer call of 30 days the first cut caught: a question, then the tenant hung up.
  const asked = [{ role: "bot", message: "יש לך דקה לדבר על היתרה שפתוחה לך לדירה?" }, { role: "user", message: "לא." },
                 { role: "bot", message: "אין בעיה. מתי יהיה לך נוח שנחזור אליך?" }];
  assert.equal(debtPromise(asked, [], "caller_hung_up"), null);
  assert.equal(debtPromise([{ role: "bot", message: "רוצה שמישהו מהצוות יחזור אליך?" }], [], ""), null);
  assert.equal(debtPromise([], [], ""), null);
  assert.equal(debtPromise(null as any, null as any, null as any), null);
});

test("debtPromise: a promise with a tag, or followed by a question, is still a promise", () => {
  for (const line of ["אני מבין. מישהו מהצוות יחזור אליך, בסדר?",
                      "מישהו מהצוות יחזור אליך לבדוק. יש עוד משהו שאני יכול לעזור?",
                      "הבנתי, נחזור אליך עם תשובה."]) {
    const got = debtPromise([{ role: "user", message: "זה לא שלי" }, { role: "bot", message: line }], [], "caller_hung_up");
    assert.ok(got, line);
    assert.equal(got.promise, line);
  }
});

test("debtPromise: long words are cut, Michael's from the end and the tenant's from the start", () => {
  const long = "א".repeat(400);
  const got = debtPromise([{ role: "user", message: long }, { role: "bot", message: "מישהו מהצוות יחזור אליך. " + long }], [], "");
  assert.ok(got);
  assert.ok(got.promise.length <= 220 && got.promise.endsWith("…") && got.promise.startsWith("מישהו מהצוות"));
  assert.ok(got.said.length <= 170 && got.said.startsWith("…"));
  // The whole note, with a long name and a large amount, is not cut at 500 (index.ts slices it there).
  const text = debtPromiseText({ who: "ש".repeat(30), promise: got.promise, said: got.said, owed: 123456 });
  assert.ok(text.length <= 500, String(text.length));
  assert.ok(text.endsWith('נשארו לשלם 123456 ש"ח.'));
});

test("debtPromiseText: who, Michael's words, theirs, and what is left to pay", () => {
  assert.equal(debtPromiseText({ who: "דייר לדוגמה", promise: "מישהו מהצוות יחזור אליך.", said: "על השוכרת", owed: 1022 }),
    "דייר לדוגמה: בשיחת גבייה שלנו מיכאל אמר לו: מישהו מהצוות יחזור אליך. מה הוא אמר בשיחה: על השוכרת. נשארו לשלם 1022 ש\"ח.");
  assert.equal(debtPromiseText({ who: null, promise: "נחזור אליך", said: "זה לא שלי?", owed: 0 }),
    "בשיחת גבייה שלנו מיכאל אמר לו: נחזור אליך. מה הוא אמר בשיחה: זה לא שלי?");
});

test("index.ts: the debt agent's every hand-over and its promise go through teamnote.ts", () => {
  const index = readFileSync(new URL("../supabase/functions/debt-tools/index.ts", import.meta.url), "utf8")
    .replace(/\r\n/g, "\n");
  assert.ok(!/const SAID_(TOLD|TEAM|KNOWS|PROMISED|OFFER) =/.test(index), "the SAID_ shapes are still in index.ts");
  assert.ok(index.includes('} else if (isDebtAgent(ctx)) {\n      // 14 Dec'), "the debt hand-over is still limited to two reasons");
  assert.ok(index.includes("reason: debtNoteReason(reason),") && index.includes("debtNoteText({ reason, who, owed, unit })"));
  assert.ok(index.includes("const b = await backstopDebtNote(ctx, toolCalls, messages, dispo);"));
  // The Dialer's line is freed before the note is looked for: a slow Chatwoot must not hold the next call.
  const freed = index.indexOf('await db.rpc("dialer_ended"');
  const noted = index.indexOf("const b = await backstopDebtNote(");
  assert.ok(freed > 0 && noted > freed, "the debt backstop runs before dialer_ended");
});
