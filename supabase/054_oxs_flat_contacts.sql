-- 054 — a phone for an owed flat whose OXS debt record gives none (16 Dec 2026)
--
-- 16 Dec: of the 1,351 flats OXS's GET /debts named as owing, 43 listed no payer with a phone (an owner
-- with empty contact details, or nobody), so the debt sync wrote no charge for them and the Dialer never
-- showed them. For some of them OXS's own tenant list of the flat (GET /apartments/:id/tenants) has a
-- phone. The owner, on adding those by hand: "we dont need to edit it all the time we need to find a
-- solution for that".
--
-- THE TABLE. scripts/oxs_flat_contacts.py, in the hourly OXS sync, keeps here the phones of the people
-- OXS lists on the flat now (active, no left-on date) for each owed flat whose GET /debts row gives no
-- phone: renters, owners and managers (GET /debts lists no managers; 7 of the 9 flats found on 16 Dec had
-- one). debt-tools' sync (every 10 minutes) gives such a flat these phones as its payers (oxsdebts.ts,
-- withContacts), so its debt goes on the first of them and the flat reaches the Dialer. A flat GET /debts
-- gives a phone for is never here. A flat OXS has no Israeli phone for anywhere stays off the calls and is
-- listed on the Dialer page (dashboard, "no phone in OXS"), until someone adds a phone in OXS.
--
-- `role` is OXS's payerType (1 renter, 2 owner, 3 manager; none given is taken as a renter, someone the
-- flat's list has as living there); `rank` the phone's place in the flat's list, the main one first. debt-tools orders them as it orders a debt record's payers: renters before owners
-- (a manager counts as an owner), mobiles first.
--
-- Safe to run twice.

create table if not exists oxs_flat_contacts (
  apartment_ref text not null,
  phone         text not null,
  name          text not null default '',
  role          text not null check (role in ('renter', 'owner', 'manager')),
  rank          integer not null default 0,
  checked_at    timestamptz not null default now(),
  primary key (apartment_ref, phone)
);

alter table oxs_flat_contacts enable row level security;
drop policy if exists staff_read on oxs_flat_contacts;
create policy staff_read on oxs_flat_contacts for select to authenticated using (true);

-- The owed flats OXS has no phone for anywhere, for the Dialer page: the latest list's flats that owe
-- (this month included, as the Dialer's amounts are) and have no payer phone, the tenant list's included.
-- The page leaves out any flat an unpaid charge still puts on a phone.
create or replace view v_oxs_flats_no_phone as
select f.apartment_ref, f.address, f.number, f.with_month
  from oxs_debt_flats f
 where f.seen_at = (select max(seen_at) from oxs_debt_flats)
   and f.with_month > 0
   and coalesce(array_length(f.phones, 1), 0) = 0;

alter view v_oxs_flats_no_phone set (security_invoker = on);
