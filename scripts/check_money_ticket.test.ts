// A ticket about money goes to Collections, in the chat, and never into OXS (supabase/functions/debt-tools/
// teamnote.ts, 23 Dec).
//   node --test scripts/check_money_ticket.test.ts
//
// Homies, 23 Dec: a tenant on a Dialer call asked what a special payment was for, Michael filed it as a complaint,
// it went into OXS, and Collections heard nothing in the chat. The descriptions are the tickets' own where they
// name nobody; the people and the address are made up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { stripTypeScriptTypes } from "node:module";
import {
  isMoneyTicket, moneyNoteReason, moneyNoteText, moneyTold,
} from "../supabase/functions/debt-tools/teamnote.ts";

// 255-1509-26, the Dialer's call of 23 Dec, 07:52 UTC. The debt agent filed it as `complaint`.
const SPECIAL = "מבקש שיחזרו אליו עם פרוטוקול אסיפת הדיירים, פירוט ותמונות של העבודות שנעשו במסגרת שיפוץ הלובי, "
  + "והסבר לגבי התשלומים המיוחדים החוזרים.";
// 255-1453-26, a true complaint from WhatsApp that belongs in OXS.
const CLEANING = "ביום הניקיון התעלמו מהמסדרון שלהם והם נאלצו לנקות בעצמם. מבקשים שזה לא יקרה שוב ומתלוננים על השירות.";

test("isMoneyTicket: the 23 Dec ticket is about money, whatever loose label it was given", () => {
  for (const type of ["complaint", "other", null, undefined, ""]) assert.equal(isMoneyTicket(type, SPECIAL), true, String(type));
});

test("isMoneyTicket: a ticket called payment is one, whatever it says", () => {
  assert.equal(isMoneyTicket("payment", "דייר חדש, רוצה להסדיר"), true);
  assert.equal(isMoneyTicket("payment", ""), true);
});

test("isMoneyTicket: a fault is a fault, also when it mentions money", () => {
  assert.equal(isMoneyTicket("lighting", "בעיית תאורה מתמשכת בחניה. שלחתם חשבונית לתשלום, עבור מה?"), false);
  assert.equal(isMoneyTicket("plumbing", "יש נזילה בבניין שצריך לאתר כדי שנקבל זיכוי, הדיירים קיבלו חיובים מנופחים"), false);
  for (const type of ["electrical", "elevator", "cleaning", "gardening", "pest_control", "locksmith", "fire_safety", "maintenance"]) {
    assert.equal(isMoneyTicket(type, "לא מוכן לשלם את החוב עד שיטפלו בזה"), false, type);
  }
});

test("isMoneyTicket: complaints and other matters with no money in them stay as they are", () => {
  for (const text of [CLEANING, "אזעקה חזקה בכל הקומות שלא מפסיקה כבר יותר מ-20 דקות", "ריח רע באזור הפחים בחניון",
    "למה הפאנל של ועד הבית ננעל לנו?", "השכנים ברחוב מרעישים בלילה, חובה לטפל", "מבקש תשובה חיובית לגבי החניה",
    "אני משלמת על מים פי שלוש, הצינור ליד הפחים נוזל", "ברחובות הנהר השער לא נסגר", ""]) {
    assert.equal(isMoneyTicket("complaint", text), false, text);
    assert.equal(isMoneyTicket("other", text), false, text);
  }
});

test("isMoneyTicket: the ways tenants raise money, filed as a complaint", () => {
  for (const text of ["מבקש לדעת למה נדרש לשלם 1000 שקלים על המעלית", "טוען שכבר שילם את דצמבר", "רוצה חשבונית על נובמבר",
    "מבקש קבלה", "חויב פעמיים במרץ", "לא מסכים עם החיוב", "מבקש דוח כספי של הבניין", "רוצה החזר על החודש שעבר",
    "הקישור לתשלום לא עובד", "רוצה לבטל את הוראת הקבע", "שואל על דמי הניהול", "תקלה בסליקת אשראי",
    "מבקש פרטי חשבון להעברה בנקאית", "אומר שהחוב לא שלו", "שואל מי אחראי על הגבייה"]) {
    assert.equal(isMoneyTicket("complaint", text), true, text);
  }
});

test("moneyNoteReason: a question, a paper or a disagreement is billing; wanting to pay is payment", () => {
  assert.equal(moneyNoteReason(SPECIAL), "billing");
  assert.equal(moneyNoteReason("רוצה חשבונית על נובמבר"), "billing");
  assert.equal(moneyNoteReason("טוען שכבר שילם את דצמבר"), "billing");
  assert.equal(moneyNoteReason("לא מסכים עם החיוב"), "billing");
  assert.equal(moneyNoteReason("דייר חדש, רוצה להסדיר תשלום ועד בית"), "payment");
  assert.equal(moneyNoteReason("מבקש לשלם את החוב בסך 2000 ש\"ח בתשלומים"), "payment");
  assert.equal(moneyNoteReason("הדייר הסכים בשיחה לקבל קישור לתשלום ועד הבית (אוקטובר 2026, 1000 ₪, דירה 30) והקישור לא נשלח"), "payment");
});

test("moneyNoteText: a debt call's note says who, what, what is left to pay, where it came up and the ticket", () => {
  assert.equal(moneyNoteText({ who: "דייר לדוגמה", description: SPECIAL, reference: "255-1509-26", owed: 1000, debtCall: true }),
    "דייר לדוגמה: " + SPECIAL + " נשארו לשלם 1000 ש\"ח. זה עלה בשיחת גבייה שלנו. מספר הפנייה: 255-1509-26.");
});

test("moneyNoteText: from the chat or an incoming call it is the words and the ticket", () => {
  assert.equal(moneyNoteText({ who: null, description: "דייר חדש, רוצה להסדיר תשלום ועד בית", reference: "255-1477-26", owed: 0, debtCall: false }),
    "דייר חדש, רוצה להסדיר תשלום ועד בית. מספר הפנייה: 255-1477-26.");
});

test("moneyNoteText: a long ticket is cut inside the words, so the ticket number always stays", () => {
  const note = moneyNoteText({ who: "דייר לדוגמה", description: "התשלום ".repeat(150), reference: "255-1509-26", owed: 1000, debtCall: true });
  assert.ok(note.length <= 500, String(note.length));
  assert.ok(note.endsWith("זה עלה בשיחת גבייה שלנו. מספר הפנייה: 255-1509-26."), note.slice(-80));
  assert.ok(note.startsWith("דייר לדוגמה: התשלום"));
});

// The chat as Chatwoot gives it. The ticket was opened at 08:00:00 UTC and the check runs 25 seconds later.
const OPENED = Date.parse("2026-12-23T08:00:00Z");
const NOW = OPENED + 25_000;
const chat = (at: string | null, reasons: string, labels: string[]) => ({
  labels, custom_attributes: at ? { handover_at: at, handover_reasons: reasons, handover_reason: reasons.split(",").pop() } : {},
});

test("moneyTold: nobody was told when the chat has no hand-over (6 Dec, 255-1477-26)", () => {
  assert.equal(moneyTold(chat(null, "", []), OPENED, NOW), false);
  assert.equal(moneyTold({}, OPENED, NOW), false);
  assert.equal(moneyTold(null, OPENED, NOW), false);
});

test("moneyTold: the bot's own note, seconds after the ticket, is enough, answered already or not", () => {
  assert.equal(moneyTold(chat("2026-12-23T10:00:07.000+02:00", "payment", ["הועבר-לנציג", "הועבר-לגבייה"]), OPENED, NOW), true);
  assert.equal(moneyTold(chat("2026-12-23T10:00:07.000+02:00", "billing", []), OPENED, NOW), true);
});

test("moneyTold: a money hand-over still waiting from earlier today is enough", () => {
  assert.equal(moneyTold(chat("2026-12-23T07:00:00.000+02:00", "bank_transfer", ["הועבר-לנציג"]), OPENED, NOW), true);
  assert.equal(moneyTold(chat("2026-12-23T07:00:00.000+02:00", "payment,move", ["handover"]), OPENED, NOW), true);
});

test("moneyTold: an answered one from this morning, yesterday's, or one about something else is not", () => {
  assert.equal(moneyTold(chat("2026-12-23T07:00:00.000+02:00", "payment", ["הועבר-לגבייה"]), OPENED, NOW), false);
  assert.equal(moneyTold(chat("2026-12-22T07:00:00.000+02:00", "payment", ["הועבר-לנציג"]), OPENED, NOW), false);
  assert.equal(moneyTold(chat("2026-12-23T10:00:07.000+02:00", "move", ["הועבר-לנציג"]), OPENED, NOW), false);
  assert.equal(moneyTold(chat("not a date", "payment", ["הועבר-לנציג"]), OPENED, NOW), false);
});

// --- index.ts: the function's own pieces, run with stand-ins for what they reach ---------------------------------
const INDEX = readFileSync(new URL("../supabase/functions/debt-tools/index.ts", import.meta.url), "utf8").replace(/\r\n/g, "\n");
/** One top-level function of index.ts, runnable, with everything it reaches handed in. */
function piece(name: string, reach: Record<string, unknown>): any {
  const m = new RegExp(`^(?:async )?function ${name}\\([\\s\\S]*?\\n}\\n`, "m").exec(INDEX);
  assert.ok(m, `${name} not found in index.ts`);
  return new Function(...Object.keys(reach), `${stripTypeScriptTypes(m[0], { mode: "strip" })}\nreturn ${name};`)(...Object.values(reach));
}

test("oxsMirrorAllowed: money never goes into OXS, from any channel or reporter; the rest does as before", () => {
  const env: Record<string, string> = {
    OXS_MIRROR_PHONES: "+639000000000", OXS_MIRROR_TYPES: "elevator,plumbing,complaint,other,payment",
  };
  const allowed = piece("oxsMirrorAllowed", { Deno: { env: { get: (k: string) => env[k] } }, TEST_PREFIXES: ["+972599"] });
  for (const via of ["voice", "whatsapp", null]) {
    assert.equal(allowed("+972501234567", "payment", via), false, `payment from ${via}`);
    assert.equal(allowed("+639000000000", "payment", via), false, `payment from ${via}, a number on the list`);
  }
  assert.equal(allowed("+972501234567", "elevator", "voice"), true);
  assert.equal(allowed("+972501234567", "complaint", "whatsapp"), true);
  assert.equal(allowed("+972599000001", "elevator", "voice"), false);
});

const DEBT = { callId: "01a2a1e1", assistantId: "debt", callerPhone: "+972501234567" };
const TICKET = { reference: "255-1509-26", description: SPECIAL, building: "הדוגמה 1, תל אביב - יפו", unit: "7",
  name: "דייר לדוגמה", phone: "+972501234567", owed: 1000 };
/** tellCollections with stand-ins: what was posted, how long it waited, and what the chat or the call already told. */
function teller(o: { told?: boolean; takes?: boolean[] } = {}) {
  const posted: any[] = [], waits: number[] = [], takes = [...(o.takes ?? [])];
  const tell = piece("tellCollections", {
    isProbeCall: (id: string) => String(id).startsWith("probe-"), TEST_PREFIXES: ["+972599", "+9725000000"],
    channel: (c: any) => (String(c.callId).startsWith("wa:") ? "whatsapp" : "voice"),
    isDebtAgent: (c: any) => c.assistantId === "debt", isIntake: (c: any) => c.assistantId === "intake",
    pause: async (ms: number) => { waits.push(ms); }, MONEY_NOTE_WAIT_MS: 25_000,
    collectionsTold: async () => !!o.told, voiceIdentity: (id: string) => `voice:call:${id}`,
    voiceLabel: async (b: string, u: string) => (b && u ? `${b} דירה ${u}` : ""), moneyNoteReason, moneyNoteText,
    voiceNote: async (n: any) => { posted.push(n); return takes.length ? takes.shift() : true; },
    console: { log() {}, error() {} },
  });
  return { tell, posted, waits };
}

test("tellCollections: a debt call's money ticket pages Collections at once, with what is left to pay", async () => {
  const t = teller({ told: true });
  await t.tell(DEBT, TICKET);
  assert.deepEqual(t.waits, []);
  assert.equal(t.posted.length, 1);
  const n = t.posted[0];
  assert.deepEqual([n.reason, n.department, n.source, n.phone, n.unit, n.call_id, n.name, n.channel],
    ["billing", "collections", "tool", "+972501234567", "7", "01a2a1e1", "דייר לדוגמה", undefined]);
  assert.equal(n.label, "הדוגמה 1, תל אביב - יפו דירה 7");
  assert.ok(n.description.endsWith("נשארו לשלם 1000 ש\"ח. זה עלה בשיחת גבייה שלנו. מספר הפנייה: 255-1509-26."), n.description);
});

test("tellCollections: on WhatsApp it waits for the bot's own note and tells Collections only when there is none", async () => {
  const chat = { callId: "wa:972501234567", callerPhone: "+972501234567" };
  const nobody = teller({ told: false });
  await nobody.tell(chat, { ...TICKET, owed: 0 });
  assert.deepEqual(nobody.waits, [25_000]);
  assert.equal(nobody.posted.length, 1);
  assert.equal(nobody.posted[0].channel, "whatsapp");
  assert.ok(!nobody.posted[0].description.includes("שיחת גבייה"));
  const done = teller({ told: true });
  await done.tell(chat, TICKET);
  assert.equal(done.posted.length, 0);
});

test("tellCollections: the incoming agent has the same time to tell the team itself", async () => {
  const intake = { callId: "01a3", assistantId: "intake", callerPhone: "+972501234567" };
  const nobody = teller({ told: false });
  await nobody.tell(intake, { ...TICKET, owed: 0 });
  assert.deepEqual([nobody.waits, nobody.posted.length, nobody.posted[0].channel], [[25_000], 1, undefined]);
  const done = teller({ told: true });
  await done.tell(intake, TICKET);
  assert.equal(done.posted.length, 0);
});

test("tellCollections: the unsent payment link says its own reason", async () => {
  const t = teller();
  await t.tell(DEBT, { ...TICKET, reason: "payment", owed: 0 });
  assert.equal(t.posted[0].reason, "payment");
});

test("tellCollections: a note that was not taken is tried once more", async () => {
  const second = teller({ takes: [false, true] });
  await second.tell(DEBT, TICKET);
  assert.deepEqual([second.posted.length, second.waits], [2, [25_000]]);
  const never = teller({ takes: [false, false, false] });
  await never.tell(DEBT, TICKET);
  assert.equal(never.posted.length, 2);
});

test("tellCollections: a probe, a test number or a call by no agent of ours pages nobody", async () => {
  for (const [ctx, phone] of [[{ ...DEBT, callId: "probe-1-2" }, "+972501234567"], [DEBT, "+972599000001"],
    [{ callId: "01a4", callerPhone: "+972501234567" }, "+972501234567"]] as const) {
    const t = teller();
    await t.tell(ctx, { ...TICKET, phone });
    assert.equal(t.posted.length, 0, JSON.stringify(ctx));
  }
});

test("voiceNote: a WhatsApp ticket's note goes into that chat or nowhere, never into the Voice inbox", async () => {
  const sent: any[] = [];
  const note = (wa: number | null) => piece("voiceNote", {
    Deno: { env: { get: () => "set" } }, whatsappChatFor: async () => wa, console: { warn() {}, error() {} },
    fetch: async (_url: string, o: any) => { sent.push(JSON.parse(o.body)); return { ok: true }; },
    AbortController, setTimeout, clearTimeout,
  });
  const base = { call_id: "wa:1", phone: "+972501234567", label: "", description: "x", name: "דייר לדוגמה" };
  assert.equal(await note(null)({ ...base, channel: "whatsapp" }), false);
  assert.equal(sent.length, 0);
  assert.equal(await note(77)({ ...base, channel: "whatsapp" }), true);
  assert.deepEqual([sent[0].wa_conv_id, sent[0].channel, sent[0].name], [77, "whatsapp", undefined]);
  // A phone call without a chat still goes to the Voice inbox, as before.
  assert.equal(await note(null)(base), true);
  assert.deepEqual([sent[1].wa_conv_id, sent[1].channel], [undefined, undefined]);
});

test("index.ts: open_request files a money ticket as payment and tells Collections; an unsent link does too", () => {
  const body = (name: string) => {
    const at = INDEX.indexOf(`\n  async ${name}(args, ctx) {`);
    assert.ok(at > 0, name);
    return INDEX.slice(at, INDEX.indexOf("\n  },\n", at));
  };
  const open = body("open_request"), link = body("send_payment_link");
  assert.ok(open.includes('const type = isMoneyTicket(args?.type, args?.description) ? "payment" : args?.type ?? "other";'));
  assert.ok(open.includes('if (type === "payment") tell(data.reference);'), "a new money ticket tells nobody");
  assert.ok(open.includes('if (iid && type !== "payment") {'), "a money ticket could finish an emergency's stub");
  assert.ok(!link.includes("oxsMirror("), "the unsent link still goes into OXS");
  assert.ok(link.includes("if (!sent) background(tellCollections(ctx, {"), "the unsent link tells nobody");
});
