// Runs the existing maintenance scripts on Cloudflare Cron Triggers. The scripts own all data rules;
// this file only picks the job, repeats the workflow's phases, and logs counts.
import preload from "../../scripts/my-mmd-batch-preload.js";
import identity from "../../scripts/line-official-legacy/canonical-identity-batch-commit.js";
import email from "../../scripts/line-ofc-email-coverage-reconcile.js";

const FORBIDDEN_TABLES = ["MMD — Member Entitlements", "MMD — Points Ledger", "Payments", "Sessions"];

export function assertPreloadBoundary(report) {
  if (report?.ok !== true || report?.truth_writes !== false) throw new Error("preload_write_boundary_failed");
  const forbidden = new Set(report?.forbidden_writes || []);
  for (const table of FORBIDDEN_TABLES) {
    if (!forbidden.has(table)) throw new Error(`missing_forbidden_write_guard:${table}`);
  }
}

const pick = (source, keys) => Object.fromEntries(keys.map((key) => [key, source?.[key]]));

export const JOBS = {
  "17 */6 * * *": {
    name: "my-mmd-batch-preload",
    run: (options) => preload.runBatchPreload(options),
    check: assertPreloadBoundary,
    counts: (report) => ({
      ...pick(report.summary, ["canonical_clients_scanned", "planned_creates", "planned_updates", "unchanged"]),
      written: report.projected_rows_written,
    }),
  },
  "31 2 * * *": {
    name: "line-ofc-email-coverage-reconcile",
    run: (options) => email.run(options),
    counts: (report) => pick(report, ["line_clients", "before_with_valid_email", "selected_from_evidence", "conflicts",
      "still_missing", "planned_client_updates", "planned_member_updates", "pending_mutations"]),
  },
  "45 2 * * *": {
    name: "line-canonical-identity-batch-commit",
    run: (options) => identity.run(options),
    counts: (report) => pick(report, ["candidates_found", "newly_committed", "already_committed", "failed", "pending_mutations"]),
  },
};

const PHASES = {
  dry_run: [["dry_run", {}]],
  apply: [["dry_run", {}], ["apply", { apply: true }], ["idempotency", { assertIdempotent: true }]],
};
const RETRY_DELAY_MS = 35_000; // Airtable asks for 30 seconds of quiet after a rate-limit response.

// Only a code reaches the log: Airtable error text can quote a customer's data.
const errorCode = (error) => String(error?.code || error?.message || "unknown").match(/^[A-Za-z0-9_]+(?::\d+)?/)?.[0].slice(0, 80) || "unknown";
const transient = (code) => /^airtable_(?:request_failed:)?(?:429|5\d\d)|^airtable_request_timeout|^(?:Network|fetch|internal)$/.test(code);

export async function runJob(job, mode, { sleep = (ms) => new Promise((done) => setTimeout(done, ms)), log = console.log } = {}) {
  const phases = Object.hasOwn(PHASES, mode) ? PHASES[mode] : null;
  if (!phases) throw new Error("jobs_mode_invalid");
  for (const [phase, options] of phases) {
    for (let attempt = 1; ; attempt += 1) {
      const started = Date.now();
      try {
        const report = await job.run(options);
        job.check?.(report);
        log(JSON.stringify({ event: "scheduled_job", job: job.name, mode, phase, ok: true, attempt, ms: Date.now() - started, ...job.counts(report) }));
        break;
      } catch (error) {
        const code = errorCode(error);
        const retry = attempt < 2 && transient(code);
        log(JSON.stringify({ event: "scheduled_job", job: job.name, mode, phase, ok: false, attempt, retry, error: code }));
        // Repeating a phase is safe: each one re-reads Airtable and plans only what is still missing.
        if (!retry) throw new Error(`${job.name}:${phase}:${code}`);
        await sleep(RETRY_DELAY_MS);
      }
    }
  }
}

export default {
  async scheduled(controller, env) {
    const job = Object.hasOwn(JOBS, controller.cron) ? JOBS[controller.cron] : null;
    if (!job) throw new Error("scheduled_job_unknown_cron");
    if (!env.AIRTABLE_API_KEY) throw new Error("airtable_not_configured");
    await runJob(job, env.JOBS_MODE);
  },
};
