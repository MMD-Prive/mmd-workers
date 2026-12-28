# Scheduled jobs · read-only candidate

GitHub retains the three existing schedules. This source registers no cron
triggers or public routes. It accepts only dry_run and rejects any other
mode before accessing Airtable. Do not deploy this configuration over the
running Worker because its existing triggers are managed separately.

Run `npm ci` and `npm test` in this directory. The build prepares a local
adapter from the unmodified email CLI. Tests invoke all three scheduled
handlers against synthetic data and compare reads with the original CLIs.
Activating timers or writes requires a separate release.
