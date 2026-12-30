import test from "node:test";
import assert from "node:assert/strict";
import { createConfirmTokenRecord, signConfirmToken } from "./index.js";
import { handleConfirmationAck, handleConfirmationContext } from "./confirmation-ack.js";
import { handleConfirmationDetails } from "./confirmation-details.js";
import { handleModelConfirmationReissue } from "./confirmation-link-reissue.js";
import { confirmationRevision } from "../shared/confirmation-revision.mjs";

function world({ paid }) {
  const store = new Map(), writes = [];
  const note = `[MMD JOB EDIT v1] ${JSON.stringify({ request_id: "request_id_fixture_1", at: new Date().toISOString(), model_name: "Niko", model_changed: true })}`;
  const session = { id: "recSession", fields: {
    fldLTq2kZbyRv22IA: "sess1", fldojgjSQLaO0uQLX: "pay1", fldmwuvOaiCFdzzRa: "Confirmed", fld57fhdWqIcOy4Jp: "offered",
    fldTY5lE6m0kQf72n: paid ? "partial" : "pending", fldEcDkF7CH9VixWM: note, flddVz6eoWRHrzIQr: "Niko",
  } };
  const payment = { id: "recPayment", fields: {
    fldOO6SY49iDw8VBZ: "pay1", fld2wdhBvc8xrV6y5: "sess1", fldrr9g8ZZjqAbdKQ: "deposit",
    fldEJ1hmm7KwWuI6q: paid ? "Paid" : "Pending", fldJ7a0Ube9F0bmRy: paid ? "verified" : "pending_review",
  } };
  const http = async (input, init = {}) => {
    const request = input instanceof Request ? input : new Request(input, init);
    if (request.method === "PATCH") {
      const { fields } = await request.json();
      writes.push(fields); Object.assign(session.fields, fields);
      return Response.json(session);
    }
    if (request.url.includes("tblWGGJJOx5eBvBZJ")) return Response.json({ records: [payment] });
    return Response.json({ records: [session] });
  };
  const env = {
    PAYMENT_CONFIRMATION_SIGNING_SECRET: "test-only-model-link-secret", AUTH_SERVICE_ADMIN_TO_PAYMENTS: "service-test",
    PAY_SESSIONS_KV: { put: async (k, v) => store.set(k, v), get: async k => store.get(k) || null },
    ALLOWED_ORIGINS: "https://www.mmdbkk.com", AIRTABLE_BASE_ID: "base", AIRTABLE_API_KEY: "test", AIRTABLE_HTTP: { fetch: http },
  };
  const link = async (role, age, extra = {}) => {
    const iat = Math.floor(Date.now() / 1000) - age;
    const claims = { ...extra, kind: `${role}_confirm`, role, session_id: "sess1", payment_ref: "pay1", payment_type: "deposit", iat, exp: iat + 7200 };
    const token = await signConfirmToken(claims, env.PAYMENT_CONFIRMATION_SIGNING_SECRET);
    await createConfirmTokenRecord(env, token, claims);
    return token;
  };
  const post = (handler, t, role, extra = {}) => handler(new Request("https://sigil.mmdbkk.com/v1/confirm/x", {
    method: "POST", headers: { origin: "https://www.mmdbkk.com", "content-type": "application/json" },
    body: JSON.stringify({ t, expected_role: role, ...extra }),
  }), env);
  const reissue = () => handleModelConfirmationReissue(new Request("https://payments.internal/v1/internal/confirm/reissue-model", {
    method: "POST", headers: { "x-internal-token": "service-test", "content-type": "application/json" }, body: JSON.stringify({ session_id: "sess1" }),
  }), env);
  return { env, session, writes, http, link, post, reissue };
}

test("the previous model's link shows no job and confirms nothing after the job moves to another model", async t => {
  const w = world({ paid: true });
  t.mock.method(globalThis, "fetch", w.http);
  const old = await w.link("model", 3600);
  const { confirmation_revision } = await confirmationRevision(w.env, w.session, "sess1");
  for (const handler of [handleConfirmationDetails, handleConfirmationContext, handleConfirmationAck]) {
    const response = await w.post(handler, old, "model", { confirmation_revision });
    assert.equal(response.status, 401);
    const body = await response.json();
    assert.equal(body.error, "confirmation_token_not_active");
    assert.equal(JSON.stringify(body).includes("Niko"), false);
  }
  assert.equal(w.writes.length, 0);
  assert.equal((await w.post(handleConfirmationContext, await w.link("customer", 3600), "customer")).status, 200, "the customer keeps the same link");
});

for (const paid of [true, false]) test(`the new model's stored link works, deposit ${paid ? "approved" : "not approved"}`, async t => {
  const w = world({ paid });
  t.mock.method(globalThis, "fetch", w.http);
  const response = await w.reissue(), body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(Object.keys(w.writes[0]), ["fld0mFma9J9yfEaKb"]);
  const stored = w.session.fields.fld0mFma9J9yfEaKb;
  // Before the deposit is approved the link is stored for later, not handed out.
  assert.equal(body.model_confirmation_url, paid ? stored : undefined);
  assert.equal(body.held_until_payment_approval, paid ? undefined : true);
  const fresh = new URL(stored).searchParams.get("t");
  assert.equal((await w.post(handleConfirmationContext, fresh, "model")).status, 200);
});

test("without a model change, no link is made before the deposit is approved", async t => {
  const w = world({ paid: false });
  delete w.session.fields.fldEcDkF7CH9VixWM;
  t.mock.method(globalThis, "fetch", w.http);
  assert.equal((await w.reissue()).status, 409);
  assert.equal(w.writes.length, 0);
});

test("same job, model and payment accept only the current stored model token", async t => {
  const w = world({ paid: true });
  delete w.session.fields.fldEcDkF7CH9VixWM;
  t.mock.method(globalThis, "fetch", w.http);
  const old = await w.link("model", 60);
  const fresh = await w.link("model", 5);
  const current = "https://www.mmdbkk.com/sigil/confirm/job-model?t=" + encodeURIComponent(fresh);
  w.session.fields.fld0mFma9J9yfEaKb = current;
  const { confirmation_revision } = await confirmationRevision(w.env, w.session, "sess1");
  for (const handler of [handleConfirmationDetails, handleConfirmationContext, handleConfirmationAck]) {
    const response = await w.post(handler, old, "model", { confirmation_revision });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error, "confirmation_token_not_active");
  }
  assert.equal((await w.post(handleConfirmationContext, fresh, "model")).status, 200);
  assert.equal((await w.post(handleConfirmationDetails, fresh, "model")).status, 200);
  assert.equal((await w.post(handleConfirmationContext, await w.link("customer", 60), "customer")).status, 200);
  for (const value of [current + "&t=other", "invalid", current.replace("www.mmdbkk.com", "example.org")]) {
    w.session.fields.fld0mFma9J9yfEaKb = value;
    assert.equal((await w.post(handleConfirmationContext, fresh, "model")).status, 401);
  }
  assert.equal(w.writes.length, 0);
});

test("only verified neutral Partner claims have independent link ownership", async t => {
  const w = world({ paid: true });
  t.mock.method(globalThis, "fetch", w.http);
  w.session.fields.fld0mFma9J9yfEaKb = "https://mmdbkk.com/sigil/confirm/job-model?t=current";
  const both = { via: "partner", neutral: true };
  const previousModel = await w.link("model", 120, both);
  assert.equal((await w.post(handleConfirmationContext, previousModel, "model")).status, 401);
  delete w.session.fields.fldEcDkF7CH9VixWM;
  for (const flags of [{}, { via: "partner" }, { neutral: true }, { via: "partner", neutral: "true" }]) {
    const stale = await w.link("model", 120, flags);
    const response = await w.post(handleConfirmationContext, stale, "model", both);
    assert.equal(response.status, 401);
  }
  assert.equal(w.writes.length, 0);
});
