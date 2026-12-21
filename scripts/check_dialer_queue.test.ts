// Feature 23: the dashboard dialer's tick rules, in debt-tools (supabase/functions/debt-tools/dialer.ts).
//   node --test scripts/check_dialer_queue.test.ts
//
// The tick keeps its own copies of the dialer test page's rules (calling hours, the external_id,
// reading Tokomni's answer), because the function cannot import the dashboard. These tests hold
// the two side by side, so neither can change alone.
import { test } from "node:test";
import assert from "node:assert/strict";
import * as tick from "../supabase/functions/debt-tools/dialer.ts";
import * as page from "../dashboard/lib/dialer-rules.ts";

test("calling hours: the tick and the dialer test page agree, minute by minute over a week", () => {
  // Winter (UTC+2) from Sunday 1 Nov 2026, and a summer week (UTC+3) from Sunday 12 Jul 2026.
  for (const start of ["2026-11-01T00:00:00Z", "2026-07-12T00:00:00Z"]) {
    const t0 = Date.parse(start);
    for (let m = 0; m < 7 * 24 * 60; m += 7) {
      const at = new Date(t0 + m * 60_000);
      assert.equal(tick.inCallingHours(at), page.inCallingHours(at), at.toISOString());
    }
  }
});

test("calling hours: Sunday to Thursday 09-19, never Friday or Saturday", () => {
  const at = (iso: string) => tick.inCallingHours(new Date(iso));
  assert.equal(at("2026-11-25T06:59:00Z"), false); // Wednesday 08:59
  assert.equal(at("2026-11-25T07:00:00Z"), true);  // 09:00
  assert.equal(at("2026-11-25T16:59:00Z"), true);  // 18:59
  assert.equal(at("2026-11-25T17:00:00Z"), false); // 19:00, no new call after 7 pm (30 Nov 2026)
  assert.equal(at("2026-11-25T18:00:00Z"), false); // 20:00
  assert.equal(at("2026-11-27T07:00:00Z"), false); // Friday 09:00, no calls on Friday (30 Nov 2026)
  assert.equal(at("2026-11-27T10:59:00Z"), false); // Friday 12:59, open before 30 Nov
  assert.equal(at("2026-11-28T09:00:00Z"), false); // Saturday 11:00
});

test("localOf: residents.phone to Omni's local form, nothing else", () => {
  assert.equal(tick.localOf("+972541234567"), "0541234567");
  assert.equal(tick.localOf("+97231234567"), "031234567");
  for (const bad of ["0541234567", "+639171234567", "", "+9725412345678", "+972-54-1234567"]) {
    assert.equal(tick.localOf(bad), null, bad);
  }
  // The round trip with the test page's own helpers.
  assert.equal(page.e164(tick.localOf("+972541234567")!), "+972541234567");
});

test("externalIdFor, leadsAdded, answerText: the same as the dialer test page's", () => {
  const at = new Date("2026-11-25T09:30:05.123Z");
  for (const id of ["0b1f9a52-3c1e-4d2a-9a77-1f2e3d4c5b6a", null]) {
    assert.equal(tick.externalIdFor(id, at), page.externalIdFor(id, at));
  }
  assert.equal(tick.externalIdFor("r", at), "r-20261125T093005");
  const bodies = [
    '{"inserted_count":1}', '{"inserted_count":0,"blacklisted_items":[{"number":"0541234567"}]}',
    '{"failed_items":[{"reason":"campaign not found"}]}', '{"invalid":[{"error":"number"}]}',
    '{"error_msg":"404 Route Not Found"}', "<html><title>500 Internal Server Error</title></html>",
    "", "not json",
  ];
  for (const b of bodies) {
    assert.equal(tick.leadsAdded(b), page.leadsAdded(b), b);
    assert.equal(tick.answerText(b), page.answerText(b), b);
  }
});

test("sendResult: only a lead Tokomni took, or no answer at all, holds the line", () => {
  assert.equal(tick.sendResult(200, '{"inserted_count":1}'), "ringing");
  assert.equal(tick.sendResult(200, "{}"), "ringing"); // says nothing about the count: as the test page
  assert.equal(tick.sendResult(200, '{"inserted_count":0}'), "failed");
  for (const s of [207, 400, 401, 404, 500, 502]) assert.equal(tick.sendResult(s, "{}"), "failed", String(s));
  // No answer (a timeout): on 16 Nov such a lead rang anyway, so it is treated as sent.
  assert.equal(tick.sendResult(0, "TimeoutError"), "ringing");
});

test("lineOf: busy while a call on 208 has not ended, else quiet since the newest end", () => {
  const ended = (endedAt: string) => ({ status: "ended", createdAt: "2026-11-25T08:00:00Z", endedAt });
  assert.deepEqual(tick.lineOf([]), { busy: false, quietSince: new Date(0).toISOString() });
  assert.deepEqual(tick.lineOf(null), { busy: false, quietSince: new Date(0).toISOString() });
  assert.deepEqual(
    tick.lineOf([ended("2026-11-25T08:01:00.000Z"), ended("2026-11-25T08:05:30.000Z")]),
    { busy: false, quietSince: "2026-11-25T08:05:30.000Z" });
  for (const status of ["queued", "ringing", "in-progress", "forwarding"]) {
    assert.equal(tick.lineOf([ended("2026-11-25T08:01:00Z"), { status, createdAt: "2026-11-25T08:06:00Z" }]).busy,
                 true, status);
  }
});

// ---- the page's list (dashboard/lib/dialer-board.ts) ------------------------------------------
import * as list from "../dashboard/lib/dialer-board.ts";

const person = (phone: string, name: string, extra: Record<string, unknown> = {}) =>
  ({ full_name: name, building: "בר כוכבא 23, תל אביב - יפו", phone, do_not_call: false, ...extra });

test("groupOwing: one row per phone, its flats and months, largest first", () => {
  const charges = [
    { resident_id: "a", period: "2026-09-01", amount: "500", attempts: 1, unit: "4", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "a", period: "2026-10-01", amount: 500, attempts: 2, unit: "4", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "a", period: "2026-10-01", amount: 700, attempts: 0, unit: "9", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "b", period: "2026-10-01", amount: 3000, attempts: 0, unit: "2", residents: person("+972542222222", "משה כהן") },
    { resident_id: "c", period: "2026-10-01", amount: 0, attempts: 0, unit: "1", residents: person("+972543333333", "אפס") },
  ];
  const rows = list.groupOwing(charges as any, []);
  assert.deepEqual(rows.map((r) => [r.phone, r.owed]), [["+972542222222", 3000], ["+972541111111", 1700]]);
  const dana = rows[1];
  assert.deepEqual(dana.units, ["4", "9"]);
  assert.deepEqual(dana.months, ["2026-09", "2026-10"]);
  assert.equal(dana.tries, 2);
  assert.equal(dana.callable, true);
  assert.equal(dana.name, "דנה לוי");
});

test("groupOwing (feature 24): a special payment counts in the amount and is named, never as a month", () => {
  const charges = [
    { resident_id: "a", period: "2025-11-01", amount: 400, attempts: 0, unit: "7", kind: "monthly", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "a", period: "2026-10-01", amount: 600, attempts: 1, unit: "7", kind: "monthly", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "a", period: null, amount: 1273, attempts: 0, unit: "7", kind: "special", label: " קרן  חירום ", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "a", period: null, amount: 297, attempts: 0, unit: "7", kind: "special", label: "שיפוץ לובי", residents: person("+972541111111", "דנה לוי") },
    { resident_id: "b", period: null, amount: 5000, attempts: 4, unit: "2", kind: "special", label: "גבייה מיוחדת", residents: person("+972542222222", "משה כהן") },
  ];
  const rows = list.groupOwing(charges as any, []);
  assert.deepEqual(rows.map((r) => [r.phone, r.owed, r.special]), [["+972542222222", 5000, 5000], ["+972541111111", 2570, 1570]]);
  const [moshe, dana] = rows;
  assert.deepEqual(dana.months, ["2025-11", "2026-10"]);
  assert.deepEqual(dana.specials, ["קרן חירום", "שיפוץ לובי"]);
  assert.deepEqual(moshe.months, []);
  assert.equal(moshe.callable, false);
  assert.equal(list.monthRange(dana.months, "en").range, "Nov 2025 – Oct 2026");
});

test("groupOwing: a couple on one phone is one row, under the one who owes more; do-not-call from either", () => {
  const charges = [
    { resident_id: "h", period: "2026-10-01", amount: 200, attempts: 0, unit: "5", residents: person("+972544444444", "יוסי") },
    { resident_id: "w", period: "2026-10-01", amount: 900, attempts: 0, unit: "5", residents: person("+972544444444", "רחל", { do_not_call: true }) },
  ];
  const [row] = list.groupOwing(charges as any, []);
  assert.equal(row.owed, 1100);
  assert.equal(row.name, "רחל");
  assert.equal(row.dnc, true);
  assert.equal(list.blockOf(row, undefined, "2026-11-25"), "dnc");
});

test("groupOwing: who marked a number don't call on the page, and when; nothing once it is taken off (17 Dec, 056)", () => {
  const charges = [
    { resident_id: "a", period: "2026-11-01", amount: 470, attempts: 1, unit: "26",
      residents: person("+972545555555", "א", {
        do_not_call: true, do_not_call_by: "office@example.com", do_not_call_at: "2026-12-17T13:19:09Z" }) },
    { resident_id: "b", period: "2026-11-01", amount: 300, attempts: 0, unit: "3",
      residents: person("+972546666666", "ב", { do_not_call_by: "office@example.com", do_not_call_at: "2026-12-17T13:30:00Z" }) },
  ];
  const [marked, back] = list.groupOwing(charges as any, []);
  assert.equal(marked.dnc, true);
  assert.equal(marked.dncBy, "office@example.com");
  assert.equal(marked.dncAt, "2026-12-17T13:19:09Z");
  assert.equal(list.blockOf(marked, undefined, "2026-12-17"), "dnc");
  assert.equal(back.dnc, false);
  assert.equal(back.dncBy, null);
  assert.equal(list.blockOf(back, undefined, "2026-12-17"), null);
});

test("groupOwing: renter or owner in OXS, each once per number, none when OXS gave none (the owner, 13 Dec)", () => {
  const charges = [
    { resident_id: "r", period: "2026-10-01", amount: 300, attempts: 0, unit: "3", residents: person("+972545555555", "אבי", { payer_role: "renter" }) },
    { resident_id: "r", period: "2026-11-01", amount: 300, attempts: 0, unit: "3", residents: person("+972545555555", "אבי", { payer_role: "renter" }) },
    { resident_id: "o", period: null, amount: 950, attempts: 0, unit: "3", kind: "special", label: "מצלמות לבניין", residents: person("+972546666666", "משה", { payer_role: "owner" }) },
    { resident_id: "o2", period: "2026-10-01", amount: 500, attempts: 0, unit: "8", residents: person("+972546666666", "משה", { payer_role: "renter" }) },
    { resident_id: "n", period: "2026-10-01", amount: 100, attempts: 0, unit: "1", residents: person("+972547777777", "בלי תפקיד", { payer_role: null }) },
    { resident_id: "x", period: "2026-10-01", amount: 50, attempts: 0, unit: "2", residents: person("+972548888888", "בלי שדה") },
  ];
  const by = new Map(list.groupOwing(charges as any, []).map((r) => [r.phone, r.roles]));
  assert.deepEqual(by.get("+972545555555"), ["renter"]);
  assert.deepEqual(by.get("+972546666666"), ["owner", "renter"]);
  assert.deepEqual(by.get("+972547777777"), []);
  assert.deepEqual(by.get("+972548888888"), []);
});

test("the role filter: owners or renters by their role in OXS; a number owing as both is under both, a manager or no role under All only (Yariv, 21 Dec)", () => {
  // Yariv: "איך מתקדם הפרדת החייבים מבעלי הדירה / שוכרים לפי בחירה ? (בבוט)". Made-up rows.
  assert.equal(list.pickRole("owner"), "owner");
  assert.equal(list.pickRole("renter"), "renter");
  assert.equal(list.pickRole(" renter "), "renter");
  for (const bad of [undefined, "", "all", "manager", "Owner", "owners", "x"]) assert.equal(list.pickRole(bad), "all", String(bad));

  const kinds: Array<[string[], boolean, boolean]> = [
    // roles, under Owners, under Renters
    [["owner"], true, false],
    [["renter"], false, true],
    [["owner", "renter"], true, true],
    [["manager"], false, false],
    [[], false, false],
  ];
  for (const [roles, owner, renter] of kinds) {
    assert.equal(list.roleMatches({ roles }, "all"), true, roles.join("+") || "none");
    assert.equal(list.roleMatches({ roles }, "owner"), owner, roles.join("+") || "none");
    assert.equal(list.roleMatches({ roles }, "renter"), renter, roles.join("+") || "none");
  }

  // On groupOwing's own rows: the renter, the number owing as owner and renter, one with no role.
  const charges = [
    { resident_id: "r", period: "2026-11-01", amount: 300, attempts: 0, unit: "3", residents: person("+972545555555", "אבי", { payer_role: "renter" }) },
    { resident_id: "o", period: null, amount: 950, attempts: 0, unit: "3", kind: "special", label: "מצלמות לבניין", residents: person("+972546666666", "משה", { payer_role: "owner" }) },
    { resident_id: "o2", period: "2026-10-01", amount: 500, attempts: 0, unit: "8", residents: person("+972546666666", "משה", { payer_role: "renter" }) },
    { resident_id: "m", period: "2026-10-01", amount: 200, attempts: 0, unit: "5", residents: person("+972541111111", "מנהל", { payer_role: "manager" }) },
    { resident_id: "n", period: "2026-10-01", amount: 100, attempts: 0, unit: "1", residents: person("+972547777777", "בלי תפקיד", { payer_role: null }) },
  ];
  const rows = list.groupOwing(charges as any, []);
  const under = (role: "all" | "owner" | "renter") => rows.filter((r) => list.roleMatches(r, role)).map((r) => r.phone).sort();
  assert.deepEqual(under("owner"), ["+972546666666"]);
  assert.deepEqual(under("renter"), ["+972545555555", "+972546666666"]);
  assert.deepEqual(under("all"), ["+972541111111", "+972545555555", "+972546666666", "+972547777777"]);
});

test("groupOwing: a flat is listed under its own building, not the one the resident row names (16 Dec)", () => {
  // Yonatan: a tenant owing on a flat in one building was missing from it, because her row names her
  // other flat. The charge's own address wins; a charge with none still shows the row's. Made-up places.
  const her = person("+972549999999", "דיירת", { building: "הדקל 4, רמת גן" });
  const charges = [
    { resident_id: "t", period: "2026-12-01", amount: 1200, attempts: 0, unit: "6", building: "הגפן 5, גבעתיים", residents: her },
    { resident_id: "u", period: "2026-12-01", amount: 300, attempts: 0, unit: "2", building: "", residents: { ...her, phone: "+972541212121" } },
    { resident_id: "v", period: "2026-11-01", amount: 200, attempts: 0, unit: "3", building: "התאנה 9, רמת גן", residents: person("+972543434343", "בעל שתי דירות") },
    { resident_id: "v", period: "2026-11-01", amount: 100, attempts: 0, unit: "8", building: "הזית 12, גבעתיים", residents: person("+972543434343", "בעל שתי דירות") },
  ];
  const by = new Map(list.groupOwing(charges as any, []).map((r) => [r.phone, r.buildings]));
  assert.deepEqual(by.get("+972549999999"), ["הגפן 5, גבעתיים"]);
  assert.deepEqual(by.get("+972541212121"), ["הדקל 4, רמת גן"]);
  assert.deepEqual(by.get("+972543434343"), ["התאנה 9, רמת גן", "הזית 12, גבעתיים"]);
});

test("groupOwing: four tries on every open month means the row cannot be ticked", () => {
  const charges = [
    { resident_id: "x", period: "2026-09-01", amount: 100, attempts: 4, unit: "1", residents: person("+972545555555", "x") },
  ];
  const [row] = list.groupOwing(charges as any, []);
  assert.equal(row.callable, false);
  assert.equal(list.blockOf(row, undefined, "2026-11-25"), "tries");
});

test("groupOwing: the last call is the newest outcome of anyone on the number", () => {
  const charges = [
    { resident_id: "h", period: "2026-10-01", amount: 200, attempts: 1, unit: "5", residents: person("+972544444444", "יוסי") },
    { resident_id: "w", period: "2026-10-01", amount: 900, attempts: 1, unit: "5", residents: person("+972544444444", "רחל") },
  ];
  const outcomes = [
    { resident_id: "w", outcome: "promised", created_at: "2026-11-24T10:00:00Z" },
    { resident_id: "h", outcome: "no_answer", created_at: "2026-11-20T10:00:00Z" },
    { resident_id: "w", outcome: "no_answer", created_at: "2026-11-19T10:00:00Z" },
  ];
  const [row] = list.groupOwing(charges as any, outcomes);
  assert.equal(row.last?.outcome, "promised");
});

test("blockOf and todayByPhone: queued or already rang today cannot be ticked again", () => {
  const [row] = list.groupOwing([
    { resident_id: "a", period: "2026-10-01", amount: 100, attempts: 0, unit: "1", residents: person("+972541111111", "a") },
  ] as any, []);
  const day = list.israelDate(new Date("2026-11-25T08:00:00Z"));
  assert.equal(day, "2026-11-25");
  const call = (status: string, pressed_at: string, sent_at: string | null = pressed_at) => ({
    id: status + pressed_at, phone: row.phone, name: "a", status, why: null, pressed_by: "x@y", pressed_at,
    sent_at, answered_at: null, ended_at: null, outcome: null, interaction_id: null, attempt: 1, amount: 100,
  });
  const at = (calls: any[]) => list.blockOf(row, list.todayByPhone(calls, day).get(row.phone), day);
  assert.equal(at([]), null);
  assert.equal(at([call("waiting", "2026-11-25T07:30:00Z", null)]), "queued");
  assert.equal(at([call("ringing", "2026-11-25T07:30:00Z")]), "queued");
  assert.equal(at([call("no_answer", "2026-11-25T07:30:00Z")]), "today");
  assert.equal(at([call("done", "2026-11-25T07:30:00Z")]), "today");
  // Skipped, refused or cancelled today never rang: it may be pressed again.
  for (const s of ["skipped", "failed", "cancelled"]) assert.equal(at([call(s, "2026-11-25T07:30:00Z")]), null, s);
  // Yesterday in Israel (22:30 UTC on the 24th is 00:30 on the 25th, so this one is the 24th).
  assert.equal(at([call("no_answer", "2026-11-24T21:30:00Z")]), null);
  assert.equal(at([call("no_answer", "2026-11-24T22:30:00Z")]), "today");
});

test("todayByPhone: a next try cancelled by don't call is left out, so Allow calls shows the day's own call (17 Dec)", () => {
  const day = "2026-12-17";
  const rang = { id: "1", phone: "+972541111111", status: "no_answer", why: null, pressed_at: "2026-12-17T12:25:00Z" };
  const dnc = { id: "2", phone: "+972541111111", status: "cancelled", why: "dnc", pressed_at: "2026-12-17T14:26:00Z" };
  const stopped = { ...dnc, id: "3", why: "stopped:x@y" };
  assert.equal(list.todayByPhone([rang, dnc] as any, day).get(rang.phone)?.id, "1");
  assert.equal(list.todayByPhone([dnc] as any, day).get(rang.phone), undefined);
  // Stop's cancellations still read as the day's last word.
  assert.equal(list.todayByPhone([rang, stopped] as any, day).get(rang.phone)?.id, "3");
});

test("the day filter (3 Dec): only a real day up to today is shown, and its window holds all of it", () => {
  const today = "2026-12-03";
  assert.equal(list.pickDay(undefined, today), today);
  assert.equal(list.pickDay("", today), today);
  assert.equal(list.pickDay("2026-12-02", today), "2026-12-02");
  assert.equal(list.pickDay(" 2026-11-26 ", today), "2026-11-26");
  assert.equal(list.pickDay(today, today), today);
  // A day still to come is today; so is anything that is not a day (Date() would roll 30 Feb to March).
  assert.equal(list.pickDay("2026-12-04", today), today);
  for (const bad of ["2026-02-30", "2026-13-01", "2026-12-2", "yesterday", "2026-12-02T00:00"]) {
    assert.equal(list.pickDay(bad, today), today, bad);
  }
  // Yesterday across a month, a year and a leap day.
  assert.equal(list.shiftDay("2026-12-01", -1), "2026-11-30");
  assert.equal(list.shiftDay("2027-01-01", -1), "2026-12-31");
  assert.equal(list.shiftDay("2028-03-01", -1), "2028-02-29");
  // The query's window holds the whole Israel day, in winter (UTC+2) and in summer (UTC+3).
  for (const [d, first, last] of [
    ["2026-12-02", "2026-12-01T22:00:00Z", "2026-12-02T21:59:59Z"],
    ["2026-07-15", "2026-07-14T21:00:00Z", "2026-07-15T20:59:59Z"],
  ]) {
    assert.equal(list.israelDate(first), d);
    assert.equal(list.israelDate(new Date(Date.parse(first) - 1000)), list.shiftDay(d, -1));
    assert.equal(list.israelDate(last), d);
    assert.equal(list.israelDate(new Date(Date.parse(last) + 1000)), list.shiftDay(d, 1));
    const w = list.dayWindow(d);
    assert.ok(Date.parse(w.from) <= Date.parse(first) && Date.parse(last) < Date.parse(w.to), d);
  }
});

test("the day filter: the cards count the calls sent to ring on that Israel day, as today's always did", () => {
  const call = (i: number, status: string, sent_at: string | null) => ({
    id: String(i), phone: "+972541111111", name: "a", status, why: null, pressed_by: "x@y",
    pressed_at: sent_at ?? "2026-12-02T08:00:00Z", sent_at, answered_at: null, ended_at: null, outcome: null,
    interaction_id: null, attempt: 1, amount: 100,
  });
  const calls = [
    call(1, "done", "2026-12-02T12:22:00Z"), call(2, "done", "2026-12-02T13:01:00Z"),
    call(3, "no_answer", "2026-12-02T09:00:00Z"), call(4, "ringing", "2026-12-02T14:00:00Z"),
    // Never rang: not counted.
    call(5, "skipped", null), call(6, "failed", "2026-12-02T10:00:00Z"), call(7, "cancelled", null),
    call(8, "done", "2026-12-01T21:30:00Z"),      // 23:30 on 1 Dec in Israel
    call(9, "no_answer", "2026-12-02T22:30:00Z"), // 00:30 on 3 Dec in Israel
  ];
  assert.deepEqual(list.dayCounts(calls as any, "2026-12-02"), { called: 4, answered: 2, noAnswer: 1 });
  assert.deepEqual(list.dayCounts(calls as any, "2026-12-01"), { called: 1, answered: 1, noAnswer: 0 });
  assert.deepEqual(list.dayCounts(calls as any, "2026-12-03"), { called: 1, answered: 0, noAnswer: 1 });
  assert.deepEqual(list.dayCounts([], "2026-12-02"), { called: 0, answered: 0, noAnswer: 0 });
});

test("skipSummary and parseSummary: the press's reasons survive the URL", () => {
  const s = list.skipSummary([{ why: "today" }, { why: "paid" }, { why: "today" }, {}]);
  assert.equal(s, "today:2,paid:1,other:1");
  assert.deepEqual(list.parseSummary(s), [["today", 2], ["paid", 1], ["other", 1]]);
  assert.deepEqual(list.parseSummary(""), []);
  assert.deepEqual(list.parseSummary("junk,a:0,b:x"), []);
});

test("matches: a name, a building or a flat, or the phone however its digits are typed", () => {
  const [row] = list.groupOwing([
    { resident_id: "a", period: "2026-10-01", amount: 100, attempts: 0, unit: "12", residents: person("+972541234567", "עידו קליקס") },
  ] as any, []);
  for (const q of ["", "עידו", "קליקס", "כוכבא", "12", "054-123", "0541234567", "972541234567", "4567"]) {
    assert.equal(list.matches(row, q), true, q);
  }
  for (const q of ["משה", "0549999", "רוטשילד"]) assert.equal(list.matches(row, q), false, q);
});

test("monthRange: a short range in place of the month list, every month kept for the tooltip", () => {
  assert.deepEqual(list.monthRange(["2026-10", "2026-07", "2026-08", "2026-10"], "en"),
    { range: "Jul–Oct 2026", full: "Jul 2026, Aug 2026, Oct 2026" });
  assert.equal(list.monthRange(["2026-10"], "en").range, "Oct 2026");
  assert.equal(list.monthRange(["2025-11", "2026-02"], "en").range, "Nov 2025 – Feb 2026");
  assert.equal(list.monthRange(["2026-01", "2026-04", "2026-10"], "he").range, "ינואר–אוקטובר 2026");
  assert.deepEqual(list.monthRange([], "he"), { range: "", full: "" });
  assert.deepEqual(list.monthRange(["junk"], "en"), { range: "", full: "" });
});

// ---- the next try (migration 049, 9 Dec 2026: Yariv's "כל שעתיים" when nobody answers) ----------

test("nextCallingStart: inside the hours it is now; outside, the next window's 09:00 in Israel", () => {
  const next = (iso: string) => tick.nextCallingStart(new Date(iso))?.toISOString();
  assert.equal(next("2026-11-25T08:00:00Z"), "2026-11-25T08:00:00.000Z"); // Wednesday 10:00: now
  assert.equal(next("2026-11-25T17:30:00Z"), "2026-11-26T07:00:00.000Z"); // Wednesday 19:30 -> Thursday 09:00
  assert.equal(next("2026-11-26T17:00:00Z"), "2026-11-29T07:00:00.000Z"); // Thursday 19:00 -> Sunday 09:00
  assert.equal(next("2026-11-27T09:00:00Z"), "2026-11-29T07:00:00.000Z"); // Friday -> Sunday 09:00
  assert.equal(next("2026-11-30T04:15:00Z"), "2026-11-30T07:00:00.000Z"); // Monday 06:15 -> 09:00 that day
  assert.equal(next("2026-07-16T17:00:00Z"), "2026-07-19T06:00:00.000Z"); // summer (UTC+3): Thursday 20:00 -> Sunday 09:00
});

test("nextCallingStart: over two weeks, always inside the hours, never early, and the first whole hour that is", () => {
  const HOUR = 3_600_000;
  for (const start of ["2026-11-01T00:00:00Z", "2026-07-12T00:00:00Z"]) {
    const t0 = Date.parse(start);
    for (let m = 0; m < 14 * 24 * 60; m += 37) {
      const at = new Date(t0 + m * 60_000);
      const n = tick.nextCallingStart(at);
      assert.ok(n, at.toISOString());
      assert.ok(n!.getTime() >= at.getTime(), at.toISOString());
      assert.equal(tick.inCallingHours(n!), true, at.toISOString());
      if (!tick.inCallingHours(at)) {
        assert.equal(n!.getTime() % HOUR, 0, at.toISOString());
        for (let t = Math.ceil(at.getTime() / HOUR) * HOUR; t < n!.getTime(); t += HOUR) {
          assert.equal(tick.inCallingHours(new Date(t)), false, new Date(t).toISOString());
        }
      }
    }
  }
});

test("blockOf: a next try waiting for its time holds the number like the queue does", () => {
  const [row] = list.groupOwing([
    { resident_id: "a", period: "2026-10-01", amount: 100, attempts: 1, unit: "1", residents: person("+972541111111", "a") },
  ] as any, []);
  const day = "2026-11-25";
  const call = (status: string, pressed_at: string, sent_at: string | null = null) => ({
    id: status + pressed_at, phone: row.phone, name: "a", status, why: null, pressed_by: "x@y", pressed_at,
    sent_at, answered_at: null, ended_at: null, outcome: null, interaction_id: null, attempt: 2, amount: 100,
    not_before: pressed_at, redial_of: "first",
  });
  const at = (calls: any[]) => list.blockOf(row, list.todayByPhone(calls, day).get(row.phone), day);
  const first = { ...call("no_answer", "2026-11-25T07:30:00Z", "2026-11-25T07:30:00Z"), redial_of: null };
  // Due at 11:30 today: today's newest row is the next try, and the number is queued.
  assert.equal(at([first, call(list.SCHEDULED, "2026-11-25T09:30:00Z")]), "queued");
  // Held for tomorrow morning: today it rang already, tomorrow it is queued.
  assert.equal(at([first, call(list.SCHEDULED, "2026-11-26T07:00:00Z")]), "today");
  assert.equal(list.blockOf(row, list.todayByPhone([call(list.SCHEDULED, "2026-11-26T07:00:00Z")], "2026-11-26")
    .get(row.phone), "2026-11-26"), "queued");
});

test("migration 049: the tick runs for a due next try, Stop and a pickup end them, only the function releases them", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../supabase/049_dialer_redial.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const fn = (name: string) => {
    const m = sql.match(new RegExp(String.raw`create or replace function ${name}\([\s\S]*?\n\$\$;`));
    assert.ok(m, name);
    return m![0];
  };
  // The job: the queue as in 043, or a next try whose time has come.
  assert.match(sql, /where status in \('waiting', 'sending', 'ringing', 'answered'\)\n\s+or \(status = 'scheduled' and not_before <= now\(\)\)\);/);
  // A no-answer and an answering machine leave a next try; nothing else does.
  assert.match(fn("dialer_expire"), /perform dialer_count_try\(r\.resident_id, 'no_answer'\);\n\s+perform dialer_schedule_redial\(r\.id\);/);
  assert.match(fn("dialer_ended"), /if o = 'voicemail' then\n\s+perform dialer_schedule_redial\(r\.id\);/);
  // Up to the debt's 4 tries, never on do-not-call, never beside another lead for the number.
  const sched = fn("dialer_schedule_redial");
  assert.match(sched, /c\.attempts < 4/);
  assert.match(sched, /do_not_call/);
  assert.match(sched, /'waiting', 'sending', 'ringing', 'answered', 'scheduled'/);
  assert.match(sched, /coalesce\(st\.redial_after, interval '2 hours'\)/);
  // Stop takes the next tries; a pickup ends them; a press sees them as queued.
  assert.match(fn("dialer_stop"), /where status in \('waiting', 'scheduled'\)/);
  assert.match(fn("dialer_answered"), /set status = 'cancelled', why = 'answered'[\s\S]*status = 'scheduled'/);
  assert.match(fn("dialer_queue"), /'waiting', 'sending', 'ringing', 'answered', 'scheduled'/);
  // "Already rang today" is for first tries only.
  assert.match(fn("dialer_claim_next"), /if r\.redial_of is null and exists/);
  // Only the service role may schedule, release or hold.
  for (const f of ["dialer_schedule_redial(uuid)", "dialer_release_due()", "dialer_hold_redials(timestamptz)"]) {
    assert.ok(sql.includes(`revoke all on function ${f}`), f);
    const esc = f.replace(/[()]/g, (c) => "\\" + c);
    assert.match(sql, new RegExp(String.raw`grant execute on function ${esc}\s+to service_role;`), f);
  }
});

// Migration 052 (13 Dec): a server error from Tokomni on a lead's first send gets one more send a
// minute later, with the same external_id; a second one fails it and pauses the dialer as before.
test("afterSend (052): a server error on the first send waits a minute for one resend, the same lead id kept", () => {
  const at = new Date("2026-12-13T11:05:00.826Z");
  const crash = "<html><head><title>500 Internal Server Error</title></head><body>The server encountered an internal error</body></html>";
  const first = tick.afterSend(500, crash, "r-20261213T110457", false, at);
  assert.equal(first.state, "resend");
  assert.equal(first.pause, false);
  assert.deepEqual(first.row, {
    status: "waiting", not_before: "2026-12-13T11:06:00.826Z", external_id: "r-20261213T110457",
    tokomni_status: 500, why: "500: 500 Internal Server Error",
  });
  // Every 5xx, Omni's "502 a wrong list id" too: one resend costs a minute, and the second pauses.
  for (const s of [500, 502, 503, 504, 599]) assert.equal(tick.afterSend(s, "", "x", false, at).state, "resend", String(s));
  // The second server error: failed, ended, and the dialer pauses for a person, as before 052.
  const second = tick.afterSend(500, crash, "r-20261213T110457", true, at);
  assert.equal(second.state, "failed");
  assert.equal(second.pause, true);
  assert.deepEqual(second.row, {
    status: "failed", external_id: "r-20261213T110457", tokomni_status: 500,
    why: "500: 500 Internal Server Error", ended_at: at.toISOString(),
  });
});

test("afterSend (052): nothing else is resent, and without a resend it writes what the tick wrote before", () => {
  const at = new Date("2026-12-13T11:05:00Z");
  // The tick's own lines before 052, as they were.
  const before = (status: number, body: string, externalId: string) => {
    const result = tick.sendResult(status, body);
    const answer = status ? `${status}: ${tick.answerText(body)}` : `no answer: ${body.slice(0, 120)}`;
    return {
      row: {
        status: result, external_id: externalId, tokomni_status: status || null, why: answer.slice(0, 240),
        ...(result === "failed" ? { ended_at: at.toISOString() } : {}),
      },
      pause: result === "failed" && (status === 401 || status === 403 || status === 404 || status >= 500),
      state: result,
    };
  };
  const cases: [number, string][] = [
    [200, '{"inserted_count":1}'], [200, "{}"],
    [200, '{"inserted_count":0,"blacklisted_items":[{"number":"0541234567"}]}'],
    [207, '{"failed_items":[{"reason":"x"}]}'], [400, '{"invalid":[{"error":"number"}]}'],
    [401, '{"error":"token"}'], [403, "{}"], [404, '{"error_msg":"404 Route Not Found"}'],
    [500, "<title>500 Internal Server Error</title>"], [502, '{"failed_items":[{"reason":"campaign not found"}]}'],
    [0, "TimeoutError: Signal timed out."],
  ];
  for (const [s, b] of cases) {
    // A second send, or a claim from a database before 052: the tick's old answer, exactly.
    assert.deepEqual(tick.afterSend(s, b, "e", true, at), before(s, b, "e"), `resent ${s}`);
    // A first send: the same, except for a 5xx.
    if (s < 500) assert.deepEqual(tick.afterSend(s, b, "e", false, at), before(s, b, "e"), `first ${s}`);
  }
  // The token, the address and the lead itself get no resend: a minute changes nothing about them.
  for (const s of [200, 207, 400, 401, 403, 404]) assert.equal(tick.resendAfter(s, false), false, String(s));
  assert.equal(tick.resendAfter(0, false), false); // no answer at all is treated as ringing (16 Nov)
  assert.equal(tick.resendAfter(600, false), false);
  assert.equal(tick.TOKOMNI_RESEND_AFTER_MS, 60_000);
});

test("migration 052 and the tick: the minute, the kept lead id, a pickup in the minute, and no resend on an old database", async () => {
  const { readFileSync } = await import("node:fs");
  const sql = readFileSync(new URL("../supabase/052_dialer_resend.sql", import.meta.url), "utf8").replace(/\r\n/g, "\n");
  const fn = (name: string) => {
    const m = sql.match(new RegExp(String.raw`create or replace function ${name}\([\s\S]*?\n\$\$;`));
    assert.ok(m, name);
    return m![0];
  };
  const claim = fn("dialer_claim_next");
  // Both the idle check and the pick wait for not_before.
  assert.equal(claim.match(/status = 'waiting' and \(not_before is null or not_before <= now\(\)\)/g)?.length, 2);
  assert.match(claim, /'external_id', r\.external_id\)/);
  // Everything else of 049's claim stays: the first-try-only "today", the gate, the shared number.
  assert.match(claim, /if r\.redial_of is null and exists/);
  assert.match(claim, /q := press_call\(r\.phone\);/);
  assert.match(claim, /why = 'shared'/);
  const answered = fn("dialer_answered");
  assert.match(answered, /status in \('sending', 'ringing'\)\n\s+or \(status = 'waiting' and sent_at is not null\)\)/);
  assert.match(answered, /status = 'scheduled'/);
  for (const f of ["dialer_claim_next()", "dialer_answered(text, text)"]) {
    assert.ok(sql.includes(`revoke all on function ${f}`), f);
    const esc = f.replace(/[()]/g, (c) => "\\" + c);
    assert.match(sql, new RegExp(String.raw`grant execute on function ${esc}\s+to service_role;`), f);
  }
  // The tick: the claim's key decides; without it (a database before 052) nothing is resent.
  const src = readFileSync(new URL("../supabase/functions/debt-tools/index.ts", import.meta.url), "utf8");
  assert.match(src, /const known = Object\.prototype\.hasOwnProperty\.call\(next, "external_id"\);/);
  assert.match(src, /const resent = !known \|\| kept !== null;/);
  assert.match(src, /const after = afterSend\(status, body, externalId, resent, new Date\(\)\);/);
  assert.match(src, /if \(after\.pause\) \{/);
});

test("noPhoneFlats (16 Dec): owed flats OXS has no phone for, less any a charge puts on a phone, by building then flat", () => {
  const rows = [
    { apartment_ref: "a3", address: "הזית 12", number: "10", with_month: "820.5" },
    { apartment_ref: "a1", address: "הגפן 5", number: "2", with_month: 1200 },
    { apartment_ref: "a2", address: "הזית 12", number: "9", with_month: 600 },
    { apartment_ref: "a4", address: "הדקל 4", number: "1", with_month: 0 },
    { apartment_ref: "a5", address: "הדקל 4", number: "3", with_month: 400 },
  ];
  const got = list.noPhoneFlats(rows, [{ apartment_ref: "a5" }, { apartment_ref: null }]);
  assert.deepEqual(got, [
    { ref: "a1", building: "הגפן 5", unit: "2", owed: 1200 },
    { ref: "a2", building: "הזית 12", unit: "9", owed: 600 },
    { ref: "a3", building: "הזית 12", unit: "10", owed: 820.5 },
  ]);
  assert.equal(list.flatMatches(got[1], "הזית"), true);
  assert.equal(list.flatMatches(got[1], "9"), true);
  assert.equal(list.flatMatches(got[1], "הגפן"), false);
  assert.equal(list.flatMatches(got[1], ""), true);
});

test("pauseStep (16 Dec, 055): a pause ends by itself once its time has come; Omni's only after their check", () => {
  const now = new Date("2026-12-16T13:00:00Z"); // Wednesday 15:00 in Israel
  const at = (min: number) => new Date(now.getTime() + min * 60_000).toISOString();
  const paused = "2026-12-16T12:15:00Z";
  // Five in a row that reached nobody: ends at resume_at, not before.
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "streak", resume_at: at(-1) }, now, true), "resume");
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "streak", resume_at: at(0) }, now, true), "resume");
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "streak", resume_at: at(5) }, now, true), "none");
  // Outside calling hours too: ending a pause sends nothing.
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "streak", resume_at: at(-1) }, now, false), "resume");
  // Omni's refusal: their check first, and only in calling hours.
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "tokomni", resume_at: at(-1) }, now, true), "check");
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "tokomni", resume_at: at(-1) }, now, false), "later");
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "tokomni", resume_at: at(3) }, now, true), "none");
  // A pause from before 055 (no resume_at), an unknown kind, no pause at all: a person's.
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "streak", resume_at: null }, now, true), "none");
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "manual", resume_at: at(-1) }, now, true), "none");
  assert.equal(tick.pauseStep({ paused_at: null, paused_why: null, resume_at: at(-1) }, now, true), "none");
  assert.equal(tick.pauseStep(null, now, true), "none");
  assert.equal(tick.pauseStep({ paused_at: paused, paused_why: "streak", resume_at: "soon" }, now, true), "none");
});

test("omniUp (16 Dec, 055): Omni's own check answers 400 'No JSON data provided' while their lead API is up", () => {
  assert.equal(tick.omniUp(400), true);
  assert.equal(tick.omniUp(200), true);
  for (const s of [0, 401, 403, 404, 429, 500, 502, 503]) assert.equal(tick.omniUp(s), false, String(s));
  // A refusal that pauses the dialer never reads as up.
  for (const s of [401, 403, 404, 500, 599]) assert.equal(tick.pausesDialer(s) && tick.omniUp(s), false, String(s));
});
