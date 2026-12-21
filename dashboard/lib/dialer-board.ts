// The dialer page's list (feature 23), with no imports, so scripts/check_dialer_queue.test.ts runs
// it under plain Node.
//
// One row per phone number, because one ring reaches everyone on it: a couple on one phone is
// one call, and an owner of two flats hears both in it (the debt agent is given every flat the
// number owes on, feature 14). What the page shows is what the press is about; whether the call
// may still go out is decided again when it is sent (press_call, migration 024), so nothing here
// is the gate.

export const MAX_TRIES = 4;

/** The statuses that hold a place in the queue or on the line. */
export const ACTIVE_STATUSES = ['waiting', 'sending', 'ringing', 'answered'] as const;
/** The statuses that mean the phone rang (or was sent to ring) today. */
export const RANG_STATUSES = ['ringing', 'answered', 'done', 'no_answer'] as const;

export type Charge = {
  resident_id: string; period: string | null; amount: number | string; attempts: number | null; unit: string | null;
  /** Feature 24: 'special' is an open special payment (תשלום מיוחד), which has no month. */
  kind?: string | null; label?: string | null;
  /** The owed flat's OXS id, and its address from `oxs_debt_flats` (16 Dec); the row's building when given. */
  apartment_ref?: string | null; building?: string | null;
  residents: {
    full_name: string | null; building: string | null; phone: string | null; do_not_call: boolean | null;
    /** 056 (17 Dec): who last set or took off "don't call" from the page, and when. */
    do_not_call_by?: string | null; do_not_call_at?: string | null;
    /** 051's residents.payer_role, OXS's payerType copied every hour: renter, owner or manager, or null. */
    payer_role?: string | null;
  } | null;
};

export type Outcome = { resident_id: string | null; outcome: string; created_at: string };

export type DialerCall = {
  id: string; phone: string; name: string | null; status: string; why: string | null;
  pressed_by: string | null; pressed_at: string; sent_at: string | null; answered_at: string | null;
  ended_at: string | null; outcome: string | null; interaction_id: string | null; attempt: number | null;
  amount: number | string | null;
  /** Migration 049 (9 Dec): a next try after a call that reached nobody, and when it is due. */
  not_before?: string | null; redial_of?: string | null;
};

/** Migration 049: a next try waiting for its time (two hours after the last, inside calling hours). */
export const SCHEDULED = 'scheduled';

export type Owing = {
  phone: string;
  name: string;
  buildings: string[];
  units: string[];
  owed: number;
  /** The months of the monthly payment still open, "YYYY-MM", earlier years included. */
  months: string[];
  /** What of `owed` is special payments (a renovation, a reserve fund), and their names. */
  special: number;
  specials: string[];
  /** The most tries any open month has had. */
  tries: number;
  /** Some open month has had fewer than four tries. */
  callable: boolean;
  dnc: boolean;
  /** Who marked it "don't call" on the page, and when (056); null when set before 056 or by hand. */
  dncBy: string | null;
  dncAt: string | null;
  last: Outcome | null;
  /**
   * Renter, owner or manager in OXS, each once, for everyone owing on this number. The owner, 13 Dec, of
   * this list: "this does not show the tenant or the landlord tho". Empty when OXS gave no role.
   */
  roles: string[];
};

/** The date in Israel, YYYY-MM-DD: what "today" means on this page and in migration 043. */
export function israelDate(at: Date | string): string {
  const d = typeof at === 'string' ? new Date(at) : at;
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jerusalem', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(d);
}

// ---- the day filter (3 Dec) ---------------------------------------------------------------------
// The owner: "we dont have a day filter on the dashboard so we cant see how many we called
// yesterday". The cards and the calls under the list follow the day in the URL (?day=YYYY-MM-DD);
// what may be pressed now (blockOf, todayByPhone) stays on today whatever day is shown.

/** YYYY-MM-DD as a real calendar day, or null. Date() rolls 2026-02-30 over to 2 March. */
function calendarDay(day: string): Date | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;
  const d = new Date(`${day}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== day ? null : d;
}

/** The calendar day `n` days from `day` (both YYYY-MM-DD). */
export function shiftDay(day: string, n: number): string {
  const d = calendarDay(day);
  if (!d) return day;
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}

/** The day the page shows: the URL's, if it is a real day and not after today; else today. */
export function pickDay(raw: string | undefined, today: string): string {
  const s = String(raw ?? '').trim();
  if (!calendarDay(s)) return today;
  return s > today ? today : s;
}

/**
 * A UTC window holding the whole of one Israel day with room on both sides (Israel is UTC+2 or
 * UTC+3): the query reads this, and israelDate() then keeps the day's own rows.
 */
export function dayWindow(day: string): { from: string; to: string } {
  return { from: `${shiftDay(day, -1)}T12:00:00Z`, to: `${shiftDay(day, 1)}T12:00:00Z` };
}

/**
 * The cards' numbers for one Israel day: the calls sent to ring that day, how many were picked
 * up (talking or done) and how many were not. Skipped, refused and cancelled rows never rang.
 */
export function dayCounts(calls: DialerCall[], day: string): { called: number; answered: number; noAnswer: number } {
  const rang = calls.filter((c) => c.sent_at && israelDate(c.sent_at) === day
    && (RANG_STATUSES as readonly string[]).includes(c.status));
  return {
    called: rang.length,
    answered: rang.filter((c) => c.status === 'answered' || c.status === 'done').length,
    noAnswer: rang.filter((c) => c.status === 'no_answer').length,
  };
}

/**
 * Everyone who owes, one row per phone, largest first. `charges` are unpaid ones with an amount;
 * `outcomes` are call_outcomes, newest first (the first per resident is their last call).
 */
export function groupOwing(charges: Charge[], outcomes: Outcome[] = []): Owing[] {
  const lastOf = new Map<string, Outcome>();
  for (const o of outcomes) if (o.resident_id && !lastOf.has(o.resident_id)) lastOf.set(o.resident_id, o);

  type Acc = Owing & { byResident: Map<string, number>; residents: Set<string> };
  const rows = new Map<string, Acc>();
  for (const c of charges) {
    const phone = String(c.residents?.phone ?? '').trim();
    const amount = Number(c.amount);
    if (!phone || !Number.isFinite(amount) || amount <= 0) continue;
    const row: Acc = rows.get(phone) ?? {
      phone, name: '', buildings: [], units: [], owed: 0, months: [], special: 0, specials: [], tries: 0, callable: false,
      dnc: false, dncBy: null, dncAt: null, last: null, roles: [], byResident: new Map(), residents: new Set(),
    };
    row.owed += amount;
    row.byResident.set(c.resident_id, (row.byResident.get(c.resident_id) ?? 0) + amount);
    row.residents.add(c.resident_id);
    if (c.kind === 'special') {
      row.special += amount;
      const label = String(c.label ?? '').replace(/\s+/g, ' ').trim();
      if (label && !row.specials.includes(label)) row.specials.push(label);
    } else {
      const m = String(c.period ?? '').slice(0, 7);
      if (m && !row.months.includes(m)) row.months.push(m);
    }
    const unit = String(c.unit ?? '').trim();
    if (unit && !row.units.includes(unit)) row.units.push(unit);
    // The flat's own building first: the resident row names one flat per phone, which need not be this one.
    const building = String(c.building || c.residents?.building || '').trim();
    if (building && !row.buildings.includes(building)) row.buildings.push(building);
    const tries = Number(c.attempts ?? 0) || 0;
    row.tries = Math.max(row.tries, tries);
    if (tries < MAX_TRIES) row.callable = true;
    if (c.residents?.do_not_call) {
      row.dnc = true;
      if (c.residents.do_not_call_by && !row.dncBy) {
        row.dncBy = c.residents.do_not_call_by;
        row.dncAt = c.residents.do_not_call_at ?? null;
      }
    }
    const role = String(c.residents?.payer_role ?? '').trim();
    if (role && !row.roles.includes(role)) row.roles.push(role);
    rows.set(phone, row);
    // The name is the one who owes the most on this number, as dialer_queue shows it.
    const top = [...row.byResident.entries()].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))[0]?.[0];
    if (top === c.resident_id) row.name = String(c.residents?.full_name ?? '').trim() || row.name;
  }

  const out: Owing[] = [];
  for (const row of rows.values()) {
    let last: Outcome | null = null;
    for (const id of row.residents) {
      const o = lastOf.get(id);
      if (o && (!last || o.created_at > last.created_at)) last = o;
    }
    const { byResident: _b, residents: _r, ...rest } = row;
    out.push({ ...rest, months: [...rest.months].sort(), last });
  }
  return out.sort((a, b) => b.owed - a.owed || (a.phone < b.phone ? -1 : 1));
}

/**
 * The newest dialer row per phone pressed on `day` (Israel date), for the list's "today" column.
 * A call cancelled by "don't call" (why 'dnc', 056) is left out: while the mark is on, the row says
 * so itself, and once "Allow calls" takes it off, that call must not read as if it were still on.
 */
export function todayByPhone(calls: DialerCall[], day: string): Map<string, DialerCall> {
  const out = new Map<string, DialerCall>();
  for (const c of calls) {
    if (israelDate(c.pressed_at) !== day) continue;
    if (c.status === 'cancelled' && c.why === 'dnc') continue;
    const have = out.get(c.phone);
    if (!have || c.pressed_at > have.pressed_at) out.set(c.phone, c);
  }
  return out;
}

/**
 * Whether a row's box can be ticked, and if not, why: the same reasons the press would be
 * refused for (dialer_queue), shown before anyone presses.
 */
export function blockOf(row: Owing, today: DialerCall | undefined, day: string): string | null {
  if (row.dnc) return 'dnc';
  if (!row.callable) return 'tries';
  if (today && ((ACTIVE_STATUSES as readonly string[]).includes(today.status) || today.status === SCHEDULED)) {
    return 'queued';
  }
  if (today && (RANG_STATUSES as readonly string[]).includes(today.status)
      && today.sent_at && israelDate(today.sent_at) === day) return 'today';
  return null;
}

/** "today:2,paid:1" from dialer_queue's skipped list, for the page's notice. */
export function skipSummary(skipped: Array<{ why?: string }>): string {
  const counts = new Map<string, number>();
  for (const s of skipped) {
    const k = String(s?.why ?? 'other');
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return [...counts.entries()].map(([k, n]) => `${k}:${n}`).join(',');
}

/** The reverse, for the notice: [["today", 2], ["paid", 1]]. Unknown words are kept as they are. */
export function parseSummary(s: string | undefined): Array<[string, number]> {
  return String(s ?? '').split(',').flatMap((part) => {
    const [k, n] = part.split(':');
    const count = Number(n);
    return k && Number.isFinite(count) && count > 0 ? [[k, count] as [string, number]] : [];
  });
}

/**
 * The months a row owes as a short range, "Jul–Oct 2026" or "יולי–אוקטובר 2026", and every month
 * for the tooltip. A list of ten "2026-01, 2026-02, …" set the whole table's width (25 Nov); the
 * count beside the range (the page's own words) still says when there are gaps in it.
 */
export function monthRange(months: string[], locale: 'he' | 'en'): { range: string; full: string } {
  const sorted = [...new Set(months)].filter((m) => /^\d{4}-\d{2}$/.test(m)).sort();
  if (!sorted.length) return { range: '', full: '' };
  const name = (m: string, withYear: boolean) => new Intl.DateTimeFormat(locale === 'he' ? 'he-IL' : 'en-GB', {
    month: locale === 'he' ? 'long' : 'short', ...(withYear ? { year: 'numeric' as const } : {}), timeZone: 'UTC',
  }).format(new Date(`${m}-01T00:00:00Z`));
  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const range = first === last ? name(first, true)
    : first.slice(0, 4) === last.slice(0, 4) ? `${name(first, false)}–${name(last, false)} ${last.slice(0, 4)}`
    : `${name(first, true)} – ${name(last, true)}`;
  return { range, full: sorted.map((m) => name(m, true)).join(', ') };
}

/** Matches a search box against a row: name, building or flat, or the phone's digits. */
export function matches(row: Owing, q: string): boolean {
  const s = q.trim().toLowerCase();
  if (!s) return true;
  const digits = s.replace(/\D/g, '');
  if (digits.length >= 3) {
    const phone = row.phone.replace(/\D/g, '');
    const local = phone.startsWith('972') ? '0' + phone.slice(3) : phone;
    if (phone.includes(digits) || local.includes(digits)) return true;
  }
  return [row.name, ...row.buildings, ...row.units].some((v) => v.toLowerCase().includes(s));
}

// ---- the role filter (21 Dec) -------------------------------------------------------------------
// Yariv: "איך מתקדם הפרדת החייבים מבעלי הדירה / שוכרים לפי בחירה ? (בבוט)"; the owner: "ok build the
// owner or renter filter in the dialer". ?role=owner or ?role=renter keeps the numbers someone owes on
// with that role in OXS (051's payer_role, the list's "שוכר או בעלים" column). A number owing as both, an
// owner of one flat and the renter of another, is under both, and its call is about all it owes, as
// every call is. A property manager, or a number OXS gave no role for, is under All only. A press sends
// only the boxes ticked on the page, so the filter is also who gets called.

export const ROLE_FILTERS = ['owner', 'renter'] as const;
export type RoleFilter = 'all' | (typeof ROLE_FILTERS)[number];

/** The URL's role, if the filter knows it; else all. */
export function pickRole(raw: string | undefined): RoleFilter {
  const s = String(raw ?? '').trim();
  return (ROLE_FILTERS as readonly string[]).includes(s) ? (s as RoleFilter) : 'all';
}

/** A row is under the filter when someone owing on its number has that role in OXS. */
export function roleMatches(row: Pick<Owing, 'roles'>, role: RoleFilter): boolean {
  return role === 'all' || row.roles.includes(role);
}

/** An owed flat OXS has no phone for anywhere (16 Dec, migration 054's v_oxs_flats_no_phone). */
export type NoPhoneRow = { apartment_ref: string; address: string | null; number: string | null; with_month: number | string | null };
export type NoPhoneFlat = { ref: string; building: string; unit: string; owed: number };

/**
 * The owed flats nobody can be called about, for the list under the Dialer's (16 Dec, the owner: "we dont
 * need to edit it all the time we need to find a solution for that"): those OXS has no phone for, less any
 * an unpaid charge still puts on a phone, which are on the list above. By building, then flat. `owed`
 * includes this month, as the Dialer's amounts do (itemsOf, 7 Dec).
 */
export function noPhoneFlats(rows: NoPhoneRow[], charges: Array<{ apartment_ref?: string | null }>): NoPhoneFlat[] {
  const listed = new Set(charges.map((c) => String(c.apartment_ref ?? '')).filter(Boolean));
  return rows
    .filter((r) => r.apartment_ref && !listed.has(r.apartment_ref))
    .map((r) => ({
      ref: r.apartment_ref, building: String(r.address ?? '').trim(), unit: String(r.number ?? '').trim(),
      owed: Math.round(Number(r.with_month ?? 0) * 100) / 100,
    }))
    .filter((f) => f.owed > 0)
    .sort((a, b) => a.building.localeCompare(b.building, 'he')
      || a.unit.localeCompare(b.unit, 'he', { numeric: true }) || a.ref.localeCompare(b.ref));
}

/** The search box against a flat with no phone: its building or its number. */
export function flatMatches(f: NoPhoneFlat, q: string): boolean {
  const s = q.trim().toLowerCase();
  return !s || f.building.toLowerCase().includes(s) || f.unit.toLowerCase() === s;
}
