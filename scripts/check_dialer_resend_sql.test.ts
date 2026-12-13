// Migration 052 (13 Dec 2026), the dialer's resend after a server error from Tokomni, played on the
// real SQL: 043, 049 and 052 as they are in supabase/, loaded into PGlite (Postgres in WebAssembly, in
// memory), with the tick's side done by dialer.ts's own afterSend. The owner: "build the automatic
// retry in the sandbox first". Nothing here reaches the live database, Omni or Vapi.
//
//   PGLITE_DIR=<a folder where `npm install @electric-sql/pglite` ran> node --test scripts/check_dialer_resend_sql.test.ts
//
// Without PGLITE_DIR (CI) every test here is skipped; scripts/check_dialer_queue.test.ts holds the
// same rules on the text of the files.
//
// What the database around the dialer has is stubbed to the columns the dialer reads: residents,
// charges, call_outcomes, interactions, v_debt_call_queue_person (044's predicate, flattened), 024's
// press_call word for word, auth.jwt() as Supabase defines it, and cron.schedule as a no-op (the tick
// job's text is never run here).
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

/** 024's press_call, as it is in the file. */
function pressCall(): string {
  const m = file("024_press_call.sql").match(/create or replace function press_call\(p_phone text\)[\s\S]*?\n\$\$;/);
  assert.ok(m, "024's press_call");
  return m![0];
}

const T0 = new Date("2026-12-13T11:04:57Z");
const PERSON = { email: "staff@example.com" };

async function fresh() {
  const db = new PGlite();
  await db.exec(STUBS);
  await db.exec(pressCall());
  for (const f of ["043_dialer.sql", "049_dialer_redial.sql", "052_dialer_resend.sql"]) await db.exec(file(f));
  return db;
}

async function asPerson(db: any) {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(PERSON)]);
}

/** A tenant who owes one month, pressed on the Dialer page: one waiting lead. */
async function pressed(db: any, phone = "+972541111111", name = "A") {
  const { rows: [r] } = await db.query(`insert into residents (phone, full_name) values ($1, $2) returning id`, [phone, name]);
  await db.query(`insert into charges (resident_id, period, amount) values ($1, '2026-11', 500)`, [r.id]);
  await asPerson(db);
  const { rows: [q] } = await db.query(`select dialer_queue(array[$1]) as q`, [phone]);
  assert.equal(q.q.queued, 1, JSON.stringify(q.q));
  return r.id as string;
}

async function claim(db: any) {
  const { rows: [c] } = await db.query(`select dialer_claim_next() as c`);
  return c.c;
}

/** The tick's write after Tokomni's answer, as debt-tools does it: afterSend's row on the lead. */
async function tokomniAnswers(db: any, next: any, status: number, body: string) {
  const known = Object.prototype.hasOwnProperty.call(next, "external_id");
  const kept = typeof next.external_id === "string" && next.external_id !== "" ? next.external_id : null;
  const resent = !known || kept !== null;
  const externalId = kept ?? tick.externalIdFor(next.resident_id ?? null, T0);
  const after = tick.afterSend(status, body, externalId, resent, new Date());
  const keys = Object.keys(after.row);
  await db.query(`update dialer_calls set ${keys.map((k, i) => `${k} = $${i + 2}`).join(", ")} where id = $1`,
    [next.id, ...keys.map((k) => after.row[k])]);
  if (after.pause) await db.query(`update dialer_state set paused_at = now(), paused_why = 'tokomni' where id = 1`);
  return { after, externalId };
}

/** The minute passes: the waiting lead's not_before moves into the past. */
async function aMinuteLater(db: any) {
  await db.query(`update dialer_calls set not_before = now() - interval '1 second' where status = 'waiting' and not_before is not null`);
}

async function row(db: any, id: string) {
  const { rows: [r] } = await db.query(`select * from dialer_calls where id = $1`, [id]);
  return r;
}

async function tries(db: any, resident: string) {
  const { rows: [r] } = await db.query(`select max(attempts) as n from charges where resident_id = $1`, [resident]);
  return Number(r.n);
}

const CRASH = "<html><head><title>500 Internal Server Error</title></head></html>";
const TOOK = '{"inserted_count":1}';

test("13 Dec's case, Omni back a minute later: one resend with the same lead id, and it rings", { skip }, async () => {
  const db = await fresh();
  const who = await pressed(db);
  const first = await claim(db);
  assert.equal(first.state, "send");
  assert.equal(first.external_id, null);
  const one = await tokomniAnswers(db, first, 500, CRASH);
  assert.equal(one.after.state, "resend");
  let r = await row(db, first.id);
  assert.equal(r.status, "waiting");
  assert.equal(r.why, "500: 500 Internal Server Error");
  assert.ok(r.not_before > new Date(), "waits for the minute");
  // Within the minute nothing is taken, the dialer does not pause, and no try is used.
  assert.equal((await claim(db)).state, "idle");
  const { rows: [st] } = await db.query(`select paused_at from dialer_state`);
  assert.equal(st.paused_at, null);
  assert.equal(await tries(db, who), 0);
  // A minute later: the same lead, the same external_id, through press_call again.
  await aMinuteLater(db);
  const again = await claim(db);
  assert.equal(again.state, "send");
  assert.equal(again.id, first.id);
  assert.equal(again.external_id, one.externalId);
  const two = await tokomniAnswers(db, again, 200, TOOK);
  assert.equal(two.after.state, "ringing");
  r = await row(db, first.id);
  assert.equal(r.status, "ringing");
  assert.equal(r.external_id, one.externalId);
  assert.equal(await tries(db, who), 0); // counted when it ends: no answer, or the call's report
  const { rows } = await db.query(`select count(*)::int as n from dialer_calls`);
  assert.equal(rows[0].n, 1, "one lead, never a second row");
});

test("Omni still failing a minute later: failed, and the dialer pauses for a person, as before 052", { skip }, async () => {
  const db = await fresh();
  const who = await pressed(db);
  const first = await claim(db);
  await tokomniAnswers(db, first, 500, CRASH);
  await aMinuteLater(db);
  const again = await claim(db);
  const two = await tokomniAnswers(db, again, 500, CRASH);
  assert.equal(two.after.state, "failed");
  assert.equal(two.after.pause, true);
  const r = await row(db, first.id);
  assert.equal(r.status, "failed");
  assert.ok(r.ended_at);
  assert.equal((await claim(db)).state, "paused");
  assert.equal(await tries(db, who), 0, "a send Tokomni refused is not a try");
});

test("the first send went in after all and the tenant picks up in the minute: answered, never sent again", { skip }, async () => {
  const db = await fresh();
  const who = await pressed(db);
  const first = await claim(db);
  await tokomniAnswers(db, first, 500, CRASH);
  const { rows: [a] } = await db.query(`select dialer_answered($1, 'call-1') as id`, ["+972541111111"]);
  assert.equal(a.id, first.id);
  let r = await row(db, first.id);
  assert.equal(r.status, "answered");
  assert.equal(r.vapi_call_id, "call-1");
  await aMinuteLater(db);
  assert.equal((await claim(db)).state, "busy");
  // The call's report: done, and the try counted once.
  const { rows: [e] } = await db.query(`select dialer_ended('call-1', $1, null) as id`, ["+972541111111"]);
  assert.equal(e.id, first.id);
  r = await row(db, first.id);
  assert.equal(r.status, "done");
  assert.equal(await tries(db, who), 1);
  assert.equal((await claim(db)).state, "idle");
});

test("in the minute: Stop, closing time and a missing token cancel the resend; a press of the number is 'queued'", { skip }, async () => {
  for (const how of ["stop", "hours", "not_connected"]) {
    const db = await fresh();
    await pressed(db);
    const first = await claim(db);
    await tokomniAnswers(db, first, 503, "Service Unavailable");
    if (how === "stop") {
      await asPerson(db);
      const { rows: [s] } = await db.query(`select dialer_stop() as n`);
      assert.equal(s.n, 1);
    } else {
      const { rows: [s] } = await db.query(`select dialer_cancel_waiting($1) as n`, [how]);
      assert.equal(s.n, 1);
    }
    const r = await row(db, first.id);
    assert.equal(r.status, "cancelled", how);
    await aMinuteLater(db);
    assert.equal((await claim(db)).state, "idle", how);
  }
  const db = await fresh();
  await pressed(db);
  await tokomniAnswers(db, await claim(db), 500, CRASH);
  await asPerson(db);
  const { rows: [q] } = await db.query(`select dialer_queue(array['+972541111111']) as q`);
  assert.equal(q.q.queued, 0);
  assert.equal(q.q.skipped[0].why, "queued");
});

test("in the minute the tenant behind goes first; a tenant who paid in the minute is not rung", { skip }, async () => {
  const db = await fresh();
  const a = await pressed(db, "+972541111111", "A");
  await pressed(db, "+972542222222", "B");
  const first = await claim(db);
  assert.equal(first.resident_id, a);
  await tokomniAnswers(db, first, 500, CRASH);
  const next = await claim(db);
  assert.equal(next.state, "send");
  assert.notEqual(next.id, first.id, "B is not held behind A's minute");
  assert.equal(next.external_id, null);
  await tokomniAnswers(db, next, 200, TOOK);
  await aMinuteLater(db);
  assert.equal((await claim(db)).state, "busy", "A's resend waits for B's call like any lead");
  // B's call ends; A paid meanwhile: the claim's own gate skips the resend.
  await db.query(`update dialer_calls set status = 'done' where id = $1`, [next.id]);
  await db.query(`update charges set status = 'paid' where resident_id = $1`, [a]);
  assert.equal((await claim(db)).state, "idle");
  const r = await row(db, first.id);
  assert.equal(r.status, "skipped");
  assert.equal(r.why, "eligible");
});

test("only a server error is resent: a refused number fails at once, a token refusal pauses at once", { skip }, async () => {
  for (const [status, body, pause] of [[400, '{"invalid":[{"error":"number"}]}', false], [401, "{}", true]] as const) {
    const db = await fresh();
    await pressed(db);
    const first = await claim(db);
    const one = await tokomniAnswers(db, first, status, body);
    assert.equal(one.after.state, "failed", String(status));
    const r = await row(db, first.id);
    assert.equal(r.status, "failed");
    assert.equal(r.not_before, null);
    assert.equal((await claim(db)).state, pause ? "paused" : "idle", String(status));
  }
});

test("the old tick on the new database: a press is taken at once, as before", { skip }, async () => {
  const db = await fresh();
  await pressed(db);
  const c = await claim(db);
  assert.equal(c.state, "send");
  // A claim without the key (a database before 052) means no resend in the new tick.
  const old = { ...c };
  delete old.external_id;
  const { after } = await tokomniAnswers(db, old, 500, CRASH);
  assert.equal(after.state, "failed");
  assert.equal(after.pause, true);
});
