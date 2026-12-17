-- 056 (17 Dec 2026): staff take a number off the Dialer themselves, and put it back.
--
-- Homies' staff asked in the group: "she's asking us not to call the tenant. How do we cancel?"
-- They had no way to. Stop empties the whole queue, and the mark that keeps one number off,
-- residents.do_not_call (004), had no page; we set it by hand. The owner: "we need to add a permanent
-- fix on this one like we dont need to intervine and they can cancel themself".
--
-- The mark is the one the Dialer has read since 043, so nothing else changes:
--   * the list greys the row out with "ביקש שלא יתקשרו אליו" (dialer-board.ts blockOf, 'dnc');
--   * a press on it is refused (dialer_queue, 'dnc');
--   * no next try is made after a call that reached nobody (dialer_schedule_redial);
--   * a try that comes due is skipped (dialer_claim_next -> press_call, whose v_debt_call_queue
--     leaves do-not-call out).
-- The hourly import (scripts/oxs_api_import.py) and the debt sync (050) never write it on a number
-- they already have. It is read only on Dialer calls: the router gives the debt agent from
-- v_debt_call_queue_person only for a call the Dialer placed, so incoming calls and WhatsApp are as
-- before.
--
-- Setting it also cancels what is queued for the number now (why 'dnc'), so the page shows it at
-- once rather than when the try comes due. A call already ringing or talking goes on to its end.
-- Taking it off cancels nothing and queues nothing: the row can be pressed again. Who changed it
-- last, and when, is kept beside it.
--
-- Safe to run twice.

alter table residents add column if not exists do_not_call_by text;
alter table residents add column if not exists do_not_call_at timestamptz;

create or replace function dialer_set_do_not_call(p_phone text, p_on boolean)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  who       text := nullif(auth.jwt() ->> 'email', '');
  found_n   integer;
  changed   integer;
  cancelled integer := 0;
begin
  if who is null then
    return jsonb_build_object('error', 'signed_out');
  end if;
  if coalesce(p_phone, '') = '' or p_on is null then
    return jsonb_build_object('error', 'input');
  end if;
  perform pg_advisory_xact_lock(hashtext('homies-dialer'));

  select count(*) into found_n from residents where phone = p_phone;
  if found_n = 0 then
    return jsonb_build_object('found', 0, 'changed', 0, 'cancelled', 0);
  end if;

  update residents
     set do_not_call = p_on, do_not_call_by = who, do_not_call_at = now()
   where phone = p_phone and do_not_call is distinct from p_on;
  get diagnostics changed = row_count;

  if p_on then
    update dialer_calls set status = 'cancelled', why = 'dnc', ended_at = now()
     where phone = p_phone and status in ('waiting', 'scheduled');
    get diagnostics cancelled = row_count;
  end if;

  return jsonb_build_object('found', found_n, 'changed', changed, 'cancelled', cancelled);
end;
$$;

revoke all on function dialer_set_do_not_call(text, boolean) from public, anon;
grant execute on function dialer_set_do_not_call(text, boolean) to authenticated;
