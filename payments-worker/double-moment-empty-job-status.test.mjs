import test from "node:test";
import assert from "node:assert/strict";
import { canonicalJobEvidence } from "./double-moment-canonical-source.js";
import { checkoutFixture, CLIENT, JOB } from "./test-fixtures/double-moment-checkout.mjs";

const read = (change, options) => {
  const fixture = checkoutFixture();
  change(fixture.rows);
  return canonicalJobEvidence({ AIRTABLE_BASE_ID: "fixture", AIRTABLE_API_KEY: "fixture", AIRTABLE_HTTP: { fetch: r => fixture.fetch(r) } },
    { job_id: JOB, client_record_id: CLIENT }, false, options);
};
const follow = { emptyJobStatusFollowsSession: true };

test("an empty Job Status follows a confirmed session, only for the balance bill", async () => {
  const empty = rows => { delete rows.jobs[0].fields["Job Status"]; };
  assert.equal((await read(empty, follow)).session_id, "sess_dm_checkout");
  await assert.rejects(read(empty), /JOB_NOT_IN_APPROVABLE_STATE/, "discount approval keeps the strict rule");
});
test("a recorded job state is never overruled, and an unconfirmed session still stops", async () => {
  for (const state of ["Cancelled", "Pending"]) await assert.rejects(read(rows => { rows.jobs[0].fields["Job Status"] = state; }, follow), /JOB_NOT_IN_APPROVABLE_STATE/);
  await assert.rejects(read(rows => { delete rows.jobs[0].fields["Job Status"]; rows.sessions[0].fields["Session Status"] = "Pending"; }, follow), /JOB_NOT_IN_APPROVABLE_STATE/);
});
