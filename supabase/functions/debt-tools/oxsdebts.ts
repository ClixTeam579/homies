// OXS's own debt, into our charges (feature 24, 25 Nov 2026).
//
// The owner, on the Dialer page's amounts: "i need it to be accurate". Until now `charges` was our
// estimate from payment records (oxs_arrears.py), and 57 of the page's 201 flats matched OXS. Since
// OXS API rev 1.10 OXS works each flat's debt out itself, with its payments screen's rules, so we
// copy that: GET /debts names every flat that owes, GET /apartments/:id/debts gives it month by
// month (what is left on each month) and its open special payments. Migration 044 holds the rows.
//
// Pure on purpose, like route.ts and dialer.ts: Node runs scripts/check_oxs_debts.test.ts against
// it, because there is no local Deno. index.ts does the reading and the writing.

export const OXS_BASE = "https://api.oxs.co.il/api/external/v1";

/**
 * At most one OXS call every 1.5 s from the sync, about 40 a minute. OXS allows 60 a minute per key,
 * and the payment link a tenant waits for on the phone uses the same key (OXS_KEY_DEBTS).
 */
export const OXS_GAP_MS = 1500;

/** How long one run may keep calling OXS. Supabase stops a worker at 150 s on the free plan. */
export const RUN_BUDGET_MS = 95_000;

/** OXS's list has never been this short; a shorter one is a broken answer, and closes nothing. */
export function looksWhole(owing: number, lastOwing: number | null | undefined): boolean {
  if (owing <= 0) return false;
  if (!lastOwing || lastOwing <= 0) return true;
  return owing >= lastOwing * 0.5;
}

/** '050-123 4567', '972501234567', '+972 50…' -> '+972501234567'; null when it is not a number. */
export function e164(raw: unknown): string | null {
  if (raw === null || raw === undefined) return null;
  let d = String(raw).replace(/\D/g, "");
  if (d.startsWith("00972")) d = d.slice(5);
  else if (d.startsWith("972")) d = d.slice(3);
  d = d.replace(/^0+/, "");
  return d.length >= 8 && d.length <= 9 ? "+972" + d : null;
}

/** An Israeli mobile: 05X. The payment link goes to WhatsApp, so a mobile is the number to call. */
export function isMobile(phone: string): boolean {
  return /^\+9725\d{8}$/.test(phone);
}

/** 'יעקב דיין - דירה 1' -> 'יעקב דיין', as the residents import cleans OXS's names. */
export function cleanName(name: unknown): string {
  return String(name ?? "").replace(/\s*-\s*דירה\s*\S+\s*$/, "").replace(/\s+/g, " ").trim();
}

export type Payer = { phone: string; name: string; role: "renter" | "owner" };

/** The order of a flat's payers: every mobile before any other number, then a renter before an owner. */
const rankOf = (p: Payer) => (isMobile(p.phone) ? 0 : 2) + (p.role === "renter" ? 0 : 1);

/**
 * Every phone OXS gives for a flat's current payers: renters (the people living there) before
 * owners, and every mobile before any other number. An owner OXS marks inactive is left out.
 */
export function payersOf(row: any): Payer[] {
  const all: Array<Payer & { order: number }> = [];
  const seen = new Set<string>();
  let order = 0;
  const add = (p: any, role: Payer["role"]) => {
    if (!p || p.isActive === false) return;
    const cd = p.contactDetails ?? {};
    const raw: unknown[] = [cd.mobilePhone, cd.phone];
    if (Array.isArray(cd.phones)) {
      for (const x of cd.phones) raw.push(typeof x === "object" && x ? (x.number ?? x.numberOnly) : x);
    }
    for (const r of raw) {
      const phone = e164(r);
      if (!phone || seen.has(phone)) continue;
      seen.add(phone);
      all.push({ phone, name: cleanName(p.firstName), role, order: order++ });
    }
  };
  for (const p of Array.isArray(row?.renters) ? row.renters : []) add(p, "renter");
  for (const p of Array.isArray(row?.owners) ? row.owners : []) add(p, "owner");
  return all.sort((a, b) => rankOf(a) - rankOf(b) || a.order - b.order)
    .map(({ phone, name, role }) => ({ phone, name, role }));
}

/**
 * A flat's phones from its own OXS tenant list (16 Dec 2026, migration 054): the rows
 * scripts/oxs_flat_contacts.py keeps every hour in oxs_flat_contacts for an owed flat whose GET /debts
 * row gives no phone. In payersOf's order, then the list's own (`rank`). A manager counts as an owner:
 * GET /debts lists no managers, and the special payments are the owner's side. Not a phone: left out.
 */
export function contactPayers(rows: Array<Record<string, unknown>>): Payer[] {
  const all: Array<Payer & { order: number }> = [];
  const seen = new Set<string>();
  for (const r of [...rows].sort((a, b) => num(a?.rank) - num(b?.rank))) {
    const phone = e164(r?.phone);
    if (!phone || seen.has(phone)) continue;
    seen.add(phone);
    all.push({ phone, name: cleanName(r?.name), role: r?.role === "renter" ? "renter" : "owner", order: all.length });
  }
  return all.sort((a, b) => rankOf(a) - rankOf(b) || a.order - b.order)
    .map(({ phone, name, role }) => ({ phone, name, role }));
}

/**
 * A flat GET /debts gives no phone for, with the phones its own tenant list gives (contactPayers), so
 * its debt goes on one of them. A flat with a phone of its own keeps only that: the list fills a gap.
 */
export function withContacts(f: Flat, extra: Payer[] | undefined): Flat {
  if (f.payers.length || !extra?.length) return f;
  return { ...f, payers: extra, phones: extra.map((p) => p.phone) };
}

/**
 * Whether a flat whose debt was written with no phone has a payer now (16 Dec), from its tenant list or
 * from a phone added in OXS since. It is written again at once: its totals have not changed, so it is
 * not in the backlog, and without this its debt would reach the Dialer only when they do. `was` is the
 * flat as stored, `payer` the one choosePayer gives now.
 */
export function gainsPhone(
  f: { with_month: number }, was: { phone: string | null } | undefined, payer: Payer | null | undefined,
): boolean {
  return f.with_month > 0 && !!was && !was.phone && !!payer;
}

/**
 * Who the flat's debt is called on: the payer whose phone already holds it (`stored`), else the one
 * that held it under the old estimate (`legacy`), so staff keep calling the number they know; else
 * the first of payersOf's order. Only a phone OXS still lists for the flat is kept.
 */
export function choosePayer(payers: Payer[], stored?: string | null, legacy?: string | null): Payer | null {
  for (const want of [stored, legacy]) {
    const hit = want ? payers.find((p) => p.phone === want) : undefined;
    if (hit) return hit;
  }
  return payers[0] ?? null;
}

/**
 * Who a flat's special payments are called on (10 Dec 2026; Yonatan, via the owner: "ok go build the
 * split in the sandbox"). A special payment (a renovation, a reserve fund) is the owner's to pay, and
 * the monthly payment is whoever lives there; until now the whole flat was on one phone, the renter's
 * first, so a renter was called about the owner's renovation.
 *
 * `monthly` is the payer the monthly payment is on (choosePayer). When that is an owner, the specials
 * stay with them. Otherwise the phone that already holds the specials (`stored`), if OXS still lists
 * it, so staff keep calling the number they know; else the first owner in payersOf's order, a mobile
 * first; else, when OXS lists no owner's phone, the monthly payer, as before.
 */
export function specialPayer(payers: Payer[], monthly: Payer | null, stored?: string | null): Payer | null {
  if (!monthly) return null;
  if (monthly.role === "owner") return monthly;
  const kept = stored && stored !== monthly.phone ? payers.find((p) => p.phone === stored) : undefined;
  return kept ?? payers.find((p) => p.role === "owner") ?? monthly;
}

/**
 * Whether a flat's special payments should be moved now, without waiting for its totals to change:
 * it owes some (`special`, from GET /debts), it was written before (`was.phone`), and they are on
 * another phone than `to` (specialPayer's). `was.special` is where they are when it is not `was.phone`.
 * The sync's first runs after the split goes live move every flat whose specials sit on a renter.
 */
export function specialsMove(
  f: { special: number; with_month: number },
  was: { phone: string | null; special: string | null } | undefined,
  to: string | null | undefined,
): boolean {
  if (!(f.special > 0) || !(f.with_month > 0) || !was?.phone || !to) return false;
  return to !== (was.special ?? was.phone);
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() !== "" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const round2 = (n: number) => Math.round(n * 100) / 100;

/** The totals GET /debts gives a flat, as one string: when it changes, the months are read again. */
export function fingerprint(row: any): string {
  const years = (Array.isArray(row?.regularPaymentsDebt) ? row.regularPaymentsDebt : [])
    .map((y: any) => [num(y?.year), round2(num(y?.debt))]);
  const specials = (Array.isArray(row?.specialPayments) ? row.specialPayments : [])
    .map((s: any) => [String(s?._id ?? ""), round2(num(s?.debt ?? s?.amount))])
    .sort((a: any[], b: any[]) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  // totalDebtWithCurrentMonth since 7 Dec, when this month joined the months written (itemsOf): a flat
  // whose open month changes is read again, and every flat was read once more when it was added.
  return JSON.stringify([
    round2(num(row?.totalDebt)), round2(num(row?.regularPaymentsDebtTotal)),
    round2(num(row?.specialPaymentsDebt)), years, specials, round2(num(row?.totalDebtWithCurrentMonth)),
  ]);
}

/** The year and month in Israel, which is what "this month" means to OXS's payments screen. */
export function israelMonth(at: Date): { y: number; m: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Jerusalem", year: "numeric", month: "2-digit",
  }).formatToParts(at);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value ?? 0);
  return { y: get("year"), m: get("month") };
}

export type Item =
  | { kind: "monthly"; period: string; amount: number }
  | { kind: "special"; ref: string; label: string; amount: number };

/**
 * One flat's debt from its month-by-month detail (GET /apartments/:id/debts?lean=true): each month
 * owed up to and including this one, from every year (`regularPayments[].yearlyVector`, January
 * first, the amount left on that month), and each open special payment (`debt` when partly paid, else
 * `amount`). Later months ("future") are not owed yet. A null detail is a flat that owes nothing.
 * `oxs` is what the detail itself totals, where it says: the lean answer carries no monthly total, so
 * the sync checks the sum against GET /debts' `totalDebtWithCurrentMonth` (agrees(), below).
 *
 * THIS MONTH COUNTS (7 Dec 2026; Yariv: "גם חודש נוכחי באם לא שולם - הוא חוב"). Until then the
 * months stopped before this one, OXS's `totalDebt`, so the Dialer and the debt agent said October
 * and November while OXS's payments screen showed October to December open (#142, 3 Dec; Yariv's own
 * dialer call, 7 Dec). The balance answer already added this month from `with_month` (openThisMonth).
 */
export function itemsOf(detail: any, at: Date): {
  items: Item[]; monthly: number; special: number;
  oxs: { monthly: number | null; special: number | null } | null;
} {
  if (!detail || typeof detail !== "object") return { items: [], monthly: 0, special: 0, oxs: null };
  const { y, m } = israelMonth(at);
  const items: Item[] = [];
  let monthly = 0;
  let special = 0;
  for (const yr of Array.isArray(detail.regularPayments) ? detail.regularPayments : []) {
    const year = Math.trunc(num(yr?.year));
    const vec = Array.isArray(yr?.yearlyVector) ? yr.yearlyVector : [];
    if (!year) continue;
    for (let i = 0; i < 12 && i < vec.length; i++) {
      const v = vec[i];
      if (v === null || v === undefined || v === "future") continue;
      const amount = round2(num(v));
      if (!(amount > 0)) continue;
      const month = i + 1;
      if (year > y || (year === y && month > m)) continue;
      items.push({ kind: "monthly", period: `${year}-${String(month).padStart(2, "0")}-01`, amount });
      monthly += amount;
    }
  }
  for (const s of Array.isArray(detail.specialPayments) ? detail.specialPayments : []) {
    const ref = String(s?._id ?? "").trim();
    const amount = round2(num(s?.debt ?? s?.amount));
    if (!ref || !(amount > 0)) continue;
    items.push({ kind: "special", ref, label: String(s?.description ?? "").replace(/\s+/g, " ").trim(), amount });
    special += amount;
  }
  const has = (k: string) => detail[k] !== undefined && detail[k] !== null;
  return {
    items,
    monthly: round2(monthly),
    special: round2(special),
    oxs: {
      monthly: has("regularPaymentsDebtTotal") ? round2(num(detail.regularPaymentsDebtTotal)) : null,
      special: has("specialPaymentsDebt") ? round2(num(detail.specialPaymentsDebt)) : null,
    },
  };
}

/** The months and special payments written add up to what OXS's list says is owed with this month (to the shekel). */
export function agrees(got: { monthly: number; special: number }, totalDebt: number): boolean {
  return Math.abs(got.monthly + got.special - totalDebt) <= 1;
}

export type Flat = {
  ref: string;
  building_ref: string;
  address: string;
  number: string;
  phones: string[];
  payers: Payer[];
  overdue: number;
  with_month: number;
  /** What the flat's open special payments come to (10 Dec: they go to an owner, specialPayer). */
  special: number;
  fp: string;
};

/** What a GET /debts row's open special payments come to: its total, else the payments added up. */
function specialsOf(row: any): number {
  if (row?.specialPaymentsDebt !== undefined && row?.specialPaymentsDebt !== null) {
    return round2(num(row.specialPaymentsDebt));
  }
  const list = Array.isArray(row?.specialPayments) ? row.specialPayments : [];
  return round2(list.reduce((s: number, x: any) => s + Math.max(0, num(x?.debt ?? x?.amount)), 0));
}

/** One GET /debts row as oxs_debt_seen takes it. `addressOf` is our buildings.address by OXS id. */
export function flatOf(row: any, addressOf: (buildingRef: string) => string | undefined): Flat | null {
  const ref = String(row?.apartmentId ?? row?.apartment?._id ?? "").trim();
  if (!ref) return null;
  const building_ref = String(row?.buildingId ?? "").trim();
  const payers = payersOf(row);
  return {
    ref,
    building_ref,
    address: addressOf(building_ref) ?? String(row?.address ?? "").replace(/\s+/g, " ").trim(),
    number: String(row?.apartment?.number ?? "").trim(),
    phones: payers.map((p) => p.phone),
    payers,
    overdue: round2(num(row?.totalDebt)),
    with_month: round2(num(row?.totalDebtWithCurrentMonth)),
    special: specialsOf(row),
    fp: fingerprint(row),
  };
}

/**
 * What a phone's flats still owe for THIS month, for the balance answer (29 Nov 2026). charges hold
 * OXS's `totalDebt`, the months before this one (itemsOf), which is what the Dialer calls about. A
 * tenant asking what they owe is answered from OXS's payments screen, where this month is open until
 * it is paid: a tenant with November open there was told "אין לך חוב כרגע והכול מאופס" (Yariv,
 * 29 Nov), and 457 of the 779 flats GET /debts listed that day had this month open, 292 of them
 * nothing else. GET /debts gives every flat that owes anything its total with this month
 * (`with_month`), so this month's part is with_month - overdue.
 *
 * Only flats the latest list named (`seen_at` = `latest`): a flat that paid up drops out of the list
 * and keeps its old row. Found by a phone, only flats whose debt is on that phone, the way charges
 * are: the flat's `phone`, else its first payer (payersOf's order). `phone` null means the caller
 * named the flat by building and number (the phone line), and `flats` are that flat's rows: its open
 * month is the flat's, whichever of its residents was found (a flat has a row per renter and owner,
 * and the lookup takes the first). `period` is the month of that list, in Israel, which is "this
 * month" as OXS last read it. `unit`, when the tenant named one, keeps that flat only.
 */
export function openThisMonth(
  flats: Array<Record<string, unknown>>, phone: string | null, latest: string, unit: string | null,
): Array<{ unit: string; period: string; amount: number }> {
  const at = new Date(latest).getTime();
  if (phone === "" || !Number.isFinite(at)) return [];
  const { y, m } = israelMonth(new Date(at));
  const period = `${y}-${String(m).padStart(2, "0")}`;
  const out: Array<{ unit: string; period: string; amount: number }> = [];
  for (const f of flats) {
    if (new Date(String(f?.seen_at ?? "")).getTime() !== at) continue;
    const first = Array.isArray(f?.payers) ? String((f.payers as any[])[0]?.phone ?? "") : "";
    if (phone !== null && (String(f?.phone ?? "") || first) !== phone) continue;
    const number = String(f?.number ?? "").trim();
    if (unit !== null && number !== unit) continue;
    const amount = round2(num(f?.with_month) - num(f?.overdue));
    if (amount > 0) out.push({ unit: number, period, amount });
  }
  return out;
}

/**
 * Each phone's own flat: the one it owes most on. Its building and number become the resident's,
 * where the payment link and the balance lookup look. `phoneOf` is the phone each flat is on.
 * Since 8 Dec a flat that owes only this month counts (`with_month`, migration 048: such flats are on
 * the Dialer now); the most overdue still wins. Since 10 Dec a flat can be on two phones, the monthly
 * payment on one and the special payments on an owner's (specialPayer), so `phoneOf` may give both.
 */
export function homeFlats(
  flats: Flat[], phoneOf: (f: Flat) => string | null | Array<string | null | undefined>,
): Map<string, string> {
  const best = new Map<string, Flat>();
  for (const f of flats) {
    if (!(f.with_month > 0)) continue;
    const got = phoneOf(f);
    for (const phone of new Set(Array.isArray(got) ? got : [got])) {
      if (!phone) continue;
      const have = best.get(phone);
      if (!have || f.overdue > have.overdue || (f.overdue === have.overdue && f.ref < have.ref)) best.set(phone, f);
    }
  }
  return new Map([...best].map(([phone, f]) => [phone, f.ref]));
}
