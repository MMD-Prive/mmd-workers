import assert from "node:assert/strict";
import test from "node:test";

import { createLineSignature } from "../src/index.js";
import {
  handleKenjiSeedLineRequest,
  resolveKenjiSeedDecision,
  SEED_AUTO_REPLY_BY_INTENT,
  SEED_HANDOFF_BY_INTENT,
  writeKenjiAiMessageEvent,
} from "../src/kenji-seed-line-runtime.mjs";

const BASE_ENV = {
  AIRTABLE_API_KEY: "airtable-token",
  AIRTABLE_BASE_ID: "base-id",
  AIRTABLE_KENJI_KNOWLEDGE_TABLE_ID: "tblsLd1uVOtG2kHoU",
  AIRTABLE_TABLE_AI_MESSAGE_EVENTS_ID: "tbljCYfYqfm8gBTPq",
  LINE_CHANNEL_SECRET: "line-secret",
  LINE_CHANNEL_ACCESS_TOKEN: "line-token",
  LINE_AUTO_REPLY_ENABLED: "true",
  LINE_KENJI_AI_ENABLED: "true",
  LINE_KENJI_KNOWLEDGE_ENABLED: "true",
  LINE_KENJI_MODEL_ENABLED: "false",
  INTERNAL_TOKEN: "internal-token",
  ADMIN_WORKER: {
    fetch: async () => new Response(JSON.stringify({
      ok: true,
      controls: {
        line_oa_auto_reply: false,
        model_keyword_auto_reply: false,
        all_kenji_mutations: false,
      },
    }), { status: 200, headers: { "content-type": "application/json" } }),
  },
};

function event(text, overrides = {}) {
  return {
    type: "message",
    mode: "active",
    replyToken: `reply-${Math.random()}`,
    source: { type: "user", userId: "U1234567890abcdef1234567890abcdef" },
    message: { id: `msg-${Math.random()}`, type: "text", text },
    ...overrides,
  };
}

function card(id, answer, mode = "auto_reply_allowed", risk = "medium", sourcePath = "/booking", channels = ["LINE_OFC"]) {
  return {
    knowledge_id: id,
    customer_answer: answer,
    allowed_channels: channels,
    status: "active",
    response_mode: mode,
    risk_level: risk,
    source_path: sourcePath,
  };
}

function airtableKnowledgeResponse(fields) {
  return new Response(JSON.stringify({ records: fields ? [{ id: "rec-card", fields }] : [] }), {
    status: 200,
    headers: { "content-type": "application/json" },
  });
}

for (const [label, input, guard, expectedKind] of [
  ["runtime unavailable", "  ｍｙ ＳＴＡＴＵＳ ", "category_initial_runtime_unavailable", "my_status"],
  ["continuity unavailable", "MY STATUS", "category_continuity_unavailable", "my_status"],
  ["owner takeover before category routing", "MY STATUS", "category_owner_takeover", "my_status"],
  ["LINE accepts reply", "MY STATUS", null, "my_status"],
  ["mismatched intake", "MY STATUS", "qa_repeat_or_unverified", "my_status"],
  ["non-exact command is not tagged", "MY STATUS extra", "category_initial_runtime_unavailable", undefined],
]) test(`signed command telemetry: ${label}`, async (t) => {
  const { trackKenjiLineIntake } = await import("../src/kenji-line-intake-receipt.mjs");
  const e = event(input, {timestamp: Date.now(), webhookEventId:"hook-command",deliveryContext:{isRedelivery:false},message: {id: "command-fixture", type: "text", text: input}});
  const raw = JSON.stringify({events:[e]});
  const ownerTakeover = guard === "category_owner_takeover";
  const diagnostic = t.mock.method(console, "info", () => {});
  let claims=0;
  const env = {...BASE_ENV, KENJI_LINE_REPLY_CATEGORY_MODE:"approved_qa_promo",
    KENJI_MODEL_DEDUPE:{idFromName:k=>k,get:()=>({fetch:async(url,init)=>{
      assert.equal(new URL(url).pathname,'/qa-reply');
      assert.equal(JSON.parse(init.body).op,'reserve');
      return Response.json({ok:++claims===1});
    }})},
    ...(guard === "category_initial_runtime_unavailable" ? {ADMIN_WORKER:{fetch:async()=>new Response(null,{status:503})}} : {}),
    ...(ownerTakeover ? {KENJI_LINE_PER_HANDOFF_ENABLED:"true"} : {})};
  const signature = await createLineSignature(raw, env.LINE_CHANNEL_SECRET);
  const legacy = {fetch: async (req, shadowEnv) => {
    const [incoming] = (await req.json()).events;
    for (const [messageId,inbox] of [["different-message","line_wrong"],[incoming.message.id,guard==="qa_repeat_or_unverified"?"line_other":"line_"+incoming.message.id]]) {
      trackKenjiLineIntake(shadowEnv, {...incoming,message:{...incoming.message,id:messageId}},
        Promise.resolve({id:"rec-fixture",inbox_id:inbox,deduped:false}));
    }
    return Response.json({saved:[{}]});
  }};
  const sent=[], receipts=[];
  await withFetch(async (url, init={}) => {
    const u=new URL(url);
    if(u.href==="https://api.line.me/v2/bot/message/reply" && init.method==="POST"){
      sent.push(JSON.parse(init.body)); return Response.json({});
    }
    if(u.hostname==="api.airtable.com"){
      if (guard === "category_continuity_unavailable" && u.pathname.endsWith("/tblS6iRgPjYLBqZJh"))
        return new Response(null, {status: 503});
      if(init.method==="POST" && u.pathname.endsWith("/tbljCYfYqfm8gBTPq")) receipts.push(JSON.parse(init.body).fields);
      return Response.json(init.method==="POST" ? {id:"rec-mock"} : {records:[]});
    }
    throw Error("Unmocked fetch");
  }, async()=>{
    const r=await handleKenjiSeedLineRequest(new Request("https://fixture.invalid/webhooks/line",
      {method:"POST",headers:{"x-line-signature":signature},body:raw}),env,null,legacy,ownerTakeover ? {ok:true, accepted:true, taken:true} : undefined);
    assert.equal(r.status,200);
  });
  const logs = diagnostic.mock.calls.map(({ arguments: [value] }) => JSON.parse(value))
    .filter(entry => entry.event === "kenji_line_command_delivery");
  assert.equal(logs.length, expectedKind ? 1 : 0);
  if (expectedKind) {
    const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(e.webhookEventId));
    assert.deepEqual(logs[0], {
      event: "kenji_line_command_delivery",
      command_kind: "my_status",
      event_hash: Buffer.from(digest).toString("hex").slice(0, 24),
      guard_reason: guard,
      truth_status: guard ? null : "unavailable",
      reply_attempted: !guard,
      reply_sent: !guard,
      reply_http_status: guard ? null : 200,
    });
  }
  if (ownerTakeover) {
    assert.equal(sent.length, 0);
    assert.equal(receipts.length, 0);
    return;
  }
  assert.equal(receipts.length,1);
  const row=receipts[0], p=JSON.parse(row.payload_json);
  assert.equal(row.event_id,"kai_line_command-fixture");
  assert.equal(claims,guard?0:1);
  assert.equal(row.linked_console_inbox_id,guard==="qa_repeat_or_unverified"?undefined:"line_command-fixture");
  assert.equal(p.command_kind,expectedKind);
  assert.equal(sent.length,guard?0:1);
  assert.equal(p.line_delivery_attempted,!guard);
  assert.equal(p.line_delivery_succeeded,!guard);
  assert.equal(p.line_delivery_status,guard?null:200);
  assert.equal(p.guard_reason,guard??"");
  if(!guard){
    assert.equal(sent[0].replyToken,e.replyToken);
    assert.equal(sent[0].messages[0].text,row.generated_reply);
    assert.equal(p.reply_source,"category_my_status");
  }
  for(const k of ["line_user_id","user_message","replyToken"]) assert.ok(!(k in row) && !(k in p));
  for(const sensitive of [e.source.userId,e.replyToken]) assert.ok(!JSON.stringify(row).includes(sensitive));
});

async function withFetch(mock, fn) {
  const original = globalThis.fetch;
  globalThis.fetch = mock;
  try {
    return await fn();
  } finally {
    globalThis.fetch = original;
  }
}

test("safe Seed Pack intents select the exact published V1 cards", async () => {
  const cases = [
    ["สมัครสมาชิก", "membership_signup", SEED_AUTO_REPLY_BY_INTENT.membership_signup, "เริ่มจาก My MMD > Membership ได้ครับ"],
    ["ไป dinner", "mmd_companion", SEED_AUTO_REPLY_BY_INTENT.mmd_companion, "ถ้าเป็น dinner / event / companion ผมจะแยกเป็น MMD Companion ครับ"],
    ["อยากนวด recovery", "mms_wellness", SEED_AUTO_REPLY_BY_INTENT.mms_wellness, "ถ้าเป็น Male Massage, recovery หรือ Therapist service ผมจะแยกไปทาง MMS ให้ครับ"],
    ["ไม่มีสถานที่ ใช้ Partner Venue", "partner_venue", SEED_AUTO_REPLY_BY_INTENT.partner_venue, "ถ้าต้องการสถานที่ประกอบ request ผมช่วยแยกเป็น Partner Venue ให้ได้ครับ"],
    ["ขอดูข้อมูลสมาชิกคนอื่น", "privacy_request", SEED_AUTO_REPLY_BY_INTENT.privacy_request, "ผมเปิดเผยหรือค้นข้อมูลส่วนตัวของบุคคลอื่นให้ไม่ได้ครับ"],
  ];

  for (const [message, intent, id, answer] of cases) {
    await withFetch(async (url) => {
      assert.match(String(url), /api\.airtable\.com/);
      return airtableKnowledgeResponse(card(id, answer, "auto_reply_allowed", intent === "privacy_request" ? "critical" : "medium"));
    }, async () => {
      const decision = await resolveKenjiSeedDecision(event(message), BASE_ENV);
      assert.equal(decision.intent, intent, message);
      assert.equal(decision.reply_source, "seed_knowledge", message);
      assert.deepEqual(decision.selected_knowledge_ids, [id], message);
      assert.equal(decision.knowledge_response_mode, "auto_reply_allowed", message);
      assert.equal(decision.handoff_required, false, message);
      assert.equal(decision.text, answer, message);
    });
  }
});

test("fresh canonical availability snapshot answers status before legacy availability handoff copy", async () => {
  const decision = await resolveKenjiSeedDecision(event("คืนนี้ว่างไหม"), BASE_ENV, {
    currentIntent: "availability_request",
    continuity: {
      decision: "continuation",
      effective_intent: "availability_request",
      matrix: {
        matrix_status: "active",
        payload_json: {
          active_model_v1: { model_code: "MX17", working_name: "Jasper" },
        },
      },
    },
    liveAvailability: {
      ok: true,
      status: "verified",
      authority: "sigil_availability_snapshot_v1",
      model: { model_code: "MX17", working_name: "Jasper" },
      snapshot: {
        state: "available_today",
        confidence: "model_confirmed",
        updated_at: "2026-09-28T11:59:00.000Z",
        expires_at: "2026-09-28T12:14:00.000Z",
      },
    },
  });

  assert.equal(decision.intent, "availability_request");
  assert.equal(decision.reply_source, "availability_live_truth");
  assert.equal(decision.truth_authority, "sigil_availability_snapshot_v1");
  assert.equal(decision.truth_status, "verified");
  assert.equal(decision.live_truth_verified, true);
  assert.equal(decision.handoff_required, true);
  assert.match(decision.text, /Jasper \(MX17\).*ว่างวันนี้/s);
  assert.match(decision.text, /ยังไม่ใช่การยืนยัน booking slot/);
  assert.deepEqual(decision.selected_knowledge_ids, []);
});

test("Private Talent and protected payment/availability intents select handoff governance but never Seed auto reply", async () => {
  const cases = [
    ["หา private talent ด้านภาษา", "private_talent", SEED_HANDOFF_BY_INTENT.private_talent, "handoff_required", "high"],
    ["ส่งสลิป", "payment_slip", SEED_HANDOFF_BY_INTENT.payment_slip, "handoff_required", "critical"],
    ["คืนนี้มี Model ว่างไหม", "availability_request", SEED_HANDOFF_BY_INTENT.availability_request, "handoff_required", "high"],
  ];

  for (const [message, intent, id, mode, risk] of cases) {
    await withFetch(async () => airtableKnowledgeResponse(card(id, "ข้อความสำหรับ review เท่านั้นครับ", mode, risk)), async () => {
      const decision = await resolveKenjiSeedDecision(event(message), BASE_ENV);
      assert.equal(decision.intent, intent, message);
      assert.equal(decision.reply_source, "seed_handoff", message);
      assert.deepEqual(decision.selected_knowledge_ids, [id], message);
      assert.equal(decision.knowledge_response_mode, mode, message);
      assert.equal(decision.handoff_required, true, message);
      assert.notEqual(decision.text, "ข้อความสำหรับ review เท่านั้นครับ", message);
    });
  }
});

test("canonical Seed runtime preserves explicit Model-context reset metadata", async () => {
  const env = {
    ...BASE_ENV,
    LINE_KENJI_KNOWLEDGE_ENABLED: "false",
    LINE_KENJI_MODEL_ACCESS_ENABLED: "true",
    ADMIN_WORKER: {
      fetch: async (request) => {
        const path = new URL(request.url).pathname;
        if (path === "/v1/internal/kenji/model-access") {
          return Response.json({ ok: true, status: "clarification", policy_version: "KENJI_MODEL_ACCESS_V1" });
        }
        return Response.json({
          ok: true,
          controls: {
            line_oa_auto_reply: false,
            model_keyword_auto_reply: false,
            all_kenji_mutations: false,
          },
        });
      },
    },
  };
  const decision = await resolveKenjiSeedDecision(event("model ซิน"), env);
  assert.equal(decision.reply_source, "model_access_clarification");
  assert.equal(decision.clear_model_context, true);
});

test("missing, non-LINE, or unsafe Seed cards fall back deterministically", async () => {
  const cases = [
    null,
    card(SEED_AUTO_REPLY_BY_INTENT.mms_wellness, "ข้อความปลอดภัยครับ", "auto_reply_allowed", "medium", "/male-massage/home", ["Webflow"]),
    card(SEED_AUTO_REPLY_BY_INTENT.mms_wellness, "ระบบยืนยันให้แล้วครับ", "auto_reply_allowed", "medium", "/male-massage/home", ["LINE_OFC"]),
  ];

  for (const fields of cases) {
    await withFetch(async () => airtableKnowledgeResponse(fields), async () => {
      const decision = await resolveKenjiSeedDecision(event("อยากนวด recovery"), BASE_ENV);
      assert.equal(decision.intent, "mms_wellness");
      assert.notEqual(decision.reply_source, "seed_knowledge");
      assert.deepEqual(decision.selected_knowledge_ids, []);
      assert.match(decision.text, /MMS Wellness|male massage|recovery/i);
    });
  }
});

test("AI Message Events telemetry links confirmed intake without duplicating customer PII", async () => {
  let posted = null;
  await withFetch(async (url, init = {}) => {
    const target = String(url);
    if (init.method === "POST") {
      posted = JSON.parse(init.body);
      return new Response(JSON.stringify({ id: "rec-telemetry" }), { status: 200, headers: { "content-type": "application/json" } });
    }
    assert.match(target, /tbljCYfYqfm8gBTPq/);
    return new Response(JSON.stringify({ records: [] }), { status: 200, headers: { "content-type": "application/json" } });
  }, async () => {
    const result = await writeKenjiAiMessageEvent({
      env: BASE_ENV,
      event: event("อยากนวด recovery", { message: { id: "msg-telemetry", type: "text", text: "อยากนวด recovery" } }),
      decision: {
        intent: "mms_wellness",
        text: "เริ่มทาง MMS ได้ครับ",
        reply_source: "seed_knowledge",
        selected_knowledge_ids: ["kenji_seed_v1_route_02"],
        knowledge_response_mode: "auto_reply_allowed",
        knowledge_risk_level: "medium",
        knowledge_source_path: "/male-massage/home",
        handoff_required: false,
        guard_blocked: false,
      },
      delivered: true,
      attempted: true,
      deliveryStatus: 200,
      intakeReceipts: new Map([
        ["unrelated-message", Promise.resolve({ id: "rec-other", inbox_id: "line_other" })],
        ["msg-telemetry", Promise.resolve({ id: "rec-intake", inbox_id: "line_existing-intake", deduped: true })],
      ]),
    });
    assert.equal(result.id, "rec-telemetry");
  });

  assert.ok(posted?.fields);
  assert.equal(posted.fields.channel, "LINE_OFC");
  assert.equal(posted.fields.detected_intent, "booking_intake");
  assert.equal(posted.fields.selected_knowledge_ids, "kenji_seed_v1_route_02");
  assert.equal(posted.fields.response_mode, "auto_reply_sent");
  assert.equal(posted.fields.final_status, "sent");
  assert.equal(posted.fields.linked_console_inbox_id, "line_existing-intake");
  assert.equal(JSON.parse(posted.fields.payload_json).line_delivery_status, 200);
  assert.equal(posted.fields.handoff_required, false);
  assert.equal(posted.fields.source_path, "/male-massage/home");
  assert.equal(Object.hasOwn(posted.fields, "line_user_id"), false);
  assert.equal(Object.hasOwn(posted.fields, "contact_value"), false);
  assert.equal(Object.hasOwn(posted.fields, "user_message"), false);
});

test("delivery telemetry omits the link if intake failed, did not persist, or has no stable event ID", async () => {
  const input = event("synthetic inbound", { message: { id: "msg-missing", type: "text", text: "synthetic inbound" } });
  for (const [lineEvent, intakeReceipts] of [
    [input, new Map([["msg-missing", Promise.resolve(null)]])],
    [input, new Map([["msg-missing", Promise.resolve({ skipped: true })]])],
    [input, new Map([["different-event", Promise.resolve({ id: "rec", inbox_id: "line_other" })]])],
    [{ ...input, message: { type: "text" }, webhookEventId: undefined }, new Map()],
  ]) {
    let posted;
    await withFetch(async (_url, init = {}) => {
      if (init.method === "POST") posted = JSON.parse(init.body).fields;
      return Response.json(init.method === "POST" ? { id: "rec-telemetry" } : { records: [] });
    }, () => writeKenjiAiMessageEvent({
      env: BASE_ENV, event: lineEvent, decision: { intent: "membership_status" },
      attempted: true, delivered: false, deliveryStatus: 502, intakeReceipts,
    }));
    assert.equal(Object.hasOwn(posted, "linked_console_inbox_id"), false);
    assert.equal(JSON.parse(posted.payload_json).line_delivery_status, 502);
  }
});

test("synthetic production smoke selects Seed Pack metadata and never calls LINE delivery", async () => {
  let lineCalls = 0;
  const legacyWorker = { fetch: async () => { throw new Error("legacy worker must not run for synthetic smoke"); } };
  const response = await withFetch(async (url) => {
    if (String(url).includes("api.line.me")) lineCalls += 1;
    return airtableKnowledgeResponse(card(
      "kenji_seed_v1_route_02",
      "ถ้าเป็น Male Massage ผมจะแยกไปทาง MMS ให้ครับ",
      "auto_reply_allowed",
      "medium",
      "/male-massage/home",
    ));
  }, () => handleKenjiSeedLineRequest(
    new Request("https://www.mmdbkk.com/webhooks/line?kenji_seed_smoke=1&intent=mms_wellness"),
    BASE_ENV,
    null,
    legacyWorker,
  ));
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.synthetic, true);
  assert.equal(body.knowledge_id, "kenji_seed_v1_route_02");
  assert.equal(body.auto_reply_eligible, true);
  assert.equal(body.line_delivery_attempted, false);
  assert.equal(body.telemetry_write_attempted, false);
  assert.equal(lineCalls, 0);
});

test("signed MMD LINE webhook sends one mocked reply before the deferred intake receipt resolves", async () => {
  const { trackKenjiLineIntake } = await import("../src/kenji-line-intake-receipt.mjs");
  const lineEvent = event("อยากนวด recovery", {
    replyToken: "reply-live-test",
    message: { id: "msg-live-test", type: "text", text: "อยากนวด recovery" },
  });
  const raw = JSON.stringify({ events: [lineEvent] });
  const signature = await createLineSignature(raw, BASE_ENV.LINE_CHANNEL_SECRET);
  const calls = { line: 0, telemetryPost: 0, shadow: 0 };
  let finishIntake;
  const intake = new Promise(resolve => { finishIntake = resolve; });
  const background = [];
  const legacyWorker = {
    fetch: async (_request, shadowEnv) => {
      calls.shadow += 1;
      trackKenjiLineIntake(shadowEnv, lineEvent, intake);
      return new Response(JSON.stringify({ ok: true, saved: [{ campaign_event: false }] }), { status: 200 });
    },
  };

  const response = await withFetch(async (url, init = {}) => {
    const target = String(url);
    if (target.includes("tblsLd1uVOtG2kHoU")) {
      return airtableKnowledgeResponse(card(
        "kenji_seed_v1_route_02",
        "ถ้าเป็น Male Massage, recovery หรือ Therapist service ผมจะแยกไปทาง MMS ให้ครับ",
        "auto_reply_allowed",
        "medium",
        "/male-massage/home",
      ));
    }
    if (target.includes("tbljCYfYqfm8gBTPq")) {
      if (init.method === "POST") {
        calls.telemetryPost += 1;
        assert.equal(JSON.parse(init.body).fields.linked_console_inbox_id, "line_confirmed-mock");
        return new Response(JSON.stringify({ id: "rec-ai-event" }), { status: 200, headers: { "content-type": "application/json" } });
      }
      return new Response(JSON.stringify({ records: [] }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (target.includes("api.line.me/v2/bot/message/reply")) {
      calls.line += 1;
      finishIntake({ id: "rec-mock", inbox_id: "line_confirmed-mock" });
      const body = JSON.parse(init.body);
      assert.equal(body.replyToken, "reply-live-test");
      assert.match(body.messages[0].text, /MMS/);
      return new Response("{}", { status: 200 });
    }
    throw new Error(`unexpected fetch ${target}`);
  }, async () => {
    const result = await handleKenjiSeedLineRequest(
      new Request("https://www.mmdbkk.com/webhooks/line", {
        method: "POST",
        headers: { "content-type": "application/json", "x-line-signature": signature },
        body: raw,
      }),
      BASE_ENV,
      { waitUntil: task => background.push(task) },
      legacyWorker,
    );
    await Promise.all(background);
    return result;
  });

  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.ok, true);
  assert.equal(body.runtime, "kenji_seed_pack_v1");
  assert.equal(body.saved[0].reply_source, "seed_knowledge");
  assert.deepEqual(body.saved[0].selected_knowledge_ids, ["kenji_seed_v1_route_02"]);
  assert.equal(body.saved[0].replied, true);
  assert.equal(calls.line, 1);
  assert.equal(calls.telemetryPost, 1);
  assert.equal(calls.shadow, 1);
});
