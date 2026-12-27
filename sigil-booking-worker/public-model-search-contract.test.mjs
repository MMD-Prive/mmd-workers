import assert from "node:assert/strict";
import test from "node:test";
import publicSearch from "./src/model-image-policy-worker.js";

import {
  customerModelExcluded,
  projectPublicSearchModel,
  resolvePublicStartingPrice,
  sanitizeModelForBooking,
} from "./src/index.js";
import {
  modelProfileMatches,
  priceFitsBudget,
  safeSearchIntent,
} from "./src/customer-search-policy.js";

const MODEL = {
  model_id: "recPUBLICMODEL01",
  model_key: "public-one",
  display_name: "Public One",
  height_cm: 180,
  weight_kg: 72,
  body_type: "athletic",
  skin_tone: "medium",
};

function publicRule(overrides = {}) {
  return {
    id: "recPUBLICRULE01",
    fields: {
      Model: [MODEL.model_id],
      model_key: MODEL.model_key,
      status: "active",
      audience_scope: ["public_member"],
      sales_visibility: "on",
      price_visibility: "public",
      customer_sell_rate_thb: 12000,
      effective_from_at: "2020-01-01T00:00:00.000Z",
      ...overrides,
    },
  };
}

test("Public height filters are inclusive at both boundaries", () => {
  const intent = safeSearchIntent({ min_height_cm: "180", max_height_cm: "180" });
  assert.deepEqual(intent.errors, []);
  assert.equal(modelProfileMatches({ height_cm: 180 }, intent.profile_filters), true);
  assert.equal(modelProfileMatches({ height_cm: 179 }, intent.profile_filters), false);
  assert.equal(modelProfileMatches({ height_cm: 181 }, intent.profile_filters), false);
});

test("Public weight filters are inclusive at both boundaries", () => {
  const intent = safeSearchIntent({ min_weight_kg: "72", max_weight_kg: "72" });
  assert.deepEqual(intent.errors, []);
  assert.equal(modelProfileMatches({ weight_kg: 72 }, intent.profile_filters), true);
  assert.equal(modelProfileMatches({ weight_kg: 71 }, intent.profile_filters), false);
  assert.equal(modelProfileMatches({ weight_kg: 73 }, intent.profile_filters), false);
});

test("Public body type and skin tone filters use canonical values", () => {
  const intent = safeSearchIntent({ body_type: "athletic", skin_tone: "medium" });
  assert.deepEqual(intent.errors, []);
  assert.equal(modelProfileMatches(MODEL, intent.profile_filters), true);
  assert.equal(modelProfileMatches({ ...MODEL, body_type: "soft" }, intent.profile_filters), false);
  assert.equal(modelProfileMatches({ ...MODEL, skin_tone: "tan" }, intent.profile_filters), false);
});

test("Combined profile filters require every requested field", () => {
  const intent = safeSearchIntent({ min_height_cm: 175, max_height_cm: 185, min_weight_kg: 70, max_weight_kg: 75, body_type: "athletic", skin_tone: "medium" });
  assert.deepEqual(intent.errors, []);
  assert.equal(modelProfileMatches(MODEL, intent.profile_filters), true);
  assert.equal(modelProfileMatches({ ...MODEL, weight_kg: 76 }, intent.profile_filters), false);
});

test("No Public profile filter preserves a valid model", () => {
  const intent = safeSearchIntent({});
  assert.deepEqual(intent.errors, []);
  assert.equal(modelProfileMatches(MODEL, intent.profile_filters), true);
});

test("Invalid Public profile filters fail closed before model reads", () => {
  const intent = safeSearchIntent({ min_height_cm: "not-a-number", body_type: "unknown" });
  assert.deepEqual(intent.errors, ["min_height_cm_invalid", "body_type_invalid"]);
});

test("Missing profile values do not match an active filter", () => {
  const intent = safeSearchIntent({ min_height_cm: 170, body_type: "athletic" });
  assert.equal(modelProfileMatches({ body_type: "athletic" }, intent.profile_filters), false);
});

test("Public budget filtering uses the canonical public starting price", () => {
  assert.equal(resolvePublicStartingPrice(MODEL, [publicRule()], "2026-10-29T00:00:00.000Z"), 12000);
  assert.equal(priceFitsBudget(12000, { provided: true, max_thb: 12000 }), true);
  assert.equal(priceFitsBudget(12001, { provided: true, max_thb: 12000 }), false);
});

test("Private or customer-specific pricing never becomes a Public starting price", () => {
  const privateRule = publicRule({
    audience_scope: ["premium"],
    customer_sell_rate_thb: 9000,
    customer_specific_rate_thb: 7000,
  });
  assert.equal(resolvePublicStartingPrice(MODEL, [privateRule], "2026-10-29T00:00:00.000Z"), null);
});

test("Public projection exposes only the approved profile fields and public price", () => {
  const projected = projectPublicSearchModel({
    ...MODEL,
    model_record_id: "recINTERNAL01",
    unique_key: "private-unique-key",
    working_name: "Internal Working Name",
    nickname: "Internal Nickname",
    legal_name: "Private Legal Name",
    public_image_url: "https://drive.example/private.webp",
  }, [publicRule()], "2026-10-29T00:00:00.000Z");
  assert.equal(projected.sales_control.public_starting_price_thb, 12000);
  assert.equal(Object.hasOwn(projected, "model_record_id"), false);
  assert.equal(Object.hasOwn(projected, "working_name"), false);
  assert.equal(Object.hasOwn(projected, "unique_key"), false);
  assert.equal(Object.hasOwn(projected, "nickname"), false);
  assert.equal(Object.hasOwn(projected, "legal_name"), false);
  assert.equal(Object.hasOwn(projected, "public_image_url"), false);
  assert.deepEqual(
    Object.keys(projected).sort(),
    ["body_type", "display_name", "height_cm", "model_id", "model_key", "sales_control", "skin_tone", "weight_kg"].sort(),
  );
});

test("Known test model is excluded from customer discovery", () => {
  assert.equal(customerModelExcluded("rec88tNFcOJwgrQVE"), true);
  assert.equal(sanitizeModelForBooking({
    id: "rec88tNFcOJwgrQVE",
    fields: { working_name: "TEST SIGIL MODEL", can_work_public: true, status: "active" },
  }, { scope: "public", privateAllowed: false, env: {} }), null);
});

test("Customer projection omits legal names and storage URLs", () => {
  const projected = sanitizeModelForBooking({
    id: "recPUBLICMODEL01",
    fields: {
      working_name: "Public One",
      can_work_public: true,
      status: "active",
      height_cm: 180,
      weight_kg: 72,
      body_type: "athletic",
      skin_tone: "medium",
      legal_name: "Private Legal Name",
      public_image_url: "https://drive.example/private.webp",
      r2_prefix: "private/secret",
      drive_folder_id: "drive-secret",
    },
  }, { scope: "public", privateAllowed: false, env: {} });
  assert.equal(projected.display_name, "Public One");
  assert.equal(Object.hasOwn(projected, "legal_name"), false);
  assert.equal(Object.hasOwn(projected, "public_image_url"), false);
  assert.equal(Object.hasOwn(projected, "r2_prefix"), false);
  assert.equal(Object.hasOwn(projected, "drive_folder_id"), false);
});

const AUDIENCE_POLICY = "approved_public_service_matrix_v1";
const AUDIENCE_ENV = {
  AIRTABLE_API_KEY: "fixture-only", AIRTABLE_BASE_ID: "appAudienceFixture",
  AIRTABLE_TABLE_MODELS_ID: "Models", AIRTABLE_TABLE_MODEL_OFFER_RULES_ID: "Rules",
  AIRTABLE_TABLE_MODEL_MEDIA_ID: "Media", ALLOWED_ORIGINS: "https://www.mmdbkk.com",
};
function audienceModel(number, fields = {}) {
  return { id: "recAudience" + String(number).padStart(8,"0"), fields: {
    working_name: "Public " + number, can_work_public: true, status: "active", ...fields,
  } };
}
function audienceApproval(model, genders = ["male", "female"], fields = {}) {
  return { id: "recApproval" + model.id.slice(-8), fields: {
    fldBPLNmVfbfjsNeN: [model.id], fldY8Jf7H70Tn1S93: "Unrelated application name",
    fldEkwim5KmCjA4rg: genders, fldInXMklAz53CiCq: "accepted", fldHk2h9Rf6g5UlZw: "approved",
    fldz20JiFUK9ubk1c: ["everyday_companion"], fldQgqdiVPTMRfawj: ["everyday_companion"],
    fldjo1NpDcB0JXk91: "curated", fldcnCF3KrdAd4cfa: true, fldFm1ouEn5TlyLUo: true,
    fldFM8T50S1zObdVP: "not_required", fldUMJEUVK3GNmomA: true, fldsD2K6T1UGyggvp: "granted",
    fld8M8tXWQsDpsouB: "2026-09-22T09:00:00.000Z", fldbI0gUNjwtIUXd2: "mmd-public-promo-consent-v1-20260922",
    fldB5TqIGAOvF01uj: "mmd_model_authenticated", fld1A7uvWaJIhwjOg: "", ...fields,
  } };
}
function audienceFixture(t, { models = [], approvals = [], approvalPage, media = [] } = {}) {
  const calls = [];
  let approvalReads = 0;
  t.mock.method(globalThis, "fetch", async (input, init = {}) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    assert.equal(url.origin, "https://api.airtable.com", "fixture cannot call external services");
    assert.equal(init.method || "GET", "GET", "discovery must never create drafts or notifications");
    calls.push(url);
    const parts = url.pathname.split("/");
    if (parts[3] === "tblwUa8ySWln8OfaJ") {
      approvalReads++;
      assert.ok(init.signal instanceof AbortSignal, "new audience read must be time-bounded");
      assert.equal(url.searchParams.get("returnFieldsByFieldId"), "true");
      assert.ok(url.searchParams.getAll("fields[]").includes("fldBPLNmVfbfjsNeN"), "join uses canonical Model link");
      return approvalPage ? approvalPage(approvalReads, url, init) : Response.json({ records: approvals });
    }
    if (parts[3] === "Models") {
      if (parts[4]) return Response.json(models.find(model => model.id === parts[4]) || {}, { status: models.some(model => model.id === parts[4]) ? 200 : 404 });
      return Response.json({ records: models });
    }
    if (parts[3] === "Rules") return Response.json({ records: [] });
    if (parts[3] === "Media") return Response.json({ records: media });
    assert.fail("Unexpected fixture read: " + url.pathname);
  });
  return { calls, get approvalReads() { return approvalReads; } };
}
async function audienceSearch(query = "scope=public&profile=1&customer_gender=female", body) {
  const request = new Request("https://sigil.mmdbkk.com/sigil/api/models/search?" + query, {
    method: body === undefined ? "GET" : "POST",
    headers: { Origin: "https://www.mmdbkk.com", ...(body === undefined ? {} : { "content-type": "application/json" }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const response = await publicSearch.fetch(request, AUDIENCE_ENV, {});
  return { response, data: await response.json() };
}

test("explicit customer gender joins current approvals by Model ID without inferring orientation", async t => {
  const gay = audienceModel(1, { orientation_label: "gay" });
  const straight = audienceModel(2, { orientation_label: "straight" });
  const unknown = audienceModel(3);
  const f = audienceFixture(t, { models: [gay, straight, unknown], approvals: [
    audienceApproval(gay, ["female"]), audienceApproval(straight, ["male"]), audienceApproval(unknown),
  ] });
  const female = await audienceSearch();
  assert.equal(female.response.status, 200);
  assert.deepEqual(female.data.items.map(item => item.model_id), [gay.id, unknown.id]);
  assert.equal(female.data.customer_gender, "female");
  assert.equal(female.data.customer_gender_enforced, true);
  assert.equal(female.data.public_audience_policy, AUDIENCE_POLICY);
  assert.equal(female.data.asset_policy, "approved_media_registry_v1");
  assert.deepEqual(female.data.items[0].accepted_customer_genders, ["female"]);
  assert.deepEqual(female.data.items[0].approved_roles, ["everyday_companion"]);
  assert.equal(female.data.items[0].audience_visibility, "non_member_consented");
  assert.equal(female.data.items[0].media_source, "mmd_model_media_assets");
  assert.equal(female.data.items[0].booking_mode, "curated");
  assert.equal(f.approvalReads, 1, "approval inventory is read once, not once per Model");
  const male = await audienceSearch("scope=public&profile=1&customer_gender=male");
  assert.deepEqual(male.data.items.map(item => item.model_id), [straight.id, unknown.id]);
  assert.equal(male.data.customer_gender, "male");
});

test("audience selection precedes the existing eight-result cap", async t => {
  const models = Array.from({ length: 10 }, (_, i) => audienceModel(i+1));
  audienceFixture(t, { models, approvals: models.map((model, i) => audienceApproval(model, [i < 8 ? "male" : "female"])) });
  const { data } = await audienceSearch();
  assert.deepEqual(data.items.map(item => item.model_id), models.slice(8).map(model => model.id));
});

test("missing, unreviewed, ambiguous, revoked and disjoint-role approvals never authorize an audience", async t => {
  const models = Array.from({ length: 7 }, (_, i) => audienceModel(i+1));
  audienceFixture(t, { models, approvals: [
    audienceApproval(models[1], ["female"], { fldInXMklAz53CiCq: "pending" }),
    audienceApproval(models[2], ["female"], { fldBPLNmVfbfjsNeN: [models[2].id,models[3].id] }),
    audienceApproval(models[3], ["female"], { fld1A7uvWaJIhwjOg: "2026-12-01T01:00:00Z" }),
    audienceApproval(models[4], ["female"], { fldQgqdiVPTMRfawj: ["sport_activity"] }),
    audienceApproval(models[5], ["female"], { fldFm1ouEn5TlyLUo: false }),
    audienceApproval(models[6], ["female"], { fldBPLNmVfbfjsNeN: [], fldY8Jf7H70Tn1S93: models[6].fields.working_name }),
  ] });
  const { response, data } = await audienceSearch();
  assert.equal(response.status, 200);
  assert.deepEqual(data.items, []);
  assert.equal(data.customer_gender, "female");
  assert.equal(data.customer_gender_enforced, true);
  assert.equal(data.asset_policy, "approved_media_registry_v1", "legitimate empty results still satisfy the frontend registry contract");
});

test("medical-only publication keeps its verified credential and brief-only constraints", async t => {
  const models = [audienceModel(1), audienceModel(2), audienceModel(3)];
  const medical = { fldz20JiFUK9ubk1c: ["medical_professional"], fldQgqdiVPTMRfawj: ["medical_professional"] };
  audienceFixture(t, { models, approvals: [
    audienceApproval(models[0], ["female"], medical),
    audienceApproval(models[1], ["female"], { ...medical, fldFM8T50S1zObdVP: "verified" }),
    audienceApproval(models[2], ["female"], { ...medical, fldFM8T50S1zObdVP: "verified", fldjo1NpDcB0JXk91: "brief_only" }),
  ] });
  const { data } = await audienceSearch();
  assert.deepEqual(data.items.map(item => item.model_id), [models[2].id]);
  assert.deepEqual(data.items[0].approved_roles, ["medical_professional"]);
});

test("requested audience never bypasses Private, hidden or verified-viewer discovery gates", async t => {
  const models = [
    audienceModel(1, { can_work_public: false, can_work_private: true, private_tier: "premium" }),
    audienceModel(2, { status: "hidden" }),
    audienceModel(3, { customer_discovery_policy_json: JSON.stringify({ schema_version: "model_customer_discovery_v1", require_verified_customer: true, blocked_member_refs: [] }) }),
    audienceModel(4),
  ];
  audienceFixture(t, { models, approvals: models.map(model => audienceApproval(model, ["female"])) });
  const { data } = await audienceSearch();
  assert.deepEqual(data.items.map(item => item.model_id), [models[3].id]);
  assert.equal(data.discovery_scope, "public");
  assert.equal(data.visibility_enforced, true);
});

test("requests without customer_gender keep the existing Booking discovery contract and avoid approval reads", async t => {
  const models = [audienceModel(1), audienceModel(2)];
  const f = audienceFixture(t, { models, approvalPage() { assert.fail("legacy path must not consult new audience approval"); } });
  const { data } = await audienceSearch("scope=public&search_mode=booking");
  assert.deepEqual(data.items.map(item => item.model_id), models.map(model => model.id));
  assert.equal(f.approvalReads, 0);
  for (const field of ["customer_gender", "customer_gender_enforced", "public_audience_policy"]) assert.equal(Object.hasOwn(data, field), false);
  assert.equal(Object.hasOwn(data.items[0], "accepted_customer_genders"), false);
});

test("invalid, duplicate and incompatible explicit genders reject before any inventory read", async t => {
  t.mock.method(globalThis, "fetch", () => { assert.fail("invalid audience cannot read inventory"); });
  for (const query of [
    "scope=public&profile=1&customer_gender=", "scope=public&profile=1&customer_gender=straight",
    "scope=public&profile=1&customer_gender=male&customer_gender=female",
    "scope=public&profile=1&customer_gender=male&customer_gender=male",
    "scope=private&profile=1&customer_gender=female", "scope=booking&profile=1&customer_gender=female",
    "scope=public&customer_gender=female",
  ]) {
    const { response, data } = await audienceSearch(query);
    assert.equal(response.status, 400, query);assert.equal(data.ok, false);
    assert.equal(Object.hasOwn(data, "customer_gender_enforced"), false);
  }
  const conflict = await audienceSearch("scope=public&profile=1&customer_gender=female", { customer_gender: "male" });
  assert.equal(conflict.response.status, 400);
});

test("POST public search accepts the same exact audience and profile projection", async t => {
  const model = audienceModel(1);audienceFixture(t, { models: [model], approvals: [audienceApproval(model, ["female"])] });
  const { data } = await audienceSearch("scope=public&profile=1", { customer_gender: "female" });
  assert.equal(data.customer_gender, "female");assert.equal(data.customer_gender_enforced, true);
  assert.deepEqual(data.items.map(item => item.model_id), [model.id]);
});

for (const [name, approvalPage, expectedReads] of [
  ["upstream failure", () => new Response("unavailable", { status: 503 }), 1],
  ["malformed inventory", () => Response.json({ records: "invalid" }), 1],
  ["repeated empty offset", () => Response.json({ records: [], offset: "repeated" }), 2],
  ["truncated inventory", n => Response.json({ records: Array.from({ length: 100 }, () => audienceApproval(audienceModel(1), ["female"])), offset: "page" + n }), 5],
]) test("audience approval " + name + " fails closed with bounded work", async t => {
  const f = audienceFixture(t, { models: [audienceModel(1)], approvalPage });
  const { response, data } = await audienceSearch();
  assert.equal(response.status, 503);assert.equal(data.error, "public_audience_unavailable");
  assert.equal(Object.hasOwn(data, "customer_gender_enforced"), false);
  assert.equal(f.approvalReads, expectedReads);
});

test("approval timeout abort is unavailable rather than an enforced empty audience", async t => {
  t.mock.method(AbortSignal, "timeout", () => AbortSignal.abort(new DOMException("timeout", "TimeoutError")));
  audienceFixture(t, { approvalPage(_n, _url, init) { init.signal.throwIfAborted(); } });
  const { response, data } = await audienceSearch();
  assert.equal(response.status, 503);assert.equal(data.error, "public_audience_unavailable");
  assert.equal(Object.hasOwn(data, "customer_gender_enforced"), false);
});

