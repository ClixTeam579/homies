-- 057 — the Dialer checks the line with one call every half hour (18 Dec 2026)
--
-- 16 Dec (055): after five first tries, or ten calls, in a row reached nobody, the Dialer paused for half
-- an hour and carried on by itself; when it paused so again after carrying on by itself, with no call
-- answered in between, it waited for the next day. Homies' group was told a stronger fix would follow. On
-- 18 Dec the owner chose it: "ok build the single test call restart".
--
-- THE RULE.
--   The second pause in a row (it carried on by itself last time, and no call was answered since) no
--   longer waits for the next day. The Dialer checks the line instead: every half hour it carries on with
--   ONE call, the next one in the queue (that tenant's own call, and their try). If that call reaches
--   nobody, it pauses another half hour; the first call answered puts it back to normal. A line that is
--   down so uses up at most one tenant's try each half hour, and a line that is back loses at most half
--   an hour, not the rest of the day.
--   A person's "המשך" ends the check too, as it ends any pause. Omni's refusal (paused_why 'tokomni') is
--   as before, and a check under way carries on after it.
--
-- WHAT THIS CHANGES.
--   dialer_state.probe_since: when the Dialer began checking the line; null while it runs normally.
--   dialer_claim_next: 055's, with the check. While probe_since is set: once the call sent since the Dialer
--     last carried on has reached nobody, a 'streak' pause of half an hour, before the queue is looked at,
--     so the half hour starts when that call ends; once a call sent since probe_since is answered, back to
--     normal. The second pause in a row sets probe_since where 055 set the next day.
--   dialer_resume: 055's, and it clears probe_since.
--   dialer_auto_resume and the tick (pg_cron 'dialer-tick') are 055's, unchanged: the check's pause is a
--     'streak' pause whose resume_at is half an hour later, which debt-tools already ends by itself.
--   A next-day pause standing when this is applied becomes the check's half hour.
--
-- Applied by hand BEFORE the dashboard that reads probe_since is deployed (debt-tools is unchanged):
--   python scripts/supabase_sql.py supabase/057_dialer_probe.sql --apply
-- The old page on the new database shows the check's pause as 055's half-hour pause. Safe to run again.
-- ---------------------------------------------------------------------------------------------------

alter table dialer_state add column if not exists probe_since timestamptz;

-- 055's, and the check of the line.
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

  -- 057: checking the line. A call answered since the check began: back to normal. Otherwise, once the
  -- one call sent since the Dialer last carried on has reached nobody: another half hour. Before the
  -- queue is looked at, so the half hour starts when that call ends, with nobody else waiting too.
  if st.probe_since is not null then
    if exists (select 1 from dialer_calls
                where status in ('answered', 'done') and sent_at > st.probe_since) then
      update dialer_state set probe_since = null where id = 1;
    elsif exists (select 1 from dialer_calls
                   where status = 'no_answer'
                     and sent_at > coalesce(st.resumed_at, '-infinity'::timestamptz)) then
      update dialer_state
         set paused_at = now(), paused_why = 'streak', resume_at = now() + interval '30 minutes'
       where id = 1;
      return jsonb_build_object('state', 'paused');
    end if;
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
    -- 055: it ends by itself in 30 minutes. 057: when it ended by itself last time and no call has been
    -- answered since, the check of the line begins (055 waited for the next day).
    update dialer_state
       set paused_at = now(), paused_why = 'streak', resume_at = now() + interval '30 minutes',
           probe_since = case
             when st.resumed_by = 'auto' and not exists (
                    select 1 from dialer_calls
                     where status in ('answered', 'done')
                       and sent_at > coalesce(st.resumed_at, '-infinity'::timestamptz))
               then now()
             else null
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

-- 055's: a person's Resume, any pause, at any time, and (057) it ends the check of the line too. The
-- streak is counted again from now.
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
     set paused_at = null, paused_why = null, resume_at = null, resumed_at = now(), resumed_by = 'person',
         probe_since = null
   where id = 1;
end;
$$;

revoke all on function dialer_claim_next()          from public, anon, authenticated;
revoke all on function dialer_resume()              from public, anon;
grant execute on function dialer_claim_next()       to service_role;
grant execute on function dialer_resume()           to authenticated;

-- A next-day pause (055) standing now becomes the check's half hour.
update dialer_state
   set resume_at = now() + interval '30 minutes', probe_since = coalesce(probe_since, now())
 where id = 1 and paused_at is not null and paused_why = 'streak'
   and resume_at > now() + interval '30 minutes';
