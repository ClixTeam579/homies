// The dialer's rules (feature 23, 25 Nov 2026), for debt-tools' `dialer-tick`.
//
// The dashboard's /dialer puts tenants who owe in a queue (migration 043); pg_cron posts
// `dialer-tick` here every 15 s while the queue has work, and each tick sends at most one tenant
// to Omni's dialer, only when the bot's line (208) is quiet, and only in calling hours.
//
// Pure on purpose, like route.ts: Node runs scripts/check_dialer_queue.test.ts against it, beside
// the dashboard's own copies in dashboard/lib/dialer-rules.ts, which the dialer test page uses.
// The two must agree; the test holds them side by side.

/** The bot's SIP address on Yariv's Vapi account (Omni's extension 208). A Vapi move changes it. */
export const LINE_208 = "e9f95429-3cbc-42cd-899f-7ac0d9adcd14";

/** Omni's lead API (8 Nov): a Bearer lead token, List 2's campaign id, our external_id, the number. */
export const TOKOMNI_INSERT = "https://api.tokomni.cc/api/v1/dialer/campaign/";

/** How long a tick waits for Tokomni. Under pg_net's 30 s for the tick itself. */
export const TOKOMNI_WAIT_MS = 20_000;

/** Day of the week (0 is Sunday) and the time, in Israel. */
export function israelClock(at: Date): { day: number; hour: number; minute: number } {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "Asia/Jerusalem", weekday: "short", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(at);
  const part = (t: string) => parts.find((p) => p.type === t)?.value ?? "";
  return {
    day: ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(part("weekday")),
    hour: Number(part("hour")),
    minute: Number(part("minute")),
  };
}

/**
 * Omni's dialer rings a lead the moment it lands, at any hour (25 Oct), so this is the only
 * clock: Sunday to Thursday 09:00-19:00, never Friday or Saturday. The dialer test page and
 * scripts/tokomni_lead.py keep the same hours. Since 30 Nov 2026, the owner: no new call to a
 * tenant after 19:00 (it was 20:00), and none on Friday or Saturday (Friday was open until 13:00).
 */
export function inCallingHours(at: Date): boolean {
  const { day, hour } = israelClock(at);
  if (day === 5 || day === 6) return false;
  return hour >= 9 && hour < 19;
}

/**
 * 9 Dec 2026 (migration 049, Yariv: "כל שעתיים"): a next try that falls outside calling hours waits
 * for the next window. The first moment at or after `at` that inCallingHours() allows, on a whole
 * hour: Israel's offset is whole hours either side of the clock change, so a whole UTC hour is a
 * whole Israel hour and the window's 09:00 is always met. Null only if none comes within 8 days.
 */
export function nextCallingStart(at: Date): Date | null {
  const HOUR = 3_600_000;
  if (inCallingHours(at)) return new Date(at.getTime());
  let t = Math.ceil(at.getTime() / HOUR) * HOUR;
  for (let i = 0; i < 24 * 8; i++, t += HOUR) {
    if (inCallingHours(new Date(t))) return new Date(t);
  }
  return null;
}

/** "+972541234567" (residents.phone) in the local form Omni's dialer takes, "0541234567". */
export function localOf(phone: string): string | null {
  const m = /^\+972(\d{8,9})$/.exec(String(phone ?? "").trim());
  return m ? "0" + m[1] : null;
}

/**
 * The lead's external_id: the resident's id, then the moment (UTC, to the second), so a second
 * lead for the same tenant is a new lead to Tokomni. The same as the dialer test page's.
 */
export function externalIdFor(residentId: string | null, at: Date): string {
  const stamp = at.toISOString().replace(/[-:]/g, "").slice(0, 15);
  return `${residentId || "test"}-${stamp}`;
}

/** How many leads Tokomni says went in (`inserted_count`), or null when it does not say. */
export function leadsAdded(body: string): number | null {
  try {
    const j = JSON.parse(String(body ?? "").trim());
    return j && typeof j === "object" && typeof j.inserted_count === "number" ? j.inserted_count : null;
  } catch {
    return null;
  }
}

function firstReason(x: unknown): string {
  const first = Array.isArray(x) ? x[0] : x;
  if (first && typeof first === "object") {
    const o = first as Record<string, unknown>;
    const why = o.reason ?? o.error ?? o.message ?? o.msg;
    return typeof why === "string" ? why : JSON.stringify(first);
  }
  return String(first ?? "");
}

/** Tokomni's answer as one short line, as the dialer test page shows it. */
export function answerText(body: string): string {
  const text = String(body ?? "").trim();
  try {
    const j = JSON.parse(text);
    if (j && typeof j === "object") {
      const count = (x: unknown) => (Array.isArray(x) ? x.length : x ? 1 : 0);
      if (typeof j.inserted_count === "number" || count(j.failed_items) || count(j.blacklisted_items) || count(j.invalid)) {
        const parts: string[] = [];
        if (typeof j.inserted_count === "number") parts.push(`inserted ${j.inserted_count}`);
        if (count(j.blacklisted_items)) parts.push(`blacklisted ${count(j.blacklisted_items)}`);
        if (count(j.failed_items)) parts.push(`failed: ${firstReason(j.failed_items)}`);
        if (count(j.invalid)) parts.push(`invalid: ${firstReason(j.invalid)}`);
        return parts.join(", ").slice(0, 200);
      }
      const msg = j.error_msg ?? j.message ?? j.msg ?? j.error;
      return String(typeof msg === "string" ? msg : JSON.stringify(j)).slice(0, 200);
    }
  } catch {
    // not JSON
  }
  const title = text.match(/<title>([^<]*)<\/title>/i)?.[1];
  return (title ? title.trim() : text).slice(0, 200);
}

/**
 * What a send did, from Tokomni's status and answer. 200 that took the lead is ringing. No
 * answer at all (status 0: a timeout or a dropped connection) is ringing too, because on 16 Nov
 * a lead Tokomni never answered for rang anyway: treated as sent, it holds the line for its two
 * minutes instead of letting a second lead into List 2 behind it. Anything else took nothing.
 */
export function sendResult(status: number, body: string): "ringing" | "failed" {
  if (status === 0) return "ringing";
  return status === 200 && leadsAdded(body) !== 0 ? "ringing" : "failed";
}

/** How long a lead that Tokomni answered with a server error waits for its one resend (052). */
export const TOKOMNI_RESEND_AFTER_MS = 60_000;

/**
 * A refusal that is Tokomni's or the token's, not this lead's (a blacklisted or bad number answers
 * 200 or 400), would refuse every tenant behind it one by one, every 15 s. So it pauses the dialer,
 * and the rest wait until Omni's own check answers as it should (055, pauseStep) or a person presses
 * Resume.
 */
export function pausesDialer(status: number): boolean {
  return status === 401 || status === 403 || status === 404 || status >= 500;
}

/**
 * Migration 052 (13 Dec 2026). At 11:04:57 UTC Tokomni answered a press with "500: 500 Internal Server
 * Error"; the lead failed, the dialer paused, and the tenant waited for a person, while Omni's own
 * check answered as it should at 11:19 UTC. The owner: "build the automatic retry in the sandbox
 * first". So a server error (5xx) on a lead's first send gets one more send, a minute later; a second
 * one pauses the dialer as before. A 401, 403 or 404 (the token or the address) and a 400 (the lead
 * itself) get none: a minute changes nothing about them.
 */
export function resendAfter(status: number, resent: boolean): boolean {
  return !resent && status >= 500 && status <= 599;
}

/**
 * 16 Dec 2026, migration 055 (the owner: "also make the resume automatic as well", after a pause that
 * only needed "המשך" pressed: five tenants in a row had not picked up). A pause ends by itself:
 *  - 'streak' (five first tries, or ten calls, in a row that reached nobody): at the `resume_at` the
 *    claim set when it paused, 30 minutes later. 18 Dec, migration 057 (the owner: "ok build the single
 *    test call restart"): when it had ended by itself last time and no call was answered since, the claim
 *    then checks the line, one call each time it carries on and another half hour when that call reaches
 *    nobody, until one is answered (dialer_state.probe_since). Each is a 'streak' pause like any other;
 *  - 'tokomni' (Omni refused a send): once Omni's own check answers as it should (omniUp), asked every
 *    OMNI_RECHECK_MS in calling hours.
 * A person's "המשך" ends either at any time, as before. A pause with no `resume_at` (one from before
 * 055) waits for a person.
 */
export const OMNI_RECHECK_MS = 10 * 60_000;

/** How long the tick waits for Omni's check: short, as the tick still has its own work to do. */
export const OMNI_CHECK_WAIT_MS = 10_000;

export type PauseState = { paused_at?: string | null; paused_why?: string | null; resume_at?: string | null };

/**
 * What the tick does about a pause now: nothing; end it ("resume"); ask Omni first ("check"); or, for
 * Omni's pause outside calling hours, ask when they open ("later"). `open` is inCallingHours(now).
 */
export function pauseStep(st: PauseState | null | undefined, now: Date, open: boolean): "none" | "resume" | "check" | "later" {
  if (!st?.paused_at || !st.resume_at) return "none";
  const due = Date.parse(st.resume_at);
  if (!Number.isFinite(due) || due > now.getTime()) return "none";
  if (st.paused_why === "streak") return "resume";
  if (st.paused_why === "tokomni") return open ? "check" : "later";
  return "none";
}

/**
 * Omni's own check (their 15 Nov email): POST [] to the lead address answers 400 "No JSON data
 * provided" while their lead API is up; no lead goes in and nobody is rung. A 2xx counts as up too. A
 * 5xx (down), 401, 403 or 404 (the token or the address) and no answer at all do not.
 */
export function omniUp(status: number): boolean {
  return status === 400 || (status >= 200 && status < 300);
}

/** What one send does to its dialer row, and whether the dialer pauses. */
export type AfterSend = {
  row: Record<string, unknown>;
  pause: boolean;
  state: "ringing" | "failed" | "resend";
};

/**
 * The row's fields after Tokomni's answer `status`/`body` to the lead `externalId`. `resent`: this
 * was the lead's second send, or the claim did not say (a database before 052), and there is none
 * after it. A resend waits in the queue as `waiting` with `not_before` a minute ahead, keeping its
 * external_id for the second send, which the claim hands back (052).
 */
export function afterSend(status: number, body: string, externalId: string, resent: boolean, at: Date): AfterSend {
  const answer = status ? `${status}: ${answerText(body)}` : `no answer: ${String(body ?? "").slice(0, 120)}`;
  const why = answer.slice(0, 240);
  if (resendAfter(status, resent)) {
    return {
      row: {
        status: "waiting", not_before: new Date(at.getTime() + TOKOMNI_RESEND_AFTER_MS).toISOString(),
        external_id: externalId, tokomni_status: status, why,
      },
      pause: false,
      state: "resend",
    };
  }
  const result = sendResult(status, body);
  return {
    row: {
      status: result, external_id: externalId, tokomni_status: status || null, why,
      ...(result === "failed" ? { ended_at: at.toISOString() } : {}),
    },
    pause: result === "failed" && pausesDialer(status),
    state: result,
  };
}

/**
 * The bot's line from Vapi's newest calls on it (`GET /call?phoneNumberId=…`): busy while any
 * call has not ended, and otherwise quiet since the newest one ended. No calls at all: quiet
 * since the epoch. A lead still ringing is given up only 90 s after the line went quiet, because
 * while 208 talks to someone else Omni holds our lead and rings it once 208 is free.
 */
export function lineOf(calls: unknown): { busy: boolean; quietSince: string } {
  const list = Array.isArray(calls) ? calls : [];
  const busy = list.some((c: any) => c && String(c.status ?? "") !== "ended");
  let newest = 0;
  for (const c of list as any[]) {
    const at = Date.parse(String(c?.endedAt ?? c?.updatedAt ?? c?.createdAt ?? ""));
    if (Number.isFinite(at) && at > newest) newest = at;
  }
  return { busy, quietSince: new Date(newest).toISOString() };
}
