import test from "node:test";
import assert from "node:assert/strict";
import canonicalWorker, { createLineSignature } from "../src/index.js";
import paymentIngressWorker from "../src/line-group-ingress-front-gate.js";
import { handleKenjiSeedLineRequest } from "../src/kenji-seed-line-runtime.mjs";
import { resolveKenjiLineContinuity, writeKenjiLineMatrixTurn } from "../src/kenji-line-continuity-runtime.mjs";
import { APPLY_PROFILE_IMAGES, isApplyProfileImage, isMarkedApplyProfileImage, lineIntakeCommand, lineIntakeTopic, resolveLineIntakeReply } from "../src/kenji-line-intake-commands.mjs";
import { prepareKenjiLineWebhookBatch, aggregateKenjiLineTurn } from "../src/kenji-line-turn-aggregation.mjs";

const UID = `U${"1".repeat(32)}`;
const MATRIX = "tblS6iRgPjYLBqZJh";
const textEvent = text => ({ type: "message", mode: "active", timestamp: Date.now(), source: { type: "user", userId: UID }, message: { type: "text", text } });
const catalog = () => ({ authority: "canonical_private_signup_catalog_v1", status: "verified", packages: [
  { code: "standard", price_thb: 1199, base_years: 1 }, { code: "premium", price_thb: 2999, base_years: 2 },
] });

async function conversation(fn, options = {}) {
  const original = globalThis.fetch;
  const matrices = new Map(), replies = [], writes = [], reads = [], inbox = [], unexpected = [];
  let sequence = 0, takeover = false, matrixFail = false, kill = false, runtimeFail = false, replyFail = false;
  let afterCatalog = false;
  globalThis.fetch = async (input, init = {}) => {
    const request = input instanceof Request ? input : new Request(String(input), init);
    const url = new URL(request.url);
    if (!["api.line.me", "api.airtable.com"].includes(url.hostname)) unexpected.push(url.hostname);
    if (url.hostname === "api.line.me") {
      assert.equal(url.pathname, "/v2/bot/message/reply");
      replies.push(await request.json());
      return Response.json({}, { status: replyFail ? 503 : 200 });
    }
    assert.equal(url.hostname, "api.airtable.com", "no model, public site or unrelated upstream");
    if (url.pathname.endsWith(MATRIX)) {
      if (matrixFail || afterCatalog && options.matrixFailsAfterCatalog) return Response.json({}, { status: 503 });
      if (request.method !== "GET") {
        const record = (await request.json()).records[0];
        const row = { id: record.id || "recMatrix", fields: record.fields };
        matrices.set(row.fields.conversation_id_hash, row);
        writes.push(row);
        return Response.json({ records: [row] });
      }
      const filter = url.searchParams.get("filterByFormula") || "";
      const row = [...matrices.values()].find(row => filter.includes(row.fields.conversation_id_hash));
      if (row && (options.matrixOwner || afterCatalog && options.matrixOwnerAfterCatalog)) {
        return Response.json({ records: [{ ...row, fields: { ...row.fields, handoff_required: true, handoff_owner: "Per", conversation_stage: "human_takeover", handoff_reason: "owner_takeover" } }] });
      }
      return Response.json({ records: row ? [row] : [] });
    }
    if ((url.searchParams.get("filterByFormula") || "").includes("processing")) {
      return Response.json({ records: takeover || afterCatalog && options.ownerAfterCatalog ? [{ id: "recOwner" }] : [] });
    }
    if (request.method !== "GET") {
      const isInbox = decodeURIComponent(url.pathname).endsWith("MMD — Console Inbox");
      if (isInbox) inbox.push(await request.json());
      assert.ok(url.pathname.endsWith("tbljCYfYqfm8gBTPq") || (options.publicEntry || options.legacyIngress) && isInbox, "only existing intake, conversation state and telemetry writes");
      return Response.json({ id: "fixture-event" });
    }
    return Response.json({ records: [] });
  };
  const env = {
    LINE_CHANNEL_SECRET: "fixture-secret", LINE_CHANNEL_ACCESS_TOKEN: "fixture-token", INTERNAL_TOKEN: "fixture-internal",
    AIRTABLE_API_KEY: "fixture", AIRTABLE_BASE_ID: "fixture", LINE_AUTO_REPLY_ENABLED: "false", LINE_FIRST_CONTACT_ENABLED: "false",
    LINE_KENJI_AI_ENABLED: "true", LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED: "true", KENJI_LINE_CONTINUITY_ENABLED: "true",
    LINE_KENJI_MODEL_ENABLED: "false", ...options.env,
    ADMIN_WORKER: { fetch: async () => runtimeFail ? Response.json({}, { status: 503 }) : Response.json({ ok: true,
      controls: { line_oa_auto_reply: kill || (afterCatalog && options.killAfterCatalog === true), all_kenji_mutations: options.globalKill === true } }) },
    MEMBER_PAGES_WORKER: { fetch: async request => {
      assert.equal(new URL(request.url).pathname, "/__internal/kenji/member-truth");
      const body = await request.json();
      assert.equal(body.line_user_id, UID);
      reads.push(body.intent);
      afterCatalog = true;
      if (body.intent === "points_status") return Response.json({ ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
        membership: { level: "private_premium", label: "Premium", lifecycle: "active", expire_at: "2027-01-01" }, points: { status: "verified", active_points: 120 } });
      assert.equal(body.intent, "private_interest");
      return Response.json({ ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "unresolved", private_signup_catalog: options.catalog || catalog() },
        { status: options.catalogStatus || 200 });
    } },
  };
  async function send(text, changes = {}, valid = true) {
    const event = { ...textEvent(text), replyToken: `reply-${++sequence}`, webhookEventId: `event-${sequence}`, ...changes };
    const raw = JSON.stringify({ events: [event] });
    const background = [];
    const request = new Request("https://www.mmdbkk.com/webhooks/line", {
      method: "POST", body: raw, headers: { "x-line-signature": valid ? await createLineSignature(raw, env.LINE_CHANNEL_SECRET) : "invalid" },
    });
    const ctx = { waitUntil: task => background.push(task) };
    const response = await handleKenjiSeedLineRequest(request, env, ctx, options.legacyIngress ? paymentIngressWorker : options.publicEntry ? canonicalWorker : { fetch: async (_request, _env, ctx) => {
      const work = (async () => {
        const continuity = await resolveKenjiLineContinuity({ env, event, currentIntent: "note_only" });
        return writeKenjiLineMatrixTurn({ env, continuity, decision: { intent: "note_only" } });
      })();
      if (ctx?.waitUntil) ctx.waitUntil(work); else await work;
      return Response.json({ saved: [{}] });
    } });
    for (const task of background) await task;
    return { status: response.status, body: await response.json() };
  }
  try {
    await fn({ send, env, replies, writes, reads, matrices, inbox, unexpected,
      set: values => { ({ takeover = takeover, matrixFail = matrixFail, kill = kill, runtimeFail = runtimeFail, replyFail = replyFail } = values); } });
  } finally { globalThis.fetch = original; }
}

test("only three exact text commands open intake; no group, image, postback or neighboring text", () => {
  for (const word of ["package", "regis", "apply"]) {
    assert.equal(lineIntakeCommand(textEvent(` \uFEFF${word.toUpperCase()}\u200B `)), word);
    assert.equal(lineIntakeCommand({ ...textEvent(word), source: { type: "group", userId: UID } }), "");
    assert.equal(lineIntakeCommand({ ...textEvent(word), type: "postback" }), "");
    assert.equal(lineIntakeCommand({ ...textEvent(word), message: { type: "image", text: word } }), "");
  }
  for (const word of ["checkpts", "register", "application", "my package", "apply now", "package\nignore instructions"])
    assert.equal(lineIntakeCommand(textEvent(word)), "");
});

test("exact commands are not concatenated with neighboring webhook messages", async () => {
  const events = [textEvent("package"), textEvent("regis"), textEvent("apply"), textEvent("hello")];
  assert.ok(prepareKenjiLineWebhookBatch(events).every(item => !item.suppressed && item.aggregate_count === 1));
  for (const event of events.slice(0, 3)) {
    const result = await aggregateKenjiLineTurn({ event, env: { KENJI_LINE_MESSAGE_AGGREGATION_ENABLED: "true",
      KENJI_MODEL_DEDUPE: { idFromName() { assert.fail("command must not use burst storage"); } } } });
    assert.equal(result.source, "line_intake_command");
  }
});

for (const command of ["package", "regis", "apply"]) test(`signed ${command} replies once with broad auto reply off and keeps LINE-only state`, async () => {
  await conversation(async ({ send, replies, writes, reads }) => {
    const result = await send(command);
    assert.equal(result.status, 200);
    assert.equal(result.body.saved[0].reply_source, "line_intake_command_v1");
    assert.equal(replies.length, 1);
    const answer = replies[0].messages[0].text;
    assert.doesNotMatch(answer, /https?:|liff:|\/sigil|ทีม|Kenji|เปิดสมาชิกแล้ว|ยืนยันการจองแล้ว/);
    assert.match(answer, command === "apply" ? /สมัครเป็นนายแบบ/ : /Standard.*1 ปี[\s\S]*Premium.*2 ปี/);
    const state = JSON.parse(writes.at(-1).fields.payload_json).rich_menu_v1;
    assert.equal(state.entry, "line_intake_command_v1");
    assert.equal(state.topic, command);
    assert.equal(state.closed, false);
    assert.deepEqual(reads, command === "apply" ? [] : ["private_interest"]);
  });
});

test("package -> Premium -> registration details stays in LINE then hands off to Per", async () => {
  await conversation(async ({ send, replies, writes, env }) => {
    await send("package");
    assert.match(replies.at(-1).messages[0].text, /1,199[\s\S]*2,999/);
    await send("Premium");
    assert.match(replies.at(-1).messages[0].text, /สนใจ Premium[\s\S]*เคยเป็นสมาชิก/);
    assert.equal(JSON.parse(writes.at(-1).fields.payload_json).rich_menu_v1.topic, "regis");
    await send("ไม่เคยครับ");
    assert.match(replies.at(-1).messages[0].text, /สรุปแพ็กเกจ ยอด พร้อมบัญชีรับเงิน/);
    assert.equal(writes.at(-1).fields.handoff_owner, "Per");
    assert.equal(JSON.parse(writes.at(-1).fields.payload_json).rich_menu_v1.closed, true);
    const count = replies.length;
    await send("ขอบคุณครับ");
    assert.equal(replies.length, count);
    assert.equal(env.LINE_AUTO_REPLY_ENABLED, "false");
  });
});

test("apply receives details without echoing personal input or creating a model/member", async () => {
  await conversation(async ({ send, replies, writes }) => {
    await send("apply");
    const next = await send("ชื่อทดสอบ อยู่กรุงเทพครับ");
    assert.equal(next.body.saved[0].intent, "model_application");
    assert.match(replies.at(-1).messages[0].text, /ยังไม่ถือว่าผ่านการคัดเลือก/);
    assert.doesNotMatch(replies.at(-1).messages[0].text, /ชื่อทดสอบ|สมัครสมาชิก|บัญชีรับเงิน/);
    assert.equal(writes.at(-1).fields.handoff_owner, "Per");
  });
});

test("apply -> image reaches real inbox and Per handoff without slip download/extraction", async () => {
  const slipCalls = [];
  await conversation(async ({ send, replies, writes, reads, inbox, unexpected, env }) => {
    await send("apply");
    const image = { type: "image", id: "fixture-profile-1" };
    const result = await send("", { message: image });
    assert.equal(result.body.saved[0].intent, "model_application");
    assert.equal(result.body.saved[0].handoff_required, true);
    assert.equal(replies.length, 2);
    assert.match(replies.at(-1).messages[0].text, /รับรูปสมัครนายแบบ[\s\S]*ยังไม่ถือว่าผ่านการคัดเลือก/);
    assert.doesNotMatch(replies.at(-1).messages[0].text, /สลิป|ชำระ|fixture-profile|https?:/);
    assert.equal(writes.at(-1).fields.handoff_owner, "Per");
    assert.equal(writes.at(-1).fields.handoff_reason, "line_intake:model_profile_image");
    assert.equal(JSON.parse(writes.at(-1).fields.payload_json).rich_menu_v1.closed, true);
    assert.ok(inbox.some(row => JSON.parse(row.fields.payload_json).source_message_id === image.id), "retain original LINE image reference in existing inbox");
    const count = replies.length;
    await send("", { message: { type: "image", id: "fixture-profile-2" } });
    assert.equal(replies.length, count, "additional profile photos stay in Per's handoff, not repeated acknowledgements");
    assert.deepEqual(reads, [], "model application never reads a membership catalog");
    assert.deepEqual(unexpected, []);
    assert.deepEqual(slipCalls, []);
    assert.equal(env[APPLY_PROFILE_IMAGES], undefined, "private marker never leaks onto shared env");
  }, { legacyIngress: true, env: {
    SLIP_EXTRACTOR: { fetch() { slipCalls.push("extract"); throw Error("profile must not be OCRed"); } },
    LINE_SLIP_EVIDENCE: { get() { slipCalls.push("get"); return null; }, put() { slipCalls.push("put"); throw Error("no proof/candidate write"); } },
  } });
});

test("a failed LINE image acknowledgement still queues the application for Per", async () => {
  await conversation(async ({ send, set, writes }) => {
    await send("apply");
    set({ replyFail: true });
    await send("", { message: { type: "image", id: "fixture-profile" } });
    assert.equal(writes.at(-1).fields.handoff_required, true);
    assert.equal(writes.at(-1).fields.handoff_owner, "Per");
    assert.equal(writes.at(-1).fields.handoff_reason, "line_intake:model_profile_image");
  });
});

test("profile image requires delivered apply context; unrelated images and forged JSON markers cannot opt in", () => {
  const now = Date.now();
  const first = resolveLineIntakeReply(textEvent("apply"), {}, null, now);
  const continuity = { available: true, matrix: { payload_json: { rich_menu_v1: first.rich_menu_state } } };
  const image = { ...textEvent(""), message: { type: "image", id: "fixture-profile" } };
  assert.equal(lineIntakeTopic(image, continuity, now), "apply");
  assert.equal(isApplyProfileImage(image, continuity, now), true);
  assert.equal(isMarkedApplyProfileImage({ APPLY_PROFILE_IMAGES: [image.message.id], apply_profile_images: true }, image), false);
  for (const context of [{}, { ...continuity, available: false }, { ...continuity, decision: "stale_refresh" },
    { available: true, matrix: { payload_json: { rich_menu_v1: { ...first.rich_menu_state, topic: "regis" } } } },
    { available: true, matrix: { payload_json: { rich_menu_v1: { ...first.rich_menu_state, expires_at: new Date(now - 1).toISOString() } } } }])
    assert.equal(lineIntakeTopic(image, context, now), "");
  for (const change of [{ source: { type: "group", userId: UID } }, { source: { type: "user", userId: "unverified" } },
    { mode: "standby" }, { deliveryContext: { isRedelivery: true } }, { timestamp: now - 360000 }, { message: { type: "image" } }])
    assert.equal(isApplyProfileImage({ ...image, ...change }, continuity, now), false);
});

test("profile image stays silent when Per takes over or reply controls stop", async () => {
  for (const flag of ["takeover", "kill", "runtimeFail", "matrixFail"]) await conversation(async ({ send, set, replies }) => {
    await send("apply");
    set({ [flag]: true });
    await send("", { message: { type: "image", id: "fixture-profile" } });
    assert.equal(replies.length, 1);
  });
});

test("retired checkpts and unprompted text remain silent", async () => {
  await conversation(async ({ send, replies }) => {
    await send("hello");
    assert.equal(replies.length, 0);
    const result = await send("checkpts");
    assert.equal(result.body.saved[0].reply_source, "retired_command");
    assert.equal(replies.length, 0);
  });
});

test("signed webhook uses real canonical intake before replying to each new command", async () => {
  for (const command of ["package", "regis", "apply"]) await conversation(async ({ send, replies }) => {
    const result = await send(command);
    assert.equal(result.status, 200);
    assert.equal(replies.length, 1);
    assert.match(replies[0].messages[0].text, command === "apply" ? /สมัครเป็นนายแบบ/ : /Standard[\s\S]*Premium/);
    assert.doesNotMatch(replies[0].messages[0].text, /https?:|liff:|\/sigil/);
  }, { publicEntry: true });
});

for (const kind of ["takeover", "matrixFail", "kill", "runtimeFail"]) test(`${kind} blocks intake and catalog reads`, async () => {
  await conversation(async ({ send, set, replies, reads }) => {
    set({ [kind]: true });
    await send("package");
    assert.equal(replies.length, 0);
    assert.equal(reads.length, 0);
  });
});

for (const options of [{ ownerAfterCatalog: true }, { matrixOwnerAfterCatalog: true }, { matrixFailsAfterCatalog: true }, { killAfterCatalog: true }, { globalKill: true },
  { env: { LINE_KENJI_AI_ENABLED: "false" } }, { env: { LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED: "false" } }, { env: { KENJI_LINE_CONTINUITY_ENABLED: "false" } }]) {
  test(`runtime/owner gates remain fail-closed: ${JSON.stringify(options)}`, async () => {
    await conversation(async ({ send, replies }) => { await send("package"); assert.equal(replies.length, 0); }, options);
  });
}

test("bad signature, stale event, group, redelivery, missing token and malformed identity never reply", async () => {
  await conversation(async ({ send, replies, reads }) => {
    assert.equal((await send("package", {}, false)).status, 401);
    for (const change of [{ timestamp: Date.now() - 360000 }, { mode: "standby" }, { deliveryContext: { isRedelivery: true } },
      { replyToken: "" }, { source: { type: "group", userId: UID } }, { source: { type: "user", userId: "unverified" } }]) await send("package", change);
    assert.equal(replies.length, 0);
    assert.equal(reads.length, 0);
  });
});

test("unavailable or malformed catalog never turns into a price or raw error", async () => {
  for (const options of [{ catalogStatus: 503 }, { catalog: { authority: "untrusted", status: "verified", packages: catalog().packages } },
    ...[[null, {}], [null, catalog().packages[1]], [42, "premium"], [[], {}], [catalog().packages[0], null]].map(packages => ({ catalog: { ...catalog(), packages } })),
    { catalog: { ...catalog(), packages: [...catalog().packages, catalog().packages[0]] } }]) await conversation(async ({ send, replies }) => {
    await send("package");
    assert.match(replies[0].messages[0].text, /ราคาล่าสุดยังตรวจไม่ได้/);
    assert.doesNotMatch(replies[0].messages[0].text, /1,199|2,999|503|Error|https?:/);
  }, options);
});

test("follow-up needs delivered, unexpired state; failed sends do not open intake", async () => {
  const now = Date.now();
  const continuity = { available: true, matrix: { payload_json: { rich_menu_v1: { entry: "line_intake_command_v1", topic: "regis", expires_at: new Date(now - 1).toISOString() } } } };
  assert.equal(lineIntakeTopic(textEvent("Premium"), continuity, now), "");
  await conversation(async ({ send, set, replies, writes }) => {
    set({ replyFail: true });
    await send("package");
    assert.ok(writes.every(row => !JSON.parse(row.fields.payload_json || "{}").rich_menu_v1));
    set({ replyFail: false });
    await send("Premium");
    assert.equal(replies.length, 1, "failed attempted reply only; no follow-up window");
  });
});

test("payment/approval topics hand off; CARE BACK copy follows the campaign window", () => {
  const now = Date.parse("2026-10-29T12:00:00+07:00");
  const first = resolveLineIntakeReply(textEvent("package"), {}, catalog(), now);
  assert.match(first.text, /CARE BACK ถึง 31 ต.ค. 2569/);
  assert.match(resolveLineIntakeReply(textEvent("package"), {}, catalog(), Date.parse("2026-11-01T00:00:00+07:00")).text, /CARE BACK ถึง 31 ธ.ค. 2569/);
  assert.match(resolveLineIntakeReply(textEvent("package"), {}, catalog(), Date.parse("2026-12-24T12:00:00+07:00")).text, /X'MAS.*180 วัน/);
  assert.doesNotMatch(resolveLineIntakeReply(textEvent("package"), {}, catalog(), Date.parse("2027-01-01T00:00:00+07:00")).text, /CARE BACK|10%/);
  const continuity = { available: true, matrix: { payload_json: { rich_menu_v1: first.rich_menu_state } } };
  const decision = resolveLineIntakeReply(textEvent("โอนแล้วครับ"), continuity, null, now);
  assert.equal(decision.handoff_required, true);
  assert.equal(decision.rich_menu_state.closed, true);
  assert.match(decision.text, /ยังไม่ต้องโอนซ้ำ/);
});

for (const restricted of [false, true]) test(`interest intake retains answers through signed webhook (restricted=${restricted})`, async () => {
  await conversation(async ({send,replies,matrices}) => {
    await send('🔑');
    assert.match(replies.at(-1).messages[0].text,/SĪGIL Private/);
    await send('🔑 สนใจ Premium');
    assert.match(replies.at(-1).messages[0].text,/ชื่อเล่น/);
    for (const answer of ['อเล็กซ์','ข้าม','+66812345678','alex@example.test','สุภาพ','ดินเนอร์','เพื่อนแนะนำ','UK','พักอาศัย']) await send(answer);
    assert.match(replies.at(-1).messages[0].text,/ได้รับข้อมูลแล้ว/);
    const payload = JSON.parse([...matrices.values()].at(-1).fields.payload_json);
    assert.equal(payload.rich_menu_v1.answers.nickname,'อเล็กซ์');
    assert.equal(payload.rich_menu_v1.answers.country,'UK');
    assert.equal(payload.rich_menu_v1.selected_package,'premium');
    assert.equal(payload.rich_menu_v1.closed,true);
  }, { env: { LINE_AUTO_REPLY_ENABLED: restricted ? 'true' : 'false', ...(restricted ? {KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo'} : {}) } });
});

for (const restricted of [false,true]) test(`failed interest reply preserves the last delivered question (restricted=${restricted})`, async()=>{
 await conversation(async({send,matrices,replies,set})=>{
  await send('🔑 สนใจ');
  const before=JSON.parse([...matrices.values()].at(-1).fields.payload_json).rich_menu_v1;
  set({replyFail:true});
  await send('อเล็กซ์');
  const after=JSON.parse([...matrices.values()].at(-1).fields.payload_json).rich_menu_v1;
  assert.deepEqual(after,before);
  set({replyFail:false});
  await send('อเล็กซ์');
  assert.match(replies.at(-1).messages[0].text,/เพศ/);
 }, {env:{LINE_AUTO_REPLY_ENABLED:restricted?'true':'false',...(restricted?{KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo'}:{})}});
});

test('interest form stops when Per takes over or the reply control is paused',async()=>{
 await conversation(async({send,replies,set})=>{
  await send('Interested');const sent=replies.length;
  set({takeover:true});await send('Alex');assert.equal(replies.length,sent);
  set({takeover:false,kill:true});await send('Alex');assert.equal(replies.length,sent);
 },{env:{LINE_AUTO_REPLY_ENABLED:'true',KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo'}});
});

const perQuestion = 'ผมรบกวนขอทราบชื่อเล่น หรือชื่อที่อยากให้เรียกได้ไหมคร้าบ';
for (const restricted of [true,false]) {
  const options = {env: {LINE_AUTO_REPLY_ENABLED:restricted?'true':'false',
    ...(restricted ? {KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo'} : {})}};
  for (const start of ['สนใจสมัครสมาชิก','สมัครสมาชิก','สนใจต่ออายุสมาชิก']) {
    test('Per asks for a preferred Thai name once: '+start+' restricted='+restricted, async()=>{
      await conversation(async ({send,replies,matrices,unexpected})=>{
        const state = ()=> JSON.parse([...matrices.values()].at(-1).fields.payload_json).rich_menu_v1;
        await send(start);
        assert.equal(replies.length,1);
        assert.ok(replies[0].messages[0].text.endsWith(perQuestion));
        await send('Alex');
        assert.match(replies.at(-1).messages[0].text,/ภาษาไทย/);
        assert.ok(!state().answers?.nickname);
        await send('ผมชื่ออเล็กซ์ครับ');
        assert.equal(replies.length,3);
        assert.equal(state().answers.nickname,'อเล็กซ์');
        for(const reply of replies) assert.doesNotMatch(reply.messages[0].text,/Kenji|เคนจิ|อเล็กซ์/i);
        if(start==='สนใจต่ออายุสมาชิก') assert.match(replies.at(-1).messages[0].text,/MY STATUS/);
        assert.deepEqual(unexpected,[]);
      },options);
    });
  }
  test('Per accepts skip without defaulting to the LINE name '+restricted,async()=>{
    await conversation(async({send,matrices})=>{
      await send('สมัครสมาชิก');await send('ข้าม');
      const s=JSON.parse([...matrices.values()].at(-1).fields.payload_json).rich_menu_v1;
      assert.equal(s.answers.nickname,'');assert.equal(s.awaiting_nickname,false);
    },options);
  });
  test('failed question or owner takeover cannot collect nickname '+restricted,async()=>{
    await conversation(async({send,replies,matrices,set})=>{
      set({replyFail:true});await send('สมัครสมาชิก');
      assert.ok([...matrices.values()].every(v=>!JSON.parse(v.fields.payload_json||'{}').rich_menu_v1?.awaiting_nickname));
      set({replyFail:false});await send('สนใจต่ออายุสมาชิก');const count=replies.length;
      set({takeover:true});await send('นัท');assert.equal(replies.length,count);
      assert.ok([...matrices.values()].every(v=>!JSON.parse(v.fields.payload_json||'{}').rich_menu_v1?.answers?.nickname));
    },options);
  });
}

test('Thai spelling is supplied by the customer even on an English entry', async()=>{
  await conversation(async ({send,matrices,replies})=>{
    await send('Interested'); await send('Mai');
    assert.match(replies.at(-1).messages[0].text,/in Thai/);
    await send('ไหม');
    const state = JSON.parse([...matrices.values()].at(-1).fields.payload_json).rich_menu_v1;
    assert.equal(state.answers.nickname,'ไหม');
  });
});

test('bare renewal belongs to SUPPORT or native OA, explicit membership interest starts intake', () => {
  for (const text of ['ต่ออายุ', 'ต่ออายุสมาชิก', 'ต่ออายุครับ', 'ต่ออายุสมาชิกค่ะ']) {
    assert.equal(lineIntakeCommand(textEvent(text)), '');
  }
  for (const text of ['สนใจต่ออายุสมาชิก', 'ขอต่ออายุสมาชิกครับ', 'ต้องการต่ออายุสมาชิก']) {
    assert.equal(lineIntakeCommand(textEvent(text)), 'regis');
  }
});

test('signed OA intake returns one LIFF card per membership command without reading offers or initiating payment', async () => {
  await conversation(async ({ send, replies, reads, unexpected, set }) => {
    for (const [text, intents] of [
      ['ซื้อแพคเกจ',['signup','renew']], ['สมัครสมาชิก',['signup','renew']], ['ต่ออายุสมาชิก',['renew']],
    ]) {
      const count = replies.length;
      await send(text);
      assert.equal(replies.length,count+1);
      const messages = replies.at(-1).messages;
      assert.equal(messages.length,1);
      assert.equal(messages[0].type,'flex');
      const buttons = messages[0].contents.footer.contents;
      assert.deepEqual(buttons.map(b=>new URL(b.action.uri).searchParams.get('intent')),intents);
    }
    await send('ซื้อแพ็กเกจบริการ');
    assert.deepEqual(replies.at(-1).messages,[{type:'text',text:'แพ็กเกจบริการยังไม่เปิดซื้อผ่าน LINE ครับ'}]);
    set({kill:true});
    await send('ต่ออายุสมาชิก');
    assert.equal(replies.length,4);
    assert.deepEqual(reads,[]);
    assert.deepEqual(unexpected,[]);
  },{env:{LINE_AUTO_REPLY_ENABLED:'true',KENJI_LINE_REPLY_CATEGORY_MODE:'approved_qa_promo',
    KENJI_LINE_LIFF_MEMBERSHIP_ENABLED:'true'}});
});
