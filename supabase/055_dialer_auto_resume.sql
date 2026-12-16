-- 055 — the Dialer resumes by itself (16 Dec 2026)
--
-- 16 Dec: the Dialer paused after five calls in a row reached nobody (three tenants not picking up, two
-- of them redialled), and waited for someone to press "המשך". Pressed at 12:40 UTC, it carried on, and
-- the next call was answered. The owner: "do they need to just click the resume and it will work
-- again?", then "also make the resume automatic as well". An Omni refusal (paused_why 'tokomni', 052)
-- waited for a person the same way, on 13 and 14 Dec, while Omni's own check already answered normally.
--
-- THE RULE.
--   'streak' (five first tries, or ten calls, in a row that reached nobody): the pause ends by itself 30
--     minutes later. If it pauses so again after ending by itself, with no call answered in between, it
--     ends the next day instead (Israel's midnight, so the Dialer is back for the next calling window):
--     a line that is down then uses up at most ten tenants' tries the first day and five a day after.
--   'tokomni' (Omni refused a send, 052): debt-tools asks Omni's own check (POST [], their 15 Nov email;
--     400 "No JSON data provided" means their lead API is up) every 10 minutes in calling hours, and ends
--     the pause once it answers so (dialer.ts, pauseStep and omniUp).
--   A person's "המשך" ends either at any time, as before.
--
-- WHAT THIS CHANGES.
--   dialer_state: resume_at (when the pause ends by itself, or Omni is asked next) and resumed_by
--     ('auto' or 'person', who ended the last pause).
--   dialer_claim_next: 052's, and its streak pause sets resume_at.
--   dialer_resume: 043's, and it clears resume_at and says a person resumed.
--   dialer_auto_resume(p_why): new, for debt-tools: ends a pause of that kind whose resume_at has come.
--   The tick (pg_cron 'dialer-tick') also runs while a pause is due to end, so it ends with nothing
--     queued too, and the page's buttons come back.
--
-- Applied by hand BEFORE the debt-tools and the dashboard that read resume_at are deployed:
--   python scripts/supabase_sql.py supabase/055_dialer_auto_resume.sql --apply
-- The old function on the new database: a streak pause gets a resume_at that nothing acts on, and the
-- tick may run every 15 s until a person resumes, as it already does while anything waits. Safe to run
-- again. 053 (PR #67, the monthly-only switch) replaces none of these functions.
-- ---------------------------------------------------------------------------------------------------

alter table dialer_state add column if not exists resume_at  timestamptz;
alter table dialer_state add column if not exists resumed_by text;

-- 052's, and the streak pause says when it ends by itself.
create or replace function dialer_claim_next()
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  st      dialer_state;
  r       dialer_calls;
  q       jsonb;
  n       integer;
  last5   integer;
  nobody  integer;
  last10  integer;
  nobody10 integer;
  i       integer := 0;
begin
  perform pg_advisory_xact_lock(hashtext('homies-dialer'));

  select * into st from dialer_state where id = 1;
  if st.paused_at is not null then
    return jsonb_build_object('state', 'paused');
  end if;
  if exists (select 1 from dialer_calls where status in ('sending', 'ringing', 'answered')) then
    return jsonb_build_object('state', 'busy');
  end if;
  if not exists (select 1 from dialer_calls
                  where status = 'waiting' and (not_before is null or not_before <= now())) then   -- 052
    return jsonb_build_object('state', 'idle');
  end if;

  -- Five first tries in a row that reached nobody, since the last Resume.
  select count(*), count(*) filter (where status = 'no_answer')
    into last5, nobody
    from (select status from dialer_calls
           where sent_at is not null and status in ('no_answer', 'done') and redial_of is null
             and sent_at > coalesce(st.resumed_at, '-infinity'::timestamptz)
           order by sent_at desc limit 5) s;
  -- Ten leads in a row, next tries included, that reached nobody.
  select count(*), count(*) filter (where status = 'no_answer')
    into last10, nobody10
    from (select status from dialer_calls
           where sent_at is not null and status in ('no_answer', 'done')
             and sent_at > coalesce(st.resumed_at, '-infinity'::timestamptz)
           order by sent_at desc limit 10) s;
  if (last5 = 5 and nobody = 5) or (last10 = 10 and nobody10 = 10) then
    -- 055: it ends by itself in 30 minutes; the next day, when it ended by itself last time and no
    -- call has been answered since.
    update dialer_state
       set paused_at = now(), paused_why = 'streak',
           resume_at = case
             when st.resumed_by = 'auto' and not exists (
                    select 1 from dialer_calls
                     where status in ('answered', 'done')
                       and sent_at > coalesce(st.resumed_at, '-infinity'::timestamptz))
               then (dialer_israel_day(now()) + 1)::timestamp at time zone 'Asia/Jerusalem'
             else now() + interval '30 minutes'
           end
     where id = 1;
    return jsonb_build_object('state', 'paused');
  end if;

  loop
    i := i + 1;
    exit when i > 50;
    select * into r from dialer_calls
     where status = 'waiting' and (not_before is null or not_before <= now())   -- 052
     order by pressed_at, id limit 1 for update skip locked;
    if not found then
      return jsonb_build_object('state', 'idle');
    end if;

    if r.redial_of is null and exists (select 1 from dialer_calls
                where phone = r.phone and id <> r.id
                  and status in ('ringing', 'answered', 'done', 'no_answer')
                  and dialer_israel_day(sent_at) = dialer_israel_day(now())) then
      update dialer_calls set status = 'skipped', why = 'today', ended_at = now() where id = r.id;
      continue;
    end if;

    -- The call's own gate (024): puts the tenant on the debt call list, so the router gives the
    -- debt agent, and answers NULL when they owe nothing, are on do-not-call or have had 4 tries.
    q := press_call(r.phone);
    if q is null then
      update dialer_calls set status = 'skipped', why = 'eligible', ended_at = now() where id = r.id;
      continue;
    end if;
    -- Two tenants owing on one number get the incoming agent from the router: the agent never
    -- guesses whose debt it is. So the dialer does not ring that number at all.
    select count(*) into n from v_debt_call_queue_person where phone = r.phone;
    if n > 1 then
      update dialer_calls set status = 'skipped', why = 'shared', ended_at = now() where id = r.id;
      continue;
    end if;

    update dialer_calls
       set status = 'sending', sent_at = now(),
           resident_id = coalesce((q ->> 'resident_id')::uuid, resident_id),
           amount = coalesce(nullif(q ->> 'amount', '')::numeric, amount),
           attempt = coalesce(nullif(q ->> 'attempt', '')::integer, attempt)
     where id = r.id;
    return jsonb_build_object(
      'state', 'send', 'id', r.id, 'phone', r.phone, 'resident_id', q ->> 'resident_id',
      'external_id', r.external_id);   -- 052: set only on a lead waiting for its resend
  end loop;

  return jsonb_build_object('state', 'idle');
end;
$$;

-- 043's: a person's Resume, any pause, at any time. The streak is counted again from now.
create or replace function dialer_resume()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if nullif(auth.jwt() ->> 'email', '') is null then
    return;
  end if;
  update dialer_state
     set paused_at = null, paused_why = null, resume_at = null, resumed_at = now(), resumed_by = 'person'
   where id = 1;
end;
$$;

-- New: the pause ends by itself. Only a pause of the kind debt-tools read (p_why) whose time has come,
-- so a pause that began or ended in between is left as it is. True when it ended one.
create or replace function dialer_auto_resume(p_why text)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
begin
  perform pg_advisory_xact_lock(hashtext('homies-dialer'));
  update dialer_state
     set paused_at = null, paused_why = null, resume_at = null, resumed_at = now(), resumed_by = 'auto'
   where id = 1 and paused_at is not null and paused_why = p_why
     and resume_at is not null and resume_at <= now();
  return found;
end;
$$;

revoke all on function dialer_claim_next()          from public, anon, authenticated;
revoke all on function dialer_resume()              from public, anon;
revoke all on function dialer_auto_resume(text)     from public, anon, authenticated;
grant execute on function dialer_claim_next()       to service_role;
grant execute on function dialer_resume()           to authenticated;
grant execute on function dialer_auto_resume(text)  to service_role;

-- The tick: 049's, and it also runs while a pause is due to end (or Omni is due to be asked).
select cron.schedule(
  'dialer-tick',
  '15 seconds',
  $job$
  select net.http_post(
    url := 'https://nmxlhlmcnnggnnuxyelt.supabase.co/functions/v1/debt-tools',
    headers := jsonb_build_object(
      'Content-Type', 'application/json',
      'x-homies-secret', (select decrypted_secret from vault.decrypted_secrets
                          where name = 'debt_tools_tool_secret' limit 1)),
    body := '{"message":{"type":"dialer-tick"}}'::jsonb,
    timeout_milliseconds := 30000
  )
  where exists (select 1 from public.dialer_calls
                 where status in ('waiting', 'sending', 'ringing', 'answered')
                    or (status = 'scheduled' and not_before <= now()))
     or exists (select 1 from public.dialer_state
                 where paused_at is not null and resume_at <= now());
  $job$
);
