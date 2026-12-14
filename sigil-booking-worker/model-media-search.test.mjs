import { normalizeVisibilityContact, visibilityContactRef } from "../shared/model-visibility.mjs";
import { handleModelProfileDiscovery, verifiedContactRefs } from "../member-pages-worker/src/model-discovery-viewer.js";
import { handleLegacyAssetHost } from "./src/legacy-media-retirement.js";
import { handleModelDiscoverySettings } from "../admin-worker/src/model-customer-discovery-settings.js";
import { attachDiscoverySession } from "../member-pages-worker/src/booking-discovery-viewer.js";
import { applyModelDiscoverySettings, memberDiscoveryRef, ModelDiscoveryCoordinator } from "../admin-worker/src/model-customer-discovery-settings.js";
import { webcrypto } from "node:crypto";
import { handleDiscoveryViewer } from "../member-pages-worker/src/booking-discovery-viewer.js";
import { customerDiscoveryAllowed, resolveDiscoveryViewer } from "./src/customer-discovery-policy.js";
import test from "node:test";
import assert from "node:assert/strict";
import worker, { fetchPublicModelMedia, hydrateModelAssetPolicy, isPublicMedia, publicProfileFields } from "./src/model-image-policy-worker.js";
import bookingWorker, { buildCustomerDurationOffer, sanitizeModelForBooking } from "./src/index.js";
import runtimeWorker, { requestedScope } from "./src/runtime-index.js";

const modelId = "recModel000000001";
const secondModelId = "recModel000000002";
const mediaId = "media_aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const primaryMediaId = "media_bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb";
const galleryMediaId = "media_cccccccc-cccc-cccc-cccc-cccccccccccc";
const clipMediaId = "media_dddddddd-dddd-dddd-dddd-dddddddddddd";
const secondPrimaryMediaId = "media_eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee";


test("booking discovery requires canonical private folder entitlement and keeps protected models fail-closed", async () => {
  const record = {
    id: "recPrivateBooking01",
    fields: {
      working_name: "Atom IX",
      can_work_private: true,
      can_work_public: false,
      private_tier: "premium",
      private_real_name: "must-not-project",
      r2_prefix: "private/secret/path",
    },
  };

  assert.equal(sanitizeModelForBooking(record, { scope: "public", privateAllowed: false, env: {} }), null);
  assert.equal(sanitizeModelForBooking(record, { scope: "private", privateAllowed: false, allowedFolders: [], env: {} }), null);
  assert.equal(sanitizeModelForBooking(record, { scope: "booking", privateAllowed: false, allowedFolders: [], env: {} }), null);

  const booking = sanitizeModelForBooking(record, { scope: "booking", privateAllowed: true, allowedFolders: ["premium"], env: {} });
  assert.equal(booking.model_id, record.id);
  assert.equal(booking.working_name, "Atom IX");
  assert.equal(booking.scope, "private");
  assert.deepEqual(booking.duration_options, [90]);
  assert.equal(booking.booking_discovery, true);
  assert.equal(Object.hasOwn(booking, "private_real_name"), false);
  assert.equal(Object.hasOwn(booking, "drive_folder_id"), false);
  assert.equal(Object.hasOwn(booking, "r2_prefix"), false);

  assert.equal(sanitizeModelForBooking(record, { scope: "private", privateAllowed: true, allowedFolders: ["standard"], env: {} }), null);
  const privateAllowed = sanitizeModelForBooking(record, { scope: "private", privateAllowed: true, allowedFolders: ["premium"], env: {} });
  assert.equal(privateAllowed.model_id, record.id);

  const protectedRecord = {
    id: "recProtectedBooking1",
    fields: {
      working_name: "EMs11 Example",
      unique_key: "EMs11",
      can_work_private: true,
      private_tier: "exclusive",
    },
  };
  assert.equal(sanitizeModelForBooking(protectedRecord, { scope: "private", privateAllowed: true, allowedFolders: ["exclusive"], env: {} }), null);

  const getUrl = new URL("https://sigil.mmdbkk.com/sigil/api/models/search?q=Atom%20IX&scope=booking");
  assert.equal(await requestedScope(new Request(getUrl), getUrl), "booking");

  const postUrl = new URL("https://sigil.mmdbkk.com/sigil/api/models/search");
  assert.equal(await requestedScope(new Request(postUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ scope: "booking" }),
  }), postUrl), "booking");
});

test("customer rate is explicitly tied to 90 minutes while Standard 120-minute price remains Per-review", () => {
  const offer = buildCustomerDurationOffer({
    duration_options: [90, 120],
    sales_control: {
      configured: true,
      price_visible: true,
      customer_rate_thb: 15000,
      requires_per_approval: false,
    },
  }, { requested_duration_minutes: 120, work_lane: "pn" });

  assert.equal(offer.price_visible, true);
  assert.equal(offer.customer_rate_thb, 15000);
  assert.equal(offer.base_rate_duration_minutes, 90);
  assert.deepEqual(offer.duration_offers, [
    {
      duration_minutes: 90,
      price_visible: true,
      customer_rate_thb: 15000,
      requires_per_approval: false,
      rate_review_required: false,
    },
    {
      duration_minutes: 120,
      price_visible: false,
      customer_rate_thb: null,
      requires_per_approval: true,
      rate_review_required: true,
    },
  ]);
  assert.equal(offer.requested_duration_offer.duration_minutes, 120);
  assert.equal(offer.requested_duration_offer.price_visible, false);
  assert.equal(offer.requested_duration_offer.customer_rate_thb, null);
  assert.equal(offer.rate_review_required, true);
});

test("Premium 90-minute offer may expose its canonical resolved customer rate", () => {
  const offer = buildCustomerDurationOffer({
    duration_options: [90],
    sales_control: {
      configured: true,
      price_visible: true,
      customer_rate_thb: 18000,
      requires_per_approval: false,
    },
  }, { requested_duration_minutes: 90, work_lane: "vip" });

  assert.equal(offer.base_rate_duration_minutes, 90);
  assert.equal(offer.requested_duration_offer.price_visible, true);
  assert.equal(offer.requested_duration_offer.customer_rate_thb, 18000);
  assert.equal(offer.rate_review_required, false);
});

test("registry lookup joins canonical Model links across pages without relying on names", async () => {
  const original = globalThis.fetch;
  const reads = [];
  globalThis.fetch = async (input, init = {}) => {
    assert.ok(!init.method || init.method === "GET");
    const url = new URL(input);
    reads.push(url);
    assert.doesNotMatch(url.searchParams.get("filterByFormula"), /FIND|ARRAYJOIN|Same Name/);
    return Response.json(url.searchParams.has("offset") ? { records: [
      item(secondPrimaryMediaId, { Model: [secondModelId], asset_role: "profile_main" }),
    ] } : { records: [
      item(primaryMediaId, { asset_role: "profile_main", media_type: "profile_photo" }),
      item(galleryMediaId),
      item(clipMediaId, { media_type: "intro_video", file_type: "video/mp4" }),
      item(`media_${"f".repeat(32)}`, { media_type: "private_gallery" }),
      item(`media_${"1".repeat(32)}`, { public_safe: false }),
    ], offset: "next-page" });
  };
  try {
    const grouped = await fetchPublicModelMedia(mediaEnv(), [{ model_id: modelId }, { model_id: secondModelId, working_name: "Same Name" }]);
    assert.equal(reads.length, 2);
    assert.equal(grouped.get(modelId).primary.media_id, primaryMediaId);
    assert.deepEqual(grouped.get(modelId).photos.map(m => m.media_id), [galleryMediaId]);
    assert.deepEqual(grouped.get(modelId).clips.map(m => m.media_id), [clipMediaId]);
    assert.equal(grouped.get(secondModelId).primary.media_id, secondPrimaryMediaId);
  } finally { globalThis.fetch = original; }
});

test("search returns only approved_media descriptors and removes every legacy storage field", async () => {
  await withMediaInventory({ assets: [
    item(primaryMediaId, { asset_role: "profile_main" }), item(galleryMediaId),
    item(clipMediaId, { media_type: "intro_video", file_type: "video/mp4" }),
    item(`media_${"2".repeat(32)}`, { review_status: "pending_review" }),
    item(`media_${"3".repeat(32)}`, { media_type: "private_gallery" }),
  ] }, async () => {
    const legacy = { model_id: modelId, scope: "public", working_name: "Public One", height_cm: 180,
      public_image_url: "https://drive.google.com/secret", cover_url: "https://storage.invalid/secret",
      r2_prefix: "private/secret", private_original_key: "private/secret", drive_folder_id: "secret",
      primary_image_url: "https://storage.invalid/secret", additional_images: [{ url: "https://storage.invalid/secret" }],
      approved_media: [{ media_id: "forged" }], arbitrary_url: "https://storage.invalid/secret" };
    const projected = await hydrateModelAssetPolicy(mediaEnv(), { ok: true, model: legacy, items: [legacy] });
    assert.deepEqual(projected.model, projected.items[0]);
    assert.deepEqual(projected.model.approved_media, [
      { media_id: primaryMediaId, media_source: "mmd_model_media_assets", kind: "photo" },
      { media_id: clipMediaId, media_source: "mmd_model_media_assets", kind: "clip" },
    ]);
    assert.deepEqual(projected.model.gallery_media, [{ media_id: galleryMediaId, media_source: "mmd_model_media_assets", kind: "photo" }]);
    assert.equal(projected.model.height_cm, 180);
    assert.equal(projected.model.primary_media_id, primaryMediaId);
    assert.doesNotMatch(JSON.stringify(projected), /https?:|drive_folder|private_original|r2_|public_image_url|cover_url|primary_image_url|additional_images/);
  });
});

test("missing credentials, registry failure, non-public and hidden Models never restore media fallbacks", async () => {
  const legacy = { model_id: modelId, scope: "public", public_image_url: "https://legacy.invalid/secret" };
  const noCredentials = await hydrateModelAssetPolicy({}, { ok: true, model: legacy, items: [legacy] });
  assert.deepEqual(noCredentials.model.approved_media, []);
  assert.doesNotMatch(JSON.stringify(noCredentials), /legacy.invalid|public_image_url/);
  for (const options of [
    { registryDown: true }, { modelFields: { can_work_public: false, can_work_private: true } },
    { modelFields: { status: "hidden" } }, { modelFields: { working_name: "EMs11 Protected" } }, { modelDown: true },
  ]) {
    await withMediaInventory(options, async () => {
      const result = await hydrateModelAssetPolicy(mediaEnv(), { ok: true, items: [legacy] });
      assert.deepEqual(result.items[0].approved_media, []);
      assert.doesNotMatch(JSON.stringify(result), /legacy.invalid|public_image_url/);
    });
  }
  await withMediaInventory({}, async () => {
    const result = await hydrateModelAssetPolicy(mediaEnv(), { ok: true, items: [{ ...legacy, scope: "private" }] });
    assert.deepEqual(result.items[0].approved_media, []);
  });
});

test("public media policy rejects unsafe, unapproved, ambiguous or mismatched registry assets", () => {
  const base = item(mediaId).fields;
  assert.equal(isPublicMedia(base), true);
  assert.equal(isPublicMedia({ ...base, review_status: "active" }), true, "Model gallery is available after upload");
  assert.equal(isPublicMedia({ ...base, review_status: "active", asset_role: "profile_main" }), false, "gallery cannot promote itself to cover");
  for (const override of [
    { Model: [] }, { Model: [modelId, secondModelId] }, { media_id: "unsafe/../id" },
    { media_type: "private_gallery" }, { review_status: "pending_review" }, { review_status: "revoked" },
    { public_safe: false }, { private_safe: true }, { flash_safe: true },
    { media_visibility: "private_candidate" }, { asset_role: "private_gallery" },
    { r2_bucket: "mmd-private-model-media" }, { private_original_key: "models/another/secret.webp" },
    { private_original_key: `models/${modelId}/../secret.webp` }, { file_type: "text/html" },
  ]) assert.equal(isPublicMedia({ ...base, ...override }), false, JSON.stringify(override));
});

test("public media GET streams approved R2 bytes, supports ranges and prevents authorization caching", async () => {
  await withMediaInventory({ assets: [item(mediaId, { media_type: "intro_video", file_type: "video/mp4" })] }, async (state) => {
    for (const [range, status, contentRange, length] of [[null, 200, null, "100"], ["bytes=0-9", 206, "bytes 0-9/100", "10"], ["bytes=-10", 206, "bytes 90-99/100", "10"], ["bytes=95-200", 206, "bytes 95-99/100", "5"]]) {
      const response = await worker.fetch(mediaRequest({ origin: "https://mmdbkk.com", ...(range ? { range } : {}) }), mediaEnv(state));
      assert.equal(response.status, status);
      assert.equal(response.headers.get("content-range"), contentRange);
      assert.equal(response.headers.get("content-length"), length);
      assert.equal(response.headers.get("access-control-allow-origin"), "https://mmdbkk.com");
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.equal(response.headers.get("cloudflare-cdn-cache-control"), "no-store");
      assert.equal(response.headers.get("location"), null);
      await response.arrayBuffer();
    }
    assert.equal(state.storageReads.length, 4);
    assert.equal(state.modelReads, 4);
    assert.equal(state.registryReads, 4);
    assert.deepEqual(state.storageReads[1].options, { range: { offset: 0, length: 10 } });
  });
});

test("media gate rechecks revocation and current public Model state on every request", async () => {
  await withMediaInventory({}, async (state) => {
    assert.equal((await worker.fetch(mediaRequest(), mediaEnv(state))).status, 200);
    state.assets[0].fields.review_status = "revoked";
    assert.equal((await worker.fetch(mediaRequest(), mediaEnv(state))).status, 404);
    state.assets[0].fields.review_status = "approved";
    state.modelFields.can_work_public = false;
    state.modelFields.can_work_private = true;
    assert.equal((await worker.fetch(mediaRequest(), mediaEnv(state))).status, 404);
    state.modelFields.can_work_public = true;
    state.modelFields.status = "hidden";
    assert.equal((await worker.fetch(mediaRequest(), mediaEnv(state))).status, 404);
    assert.equal(state.storageReads.length, 1);
  });
});

test("direct media requests fail closed for missing, duplicated, unlinked or unverified assets", async () => {
  for (const options of [
    { assets: [] }, { assets: [item(mediaId), item(mediaId)] }, { assets: [item(mediaId, { Model: [] })] },
    { registryDown: true }, { modelDown: true }, { objectOverride: { size: 99 } },
    { objectOverride: { customMetadata: { media_id: "other" } } },
    { objectOverride: { httpMetadata: { contentType: "text/html" } } },
  ]) await withMediaInventory(options, async (state) => {
    const response = await worker.fetch(mediaRequest({ origin: "https://sigil-booking.lovable.app" }), mediaEnv(state));
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("access-control-allow-origin"), "https://sigil-booking.lovable.app");
    assert.doesNotMatch(await response.text(), /models\/|private_original|api.airtable/);
  });
});

test("MMD, Lovable and Webflow origins support GET, HEAD, preflight and readable denials", async () => {
  await withMediaInventory({}, async (state) => {
    for (const origin of mediaEnv().ALLOWED_ORIGINS.split(",")) {
      for (const method of ["GET", "HEAD", "OPTIONS"]) {
        const response = await worker.fetch(mediaRequest({ origin }, method), mediaEnv(state));
        assert.equal(response.status, method === "OPTIONS" ? 204 : 200);
        assert.equal(response.headers.get("access-control-allow-origin"), origin);
        assert.equal(response.headers.get("vary"), "Origin");
        if (method !== "GET") assert.equal((await response.arrayBuffer()).byteLength, 0);
      }
    }
    const readCount = state.registryReads;
    const blocked = await worker.fetch(mediaRequest({ origin: "https://untrusted.example" }), mediaEnv(state));
    assert.equal(blocked.status, 403);
    assert.equal(blocked.headers.get("access-control-allow-origin"), null);
    assert.equal(state.registryReads, readCount);
    const method = await worker.fetch(mediaRequest({ origin: "https://mmdbkk.com" }, "POST"), mediaEnv(state));
    assert.equal(method.status, 405);
    for (const range of ["bytes=100-", "bytes=-0", "bytes=20-10", "bytes=-", "bytes=1-2,5-6"]) {
      assert.equal((await worker.fetch(mediaRequest({ range }), mediaEnv(state))).status, 416);
    }
    for (const suffix of ["../secret", "%broken", "not-a-media-id"]) {
      const response = await worker.fetch(new Request(`https://sigil.mmdbkk.com/sigil/api/models/media/${suffix}`), mediaEnv(state));
      assert.equal(response.status, 404);
    }
  });
});

test("runtime entrypoint GET and POST Public search expose the same approved_media contract without private Models", async () => {
  await withMediaInventory({ inventory: [
    { id: modelId, fields: { working_name: "Public One", can_work_public: true, status: "active" } },
    { id: secondModelId, fields: { working_name: "Private One", can_work_private: true, private_tier: "premium" } },
  ] }, async (state) => {
    for (const method of ["GET", "POST"]) {
      const response = await runtimeWorker.fetch(new Request(`https://sigil.mmdbkk.com/sigil/api/models/search${method === "GET" ? "?scope=public&search_mode=booking" : ""}`, {
        method, headers: { origin: "https://sigil-booking.lovable.app", "content-type": "application/json" },
        ...(method === "POST" ? { body: JSON.stringify({ scope: "public", search_mode: "booking" }) } : {}),
      }), mediaEnv(state));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("access-control-allow-origin"), "https://sigil-booking.lovable.app");
      const payload = await response.json();
      assert.deepEqual(payload.items.map(model => model.model_id), [modelId]);
      assert.deepEqual(payload.items[0].approved_media, []);
      assert.deepEqual(payload.items[0].gallery_media, [{ media_id: mediaId, media_source: "mmd_model_media_assets", kind: "photo" }]);
      assert.equal(payload.items[0].primary_media_id, "");
      assert.doesNotMatch(JSON.stringify(payload), /public_image_url|cover_url|https?:|private_original_key|r2_key|drive_folder/);
    }
  });
});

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

test("direct media fails closed for missing, stale, mismatched or malformed consent authority", async () => {
  const stalePayload = JSON.stringify({ mmd_nonmember_profile_image_consent: true,
    mmd_nonmember_promo_roles: ["sport_activity"], mmd_public_promo_consent_version: "mmd-public-promo-consent-v1-20260922" });
  const cases = [
    ["missing application", { applications: [] }],
    ["missing canonical link cannot use matching name", { applications: [mediaConsent({ fldBPLNmVfbfjsNeN: [] })] }],
    ["different canonical Model", { applications: [mediaConsent({ fldBPLNmVfbfjsNeN: [secondModelId] })] }],
    ["ambiguous canonical Model", { applications: [mediaConsent({ fldBPLNmVfbfjsNeN: [modelId, secondModelId] })] }],
    ["unreviewed application", { applications: [mediaConsent({ fldInXMklAz53CiCq: "pending" })] }],
    ["disjoint approved and consented roles", { applications: [mediaConsent({ fldQgqdiVPTMRfawj: ["everyday_companion"] })] }],
    ["old consent version", { applications: [mediaConsent({ fldbI0gUNjwtIUXd2: "retired-version" })] }],
    ["malformed timestamp", { applications: [mediaConsent({ fld8M8tXWQsDpsouB: "not-a-timestamp" })] }],
    ["unknown consent source", { applications: [mediaConsent({ fldB5TqIGAOvF01uj: "legacy-import" })] }],
    ["old payload cannot override withdrawal", { applications: [mediaConsent({ fldJ9ldETtMF2Qbqf: stalePayload,
      fldsD2K6T1UGyggvp: "revoked", fld1A7uvWaJIhwjOg: "2026-12-14T12:00:00Z", fldUMJEUVK3GNmomA: false })] }],
    ["consent source unavailable", { applicationDown: true }],
    ["malformed consent inventory", { applicationPayload: { records: "invalid" } }],
  ];
  for (const [name, options] of cases) await withMediaInventory(options, async state => {
    const response = await worker.fetch(mediaRequest(), mediaEnv(state));
    assert.equal(response.status, 404, name);
    assert.deepEqual(await response.json(), { ok: false, error: "media_not_found" }, name);
    assert.equal(state.storageReads.length, 0, name);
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
      assert.equal(url.searchParams.get("context"), "identity");
      assert.equal(url.searchParams.get("tiers"), "1");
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
      const response = await worker.fetch(mediaRequest({ cookie: "__Host-mmd_liff_session=opaque; unrelated=not-forwarded" }), { ...mediaEnv(state), ...service.env });
      assert.equal(response.status, 404);
    }
    assert.equal(service.state.calls, 6);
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
      const response = await worker.fetch(mediaRequest({ ...headers, ...extra }, method), env);
      assert.equal(response.status, status);
      await response.arrayBuffer();
    }
    assert.equal(service.state.calls, 3);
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

test("booking intake stores approved MMD media registry provenance and fails closed on unknown sources", async () => {
  const originalFetch = globalThis.fetch;
  const persisted = [];
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /^https:\/\/api\.airtable\.com\/v0\/test-base\//);
    if (init.method === "POST") {
      const fields = JSON.parse(init.body).fields;
      persisted.push(fields);
      return Response.json({ id: "recTestBooking", fields });
    }
    return Response.json({ records: [] });
  };
  try {
    for (const [source, expected] of [["mmd_model_media_assets", "mmd_model_media_assets"], ["unexpected_source", "manual_review"]]) {
      const response = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ booking_ref: `test_${source}`, budget_thb: 4000, selected_model_id: modelId, model_asset_source: source, suppress_telegram_notify: true }),
      }), { AIRTABLE_API_KEY: "test-key", AIRTABLE_BASE_ID: "test-base" });
      assert.equal(response.status, 200);
      assert.equal((await response.json()).ok, true);
      assert.equal(persisted.at(-1).model_asset_source, expected);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("SIGIL Search intake requires budget, strips customer-supplied storage URLs, and persists Per-review draft context", async () => {
  const originalFetch = globalThis.fetch;
  const persisted = [];
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /^https:\/\/api\.airtable\.com\/v0\/test-base\//);
    if (init.method === "POST") {
      const fields = JSON.parse(init.body).fields;
      persisted.push(fields);
      return Response.json({ id: "recSearchDraft", fields });
    }
    return Response.json({ records: [] });
  };
  try {
    const missingBudget = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        search_mode: "search",
        lane: "private",
        model_scope: "private",
        customer_lane: "both",
        work_lane: "pn",
        spec: "สูง คุยอังกฤษได้",
        suppress_telegram_notify: true,
      }),
    }), { AIRTABLE_API_KEY: "test-key", AIRTABLE_BASE_ID: "test-base" });
    assert.equal(missingBudget.status, 422);
    assert.equal((await missingBudget.json()).error, "budget_required");
    assert.equal(persisted.length, 0);

    const accepted = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        booking_ref: "search_001",
        request_status: "confirmed", // forged customer input must be ignored
        search_mode: "search",
        lane: "private",
        model_scope: "private",
        customer_lane: "both",
        work_lane: "pn",
        budget_thb: 15000,
        spec: "สูง คุยอังกฤษได้",
        preferred_model_name: "Jasper",
        telegram_post_url: "https://t.me/c/1668261779/1234",
        fallback_allowed: true,
        duration_minutes: 90,
        service_context: "dinner",
        review_requested: true,
        resolved_image_url: "https://drive.google.com/private.jpg",
        drive_folder_id_snapshot: "drive-secret-folder",
        r2_key_snapshot: "private/key.webp",
        resolver_payload_json: { filters: { review_requested: true } },
        suppress_telegram_notify: true,
      }),
    }), { AIRTABLE_API_KEY: "test-key", AIRTABLE_BASE_ID: "test-base" });
    assert.equal(accepted.status, 200);
    const acceptedPayload = await accepted.json();
    assert.equal(acceptedPayload.ok, true);
    assert.equal(acceptedPayload.request_status, "request_pending_admin_review");
    const fields = persisted.at(-1);
    assert.equal(fields["Request Status"], "draft");
    assert.equal(fields.Source, "sigil_search");
    assert.equal(Object.hasOwn(fields, "resolved_image_url"), false);
    assert.equal(Object.hasOwn(fields, "drive_folder_id_snapshot"), false);
    assert.equal(Object.hasOwn(fields, "r2_key_snapshot"), false);
    const resolver = JSON.parse(fields.resolver_payload_json);
    assert.equal(resolver.job_creation_state, "waiting_for_per");
    assert.equal(resolver.customer_search.budget.max_thb, 15000);
    assert.equal(resolver.customer_search.customer_lane, "both");
    assert.equal(resolver.customer_search.work_lane, "pn");
    assert.equal(resolver.customer_search.telegram_reference, "https://t.me/c/1668261779/1234");
    assert.equal(resolver.customer_search.duration_minutes, 90);
    assert.equal(resolver.customer_search.service_context, "dinner");
    assert.equal(resolver.customer_search.review_requested, true);
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("Public booking intake rejects missing or malformed budgets before any side effects", async (t) => {
  let calls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    calls++;
    assert.fail("invalid Public budget must not read, write, or notify");
  });
  const invalid = [
    [{}, "budget_required"],
    [{ budget_thb: "" }, "budget_required"],
    [{ budget_thb: "   " }, "budget_required"],
    [{ budget_thb: null }, "budget_required"],
    [{ budget_thb: 0 }, "public_budget_below_minimum"],
    [{ budget_thb: 3499 }, "public_budget_below_minimum"],
    [{ budget_thb: -4000 }, "public_budget_below_minimum"],
    [{ budget_thb: "-4000" }, "public_budget_invalid"],
    [{ budget_thb: 4000.5 }, "public_budget_invalid"],
    [{ budget_thb: "4000.50" }, "public_budget_invalid"],
    [{ budget_thb: "4000abc" }, "public_budget_invalid"],
    [{ budget_thb: "4e3" }, "public_budget_invalid"],
    [{ budget_thb: "40,00" }, "public_budget_invalid"],
    [{ budget_thb: "4,,000" }, "public_budget_invalid"],
    [{ budget_thb: Number.MAX_SAFE_INTEGER + 1 }, "public_budget_invalid"],
    [{ budget_thb: {} }, "public_budget_invalid"],
    [{ budget_thb: { toString: null } }, "public_budget_invalid"],
    [{ budget_thb: [4000] }, "public_budget_invalid"],
    [{ budget_thb: true }, "public_budget_invalid"],
    [{ budget_thb: false }, "public_budget_invalid"],
    [{ budget: "4000abc" }, "public_budget_invalid"],
    [{ budget_max_thb: { toString: "4000" } }, "public_budget_invalid"],
    [{ budget_band: { toString: "4000_10000" } }, "public_budget_invalid"],
    [{ budget_thb: 4000, budget_band: { toString: null } }, "public_budget_invalid"],
    [{ budget_band: true }, "public_budget_invalid"],
    [{ budget_band: "unknown" }, "public_budget_invalid"],
    [{ budget_band: "under_10000" }, "public_budget_below_minimum"],
    [{ budget_thb: 0, budget: 4000 }, "public_budget_below_minimum"],
    [{ budget_thb: "4000abc", budget_band: "4000_10000" }, "public_budget_invalid"],
    [{ budget_thb: 4000, budget: 5000 }, "public_budget_invalid"],
    [{ resolver_payload_json: { filters: { budget_thb: 4000 } }, budget_thb: "" }, "budget_required"],
    [{ resolver_payload_json: { filters: { budget_thb: { toString: null } } } }, "public_budget_invalid"],
  ];
  for (const [input, expected] of invalid) {
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ lane: "public", model_scope: "public", search_mode: "booking", ...input }),
    }), { AIRTABLE_API_KEY: "fixture-only", AIRTABLE_BASE_ID: "appBudgetFixture" });
    assert.equal(response.status, 422, JSON.stringify(input));
    assert.equal((await response.json()).error, expected, JSON.stringify(input));
  }
  assert.equal(calls, 0);
});

test("Public intake preserves exact whole-baht aliases, legacy bands and filter precedence", async (t) => {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, "https://api.airtable.com", "fixture cannot contact external services");
    assert.equal(url.pathname, "/v0/appBudgetFixture/BudgetFixtures");
    if ((init.method || "GET") === "GET") return Response.json({ records: [] });
    assert.equal(init.method, "POST");
    const fields = JSON.parse(init.body).fields;
    writes.push(fields);
    return Response.json({ id: "recBudgetFixture01", fields });
  });
  const cases = [
    ...[3500, 3999, 4000, 4499, 4999, 5000].map(amount => [{ budget_thb: amount }, 0, amount]),
    [{ budget_thb: "3500" }, 0, 3500],
    [{ budget_thb: "4000" }, 0, 4000],
    [{ budget: " 4,000 " }, 0, 4000],
    [{ budget_max_thb: "4,000.00" }, 0, 4000],
    [{ budget_thb: "", budget: 4000 }, 0, 4000],
    [{ budget_thb: null, budget_max_thb: "4000" }, 0, 4000],
    [{ budget_thb: "4000", budget: 4000, budget_max_thb: "4,000" }, 0, 4000],
    [{ budget_thb: "4000.00", budget_band: "custom" }, 0, 4000],
    [{ budget_thb: "", budget_band: "3500_10000" }, 3500, 10000],
    ...["4000_10000", "4_10", "4k_10k"].map(band => [{ budget_thb: "", budget_band: band }, 4000, 10000]),
    ...["5000_10000", "5_10", "5k_10k", "4500_10000", "4_5_10", "4_5k_10k"]
      .map(band => [{ budget_thb: "", budget_band: band }, 5000, 10000]),
    [{ budget_thb: null, budget_band: "10000_20000" }, 10000, 20000],
    [{ budget_band: "30000_plus" }, 30000, null],
    [{ resolver_payload_json: { filters: { budget_thb: "4000" } } }, 0, 4000],
    [{ resolver_payload_json: { filters: { budget_thb: "3499" } }, budget_thb: 5000 }, 0, 5000],
    [{ resolver_payload_json: { filters: { budget_thb: "", budget_band: "4500_10000" } },
       budget_thb: "", budget_band: "4500_10000" }, 5000, 10000],
  ];
  for (const [input, min, max] of cases) {
    const before = writes.length;
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({
        booking_ref: "book_budget_fixture_" + before, lane: "public", model_scope: "public",
        search_mode: "booking", request_status: "confirmed", suppress_telegram_notify: true, ...input,
      }),
    }), { AIRTABLE_API_KEY: "fixture-only", AIRTABLE_BASE_ID: "appBudgetFixture",
      AIRTABLE_TABLE_BOOKING_REQUESTS_ID: "BudgetFixtures" });
    assert.equal(response.status, 200, JSON.stringify(input));
    const data = await response.json();
    assert.equal(data.request_status, "request_pending_admin_review");
    assert.equal(data.telegram_notify.skipped, true);
    assert.equal(writes.length, before + 1);
    assert.equal(writes[before]["Request Status"], "draft");
    const budget = JSON.parse(writes[before].resolver_payload_json).customer_search.budget;
    assert.equal(budget.provided, true);
    assert.equal(budget.min_thb, min);
    assert.equal(budget.max_thb, max);
  }
});

test("required Public intake budget does not alter optional Profiles search or Private parsing", async (t) => {
  const writes = [];
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : input);
    assert.equal(url.origin, "https://api.airtable.com");
    assert.ok(url.pathname.startsWith("/v0/appBudgetFixture/"));
    if ((init.method || "GET") === "GET") return Response.json({ records: [] });
    assert.equal(init.method, "POST");
    assert.equal(url.pathname, "/v0/appBudgetFixture/BudgetFixtures");
    const fields = JSON.parse(init.body).fields;
    writes.push(fields);
    return Response.json({ id: "recBudgetFixture01", fields });
  });
  const env = { AIRTABLE_API_KEY: "fixture-only", AIRTABLE_BASE_ID: "appBudgetFixture",
    AIRTABLE_TABLE_BOOKING_REQUESTS_ID: "BudgetFixtures", AIRTABLE_TABLE_MODELS_ID: "Models",
    AIRTABLE_TABLE_MODEL_OFFER_RULES_ID: "Rules" };
  const search = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&profile=1"), env);
  assert.equal(search.status, 200);
  assert.equal((await search.json()).ok, true);
  assert.equal(writes.length, 0);
  for (const input of [{}, { budget_thb: "4000abc" }]) {
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ lane: "private", model_scope: "private", search_mode: "booking",
        suppress_telegram_notify: true, ...input }),
    }), env);
    assert.equal(response.status, 200);
  }
  assert.equal(writes.length, 2);
  assert.equal(JSON.parse(writes[0].resolver_payload_json).customer_search.budget.provided, false);
  assert.equal(JSON.parse(writes[1].resolver_payload_json).customer_search.budget.max_thb, 4000);
});

test("Public Model search and intake enforce the 3,500 THB budget floor", async () => {
  const originalFetch = globalThis.fetch;
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount += 1;
    return Response.json({ records: [] });
  };
  try {
    const searchResponse = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&search_mode=search&budget_thb=3499"), {
      AIRTABLE_API_KEY: "test-key",
      AIRTABLE_BASE_ID: "test-base",
    });
    assert.equal(searchResponse.status, 200);
    const searchBody = await searchResponse.json();
    assert.equal(searchBody.validation_error, true);
    assert.deepEqual(searchBody.errors, ["public_budget_below_minimum"]);
    assert.equal(fetchCount, 0);

    const intakeResponse = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        booking_ref: "public_budget_3499",
        search_mode: "search",
        lane: "public",
        model_scope: "public",
        customer_lane: "both",
        budget_thb: 3499,
        suppress_telegram_notify: true,
      }),
    }), {
      AIRTABLE_API_KEY: "test-key",
      AIRTABLE_BASE_ID: "test-base",
    });
    assert.equal(intakeResponse.status, 422);
    assert.equal((await intakeResponse.json()).error, "public_budget_below_minimum");
    assert.equal(fetchCount, 0);
    for (const amount of [3500, 3999, 4000]) {
      const accepted = await worker.fetch(new Request(`https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&search_mode=search&budget_thb=${amount}`), {
        AIRTABLE_API_KEY: "test-key",
        AIRTABLE_BASE_ID: "test-base",
      });
      assert.equal(accepted.status, 200);
      assert.equal((await accepted.json()).ok, true, `Public search accepts ${amount} THB`);
    }
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test("Public Model intake restores MMD Public Job V2 and rejects PN/VIP semantics", async () => {
  const originalFetch = globalThis.fetch;
  const persisted = [];
  globalThis.fetch = async (url, init = {}) => {
    assert.match(String(url), /^https:\/\/api\.airtable\.com\/v0\/test-base\//);
    if (init.method === "POST") {
      const fields = JSON.parse(init.body).fields;
      persisted.push(fields);
      return Response.json({ id: "recPublicDraft", fields });
    }
    return Response.json({ records: [] });
  };
  try {
    const forbidden = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        booking_ref: "public_forbidden_pn",
        budget_thb: 4000,
        lane: "public",
        model_scope: "public",
        work_lane: "pn",
        job_class: "pn",
        suppress_telegram_notify: true,
      }),
    }), { AIRTABLE_API_KEY: "test-key", AIRTABLE_BASE_ID: "test-base" });
    assert.equal(forbidden.status, 422);
    assert.equal((await forbidden.json()).error, "public_job_private_type_forbidden");
    assert.equal(persisted.length, 0);

    const invalidCare = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        booking_ref: "public_invalid_care",
        budget_thb: 4000,
        lane: "public",
        model_scope: "public",
        public_job: {
          schema_version: "mmd_public_job_v2",
          format: "dining",
          duties: "ไปทานข้าวและช่วยดูแลแขก",
          customer_count: 2,
          care_count: 3,
          model_count: 1,
        },
        suppress_telegram_notify: true,
      }),
    }), { AIRTABLE_API_KEY: "test-key", AIRTABLE_BASE_ID: "test-base" });
    assert.equal(invalidCare.status, 422);
    assert.equal((await invalidCare.json()).error, "public_job_care_count_invalid");
    assert.equal(persisted.length, 0);

    const accepted = await worker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        booking_ref: "public_job_v2_001",
        budget_thb: 4000,
        lane: "public",
        model_scope: "public",
        job_class: "dining",
        customer_lane: "both",
        public_job: {
          schema_version: "mmd_public_job_v2",
          format: "dining",
          duties: "ไปทานข้าวด้วยกันและช่วยคุยกับแขก",
          customer_count: 8,
          care_count: 3,
          special_care_names: "คุณ A, คุณ B",
          model_count: 3,
          model_assignment_note: "1 คนดูแลแขกหลัก ที่เหลือดูแลกลุ่ม",
          presentation_note: "Smart casual",
          remark: "Public dinner",
        },
        suppress_telegram_notify: true,
      }),
    }), { AIRTABLE_API_KEY: "test-key", AIRTABLE_BASE_ID: "test-base" });
    assert.equal(accepted.status, 200);
    const acceptedBody = await accepted.json();
    assert.equal(acceptedBody.ok, true);
    assert.equal(acceptedBody.public_job.format, "dining");
    assert.equal(acceptedBody.public_job.customer_count, 8);
    assert.equal(acceptedBody.public_job.care_count, 3);
    assert.equal(acceptedBody.public_job.model_count, 3);

    const fields = persisted.at(-1);
    assert.equal(fields.lane, "public");
    assert.equal(fields.model_scope, "public");
    assert.equal(fields.job_class, "travel");
    assert.doesNotMatch(fields["Preference Text"], /\b(?:PN|VIP)\b/i);
    const resolver = JSON.parse(fields.resolver_payload_json);
    assert.equal(resolver.public_job.schema_version, "mmd_public_job_v2");
    assert.equal(resolver.public_job.format, "dining");
    assert.equal(resolver.public_job.customer_count, 8);
    assert.equal(resolver.public_job.care_count, 3);
    assert.equal(resolver.public_job.model_count, 3);
    assert.equal(resolver.customer_search.work_lane, "");
  } finally {
    globalThis.fetch = originalFetch;
  }
});


test("SIGIL private denial is readable to approved browser origins without leaking cross-origin CORS", async () => {
  const env = {
    ALLOWED_ORIGINS: "https://mmdprive.webflow.io,https://sigil-booking.lovable.app",
  };
  for (const origin of ["https://mmdprive.webflow.io", "https://sigil-booking.lovable.app"]) {
    const denied = await runtimeWorker.fetch(new Request(
      "https://sigil.mmdbkk.com/sigil/api/models/search?scope=private&booking_ref=not-a-stored-record",
      { headers: { Origin: origin } },
    ), env);
    assert.equal(denied.status, 200);
    assert.equal((await denied.json()).blocked, true);
    assert.equal(denied.headers.get("access-control-allow-origin"), origin);
    assert.equal(denied.headers.get("cache-control"), "no-store");
    assert.equal(denied.headers.get("vary"), "Origin");
  }
  const blocked = await runtimeWorker.fetch(new Request(
    "https://sigil.mmdbkk.com/sigil/api/models/search?scope=private",
    { headers: { Origin: "https://untrusted.example" } },
  ), env);
  assert.equal((await blocked.json()).error, "origin_not_allowed");
  assert.equal(blocked.headers.get("access-control-allow-origin"), null);
});


const filterModel = (id, fields) => ({ id, fields: { working_name: id, status: "active", ...fields } });
const filterSnapshot = {
  schema_version: "my_mmd_entitlement_resolver_v1", fail_closed: true, member_blocked: false,
  access: { private_visibility_envelope: "premium", new_model_reveals_allowed: true },
};
async function withFilterInventory(models, run, { stored = false, secondPage = [] } = {}) {
  const original = globalThis.fetch;
  const reads = [];
  globalThis.fetch = async (input, init = {}) => {
    assert.ok(!init.method || init.method === "GET", "search must never mutate a record");
    const url = new URL(input);
    reads.push(url);
    const table = decodeURIComponent(url.pathname.split("/").pop());
    if (table === "recFilterMember001") return Response.json({ id: "recFilterMember001", fields: { member_id: "fixture-filter-member", "MMD — Member Entitlements": ["recFilterEntitle01"] } });
    if (table === "MMD — Member Entitlements") return Response.json({ records: [{ id: "recFilterEntitle01", fields: { member: ["recFilterMember001"], capability: "private_premium", member_status: "active", access_status: "active" } }] });
    if (table === "Models") return Response.json(url.searchParams.get("offset") === "page-two"
      ? { records: secondPage } : { records: models, ...(secondPage.length ? { offset: "page-two" } : {}) });
    if (table === "SIGIL Booking Requests" && stored) return Response.json({ records: [{
      id: "recStoredFilterRequest", fields: { member_status: "active", access_scope: "public_private",
        resolver_payload_json: JSON.stringify({ entitlement_snapshot: filterSnapshot, access: { member_record_id: "recFilterMember001" } }) },
    }] });
    return Response.json({ records: [] });
  };
  try { await run(reads); } finally { globalThis.fetch = original; }
}
const filterEnv = { AIRTABLE_API_KEY: "synthetic-key", AIRTABLE_BASE_ID: "synthetic-base",
  AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "fixture-service-secret-at-least-32-characters",
  MEMBER_PAGES_WORKER: { fetch: async () => {
    const digest = await webcrypto.subtle.digest("SHA-256", new TextEncoder().encode("mmd-discovery-member-v1:fixture-filter-member"));
    return Response.json({ ok: true, identity_binding_verified: true, memberRef: [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, "0")).join("") });
  } },
};

test("Booking filters work without a name and include eligible records after the first Airtable page", async () => {
  const hiddenPage = Array.from({ length: 100 }, (_, i) => filterModel(`recHidden${i}`, { status: "hidden", can_work_public: true }));
  const publicPage = [
    filterModel("recPublicStraight", { can_work_public: true, orientation_label: "Straight" }),
    filterModel("recPublicBoth", { can_work_public: true, orientation_label: "Both" }),
    filterModel("recPublicGay", { can_work_public: true, orientation_label: "Gay" }),
    filterModel("recPublicUnknown", { can_work_public: true }),
    filterModel("recPrivateOnly", { can_work_private: true, private_tier: "premium", orientation_label: "Straight" }),
  ];
  await withFilterInventory(hiddenPage, async (reads) => {
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&search_mode=booking&customer_lane=straight"), filterEnv);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.deepEqual(body.items.map(m => m.model_id), ["recPublicStraight", "recPublicBoth"]);
    assert.ok(reads.some(url => url.searchParams.get("offset") === "page-two"));
    assert.equal(body.items.some(m => m.scope === "private"), false);
  }, { secondPage: publicPage });
});

test("customer body and skin filters use only canonical model profile values", async () => {
  const inventory = [
    filterModel("recProfileMatch", { can_work_public: true, height_cm: 178, weight_kg: 72, body_type: "athletic", skin_tone: "medium", private_admin_note: "never project" }),
    filterModel("recProfileOther", { can_work_public: true, height_cm: 178, weight_kg: 72, body_type: "slim", skin_tone: "medium" }),
    filterModel("recProfileMissing", { can_work_public: true, body_type: "athletic" }),
  ];
  await withFilterInventory(inventory, async () => {
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&search_mode=booking&min_height_cm=170&max_height_cm=185&min_weight_kg=60&body_type=athletic&skin_tone=medium"), filterEnv);
    const body = await response.json();
    assert.deepEqual(body.items.map(model => model.model_id), ["recProfileMatch"]);
    assert.deepEqual({ height_cm: body.items[0].height_cm, weight_kg: body.items[0].weight_kg, body_type: body.items[0].body_type, skin_tone: body.items[0].skin_tone },
      { height_cm: 178, weight_kg: 72, body_type: "athletic", skin_tone: "medium" });
    assert.equal(Object.hasOwn(body.items[0], "private_admin_note"), false);
  });
});

test("Create Job scope filters combine allowed group, Straight/Gay and canonical PN/VIP capabilities", async () => {
  const fields = { can_work_private: true, private_tier: "premium", orientation_label: "Straight" };
  const inventory = [
    filterModel("recVipPremium", { ...fields, private_service_level: "vip" }),
    filterModel("recPnPremium", { ...fields, private_service_level: "pn" }),
    filterModel("recUnknownPremium", fields),
    filterModel("recVipGay", { ...fields, private_service_level: "vip", orientation_label: "Gay" }),
    filterModel("recVipStandard", { ...fields, private_service_level: "vip", private_tier: "standard" }),
    filterModel("recVipExclusive", { ...fields, private_service_level: "vip", private_tier: "exclusive" }),
  ];
  await withFilterInventory(inventory, async () => {
    for (const [work, expected] of [["vip", ["recVipPremium"]], ["pn", ["recVipPremium", "recPnPremium"]]]) {
      const response = await bookingWorker.fetch(new Request(`https://sigil.mmdbkk.com/sigil/api/models/search?scope=private&search_mode=booking&booking_ref=synthetic&selected_access_folder=premium&customer_lane=straight&work_lane=${work}`, { headers: { cookie: "__Secure-mmd_discovery_session=fixture" } }), filterEnv);
      const body = await response.json();
      assert.deepEqual(body.items.map(m => m.model_id), expected);
      assert.deepEqual(body.items[0].private_work_capabilities, ["vip", "pn"]);
      assert.equal(body.visibility_enforced, true);
    }
    const forbidden = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=private&search_mode=booking&booking_ref=synthetic&selected_access_folder=exclusive"), filterEnv);
    assert.equal((await forbidden.json()).blocked, true);
  }, { stored: true });
});

test("filter-only Private Booking remains closed without canonical membership", async () => {
  await withFilterInventory([], async (reads) => {
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=private&search_mode=booking&selected_access_folder=premium&customer_lane=straight&work_lane=pn"), filterEnv);
    const body = await response.json();
    assert.equal(body.blocked, true);
    assert.deepEqual(body.items, []);
    assert.equal(reads.some(url => url.pathname.endsWith("/Models")), false);
  });
});

test("customer Booking rejects Live/Group and stores MK/Burn only as draft preferences", async () => {
  const original = globalThis.fetch;
  const persisted = [];
  globalThis.fetch = async (input, init = {}) => {
    if (init.method === "POST") {
      const fields = JSON.parse(init.body).fields;
      persisted.push(fields);
      return Response.json({ id: "recSyntheticOptions", fields });
    }
    return Response.json({ records: [] });
  };
  const request = (options, scope = "private") => new Request("https://sigil.mmdbkk.com/sigil/api/booking/intake", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ booking_ref: "synthetic-option-draft", lane: scope, search_mode: "booking",
      service_options: options, suppress_telegram_notify: true }),
  });
  try {
    for (const options of [["live"], ["group"], ["mk", "live"], "mk"]) {
      const response = await bookingWorker.fetch(request(options), filterEnv);
      assert.equal(response.status, 422);
      assert.equal((await response.json()).error, "customer_booking_service_option_invalid");
    }
    assert.equal(persisted.length, 0);
    const publicResponse = await bookingWorker.fetch(request(["mk"], "public"), filterEnv);
    assert.equal(publicResponse.status, 422);
    const accepted = await bookingWorker.fetch(request(["mk", "burn", "mk"]), filterEnv);
    assert.equal(accepted.status, 200);
    assert.equal(persisted.length, 1);
    assert.equal(persisted[0]["Request Status"], "draft");
    const resolver = JSON.parse(persisted[0].resolver_payload_json);
    assert.deepEqual(resolver.customer_search.service_options, ["mk", "burn"]);
    assert.deepEqual(resolver.filters.service_options, ["mk", "burn"]);
    assert.equal(resolver.job_creation_state, "waiting_for_per");
  } finally { globalThis.fetch = original; }
});



test("MY MODEL visibility selections gate customer discovery and pending reviews fail closed", () => {
  const base = { status: "active", can_work_public: true };
  const model = visibility => sanitizeModelForBooking({
    id: "recVisibility",
    fields: { working_name: "Visible Name", ...base, ...visibility },
  }, { scope: "public", privateAllowed: false, env: {} });

  assert.equal(model({ client_visibility_status: "approved", approved_client_visibility: "standard", visibility_review_status: "approved" }).display_name, "Visible Name");
  for (const selection of ["hidden", "internal", "private", ""]) {
    assert.equal(model({ client_visibility_status: "approved", approved_client_visibility: selection, visibility_review_status: "approved" }), null);
  }
  assert.equal(model({ client_visibility_status: "pending", approved_client_visibility: "standard", visibility_review_status: "pending_review" }), null);
  assert.equal(model({ client_visibility_status: "approved", approved_client_visibility: "vip", visibility_review_status: "approved" }), null);
  assert.equal(model({ client_visibility_status: "approved", approved_client_visibility: "black_card", visibility_review_status: "approved" }), null);
});

test("protected visibility cannot be downgraded by a stale lower access folder", () => {
  for (const visibility of ["vip", "black_card", "unknown_future_value"]) {
    for (const scope of ["public", "private", "booking"]) {
      const result = sanitizeModelForBooking({
        id: "recConflictingVisibility",
        fields: {
          working_name: "Private Name", status: "active",
          can_work_public: true, can_work_private: true,
          access_folder: "standard", private_tier: "standard",
          client_visibility_status: "approved",
          approved_client_visibility: visibility,
          visibility_review_status: "approved",
        },
      }, { scope, privateAllowed: true, allowedFolders: ["standard", "premium"], env: {} });
      assert.equal(result, null);
    }
  }
});

test("name search formula excludes private identifiers and storage metadata", async () => {
  const original = globalThis.fetch;
  const seen = [];
  globalThis.fetch = async input => {
    const url = new URL(input);
    const table = decodeURIComponent(url.pathname.split("/").pop());
    if (table === "Models") {
      const formula = url.searchParams.get("filterByFormula") || "";
      seen.push(formula);
      return Response.json({ records: [{
        id: "recSearchSafe",
        fields: { working_name: "Atom IX", can_work_public: true },
      }] });
    }
    return Response.json({ records: [] });
  };
  try {
    const response = await bookingWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/search?q=Atom%20IX&scope=public"), filterEnv);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.items[0].display_name, "Atom IX");
    assert.equal(Object.hasOwn(body.items[0], "working_name"), false);
    assert.equal(Object.hasOwn(body.items[0], "model_record_id"), false);
    assert.equal(seen.length, 1);
    assert.match(seen[0], /working_name/);
    assert.match(seen[0], /nickname/);
    assert.doesNotMatch(seen[0], /unique_key|folder_name|r2_prefix|primary_image_key|private_real_name/i);
  } finally {
    globalThis.fetch = original;
  }
});

const blockedViewerRef = "a".repeat(64);
const allowedViewerRef = "b".repeat(64);
const restrictedDiscovery = JSON.stringify({
  schema_version: "model_customer_discovery_v1",
  require_verified_customer: true,
  blocked_member_refs: [blockedViewerRef],
});
const verifiedViewerService = ref => ({ fetch: async request => {
  assert.equal(new URL(request.url).pathname, "/__internal/booking/discovery-viewer");
  assert.equal(request.headers.get("authorization"), null);
  return Response.json({ ok: true, identity_binding_verified: true, memberRef: ref });
} });

test("restricted Model discovery denies blocked and anonymous viewers; malformed rules fail closed", () => {
  assert.equal(customerDiscoveryAllowed({}), true);
  const fields = { customer_discovery_policy_json: restrictedDiscovery };
  assert.equal(customerDiscoveryAllowed(fields, blockedViewerRef), false);
  assert.equal(customerDiscoveryAllowed(fields), false);
  assert.equal(customerDiscoveryAllowed(fields, allowedViewerRef), true);
  for (const raw of ["{", "null", "{}", JSON.stringify({ schema_version: "future", blocked_member_refs: [] })]) {
    assert.equal(customerDiscoveryAllowed({ customer_discovery_policy_json: raw }, allowedViewerRef), false);
  }
});

test("tier and lifetime earned Points both gate search, Profile lookup and direct media; verified contacts override both", async () => {
  const email = "hidden@example.test";
  const emailRef = await visibilityContactRef("email", email);
  const phoneRef = await visibilityContactRef("phone", normalizeVisibilityContact("phone","081 234 5678"));
  const fields = { can_work_public:true, status:"active", customer_discovery_policy_json:JSON.stringify({
    schema_version:"model_customer_discovery_v1", require_verified_customer:false, blocked_member_refs:[],
    blocked_contacts:[{ kind:"email", ref:emailRef }, { kind:"phone", ref:phoneRef }],
    customer_tiers:["premium","svip"], minimum_earned_points:500,
  }) };
  const clearContacts = { email:[], phone:[] };
  const viewer = { memberRef:allowedViewerRef, tiers:["premium"], earnedPoints:500, contactRefs:clearContacts };
  const viewers = [
    [viewer,true],
    [{...viewer, tiers:["standard"]},false],
    [{...viewer, earnedPoints:499},false],
    [{...viewer, earnedPoints:null},false],
    [{...viewer, contactRefs:{...clearContacts,email:[emailRef]}},false],
    [{...viewer, contactRefs:{...clearContacts,phone:[phoneRef]}},false],
    [{...viewer,contactRefs:{email:[]}},false],
  ];
  const serviceFor = evidence => ({
    AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES:"s".repeat(32),
    MEMBER_PAGES_WORKER:{ fetch:async request => {
      const params = new URL(request.url).searchParams;
      if (params.has("points")) assert.deepEqual([...params.keys()],["context","tiers","points","contacts"]);
      return Response.json({ok:true,identity_binding_verified:true,...evidence});
    }},
  });
  const cookie = "__Host-mmd_liff_session=opaque";
  await withFilterInventory([filterModel(modelId,fields)],async () => {
    for (const [evidence,allowed] of viewers) {
      const request = new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public&profile=1&earnedPoints=9999", {headers:{cookie}});
      const response = await bookingWorker.fetch(request,{...filterEnv,...serviceFor(evidence)});
      const body = await response.json();
      assert.equal(body.items.length,Number(allowed));
      assert.doesNotMatch(JSON.stringify(body), /contactRefs|earnedPoints|blocked_contacts/);
    }
  });
  await withMediaInventory({modelFields:fields},async state => {
    for (const [evidence,allowed] of viewers) {
      const response = await worker.fetch(mediaRequest({cookie}),{...mediaEnv(state),...serviceFor(evidence)});
      assert.equal(response.status,allowed ? 200 : 404);
    }
    assert.equal(state.storageReads.length,1);
  });
  assert.deepEqual(await verifiedContactRefs({"Contact Email":" HIDDEN@Example.Test ","Phone Number":"+66 81 234 5678",email_verified:true,phone_verified:true}),
    {email:[emailRef],phone:[phoneRef]});
  assert.deepEqual(await verifiedContactRefs({"Contact Email":email,email_verified:false,"Phone Number":"0812345678"}),{email:[]});
});

test("same-origin Profile lookup forwards only the member session and returns no blocked Profile", async () => {
  const asset_policy = "approved_media_registry_v1";
  const request = new Request("https://www.mmdbkk.com/api/member/app/model-profile?model=NOVA-IX", {
    headers:{cookie:"__Host-mmd_liff_session=fixture; unrelated=not-forwarded"},
  });
  let eligible = true;
  const env = {SIGIL_BOOKING_WORKER:{fetch:async forwarded => {
    assert.equal(forwarded.headers.get("cookie"),"__Host-mmd_liff_session=fixture");
    assert.equal(new URL(forwarded.url).searchParams.get("profile"),"1");
    return Response.json({ok:true,asset_policy,items:eligible ? [{scope:"public",model_key:"nova-ix",display_name:"NOVA"}] : []});
  }}};
  assert.equal((await handleModelProfileDiscovery(request,env)).status,200);
  eligible = false;
  const hidden = await handleModelProfileDiscovery(request,env);
  assert.equal(hidden.status,404);
  assert.deepEqual(await hidden.json(),{ok:false});
  assert.match(hidden.headers.get("cache-control"),/no-store/);
});

test("customer claims in query, body or identity headers cannot replace verified session", async () => {
  let calls = 0;
  const service = { fetch: async () => { calls++; throw new Error("must not run"); } };
  const request = new Request("https://sigil.mmdbkk.com/sigil/api/models/search?member_ref=" + allowedViewerRef + "&booking_ref=forged", {
    method: "POST", headers: { "content-type": "application/json", "x-member-ref": allowedViewerRef },
    body: JSON.stringify({ member_ref: allowedViewerRef, member_id: "recForged" }),
  });
  assert.equal(await resolveDiscoveryViewer(request, { AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: service }), "");
  assert.equal(calls, 0);
});

test("viewer identity comes only from member-service session validation and failures stay closed", async () => {
  const request = new Request("https://sigil.mmdbkk.com/sigil/api/models/search", {
    headers: { cookie: "__Host-mmd_liff_session=opaque; unrelated=do-not-forward" },
  });
  const service = { fetch: async forwarded => {
    assert.equal(forwarded.headers.get("cookie"), "__Host-mmd_liff_session=opaque");
    return Response.json({ ok: true, identity_binding_verified: true, memberRef: allowedViewerRef });
  } };
  assert.equal(await resolveDiscoveryViewer(request, { AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: service }), allowedViewerRef);
  for (const payload of [
    { memberRef: allowedViewerRef },
    { ok: false, memberRef: allowedViewerRef },
    { match_state: "matched", line_connected: true, memberRef: "recNotOpaque" },
  ]) {
    assert.equal(await resolveDiscoveryViewer(request, { AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: { fetch: async () => Response.json(payload) } }), "");
  }
  assert.equal(await resolveDiscoveryViewer(request, { AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: { fetch: async () => { throw new Error("offline"); } } }), "");
});

test("search excludes restricted Models without leaking deny rules or counts", async () => {
  const models = [
    filterModel("recOpenDiscovery", { can_work_public: true }),
    filterModel("recRestrictedDiscovery", { can_work_public: true, customer_discovery_policy_json: restrictedDiscovery }),
  ];
  await withFilterInventory(models, async () => {
    for (const [ref, expected] of [
      ["", ["recOpenDiscovery"]],
      [blockedViewerRef, ["recOpenDiscovery"]],
      [allowedViewerRef, ["recOpenDiscovery", "recRestrictedDiscovery"]],
    ]) {
      const request = new Request("https://sigil.mmdbkk.com/sigil/api/models/search?scope=public", {
        headers: ref ? { cookie: "__Host-mmd_liff_session=opaque" } : {},
      });
      const response = await bookingWorker.fetch(request, { ...filterEnv, AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: verifiedViewerService(ref) });
      const body = await response.json();
      assert.deepEqual(body.items.map(model => model.model_id), expected);
      assert.doesNotMatch(JSON.stringify(body), /blocked_member_refs|customer_discovery_policy_json|blocked_count/);
      assert.equal(JSON.stringify(body).includes(blockedViewerRef), false);
    }
  });
});

test("GET and HEAD media deny restricted viewers before storage reads and recheck revocation", async () => {
  await withMediaInventory({ modelFields: { can_work_public: true, status: "active",
    customer_discovery_policy_json: restrictedDiscovery } }, async state => {
    for (const method of ["GET", "HEAD"]) {
      for (const ref of ["", blockedViewerRef]) {
        const headers = ref ? { cookie: "__Host-mmd_liff_session=opaque" } : {};
        const response = await worker.fetch(mediaRequest(headers, method), {
          ...mediaEnv(state), AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: verifiedViewerService(ref),
        });
        assert.equal(response.status, 404);
        assert.equal(response.headers.get("cache-control"), "private, no-store");
      }
    }
    assert.equal(state.storageReads.length, 0);
    const allowed = await worker.fetch(mediaRequest({ cookie: "__Host-mmd_liff_session=opaque" }), {
      ...mediaEnv(state), AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: verifiedViewerService(allowedViewerRef),
    });
    assert.equal(allowed.status, 200);
    state.modelFields.customer_discovery_policy_json = JSON.stringify({
      schema_version: "model_customer_discovery_v1", require_verified_customer: true,
      blocked_member_refs: [blockedViewerRef, allowedViewerRef],
    });
    const denied = await worker.fetch(mediaRequest({ cookie: "__Host-mmd_liff_session=opaque" }), {
      ...mediaEnv(state), AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), MEMBER_PAGES_WORKER: verifiedViewerService(allowedViewerRef),
    });
    assert.equal(denied.status, 404);
    assert.equal(state.storageReads.length, 1);
  });
});

test("service-only viewer reads are stable and never rotate or reveal the source session", async () => {
  globalThis.crypto ||= webcrypto;
  const env = { AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32), LIFF_SESSION_SECRET: "k".repeat(32) };
  const request = new Request("https://member-pages.internal/__internal/booking/discovery-viewer", {
    headers: { "x-mmd-booking-service-secret": "s".repeat(32) },
  });
  let reads = 0;
  const session = async () => { reads++; return { memberExists: true, memberId: "recCanonicalMember", lineUserId: "U" + "a".repeat(32), memberProfile: { membership_status: "active" } }; };
  const unauthorized = await handleDiscoveryViewer(new Request(request.url), env, session);
  assert.equal(unauthorized.status, 401);
  assert.equal(reads, 0);
  const first = await handleDiscoveryViewer(request, env, session);
  const second = await handleDiscoveryViewer(request, env, session);
  assert.equal(first.headers.get("set-cookie"), null);
  const a = await first.json(), b = await second.json();
  assert.equal(a.ok, true);
  assert.match(a.memberRef, /^[a-f0-9]{64}$/);
  assert.equal(a.memberRef, b.memberRef);
  assert.equal(JSON.stringify(a).includes("recCanonicalMember"), false);
  const blocked = await handleDiscoveryViewer(request, env, async () => ({
    memberExists: true, memberId: "recCanonicalMember", lineUserId: "U" + "a".repeat(32), memberProfile: { membership_status: "blocked" },
  }));
  assert.equal(blocked.status, 401);
});

test("cross-host discovery uses a short-lived scoped alias and preserves the primary cookie", async () => {
  globalThis.crypto ||= webcrypto;
  const records = new Map();
  const env = { LIFF_IDENTITY_KV: { put: async (key, value) => records.set(key, JSON.parse(value)), get: async key => records.get(key) } };
  const token = "c".repeat(64);
  const source = new Request("https://mmdbkk.com/member/api/liff/start");
  const response = new Response("{}", { headers: { "set-cookie": "__Host-mmd_liff_session=" + token + "; Path=/; HttpOnly; Secure; SameSite=Lax" } });
  const identity = async () => ({ memberExists: true, memberId: "MMD-TEST", lineUserId: "U" + "a".repeat(32), memberProfile: { membership_status: "active" } });
  const issued = await attachDiscoverySession(source, env, response, identity);
  assert.equal(records.size, 1);
  const cookies = issued.headers.get("set-cookie");
  assert.match(cookies, /__Host-mmd_liff_session=/);
  assert.match(cookies, /__Secure-mmd_discovery_session=[a-f0-9]{64}; Domain=mmdbkk.com; Path=\/sigil\/api\/; Max-Age=1800; HttpOnly; Secure; SameSite=Strict/);
  const alias = [...records.keys()][0].slice("booking-discovery:".length);
  const verified = await handleDiscoveryViewer(new Request("https://internal/__internal/booking/discovery-viewer", {
    headers: { "x-mmd-booking-service-secret": "s".repeat(32), cookie: "__Secure-mmd_discovery_session=" + alias },
  }), { ...env, AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES: "s".repeat(32) }, async request => {
    assert.equal(request.headers.get("cookie"), "__Host-mmd_liff_session=" + token);
    return identity();
  });
  assert.equal(verified.status, 200);
  const foreign = await attachDiscoverySession(new Request("https://untrusted.example/member/api/liff/start"), env,
    new Response("{}", { headers: { "set-cookie": "__Host-mmd_liff_session=" + token } }), identity);
  assert.doesNotMatch(foreign.headers.get("set-cookie"), /__Secure-mmd_discovery_session/);
});

test("Model block writes verify owned jobs and canonical member linkage; stale concurrent revisions cannot overwrite", async () => {
  globalThis.crypto ||= webcrypto;
  const original = globalThis.fetch;
  let raw = "", writes = 0, tier = "standard";
  const id = "recModelPrivacy123";
  const env = { AIRTABLE_API_KEY: "synthetic", AIRTABLE_BASE_ID: "base" };
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/tblI4B0bI446vp9GX/" + id)) {
      if (init.method === "PATCH") { raw = JSON.parse(init.body).fields.customer_discovery_policy_json; writes++; }
      return Response.json({ id, fields: { status: "active", model_tier:tier, customer_discovery_policy_json: raw, discovery_asset_isolation_status: "verified" } });
    }
    if (url.pathname.endsWith("/tblC98mKWbzmPuNzX")) return Response.json({ records: [{ id: "recJobPrivacy", fields: {
      fldrXQAyOMPCvbOaY: [id], fld6P6if0vDZCeV0C: ["recClient123"], fldHsczyzr8axfwUC: "MMD-TEST",
    } }] });
    if (url.pathname.endsWith("/tblgWc5VRon5o8Mhk")) return Response.json({ records: [{ id: "recMember123", fields: { fldlhDy68MDQgUihs: ["recClient123"] } }] });
    if (url.hostname === "models.mmdbkk.com" || url.pathname.endsWith("/public-catalog")) return new Response(null, { status: 410, headers: { "x-mmd-route-owner": "sigil-booking-worker" } });
    throw new Error("unexpected source");
  };
  try {
    const base = { model_id: id, action: "block", session_id: "JOB-TEST", revision: await memberDiscoveryRef("") };
    const coordinator = new ModelDiscoveryCoordinator({}, env);
    const request = () => new Request("https://internal/control", { method: "POST", body: JSON.stringify(base) });
    const responses = await Promise.all([coordinator.fetch(request()), coordinator.fetch(request())]);
    assert.deepEqual(responses.map(response => response.status), [200, 409]);
    assert.equal(writes, 1);
    const policy = JSON.parse(raw);
    assert.deepEqual(policy.blocked_member_refs, [await memberDiscoveryRef("MMD-TEST")]);
    const visible = await applyModelDiscoverySettings(env, { model_id: id, read_only: true });
    assert.doesNotMatch(JSON.stringify(await visible.json()), /blocked_member_refs|recClient123|MMD-TEST/);
    const update = {model_id:id,action:"save_audience",revision:await memberDiscoveryRef(raw),
      customer_tiers:["premium","svip"],minimum_earned_points:500};
    assert.equal((await applyModelDiscoverySettings(env,update)).status,403);
    assert.equal(writes,1);
    tier = "premium";
    assert.equal((await applyModelDiscoverySettings(env,update)).status,200);
    const contact = {model_id:id,action:"block_contact",revision:await memberDiscoveryRef(raw),kind:"email",contact:" HIDDEN@example.test "};
    assert.equal((await applyModelDiscoverySettings(env,contact)).status,200);
    assert.doesNotMatch(raw,/hidden@example/i);
    assert.deepEqual(JSON.parse(raw).customer_tiers,["premium","svip"]);
    assert.equal(JSON.parse(raw).minimum_earned_points,500);
    assert.deepEqual(JSON.parse(raw).blocked_member_refs,policy.blocked_member_refs);
    assert.equal((await applyModelDiscoverySettings(env,{...contact,action:"unblock_contact",revision:await memberDiscoveryRef(raw)})).status,200);
    assert.deepEqual(JSON.parse(raw).blocked_contacts,[]);

  } finally { globalThis.fetch = original; }
});

test("legacy storage media including encoded names is closed before any bucket read; static UI assets remain available", async () => {
  let reads = 0;
  const env = { MMD_MODEL_ASSETS: { get: async key => { reads++; assert.ok(["webflow/app.js", "MMD-logo.svg"].includes(key)); return {
    body: new TextEncoder().encode("export{}"), size: 8, httpEtag: '"static"',
    writeHttpMetadata: headers => headers.set("content-type", "application/javascript"),
  }; } } };
  for (const path of ["/models/recAny/photo.webp", "/%6dodels/recAny/photo.webp", "/MMD%20Public%20Models/Name/photo.webp"]) {
    const response = await handleLegacyAssetHost(new Request("https://models.mmdbkk.com" + path), env);
    assert.equal(response.status, 410);
    assert.equal(response.headers.get("cache-control"), "private, no-store");
  }
  assert.equal(reads, 0);
  const staticAsset = await handleLegacyAssetHost(new Request("https://models.mmdbkk.com/webflow/app.js"), env);
  assert.equal(staticAsset.status, 200);
  assert.equal(staticAsset.headers.get("content-type"), "application/javascript");
  assert.equal(reads, 1);
  assert.equal((await handleLegacyAssetHost(new Request("https://models.mmdbkk.com/MMD-logo.svg"), env)).status, 200);
});

test("privacy settings reject cross-origin writes and unauthenticated Model access", async () => {
  const endpoint = "https://mmdbkk.com/v1/model/settings/customer-visibility";
  const denied = await handleModelDiscoverySettings(new Request(endpoint, {
    method: "POST", headers: { origin: "https://untrusted.example", "content-type": "application/json" }, body: "{}",
  }), {});
  assert.equal(denied.status, 403);
  assert.equal((await handleModelDiscoverySettings(new Request(endpoint), {})).status, 401);
});

test("women Travel catalog starts empty and reads only approved, consented WMD covers", async (t) => {
  const original = globalThis.fetch;
  t.after(() => { globalThis.fetch = original; });
  const key = `models/${modelId}/travel.webp`;
  const row = { fields: {
    media_id: mediaId, Model: [modelId], media_type: "profile_photo", asset_role: "profile_main",
    r2_bucket: "mmd-wmd-travel-models", private_original_key: key, public_safe: true,
    review_status: "approved", media_visibility: "public", file_type: "image/webp", file_size_bytes: 3,
  } };
  let available = false;
  let revoked = false;
  let storageReads = 0;
  const object = { size: 3, httpMetadata: { contentType: "image/webp" },
    customMetadata: { media_id: mediaId, model_record_id: modelId, sha256: "a".repeat(64) }, body: "abc" };
  globalThis.fetch = async (input) => {
    const url = new URL(input);
    if (url.pathname.endsWith("/tblrpQXhHnbTU9RhW")) return Response.json({ records: available ? [row] : [] });
    if (url.pathname.endsWith("/tblwUa8ySWln8OfaJ")) return Response.json({ records: [{ fields: {
      fldBPLNmVfbfjsNeN: [modelId],
      fldbI0gUNjwtIUXd2: "mmd-public-promo-consent-v1-20260922",
      fldHk2h9Rf6g5UlZw: "approved", fldEkwim5KmCjA4rg: "female",
      fldInXMklAz53CiCq: "accepted",
      fldJ9ldETtMF2Qbqf: JSON.stringify({ public_asset_keys: [key] }),
      fldz20JiFUK9ubk1c: ["everyday_companion"], fldQgqdiVPTMRfawj: ["everyday_companion"],
      fldjo1NpDcB0JXk91: "curated", fldcnCF3KrdAd4cfa: true, fldFm1ouEn5TlyLUo: true,
      fldUMJEUVK3GNmomA: true, fldsD2K6T1UGyggvp: "granted",
      fld8M8tXWQsDpsouB: "2026-10-01T00:00:00Z", fldB5TqIGAOvF01uj: "/apply/public-model",
      fld1A7uvWaJIhwjOg: revoked ? "2026-10-02T00:00:00Z" : "",
    } }] });
    if (url.pathname.endsWith("/" + modelId)) return Response.json({ id: modelId, fields: { working_name: "Travel Sample", can_work_public: true } });
    throw new Error("unexpected Airtable lookup " + url.pathname);
  };
  const env = { AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "test",
    MMD_WMD_TRAVEL_MODELS: { head: async () => { storageReads++; return object; }, get: async () => { storageReads++; return object; } },
  };
  const request = (suffix) => runtimeWorker.fetch(new Request("https://sigil.mmdbkk.com/sigil/api/models/" + suffix), env, {});
  assert.deepEqual(await (await request("search/wmd-travel")).json(), { ok: true, items: [] });
  assert.equal(storageReads, 0);
  available = true;
  assert.deepEqual(await (await request("search/wmd-travel")).json(), { ok: true, items: [{ display_name: "Travel Sample", media_id: mediaId }] });
  assert.equal(await (await request("media/" + mediaId)).text(), "abc");
  assert.equal((await fetchPublicModelMedia(env, [{ model_id: modelId, scope: "public" }])).get(modelId).primary, null);
  revoked = true;
  const beforeRevocationCheck = storageReads;
  assert.deepEqual(await (await request("search/wmd-travel")).json(), { ok: true, items: [] });
  assert.equal((await request("media/" + mediaId)).status, 404);
  assert.equal(storageReads, beforeRevocationCheck);
});

test("Profile uses published geography, the folder label and canonical PN/VIP", () => {
  assert.deepEqual(publicProfileFields({
    folder_name:"NOVA PV",public_province:"Bangkok",public_nationality:"Thai",private_service_level:"vip"
  }),{folder_display_name:"NOVA PV",province:"Bangkok",nationality:"Thai",work_capabilities:["vip","pn"]});
  assert.deepEqual(publicProfileFields({
    folder_name:"Private/NOVA PV",province:"Internal address",nationality:"Unpublished",private_service_level:"pn"
  }),{work_capabilities:["pn"]});
});

test("Profile projects only a recognized customer-facing work lane", () => {
  assert.deepEqual(publicProfileFields({orientation_label:"Straight"}),{customer_lane:"straight"});
  assert.deepEqual(publicProfileFields({customer_lane:"gay"}),{customer_lane:"gay"});
  assert.deepEqual(publicProfileFields({customer_lane:"both"}),{customer_lane:"both"});
  assert.deepEqual(publicProfileFields({orientation:"gay"}),{});
  assert.deepEqual(publicProfileFields({orientation_label:"not disclosed"}),{});
});

test("same-origin Profile sends the member session to the search policy and hides a blocked direct Profile", async () => {
  const model = filterModel("recProfile00000001", {
    working_name:"Profile Fixture", unique_key:"Profile-FX",can_work_public:true,
    customer_discovery_policy_json:restrictedDiscovery,
  });
  await withFilterInventory([model],async () => {
    for (const [ref,status] of [[blockedViewerRef,404],[allowedViewerRef,200]]) {
      const response = await handleModelProfileDiscovery(new Request(
        "https://www.mmdbkk.com/api/member/app/model-profile?model=profile-fx",
        {headers:{cookie:"__Host-mmd_liff_session=opaque; unrelated=value"}}
      ), {SIGIL_BOOKING_WORKER:{fetch:async request => {
        assert.equal(request.headers.get("cookie"),"__Host-mmd_liff_session=opaque");
        const env = {...filterEnv,AUTH_SERVICE_SIGIL_BOOKING_TO_MEMBER_PAGES:"s".repeat(32),MEMBER_PAGES_WORKER:verifiedViewerService(ref)};
        const result = await bookingWorker.fetch(request,env);
        const payload = await result.json();
        return Response.json({...payload,asset_policy:"approved_media_registry_v1",
          items:payload.items.map(item=>({...item,model_key:"profile-fx"}))});
      }}});
      assert.equal(response.status,status);
      assert.match(response.headers.get("cache-control"),/no-store/);
      if (status === 404) assert.deepEqual(await response.json(),{ok:false});
    }
  });
});
