# Scoped owned-job checkout acceptance

Keep `OWNED_JOB_CHECKOUT_ENABLED` absent or `false` while the two approved real LINE accounts are tested. The existing `jobAction` gate can additionally read one server-only JSON binding, `OWNED_JOB_CHECKOUT_TEST_SCOPE`. This change does not configure or activate that binding.

The JSON object has exactly these fields:

| Field | Required value |
| --- | --- |
| `issued_at` | Positive integer Unix time in milliseconds, no later than the current server time. |
| `expires_at` | Integer Unix time in milliseconds, later than the current server time and at most one hour after `issued_at`. |
| `entries` | One to eight exact tuples, covering at most two canonical Client records. |

Each entry has exactly `client_record_id`, `job_id`, `session_id`, `stage` and `payment_ref`. Use existing canonical values; `stage` is `deposit` or `final`, and `payment_ref` is the corresponding existing bill reference. A repeated Client/job/session/stage is invalid even if the reference differs. Unknown fields, malformed values, duplicates, an expired window or any invalid entry close the entire test scope.

The existing verified LINE session must first resolve to one canonical Client and that Client's linked Jobs/Sessions. The scope is matched against the resulting server-owned identifiers and current payment summary, never a browser account claim. Existing approval, amount, credit, signed-link, receipt, proof and LINE handoff/review checks still apply. Both listing and selection recheck the scope, so an expired scope blocks a previously displayed selection. The scope grants navigation only; existing signed checkout and proof processing keep their own guards.

Before configuration, confirm both actual LINE-to-Client mappings and the specific authorized job/session/bill tuples using the existing verified flow and authoritative records. Display names and QA fixture mappings are insufficient. Do not commit actual account, Client, job, session or payment identifiers to source, PR text or this document. No scope values are returned to the browser.

Reuse the existing entry `/my-mmd/payments?view=job_history` and original signed checkout. No new route, authentication header, impersonation or synthetic production identity is added. Remove the test binding after acceptance or let its short window expire. Global enablement remains a separate release decision after the required evidence passes.

Focused offline coverage is in `owned-job-history.test.mjs` under `scoped checkout`. It uses the existing fictional stores and signed-link fixture; it is not real LINE or payment acceptance.
