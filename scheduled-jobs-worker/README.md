# mmd-scheduled-jobs-worker

Runs three maintenance scripts from `scripts/` on Cloudflare Cron Triggers instead of GitHub Actions schedules.

| Cron (UTC) | Bangkok | Script |
|---|---|---|
| `17 */6 * * *` | 01:17, 07:17, 13:17, 19:17 | `my-mmd-batch-preload.js` |
| `31 2 * * *` | 09:31 | `line-ofc-email-coverage-reconcile.js` |
| `45 2 * * *` | 09:45 | `line-official-legacy/canonical-identity-batch-commit.js` |

`JOBS_MODE` is `dry_run` (reads only) or `apply` (dry run, write, then check that nothing is left). Logs hold counts and error codes, never customer data.

## Going live

Each step needs the owner's approval.

1. Deploy with `JOBS_MODE = "dry_run"`. There is no route or public address.
2. The owner adds the secret `AIRTABLE_API_KEY` in the Cloudflare dashboard. Never put it in chat, a PR or this repo.
3. Wait for one successful `dry_run` log line per job and compare its counts with the last GitHub report.
4. Merge the removal of the three GitHub `schedule:` blocks, then set `JOBS_MODE = "apply"` and deploy.

To stop all writes, set `JOBS_MODE` back to `dry_run`. The GitHub workflows can still be started by hand; do not do that while a cron run is in progress.

A failed run shows as an error on the Worker's cron events in Cloudflare. It does not send an alert yet.
