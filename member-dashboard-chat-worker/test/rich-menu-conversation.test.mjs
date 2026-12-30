import test from "node:test";
import assert from "node:assert/strict";
import { createLineSignature } from "../src/index.js";
import { handleKenjiSeedLineRequest } from "../src/kenji-seed-line-runtime.mjs";
import { richMenuConversationStart, resolveRichMenuConversation, resolveCheckptsShortcut } from "../src/rich-menu-conversation.mjs";
import { resolveKenjiLineContinuity, writeKenjiLineMatrixTurn } from "../src/kenji-line-continuity-runtime.mjs";

const MATRIX = "tblS6iRgPjYLBqZJh";
const textEvent = text => ({ type: "message", source: { type: "user", userId: `U${"1".repeat(32)}` }, message: { type: "text", text } });

async function conversation(fn, options = {}) {
  const original = globalThis.fetch;
  const replies = [], writes = [], egress = [];
  const matrices = new Map();
  let replyOk = true, takeover = false, controlsFail = false, matrixFail = false, kill = false;
  globalThis.fetch = async (input, init = {}) => {
    const url = new URL(String(input));
    if (!["api.line.me", "api.airtable.com"].includes(url.hostname)) {
      egress.push(url.hostname);
      throw Error("unexpected external request");
    }
    if (url.hostname === "api.line.me") {
      assert.equal(url.pathname, "/v2/bot/message/reply");
      replies.push(JSON.parse(init.body));
      return Response.json({}, { status: replyOk ? 200 : 500 });
    }
    if (url.pathname.endsWith(MATRIX)) {
      if (matrixFail) return Response.json({}, { status: 503 });
      if (["POST", "PATCH"].includes(init.method)) {
        const record = JSON.parse(init.body).records[0];
        const row = { id: record.id || `recMatrix${matrices.size}`, fields: record.fields };
        matrices.set(row.fields.conversation_id_hash, row);
        writes.push(row);
        return Response.json({ records: [row] });
      }
      const filter = url.searchParams.get("filterByFormula") || "";
      const row = [...matrices.values()].find(row => filter.includes(row.fields.conversation_id_hash));
      return Response.json({ records: row ? [row] : [] });
    }
    if ((url.searchParams.get("filterByFormula") || "").includes("processing"))
      return Response.json({ records: takeover ? [{ id: "owner", fields: { status: "processing" } }] : [] }, { status: controlsFail ? 503 : 200 });
    if (["POST", "PATCH"].includes(init.method)) {
      assert.ok(url.pathname.endsWith("tbljCYfYqfm8gBTPq"), "only existing telemetry or conversation state may be written");
      return Response.json({ id: "test-event" });
    }
    return Response.json({ records: [] });
  };
  const env = {
    LINE_CHANNEL_SECRET: "test-secret", LINE_CHANNEL_ACCESS_TOKEN: "test-token",
    LINE_AUTO_REPLY_ENABLED: "true", LINE_FIRST_CONTACT_ENABLED: "false", LINE_KENJI_AI_ENABLED: "true",
    LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED: "true", LINE_KENJI_MODEL_ENABLED: "false",
    KENJI_LINE_CONTEXTUAL_SHADOW_ENABLED: "false", KENJI_LINE_CONTINUITY_ENABLED: "true",
    AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "test", INTERNAL_TOKEN: "test", ...options,
    ADMIN_WORKER: { fetch: async () => Response.json({ ok: true, controls: { line_oa_auto_reply: kill } }) },
  };
  let sequence = 0;
  async function send(event, valid = true) {
    const background = [];
    const ctx = { waitUntil: work => background.push(work) };
    const raw = JSON.stringify({ events: [{ mode: "active", timestamp: Date.now(), replyToken: `reply-${++sequence}`, webhookEventId: `evt-${sequence}`, source: textEvent("").source, ...event }] });
    const response = await handleKenjiSeedLineRequest(new Request("https://www.mmdbkk.com/webhooks/line", {
      method: "POST", headers: { "x-line-signature": valid ? await createLineSignature(raw, "test-secret") : "invalid" }, body: raw,
    }), env, ctx, { fetch: async (_request, _env, intakeCtx) => {
      // Exercise the existing intake-only legacy matrix writer as well as the
      // outer reply owner; a silent classification must not erase delivered state.
      for (const event of JSON.parse(raw).events) {
        if (event.type === "postback") assert.equal(intakeCtx, null, "menu intake must finish before the reply state write");
        const work = (async () => {
          const continuity = await resolveKenjiLineContinuity({ env, event, currentIntent: "note_only" });
          return writeKenjiLineMatrixTurn({ env, continuity, decision: { intent: "note_only" } });
        })();
        if (intakeCtx?.waitUntil) intakeCtx.waitUntil(work);
        else await work;
      }
      return Response.json({ saved: [{}] });
    } });
    await Promise.all(background);
    return { status: response.status, body: await response.json() };
  }
  try {
    await fn({ send, env, replies, writes, matrices, egress,
      tap: (data = "mmd_action=rich_menu&menu=guest&button=0") => send({ type: "postback", postback: { data } }),
      set: flags => { ({ replyOk = replyOk, takeover = takeover, controlsFail = controlsFail, matrixFail = matrixFail, kill = kill } = flags); },
    });
    assert.deepEqual(egress, [], "zero external model requests");
  } finally { globalThis.fetch = original; }
}

test("delivered Rich Menu -> membership -> Standard/Premium -> Per handoff works only while replies enabled", async () => {
  for (const tier of ["Standard", "Premium"]) await conversation(async ({ tap, send, replies, writes, env }) => {
    await tap();
    assert.ok(JSON.parse(writes.at(-1).fields.payload_json).rich_menu_v1);
    const next = await send(textEvent("ขอรายละเอียดครับ"));
    assert.equal(next.body.saved[0].reply_source, "rich_menu_conversation_v1");
    assert.match(replies.at(-1).messages[0].text, /intent=signup&view=signup/);
    const handoff = await send(textEvent(tier));
    assert.equal(handoff.body.saved[0].handoff_required, true);
    assert.match(replies.at(-1).messages[0].text, /เปอร์ตรวจ/);
    assert.equal(writes.at(-1).fields.handoff_owner, "Per");
    assert.equal(JSON.parse(writes.at(-1).fields.payload_json).rich_menu_v1.closed, true);
    env.LINE_AUTO_REPLY_ENABLED = "false";
    await send(textEvent("มีอัปเดตไหม"));
    assert.equal(replies.length, 3, "leave the handed-off conversation to Per");
    assert.equal(writes.at(-1).fields.handoff_required, true);
    assert.equal(writes.at(-1).fields.handoff_owner, "Per");
  });
});

test("fixed menu replies stay available while general auto reply is paused; other continuity stays silent", async () => {
  await conversation(async ({ tap, send, replies, env }) => {
    await tap("mmd_action=rich_menu&menu=guest&button=1");
    assert.equal(replies.length, 1);
    env.LINE_AUTO_REPLY_ENABLED = "false";
    for (const _ of [1, 2]) {
      const result = await tap("mmd_action=rich_menu&menu=guest&button=1");
      assert.equal(result.status, 200);
      assert.equal(result.body.saved[0].replied, true);
      assert.equal(result.body.saved[0].reply_source, "rich_menu_navigation_v1");
    }
    for (const message of ["สวัสดีครับ", "Standard", "ขอรายละเอียดครับ"]) {
      const result = await send(textEvent(message));
      assert.equal(result.status, 200);
      assert.equal(result.body.saved[0].replied, false);
      assert.equal(result.body.saved[0].reply_source, "silent");
    }
    assert.equal(replies.length, 3);
    assert.equal(env.LINE_KENJI_MODEL_ENABLED, "false");
  });
});

test("SUPPORT continues renewal and Points without confirming truth or changing the payment contract", async () => {
  await conversation(async ({ tap, send, replies }) => {
    await tap("mmd_action=rich_menu&menu=public&button=5");
    for (const [text, route] of [["ต่ออายุ", "intent=renew&view=package"]]) {
      await send(textEvent(text));
      assert.match(replies.at(-1).messages[0].text, new RegExp(route));
    }
    await send(textEvent("ดูคะแนน"));
    assert.match(replies.at(-1).messages[0].text, /สถานะสมาชิก:.*\nPoints:.*\nวันหมดอายุสมาชิก:/);
    assert.doesNotMatch(replies.at(-1).messages[0].text, /https?:\/\//);
    const result = await send(textEvent("ส่งสลิปสมัคร Premium แล้ว"));
    assert.equal(result.body.saved[0].handoff_required, true);
    assert.match(replies.at(-1).messages[0].text, /ยังไม่ยืนยันการชำระเงิน/);
    assert.doesNotMatch(replies.map(r => r.messages[0].text).join("\n"), /ชำระเงินสำเร็จ|อนุมัติแล้ว|Kenji|เคนจิ|api\.openai/);
  });
});

test("unavailable Checkpts uses approved copy without campaigns or repeat verification", () => {
  const expected = "ตอนนี้เปอร์ยังดึงข้อมูลจากระบบมายืนยันให้ไม่ได้ครับ\n\nชื่อสมาชิก: ยังตรวจสอบไม่ได้\nประเภทสมาชิก: ยังตรวจสอบไม่ได้\nสถานะสมาชิก: ยังตรวจสอบไม่ได้\nPoints: ยังยืนยันยอดไม่ได้\nวันหมดอายุสมาชิก: ยังตรวจสอบไม่ได้\nการสมัคร/ต่ออายุ: ยังยืนยันผลไม่ได้\n\nผลนี้ยังไม่ได้หมายความว่าสมาชิกหมดอายุหรือ Points เป็นศูนย์นะครับ หากเคยส่ง Wish หรือยืนยัน LINE แล้ว ไม่ต้องทำซ้ำ ฝากข้อความไว้ในแชตนี้ให้เปอร์ตรวจต่อได้ครับ";
  for (const truth of [{}, { ok: false },
    { ok: true, authority: "unverified", identity_status: "resolved" },
    { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "unknown" }]) {
    for (const includeCta of [true, false]) {
      const reply = resolveCheckptsShortcut(truth, Date.parse("2026-10-30T08:00:00+07:00"), includeCta);
      assert.equal(reply.text, expected);
      assert.equal(reply.cta_appended, false);
      assert.equal(reply.truth_status, "unavailable");
    }
  }
});

test("checkpts selects membership CTAs by verified lifecycle and package tier", () => {
  const now = Date.parse("2026-10-28T12:00:00Z");
  const base = { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved", points: { status: "unavailable" } };
  const standard = resolveCheckptsShortcut({ ...base, membership: { level: "private_standard", label: "Standard", lifecycle: "active", expire_at: "2027-12-01" } }, now);
  assert.match(standard.text, /ต่ออายุล่วงหน้าได้ถึง 31 ต.ค. 2569/);
  assert.match(standard.text, /intent=renew&view=package/);
  assert.match(standard.text, /CARE BACK/);
  assert.match(standard.text, /Birthday Wish/);
  assert.match(standard.text, /promotion\/6-years-care-back/);

  const expired = resolveCheckptsShortcut({ ...base, membership: { level: "private_premium", label: "Premium", lifecycle: "expired" } }, now);
  assert.match(expired.text, /สถานะหมดอายุแล้ว/);
  assert.match(expired.text, /นับจากวันที่ Verify สำเร็จ/);

  const svip = resolveCheckptsShortcut({ ...base, membership: { level: "svip", label: "SVIP", lifecycle: "active" } }, now);
  assert.match(svip.text, /ดูแลเป็นรายบุคคล/);
  assert.doesNotMatch(svip.text, /ต่ออายุล่วงหน้าได้/);

  const inactive = resolveCheckptsShortcut({ ...base, membership: { level: "private_premium", label: "Premium", lifecycle: "inactive" } }, now);
  assert.match(inactive.text, /ยังแยกไม่ได้ว่า active หรือหมดอายุ/);
});

test("checkpts stops advertising the October pre-renewal CTA after the campaign cutoff", () => {
  const afterCutoff = resolveCheckptsShortcut({
    ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
    membership: { level: "standard", label: "Standard", lifecycle: "active", expire_at: "2027-12-01" },
    points: { status: "unavailable" },
  }, Date.parse("2026-11-01T00:00:00+07:00"));
  assert.doesNotMatch(afterCutoff.text, /ต่ออายุล่วงหน้าได้ถึง 31 ต.ค. 2569/);
  assert.match(afterCutoff.text, /promotion\/6-years-care-back/);
  assert.match(afterCutoff.text, /31 ธ.ค. 2569/);
});

test("checkpts keeps renewal open for Private members after October", () => {
  const ask = (level, lifecycle) => resolveCheckptsShortcut({ ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
    membership: { level, label: level, lifecycle, expire_at: "2027-12-01" }, points: { status: "unavailable" } }, Date.parse("2026-12-24T12:00:00+07:00")).text;
  for (const lifecycle of ["active", "expired"]) {
    assert.match(ask("private_premium", lifecycle), /intent=renew&view=package/);
    for (const level of ["private_premium", "public_member"]) assert.doesNotMatch(ask(level, lifecycle), /31 ต\.ค\.|ปิดแล้ว/);
  }
  assert.match(ask("private_premium", "expired"), /เกิน 90 วัน/);
  assert.doesNotMatch(ask("public_member", "active"), /intent=renew/);
});

test("Guest/Public SUPPORT offers My Status and protects private fields on unresolved accounts", async () => {
  for (const menu of ["guest", "public"]) await conversation(async ({ tap, send, replies, env }) => {
    env.LINE_AUTO_REPLY_ENABLED = "false";
    await tap(`mmd_action=rich_menu&menu=${menu}&button=5`);
    assert.match(replies.at(-1).messages[0].text, /MY STATUS/);
    const result = await send(textEvent(menu === "guest" ? "My Status" : "สถานะสมาชิก"));
    assert.equal(result.body.saved[0].reply_source, "deterministic");
    const reply = replies.at(-1).messages[0].text;
    if (menu === "guest") {
      assert.match(reply, /ฝากให้เปอร์ตรวจต่อ/);
      assert.doesNotMatch(reply, /ยืนยันบัญชี|https?:/);
    } else {
      assert.match(reply, /สถานะสมาชิก:.*\nวันหมดอายุ:/);
      assert.doesNotMatch(reply, /https?:/);
    }
    assert.doesNotMatch(reply, /Points:|ประวัติการใช้บริการ:|CARE BACK|promotion\/6-years-care-back|CTA:|intent=renew/);
    assert.doesNotMatch(replies.at(-1).messages[0].text, /\d[\d,]*\s*(?:Points|แต้ม)/);
  });
});

for (const menu of ["guest", "public", "private"]) {
  test(`${menu} SUPPORT leads to the canonical MY STATUS reply`, async () => {
    const level = menu === "private" ? "private_premium" : "public_member";
    let reads = 0;
    await conversation(async ({ tap, send, replies }) => {
      await tap(`mmd_action=rich_menu&menu=${menu}&button=5`);
      assert.match(replies.at(-1).messages[0].text, /พิมพ์ MY STATUS/);
      const before = replies.length;
      await send(textEvent("MY STATUS"));
      assert.equal(replies.length, before + 1);
      const text = replies.at(-1).messages[0].text;
      assert.match(text, /สถานะลูกค้า:.*(?:Premium|Member)/i);
      assert.match(text, /หมดอายุวันที่ 2027-01-01/);
      assert.equal(reads, 1);
    }, { MEMBER_PAGES_WORKER: { fetch: async request => {
      assert.equal((await request.json()).intent, "my_status");
      reads++;
      return Response.json({
        ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
        membership: { level, lifecycle: "active", expire_at: "2027-01-01" },
      });
    } } });
  });
}

test("no opt-in, different customer, expired window, disabled model-free lane and failed delivery cannot start menu chat", async () => {
  await conversation(async ({ tap, send, replies, matrices, set }) => {
    const initial = await send(textEvent("สมัครสมาชิก"));
    assert.notEqual(initial.body.saved[0].reply_source, "rich_menu_conversation_v1");
    set({ replyOk: false });
    await tap();
    assert.equal(matrices.size, 1); // The prior ordinary turn exists, but no delivered menu state.
    const failed = await send(textEvent("Standard"));
    assert.notEqual(failed.body.saved[0].reply_source, "rich_menu_conversation_v1");
    set({ replyOk: true });
    await tap();
    const other = await send({ ...textEvent("Standard"), source: { type: "user", userId: `U${"2".repeat(32)}` } });
    assert.notEqual(other.body.saved[0].reply_source, "rich_menu_conversation_v1");
    for (const row of matrices.values()) {
      const payload = JSON.parse(row.fields.payload_json);
      if (payload.rich_menu_v1) payload.rich_menu_v1.expires_at = "2000-01-01T00:00:00Z";
      row.fields.payload_json = JSON.stringify(payload);
    }
    const expired = await send(textEvent("Standard"));
    assert.notEqual(expired.body.saved[0].reply_source, "rich_menu_conversation_v1");
  });
  await conversation(async ({ tap, send, replies }) => {
    await tap(); const result = await send(textEvent("Standard"));
    assert.notEqual(result.body.saved[0].reply_source, "rich_menu_conversation_v1");
  }, { LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED: "false" });
});

test("owner takeover, failed owner lookup, kill switch, bad signature, redelivery and standby block follow-ups", async () => {
  for (const block of [{ takeover: true }, { controlsFail: true }, { matrixFail: true }, { kill: true }, { invalid: true }, { standby: true }, { redelivery: true }]) {
    await conversation(async ({ tap, send, replies, set }) => {
      await tap(); set(block);
      const event = { ...textEvent("Premium"), ...(block.standby ? { mode: "standby" } : {}), ...(block.redelivery ? { deliveryContext: { isRedelivery: true } } : {}) };
      const result = await send(event, !block.invalid);
      if (block.invalid) assert.equal(result.status, 401);
      else assert.notEqual(result.body.saved[0].reply_source, "rich_menu_conversation_v1");
      if (!block.matrixFail) assert.equal(replies.length, 1);
    });
  }
});

test("only bounded server-owned topics survive, and menu state contains no customer data", () => {
  const now = Date.now();
  const state = richMenuConversationStart({ menu: "private", button: 0 }, now);
  assert.deepEqual(Object.keys(state).sort(), ["expires_at", "topic"]);
  const continuity = { available: true, matrix: { payload_json: { rich_menu_v1: state } } };
  assert.equal(resolveRichMenuConversation(textEvent("Standard"), continuity, now).model_attempted, false);
  assert.equal(resolveRichMenuConversation(textEvent("Standard"), continuity, now + 30 * 60 * 1000), null);
  assert.equal(resolveRichMenuConversation(textEvent("x".repeat(601)), continuity, now), null);
  assert.equal(richMenuConversationStart({ menu: "unknown", button: 0 }), null);
});

for (const [lifecycle, expected] of [["active", "ใช้งานอยู่"], ["expiring_soon", "ใช้งานอยู่"],
  ["grace", "ช่วงผ่อนผัน"], ["expired", "หมดอายุแล้ว"], ["blocked", "ระงับการใช้งาน"],
  ["revoked", "ถูกยกเลิก"], ["unknown", "ยังไม่พบสิทธิ์"]]) {
  test(`Checkpts keeps the member type visible for ${lifecycle} and distinguishes verified zero`, () => {
    const reply = resolveCheckptsShortcut({ ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
      display_name: "Canonical\nFixture", membership: { level: "private_premium", label: "Premium", lifecycle, expire_at: "2027-01-01" },
      points: { status: "verified", active_points: 0 }, renewal: { status: "ready", amount_thb: 2500 },
    }, Date.now(), false);
    assert.match(reply.text, /ชื่อสมาชิก: Canonical Fixture/);
    assert.match(reply.text, /ประเภทสมาชิก: Premium/);
    assert.ok(reply.text.includes(expected));
    assert.match(reply.text, /Points: 0 Points/);
    assert.match(reply.text, /การสมัคร\/ต่ออายุ: ยังยืนยันผลไม่ได้/);
    assert.doesNotMatch(reply.text, /2500|สำเร็จแล้ว|https?:\/\//);
  });
}

test("Checkpts expiry follows canonical dates without inferring lifetime from an SVIP label", () => {
  for (const [expire_at, expected] of [["2027-01-01", "01/01/2027"], ["", "ยังไม่มีวันที่ยืนยันได้"], ["2027-02-31", "ยังไม่มีวันที่ยืนยันได้"]]) {
    const reply = resolveCheckptsShortcut({ ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
      membership: { level: "svip", label: "SVIP", lifecycle: "active", expire_at }, points: { status: "unavailable" },
    }, Date.now(), false);
    assert.ok(reply.text.includes(expected));
    assert.doesNotMatch(reply.text, /ไม่มีวันหมดอายุ|Points: 0/);
  }
});
