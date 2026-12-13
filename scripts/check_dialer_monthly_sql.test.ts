// Migration 053 (13 Dec 2026), the Dialer's switch "monthly payment only", played on the real SQL: 013's
// money_say and hebrew_list, 044's two queue views, 024's press_call, then 043, 049, 052 and 053 as they
// are in supabase/, loaded into PGlite (Postgres in WebAssembly, in memory). Yonatan: Weizmann 19's
// special collection must stay out of the calls; the owner: "build it as a switch fast". Nothing here
// reaches the live database, Omni or Vapi.
//
//   PGLITE_DIR=<a folder where `npm install @electric-sql/pglite` ran> node --test scripts/check_dialer_monthly_sql.test.ts
//
// Without PGLITE_DIR (CI) every test here is skipped; scripts/check_dialer_queue.test.ts holds the
// switch's rules on the text of the files.
//
// What the database around the dialer has is stubbed to the columns the dialer and the views read:
// residents, charges, call_outcomes, interactions, name_gender() (the views' fallback for a missing
// gender), auth.jwt() as Supabase defines it, and cron.schedule as a no-op.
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

/** One statement out of a migration, as it is in the file. */
function piece(name: string, start: string, end: RegExp): string {
  const sql = file(name);
  const at = sql.indexOf(start);
  assert.ok(at >= 0, `${name}: ${start}`);
  const m = sql.slice(at).match(end);
  assert.ok(m && m.index !== undefined, `${name}: the end of ${start}`);
  return sql.slice(at, at + m!.index! + m![0].length);
}

const STUBS = `
create role anon; create role authenticated; create role service_role;
create schema auth;
create function auth.jwt() returns jsonb language sql stable as $$
  select coalesce(nullif(current_setting('request.jwt.claim', true), ''),
                  nullif(current_setting('request.jwt.claims', true), ''))::jsonb
$$;
create schema cron;
create function cron.schedule(a text, b text, c text) returns bigint language sql as $$ select 1::bigint $$;
create function name_gender(n text) returns text language sql immutable as $$ select null::text $$;
create table residents (id uuid primary key default gen_random_uuid(), phone text, full_name text,
  building text default 'בר כוכבא 23, תל אביב - יפו', gender text, card_last4 text,
  handed_over boolean not null default false, do_not_call boolean not null default false);
create table interactions (id uuid primary key default gen_random_uuid());
create table charges (id uuid primary key default gen_random_uuid(), resident_id uuid references residents (id),
  unit text default '2', period date, kind text not null default 'monthly', label text, amount numeric,
  status text not null default 'unpaid', attempts integer not null default 0, last_call_at timestamptz);
create table call_outcomes (id uuid primary key default gen_random_uuid(), resident_id uuid, outcome text,
  attempt integer, interaction_id uuid, created_at timestamptz not null default now());
`;

const PERSON = { email: "staff@example.com" };
const DEVELOPER = "חוב עבר - יזם";

async function fresh() {
  const db = new PGlite();
  await db.exec(STUBS);
  await db.exec(piece("013_call_per_resident.sql", "create or replace function money_say", /\n\$\$;/));
  await db.exec(piece("013_call_per_resident.sql", "create or replace function hebrew_list", /\n\$\$;/));
  await db.exec(piece("044_oxs_live_debts.sql", "create or replace view v_debt_call_queue as", /;\n/));
  await db.exec(piece("044_oxs_live_debts.sql", "create or replace view v_debt_call_queue_person as", /;\n/));
  await db.exec(piece("024_press_call.sql", "create or replace function press_call(p_phone text)", /\n\$\$;/));
  for (const f of ["043_dialer.sql", "049_dialer_redial.sql", "052_dialer_resend.sql", "053_dialer_monthly_only.sql"]) {
    await db.exec(file(f));
  }
  await db.query(`select set_config('request.jwt.claims', $1, false)`, [JSON.stringify(PERSON)]);
  return db;
}

/** Last month, so the months read as this year's whatever day the test runs. */
const LAST_MONTH = `(date_trunc('month', now() at time zone 'Asia/Jerusalem') - interval '1 month')::date`;

/** A tenant handed over for calls (press_call does that on a real press), with the given charges. */
async function tenant(db: any, phone: string, name: string, owes: Array<{ kind: "monthly" | "special"; amount: number }>) {
  const { rows: [r] } = await db.query(
    `insert into residents (phone, full_name, handed_over) values ($1, $2, true) returning id`, [phone, name]);
  for (const o of owes) {
    if (o.kind === "monthly") {
      await db.query(`insert into charges (resident_id, period, amount) values ($1, ${LAST_MONTH}, $2)`, [r.id, o.amount]);
    } else {
      await db.query(`insert into charges (resident_id, kind, label, amount) values ($1, 'special', $2, $3)`,
        [r.id, DEVELOPER, o.amount]);
    }
  }
  return r.id as string;
}

const A = "+972541111111";   // a month and the developer's debt
const B = "+972542222222";   // the developer's debt only
const C = "+972543333333";   // a month only

async function weizmann(db: any) {
  return {
    a: await tenant(db, A, "דנה לוי", [{ kind: "monthly", amount: 500 }, { kind: "special", amount: 1273 }]),
    b: await tenant(db, B, "משה כהן", [{ kind: "special", amount: 5000 }]),
    c: await tenant(db, C, "רון בר", [{ kind: "monthly", amount: 300 }]),
  };
}

async function leads(db: any) {
  const { rows } = await db.query(`select * from dialer_calls order by pressed_at, id`);
  return rows;
}

async function attempts(db: any, resident: string) {
  const { rows } = await db.query(`select kind, attempts from charges where resident_id = $1 order by kind`, [resident]);
  return Object.fromEntries(rows.map((r: any) => [r.kind, r.attempts]));
}

/** The lead is sent and rings; three minutes later the line has been quiet for five, and nobody answered. */
async function rangAndNobodyAnswered(db: any) {
  const { rows: [c] } = await db.query(`select dialer_claim_next() as c`);
  assert.equal(c.c.state, "send", JSON.stringify(c.c));
  // The tick's write for a marked lead before the send (index.ts, dialerTick): the amount the call is
  // told, from the monthly view. The claim wrote press_call's, which counts the special payment.
  await db.query(`update dialer_calls d set amount = v.amount::numeric
                    from v_debt_call_queue_person_monthly v
                   where d.id = $1 and d.monthly_only and v.phone = d.phone`, [c.c.id]);
  await db.query(`update dialer_calls set status = 'ringing', sent_at = now() - interval '3 minutes' where id = $1`, [c.c.id]);
  const { rows: [e] } = await db.query(`select dialer_expire(now() - interval '5 minutes') as e`);
  assert.equal(e.e.no_answer, 1);
  return c.c.id as string;
}

test("a marked press: the monthly amount and the mark, and a number owing only the developer's debt is skipped", { skip }, async () => {
  const db = await fresh();
  await weizmann(db);
  const { rows: [q] } = await db.query(`select dialer_queue(array[$1, $2, $3], true) as q`, [A, B, C]);
  assert.equal(q.q.queued, 2, JSON.stringify(q.q));
  assert.deepEqual(q.q.skipped, [{ phone: B, why: "special_only" }]);
  const rows = await leads(db);
  assert.deepEqual(rows.map((r: any) => [r.phone, Number(r.amount), r.monthly_only]).sort(),
    [[A, 500, true], [C, 300, true]]);
});

test("an unmarked press, the one-argument call every dashboard so far makes, is 049's exactly", { skip }, async () => {
  const db = await fresh();
  await weizmann(db);
  const { rows: [q] } = await db.query(`select dialer_queue(array[$1, $2, $3]) as q`, [A, B, C]);
  assert.equal(q.q.queued, 3, JSON.stringify(q.q));
  const rows = await leads(db);
  assert.deepEqual(rows.map((r: any) => [r.phone, Number(r.amount), r.monthly_only]).sort(),
    [[A, 1773, false], [B, 5000, false], [C, 300, false]]);
  const { rows: fns } = await db.query(`select oid::regprocedure::text as f from pg_proc where proname = 'dialer_queue'`);
  assert.deepEqual(fns.map((r: any) => r.f), ["dialer_queue(text[],boolean)"]);
});

test("a marked call nobody answered: the try counts on the month only, and the next try keeps the mark", { skip }, async () => {
  const db = await fresh();
  const { a } = await weizmann(db);
  await db.query(`select dialer_queue(array[$1], true)`, [A]);
  const first = await rangAndNobodyAnswered(db);
  assert.deepEqual(await attempts(db, a), { monthly: 1, special: 0 });
  const { rows: next } = await db.query(`select * from dialer_calls where redial_of = $1`, [first]);
  assert.equal(next.length, 1);
  assert.equal(next[0].status, "scheduled");
  assert.equal(next[0].monthly_only, true);
  assert.equal(Number(next[0].amount), 500);
});

test("an unmarked call nobody answered counts on both, as before 053", { skip }, async () => {
  const db = await fresh();
  const { a } = await weizmann(db);
  await db.query(`select dialer_queue(array[$1])`, [A]);
  const first = await rangAndNobodyAnswered(db);
  assert.deepEqual(await attempts(db, a), { monthly: 1, special: 1 });
  const { rows: next } = await db.query(`select monthly_only from dialer_calls where redial_of = $1`, [first]);
  assert.deepEqual(next, [{ monthly_only: false }]);
});

test("a marked number whose month was paid gets no next try, though the developer's debt is still open", { skip }, async () => {
  const db = await fresh();
  const { a } = await weizmann(db);
  await db.query(`select dialer_queue(array[$1], true)`, [A]);
  const { rows: [c] } = await db.query(`select dialer_claim_next() as c`);
  await db.query(`update dialer_calls set status = 'ringing', sent_at = now() - interval '3 minutes' where id = $1`, [c.c.id]);
  await db.query(`update charges set status = 'paid' where resident_id = $1 and kind = 'monthly'`, [a]);
  await db.query(`select dialer_expire(now() - interval '5 minutes')`);
  const { rows } = await db.query(`select count(*)::int as n from dialer_calls where redial_of = $1`, [c.c.id]);
  assert.equal(rows[0].n, 0);
  assert.deepEqual(await attempts(db, a), { monthly: 0, special: 0 }, "a paid month is not counted, nor the special");
});

test("the monthly view: the months alone and their amount, nothing for the developer's debt alone, the rest as 044's", { skip }, async () => {
  const db = await fresh();
  await weizmann(db);
  const view = async (name: string, phone: string) =>
    (await db.query(`select * from ${name} where phone = $1`, [phone])).rows;
  const [fullA] = await view("v_debt_call_queue_person", A);
  const [monthA] = await view("v_debt_call_queue_person_monthly", A);
  assert.equal(fullA.amount, "1773");
  assert.equal(monthA.amount, "500");
  assert.ok(monthA.months_phrase.length > 0);
  assert.equal(fullA.months_phrase, `${monthA.months_phrase}, וגם תשלום מיוחד: ${DEVELOPER}`);
  assert.deepEqual(monthA.charges.map((c: any) => [c.kind, Number(c.amount)]), [["monthly", 500]]);
  assert.equal(monthA.open_charges, 1);
  assert.equal(monthA.breakdown_phrase, "500 על דירה 2");
  assert.deepEqual(await view("v_debt_call_queue_person_monthly", B), []);
  assert.equal((await view("v_debt_call_queue_person", B)).length, 1);
  // A tenant who owes months only reads the same in both.
  const [fullC] = await view("v_debt_call_queue_person", C);
  const [monthC] = await view("v_debt_call_queue_person_monthly", C);
  assert.deepEqual(monthC, fullC);
});

test("who may press: a signed-in person, never the anon key; the next try and the counter stay the server's", { skip }, async () => {
  const db = await fresh();
  const can = async (role: string, fn: string) =>
    (await db.query(`select has_function_privilege($1, $2, 'execute') as ok`, [role, fn])).rows[0].ok;
  assert.equal(await can("authenticated", "dialer_queue(text[], boolean)"), true);
  assert.equal(await can("anon", "dialer_queue(text[], boolean)"), false);
  for (const fn of ["dialer_schedule_redial(uuid)", "dialer_count_try(uuid, text)"]) {
    assert.equal(await can("authenticated", fn), false, fn);
    assert.equal(await can("anon", fn), false, fn);
    assert.equal(await can("service_role", fn), true, fn);
  }
  // Signed out, a press does nothing.
  await db.query(`select set_config('request.jwt.claims', '', false)`);
  const { rows: [q] } = await db.query(`select dialer_queue(array[$1], true) as q`, [A]);
  assert.deepEqual(q.q, { error: "not signed in" });
});
