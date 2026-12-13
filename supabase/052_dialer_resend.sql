-- 052 — the dialer sends a lead once more when Tokomni answers with a server error (13 Dec 2026)
--
-- 13 Dec, 11:04:57 UTC: Tokomni answered a press with "500: 500 Internal Server Error". The lead was
-- marked failed ("לא נשלח"), the dialer paused (paused_why 'tokomni'), and the tenant waited for a person
-- to press Resume and then the tenant again. At 11:19 UTC Omni's own check (POST [], from their 15 Nov
-- email) answered 400 as it should, so the fault on their side had lasted only a short time. Yonatan, in the
-- Homies group: "מה זה אומר? שהשיחה נכשלה או שהוא סירב לשיחה? ומתי יהיה הניסיון ה2 מתוך 4?". The owner:
-- "build the automatic retry in the sandbox first".
--
-- THE RULE. When Tokomni answers a lead's first send with a server error (5xx), the lead goes back in the
-- queue for one more send a minute later, with the same external_id (debt-tools' dialer.ts, afterSend).
-- A second server error fails the lead and pauses the dialer, as one error did before. Neither counts as a
-- try: a send Tokomni refused never rang, so charges.attempts is untouched.
--
-- WHAT THIS CHANGES OF 049: two functions.
--   dialer_claim_next: a waiting lead whose not_before is still ahead is not taken yet (the minute), and
--     the send answer carries the lead's external_id, so the resend reuses it. Omni does not add a lead
--     with the same number, list and external_id while it still waits to be dialled (their 8 Nov
--     document). So a first send that went in after all is not added twice while it waits.
--   dialer_answered: if the tenant picks up within the minute, the first send went in after all. The
--     lead waiting for its resend then counts as ours: it is marked answered, so it is not sent again,
--     and the call's report fills it in like any other.
-- Otherwise the waiting lead is held like a pressed one. Stop cancels it, closing time and a missing token
-- cancel it (dialer_cancel_waiting), and a press of the same number answers "queued".
--
-- Applied by hand BEFORE the debt-tools that reads 'external_id' from the claim is deployed:
--   python scripts/supabase_sql.py supabase/052_dialer_resend.sql --apply
-- The old function on the new database: it ignores the claim's extra key and never gives a waiting lead a
-- not_before, so nothing changes until the new function is out. The new function on the old database
-- finds no 'external_id' key in the claim and does not resend at all. Safe to run again.
-- ---------------------------------------------------------------------------------------------------

-- 049's, with the minute: a waiting lead is taken only once its not_before has come, and the send
-- answer carries its external_id (null for a lead never sent).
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
    update dialer_state set paused_at = now(), paused_why = 'streak' where id = 1;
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

-- 049's, and a lead waiting for its resend (waiting, already sent once) is the one the tenant picked
-- up: the first send went in after all.
create or replace function dialer_answered(p_phone text, p_call_id text)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  hit uuid;
begin
  update dialer_calls
     set status = 'answered', answered_at = now(), vapi_call_id = p_call_id
   where id = (select id from dialer_calls
                where phone = p_phone
                  and (status in ('sending', 'ringing')
                       or (status = 'waiting' and sent_at is not null))   -- 052
                  and sent_at > now() - interval '15 minutes'
                order by sent_at desc limit 1)
  returning id into hit;
  update dialer_calls set status = 'cancelled', why = 'answered', ended_at = now()
   where phone = p_phone and status = 'scheduled';   -- 049
  return hit;
end;
$$;

-- 043's grants, unchanged by a replace; stated again so this file stands alone.
revoke all on function dialer_claim_next()            from public, anon, authenticated;
revoke all on function dialer_answered(text, text)    from public, anon, authenticated;
grant execute on function dialer_claim_next()         to service_role;
grant execute on function dialer_answered(text, text) to service_role;

comment on column dialer_calls.not_before is
  'Since 049 when a scheduled next try is due. Since 052 also when a waiting lead may be sent again '
  'after Tokomni answered its first send with a server error: a minute after that answer.';
