// 3 Dec: the minute ticker's hand-over rules (scripts/n8n_handover_rules.js), run the way the two
// Code nodes run them. Chat #135: the 09:00 sweep read the bot's own replies as a person's answer
// (Chatwoot clears waiting_since on them too), marked every after-hours hand-over served and paged
// nobody. These cases keep that from coming back.
//   node --test scripts/check_handover_sweep.test.ts
// Made-up conversations only: no names, no real numbers.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// A Windows checkout has CRLF line endings; the checks below read lines, so they read LF.
const read = (file: string) => readFileSync(new URL(file, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const RULES = read("./n8n_handover_rules.js");
const SCRIPT = read("./n8n_handback_escalate.py");
const SUBWORKFLOW = read("./n8n_handover.py");

const R = new Function(`${RULES}
return { israelClock, inOfficeHours, isOpenHandover, stampMs, isWhatsapp, reachedResident, personAnswered,
         waitingDecision, worthReading, conversationsIn, handoversToCheck, waitingActions, neverPaged };`)();

// The one line each Code node adds after the rules, read out of the script that deploys them.
const callLine = (name: string) => {
  const m = SCRIPT.match(new RegExp(`^${name} = "(.*)"$`, "m"));
  assert.ok(m, `${name} not found in n8n_handback_escalate.py`);
  return m[1];
};
const PICK_CALL = callLine("PICK_CALL");
const WAITING_CALL = callLine("WAITING_CALL");

// Run a node's code as deployed (rules + its line) with n8n's $input and $, at a chosen moment.
function runNode(call: string, input: unknown[], nodes: Record<string, unknown[]>, nowMs: number) {
  class FakeDate extends Date {
    constructor(...args: unknown[]) {
      if (args.length) super(...(args as [number])); else super(nowMs);
    }
    static now() { return nowMs; }
  }
  const $input = { all: () => input };
  const $ = (name: string) => {
    if (!(name in nodes)) throw new Error(`no node ${name}`);
    return { all: () => nodes[name] };
  };
  return new Function("$input", "$", "Date", `${RULES}\n\n${call}`)($input, $, FakeDate);
}

// Israel time. December is +02:00 and July +03:00 (summer time ends the last Sunday of October).
const at = (iso: string) => Date.parse(iso);
const sec = (iso: string) => Math.floor(at(iso) / 1000);

// Chat #135's shape, made up: handed over to Collections at 20:15 on a Wednesday (out of hours),
// and the bot went on answering the tenant. Nobody from the team wrote to the tenant.
const WED_EVENING = "2026-12-02T20:15:00.000+02:00";
const HANDOVER = {
  id: 135, status: "open", inbox_id: 1,
  labels: ["after-hours", "handover", "handover-collections"],
  custom_attributes: {
    handover_at: WED_EVENING, handover_paged_at: "", handover_reason: "payment",
    handover_department: "collections", handover_escalation: 0,
  },
  last_activity_at: sec("2026-12-02T20:16:30+02:00"),
  waiting_since: 0, // what Chatwoot showed after the bot's reply; the rules must not care
  meta: { sender: { phone_number: "TEST-PHONE" } },
};
const msg = (type: number, senderType: string | null, iso: string, extra: object = {}) => ({
  conversation_id: 135, message_type: type, private: false, status: "sent", created_at: sec(iso),
  sender: senderType ? { type: senderType } : null, ...extra,
});
const BOT_ONLY = [
  msg(0, "contact", "2026-12-02T20:14:10+02:00"),
  msg(1, "agent_bot", "2026-12-02T20:15:20+02:00"),
  msg(0, "contact", "2026-12-02T20:16:00+02:00"),
  msg(1, "agent_bot", "2026-12-02T20:16:30+02:00"),
];
const THU_0900 = at("2026-12-03T09:00:40+02:00");

test("office hours: Sunday to Thursday, 09:00 to 17:00 Israel time, winter and summer", () => {
  assert.equal(R.inOfficeHours(at("2026-12-06T09:00:00+02:00")), true); // Sunday 09:00
  assert.equal(R.inOfficeHours(at("2026-12-06T08:59:59+02:00")), false);
  assert.equal(R.inOfficeHours(at("2026-12-03T16:59:59+02:00")), true); // Thursday
  assert.equal(R.inOfficeHours(at("2026-12-03T17:00:00+02:00")), false);
  assert.equal(R.inOfficeHours(at("2026-12-04T10:00:00+02:00")), false); // Friday
  assert.equal(R.inOfficeHours(at("2026-12-05T10:00:00+02:00")), false); // Saturday
  assert.equal(R.inOfficeHours(at("2026-07-05T09:00:00+03:00")), true); // Sunday in summer
  assert.equal(R.inOfficeHours(at("2026-07-05T08:59:00+03:00")), false);
  assert.equal(R.inOfficeHours(at("2026-07-05T06:30:00Z")), true); // 09:30 summer time
  assert.equal(R.inOfficeHours(at("2026-12-06T06:30:00Z")), false); // 08:30 winter time
  assert.deepEqual(R.israelClock(at("2026-12-06T22:00:00Z")), { day: "Mon", hour: 0, minute: 0 });
});

test("office hours: the same line as the sub-workflow's, so a change to one fails here until both match", () => {
  assert.ok(SUBWORKFLOW.includes("const inHours = [7, 1, 2, 3, 4].includes(now.weekday) && now.hour >= 9 && now.hour < 17;"),
    "the sub-workflow's office hours changed: change n8n_handover_rules.js to match, then this line");
  assert.ok(RULES.includes("['Sun', 'Mon', 'Tue', 'Wed', 'Thu'].includes(t.day) && t.hour >= 9 && t.hour < 17"));
});

test("personAnswered: only a person's public reply after the hand-over counts", () => {
  const since = at(WED_EVENING);
  assert.equal(R.personAnswered(BOT_ONLY, since), false, "the bot's replies are not an answer");
  assert.equal(R.personAnswered([msg(1, "user", "2026-12-02T21:00:00+02:00")], since), true);
  assert.equal(R.personAnswered([msg(1, "user", "2026-12-02T21:00:00+02:00", { private: true })], since), false,
    "a private note is not an answer");
  assert.equal(R.personAnswered([msg(1, "user", "2026-12-02T20:00:00+02:00")], since), false,
    "a reply from before the hand-over is not an answer to it");
  assert.equal(R.personAnswered([msg(1, "user", "2026-12-02T21:00:00+02:00", { status: "failed" })], since), false,
    "a reply WhatsApp refused never reached the tenant");
  assert.equal(R.personAnswered([msg(2, "user", "2026-12-02T21:00:00+02:00")], since), false, "activity");
  assert.equal(R.personAnswered([msg(0, "contact", "2026-12-02T21:00:00+02:00")], since), false, "the tenant");
  assert.equal(R.personAnswered([msg(1, null, "2026-12-02T21:00:00+02:00")], since), false, "no sender");
  assert.equal(R.personAnswered([msg(1, "user", "2026-12-02T21:00:00+02:00")], NaN), false,
    "no hand-over start: nothing counts, so it stays loud");
  assert.equal(R.personAnswered(null, since), false);
});

test("chat #135: the 09:00 sweep pages an after-hours hand-over the bot kept answering", () => {
  assert.deepEqual(R.waitingDecision(HANDOVER, BOT_ONLY, THU_0900), { mode: "page", waiting_minutes: null });
});

test("out of hours nobody is paged, and nothing else happens either", () => {
  assert.equal(R.waitingDecision(HANDOVER, BOT_ONLY, at("2026-12-02T20:30:00+02:00")), null);
  assert.equal(R.waitingDecision(HANDOVER, BOT_ONLY, at("2026-12-04T11:00:00+02:00")), null); // Friday
  assert.equal(R.waitingDecision(HANDOVER, BOT_ONLY, at("2026-12-06T08:59:00+02:00")), null); // Sunday early
  assert.deepEqual(R.waitingDecision(HANDOVER, BOT_ONLY, at("2026-12-06T09:00:10+02:00")),
    { mode: "page", waiting_minutes: null }, "a Thursday-night hand-over is paged on Sunday at 09:00");
});

test("a person's reply ends the hand-over at any hour, and nobody is paged", () => {
  const answered = [...BOT_ONLY, msg(1, "user", "2026-12-02T22:05:00+02:00")];
  assert.deepEqual(R.waitingDecision(HANDOVER, answered, at("2026-12-02T22:06:00+02:00")),
    { mode: "served", waiting_minutes: null });
  assert.deepEqual(R.waitingDecision(HANDOVER, answered, THU_0900), { mode: "served", waiting_minutes: null });
});

test("in office hours: paged once, then left to the team unless it is an emergency", () => {
  const paged = { ...HANDOVER, custom_attributes: { ...HANDOVER.custom_attributes, handover_paged_at: "2026-12-03T09:00:41+02:00" } };
  assert.equal(R.waitingDecision(paged, BOT_ONLY, at("2026-12-03T11:00:00+02:00")), null);
});

test("emergencies climb the ladder: 10 minutes, then 15 more, then stop", () => {
  const em = (level: number, pagedIso: string) => ({ ...HANDOVER, custom_attributes: {
    ...HANDOVER.custom_attributes, handover_reason: "emergency", handover_paged_at: pagedIso, handover_escalation: level } });
  const now = at("2026-12-03T10:00:00+02:00");
  assert.equal(R.waitingDecision(em(0, "2026-12-03T09:51:00+02:00"), BOT_ONLY, now), null);
  assert.deepEqual(R.waitingDecision(em(0, "2026-12-03T09:50:00+02:00"), BOT_ONLY, now), { mode: "escalate1", waiting_minutes: 10 });
  assert.equal(R.waitingDecision(em(1, "2026-12-03T09:46:00+02:00"), BOT_ONLY, now), null);
  assert.deepEqual(R.waitingDecision(em(1, "2026-12-03T09:45:00+02:00"), BOT_ONLY, now), { mode: "escalate2", waiting_minutes: 15 });
  assert.equal(R.waitingDecision(em(2, "2026-12-03T09:00:00+02:00"), BOT_ONLY, now), null);
  assert.equal(R.waitingDecision(em(0, "2026-12-03T09:50:00+02:00"), BOT_ONLY, at("2026-12-03T18:00:00+02:00")), null,
    "out of hours the ladder waits");
});

test("only an open conversation with the handover label is a hand-over", () => {
  assert.equal(R.waitingDecision({ ...HANDOVER, status: "resolved" }, BOT_ONLY, THU_0900), null);
  assert.equal(R.waitingDecision({ ...HANDOVER, labels: ["after-hours"] }, BOT_ONLY, THU_0900), null);
  assert.equal(R.waitingDecision({ ...HANDOVER, labels: undefined }, BOT_ONLY, THU_0900), null);
});

test("no hand-over stamp: a person's reply cannot be placed after it, so it is paged (loud)", () => {
  const bare = { ...HANDOVER, custom_attributes: {} };
  const answered = [msg(1, "user", "2026-12-02T22:05:00+02:00")];
  assert.deepEqual(R.waitingDecision(bare, answered, THU_0900), { mode: "page", waiting_minutes: null });
});

test("waiting_since never decides anything", () => {
  const set = { ...HANDOVER, waiting_since: sec("2026-12-02T20:16:00+02:00") };
  assert.deepEqual(R.waitingDecision(set, BOT_ONLY, THU_0900), R.waitingDecision(HANDOVER, BOT_ONLY, THU_0900));
  const code = (RULES + "\n" + PICK_CALL + "\n" + WAITING_CALL).split("\n").map((l) => l.replace(/\/\/.*$/, "")).join("\n");
  assert.equal(/waiting_since/.test(code), false, "the rules read waiting_since again");
  assert.ok(SCRIPT.includes(`"  if (labels.includes('handover')) continue;")`),
    "row 1 must leave every labelled hand-over to the sweep");
});

test("worthReading: never-paged ones and the ladder in office hours, anything active in the last 30 minutes", () => {
  const quiet = { ...HANDOVER, last_activity_at: sec("2026-12-02T20:16:30+02:00") };
  assert.equal(R.worthReading(quiet, THU_0900), true, "never paged, office hours");
  assert.equal(R.worthReading(quiet, at("2026-12-02T23:00:00+02:00")), false, "never paged, night, quiet");
  assert.equal(R.worthReading(quiet, at("2026-12-02T20:40:00+02:00")), true, "night, but active 24 minutes ago");
  const paged = { ...quiet, custom_attributes: { ...quiet.custom_attributes, handover_paged_at: "2026-12-03T09:00:41+02:00" } };
  assert.equal(R.worthReading(paged, at("2026-12-03T12:00:00+02:00")), false, "paged, quiet");
  assert.equal(R.worthReading({ ...paged, last_activity_at: sec("2026-12-03T11:40:00+02:00") }, at("2026-12-03T12:00:00+02:00")), true);
  const ladder = { ...paged, custom_attributes: { ...paged.custom_attributes, handover_reason: "emergency" } };
  assert.equal(R.worthReading(ladder, at("2026-12-03T12:00:00+02:00")), true);
  assert.equal(R.worthReading({ ...ladder, custom_attributes: { ...ladder.custom_attributes, handover_escalation: 2 } },
    at("2026-12-03T12:00:00+02:00")), false);
  assert.equal(R.worthReading({ ...quiet, status: "resolved" }, THU_0900), false);
});

test("neverPaged (the health watch): unpaged 10 minutes into office hours, and only then", () => {
  assert.equal(R.neverPaged(HANDOVER, at("2026-12-03T09:05:00+02:00")), false, "the sweep still has time");
  assert.equal(R.neverPaged(HANDOVER, at("2026-12-03T09:10:00+02:00")), true);
  assert.equal(R.neverPaged(HANDOVER, at("2026-12-02T23:00:00+02:00")), false, "out of hours");
  assert.equal(R.neverPaged(HANDOVER, at("2026-12-04T10:00:00+02:00")), false, "Friday");
  const fresh = { ...HANDOVER, custom_attributes: { ...HANDOVER.custom_attributes, handover_at: "2026-12-03T11:55:00+02:00" } };
  assert.equal(R.neverPaged(fresh, at("2026-12-03T12:00:00+02:00")), false, "5 minutes old");
  assert.equal(R.neverPaged(fresh, at("2026-12-03T12:05:00+02:00")), true, "10 minutes old");
  const paged = { ...HANDOVER, custom_attributes: { ...HANDOVER.custom_attributes, handover_paged_at: "2026-12-03T09:00:41+02:00" } };
  assert.equal(R.neverPaged(paged, at("2026-12-03T12:00:00+02:00")), false);
  assert.equal(R.neverPaged({ ...HANDOVER, status: "resolved" }, at("2026-12-03T12:00:00+02:00")), false);
});

// Two pages from "Fetch waiting handovers": #135 (above), #136 answered by a person at night, and
// #140 paged in office hours and quiet. #136 shows up on both pages; it is read once.
const ANSWERED = { ...HANDOVER, id: 136, last_activity_at: sec("2026-12-03T08:45:00+02:00"),
  meta: { sender: { phone_number: "TEST-PHONE-2" } } };
const QUIET_PAGED = { ...HANDOVER, id: 140, last_activity_at: sec("2026-12-02T12:00:00+02:00"),
  custom_attributes: { ...HANDOVER.custom_attributes, handover_paged_at: "2026-12-02T11:00:00+02:00" } };
const PAGES = [
  { json: { data: { meta: { all_count: 26 }, payload: [ANSWERED, HANDOVER] } } },
  { json: { data: { meta: { all_count: 26 }, payload: [ANSWERED, QUIET_PAGED] } } },
];

test("node 'Handovers to check', as deployed: one item per hand-over worth reading, each once", () => {
  const out = runNode(PICK_CALL, PAGES, {}, THU_0900);
  assert.deepEqual(out, [{ json: { conv_id: 136 } }, { json: { conv_id: 135 } }]);
  assert.deepEqual(runNode(PICK_CALL, [{ json: { data: { payload: [] } } }], {}, THU_0900), []);
});

test("node 'Waiting for a person?', as deployed: chat #135 is paged at 09:00, the answered one served", () => {
  const reads = [
    { json: { payload: [...BOT_ONLY.map((m) => ({ ...m, conversation_id: 136 })),
                        { ...msg(1, "user", "2026-12-03T08:44:00+02:00"), conversation_id: 136 }] } },
    { json: { error: { message: "timeout" } } }, // a read that failed is left for the next minute
    { json: { payload: BOT_ONLY } },
  ];
  const out = runNode(WAITING_CALL, reads, { "Fetch waiting handovers": PAGES }, THU_0900);
  assert.deepEqual(out, [
    { json: { conv_id: 136, mode: "served", phone: "TEST-PHONE-2", waiting_minutes: null } },
    { json: { conv_id: 135, mode: "page", phone: "TEST-PHONE", waiting_minutes: null } },
  ]);
  assert.deepEqual(runNode(WAITING_CALL, reads, { "Fetch waiting handovers": PAGES }, at("2026-12-03T08:50:00+02:00")),
    [{ json: { conv_id: 136, mode: "served", phone: "TEST-PHONE-2", waiting_minutes: null } }],
    "before 09:00 only the answered one moves");
});

// 14 Dec (receipts v1), chats 223 and 224, made up: a Dialer hand-over to Collections on a Monday afternoon,
// in a WhatsApp chat the tenant never wrote in. A person sent a template a minute later; WhatsApp accepted it
// ("sent") and never delivered it. The sweep read that as an answer and closed the hand-over, labels and all.
const MON_1620 = "2026-12-14T16:20:35.000+02:00";
const WA_HANDOVER = {
  id: 223, status: "open", inbox_id: 1, labels: ["הועבר-לנציג", "הועבר-לגבייה"],
  custom_attributes: { handover_at: MON_1620, handover_paged_at: MON_1620, handover_reason: "other",
                       handover_department: "collections", handover_escalation: 0 },
  last_activity_at: sec("2026-12-14T16:21:32+02:00"),
  meta: { channel: "Channel::Whatsapp", sender: { phone_number: "TEST-PHONE-3" } },
};
const waMsg = (status: string, iso = "2026-12-14T16:21:32+02:00", extra: object = {}) =>
  ({ ...msg(1, "user", iso, { status, ...extra }), conversation_id: 223 });
const NOTE_ONLY = [
  { ...msg(2, null, "2026-12-14T16:20:33+02:00"), conversation_id: 223 },                     // reopened
  { ...msg(1, "agent_bot", "2026-12-14T16:20:35+02:00", { private: true }), conversation_id: 223 }, // the note
];
const MON_1625 = at("2026-12-14T16:25:40+02:00");

test("receipts v1: on WhatsApp a person's message counts once WhatsApp delivered it, not when it accepted it", () => {
  const since = at(MON_1620);
  assert.equal(R.isWhatsapp(WA_HANDOVER), true);
  assert.equal(R.isWhatsapp(HANDOVER), false, "no channel: the old rule");
  assert.equal(R.personAnswered([waMsg("sent")], since, WA_HANDOVER), false, "accepted is not delivered");
  assert.equal(R.personAnswered([waMsg("delivered")], since, WA_HANDOVER), true);
  assert.equal(R.personAnswered([waMsg("read")], since, WA_HANDOVER), true);
  assert.equal(R.personAnswered([waMsg("failed")], since, WA_HANDOVER), false);
  assert.equal(R.personAnswered([waMsg(undefined as unknown as string)], since, WA_HANDOVER), false, "no status");
  assert.equal(R.personAnswered([waMsg("read", "2026-12-14T16:19:00+02:00")], since, WA_HANDOVER), false,
    "delivered, but before the hand-over");
  assert.equal(R.personAnswered([waMsg("read", "2026-12-14T16:22:00+02:00", { private: true })], since, WA_HANDOVER),
    false, "a private note is never delivered to anyone");
  assert.equal(R.personAnswered([{ ...waMsg("read"), sender: { type: "agent_bot" } }], since, WA_HANDOVER), false,
    "the bot's delivered reply is still not a person's");
  assert.equal(R.personAnswered([waMsg("sent"), waMsg("delivered", "2026-12-14T16:30:00+02:00")], since, WA_HANDOVER),
    true, "one delivered message is enough");
});

test("receipts v1: the Voice inbox reports no receipts, so there a reply not refused still counts", () => {
  const voice = { ...WA_HANDOVER, inbox_id: 3, meta: { channel: "Channel::Api", sender: { phone_number: "TEST-PHONE-4" } } };
  assert.equal(R.personAnswered([waMsg("sent")], at(MON_1620), voice), true);
  assert.equal(R.personAnswered([waMsg("failed")], at(MON_1620), voice), false);
});

test("chats 223 and 224: an undelivered template leaves the hand-over open; the receipt then closes it", () => {
  const sentOnly = [...NOTE_ONLY, waMsg("sent")];
  assert.equal(R.waitingDecision(WA_HANDOVER, sentOnly, MON_1625), null,
    "paged at 16:20, not an emergency, nobody reached: nothing to do, and the labels stay");
  assert.equal(R.waitingDecision(WA_HANDOVER, sentOnly, at("2026-12-14T22:00:00+02:00")), null, "nor at night");
  const unpaged = { ...WA_HANDOVER, custom_attributes: { ...WA_HANDOVER.custom_attributes, handover_paged_at: "" } };
  assert.deepEqual(R.waitingDecision(unpaged, sentOnly, MON_1625), { mode: "page", waiting_minutes: null },
    "never paged: the team is paged, the template notwithstanding");
  assert.deepEqual(R.waitingDecision(WA_HANDOVER, [...NOTE_ONLY, waMsg("delivered")], MON_1625),
    { mode: "served", waiting_minutes: null });
});

test("node 'Waiting for a person?', as deployed: today's tick, 211's read reply served, 224's sent template not", () => {
  const read211 = { ...WA_HANDOVER, id: 211, labels: ["הועבר-לנציג", "הועבר-לגבייה", "בוט-כבוי"],
    meta: { ...WA_HANDOVER.meta, sender: { phone_number: "TEST-PHONE-5" } } };
  const sent224 = { ...WA_HANDOVER, id: 224, meta: { ...WA_HANDOVER.meta, sender: { phone_number: "TEST-PHONE-6" } } };
  const pages = [{ json: { data: { meta: { all_count: 2 }, payload: [read211, sent224] } } }];
  const reads = [
    { json: { payload: [{ ...waMsg("read", "2026-12-14T16:22:14+02:00"), conversation_id: 211 }] } },
    { json: { payload: [{ ...waMsg("sent", "2026-12-14T16:21:42+02:00"), conversation_id: 224 }] } },
  ];
  assert.deepEqual(runNode(WAITING_CALL, reads, { "Fetch waiting handovers": pages }, at("2026-12-14T16:22:40+02:00")),
    [{ json: { conv_id: 211, mode: "served", phone: "TEST-PHONE-5", waiting_minutes: null } }]);
});
