// Feature 24: OXS's own debt, into our charges.
//   node --test scripts/check_oxs_debts.test.ts
import { test } from "node:test";
import assert from "node:assert/strict";
import {
  agrees, choosePayer, cleanName, contactPayers, e164, fingerprint, flatOf, gainsPhone, homeFlats, isMobile,
  israelMonth, itemsOf, looksWhole, openThisMonth, payersOf, specialPayer, specialsMove, withContacts,
} from "../supabase/functions/debt-tools/oxsdebts.ts";

// 25 Nov 2026, 12:00 in Israel: November is this month, so it is not overdue yet.
const NOV25 = new Date("2026-11-25T10:00:00Z");

test("a number in any form OXS writes it", () => {
  assert.equal(e164("050-123 4567"), "+972501234567");
  assert.equal(e164("972501234567"), "+972501234567");
  assert.equal(e164("+972 50-123-4567"), "+972501234567");
  assert.equal(e164("00972501234567"), "+972501234567");
  assert.equal(e164("03-6123456"), "+97236123456");
  assert.equal(e164("1234"), null);
  assert.equal(e164(""), null);
  assert.equal(e164(null), null);
  assert.equal(isMobile("+972501234567"), true);
  assert.equal(isMobile("+97236123456"), false);
});

test("a name without OXS's flat suffix", () => {
  assert.equal(cleanName("יעקב  דיין - דירה 1"), "יעקב דיין");
  assert.equal(cleanName(undefined), "");
});

test("payers: renters before owners, a mobile before any other number, inactive owners out", () => {
  const row = {
    owners: [
      { firstName: "בעלים", isActive: true, contactDetails: { mobilePhone: "0521111111", phone: "03-6000000" } },
      { firstName: "לשעבר", isActive: false, contactDetails: { mobilePhone: "0529999999" } },
    ],
    renters: [
      { firstName: "שוכרת", contactDetails: { phone: "04-8000000", phones: [{ number: "054-222 2222" }] } },
    ],
  };
  assert.deepEqual(payersOf(row), [
    { phone: "+972542222222", name: "שוכרת", role: "renter" },
    { phone: "+972521111111", name: "בעלים", role: "owner" },
    { phone: "+97248000000", name: "שוכרת", role: "renter" },
    { phone: "+97236000000", name: "בעלים", role: "owner" },
  ]);
  assert.deepEqual(payersOf({ owners: [], renters: [] }), []);
  assert.deepEqual(payersOf(null), []);
});

test("the same number for two payers is listed once", () => {
  const row = {
    owners: [{ firstName: "א", contactDetails: { mobilePhone: "0501234567" } }],
    renters: [{ firstName: "ב", contactDetails: { mobilePhone: "+972501234567" } }],
  };
  assert.equal(payersOf(row).length, 1);
  assert.equal(payersOf(row)[0].role, "renter");
});

test("the flat stays on the phone it is on, while OXS still lists that phone", () => {
  const payers = [
    { phone: "+972542222222", name: "שוכרת", role: "renter" as const },
    { phone: "+972521111111", name: "בעלים", role: "owner" as const },
  ];
  assert.equal(choosePayer(payers, "+972521111111", null)?.phone, "+972521111111");
  assert.equal(choosePayer(payers, null, "+972521111111")?.phone, "+972521111111");
  assert.equal(choosePayer(payers, "+972500000000", "+972521111111")?.phone, "+972521111111");
  assert.equal(choosePayer(payers, "+972500000000", null)?.phone, "+972542222222");
  assert.equal(choosePayer([], "+972521111111", null), null);
});

// 10 Dec (Yonatan, via the owner: "ok go build the split in the sandbox"): the renter pays the monthly payment,
// the owner the special payments, so each is raised with the one who pays it.
const RENTER = { phone: "+972542222222", name: "שוכרת", role: "renter" as const };
const RENTER_LANDLINE = { phone: "+97248000000", name: "שוכרת", role: "renter" as const };
const OWNER = { phone: "+972521111111", name: "בעלים", role: "owner" as const };
const OWNER2 = { phone: "+972533333333", name: "בעלים שני", role: "owner" as const };
const OWNER_LANDLINE = { phone: "+97236000000", name: "בעלים", role: "owner" as const };

test("special payments go to an owner; the monthly payment stays with the renter", () => {
  const payers = [RENTER, OWNER, RENTER_LANDLINE, OWNER_LANDLINE];
  assert.equal(specialPayer(payers, RENTER)?.phone, OWNER.phone);
  // A renter with only a landline: the owner still takes the specials, a mobile first.
  assert.equal(specialPayer([OWNER, RENTER_LANDLINE, OWNER_LANDLINE], RENTER_LANDLINE)?.phone, OWNER.phone);
  // An owner with only a landline is still the owner.
  assert.equal(specialPayer([RENTER, OWNER_LANDLINE], RENTER)?.phone, OWNER_LANDLINE.phone);
});

test("special payments stay with the monthly payer when that is an owner, or when OXS lists no owner", () => {
  // The flat is on an owner (no renter, or staff typed the owner): the specials stay with that owner.
  assert.equal(specialPayer([OWNER2, OWNER], OWNER)?.phone, OWNER.phone);
  assert.equal(specialPayer([RENTER, OWNER, OWNER2], OWNER2)?.phone, OWNER2.phone);
  // Only a renter: as before, everything on the renter.
  assert.equal(specialPayer([RENTER], RENTER)?.phone, RENTER.phone);
  assert.equal(specialPayer([], null), null);
});

test("special payments stay on the phone that holds them while OXS still lists it", () => {
  const payers = [RENTER, OWNER, OWNER2];
  assert.equal(specialPayer(payers, RENTER, OWNER2.phone)?.phone, OWNER2.phone);
  // A phone OXS no longer lists, or the monthly payer's own (the fallback before an owner was listed): by the rule.
  assert.equal(specialPayer(payers, RENTER, "+972500000000")?.phone, OWNER.phone);
  assert.equal(specialPayer(payers, RENTER, RENTER.phone)?.phone, OWNER.phone);
  assert.equal(specialPayer(payers, RENTER, null)?.phone, OWNER.phone);
});

test("a flat is moved now when its special payments are on another phone than the rule gives", () => {
  const owes = { special: 500, with_month: 1300 };
  // The first run after the split: on the renter's phone (no special_phone yet), the rule says the owner.
  assert.equal(specialsMove(owes, { phone: RENTER.phone, special: null }, OWNER.phone), true);
  // Moved already, or the rule keeps them with the monthly payer.
  assert.equal(specialsMove(owes, { phone: RENTER.phone, special: OWNER.phone }, OWNER.phone), false);
  assert.equal(specialsMove(owes, { phone: OWNER.phone, special: null }, OWNER.phone), false);
  // No special payment open, nothing owed, never written, or no payer: the backlog's business, not this.
  assert.equal(specialsMove({ special: 0, with_month: 1300 }, { phone: RENTER.phone, special: null }, OWNER.phone), false);
  assert.equal(specialsMove({ special: 500, with_month: 0 }, { phone: RENTER.phone, special: null }, OWNER.phone), false);
  assert.equal(specialsMove(owes, undefined, OWNER.phone), false);
  assert.equal(specialsMove(owes, { phone: null, special: null }, OWNER.phone), false);
  assert.equal(specialsMove(owes, { phone: RENTER.phone, special: null }, null), false);
});

test("the fingerprint changes with the totals, not with the order OXS lists them in", () => {
  const a = { totalDebt: 900, regularPaymentsDebtTotal: 400, specialPaymentsDebt: 500,
    regularPaymentsDebt: [{ year: 2026, debt: 842 }],
    specialPayments: [{ _id: "s1", amount: 300, debt: null }, { _id: "s2", amount: 250, debt: 200 }] };
  const b = { ...a, specialPayments: [...a.specialPayments].reverse() };
  assert.equal(fingerprint(a), fingerprint(b));
  assert.notEqual(fingerprint(a), fingerprint({ ...a, totalDebt: 500 }));
  assert.notEqual(fingerprint(a), fingerprint({ ...a, specialPayments: [{ _id: "s1", amount: 300, debt: 100 }] }));
  // 7 Dec: this month is written now, so its total is in the fingerprint (a paid open month reads again).
  assert.notEqual(fingerprint({ ...a, totalDebtWithCurrentMonth: 1342 }), fingerprint({ ...a, totalDebtWithCurrentMonth: 900 }));
});

test("this month is Israel's: the first of December starts at 22:00 UTC", () => {
  assert.deepEqual(israelMonth(new Date("2026-11-30T21:59:00Z")), { y: 2026, m: 11 });
  assert.deepEqual(israelMonth(new Date("2026-11-30T22:00:00Z")), { y: 2026, m: 12 });
});

test("a flat's overdue months: every year, this month and later left out, what is left on each", () => {
  const detail = {
    regularPaymentsDebtTotal: 2370,
    specialPaymentsDebt: 1709,
    regularPayments: [
      { year: 2025, yearlyVector: [null, null, null, null, null, null, null, null, null, 400, 400, 400] },
      { year: 2026, yearlyVector: [400, 170, null, null, null, null, null, null, null, 600, 442, "future"] },
    ],
    specialPayments: [
      { _id: "s1", description: " קרן  חירום ", amount: 1273, debt: null },
      { _id: "s2", description: "שיפוץ לובי", amount: 900, debt: 436 },
      { _id: "s3", description: "שולם", amount: 500, debt: 0 },
    ],
  };
  const got = itemsOf(detail, NOV25);
  // 7 Dec (Yariv: "גם חודש נוכחי באם לא שולם - הוא חוב"): this month (November here) counts too.
  assert.deepEqual(got.items, [
    { kind: "monthly", period: "2025-10-01", amount: 400 },
    { kind: "monthly", period: "2025-11-01", amount: 400 },
    { kind: "monthly", period: "2025-12-01", amount: 400 },
    { kind: "monthly", period: "2026-01-01", amount: 400 },
    { kind: "monthly", period: "2026-02-01", amount: 170 },
    { kind: "monthly", period: "2026-10-01", amount: 600 },
    { kind: "monthly", period: "2026-11-01", amount: 442 },
    { kind: "special", ref: "s1", label: "קרן חירום", amount: 1273 },
    { kind: "special", ref: "s2", label: "שיפוץ לובי", amount: 436 },
  ]);
  assert.equal(got.monthly, 2812);
  assert.equal(got.special, 1709);
  assert.deepEqual(got.oxs, { monthly: 2370, special: 1709 });
  // The sum agrees with OXS's total WITH this month, and no longer with the late months alone.
  assert.equal(agrees(got, 4521), true);
  assert.equal(agrees(got, 4079), false);
});

test("the lean answer has no monthly total, and that is not read as a zero", () => {
  const got = itemsOf({ regularPayments: [{ year: 2026, yearlyVector: [300, null] }], specialPaymentsDebt: 0,
    specialPayments: [] }, NOV25);
  assert.deepEqual(got.oxs, { monthly: null, special: 0 });
  assert.equal(agrees(got, 300), true);
});

test("a flat OXS says owes nothing has no items", () => {
  assert.deepEqual(itemsOf(null, NOV25), { items: [], monthly: 0, special: 0, oxs: null });
  assert.deepEqual(itemsOf({ regularPayments: [], specialPayments: [] }, NOV25).items, []);
});

test("amounts arrive as numbers or as strings, and are kept to the agora", () => {
  const got = itemsOf({ regularPayments: [{ year: 2026, yearlyVector: ["105.7", 105.75, null] }] }, NOV25);
  assert.deepEqual(got.items.map((i) => i.amount), [105.7, 105.75]);
  assert.equal(got.monthly, 211.45);
});

test("this month counts (Yariv, 7 Dec); a later month does not", () => {
  const detail = { regularPayments: [{ year: 2026, yearlyVector: [null, null, null, null, null, null, null, null, null, null, 442, 442] }] };
  assert.deepEqual(itemsOf(detail, NOV25).items, [{ kind: "monthly", period: "2026-11-01", amount: 442 }]);
  assert.deepEqual(itemsOf(detail, new Date("2026-12-01T08:00:00Z")).items,
    [{ kind: "monthly", period: "2026-11-01", amount: 442 }, { kind: "monthly", period: "2026-12-01", amount: 442 }]);
});

test("a GET /debts row as the sync keeps it", () => {
  const row = {
    apartmentId: "a1", buildingId: "b1", address: "החיל  3, רמת גן", apartment: { _id: "a1", number: "4" },
    owners: [{ firstName: "דנה - דירה 4", isActive: true, contactDetails: { mobilePhone: "0501234567" } }],
    renters: [], totalDebt: 1200, totalDebtWithCurrentMonth: 1642, regularPaymentsDebtTotal: 1200,
    specialPaymentsDebt: 0, regularPaymentsDebt: [{ year: 2026, debt: 1642 }], specialPayments: [],
  };
  const f = flatOf(row, (id) => (id === "b1" ? "החיל 3, רמת גן" : undefined));
  assert.equal(f?.ref, "a1");
  assert.equal(f?.address, "החיל 3, רמת גן");
  assert.equal(f?.number, "4");
  assert.deepEqual(f?.phones, ["+972501234567"]);
  assert.equal(f?.payers[0].name, "דנה");
  assert.equal(f?.overdue, 1200);
  assert.equal(f?.with_month, 1642);
  assert.equal(f?.special, 0);
  assert.equal(flatOf(row, () => undefined)?.address, "החיל 3, רמת גן");
  assert.equal(flatOf({}, () => undefined), null);
  // 10 Dec: what its open special payments come to, from the total, else the payments added up.
  assert.equal(flatOf({ ...row, specialPaymentsDebt: 500 }, () => undefined)?.special, 500);
  const listed = { ...row, specialPaymentsDebt: undefined,
    specialPayments: [{ _id: "s1", amount: 300, debt: null }, { _id: "s2", amount: 250, debt: 200 }] };
  assert.equal(flatOf(listed, () => undefined)?.special, 500);
});

test("each phone's own flat is the one it owes most on", () => {
  const mk = (ref: string, overdue: number) => ({ ref, building_ref: "", address: "", number: "", phones: [],
    payers: [], overdue, with_month: overdue, fp: "" });
  const flats = [mk("a", 300), mk("b", 900), mk("c", 500), mk("d", 0)];
  const phone: Record<string, string> = { a: "+972501", b: "+972501", c: "+972502", d: "+972502" };
  const home = homeFlats(flats, (f) => phone[f.ref]);
  assert.equal(home.get("+972501"), "b");
  assert.equal(home.get("+972502"), "c");
});

// 8 Dec (the owner: "go add the December-only flats to the dialer too"; migration 048): a flat that owes only
// this month is a phone's own flat too, when the phone has no flat with something late.
test("a phone whose only debt is this month's has that flat as its own; a late flat still wins", () => {
  const mk = (ref: string, overdue: number, with_month: number) => ({ ref, building_ref: "", address: "", number: "",
    phones: [], payers: [], overdue, with_month, fp: "" });
  const flats = [mk("a", 0, 442), mk("b", 900, 1342), mk("c", 0, 442), mk("d", 0, 0)];
  const phone: Record<string, string> = { a: "+972501", b: "+972502", c: "+972502", d: "+972503" };
  const home = homeFlats(flats, (f) => phone[f.ref]);
  assert.equal(home.get("+972501"), "a");
  assert.equal(home.get("+972502"), "b");
  assert.equal(home.has("+972503"), false);
});

// 10 Dec: a flat can be on two phones, its monthly payment on the renter's and its special payments on an owner's.
test("a flat on two phones counts for both; one phone given twice counts once", () => {
  const mk = (ref: string, overdue: number) => ({ ref, building_ref: "", address: "", number: "", phones: [],
    payers: [], overdue, with_month: overdue, special: 0, fp: "" });
  const flats = [mk("a", 900), mk("b", 300)];
  const on: Record<string, Array<string | null>> = { a: ["+972501", "+972509"], b: ["+972509", "+972509"] };
  const home = homeFlats(flats, (f) => on[f.ref]);
  assert.equal(home.get("+972501"), "a");
  assert.equal(home.get("+972509"), "a");
  assert.equal(homeFlats(flats, () => [null, undefined]).size, 0);
});

test("a list far shorter than the last one is not read as everyone having paid", () => {
  assert.equal(looksWhole(874, 870), true);
  assert.equal(looksWhole(500, 874), true);
  assert.equal(looksWhole(300, 874), false);
  assert.equal(looksWhole(0, 874), false);
  assert.equal(looksWhole(874, null), true);
});

// 29 Nov (Yariv): a tenant with only this month open was told she owed nothing.
const LIST = "2026-11-29T12:10:00.334+00:00";
const ME = "+972501111111";
const flat = (o: Record<string, unknown>) => ({ number: "7", phone: null, seen_at: LIST, overdue: 0, with_month: 310,
  payers: [{ phone: ME, role: "renter" }, { phone: "+972502222222", role: "owner" }], ...o });

test("this month open: with_month less overdue, on the flats the latest list named", () => {
  assert.deepEqual(openThisMonth([flat({})], ME, LIST, null), [{ unit: "7", period: "2026-11", amount: 310 }]);
  assert.deepEqual(openThisMonth([flat({ overdue: 420, with_month: 840, number: "3" })], ME, LIST, null),
    [{ unit: "3", period: "2026-11", amount: 420 }]);
  // Paid this month, or a flat that paid up and kept its old row from an earlier list.
  assert.deepEqual(openThisMonth([flat({ overdue: 420, with_month: 420 })], ME, LIST, null), []);
  assert.deepEqual(openThisMonth([flat({ seen_at: "2026-11-29T11:40:00.414+00:00" })], ME, LIST, null), []);
  // The same instant written another way is the same list.
  assert.equal(openThisMonth([flat({ seen_at: "2026-11-29T12:10:00.334Z" })], ME, LIST, null).length, 1);
});

test("this month open: only on the phone the flat's debt is on, and only the flat named", () => {
  assert.deepEqual(openThisMonth([flat({})], "+972502222222", LIST, null), []);
  assert.equal(openThisMonth([flat({ phone: "+972502222222" })], ME, LIST, null).length, 0);
  assert.equal(openThisMonth([flat({ phone: ME, payers: [] })], ME, LIST, null).length, 1);
  assert.equal(openThisMonth([flat({})], ME, LIST, "7").length, 1);
  assert.equal(openThisMonth([flat({})], ME, LIST, "4").length, 0);
  assert.deepEqual(openThisMonth([flat({})], "", LIST, null), []);
  assert.deepEqual(openThisMonth([flat({})], ME, "", null), []);
});

test("this month open: a flat named by building and number is the flat's, whichever of its rows was found", () => {
  // The phone line finds a flat's first resident row; the debt may be on another of its payers.
  assert.deepEqual(openThisMonth([flat({ phone: "+972502222222" })], null, LIST, "7"),
    [{ unit: "7", period: "2026-11", amount: 310 }]);
  assert.deepEqual(openThisMonth([flat({ seen_at: "2026-11-29T11:40:00.414+00:00" })], null, LIST, "7"), []);
  assert.deepEqual(openThisMonth([flat({ overdue: 310 })], null, LIST, "7"), []);
});

test("this month is the list's month in Israel: a list from 30 Nov 22:10 UTC is December's", () => {
  const late = "2026-11-30T22:10:00+00:00";
  assert.deepEqual(openThisMonth([flat({ seen_at: late })], ME, late, null),
    [{ unit: "7", period: "2026-12", amount: 310 }]);
});

// 16 Dec (migration 054): an owed flat whose GET /debts row gives no phone takes the phones its own
// tenant list gives, which scripts/oxs_flat_contacts.py keeps in oxs_flat_contacts every hour.
const NO_PHONE_ROW = {
  apartmentId: "a9", buildingId: "b9", apartment: { _id: "a9", number: "7" },
  owners: [{ firstName: "בעלים - דירה 7", isActive: true, contactDetails: {} }], renters: [],
  totalDebt: 900, totalDebtWithCurrentMonth: 1200, regularPaymentsDebtTotal: 900, specialPaymentsDebt: 0,
  regularPaymentsDebt: [{ year: 2026, debt: 1200 }], specialPayments: [],
};

test("a flat's tenant list phones: a renter's mobile first, a manager counts as an owner, a bad number left out", () => {
  const got = contactPayers([
    { phone: "+97236123456", name: "מנהל - דירה 7", role: "manager", rank: 0 },
    { phone: "+972529876543", name: "שוכר", role: "renter", rank: 2 },
    { phone: "+972501112233", name: "מנהל", role: "manager", rank: 1 },
    { phone: "12", name: "x", role: "renter", rank: 3 },
    { phone: "+972529876543", name: "שוכר", role: "renter", rank: 4 },
  ]);
  assert.deepEqual(got, [
    { phone: "+972529876543", name: "שוכר", role: "renter" },
    { phone: "+972501112233", name: "מנהל", role: "owner" },
    { phone: "+97236123456", name: "מנהל", role: "owner" },
  ]);
  assert.deepEqual(contactPayers([]), []);
});

test("a flat with no phone in its debt record takes its tenant list's; one with a phone keeps its own", () => {
  const bare = flatOf(NO_PHONE_ROW, () => "הדקל 4, עיר");
  assert.deepEqual(bare?.payers, []);
  const extra = contactPayers([{ phone: "+972501112233", name: "מנהל", role: "manager", rank: 0 }]);
  const filled = withContacts(bare!, extra);
  assert.deepEqual(filled.phones, ["+972501112233"]);
  assert.equal(choosePayer(filled.payers, null, null)?.phone, "+972501112233");
  // A manager is the owner's side: the special payments stay with them too.
  const monthly = choosePayer(filled.payers, null, null);
  assert.equal(specialPayer(filled.payers, monthly, null)?.phone, "+972501112233");
  assert.equal(withContacts(bare!, undefined), bare);
  assert.equal(withContacts(bare!, []), bare);
  const own = flatOf({ ...NO_PHONE_ROW, owners: [{ firstName: "דנה", isActive: true,
    contactDetails: { mobilePhone: "0541234567" } }] }, () => "הדקל 4, עיר");
  assert.deepEqual(withContacts(own!, extra).phones, ["+972541234567"]);
});

test("a flat written with no phone is written again once it has a payer, and only then", () => {
  const payer = { phone: "+972501112233", name: "מנהל", role: "owner" as const };
  assert.equal(gainsPhone({ with_month: 1200 }, { phone: null }, payer), true);
  assert.equal(gainsPhone({ with_month: 1200 }, { phone: null }, null), false);
  assert.equal(gainsPhone({ with_month: 1200 }, { phone: "+972541234567" }, payer), false);
  assert.equal(gainsPhone({ with_month: 0 }, { phone: null }, payer), false);
  assert.equal(gainsPhone({ with_month: 1200 }, undefined, payer), false);
});
