// Compiled-release QA only: fixture and three regression groups from the
// committed media suite. Each authenticated request uses one expanded
// trusted-service read for both verified identity and current tier evidence.
// No application-source imports or live services.
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";

globalThis.fetch = async () => { throw new Error("Compiled media QA blocks external fetch"); };
const artifact = new URL(process.env.PROFILES_MEDIA_QA_ARTIFACT || "./candidate.mjs", import.meta.url);
const bytes = readFileSync(artifact);
const digest = createHash("sha256").update(bytes).digest("hex");
assert.match(process.env.PROFILES_MEDIA_CANDIDATE_SHA256 || "", /^[a-f0-9]{64}$/);
assert.equal(digest, process.env.PROFILES_MEDIA_CANDIDATE_SHA256, "candidate must match the frozen release artifact");
const {default: worker} = await import(artifact);
assert.equal(typeof worker?.fetch, "function", "tests must use the real compiled default Worker");
const modelId = "recModel000000001";
const secondModelId = "recModel000000002";
const mediaId = "media_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const allowedViewerRef = "b".repeat(64);

function item(id, overrides = {}) {
  const fields = {
    Model: [modelId], media_id: id, media_type: "public_gallery", asset_role: "gallery_candidate",
    media_visibility: "public_candidate", review_status: "approved", public_safe: true,
    r2_bucket: "mmd-models", file_type: "image/webp", file_size_bytes: 100, ...overrides,
  };
  fields.private_original_key = overrides.private_original_key || `models/${fields.Model[0]}/asset/${id}.webp`;
  return { id: `recAsset${id.replace(/[^a-z0-9]/gi, "")}`, fields };
}
function mediaRequest(headers = {}, method = "GET") {
  return new Request(`https://sigil.mmdbkk.com/sigil/api/models/media/${mediaId}`, { method, headers });
}
function mediaEnv(state = {}) {
  const read = async (key, options) => {
    state.storageReads.push({ key, options });
    const asset = state.assets.find(asset => asset.fields.private_original_key === key)?.fields;
    if (!asset) return null;
    return { body: new Uint8Array(options?.range?.length || 100), size: 100,
      httpMetadata: { contentType: asset.file_type },
      customMetadata: { media_id: asset.media_id, model_record_id: asset.Model[0], sha256: "a".repeat(64) },
      ...state.objectOverride };
  };
  return { AIRTABLE_API_KEY: "synthetic", AIRTABLE_BASE_ID: "base",
    ALLOWED_ORIGINS: "https://mmdbkk.com,https://www.mmdbkk.com,https://sigil-booking.lovable.app,https://mmdprive.webflow.io",
    MMD_MODEL_ASSETS: { get: read, head: read } };
}
function mediaConsent(overrides = {}) {
  return { id: "recMediaConsent001", fields: {
    fldBPLNmVfbfjsNeN: [modelId], fldY8Jf7H70Tn1S93: "Public One",
    fld3KMefCywUTNIoQ: "public_model", fldInXMklAz53CiCq: "accepted", fldHk2h9Rf6g5UlZw: "approved",
    fldEkwim5KmCjA4rg: ["male", "female"], fldz20JiFUK9ubk1c: ["sport_activity"], fldQgqdiVPTMRfawj: ["sport_activity"],
    fldjo1NpDcB0JXk91: "curated", fldcnCF3KrdAd4cfa: true, fldFm1ouEn5TlyLUo: true,
    fldFM8T50S1zObdVP: "not_required", fldUMJEUVK3GNmomA: true, fldsD2K6T1UGyggvp: "granted",
    fld8M8tXWQsDpsouB: "2026-09-22T09:00:00.000Z", fldbI0gUNjwtIUXd2: "mmd-public-promo-consent-v1-20260922",
    fldB5TqIGAOvF01uj: "mmd_model_authenticated", fld1A7uvWaJIhwjOg: "", ...overrides,
  } };
}
async function withMediaInventory(options, run) {
  const state = { assets: [item(mediaId)], modelFields: { can_work_public: true, status: "active" },
    applications: [mediaConsent()], applicationReads: 0, storageReads: [], modelReads: 0, registryReads: 0, ...options };
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    assert.ok(!init.method || init.method === "GET", "media reads must never mutate records");
    const url = new URL(input);
    assert.equal(url.origin, "https://api.airtable.com", "media fixture must not contact external services");
    if (url.pathname.endsWith("/tblwUa8ySWln8OfaJ")) {
      state.applicationReads++;
      assert.ok(init.signal instanceof AbortSignal, "consent authority must be time-bounded");
      if (state.applicationDown) return new Response(null, { status: 503 });
      return Response.json(state.applicationPayload || { records: state.applications });
    }
    if (url.pathname.endsWith("/tblrpQXhHnbTU9RhW")) {
      state.registryReads++;
      return state.registryDown ? new Response(null, { status: 503 }) : Response.json({ records: state.assets });
    }
    if (/\/Models\/rec/.test(url.pathname)) {
      state.modelReads++;
      const id = url.pathname.split("/").pop();
      return state.modelDown ? new Response(null, { status: 503 }) : Response.json({ id, fields: state.modelFields });
    }
    if (url.pathname.endsWith("/Models")) return Response.json({ records: state.inventory || [] });
    return Response.json({ records: [] });
  };
  try { await run(state); } finally { globalThis.fetch = original; }
}

test("known Profiles media URLs recheck withdrawn consent for GET, HEAD and Range before R2", async () => {
  await withMediaInventory({ assets: [item(mediaId, { media_type: "profile_photo", asset_role: "profile_main" })],
    inventory: [{ id: modelId, fields: { working_name: "Public One", can_work_public: true, status: "active" } }],
  }, async state => {
    const env = mediaEnv(state), headers = { origin: "https://www.mmdbkk.com" };
    const search = () => worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&profile=1&customer_gender=male", { headers }), env);
    const initial = await (await search()).json();
    assert.equal(initial.items.length, 1);
    const url = "https://sigil.mmdbkk.com/sigil/api/models/media/" + initial.items[0].approved_media[0].media_id;
    const variants = [["GET", {}, 200], ["HEAD", {}, 200], ["GET", { range: "bytes=0-9" }, 206]];
    for (const [method, extra, status] of variants) {
      const response = await worker.fetch(new Request(url, { method, headers: { ...headers, ...extra } }), env);
      assert.equal(response.status, status);
      await response.arrayBuffer();
    }
    assert.equal(state.storageReads.length, 3);
    Object.assign(state.applications[0].fields, { fldsD2K6T1UGyggvp: "revoked", fld1A7uvWaJIhwjOg: "2026-12-14T12:00:00Z", fldUMJEUVK3GNmomA: false });
    assert.deepEqual((await (await search()).json()).items, []);
    const reads = state.applicationReads;
    for (const [method, extra] of variants) {
      const response = await worker.fetch(new Request(url, { method, headers: { ...headers, ...extra } }), env);
      assert.equal(response.status, 404);
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("access-control-allow-origin"), headers.origin);
      assert.equal(response.headers.get("content-range"), null);
      assert.equal(response.headers.get("location"), null);
      if (method === "HEAD") assert.equal((await response.arrayBuffer()).byteLength, 0);
      else assert.deepEqual(await response.json(), { ok: false, error: "media_not_found" });
    }
    assert.equal(state.applicationReads, reads + 3, "each known URL request rechecks current consent");
    assert.equal(state.storageReads.length, 3, "withdrawal blocks every storage read");
  });
});

function mediaViewerService(payload, status = 200) {
  const state = { payload, status, calls: 0 };
  return { state, env: {
    AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32),
    MEMBER_PAGES_WORKER: { fetch: async request => {
      state.calls++;
      const url = new URL(request.url);
      assert.equal(url.origin + url.pathname, "https://member-pages.internal/__internal/booking/discovery-viewer");
      assert.equal(request.method, "GET");
      assert.equal(url.search, "?context=identity&tiers=1");
      assert.equal(request.headers.get("x-mmd-booking-service-secret"), "s".repeat(32));
      assert.equal(request.headers.get("cookie"), "__Host-mmd_liff_session=opaque");
      assert.equal(request.headers.get("authorization"), null);
      assert.equal(request.headers.get("x-member-ref"), null);
      return Response.json(state.payload, { status: state.status });
    } },
  } };
}

test("media consent exception rejects client membership claims and verified identity without active membership", async () => {
  await withMediaInventory({ applications: [] }, async state => {
    const service = mediaViewerService({ ok: true, identity_binding_verified: true, memberRef: allowedViewerRef, tiers: ["public_member"] });
    const forged = new Request(mediaRequest().url + "?member_ref=" + allowedViewerRef + "&tiers=public_member&membership_status=active", {
      headers: { "x-member-ref": allowedViewerRef, "x-member-active": "true", authorization: "Bearer forged" },
    });
    assert.equal((await worker.fetch(forged, { ...mediaEnv(state), ...service.env })).status, 404);
    assert.equal(service.state.calls, 0);
    const identity = { ok: true, identity_binding_verified: true, memberRef: allowedViewerRef };
    for (const [payload, status] of [
      [identity, 200], [ { ...identity, tiers: [], membership_status: "active" }, 200],
      [{ ...identity, tiers: ["unrecognized"] }, 200], [{ ...identity, identity_binding_verified: false, tiers: ["public_member"] }, 200],
      [{ ...identity, memberRef: "recNotVerified", tiers: ["public_member"] }, 200], [{ ok: false }, 503],
    ]) {
      service.state.payload = payload; service.state.status = status;
      const callsBefore = service.state.calls;
      const response = await worker.fetch(mediaRequest({ cookie: "__Host-mmd_liff_session=opaque; unrelated=not-forwarded" }), { ...mediaEnv(state), ...service.env });
      assert.equal(response.status, 404);
      assert.equal(service.state.calls, callsBefore + 1, "each authenticated media request uses one expanded membership read");
    }
    assert.equal(service.state.calls, 6, "identity-only or invalid tier evidence never grants the exception");
    assert.equal(state.storageReads.length, 0);
  });
});

test("verified public member media access preserves current Model and registry restrictions", async () => {
  await withMediaInventory({ applications: [] }, async state => {
    const identity = { ok: true, identity_binding_verified: true, memberRef: allowedViewerRef };
    const service = mediaViewerService({ ...identity, tiers: ["public_member"] });
    const env = { ...mediaEnv(state), ...service.env };
    const headers = { cookie: "__Host-mmd_liff_session=opaque" };
    for (const [method, extra, status] of [["GET", {}, 200], ["HEAD", {}, 200], ["GET", { range: "bytes=0-9" }, 206]]) {
      const callsBefore = service.state.calls;
      const response = await worker.fetch(mediaRequest({ ...headers, ...extra }, method), env);
      assert.equal(response.status, status);
      assert.equal(service.state.calls, callsBefore + 1, "each allowed member request uses one expanded membership read");
      await response.arrayBuffer();
    }
    assert.equal(service.state.calls, 3, "each allowed member request needs current expanded tier proof");
    assert.equal(state.storageReads.length, 3);
    assert.equal(state.applicationReads, 0, "verified member uses the existing member view rather than nonmember promotion consent");
    state.modelFields.customer_discovery_policy_json = JSON.stringify({ schema_version: "model_customer_discovery_v1",
      require_verified_customer: true, blocked_member_refs: [allowedViewerRef] });
    assert.equal((await worker.fetch(mediaRequest(headers), env)).status, 404);
    delete state.modelFields.customer_discovery_policy_json;
    state.assets[0].fields.review_status = "revoked";
    assert.equal((await worker.fetch(mediaRequest(headers), env)).status, 404);
    state.assets[0].fields.review_status = "approved";
    state.modelFields.status = "hidden";
    assert.equal((await worker.fetch(mediaRequest(headers), env)).status, 404);
    state.modelFields.status = "active";
    service.state.payload = { ...identity, tiers: [] };
    assert.equal((await worker.fetch(mediaRequest(headers), env)).status, 404, "current membership loss removes the exception");
    assert.equal(state.storageReads.length, 3);
  });
});

