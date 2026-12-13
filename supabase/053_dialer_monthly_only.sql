-- 053 — the Dialer can call about the monthly fee only (13 Dec 2026)
--
-- Yonatan, in the Homies group (13 Dec): Weizmann 19 has a special collection beside its monthly
-- committee fee ("חוב עבר - יזם"), and automatic reminders cannot tell the two apart, so calling there
-- is not safe. The owner, 13 Dec: "build it as a switch fast".
--
-- THE RULE. A press on the Dialer page with the switch "monthly fee only" on calls about the monthly
-- fee alone. The tenant is told, and asked about, only the open months: no special payment is named,
-- counted in the amount, or given a try. The automatic next tries of that press (049) keep the mark.
-- A number that owes nothing but special payments is not queued (why 'special_only'). With the switch
-- off, which is how every press so far was made, nothing changes.
--
-- WHAT THIS ADDS
--   dialer_calls.monthly_only           the mark: set by the press, copied to each next try.
--   v_debt_call_queue_person_monthly    044's person view without the special payments. debt-tools
--                                       reads it in place of v_debt_call_queue_person for a marked call:
--                                       the amount, the months and the charges the agent is given.
--   dialer_queue(p_phones, p_monthly_only default false)
--                                       049's, with the monthly sums when marked. Called with p_phones
--                                       alone, as every dashboard so far does, it is 049's exactly.
--   dialer_schedule_redial              049's: a marked lead's next try is marked, and needs a monthly
--                                       debt with a try left.
--   dialer_count_try                    044's: a try of a marked lead is not counted on a special payment.
--
-- Applied by hand BEFORE the dashboard and debt-tools that use it are deployed:
--   python scripts/supabase_sql.py supabase/053_dialer_monthly_only.sql --apply
-- The old dashboard and debt-tools on the new database work as before: they never set the mark.
-- One transaction (the file is sent as one query), so dialer_queue is never missing. Safe to run again.
-- ---------------------------------------------------------------------------------------------------

alter table dialer_calls add column if not exists monthly_only boolean not null default false;

comment on column dialer_calls.monthly_only is
  'Since 053: the press asked for the monthly fee only. The call is told, and asked about, the open '
  'months alone (v_debt_call_queue_person_monthly), and its next tries keep the mark.';

-- ---------------------------------------------------------------------------------------------------
-- What a marked call is told: 044's person view, with the special payments left out
-- ---------------------------------------------------------------------------------------------------

-- 044's v_debt_call_queue_person, line for line, over the monthly rows only. So a tenant who owes only
-- special payments has no row here, and months_phrase is the months alone.
create or replace view v_debt_call_queue_person_monthly as
with mq as (
  select * from v_debt_call_queue where kind = 'monthly'
),
per_unit as (
  select q.resident_id, q.unit, sum(q.amount_raw) as unit_total
    from mq q
   group by q.resident_id, q.unit
),
units as (
  select p.resident_id,
         array_agg(p.unit order by p.unit)                                       as unit_list,
         array_agg(money_say(p.unit_total) || ' על דירה ' || p.unit order by p.unit) as unit_parts
    from per_unit p
   group by p.resident_id
),
years as (
  select q.resident_id,
         bool_and(extract(year from q.period)
                  = extract(year from (now() at time zone 'Asia/Jerusalem'))) as this_year_only
    from mq q
   group by q.resident_id
),
months as (
  select d.resident_id, array_agg(d.word order by d.period_month) as month_list
    from (
      select distinct q.resident_id,
             date_trunc('month', q.period) as period_month,
             case when y.this_year_only then q.month
                  else q.month || ' ' || extract(year from q.period)::int::text end as word
        from mq q
        join years y on y.resident_id = q.resident_id
    ) d
   group by d.resident_id
)
select
  q.resident_id,
  q.phone,
  min(q.first_name)                                      as first_name,
  min(q.gender)                                          as gender,
  min(q.card_last4)                                      as card_last4,
  hebrew_list(array_agg(distinct q.building), false)     as building,
  count(*)::int                                          as open_charges,
  array_length(u.unit_list, 1)                           as apartments_owing_count,
  u.unit_list                                            as apartments_owing,
  jsonb_agg(jsonb_build_object(
    'charge_id', q.charge_id,
    'unit',      q.unit,
    'period',    q.period,
    'amount',    q.amount_raw,
    'kind',      q.kind,
    'label',     q.label
  ) order by q.unit, q.period nulls last)                as charges,
  money_say(sum(q.amount_raw))                           as amount,
  case when array_length(u.unit_list, 1) = 1
       then 'דירה '  || u.unit_list[1]
       else 'דירות ' || hebrew_list(u.unit_list, true)
  end                                                    as apartments_phrase,
  hebrew_list(u.unit_parts, true)                        as breakdown_phrase,
  coalesce(hebrew_list(m.month_list, false), '')         as months_phrase,
  case when array_length(u.unit_list, 1) = 1 then u.unit_list[1] else '' end
                                                         as unit,
  max(q.attempt::int)::text                              as attempt,
  max(q.last_call_at)                                    as last_call_at
from mq q
join units       u on u.resident_id = q.resident_id
left join months m on m.resident_id = q.resident_id
group by q.resident_id, q.phone, u.unit_list, u.unit_parts, m.month_list;

alter view v_debt_call_queue_person_monthly set (security_invoker = on);

comment on view v_debt_call_queue_person_monthly is
  'Since 053: v_debt_call_queue_person without the special payments. What a Dialer call marked '
  '"monthly fee only" (dialer_calls.monthly_only) is told.';

-- ---------------------------------------------------------------------------------------------------
-- The press
-- ---------------------------------------------------------------------------------------------------

-- 049's, with p_monthly_only. Marked, the sums read the monthly charges only: the amount shown and
-- sent, the tries left, and who on a shared number owes the most. A number that owes, but only
-- special payments, is skipped as 'special_only'. The one-argument call stays 049's exactly.
drop function if exists dialer_queue(text[]);
create or replace function dialer_queue(p_phones text[], p_monthly_only boolean default false)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who      text := nullif(auth.jwt() ->> 'email', '');
  only_m   boolean := coalesce(p_monthly_only, false);
  p        text;
  queued   integer := 0;
  skipped  jsonb := '[]'::jsonb;
  t        record;
begin
  if who is null then
    return jsonb_build_object('error', 'not signed in');
  end if;
  perform pg_advisory_xact_lock(hashtext('homies-dialer'));

  for p in select distinct x from unnest(coalesce(p_phones, '{}'::text[])) x where x is not null limit 300 loop
    if p !~ '^\+972[0-9]{8,9}$' then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'number');
      continue;
    end if;
    if exists (select 1 from dialer_calls
                where phone = p and status in ('waiting', 'sending', 'ringing', 'answered', 'scheduled')) then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'queued');
      continue;
    end if;
    if exists (select 1 from dialer_calls
                where phone = p and status in ('ringing', 'answered', 'done', 'no_answer')
                  and dialer_israel_day(sent_at) = dialer_israel_day(now())) then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'today');
      continue;
    end if;

    -- Everyone on this number, as one call: a couple on one phone is one ring, shown under the
    -- one who owes the most, and a do-not-call from either keeps the number off the dialer.
    -- `here` is what this press calls about: everything, or (053) the monthly charges only.
    with per as (
      select r.id, r.full_name, r.do_not_call,
             coalesce(sum(c.amount) filter (where c.status = 'unpaid' and c.amount > 0), 0) as owed,
             coalesce(sum(c.amount) filter (where c.status = 'unpaid' and c.amount > 0
                                              and (not only_m or c.kind = 'monthly')), 0) as here,
             coalesce(sum(c.amount) filter (where c.status = 'unpaid' and c.amount > 0
                                              and (not only_m or c.kind = 'monthly')
                                              and c.attempts < 4), 0)    as callable,
             coalesce(max(c.attempts) filter (where c.status = 'unpaid' and c.amount > 0
                                                and (not only_m or c.kind = 'monthly')), 0) as tries
        from residents r
        left join charges c on c.resident_id = r.id
       where r.phone = p
       group by r.id, r.full_name, r.do_not_call
    )
    select (array_agg(id order by here desc, owed desc, id))[1]        as resident_id,
           (array_agg(full_name order by here desc, owed desc, id))[1] as name,
           coalesce(bool_or(do_not_call), false)                       as dnc,
           coalesce(sum(owed), 0)                                      as owed,
           coalesce(sum(here), 0)                                      as here,
           coalesce(sum(callable), 0)                                  as callable,
           coalesce(max(tries), 0)                                     as tries,
           count(*)                                                    as people
      into t
      from per;

    if t.people = 0 or t.resident_id is null then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'unknown');
    elsif t.dnc then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'dnc');
    elsif t.owed <= 0 then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'paid');
    elsif t.here <= 0 then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'special_only');   -- 053
    elsif t.callable <= 0 then
      skipped := skipped || jsonb_build_object('phone', p, 'why', 'tries');
    else
      insert into dialer_calls (resident_id, phone, name, amount, pressed_by, attempt, monthly_only)
      values (t.resident_id, p, t.name, t.here, who, t.tries + 1, only_m);
      queued := queued + 1;
    end if;
  end loop;

  return jsonb_build_object('queued', queued, 'skipped', skipped);
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- The next try, and the try counter
-- ---------------------------------------------------------------------------------------------------

-- 049's: a marked lead's next try is marked too, and is made only while a monthly debt with a try
-- left remains (a special payment alone is no reason to ring a marked number again).
create or replace function dialer_schedule_redial(p_prev uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  st  dialer_state;
  r   dialer_calls;
  ok  boolean;
  due timestamptz;
  nid uuid;
begin
  select * into st from dialer_state where id = 1;
  if not coalesce(st.redial, false) then
    return null;
  end if;
  select * into r from dialer_calls where id = p_prev;
  if not found or r.sent_at is null or r.resident_id is null then
    return null;
  end if;
  if exists (select 1 from dialer_calls where redial_of = r.id) then
    return null;
  end if;
  if exists (select 1 from dialer_calls
              where phone = r.phone and id <> r.id
                and status in ('waiting', 'sending', 'ringing', 'answered', 'scheduled')) then
    return null;
  end if;
  -- Everyone on this number, as dialer_queue reads it: some open debt with a try left, and nobody
  -- on it asked not to be called.
  select exists (select 1 from residents p join charges c on c.resident_id = p.id
                  where p.phone = r.phone and c.status = 'unpaid' and c.amount > 0
                    and (c.period is not null or c.kind = 'special') and c.attempts < 4
                    and (not r.monthly_only or c.kind = 'monthly'))   -- 053
         and not exists (select 1 from residents p where p.phone = r.phone and coalesce(p.do_not_call, false))
    into ok;
  if not coalesce(ok, false) then
    return null;
  end if;
  due := r.sent_at + coalesce(st.redial_after, interval '2 hours');
  insert into dialer_calls (resident_id, phone, name, amount, status, pressed_by, pressed_at,
                            not_before, attempt, redial_of, monthly_only)
  values (r.resident_id, r.phone, r.name, r.amount, 'scheduled', r.pressed_by, due,
          due, coalesce(r.attempt, 0) + 1, r.id, r.monthly_only)   -- 053: the mark
  on conflict do nothing
  returning id into nid;
  return nid;
end;
$$;

-- 044's, and a try of a marked lead is counted on the monthly charges only: the special payment was
-- not called about. The lead is the tenant's newest one sent, which is the one dialer_expire and
-- dialer_ended count for (one call is on the line at a time).
create or replace function dialer_count_try(p_resident uuid, p_outcome text)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  a      integer;
  only_m boolean;
begin
  if p_resident is null then
    return;
  end if;
  select d.monthly_only into only_m
    from dialer_calls d
   where d.resident_id = p_resident and d.sent_at is not null
   order by d.sent_at desc
   limit 1;
  update charges
     set attempts = attempts + 1, last_call_at = now()
   where resident_id = p_resident and status = 'unpaid' and amount > 0
     and (period is not null or kind = 'special') and attempts < 4
     and (not coalesce(only_m, false) or kind = 'monthly');   -- 053
  if p_outcome is not null then
    select max(attempts) into a from charges where resident_id = p_resident and status = 'unpaid';
    insert into call_outcomes (resident_id, outcome, attempt) values (p_resident, p_outcome, a);
  end if;
end;
$$;

-- ---------------------------------------------------------------------------------------------------
-- Who may call what: 043's and 049's, stated again (a new signature starts with the defaults)
-- ---------------------------------------------------------------------------------------------------

revoke all on function dialer_queue(text[], boolean)       from public, anon;
grant execute on function dialer_queue(text[], boolean)    to authenticated, service_role;
revoke all on function dialer_schedule_redial(uuid)        from public, anon, authenticated;
grant execute on function dialer_schedule_redial(uuid)     to service_role;
revoke all on function dialer_count_try(uuid, text)        from public, anon, authenticated;
grant execute on function dialer_count_try(uuid, text)     to service_role;

-- PostgREST learns the new dialer_queue now rather than at its next reload.
notify pgrst, 'reload schema';
