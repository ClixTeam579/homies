import 'server-only';
import { serverClient } from '@/lib/supabase-server';
import { e164, inCallingHours, localForm } from '@/lib/dialer-rules';
import {
  ACTIVE_STATUSES, dayWindow, groupOwing, noPhoneFlats, skipSummary, type Charge, type DialerCall, type NoPhoneFlat,
  type NoPhoneRow, type Outcome, type Owing,
} from '@/lib/dialer-board';

// The real dialer (feature 23, 25 Nov): the page's reads, and the things a person can do.
//
// A press does not ring anybody from here. It puts the chosen tenants in `dialer_calls` (migration
// 043, `dialer_queue`), and debt-tools sends them to Omni's dialer one at a time, every 15 s while
// the queue has work, only in calling hours and only when the bot's line is quiet. So the page
// never holds a Tokomni token and never waits on Tokomni: what it shows is the queue's own record.
//
// Every write goes through a SECURITY DEFINER function that reads the signed-in email itself
// (auth.jwt()), so "who pressed" cannot be typed in, and the anon key can do none of it.

/** PostgREST hands back at most 1,000 rows a request; the debt list is read whole, a page at a time. */
async function everyRow<Row>(page: (from: number, to: number) => PromiseLike<{ data: Row[] | null; error: any }>) {
  const out: Row[] = [];
  for (let from = 0; from < 20_000; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) throw new Error(String(error.message ?? error));
    out.push(...(data ?? []));
    if (!data || data.length < 1000) break;
  }
  return out;
}

/** Feature 24: how the copy of OXS's debts stands (oxs_debt_state, migration 044). */
export type OxsSync = {
  last_ok_at: string | null; last_run_at: string | null; last_error: string | null;
  backlog: number | null; complete_at: string | null;
};

export type Board = {
  owing: Owing[];
  /** Owed flats OXS has no phone for anywhere (16 Dec, 054): listed so none is invisible. */
  noPhone: NoPhoneFlat[];
  calls: DialerCall[];
  state: {
    paused_at: string | null; paused_why: string | null; last_tick_at: string | null; last_error: string | null;
    /** When the pause ends by itself, or Omni is asked next (16 Dec, migration 055). */
    resume_at: string | null;
    /** Since when it checks the line with one call every half hour; null when it runs normally (18 Dec, 057). */
    probe_since: string | null;
  } | null;
  oxs: OxsSync | null;
  error: string | null;
};

/** Everything the page shows: who owes, the last day and a half of dialer calls, and the pause. */
export async function board(): Promise<Board> {
  const db = serverClient();
  try {
    const since = new Date(Date.now() - 36 * 3600_000).toISOString();
    const [charges, flats, outcomes, recent, active, state, oxs, bare] = await Promise.all([
      everyRow<Charge>((from, to) => db.from('charges')
        .select('resident_id,period,amount,attempts,unit,kind,label,apartment_ref,residents(full_name,building,phone,do_not_call,do_not_call_by,do_not_call_at,payer_role)')
        .eq('status', 'unpaid').gt('amount', 0)
        .order('id', { ascending: true }).range(from, to) as any),
      // Each owed flat's own address (16 Dec, Yonatan: a tenant owing in one building was missing from
      // its list): `residents.building` is one flat per phone, and a payer of two flats in two buildings
      // owes on the one it does not name. A failed read falls back to it rather than hiding the list.
      everyRow<{ apartment_ref: string; address: string | null }>((from, to) => db.from('oxs_debt_flats')
        .select('apartment_ref,address').order('apartment_ref', { ascending: true }).range(from, to) as any)
        .catch(() => []),
      db.from('call_outcomes').select('resident_id,outcome,created_at')
        .order('created_at', { ascending: false }).limit(1000),
      db.from('dialer_calls').select('*').gte('pressed_at', since)
        .order('pressed_at', { ascending: false }).limit(500),
      db.from('dialer_calls').select('*').in('status', [...ACTIVE_STATUSES])
        .order('pressed_at', { ascending: false }).limit(500),
      db.from('dialer_state').select('paused_at,paused_why,last_tick_at,last_error,resume_at,probe_since').eq('id', 1).maybeSingle(),
      // Only a note on the page: a failed read here must not hide the list.
      db.from('oxs_debt_state').select('last_ok_at,last_run_at,last_error,backlog,complete_at').eq('id', 1).maybeSingle(),
      // The owed flats OXS has no phone for (16 Dec, migration 054): a list under the list, so a failed
      // read hides only itself.
      db.from('v_oxs_flats_no_phone').select('apartment_ref,address,number,with_month').limit(5000),
    ]);
    const failed = outcomes.error ?? recent.error ?? active.error ?? state.error;
    if (failed) throw new Error(String(failed.message ?? failed));
    // Active rows are normally today's too; an old one stuck on the line must still show.
    const byId = new Map<string, DialerCall>();
    for (const c of [...((recent.data ?? []) as DialerCall[]), ...((active.data ?? []) as DialerCall[])]) {
      byId.set(c.id, c);
    }
    const calls = [...byId.values()].sort((a, b) => (a.pressed_at < b.pressed_at ? 1 : -1));
    const addressOf = new Map(flats.map((f) => [f.apartment_ref, f.address]));
    const placed = charges.map((c) => ({ ...c, building: addressOf.get(String(c.apartment_ref ?? '')) ?? null }));
    return {
      owing: groupOwing(placed, (outcomes.data ?? []) as Outcome[]),
      noPhone: bare.error ? [] : noPhoneFlats((bare.data ?? []) as NoPhoneRow[], charges),
      calls,
      state: (state.data as Board['state']) ?? null,
      oxs: oxs.error ? null : ((oxs.data as OxsSync) ?? null),
      error: null,
    };
  } catch (e) {
    return { owing: [], noPhone: [], calls: [], state: null, oxs: null, error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

/**
 * The day filter (3 Dec): the dialer's rows around one earlier Israel day, read on their own
 * because board() holds only the last day and a half. The page keeps that day's rows with
 * israelDate(). Never throws.
 */
export async function callsAround(day: string): Promise<{ calls: DialerCall[]; error: string | null }> {
  const { from, to } = dayWindow(day);
  try {
    const db = serverClient();
    const calls = await everyRow<DialerCall>((a, b) => db.from('dialer_calls').select('*')
      .gte('pressed_at', from).lt('pressed_at', to)
      .order('pressed_at', { ascending: false }).order('id', { ascending: true }).range(a, b) as any);
    return { calls, error: null };
  } catch (e) {
    return { calls: [], error: String((e as Error)?.message ?? e).slice(0, 200) };
  }
}

/** A press: these phones into the queue. The outcome goes back in the page's URL. Never throws. */
export async function queueCalls(phones: string[]): Promise<Record<string, string>> {
  const list = [...new Set(phones.map((p) => String(p ?? '').trim()).filter(Boolean))].slice(0, 300);
  if (!list.length) return { r: 'none' };
  // The tick cancels anything outside the hours anyway; refusing here says so at the press.
  if (!inCallingHours(new Date())) return { r: 'hours' };
  try {
    const { data, error } = await serverClient().rpc('dialer_queue', { p_phones: list });
    if (error) return { r: 'db', b: String(error.message ?? '').slice(0, 200) };
    if (data?.error) return { r: 'db', b: String(data.error).slice(0, 200) };
    const skipped = Array.isArray(data?.skipped) ? data.skipped : [];
    return { r: 'queued', n: String(Number(data?.queued ?? 0)), k: String(skipped.length), w: skipSummary(skipped) };
  } catch (e) {
    return { r: 'db', b: String(e).slice(0, 200) };
  }
}

/** Stop: everyone still waiting is cancelled. Never throws. */
export async function stopCalls(): Promise<Record<string, string>> {
  try {
    const { data, error } = await serverClient().rpc('dialer_stop');
    if (error) return { r: 'db', b: String(error.message ?? '').slice(0, 200) };
    return { r: 'stopped', n: String(Number(data ?? 0)) };
  } catch (e) {
    return { r: 'db', b: String(e).slice(0, 200) };
  }
}

/**
 * "Don't call" on one number, or taking it off (17 Dec, migration 056; the owner: "they can cancel
 * themself"). Setting it cancels what is queued for the number; taking it off queues nothing.
 * Never throws.
 */
export async function setDoNotCall(phone: string, on: boolean): Promise<Record<string, string>> {
  const p = String(phone ?? '').trim();
  if (!/^\+\d{8,15}$/.test(p)) return { r: 'dncmissing' };
  try {
    const { data, error } = await serverClient().rpc('dialer_set_do_not_call', { p_phone: p, p_on: on });
    if (error) return { r: 'db', b: String(error.message ?? '').slice(0, 200) };
    if (data?.error) return { r: 'db', b: String(data.error).slice(0, 200) };
    if (!Number(data?.found ?? 0)) return { r: 'dncmissing' };
    return on ? { r: 'dnc', n: String(Number(data?.cancelled ?? 0)) } : { r: 'dncoff' };
  } catch (e) {
    return { r: 'db', b: String(e).slice(0, 200) };
  }
}

/** Resume after the five-in-a-row pause. Never throws. */
export async function resumeCalls(): Promise<Record<string, string>> {
  try {
    const { error } = await serverClient().rpc('dialer_resume');
    if (error) return { r: 'db', b: String(error.message ?? '').slice(0, 200) };
    return { r: 'resumed' };
  } catch (e) {
    return { r: 'db', b: String(e).slice(0, 200) };
  }
}

/**
 * Feature 24: what OXS says this number owes, now. debt-tools reads the flats on which OXS lists the
 * number as a payer and writes their debt onto it (`oxs-debts-phone`), so the call that follows is
 * about OXS's figure of this moment. The function's own secret, server side only.
 */
async function oxsLookup(phone: string): Promise<{ ok: boolean; owed: number; error?: string }> {
  const base = String(process.env.NEXT_PUBLIC_SUPABASE_URL ?? '').replace(/\/+$/, '');
  const secret = process.env.TOOL_SECRET ?? '';
  if (!base || !secret) return { ok: false, owed: 0, error: 'not set up' };
  try {
    const res = await fetch(`${base}/functions/v1/debt-tools`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-homies-secret': secret },
      body: JSON.stringify({ message: { type: 'oxs-debts-phone', phone } }),
      cache: 'no-store',
      signal: AbortSignal.timeout(25_000),
    });
    const d = await res.json().catch(() => null);
    if (!res.ok || !d) return { ok: false, owed: 0, error: `HTTP ${res.status}` };
    if (!d.ok) return { ok: false, owed: 0, error: String(d.error ?? 'oxs').slice(0, 120) };
    return { ok: true, owed: Number(d.owed) || 0 };
  } catch (e) {
    return { ok: false, owed: 0, error: String((e as Error)?.message ?? e).slice(0, 120) };
  }
}

/**
 * A number typed on the page: its debt read from OXS now, then queued like a row's Call. A number
 * OXS lists with nothing overdue is not queued: Michael would have nothing to call about. Never throws.
 */
export async function callNumber(typed: string): Promise<Record<string, string>> {
  const local = localForm(typed);
  if (!local) return { r: 'badnumber' };
  if (!inCallingHours(new Date())) return { r: 'hours' };
  const phone = e164(local);
  const looked = await oxsLookup(phone);
  if (!looked.ok) return { r: 'oxs', b: looked.error ?? '' };
  if (!(looked.owed > 0)) return { r: 'nodebt', p: local };
  return queueCalls([phone]);
}
