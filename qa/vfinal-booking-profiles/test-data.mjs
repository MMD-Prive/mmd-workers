import {PrivatePreviewGate} from './generated/private-preview.js';
import {privateMediaFixture} from '../../shared/private-media-fixture.mjs';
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

function setup() {
  const f=privateMediaFixture(),gate=new PrivatePreviewGate(f.state, f.env);
  f.previewGate = gate;
  f.env.PRIVATE_PREVIEW_GATE={idFromName:id=>id,get:()=>({fetch:async(input,init)=>f.gateFailure ? new Response(null,{status:f.gateFailure}) : gate.fetch(new Request(input,init))})};
  return f;
}
function profileDepositFixture() {
  const f = setup();
  const readSession = f.env.LIFF_IDENTITY_KV.get;
  f.env.LIFF_IDENTITY_KV.get = async (...args) => ({...await readSession(...args),member_exists:true,member_id:"fixture-member",member_profile:{membership_status:"active"}});
  f.env.PROFILE_BOOKING_MEDIA_ENABLED = "true";
  f.env.PROFILE_MEDIA_AUDIENCE_FIELD = "profile_audience_fixture";
  f.asset.fields.profile_audience_fixture = "deposit_only";
  f.asset.fields.public_safe = false;
  const sessionId = "recSession0000000";
  const paymentId = "recPayment0000000";
  const session = {id:sessionId,fields:{session_id:"booking-1",Client:["recClient"],"Canonical Model":["recModel"],confirmation_status:"confirmed",payment_status:"deposit_paid"}};
  const payment = {id:paymentId,fields:{session_id:"booking-1",Client:["recClient"],payment_stage:"deposit","Payment Status":"Paid","Verification Status":"verified",Amount:500,"Payment Reference":"payment-1",official_verification_ref:"deposit-1"}};
  Object.assign(f.grant.fields,{
    required_gate:"profile_booking_deposit", deposit_verified:true, official_verification_ref:"deposit-1",
    Session:[sessionId], Payment:[paymentId],
    payload_json:JSON.stringify({preview_kind:"private_pic",access_lane:"profile_booking_deposit"}),
  });
  const read = f.env.AIRTABLE_HTTP.fetch;
  f.env.AIRTABLE_HTTP.fetch = request => {
    const path = new URL(request.url).pathname;
    if (path.endsWith("/" + sessionId)) return Response.json(session);
    if (path.endsWith("/" + paymentId)) return Response.json(payment);
    if (path.endsWith("/tblk0NqOj3NM5tEjs")) return Response.json({records:[{fields:{
      Model:session.fields["Canonical Model"],status:"Active",
      deposit_preview_gate:f.profileGate || "None",photo_visibility_policy:"Active eligible only",
    }}]});

    return read(request);
  };
  return {f,session,payment};
}
export function deposit(kind){    const {f,session,payment} = profileDepositFixture();
    const model = "recModel000000001";
    f.env.PROFILE_BOOKING_MEDIA_ENABLED = "true";
    session.fields["Canonical Model"] = [model];
    f.asset.fields.Model = [model];
    f.object.customMetadata.model_record_id = model;
    const ext = kind === "private_pic" ? "png" : "mp4";
    f.asset.fields.private_original_key = `private-model-media/${model}/media_example.${ext}`;
    if (kind === "private_clip") f.object.httpMetadata.contentType = f.asset.fields.file_type = "video/mp4";
    const lookup = f.env.AIRTABLE_HTTP.fetch;
    let issued = 0;
    f.env.AIRTABLE_HTTP.fetch = async request => {
      const path = new URL(request.url).pathname;
      if (path.endsWith("/tblI4B0bI446vp9GX/" + model)) return Response.json({id:model,fields:{}});
      if (path.endsWith("/tblC98mKWbzmPuNzX")) return Response.json({records:[session]});
      if (path.endsWith("/tblWGGJJOx5eBvBZJ")) return Response.json({records:[payment]});
      if (decodeURIComponent(path).endsWith("/MMD — Model Media Assets")) return Response.json({records:[f.asset]});
      if (decodeURIComponent(path).endsWith("/MMD — Private Flash Preview Grants") && request.method === "POST") {
        f.grant.fields = (await request.json()).fields;
        issued++;
        return Response.json(f.grant);
      }
      return lookup(request);
    };
return {f,session,payment,issued:()=>issued};}
export {fixture};
