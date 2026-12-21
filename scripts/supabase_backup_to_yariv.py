# -*- coding: utf-8 -*-
"""A backup of the live Supabase (HOMIES, nmxlhlmcnnggnnuxyelt) into Yariv's project (tfldjbwtghfgdwoyauio).

    python scripts/supabase_backup_to_yariv.py            # dry: the schema from live's catalog, to a file; nothing written
    python scripts/supabase_backup_to_yariv.py --apply    # REPLACES Yariv's public schema with a fresh copy; then verifies

WHY (21 Dec 2026, the owner: "lets clone everything in yariv database so we have backup"). There is no pg_dump on
this PC, so the schema is rebuilt from live's catalog, and Yariv's side is written through the Management API with
SUPABASE_NEW_ACCESS_TOKEN (his database password is not ours to read).

Live is only READ (a read-only psycopg session). Each run replaces the last backup: it is a snapshot, not a sync.
NOT copied, on purpose: cron jobs (they call live every 15 s, the Dialer among them, so a copy would double-dial),
pg_cron and pg_net, vault secrets, and the edge functions (their code is in git). Rows made on live while it runs
show as a count difference of a row or two at the end; that is live moving on, not a loss.
"""
import datetime, json, os, sys, time, urllib.parse, urllib.request, urllib.error
import psycopg

def load_env():
    env = {}
    for line in open(os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), ".env"), encoding="utf-8"):
        if "=" in line and not line.lstrip().startswith("#"):
            k, v = line.split("=", 1); env[k.strip()] = v.strip().strip('"').strip("'")
    return env
ENV = load_env()
REF = ENV["SUPABASE_NEW_PROJECT_REF"]
def yq(sql, ref=REF, token=None):
    token = token or ENV["SUPABASE_NEW_ACCESS_TOKEN"]
    body = json.dumps({"query": sql}).encode()
    r = urllib.request.Request("https://api.supabase.com/v1/projects/%s/database/query" % ref, data=body, method="POST",
                               headers={"Authorization": "Bearer " + token, "Content-Type": "application/json", "User-Agent": "client"})
    try:
        return json.load(urllib.request.urlopen(r, timeout=180))
    except urllib.error.HTTPError as e:
        raise RuntimeError("HTTP %s: %s" % (e.code, e.read().decode()[:600]))

APPLY = "--apply" in sys.argv
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.makedirs(os.path.join(ROOT, "local", "supabase-backup"), exist_ok=True)
OUT_SQL = os.path.join(ROOT, "local", "supabase-backup", "live-schema-%s.sql" % datetime.date.today().isoformat())
LIVE = psycopg.connect(ENV["SUPABASE_DB_URL"], connect_timeout=20)
LIVE.read_only = True
def lq(sql, *a):
    return LIVE.execute(sql, a).fetchall()
NOT_EXT = "not exists (select 1 from pg_depend d where d.objid = %s.oid and d.deptype = 'e')"

def ident(s):
    return '"' + s.replace('"', '""') + '"'

# ---------------------------------------------------------------- schema from live's catalog
tables = [r[0] for r in lq("select c.relname from pg_class c join pg_namespace n on n.oid=c.relnamespace "
                          "where n.nspname='public' and c.relkind='r' and " + NOT_EXT % "c" + " order by 1")]
seqs = lq("select c.relname, format_type(s.seqtypid,null), s.seqstart, s.seqincrement, s.seqmin, s.seqmax, s.seqcache, s.seqcycle "
          "from pg_sequence s join pg_class c on c.oid=s.seqrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'")
seq_owned = lq("select s.relname, t.relname, a.attname from pg_depend d join pg_class s on s.oid=d.objid and s.relkind='S' "
               "join pg_class t on t.oid=d.refobjid join pg_attribute a on a.attrelid=t.oid and a.attnum=d.refobjsubid "
               "join pg_namespace n on n.oid=s.relnamespace where n.nspname='public' and d.deptype in ('a','i')")
seq_vals = lq("select sequencename, last_value from pg_sequences where schemaname='public'")

pre = []      # sequences
tbl_ddl = {}  # table -> create
for name, typ, start, inc, mn, mx, cache, cyc in seqs:
    pre.append("CREATE SEQUENCE public.%s AS %s START %s INCREMENT %s MINVALUE %s MAXVALUE %s CACHE %s%s;"
               % (ident(name), typ, start, inc, mn, mx, cache, " CYCLE" if cyc else ""))
for t in tables:
    cols = lq("select a.attname, format_type(a.atttypid,a.atttypmod), a.attnotnull, pg_get_expr(d.adbin,d.adrelid), "
              "case when a.attcollation <> ty.typcollation and a.attcollation <> 0 then (select collname from pg_collation where oid=a.attcollation) end "
              "from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace "
              "join pg_type ty on ty.oid=a.atttypid left join pg_attrdef d on d.adrelid=a.attrelid and d.adnum=a.attnum "
              "where n.nspname='public' and c.relname=%s and a.attnum>0 and not a.attisdropped order by a.attnum", t)
    parts = []
    for name, typ, nn, dflt, coll in cols:
        p = "  %s %s" % (ident(name), typ)
        if coll: p += " COLLATE %s" % ident(coll)
        if dflt is not None: p += " DEFAULT %s" % dflt
        if nn: p += " NOT NULL"
        parts.append(p)
    tbl_ddl[t] = "CREATE TABLE public.%s (\n%s\n);" % (ident(t), ",\n".join(parts))
post_seq = ["ALTER SEQUENCE public.%s OWNED BY public.%s.%s;" % (ident(s), ident(t), ident(c)) for s, t, c in seq_owned]

funcs = [r[0] for r in lq("select pg_get_functiondef(p.oid) from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
                         "where n.nspname='public' and p.prokind in ('f','p') and " + NOT_EXT % "p" + " order by p.proname")]
cons = lq("select c.relname, k.conname, k.contype, pg_get_constraintdef(k.oid) from pg_constraint k join pg_class c on c.oid=k.conrelid "
          "join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' "
          "order by case k.contype when 'p' then 0 when 'u' then 1 when 'c' then 2 when 'x' then 3 else 4 end, 1, 2")
cons_sql = ["ALTER TABLE public.%s ADD CONSTRAINT %s %s;" % (ident(t), ident(n), d) for t, n, ty, d in cons if ty != "f"]
fk_sql = ["ALTER TABLE public.%s ADD CONSTRAINT %s %s;" % (ident(t), ident(n), d) for t, n, ty, d in cons if ty == "f"]
idx_sql = [r[0] + ";" for r in lq("select pg_get_indexdef(i.indexrelid) from pg_index i join pg_class c on c.oid=i.indrelid "
                                 "join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' "
                                 "and not exists (select 1 from pg_constraint k where k.conindid=i.indexrelid) order by 1")]
views = lq("select c.relname, pg_get_viewdef(c.oid), c.reloptions from pg_class c join pg_namespace n on n.oid=c.relnamespace "
           "where n.nspname='public' and c.relkind='v' and " + NOT_EXT % "c" + " order by 1")
view_sql = ["CREATE VIEW public.%s%s AS\n%s" % (ident(v), (" WITH (%s)" % ", ".join(o)) if o else "", d.rstrip().rstrip(";") + ";")
            for v, d, o in views]
trg_sql = [r[0] + ";" for r in lq("select pg_get_triggerdef(t.oid) from pg_trigger t join pg_class c on c.oid=t.tgrelid "
                                 "join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal order by 1")]
rls_sql = []
for t, force in lq("select c.relname, c.relforcerowsecurity from pg_class c join pg_namespace n on n.oid=c.relnamespace "
                   "where n.nspname='public' and c.relkind='r' and c.relrowsecurity"):
    rls_sql.append("ALTER TABLE public.%s ENABLE ROW LEVEL SECURITY;" % ident(t))
    if force: rls_sql.append("ALTER TABLE public.%s FORCE ROW LEVEL SECURITY;" % ident(t))
def policy_sql(schema):
    out = []
    for tn, pn, perm, roles, cmd, qual, chk in lq(
            "select tablename, policyname, permissive, roles, cmd, qual, with_check from pg_policies where schemaname=%s order by 1,2", schema):
        s = "CREATE POLICY %s ON %s.%s AS %s FOR %s TO %s" % (ident(pn), schema, ident(tn), perm, cmd,
                                                           ", ".join(r if r == "public" else ident(r) for r in roles))
        if qual: s += " USING (%s)" % qual
        if chk: s += " WITH CHECK (%s)" % chk
        out.append(s + ";")
    return out
pol_sql = policy_sql("public")
storage_pol_sql = policy_sql("storage")
storage_pol_names = [r[0] for r in lq("select policyname from pg_policies where schemaname='storage'")]

grant_sql = []
ROLES = ("anon", "authenticated", "service_role")
for kind, name, acl_owner in lq("select case c.relkind when 'S' then 'SEQUENCE' else 'TABLE' end, c.relname, c.relacl is not null "
                                "from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind in ('r','v','S')"):
    obj = "%s public.%s" % (kind, ident(name))
    grant_sql.append("REVOKE ALL ON %s FROM PUBLIC, anon, authenticated, service_role;" % obj)
for kind, name, grantee, priv in lq(
        "select case c.relkind when 'S' then 'SEQUENCE' else 'TABLE' end, c.relname, coalesce(r.rolname,'PUBLIC'), a.privilege_type "
        "from pg_class c join pg_namespace n on n.oid=c.relnamespace, aclexplode(c.relacl) a left join pg_roles r on r.oid=a.grantee "
        "where n.nspname='public' and c.relkind in ('r','v','S') and coalesce(r.rolname,'PUBLIC') <> 'postgres'"):
    if grantee in ("supabase_admin",): continue
    grant_sql.append("GRANT %s ON %s public.%s TO %s;" % (priv, kind, ident(name), grantee if grantee == "PUBLIC" else ident(grantee)))
for sig, grantee, priv in lq(
        "select p.oid::regprocedure::text, coalesce(r.rolname,'PUBLIC'), a.privilege_type from pg_proc p join pg_namespace n on n.oid=p.pronamespace, "
        "aclexplode(p.proacl) a left join pg_roles r on r.oid=a.grantee where n.nspname='public' and p.proacl is not null and "
        + NOT_EXT % "p" + " and coalesce(r.rolname,'PUBLIC') not in ('postgres','supabase_admin')"):
    grant_sql.append("GRANT EXECUTE ON FUNCTION %s TO %s;" % (sig, grantee if grantee == "PUBLIC" else ident(grantee)))
fn_revoke = ["REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated, service_role;" % r[0] for r in lq(
    "select p.oid::regprocedure::text from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' "
    "and p.proacl is not null and " + NOT_EXT % "p")]
comment_sql = []
for kind, name, sub, txt in lq(
        "select case c.relkind when 'v' then 'VIEW' else 'TABLE' end, c.relname, a.attname, d.description from pg_description d "
        "join pg_class c on c.oid=d.objoid and d.classoid='pg_class'::regclass join pg_namespace n on n.oid=c.relnamespace "
        "left join pg_attribute a on a.attrelid=c.oid and a.attnum=d.objsubid and d.objsubid>0 "
        "where n.nspname='public' and c.relkind in ('r','v')"):
    lit = "'" + txt.replace("'", "''") + "'"
    if sub: comment_sql.append("COMMENT ON COLUMN public.%s.%s IS %s;" % (ident(name), ident(sub), lit))
    else: comment_sql.append("COMMENT ON %s public.%s IS %s;" % (kind, ident(name), lit))
setval_sql = ["SELECT setval('public.%s', %s, true);" % (ident(s), v) for s, v in seq_vals if v is not None]

sections = [("sequences", pre), ("tables", list(tbl_ddl.values())), ("sequence ownership", post_seq), ("functions", funcs),
            ("constraints", cons_sql), ("foreign keys", fk_sql), ("indexes", idx_sql), ("views", view_sql),
            ("triggers", trg_sql), ("row level security", rls_sql), ("policies", pol_sql), ("function grants", fn_revoke),
            ("grants", grant_sql), ("comments", comment_sql), ("sequence values", setval_sql), ("storage policies", storage_pol_sql)]
with open(OUT_SQL, "w", encoding="utf-8") as f:
    f.write("-- Schema of the live HOMIES project (nmxlhlmcnnggnnuxyelt), read from its catalog.\n"
            "-- Public schema + storage policies. No cron jobs, vault secrets or data.\n\n")
    for name, stmts in sections:
        f.write("-- ===== %s (%d)\n" % (name, len(stmts)))
        f.write("\n\n".join(stmts) + "\n\n")
print("schema file:", OUT_SQL)
print({n: len(s) for n, s in sections})
if not APPLY:
    print("\nDry run: nothing written to Yariv's project. Re-run with --apply.")
    sys.exit(0)

# ---------------------------------------------------------------- apply to Yariv's project
def run(sql, retries=3):
    for i in range(retries):
        try:
            return yq(sql)
        except RuntimeError as e:
            if "timeout" in str(e).lower() and i < retries - 1:
                time.sleep(10); continue
            raise

def batch(label, stmts, prefix=""):
    if not stmts: return []
    try:
        run(prefix + "\n".join(stmts)); print("OK  %-20s %d" % (label, len(stmts))); return []
    except RuntimeError as e:
        failed = []
        for s in stmts:
            try: run(prefix + s)
            except RuntimeError as e2: failed.append((s, str(e2)[:300]))
        print("OK  %-20s %d, %d failed one by one" % (label, len(stmts) - len(failed), len(failed)))
        return failed

# 1. clear Yariv's public schema (the 13 Aug copy, saved to local/supabase-backup/ first)
old = run("select 'DROP VIEW IF EXISTS public.' || quote_ident(c.relname) || ' CASCADE;' s from pg_class c join pg_namespace n on n.oid=c.relnamespace "
          "where n.nspname='public' and c.relkind in ('v','m') union all "
          "select 'DROP TABLE IF EXISTS public.' || quote_ident(c.relname) || ' CASCADE;' from pg_class c join pg_namespace n on n.oid=c.relnamespace "
          "where n.nspname='public' and c.relkind='r' union all "
          "select 'DROP FUNCTION IF EXISTS ' || p.oid::regprocedure::text || ' CASCADE;' from pg_proc p join pg_namespace n on n.oid=p.pronamespace "
          "where n.nspname='public' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e') union all "
          "select 'DROP SEQUENCE IF EXISTS public.' || quote_ident(c.relname) || ' CASCADE;' from pg_class c join pg_namespace n on n.oid=c.relnamespace "
          "where n.nspname='public' and c.relkind='S'")
run("\n".join(r["s"] for r in old)); print("OK  cleared old public objects", len(old))

problems = []
NOBODY = "set check_function_bodies = off;\n"
problems += batch("sequences", pre)
# tables, then functions; anything that fails waits for the other and is retried
pending = list(tbl_ddl.values()) + funcs
for _ in range(4):
    nxt = []
    for s in pending:
        try: run(NOBODY + s)
        except RuntimeError as e: nxt.append((s, str(e)[:300]))
    if not nxt or len(nxt) == len(pending): pending = nxt; break
    pending = [s for s, _ in nxt]
if pending and isinstance(pending[0], tuple): problems += pending
elif pending: problems += [(s, "retry exhausted") for s in pending]
print("OK  tables + functions", len(tbl_ddl) + len(funcs) - len(pending))
problems += batch("sequence ownership", post_seq)

# 2. data: live rows as JSON, inserted with json_populate_recordset, no triggers or FKs yet
TAG = "$clonejson$"
def target_cols(schema, table):
    return [r["attname"] for r in run(
        "select a.attname from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace "
        "where n.nspname='%s' and c.relname='%s' and a.attnum>0 and not a.attisdropped and a.attgenerated='' and a.attidentity <> 'a' "
        "order by a.attnum" % (schema, table))]
def copy_rows(schema, table, limit_bytes=900_000):
    live_cols = [r[0] for r in lq("select a.attname from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace "
                                  "where n.nspname=%s and c.relname=%s and a.attnum>0 and not a.attisdropped and a.attgenerated=''", schema, table)]
    cols = [c for c in target_cols(schema, table) if c in live_cols]
    collist = ", ".join(ident(c) for c in cols)
    sel = ", ".join("t." + ident(c) for c in cols)
    n = 0; buf = []; size = 0
    def flush():
        nonlocal buf, size
        if not buf: return
        js = "[" + ",".join(buf) + "]"
        assert TAG not in js
        run("insert into %s.%s (%s) select %s from json_populate_recordset(null::%s.%s, %s%s%s) t"
            % (schema, ident(table), collist, sel, schema, ident(table), TAG, js, TAG))
        buf = []; size = 0
    with LIVE.cursor(name="c_%s_%s" % (schema, table)) as cur:
        cur.execute("select row_to_json(x)::text from (select %s from %s.%s) x" % (collist, schema, ident(table)))
        for (row,) in cur:
            buf.append(row); size += len(row.encode()); n += 1
            if size > limit_bytes: flush()
        flush()
    return n
counts = {}
for t in tables:
    try:
        counts[t] = copy_rows("public", t)
    except Exception as e:
        problems.append(("data " + t, str(e)[:300])); counts[t] = "FAILED"
print("OK  data", sum(v for v in counts.values() if isinstance(v, int)), "rows")
for t in ("users", "identities"):
    try: counts["auth." + t] = copy_rows("auth", t)
    except Exception as e: problems.append(("auth " + t, str(e)[:300]))

# 3. everything that would check or react to the data comes after it
problems += batch("constraints", cons_sql)
problems += batch("foreign keys", fk_sql)
problems += batch("indexes", idx_sql)
problems += batch("views", view_sql, NOBODY)
problems += batch("triggers", trg_sql)
problems += batch("row level security", rls_sql)
problems += batch("policies", pol_sql)
problems += batch("function grants", fn_revoke + [g for g in grant_sql if "ON FUNCTION" in g])
problems += batch("grants", [g for g in grant_sql if "ON FUNCTION" not in g])
problems += batch("comments", comment_sql)
problems += batch("sequence values", setval_sql)
existing_sp = {r["policyname"] for r in run("select policyname from pg_policies where schemaname='storage'")}
problems += batch("storage policies", [s for s, n in zip(storage_pol_sql, storage_pol_names) if n not in existing_sp])

# 4. storage files through the Storage API
def http(method, url, key, data=None, ctype=None, raw=False):
    h = {"apikey": key, "User-Agent": "client"}
    if key.startswith("ey"): h["Authorization"] = "Bearer " + key
    if ctype: h["Content-Type"] = ctype
    r = urllib.request.Request(url, data=data, method=method, headers=h)
    with urllib.request.urlopen(r, timeout=120) as resp:
        b = resp.read()
        return b if raw else (json.loads(b) if b else None)
LURL, LKEY = ENV["SUPABASE_URL"].rstrip("/"), ENV["SUPABASE_SERVICE_ROLE_KEY"]
YURL, YKEY = ENV["SUPABASE_NEW_URL"].rstrip("/"), ENV["SUPABASE_NEW_SECRET_KEY"]
files = 0
for bid, name, public, fsl, mimes in lq("select id, name, public, file_size_limit, allowed_mime_types from storage.buckets"):
    try:
        http("POST", YURL + "/storage/v1/bucket", YKEY, json.dumps({"id": bid, "name": name, "public": public,
             "file_size_limit": fsl, "allowed_mime_types": mimes}).encode(), "application/json")
    except urllib.error.HTTPError as e:
        if e.code not in (400, 409): problems.append(("bucket " + bid, "HTTP %s %s" % (e.code, e.read()[:200])))
    for oname, meta in lq("select name, metadata from storage.objects where bucket_id=%s", bid):
        try:
            body = http("GET", LURL + "/storage/v1/object/%s/%s" % (bid, urllib.parse.quote(oname)), LKEY, raw=True)
            r = urllib.request.Request(YURL + "/storage/v1/object/%s/%s" % (bid, urllib.parse.quote(oname)), data=body, method="POST",
                                       headers={"apikey": YKEY, "User-Agent": "client", "x-upsert": "true",
                                                "Content-Type": (meta or {}).get("mimetype") or "application/octet-stream"})
            urllib.request.urlopen(r, timeout=120).read(); files += 1
        except Exception as e:
            problems.append(("file %s/%s" % (bid, oname), str(e)[:200]))
print("OK  storage files", files)

# 5. verify: row counts and object counts, live against Yariv's
print("\nVERIFY (live -> yariv)")
bad = 0
for t in tables + ["auth.users", "auth.identities"]:
    sch, tb = (t.split(".") if "." in t else ("public", t))
    lv = lq("select count(*) from %s.%s" % (sch, ident(tb)))[0][0]
    yv = run("select count(*) n from %s.%s" % (sch, ident(tb)))[0]["n"]
    if lv != yv: bad += 1
    print("  %-34s %7s %7s %s" % (t, lv, yv, "" if lv == yv else "<-- DIFFERENT"))
OBJ = ("select (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='public' and relkind='r') tables, "
       "(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='public' and relkind='v') views, "
       "(select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where nspname='public' and relkind='i') indexes, "
       "(select count(*) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where nspname='public' and not exists (select 1 from pg_depend d where d.objid=p.oid and d.deptype='e')) functions, "
       "(select count(*) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where nspname='public' and not tgisinternal) triggers, "
       "(select count(*) from pg_policies where schemaname='public') policies, "
       "(select count(*) from pg_policies where schemaname='storage') storage_policies, "
       "(select count(*) from storage.objects) files, "
       "(select count(*) from pg_extension where extname in ('pg_cron','pg_net')) cron_or_net")
lo = dict(zip(["tables", "views", "indexes", "functions", "triggers", "policies", "storage_policies", "files", "cron_or_net"], lq(OBJ)[0]))
yo = run(OBJ)[0]
for k in lo:
    print("  %-34s %7s %7s %s" % (k, lo[k], yo[k], "" if lo[k] == yo[k] or k == "cron_or_net" else "<-- DIFFERENT"))
print("\nPROBLEMS:", len(problems))
for s, e in problems[:30]:
    print("  -", s.splitlines()[0][:120], "|", e[:220])
