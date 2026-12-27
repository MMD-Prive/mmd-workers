import { visibilityContactRef } from "../shared/model-visibility.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import { handlePrivateTeaser, isPrivateTeaserRequest, handleProfileMedia } from "./src/private-teaser.js";

const lineUserId = `U${"a".repeat(32)}`;
const modelId = "recModel";
const clientId = "recClient";
const mediaId = "recMedia";
const sha = "a".repeat(64);

function fixture(modelRef = modelId) {
  const grants = [];
  const session = {
    expires_at: Date.now() + 60_000,
    line_user_id: lineUserId,
    member_exists: true,
    member_id: "member_1",
    member_profile: {},
  };
  const media = {
    id: mediaId,
    fields: {
      media_id: "media_example",
      Model: [modelRef],
      media_type: "flash_preview",
      review_status: "approved",
      teaser_safe: true,
      private_safe: false,
      file_type: "image/png",
      file_size_bytes: 8,
      r2_bucket: "mmd-private-model-media",
      private_original_key: `private-model-media/${modelRef}/media_example.png`,
    },
  };
  const env = {
    AIRTABLE_API_KEY: "test",
    AIRTABLE_BASE_ID: "appTest",
    LIFF_SESSION_SECRET: "x".repeat(32),
    AIRTABLE_TABLE_CLIENTS: "Clients",
    AIRTABLE_TABLE_MEMBER_ENTITLEMENTS: "Entitlements",
    AIRTABLE_TABLE_MODEL_OFFER_RULES: "Rules",
    AIRTABLE_TABLE_MODEL_MEDIA_ASSETS: "Media",
    AIRTABLE_TABLE_PRIVATE_FLASH_PREVIEW_GRANTS: "Grants",
    AIRTABLE_TABLE_MODELS: "Models",
    LIFF_IDENTITY_KV: { get: async () => session },
    PRIVATE_MODEL_MEDIA: {
      head: async () => ({
        size: 8,
        httpMetadata: { contentType: "image/png" },
        customMetadata: { media_id: "media_example", model_record_id: modelRef, sha256: sha },
      }),
      get: async () => null,
    },
    AIRTABLE_HTTP: {
      fetch: async (request) => {
        const url = new URL(request.url);
        const table = decodeURIComponent(url.pathname.split("/").at(-1));
        if (request.method === "POST" && table === "Grants") {
          const body = await request.json();
          const record = { id: `recGrant${grants.length + 1}`, fields: body.fields };
          grants.push(record);
          return Response.json(record);
        }
        if (table === "Clients") {
          return Response.json({ records: [{ id: clientId, fields: { line_user_id: lineUserId } }] });
        }
        if (table === "Entitlements") {
          return Response.json({
            records: [{ id: "recEntitlement", fields: { line_user_id: lineUserId, capability: "public_member", access_status: "active" } }],
          });
        }
        if (table === "Rules") {
          return Response.json({
            records: [{
              id: "recRule",
              fields: {
                Model: [modelRef],
                status: "Active",
                offer_type: "companion",
                audience_scope: ["Public Member"],
                sales_visibility: "on",
                customer_sell_rate_thb: 3500,
                price_visibility: "visible",
                version: 1,
              },
            }],
          });
        }
        if (table === "Media") return Response.json({ records: [media] });
        if (url.pathname.endsWith("/Models/" + modelRef)) return Response.json({id:modelRef,fields:env.modelFields || {}});
        if (table === "Models") {
          return Response.json({ records: [{ id: modelRef, fields: { fldShiT60bmCxFxRu: "Example Model" } }] });
        }
        return Response.json({ records: [] });
      },
    },
  };
  return { env, grants, media, session };
}

function request(path, {
  method = "GET",
  body,
  cookie = "__Host-mmd_liff_session=test",
  origin = "https://www.mmdbkk.com",
  host = "www.mmdbkk.com",
} = {}) {
  return new Request(`https://${host}/api/member/app/private-teaser/${path}${method === "GET" ? `?model_id=${modelId}&work_lane=companion` : ""}`, {
    method,
    headers: {
      cookie,
      ...(method === "POST" ? { origin, "content-type": "application/json" } : {}),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });
}

test("Private Teaser routes are narrowly matched", () => {
  assert.equal(isPrivateTeaserRequest("https://mmdbkk.com/api/member/app/private-teaser/availability"), true);
  assert.equal(isPrivateTeaserRequest("https://mmdbkk.com/api/member/app/private-teaser/grant"), true);
  assert.equal(isPrivateTeaserRequest("https://mmdbkk.com/api/member/app/private-teaser/view"), false);
});

test("availability exposes only safe counts after verified identity and offer-rule match", async () => {
  const f = fixture();
  const response = await handlePrivateTeaser(request("availability"), f.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.deepEqual(body.availability, { eligible: true, pic_count: 1, clip_count: 0, sales_rule_version: 1 });
  assert.equal(JSON.stringify(body).includes("recMedia"), false);
  assert.equal(JSON.stringify(body).includes("private-model-media"), false);
  assert.equal(f.grants.length, 0);
});

test("public model slug resolves server-side and never returns a registry identifier", async () => {
  const f = fixture();
  const response = await handlePrivateTeaser(new Request(
    "https://www.mmdbkk.com/api/member/app/private-teaser/availability?model_slug=example-model&work_lane=companion",
    { headers: { cookie: "__Host-mmd_liff_session=test" } },
  ), f.env);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.availability.eligible, true);
  assert.equal(JSON.stringify(body).includes(modelId), false);
  assert.equal(JSON.stringify(body).includes(mediaId), false);
});

test("grant is one-customer, one-model, one-asset and records a teaser—not-payment—basis", async () => {
  const f = fixture();
  const response = await handlePrivateTeaser(request("grant", {
    method: "POST",
    body: { model_id: modelId, work_lane: "companion", preview_kind: "private_pic" },
  }), f.env);
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.grant.preview_kind, "private_pic");
  assert.match(body.grant.viewer_url, /^\/my-mmd\/private-preview\/view#t=/);
  assert.doesNotMatch(body.grant.viewer_url, /^https?:\/\//);
  assert.equal(new URL(body.grant.viewer_url, "https://mmdbkk.com").origin, "https://mmdbkk.com");
  assert.equal(new URL(body.grant.viewer_url, "https://www.mmdbkk.com").origin, "https://www.mmdbkk.com");
  assert.equal(f.grants.length, 1);

  const fields = f.grants[0].fields;
  assert.deepEqual(fields.Client, [clientId]);
  assert.deepEqual(fields.Model, [modelId]);
  assert.deepEqual(fields["Media Asset"], [mediaId]);
  assert.deepEqual(fields.Payment, []);
  assert.equal(fields.required_gate, "verified_prebooking_eligibility");
  const payload = JSON.parse(fields.payload_json);
  assert.equal(payload.access_lane, "private_teaser");
  assert.equal(payload.authorization_basis, "verified_prebooking_eligibility");
  assert.equal(payload.token_storage, "sha256_hash_only");
  assert.equal(fields.preview_token_hash.includes("#t="), false);
});

test("unauthenticated availability fails closed without touching teaser data", async () => {
  const f = fixture();
  f.session.expires_at = Date.now() - 1;
  const response = await handlePrivateTeaser(request("availability"), f.env);
  const body = await response.json();
  assert.equal(response.status, 401);
  assert.equal(body?.error?.code, "MEMBER_SESSION_REQUIRED");
  assert.equal(f.grants.length, 0);
  assert.match(response.headers.get("cache-control") || "", /no-store/i);
});

test("disabled teaser approval, off-sale rule and wrong origin fail closed without a grant", async () => {
  for (const mutate of [
    (f) => { f.media.fields.teaser_safe = false; },
    (f) => {
      f.env.AIRTABLE_HTTP.fetch = async (request) => {
        const table = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1));
        if (table === "Rules") {
          return Response.json({ records: [{ id: "recRule", fields: { Model: [modelId], status: "Active", offer_type: "companion", audience_scope: ["Public Member"], sales_visibility: "off" } }] });
        }
        if (table === "Clients") return Response.json({ records: [{ id: clientId, fields: { line_user_id: lineUserId } }] });
        if (table === "Entitlements") {
          return Response.json({ records: [{ id: "recEnt", fields: { line_user_id: lineUserId, capability: "public_member", access_status: "active" } }] });
        }
        if (table === "Media") return Response.json({ records: [f.media] });
        return Response.json({ records: [] });
      };
    },
  ]) {
    const f = fixture();
    mutate(f);
    const response = await handlePrivateTeaser(request("grant", {
      method: "POST",
      body: { model_id: modelId, work_lane: "companion", preview_kind: "private_pic" },
    }), f.env);
    const body = await response.json();
    assert.notEqual(body?.grant?.status, "active", JSON.stringify(body));
    assert.equal(f.grants.length, 0);
  }

  const f = fixture();
  const response = await handlePrivateTeaser(request("grant", {
    method: "POST",
    origin: "https://evil.example",
    body: { model_id: modelId, work_lane: "companion", preview_kind: "private_pic" },
  }), f.env);
  assert.equal(response.status, 403);
  assert.equal(f.grants.length, 0);
});

test("member Profile media denies anonymous users and isolates members-only files from public and deposit assets", async () => {
  const model = "recModel000000001";
  const f = fixture(model);
  const id = "media_" + "a".repeat(32);
  f.env.PROFILE_MEDIA_AUDIENCE_FIELD = "audience_fixture";
  f.media.fields.media_id = id;
  f.media.fields.private_original_key = `private-model-media/${model}/${id}.png`;
  f.media.fields.private_safe = true;
  f.media.fields.public_safe = false;
  f.media.fields.audience_fixture = "members_only";
  const object = {size:8,httpMetadata:{contentType:"image/png"},customMetadata:{media_id:id,model_record_id:model,sha256:sha}};
  let opened = 0;
  f.env.PRIVATE_MODEL_MEDIA = {
    head:async () => object,
    get:async (_,options) => {
      opened++;
      return {...object,body:new Uint8Array(options?.range?.length || 8)};
    },
  };
  const call = ({cookie = "__Host-mmd_liff_session=test",media = "",range = ""} = {}) =>
    handleProfileMedia(new Request("https://www.mmdbkk.com/api/member/app/profile-media?model_id="+model+media,{
      headers:{cookie,...(range ? {range} : {})},
    }),f.env);
  const suffix = "&media="+id;
  assert.equal((await call({cookie:"",media:suffix})).status,401);
  f.session.member_exists = false;
  assert.equal((await call({media:suffix})).status,401);
  assert.equal(opened,0);
  f.session.member_exists = true;
  f.session.read_grace_only = true;
  assert.equal((await call({media:suffix})).status,401);
  f.session.read_grace_only = false;
  for (const status of [undefined,"pending_review","revoked"]) {
    f.session.member_profile = status ? {membership_status:status} : {};
    assert.equal((await call()).status,403);
    assert.equal((await call({media:suffix})).status,403);
  }
  assert.equal(opened,0);
  f.session.member_profile.membership_status = "active";
  assert.deepEqual((await (await call()).json()).media,[{media_id:id,kind:"photo"}]);
  const response = await call({media:suffix,range:"bytes=0-3"});
  assert.equal(response.status,206);
  assert.equal(response.headers.get("content-range"),"bytes 0-3/8");
  assert.equal((await response.arrayBuffer()).byteLength,4);
  assert.match(response.headers.get("cache-control"),/no-store/);
  f.media.fields.audience_fixture = "deposit_only";
  assert.equal((await call({media:suffix})).status,404);
  f.media.fields.audience_fixture = "members_only";
  f.media.fields.public_safe = true;
  assert.equal((await call({media:suffix})).status,404);
  assert.equal(opened,1);
});

for (const kind of ["photo","clip"]) test(`hidden member cannot open the direct Profile ${kind} URL`, async () => {
  const model = "recModel000000001";
  const id = "media_" + "a".repeat(32);
  const f = fixture(model);
  // Reach the per-model block even with an otherwise eligible member.
  f.session.member_profile.membership_status = "active";
  const email = "hidden@example.test";
  const ref = await visibilityContactRef("email",email);
  f.env.modelFields = {customer_discovery_policy_json:JSON.stringify({
    schema_version:"model_customer_discovery_v1",require_verified_customer:false,blocked_member_refs:[],
    blocked_contacts:[{kind:"email",ref}],
  })};
  f.env.PROFILE_MEDIA_AUDIENCE_FIELD = "audience_fixture";
  Object.assign(f.media.fields, {
    media_id:id, audience_fixture:"members_only", private_safe:true, public_safe:false,
    file_type:kind === "clip" ? "video/mp4" : "image/png",
  });
  const fetch = f.env.AIRTABLE_HTTP.fetch;
  f.env.AIRTABLE_HTTP.fetch = request => new URL(request.url).pathname.endsWith("/Members")
    ? Response.json({records:[{id:"recMember00000001",fields:{line_id:lineUserId,member_id:f.session.member_id,"Contact Email":email,email_verified:true}}]})
    : fetch(request);
  let reads = 0;
  f.env.PRIVATE_MODEL_MEDIA = {head:async () => { reads++; },get:async () => { reads++; }};
  const url = "https://www.mmdbkk.com/api/member/app/profile-media?model_id="+model+"&media="+id;
  for (const method of ["GET","HEAD"]) {
    const response = await handleProfileMedia(new Request(url,{method,headers:{cookie:"__Host-mmd_liff_session=test"}}),f.env);
    assert.equal(response.status,404);
  }
  assert.equal(reads,0);
});
