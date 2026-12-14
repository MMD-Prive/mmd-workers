// Runtime metadata only. Never persist producer URLs, headers, console messages,
// exception messages/stacks, tokens, request/response bodies or customer data.
const PRODUCERS = new Set(["admin-worker","immigrate-worker","partner-shortlist-worker","public-access-worker"]);
const OUTCOMES = new Set(["ok", "exception", "exceededCpu", "exceededMemory", "canceled", "scriptNotFound", "responseStreamDisconnected", "unknown"]);
export function summarize(events) {
  const groups = new Map();
  for (const e of Array.isArray(events) ? events : []) {
    if (!PRODUCERS.has(e?.scriptName)) continue;
    const outcome = OUTCOMES.has(e.outcome) ? e.outcome : "unknown";
    const status = e.event?.response?.status;
    const http_status = Number.isInteger(status) && status >= 100 && status <= 599 ? status : null;
    const kind = e.event && Object.hasOwn(e.event, "scheduledTime") ? "scheduled" : e.event?.request ? "fetch" : "other";
    const key = JSON.stringify([e.scriptName, outcome, http_status, kind]);
    let row = groups.get(key);
    if (!row) {
      row = {schema: "mmd_job_board_runtime_v1", producer: e.scriptName, outcome, http_status, kind, invocations: 0, exceptions: 0, error_logs: 0, runtime_errors: 0};
      groups.set(key, row);
    }
    const exceptions = Array.isArray(e.exceptions) ? e.exceptions.length : 0;
    const errorLogs = Array.isArray(e.logs) ? e.logs.filter(l => l?.level === "error").length : 0;
    row.invocations++;
    row.exceptions += exceptions;
    row.error_logs += errorLogs;
    if (outcome !== "ok" || (http_status !== null && http_status >= 500) || exceptions || errorLogs) row.runtime_errors++;
  }
  return [...groups.values()];
}
export default {
  async tail(events) {
    for (const row of summarize(events)) {
      if (row.runtime_errors) console.error(row);
      else console.log(row);
    }
  },
};
