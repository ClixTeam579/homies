#!/usr/bin/env python
"""A phone for an owed flat whose OXS debt record gives none, from the flat's own tenant list.

    python scripts/oxs_flat_contacts.py            # dry run: counts only, writes nothing
    python scripts/oxs_flat_contacts.py --apply    # replace oxs_flat_contacts (migration 054)

WHY (16 Dec 2026). The debt sync (debt-tools, every 10 minutes) puts a flat's debt on a phone GET /debts
gives for the flat's renters or owners. 43 of the 1,351 flats it named as owing gave none, an owner with
empty contact details or nobody at all, so no charge was written and the Dialer never showed them. For
some of them OXS's tenant list of the flat has a phone. The owner, on adding those by hand: "we dont need
to edit it all the time we need to find a solution for that". So every hour:

  1. GET /debts (finance key): the flats that owe whose renters and owners give no phone, by the debt
     sync's own rule (payersOf in supabase/functions/debt-tools/oxsdebts.ts).
  2. GET /apartments/:id/tenants?history=true (general key) for each, 1.5 s apart: the people OXS lists
     on the flat now (isActive, no leftOnDate), renters, owners and managers, the main one first, with
     every Israeli phone OXS has for them. Former tenants are never taken: OXS's building tenant list
     still marks some of them active, which is why this reads each flat's own list. On 16 Dec this found
     a phone for 9 of 41 such flats, 7 of them a manager's (GET /debts lists renters and owners only).
  3. With --apply: oxs_flat_contacts becomes that list, in one transaction. A flat whose read failed this
     hour keeps the phones it had. debt-tools gives these phones to the flat as its payers (withContacts)
     and writes its debt on the first, renters before owners, mobiles first.

A flat with no phone anywhere in OXS stays off the calls; the Dialer page lists it under its building as
having no phone in OXS, until a phone is added there.

Read-only against OXS, always: GETs only. It prints counts only, never a name, a phone or an amount:
Actions logs on this public repository are public, so there is no --quiet to forget.
"""
import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.request

sys.stdout.reconfigure(encoding="utf-8", errors="replace")

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
BASE = "https://api.oxs.co.il/api/external/v1"
GAP_S = 1.5          # the debt sync's spacing (OXS_GAP_MS): OXS allows 60 calls a minute per key
MIN_OWING = 200      # GET /debts has named over 1,300 flats; a shorter list is a broken answer

# OXS's payerType, as scripts/oxs_api_import.py reads it (1 tenant, 2 owner, 3 manager).
ROLES = {1: "renter", 2: "owner", 3: "manager"}


def env():
    d = {}
    for line in open(os.path.join(ROOT, ".env"), encoding="utf-8"):
        s = line.strip()
        if s and not s.startswith("#") and "=" in s:
            k, v = s.split("=", 1)
            d[k.strip()] = v.strip()
    return d


def get(path, key):
    """One GET; a 429 waits and tries again, twice at most. Raises on anything else."""
    for attempt in range(3):
        req = urllib.request.Request(BASE + path, headers={
            "x-api-key": key, "User-Agent": "homies-oxs-flat-contacts/1.0"})
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                body = json.loads(r.read().decode("utf-8"))
        except urllib.error.HTTPError as e:
            if e.code == 429 and attempt < 2:
                time.sleep(30)
                continue
            raise
        if body.get("status") != 1:
            raise RuntimeError(f"oxs status {body.get('status')}")
        return body.get("data")
    raise RuntimeError("oxs 429")


def e164(raw):
    """As debt-tools' e164: '050-123 4567', '972501234567', '00972…' -> '+972501234567'; else None."""
    if raw is None:
        return None
    d = re.sub(r"\D", "", str(raw))
    if d.startswith("00972"):
        d = d[5:]
    elif d.startswith("972"):
        d = d[3:]
    d = d.lstrip("0")
    return "+972" + d if 8 <= len(d) <= 9 else None


def clean_name(name):
    """'יעקב דיין - דירה 1' -> 'יעקב דיין', as debt-tools' cleanName."""
    return re.sub(r"\s+", " ", re.sub(r"\s*-\s*דירה\s*\S+\s*$", "", str(name or ""))).strip()


def phones_of(person):
    """Every phone OXS has for one payer object: mobile, phone, then the phones list (payersOf's order)."""
    cd = (person or {}).get("contactDetails") or {}
    raw = [cd.get("mobilePhone"), cd.get("phone")]
    for x in cd.get("phones") or []:
        raw.append((x.get("number") or x.get("numberOnly")) if isinstance(x, dict) else x)
    out = []
    for r in raw:
        p = e164(r)
        if p and p not in out:
            out.append(p)
    return out


def has_phone(row):
    """Whether a GET /debts row gives a phone for any renter or owner OXS has not marked inactive."""
    for p in (row.get("renters") or []) + (row.get("owners") or []):
        if p and p.get("isActive") is not False and phones_of(p):
            return True
    return False


def num(v):
    try:
        return float(v)
    except (TypeError, ValueError):
        return 0.0


def current(tenants):
    """The rows of a flat's tenant list for people living there now, with their phones, in order.

    -> ([{phone, name, role, rank}], untyped) where `untyped` counts current tenants with a phone and no
    payerType OXS documents. They are on the flat's list as living there, so they are taken as renters
    (2 flats on 16 Dec; the 7 others found that day were managers, payerType 3).
    """
    rows = [t for t in tenants or [] if isinstance(t, dict)
            and t.get("isActive") is True and not t.get("leftOnDate")
            and (t.get("payer") or {}).get("isActive") is not False]
    rows.sort(key=lambda t: 0 if t.get("isMain") else 1)   # stable: the list's own order otherwise
    out, seen, untyped = [], set(), 0
    for t in rows:
        payer = t.get("payer") or {}
        got = [p for p in phones_of(payer) if p not in seen]
        if not got:
            continue
        try:
            role = ROLES.get(int(t.get("payerType")))
        except (TypeError, ValueError):
            role = None
        if not role:
            untyped += 1
            role = "renter"
        for p in got:
            seen.add(p)
            out.append({"phone": p, "name": clean_name(payer.get("firstName")), "role": role, "rank": len(out)})
    return out, untyped


def write(dsn, contacts, failed):
    import psycopg

    with psycopg.connect(dsn, connect_timeout=15) as conn:
        with conn.transaction():
            gone = conn.execute(
                "delete from oxs_flat_contacts where apartment_ref <> all(%s::text[])", (sorted(failed),)).rowcount
            with conn.cursor() as cur:
                cur.executemany(
                    "insert into oxs_flat_contacts (apartment_ref, phone, name, role, rank, checked_at)"
                    " values (%s, %s, %s, %s, %s, now())",
                    [(ref, c["phone"], c["name"], c["role"], c["rank"])
                     for ref, rows in sorted(contacts.items()) for c in rows])
    return gone


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--apply", action="store_true", help="replace oxs_flat_contacts")
    a = ap.parse_args()

    e = env()
    for k in ("OXS_KEY_DEBTS", "OXS_KEY_GENERAL") + (("SUPABASE_DB_URL",) if a.apply else ()):
        if not e.get(k):
            sys.exit(f"{k} is empty in .env.")

    data = get("/debts", e["OXS_KEY_DEBTS"])
    rows = data.get("results") if isinstance(data, dict) else data
    rows = rows if isinstance(rows, list) else []
    if len(rows) < MIN_OWING:
        sys.exit(f"OXS named {len(rows)} owing flats, fewer than {MIN_OWING}: a broken answer. Nothing written.")

    wanted = []
    for r in rows:
        ref = str(r.get("apartmentId") or (r.get("apartment") or {}).get("_id") or "").strip()
        if ref and num(r.get("totalDebtWithCurrentMonth")) > 0 and not has_phone(r):
            wanted.append(ref)
    wanted = sorted(set(wanted))

    contacts, failed, untyped = {}, set(), 0
    for i, ref in enumerate(wanted):
        if i:
            time.sleep(GAP_S)
        try:
            got, n = current(get(f"/apartments/{ref}/tenants?history=true", e["OXS_KEY_GENERAL"]))
        except Exception as ex:   # one flat's read: its phones are kept as they were
            failed.add(ref)
            print(f"a tenant list was not read ({type(ex).__name__}{' ' + str(ex.code) if hasattr(ex, 'code') else ''})")
            continue
        untyped += n
        if got:
            contacts[ref] = got

    roles = {}
    for v in contacts.values():
        for c in v:
            roles[c["role"]] = roles.get(c["role"], 0) + 1
    print(f"OXS names {len(rows)} owing flats; {len(wanted)} owe with no payer phone in their debt record.")
    print(f"Read {len(wanted) - len(failed)} tenant lists ({len(failed)} failed): "
          f"{len(contacts)} flats have a current tenant with a phone, "
          f"{len(wanted) - len(failed) - len(contacts)} have none.")
    print("Phones by role: " + (", ".join(f"{k} {v}" for k, v in sorted(roles.items())) or "none")
          + (f" ({untyped} tenants with no payer type, taken as renters)" if untyped else "") + ".")

    if wanted and len(failed) * 2 > len(wanted):
        sys.exit("More than half the tenant lists failed: nothing written.")
    if not a.apply:
        print("Dry run: nothing written. Re-run with --apply.")
        return
    gone = write(e["SUPABASE_DB_URL"], contacts, failed)
    print(f"oxs_flat_contacts: {gone} rows replaced by {sum(len(v) for v in contacts.values())}"
          + (f"; {len(failed)} flats kept as they were" if failed else "") + ".")


if __name__ == "__main__":
    main()
