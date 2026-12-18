import test from "node:test";
import assert from "node:assert/strict";
import { partnerJobLink, partnerDashboardUrl, partnerSourceFromSnapshot, PARTNER_SOURCE_SNAPSHOT_FIELD } from "./src/partner-job-link.js";
import { projectJobs } from "./src/admin-dashboard-jobs.js";

const snap = (o) => JSON.stringify({ schema: "owner_job_source_selection_v1", ...o });

test("Partner jobs get a My Partner link carrying only the session id", () => {
  const link = partnerJobLink(snap({ source_kind: "partner", partner_name: "Kendo" }), "sess_abc_1");
  assert.deepEqual(link, { name: "Kendo", dashboard_url: "https://www.mmdbkk.com/partner/dashboard?session_id=sess_abc_1" });
  assert.equal(new URL(link.dashboard_url).searchParams.has("t"), false);
});

test("canonical agreement-capture snapshots (no source_kind) are Partner jobs too", () => {
  const raw = JSON.stringify({ partner_record_id: "recjegeHuesDmm7QP", model_record_id: "rec8i3ET5jDW9dgJZ", source: "canonical_agreement_capture" });
  assert.deepEqual(partnerJobLink(raw, "sess_x"), { name: "Partner", dashboard_url: "https://www.mmdbkk.com/partner/dashboard?session_id=sess_x" });
  assert.equal(partnerJobLink(JSON.stringify({ source_kind: "direct", partner_record_id: "recjegeHuesDmm7QP" }), "sess_x"), null);
  assert.equal(partnerJobLink(JSON.stringify({ partner_record_id: "nope" }), "sess_x"), null);
});

test("direct, unknown, malformed and unsafe inputs produce no link", () => {
  assert.equal(partnerJobLink(snap({ source_kind: "direct" }), "sess_1"), null);
  assert.equal(partnerJobLink("not json", "sess_1"), null);
  assert.equal(partnerJobLink(null, "sess_1"), null);
  assert.equal(partnerJobLink(snap({ source_kind: "partner", partner_name: "K" }), "a/b?x=1"), null);
  assert.equal(partnerDashboardUrl(""), null);
  assert.equal(partnerSourceFromSnapshot(snap({ source_kind: "partner" })).name, "Partner");
});

test("All Jobs projection exposes the Partner link only for Partner jobs", () => {
  const records = [
    { id: "recP", fields: { session_id: "sess_p", job_id: "J-P" } },
    { id: "recD", fields: { session_id: "sess_d", job_id: "J-D" } },
  ];
  const extras = {
    recP: { [PARTNER_SOURCE_SNAPSHOT_FIELD]: snap({ source_kind: "partner", partner_name: "Kendo" }) },
    recD: { [PARTNER_SOURCE_SNAPSHOT_FIELD]: snap({ source_kind: "direct" }) },
  };
  const byId = Object.fromEntries(projectJobs(records, new Date(), extras).map((j) => [j.session_id, j]));
  assert.equal(byId.sess_p.partner.name, "Kendo");
  assert.match(byId.sess_p.partner.dashboard_url, /partner\/dashboard\?session_id=sess_p$/);
  assert.equal(byId.sess_d.partner, null);
});
