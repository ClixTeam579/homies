// Migration 056 (17 Dec 2026), "Don't call" from the Dialer page, played on the real SQL: 043, 049,
// 052, 055 and 056 as they are in supabase/, in PGlite (Postgres in WebAssembly, in memory). Homies'
// staff: "she's asking us not to call the tenant. How do we cancel?"; the owner: "they can cancel
// themself". Nothing here reaches the live database, Omni or Vapi.
//
//   PGLITE_DIR=<a folder where `npm install @electric-sql/pglite` ran> node --test scripts/check_dialer_dnc_sql.test.ts
//
// Without PGLITE_DIR (CI) every test here is skipped; check_dialer_queue.test.ts holds the page's
// side. The stubs are check_dialer_autoresume_sql.test.ts's.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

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

async function fresh() {
  const db = new PGlite();
  await db.exec(STUBS);
  await db.exec(pressCall());
  for (const f of ["043_dialer.sql", "049_dialer_redial.sql", "052_dialer_resend.sql", "055_dialer_auto_resume.sql",
                   "056_dialer_do_not_call.sql"]) {
    await db.exec(file(f));
  }
  return db;
}

const P = "+972541111111";
const Q = "+972542222222";

/** Someone on `phone` who owes, with a try left. */
async function owes(db: any, phone: string): Promise<string> {
  const { rows: [r] } = await db.query(`insert into residents (phone, full_name) values ($1, 'A') returning id`, [phone]);
  await db.query(`insert into charges (resident_id, period, amount, attempts) values ($1, '2026-11', 500, 1)`, [r.id]);
  return r.id;
}

async function signIn(db: any) {
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify({ email: "office@example.com" })]);
}

async function mark(db: any, phone: string, on: boolean) {
  const { rows: [r] } = await db.query(`select dialer_set_do_not_call($1, $2) as out`, [phone, on]);
  return r.out;
}

async function callsOn(db: any, phone: string) {
  const { rows } = await db.query(`select status, why from dialer_calls where phone = $1 order by pressed_at`, [phone]);
  return rows;
}

test("signed out, nothing changes", { skip }, async () => {
  const db = await fresh();
  const id = await owes(db, P);
  await db.query(`insert into dialer_calls (phone, resident_id, status) values ($1, $2, 'waiting')`, [P, id]);
  assert.deepEqual(await mark(db, P, true), { error: "signed_out" });
  const { rows: [r] } = await db.query(`select do_not_call from residents where id = $1`, [id]);
  assert.equal(r.do_not_call, false);
  assert.deepEqual(await callsOn(db, P), [{ status: "waiting", why: null }]);
});

test("Don't call: the mark with who and when, and what is queued for the number cancelled; a call on the line and other numbers left alone", { skip }, async () => {
  const db = await fresh();
  const id = await owes(db, P);
  const other = await owes(db, Q);
  await db.query(`insert into dialer_calls (phone, resident_id, status, pressed_at)
                  values ($1, $2, 'ringing', now() - interval '3 minutes'),
                         ($1, $2, 'waiting', now() - interval '2 minutes')`, [P, id]);
  await db.query(`insert into dialer_calls (phone, resident_id, status, not_before, pressed_at)
                  values ($1, $2, 'scheduled', now() + interval '2 hours', now() - interval '1 minute')`, [P, id]);
  await db.query(`insert into dialer_calls (phone, resident_id, status) values ($1, $2, 'waiting')`, [Q, other]);
  await signIn(db);

  assert.deepEqual(await mark(db, P, true), { found: 1, changed: 1, cancelled: 2 });
  const { rows: [r] } = await db.query(
    `select do_not_call, do_not_call_by, do_not_call_at is not null as at from residents where id = $1`, [id]);
  assert.deepEqual(r, { do_not_call: true, do_not_call_by: "office@example.com", at: true });
  assert.deepEqual(await callsOn(db, P), [
    { status: "ringing", why: null }, { status: "cancelled", why: "dnc" }, { status: "cancelled", why: "dnc" },
  ]);
  assert.deepEqual(await callsOn(db, Q), [{ status: "waiting", why: null }]);
  // A second press changes nothing.
  assert.deepEqual(await mark(db, P, true), { found: 1, changed: 0, cancelled: 0 });
});

test("a marked number is refused at the press; Allow calls lets it be pressed again", { skip }, async () => {
  const db = await fresh();
  await owes(db, P);
  await signIn(db);
  await mark(db, P, true);
  const { rows: [a] } = await db.query(`select dialer_queue(array[$1]) as out`, [P]);
  assert.equal(a.out.queued, 0);
  assert.deepEqual(a.out.skipped, [{ phone: P, why: "dnc" }]);

  assert.deepEqual(await mark(db, P, false), { found: 1, changed: 1, cancelled: 0 });
  const { rows: [r] } = await db.query(`select do_not_call, do_not_call_by from residents where phone = $1`, [P]);
  assert.deepEqual(r, { do_not_call: false, do_not_call_by: "office@example.com" });
  const { rows: [b] } = await db.query(`select dialer_queue(array[$1]) as out`, [P]);
  assert.equal(b.out.queued, 1);
});

test("a number nobody has; only a signed-in person may run it", { skip }, async () => {
  const db = await fresh();
  await signIn(db);
  assert.deepEqual(await mark(db, "+972549999999", true), { found: 0, changed: 0, cancelled: 0 });
  const { rows: [g] } = await db.query(`
    select has_function_privilege('anon', 'dialer_set_do_not_call(text, boolean)', 'execute') as anon,
           has_function_privilege('authenticated', 'dialer_set_do_not_call(text, boolean)', 'execute') as staff`);
  assert.deepEqual(g, { anon: false, staff: true });
});
