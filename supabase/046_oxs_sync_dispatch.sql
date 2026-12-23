-- 046 — start the OXS sync on the hour from pg_cron, not from GitHub's cron
--
-- Owner, 3 Dec: "ok lets do every hour so the bot is up to date". oxs-sync.yml asked GitHub for
-- `17 * * * *`, but GitHub's cron is best-effort on this repository: it started none of the first 15
-- hourly runs after the 3 Dec merge, then ran every 6 to 9 hours (4-6 Dec, all green). pg_cron here is
-- reliable (oxs-debts-sync ran 144 of 144 times in 24 hours), and a workflow_dispatch starts a run at
-- once. So this job asks GitHub to start oxs-sync.yml on main at minute 17 of every hour.
--
-- The token is not in this file. It is a fine-grained token made on ClixTeam579 (the repo's owner since
-- 23 Dec 2026, TheSuperShyy before; the job was pointed at the new address the same day, by hand),
-- Actions read and write on homies only, kept in the vault as 'github_dispatch_token' (from .env's
-- GITHUB_TOKEN_CLIX). GitHub answers a good dispatch with 204; net._http_response keeps the answer
-- for a few hours, and `select status_code, content from net._http_response order by id desc` shows it.
--
-- Two runs never overlap: oxs-sync.yml's concurrency group `oxs-sync` queues a run behind one still
-- going (a full pass is about 28 minutes). GitHub's own cron in that file is cut to one daily run, a
-- backstop for a day this job does not fire.
--
-- Applied by hand in one transaction, like 039 and 041-045 (schema_migrations stops at 038).
-- `select cron.unschedule('oxs-sync-dispatch');` turns it off.
-- ---------------------------------------------------------------------------------------------------

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron with schema pg_catalog;

-- cron.schedule with a name replaces a job of the same name, so this file can run again.
select cron.schedule(
  'oxs-sync-dispatch',
  '17 * * * *',
  $job$
  select net.http_post(
    url := 'https://api.github.com/repos/ClixTeam579/homies/actions/workflows/oxs-sync.yml/dispatches',
    headers := jsonb_build_object(
      'Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets
                                     where name = 'github_dispatch_token' limit 1),
      'Accept', 'application/vnd.github+json',
      'X-GitHub-Api-Version', '2022-11-28',
      'User-Agent', 'homies-pg-cron',
      'Content-Type', 'application/json'),
    body := '{"ref":"main"}'::jsonb,
    timeout_milliseconds := 15000
  );
  $job$
);
