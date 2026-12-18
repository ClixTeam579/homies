// Migration 055 (16 Dec 2026), the Dialer's pause ending by itself, and 057 (18 Dec), its check of the
// line with one call every half hour, played on the real SQL: 043, 049, 052, 055 and 057 as they are in
// supabase/, in PGlite (Postgres in WebAssembly, in memory), with the tick's side done by dialer.ts's own
// pauseStep. The owner: "also make the resume automatic as well", then "ok build the single test call
// restart". Nothing here reaches the live database, Omni or Vapi.
//
//   PGLITE_DIR=<a folder where `npm install @electric-sql/pglite` ran> node --test scripts/check_dialer_autoresume_sql.test.ts
//
// Without PGLITE_DIR (CI) every test here is skipped; scripts/check_dialer_queue.test.ts holds
// pauseStep and omniUp on their own. The stubs are check_dialer_resend_sql.test.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import * as tick from "../supabase/functions/debt-tools/dialer.ts";

const dir = process.env.PGLITE_DIR ?? "";
let PGlite: any = null;
if (dir) {
  try {
    ({ PGlite } = await import(pathToFileURL(join(dir, "node_modules", "@electric-sql", "pglite", "dist", "index.js")).href));
  } catch (e) {
    console.error("PGLITE_DIR is set but PGlite did not load:", String(e));
  }
}
const skip = PGlite ? false : "PGLITE_DIR not set: the SQL sandbox runs only where PGlite is installed";

const file = (name: string) => readFileSync(new URL(`../supabase/${name}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");

const STUBS = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$$;
create schema cron;
create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
create table residents (id uuid primary key default gen_random_uuid(), phone text, full_name text,
  handed_over boolean not null default false, do_not_call boolean not null default false);
create table interactions (id uuid primary key default gen_random_uuid());
create table charges (id uuid primary key default gen_random_uuid(), resident_id uuid references residents (id),
  period text, kind text not null default 'monthly', amount numeric, status text not null default 'unpaid',
  attempts integer not null default 0, last_call_at timestamptz);
create table call_outcomes (id uuid primary key default gen_random_uuid(), resident_id uuid, outcome text,
  attempt integer, interaction_id uuid, created_at timestamptz not null default now());
create view v_debt_call_queue_person as
  select r.phone, r.id as resident_id, r.full_name, sum(c.amount) as amount, max(c.attempts) + 1 as attempt
    from residents r join charges c on c.resident_id = r.id
   where c.status = 'unpaid' and c.amount > 0 and (c.period is not null or c.kind = 'special')
     and c.attempts < 4 and not r.do_not_call
   group by r.phone, r.id, r.full_name;
`;

function pressCall(): string {
  const m = file("024_press_call.sql").match(/create or replace function press_call\(p_phone text\)[\s\S]*?\n\$\$;/);
  assert.ok(m, "024's press_call");
  return m![0];
}

const MIGRATIONS = ["043_dialer.sql", "049_dialer_redial.sql", "052_dialer_resend.sql", "055_dialer_auto_resume.sql",
                    "057_dialer_probe.sql"];

/** A database with the migrations up to, but not including, `before` (all of them by default). */
async function fresh(before = "") {
  const db = new PGlite();
  await db.exec(STUBS);
  await db.exec(pressCall());
  for (const f of MIGRATIONS) {
    if (f === before) break;
    await db.exec(file(f));
  }
  return db;
}

/** A tenant who owes, waiting in the queue: what makes the claim look at the streak at all. */
async function waiting(db: any, phone = "+972541111111") {
  const { rows: [r] } = await db.query(`insert into residents (phone, full_name) values ($1, 'A') returning id`, [phone]);
  await db.query(`insert into charges (resident_id, period, amount) values ($1, '2026-11', 500)`, [r.id]);
  await db.query(`insert into dialer_calls (phone, resident_id, status) values ($1, $2, 'waiting')`, [phone, r.id]);
}

/** `n` first tries that reached nobody (or `done`: someone answered), sent after everything before. */
async function sent(db: any, n: number, status = "no_answer") {
  for (let i = 0; i < n; i++) {
    // PGlite's clock counts milliseconds: a moment between calls keeps their order, as live.
    await new Promise((done) => setTimeout(done, 2));
    await db.query(`insert into dialer_calls (phone, status, sent_at, ended_at) values ($1, $2, clock_timestamp(), clock_timestamp())`,
      [`+97250000${String(Math.floor(Math.random() * 1e4)).padStart(4, "0")}`, status]);
  }
}

async function claim(db: any) {
  const { rows: [c] } = await db.query(`select dialer_claim_next() as c`);
  return c.c;
}

async function state(db: any) {
  const { rows: [s] } = await db.query(`select paused_at, paused_why, resume_at, resumed_at, resumed_by, probe_since
                                         from dialer_state where id = 1`);
  return s;
}

/** The clock reaches resume_at. */
async function timeComes(db: any) {
  await db.query(`update dialer_state set resume_at = now() - interval '1 second' where id = 1 and resume_at is not null`);
}

/** debt-tools' side: pauseStep on the row as read, then dialer_auto_resume when it says so. */
async function tickEnds(db: any, open = true, omniStatus = 400) {
  const st = await state(db);
  const view = {
    paused_at: st.paused_at ? new Date(st.paused_at).toISOString() : null, paused_why: st.paused_why,
    resume_at: st.resume_at ? new Date(st.resume_at).toISOString() : null,
  };
  const step = tick.pauseStep(view, new Date(), open);
  if (step === "none" || step === "later") return { step, ended: false };
  if (step === "check" && !tick.omniUp(omniStatus)) return { step, ended: false };
  const { rows: [r] } = await db.query(`select dialer_auto_resume($1) as ok`, [view.paused_why]);
  // Live, the next tick sends, 15 s later. PGlite's clock counts milliseconds, so without a moment here
  // a call could carry the very time the pause ended, and count as sent before it.
  if (r.ok) await new Promise((done) => setTimeout(done, 5));
  return { step, ended: r.ok as boolean };
}

const minutesFromNow = (at: Date) => (new Date(at).getTime() - Date.now()) / 60_000;

test("five in a row: the pause ends by itself 30 minutes later, and not before", { skip }, async () => {
  const db = await fresh();
  await waiting(db);
  await sent(db, 5);
  assert.equal((await claim(db)).state, "paused");
  let s = await state(db);
  assert.equal(s.paused_why, "streak");
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1, `resume_at ${s.resume_at}`);
  // Before its time: the tick leaves it, and the database refuses an early end too.
  assert.deepEqual(await tickEnds(db), { step: "none", ended: false });
  const { rows: [early] } = await db.query(`select dialer_auto_resume('streak') as ok`);
  assert.equal(early.ok, false);
  // Its time comes: ended by itself, counted again from now, and the waiting tenant is sent.
  await timeComes(db);
  assert.deepEqual(await tickEnds(db), { step: "resume", ended: true });
  s = await state(db);
  assert.equal(s.paused_at, null);
  assert.equal(s.resume_at, null);
  assert.equal(s.resumed_by, "auto");
  assert.equal((await claim(db)).state, "send");
});

/** The call the claim sent ends: `no_answer` (nobody) or `done` (answered). */
async function ends(db: any, id: string, status: string) {
  await db.query(`update dialer_calls set status = $2, ended_at = clock_timestamp() where id = $1`, [id, status]);
}

test("paused again after ending by itself, nobody answered in between: one call every half hour until one is answered", { skip }, async () => {
  const db = await fresh();
  await waiting(db, "+972541111111");
  await sent(db, 5);
  await claim(db);
  await timeComes(db);
  await tickEnds(db);
  await sent(db, 5);
  assert.equal((await claim(db)).state, "paused");
  let s = await state(db);
  assert.equal(s.paused_why, "streak");
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1, `half an hour, not the next day: ${s.resume_at}`);
  assert.ok(s.probe_since, "the check of the line began");
  // Its time comes: one call goes, the next one in the queue.
  await timeComes(db);
  assert.deepEqual(await tickEnds(db), { step: "resume", ended: true });
  await waiting(db, "+972542222222");
  const first = await claim(db);
  assert.equal(first.state, "send");
  assert.equal((await claim(db)).state, "busy", "one call at a time, as always");
  // It reaches nobody: another half hour, before the second tenant is rung (055 sent four more).
  await ends(db, first.id, "no_answer");
  assert.equal((await claim(db)).state, "paused");
  s = await state(db);
  assert.equal(s.paused_why, "streak");
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1, `resume_at ${s.resume_at}`);
  assert.ok(s.probe_since, "still checking");
  // Half an hour later, the second tenant's call is the check. Answered: back to normal.
  await timeComes(db);
  assert.deepEqual(await tickEnds(db), { step: "resume", ended: true });
  const second = await claim(db);
  assert.equal(second.state, "send");
  assert.notEqual(second.id, first.id);
  await ends(db, second.id, "done");
  assert.equal((await claim(db)).state, "idle", "nobody else waits, and no pause");
  s = await state(db);
  assert.equal(s.paused_at, null);
  assert.equal(s.probe_since, null, "a call answered ends the check");
  // Normal again: the next streak pauses half an hour, with no check.
  await waiting(db, "+972543333333");
  await sent(db, 5);
  assert.equal((await claim(db)).state, "paused");
  s = await state(db);
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1);
  assert.equal(s.probe_since, null);
});

test("checking the line with nobody waiting: the half hour starts when the call ends", { skip }, async () => {
  const db = await fresh();
  await waiting(db, "+972541111111");
  await sent(db, 5);
  await claim(db);
  await timeComes(db);
  await tickEnds(db);
  await sent(db, 5);
  await claim(db);
  await timeComes(db);
  await tickEnds(db);
  const only = await claim(db);
  assert.equal(only.state, "send");
  await ends(db, only.id, "no_answer");
  // The queue is empty, and the pause starts now all the same: a call pressed in ten minutes waits for it.
  assert.equal((await claim(db)).state, "paused");
  assert.ok(Math.abs(minutesFromNow((await state(db)).resume_at) - 30) < 1);
});

test("someone answered after it ended by itself: the next pause is 30 minutes again", { skip }, async () => {
  const db = await fresh();
  await waiting(db);
  await sent(db, 5);
  await claim(db);
  await timeComes(db);
  await tickEnds(db);
  await sent(db, 1, "done");
  await sent(db, 5);
  assert.equal((await claim(db)).state, "paused");
  const s = await state(db);
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1);
  assert.equal(s.probe_since, null, "no check: a call was answered since it carried on");
});

test("a person's Resume ends any pause at once, and the check of the line, and the next pause is 30 minutes", { skip }, async () => {
  const db = await fresh();
  await waiting(db);
  await sent(db, 5);
  await claim(db);
  await timeComes(db);
  await tickEnds(db);
  await sent(db, 5);
  await claim(db);                                   // the check's pause
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ email: "staff@example.com" })]);
  await db.query(`select dialer_resume()`);
  let s = await state(db);
  assert.equal(s.paused_at, null);
  assert.equal(s.resume_at, null);
  assert.equal(s.resumed_by, "person");
  assert.equal(s.probe_since, null);
  await sent(db, 5);
  assert.equal((await claim(db)).state, "paused");
  s = await state(db);
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1, "a person resumed last, so half an hour");
  assert.equal(s.probe_since, null, "and no check");
});

test("Omni's refusal: ended only once their check answers as it should, and only that kind of pause", { skip }, async () => {
  const db = await fresh();
  await db.query(`update dialer_state set paused_at = now(), paused_why = 'tokomni', resume_at = now() + interval '10 minutes' where id = 1`);
  assert.deepEqual(await tickEnds(db), { step: "none", ended: false });
  await timeComes(db);
  assert.deepEqual(await tickEnds(db, true, 500), { step: "check", ended: false });
  assert.deepEqual(await tickEnds(db, false, 400), { step: "later", ended: false });
  const { rows: [wrong] } = await db.query(`select dialer_auto_resume('streak') as ok`);
  assert.equal(wrong.ok, false, "a streak end never ends Omni's pause");
  assert.deepEqual(await tickEnds(db, true, 400), { step: "check", ended: true });
  const s = await state(db);
  assert.equal(s.paused_at, null);
  assert.equal(s.resumed_by, "auto");
});

test("a pause from before 055 (no resume_at) waits for a person", { skip }, async () => {
  const db = await fresh();
  await db.query(`update dialer_state set paused_at = now() - interval '2 hours', paused_why = 'streak' where id = 1`);
  assert.deepEqual(await tickEnds(db), { step: "none", ended: false });
  const { rows: [r] } = await db.query(`select dialer_auto_resume('streak') as ok`);
  assert.equal(r.ok, false);
});

test("057 applied over a next-day pause: it becomes the check's half hour; a half-hour pause is left as it is", { skip }, async () => {
  const db = await fresh("057_dialer_probe.sql");
  await db.query(`update dialer_state set paused_at = now(), paused_why = 'streak',
                    resume_at = (dialer_israel_day(now()) + 1)::timestamp at time zone 'Asia/Jerusalem' where id = 1`);
  await db.exec(file("057_dialer_probe.sql"));
  let s = await state(db);
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 30) < 1, `resume_at ${s.resume_at}`);
  assert.ok(s.probe_since);
  const db2 = await fresh("057_dialer_probe.sql");
  await db2.query(`update dialer_state set paused_at = now(), paused_why = 'streak', resume_at = now() + interval '20 minutes' where id = 1`);
  await db2.exec(file("057_dialer_probe.sql"));
  s = await state(db2);
  assert.ok(Math.abs(minutesFromNow(s.resume_at) - 20) < 1);
  assert.equal(s.probe_since, null);
});
