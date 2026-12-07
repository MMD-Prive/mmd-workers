import test from "node:test";
import assert from "node:assert/strict";
import { createLineSignature, inferLineIntent } from "../src/index.js";
import { handleKenjiSeedLineRequest } from "../src/kenji-seed-line-runtime.mjs";
import { CAPABILITIES, resolveMemberEntitlements } from "../../auth-worker/src/member-entitlement-resolver.js";
import { classifyMmdUsers, getMmdRichMenuActionMap, getMmdRichMenuDestinationMap } from "../src/mmd-rich-menu-scheduled-runtime.mjs";

async function run(data, { category = false, kill = false, globalKill = false, takeover = false, auto = true, deterministic = false, firstContact = false, mode = "active", redelivery = false, intake = true, signatureValid = true, message = "", matrixState = null, rightsCommand = false, memberTruth = null, memberTruthByIntent = null } = {}) {
  const replies = [], reads = [], memberTruthCalls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (input, init = {}) => {
    const url = String(input);
    if (url === "https://api.line.me/v2/bot/message/reply") { replies.push(JSON.parse(init.body)); return Response.json({}); }
    reads.push(url);
    if (url.includes("filterByFormula") && url.includes("processing")) return Response.json({ records: takeover ? [{ id: "owner", fields: { status: "processing" } }] : [] });
    if (matrixState && url.includes("tblS6iRgPjYLBqZJh") && init.method !== "POST")
      return Response.json({ records: [{ id: "matrix", fields: { payload_json: JSON.stringify({ rich_menu_v1: matrixState }), matrix_status: "active", state_expires_at: matrixState.expires_at } }] });
    if (init.method === "POST") return Response.json({ id: "test-event" });
    return Response.json({ records: [] });
  };
  try {
    const event = { type: message ? "message" : "postback", mode, ...(rightsCommand || category ? { timestamp: Date.now() } : {}), deliveryContext: { isRedelivery: redelivery },
      source: { type: "user", userId: `U${"1".repeat(32)}` }, replyToken: "test-reply", webhookEventId: "test-tap",
      ...(message ? { message: { type: "text", text: message } } : { postback: { data } }) };
    const raw = JSON.stringify({ events: [event] });
    const signature = signatureValid ? await createLineSignature(raw, "test-secret") : "invalid";
    const response = await handleKenjiSeedLineRequest(new Request("https://www.mmdbkk.com/webhooks/line", {
      method: "POST", headers: { "x-line-signature": signature }, body: raw,
    }), {
      KENJI_LINE_REPLY_CATEGORY_MODE: category ? "approved_qa_promo" : "",
      LINE_CHANNEL_SECRET: "test-secret", LINE_CHANNEL_ACCESS_TOKEN: "test-token",
      LINE_AUTO_REPLY_ENABLED: String(auto), LINE_KENJI_AI_ENABLED: "true", LINE_FIRST_CONTACT_ENABLED: String(firstContact),
      LINE_KENJI_DETERMINISTIC_CONVERSATION_ENABLED: String(deterministic),
      KENJI_LINE_RIGHTS_CHECK_MODE: rightsCommand ? "command" : "off",
      KENJI_LINE_RIGHTS_COMMAND_ENABLED: String(rightsCommand),
      KENJI_LINE_CONTINUITY_ENABLED: "true", AIRTABLE_API_KEY: "test", AIRTABLE_BASE_ID: "test",
      INTERNAL_TOKEN: "test",
      ADMIN_WORKER: { fetch: async () => Response.json({ ok: true, controls: { line_oa_auto_reply: kill, all_kenji_mutations: globalKill } }) },
      MEMBER_PAGES_WORKER: { fetch: async request => {
        const intent = (await request.json()).intent;
        memberTruthCalls.push(intent);
        const override = memberTruthByIntent?.[intent];
        return Response.json(override?.body || memberTruth || { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
          membership: { level: "private_premium", lifecycle: "active", private_visibility_envelope: "premium" } },
        { status: override?.httpStatus || 200 });
      } },
    }, null, { fetch: async () => Response.json({ ok: true, saved: intake ? [{ campaign_event: false }] : [] }) });
    return { status: response.status, body: await response.json(), replies, reads, memberTruthCalls };
  } finally { globalThis.fetch = original; }
}

test("signed navigation taps send exactly one topic reply without knowledge or appended CTA", async () => {
  const destinations = getMmdRichMenuDestinationMap();
  for (const [menu, actions] of Object.entries(getMmdRichMenuActionMap())) {
    for (const [index, action] of actions.entries()) {
      if (action.type === "uri") {
        assert.equal(menu, "private");
        assert.equal(index, 0);
        assert.equal(action.uri, "https://www.mmdbkk.com/concierge/kenji?source=line&entry_route=rich_menu_private_kenji");
        continue;
      }

      const result = await run(action.data, { auto: true });
      assert.equal(result.status, 200);
      assert.equal(result.replies.length, 1);
      if (destinations[menu][index].type === "uri") assert.ok(result.replies[0].messages[0].text.endsWith(destinations[menu][index].uri));
      else assert.match(result.replies[0].messages[0].text, menu === "guest" ? /เปอร์|My Status/ : menu === "public" ? /เปอร์|My Status/ : /Kenji ดูแลสมาชิก Privé บนเว็บ/);
      assert.equal(result.body.saved[0].reply_source, "rich_menu_navigation_v1");
      assert.equal(result.body.saved[0].cta_appended, false);
      assert.equal(result.body.saved[0].continuity_topic, "");
      assert.ok(result.reads.every(url => /tbljCYfYqfm8gBTPq|processing|tblS6iRgPjYLBqZJh|tblVv58TCbwh5j1fS|conversation_id/.test(decodeURIComponent(url))));
    }
  }
});

test("menu commands respect auto reply pause, LINE/global stop, owner takeover, signature, intake, standby and redelivery", async () => {
  const data = getMmdRichMenuActionMap().guest[1].data;
  for (const options of [{ globalKill: true }, { takeover: true }, { takeover: true, auto: false }, { mode: "standby" }, { redelivery: true }, { intake: false }, { signatureValid: false }])
    assert.equal((await run(data, options)).replies.length, 0);
  for (const options of [{ auto: false }, { auto: false, firstContact: true }, { kill: true }]) {
    const result = await run(data, options);
    assert.equal(result.replies.length, 0);
    assert.equal(result.body.saved[0].reply_source, "silent");
  }
});

test("pause silences every installed navigation postback including support without changing mappings", async () => {
  for (const actions of Object.values(getMmdRichMenuActionMap())) {
    for (const action of actions) {
      if (action.type === "uri") continue;
      const result = await run(action.data, { auto: false });
      assert.equal(result.status, 200);
      assert.equal(result.replies.length, 0);
      assert.equal(result.body.saved[0].replied, false);
    }
  }
});

test("all Rich Menu buttons get fixed replies while only Guest/Public SUPPORT opens bounded Per AI", async () => {
  const map = getMmdRichMenuActionMap();
  for (const menu of ["guest", "public"]) {
    const support = await run(map[menu][5].data, { auto: false, deterministic: true });
    assert.equal(support.replies.length, 1);
    assert.equal(support.body.saved[0].reply_source, "rich_menu_navigation_v1");
    assert.match(support.replies[0].messages[0].text, menu === "guest" ? /เปอร์|My Status/ : /เปอร์|My Status/);
    for (const options of [{ kill: true }, { globalKill: true }, { takeover: true }, { mode: "standby" }, { redelivery: true }])
      assert.equal((await run(map[menu][5].data, { auto: false, deterministic: true, ...options })).replies.length, 0);
    const navigation = await run(map[menu][1].data, { auto: false, deterministic: true });
    assert.equal(navigation.replies.length, 1);
    assert.equal(navigation.body.saved[0].reply_source, "rich_menu_navigation_v1");
  }
  const privateSupport = await run(map.private[5].data, { auto: false, deterministic: true });
  assert.equal(privateSupport.replies.length, 1);
  assert.equal(privateSupport.body.saved[0].reply_source, "rich_menu_navigation_v1");
  assert.match(privateSupport.replies[0].messages[0].text, /Kenji ดูแลสมาชิก Privé บนเว็บ/);
});

test("Per AI handles a bounded SUPPORT follow-up and never exposes an unverified Points number", async () => {
  const expires_at = new Date(Date.now() + 10 * 60_000).toISOString();
  const state = { topic: "support", entry: "per_support_button", expires_at };
  const result = await run("", { message: "เช็ก Points", matrixState: state, auto: false, deterministic: true });
  assert.equal(result.replies.length, 1);
  assert.equal(result.body.saved[0].reply_source, "rich_menu_conversation_v1");
  assert.match(result.replies[0].messages[0].text, /สถานะสมาชิก:.*\nPoints:.*\nวันหมดอายุ:/);
  assert.doesNotMatch(result.replies[0].messages[0].text, /https?:\/\//);
  assert.doesNotMatch(result.replies[0].messages[0].text, /\d[\d,]*\s*(?:Points|แต้ม)/);
  for (const other of [{ topic: "support", expires_at }, { topic: "models", entry: "per_support_button", expires_at }])
    assert.equal((await run("", { message: "เช็ก Points", matrixState: other, auto: false, deterministic: true })).replies.length, 0);
  assert.equal((await run("", { message: "เช็ก Points", matrixState: state, auto: false, deterministic: true, kill: true })).replies.length, 0);
});

test("Checkpts answers in chat without campaign routes after SUPPORT expires", async () => {
  const expired = { topic: "support", entry: "per_support_button", expires_at: "2000-01-01T00:00:00Z" };
  for (const [message, matrixState] of [["check points", null], ["check points", expired]]) {
    const result = await run("", { message, matrixState, auto: false, deterministic: true });
    assert.equal(result.replies.length, 1);
    assert.equal(result.body.saved[0].reply_source, "my_mmd_points_shortcut_v2");
    assert.match(result.replies[0].messages[0].text, /สถานะสมาชิก:.*\nPoints:.*\nวันหมดอายุ:/);
    assert.doesNotMatch(result.replies[0].messages[0].text, /CARE BACK|CTA:|https?:\/\//);
    assert.doesNotMatch(result.replies[0].messages[0].text, /\d[\d,]*\s*(?:Points|แต้ม)/);
  }
  for (const options of [{ kill: true }, { globalKill: true }, { takeover: true }, { mode: "standby" }, { redelivery: true }, { signatureValid: false }])
    assert.equal((await run("", { message: "check points", auto: false, deterministic: true, ...options })).replies.length, 0);
  assert.equal((await run("", { message: "mycheckpts", auto: false, deterministic: true })).replies.length, 0);
});

test("Checkpts reports verified status, zero Points and expiry from canonical member truth", async () => {
  const memberTruth = { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
    membership: { level: "private_premium", label: "Private Premium", lifecycle: "active", expire_at: "2027-02-03" },
    points: { status: "verified", active_points: 0 } };
  const active = { topic: "support", entry: "per_support_button", expires_at: new Date(Date.now() + 10 * 60_000).toISOString() };
  for (const [message, matrixState] of [["check points", null], ["check points", active]]) {
    const result = await run("", { message, matrixState, memberTruth, auto: false, deterministic: true });
    assert.equal(result.replies.length, 1);
    assert.match(result.replies[0].messages[0].text, /สถานะสมาชิก: Private Premium.*\nPoints: 0 Points ครับ\nวันหมดอายุ: 03\/02\/2027 ครับ/);
    assert.doesNotMatch(result.replies[0].messages[0].text, /CARE BACK|CTA:|https?:\/\//);
  }
});

test("Checkpts has separate replies for unverified Points and unverified identity", async () => {
  const known = await run("", { message: "check points", auto: false, deterministic: true, memberTruth: {
    ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
    membership: { level: "public_member", label: "Public Member", lifecycle: "active", expire_at: "" },
    points: { status: "unavailable", active_points: null },
  } });
  assert.match(known.replies[0].messages[0].text, /สถานะสมาชิก: Public Member.*\nPoints: ยังยืนยันยอดไม่ได้ครับ\nวันหมดอายุ: ยังไม่มีวันที่ยืนยันได้ครับ/);
  const unknown = await run("", { message: "check points", auto: false, deterministic: true, memberTruth: {
    ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "unresolved",
    membership: { level: "private_premium", label: "Private Premium", lifecycle: "active", expire_at: "2027-02-03" },
    points: { status: "verified", active_points: 999 },
  } });
  assert.match(unknown.replies[0].messages[0].text, /^ตอนนี้เปอร์ยังดึงข้อมูลจากระบบมายืนยันให้ไม่ได้ครับ\n\nชื่อสมาชิก: ยังตรวจสอบไม่ได้\nประเภทสมาชิก: ยังตรวจสอบไม่ได้\nสถานะสมาชิก: ยังตรวจสอบไม่ได้\nPoints: ยังยืนยันยอดไม่ได้\nวันหมดอายุสมาชิก: ยังตรวจสอบไม่ได้/);
  assert.match(unknown.replies[0].messages[0].text, /ไม่ต้องทำซ้ำ/);
  assert.doesNotMatch(unknown.replies[0].messages[0].text, /CARE BACK|promotion\/6-years-care-back|CTA:/);
  assert.doesNotMatch(unknown.replies[0].messages[0].text, /999|Private Premium|2027/);
  assert.doesNotMatch(unknown.replies[0].messages[0].text, /CARE BACK|promotion\/6-years-care-back|CTA:/);
});

test("Checkpts uses canonical SVIP expiry and hides profile Points when lookup times out", async () => {
  const result = await run("", { message: "check points", auto: false, deterministic: true, memberTruthByIntent: {
    points_status: { httpStatus: 503, body: { ok: false, status: "unavailable" } },
    membership_status: { body: { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
      membership: { level: "svip", label: "SVIP", lifecycle: "active", expire_at: "2027-02-03" },
      points: { status: "verified", active_points: 999 } } },
  } });
  assert.deepEqual(result.memberTruthCalls, ["points_status", "membership_status"]);
  assert.equal(result.replies.length, 1);
  assert.match(result.replies[0].messages[0].text, /สถานะสมาชิก: SVIP.*\nPoints: ยังยืนยันยอดไม่ได้ครับ\nวันหมดอายุ: 03\/02\/2027 ครับ/);
  assert.doesNotMatch(result.replies[0].messages[0].text, /CARE BACK|CTA:|https?:\/\//);
  assert.doesNotMatch(result.replies[0].messages[0].text, /999/);

  const unavailable = await run("", { message: "check points", auto: false, deterministic: true, memberTruthByIntent: {
    points_status: { httpStatus: 503, body: { ok: false, status: "unavailable" } },
    membership_status: { httpStatus: 503, body: { ok: false, status: "unavailable" } },
  } });
  assert.match(unavailable.replies[0].messages[0].text, /^ตอนนี้เปอร์ยังดึงข้อมูลจากระบบมายืนยันให้ไม่ได้ครับ\n\nชื่อสมาชิก: ยังตรวจสอบไม่ได้\nประเภทสมาชิก: ยังตรวจสอบไม่ได้\nสถานะสมาชิก: ยังตรวจสอบไม่ได้\nPoints: ยังยืนยันยอดไม่ได้\nวันหมดอายุสมาชิก: ยังตรวจสอบไม่ได้/);
  assert.doesNotMatch(unavailable.replies[0].messages[0].text, /CARE BACK|promotion\/6-years-care-back|CTA:/);
});

test("exact rights alias uses the same Points shortcut inside and outside SUPPORT", async () => {
  const state = { topic: "support", entry: "per_support_button", expires_at: new Date(Date.now() + 10 * 60_000).toISOString() };
  const support = await run("", { message: "เช็กสิทธิ์", matrixState: state, auto: false, deterministic: true, rightsCommand: true });
  assert.equal(support.replies.length, 1);
  assert.equal(support.body.saved[0].reply_source, "my_mmd_points_shortcut_v2");
  assert.match(support.replies[0].messages[0].text, /สถานะสมาชิก:.*\nPoints:.*\nวันหมดอายุ:/);
  assert.match(support.replies[0].messages[0].text, /การสมัคร\/ต่ออายุ: ยังยืนยันผลไม่ได้/);
  assert.doesNotMatch(support.replies[0].messages[0].text, /CARE BACK|CTA:|https?:\/\//);

  const standalone = await run("", { message: "เช็กสิทธิ์", auto: false, deterministic: true, rightsCommand: true });
  assert.equal(standalone.body.saved[0].reply_source, "my_mmd_points_shortcut_v2");
  assert.equal(standalone.replies.length, 1);
  assert.equal(standalone.replies[0].messages[0].text, support.replies[0].messages[0].text);
});

for (const [offset, label] of ["MODEL CARDS", "BOOKING", "MY MMD", "PRIVÉ UPDATE", "SUPPORT"].entries()) {
  test("Private v4.16 signed postback routes " + label, async () => {
    const button = offset + 1;
    const data = "mmd_action=rich_menu&menu=private&button=" + button;
    assert.equal(inferLineIntent(data, { type: "postback", postback: { data } }), "rich_menu_navigation");
    const result = await run(data, { category: true });
    assert.equal(result.status, 200);
    assert.equal(result.body.saved[0].reply_source, "category_private_navigation");
    assert.equal(result.replies.length, 1);
    const text = result.replies[0].messages[0].text;
    const destination = getMmdRichMenuDestinationMap().private[button];
    if (button < 5) assert.ok(destination.uri && text.endsWith(destination.uri));
    else assert.match(text, /Kenji ดูแลสมาชิก Privé/);
  });
}

test("private navigation retains category controls", async () => {
  const data = "mmd_action=rich_menu&menu=private&button=1";
  for (const options of [{kill:true}, {auto:false}, {takeover:true}, {signatureValid:false}, {redelivery:true}, {mode:"standby"}]) {
    assert.equal((await run(data, {category:true, ...options})).replies.length, 0);
  }
  assert.equal((await run(data + "&button=2", {category:true})).replies.length, 0);
});

const expectedMenus = {
  unverified: "guest",
  public_member: "public", elite: "public", red_card: "public", guest_pass: "public",
  private_standard: "private", private_premium: "private", vip: "private", svip: "private", black_card: "private",
  expired: "public", grace: "public", blocked: "public",
};
for (const tier of ["unverified", ...Object.values(CAPABILITIES), "expired", "grace", "blocked"]) {
  const now = new Date("2026-12-07T12:00:00Z");
  const id = "U" + "1".repeat(32);
  const verified = tier !== "unverified";
  const inactive = ["expired", "grace", "blocked"].includes(tier);
  const membershipState = inactive ? tier : "active";
  const rows = verified ? [{ fields: {
    line_user_id: id, capability: inactive ? "private_premium" : tier,
    member_lifecycle_status: membershipState,
    expire_at: { expired: "2026-08-01", grace: "2026-12-06" }[tier] || "2027-03-01",
  } }] : [];
  const groups = classifyMmdUsers([{ fields: { line_user_id: id, "Verification Status": verified ? "verified" : "pending" } }], rows, now);
  const menu = expectedMenus[tier];
  const envelope = resolveMemberEntitlements(rows, { now: now.toISOString() }).access.private_visibility_envelope;
  const memberTruth = { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: verified ? "resolved" : "unresolved",
    membership: { level: inactive ? "private_premium" : tier, lifecycle: membershipState, private_visibility_envelope: envelope } };
  for (const [button, action] of getMmdRichMenuActionMap()[menu].entries()) {
    test(`Tier QA ${tier} · ${action.label}`, async () => {
      assert.deepEqual(groups[menu], [id]);
      const destination = getMmdRichMenuDestinationMap()[menu][button];
      if (action.type === "uri") {
        assert.equal(action.uri, "https://www.mmdbkk.com/concierge/kenji?source=line&entry_route=rich_menu_private_kenji");
        return;
      }
      const result = await run(action.data, { category: true, memberTruth });
      assert.equal(result.status, 200);
      assert.equal(result.replies.length, 1);
      const text = result.replies[0].messages[0].text;
      if (destination.uri) assert.ok(text.endsWith(destination.uri));
      else assert.match(text, /เปอร์|Kenji|ฮิโตะ/);
    });
  }
}

test("category mode falls back to verification when a Private model or booking entitlement is unavailable", async () => {
  const map = getMmdRichMenuDestinationMap();
  for (const button of [1, 2]) {
    for (const memberTruthByIntent of [
      { "": { body: { ok: false }, httpStatus: 503 } },
      { "": { body: { ok: true, authority: "my_mmd_entitlement_resolver_v1", identity_status: "resolved",
        membership: { level: "public_member", lifecycle: "active", private_visibility_envelope: "none" } } } },
    ]) {
      const result = await run(`mmd_action=rich_menu&menu=private&button=${button}`, { category: true, memberTruthByIntent });
      assert.equal(result.replies.length, 1);
      assert.ok(result.replies[0].messages[0].text.endsWith(map.public[4].uri));
    }
  }
});
