import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { runInNewContext } from "node:vm";
import worker from "../src/index.js";
import { createJobRecord, parsePublicJobBriefV2 } from "../src/public-job-board-v2.js";
import { handleJobBoardContactAlert } from "../../admin-worker/src/job-board-owner-publish.js";
import { MMD_2027_LOGO } from "../../shared/mmd-2027-brand-assets.mjs";

class MemoryR2 {
  constructor() { this.rows = new Map(); this.revision = 0; }
  async put(key, value, options = {}) {
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.rows.has(key)) return null;
    if (options.onlyIf?.etagMatches && this.rows.get(key)?.etag !== options.onlyIf.etagMatches) return null;
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
    this.rows.set(key, { bytes, options, etag: "test-etag-" + ++this.revision });
    return { key };
  }
  async get(key) {
    const row = this.rows.get(key);
    if (!row) return null;
    return {
      etag: row.etag,
      text: async () => new TextDecoder().decode(row.bytes),
      arrayBuffer: async () => row.bytes.buffer.slice(row.bytes.byteOffset, row.bytes.byteOffset + row.bytes.byteLength),
      customMetadata: row.options.customMetadata || {},
    };
  }
  async list({ prefix = "", limit = 1000 } = {}) {
    return { objects: [...this.rows.keys()].filter((key) => key.startsWith(prefix)).slice(0, limit).map((key) => ({ key })) };
  }
  async delete(key) { this.rows.delete(key); }
}

function env(extra = {}) {
  return {
    PUBLIC_ACCESS_EVIDENCE: new MemoryR2(),
    PUBLIC_JOB_BOARD_SIGNING_SECRET: "local-test-signing-secret-32-characters",
    INTERNAL_TOKEN: "owner-test-token",
    ALLOWED_ORIGINS: "https://sigil.mmdbkk.com",
    MODEL_AUTH: {
      fetch: async (request) => {
        const url = new URL(request.url);
        if (url.hostname !== "model-auth.internal" || url.pathname !== "/__internal/model-job-board/validate") {
          return Response.json({ ok: false, error: "not_found" }, { status: 404 });
        }
        if (request.headers.get("x-mmd-service-caller") !== "public-access-worker") {
          return Response.json({ ok: false, error: "service_auth_required" }, { status: 403 });
        }
        const body = await request.json().catch(() => ({}));
        if (!body.token) return Response.json({ ok: false, error: "model_handoff_required" }, { status: 401 });
        return Response.json({ ok: true, model_record_id: "rec12345678901234" });
      },
    },
    ...extra,
  };
}

async function call(testEnv, path, { method = "GET", body, headers = {} } = {}) {
  const init = { method, headers: new Headers(headers) };
  if (body !== undefined) {
    if (body instanceof Blob) init.body = body;
    else {
      init.body = JSON.stringify(body);
      init.headers.set("content-type", "application/json");
    }
  }
  return worker.fetch(new Request(`https://sigil.mmdbkk.com${path}`, init), testEnv);
}

async function ownerCreate(testEnv, overrides = {}) {
  const response = await call(testEnv, "/public/api/jobs/internal/jobs", {
    method: "POST",
    headers: { "x-internal-token": "owner-test-token" },
    body: {
      id: "JOB-20261001-DEMO01",
      status: "published",
      world: "private",
      brief: "งาน กินข้าว ลูกค้าเกย์ผู้ใหญ่ ขอหล่อ สูงหุ่นดี มีโปรไฟล์\nถ้าเป็นนายแบบ/นักแสดง มีโปรไฟล์ ได้บัทพิเศษ 🔐\n\n⏳ งาน 3 ชม.\n🏡 พฤ 1 ต.ค. 20:00 ย่านสุขุมวิท\n💰 10,000 ถึงตัว\n👤 ลูกค้า 1 ท่าน ร้านมีห้องส่วนตัว ไม่ล่วงเกิน\n\n🍌 ส่งด่วน รูปเดี่ยว 2 รูป",
      ...overrides,
    },
  });
  const text = await response.text();
  assert.equal(response.status, 201, text);
  return JSON.parse(text);
}

async function anonymousCookie(testEnv) {
  const handoff = await call(testEnv, "/public/api/jobs?mmd_job_board_handoff=test-handoff");
  assert.equal(handoff.status, 303, await handoff.text());
  const modelCookie = handoff.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(modelCookie?.startsWith("mmd_pjb_model_v2="));
  const board = await call(testEnv, "/public/api/jobs", { headers: { cookie: modelCookie } });
  assert.equal(board.status, 200, await board.text());
  const anonCookie = board.headers.get("set-cookie")?.split(";", 1)[0];
  assert.ok(anonCookie?.startsWith("mmd_pjb="));
  return `${modelCookie}; ${anonCookie}`;
}

async function interest(testEnv, cookie, body = {}) {
  const reveal = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/reveal", { method: "POST", headers: { cookie } });
  assert.equal(reveal.status, 303, await reveal.text());
  const revealCookie = reveal.headers.get("set-cookie").split(";", 1)[0];
  return call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/interest", { method: "POST", headers: { cookie: `${cookie}; ${revealCookie}` }, body });
}

function visibleText(html) {
  return String(html).replace(/<style[\s\S]*?<\/style>/gi, " ").replace(/<script[\s\S]*?<\/script>/gi, " ").replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
}

async function submittedTelegramFixture(world = "public", { submit = true } = {}) {
  const testEnv = env();
  const originalModelAuth = testEnv.MODEL_AUTH.fetch;
  const modelCalls = [];
  testEnv.MODEL_AUTH.fetch = async request => {
    if (new URL(request.url).pathname === "/__internal/telegram-identity-bind") {
      const input = await request.json();
      modelCalls.push(input);
      if (input.operation === "job_board_telegram_ready") return Response.json({ ok: true, ready: true, schema: "mmd_job_board_telegram_contact_v1" });
      assert.equal(input.operation, "job_board_model_contact");
      return Response.json({ ok: true, telegram_verified: false });
    }
    return originalModelAuth(request);
  };
  const { job } = await ownerCreate(testEnv, { id: "JOB-20261214-4B0C9E512589", world,
    application_entry_mode: world === "private" ? "my_model" : "direct" });
  const path = "/public/api/jobs/" + job.id, origin = "https://sigil.mmdbkk.com";
  let cookie, withoutReveal;
  if (world === "private") {
    cookie = await anonymousCookie(testEnv);
    withoutReveal = cookie;
    const reveal = await call(testEnv, path + "/reveal", { method: "POST", headers: { cookie } });
    assert.equal(reveal.status, 303);
    cookie += "; " + reveal.headers.get("set-cookie").split(";", 1)[0];
  } else {
    const detail = await call(testEnv, path);
    assert.equal(detail.status, 200);
    cookie = detail.headers.get("set-cookie").split(";", 1)[0];
  }
  const form_version = "job-interest-short-v1";
  const started = await call(testEnv, path + "/interest", { method: "POST", headers: { cookie, origin }, body: { form_version } });
  assert.equal(started.status, 201);
  const applicationRef = (await started.json()).application_ref, app = path + "/applications/" + applicationRef;
  if (submit) {
    const grantResponse = await call(testEnv, app + "/upload-grant", { method: "POST", headers: { cookie, origin },
      body: { slot: 1, content_type: "image/jpeg", size: 3 } });
    assert.equal(grantResponse.status, 200);
    const grant = await grantResponse.json(), upload = new URL(grant.upload.url, origin);
    assert.equal((await call(testEnv, upload.pathname + upload.search, { method: "PUT", headers: { cookie, origin, "content-type": "image/jpeg" },
      body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }) })).status, 200);
    const submitted = await call(testEnv, app + "/submit", { method: "POST", headers: { cookie, origin },
      body: { form_version, nickname: "Fixture applicant", line_id: "fixture-line", share_profile_consent: true } });
    assert.equal(submitted.status, 200, await submitted.clone().text());
    assert.equal((await submitted.json()).application_ref, applicationRef);
  }
  return { testEnv, job, path, cookie, withoutReveal, applicationRef, modelCalls,
    applicationKey: "public-job-board/v2/applications/" + job.id + "/" + applicationRef + ".json",
    start: (body = {}, headers = {}) => call(testEnv, path + "/telegram/start", { method: "POST", headers: { cookie, origin, ...headers }, body: { application_ref: applicationRef, ...body } }),
    status: (headers = {}) => call(testEnv, path + "/telegram/status?application_ref=" + applicationRef, { headers: { cookie, ...headers } }) };
}

test("Telegram verification follows the submitted application without changing Model identity or applicant data", async () => {
  const f = await submittedTelegramFixture();
  const original = await (await f.testEnv.PUBLIC_ACCESS_EVIDENCE.get(f.applicationKey)).text();
  const initial = await f.status();
  assert.equal(initial.status, 200);
  assert.equal((await initial.json()).state, "not_connected");
  assert.equal(f.testEnv.PUBLIC_ACCESS_EVIDENCE.rows.has("public-job-board/v2/telegram-contacts/" + f.job.id + "/" + f.applicationRef + ".json"), false);
  const started = await f.start({ telegram_user_id: "999999999", model_record_id: "recFAKE1234567890", telegram_verified: true });
  assert.equal(started.status, 200, await started.clone().text());
  const pending = await started.json();
  assert.equal(pending.telegram_verified, false);
  const link = new URL(pending.connect_url);
  assert.equal(link.origin, "https://t.me");
  assert.match(link.searchParams.get("start"), /^jbt_[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(f.modelCalls, [{ operation: "job_board_telegram_ready" }], "unverified applicants never claim a Model lookup through browser fields");
  const proof = { start_arg: link.searchParams.get("start"), telegram_user_id: "123456789", telegram_chat_id: "123456789",
    telegram_username: "fixture_contact", chat_type: "private", is_bot: false };
  const consumed = await worker.fetch(new Request("https://public-job-board.internal/__internal/job-board/telegram/consume", {
    method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "admin-worker" }, body: JSON.stringify(proof),
  }), f.testEnv);
  assert.equal(consumed.status, 200, await consumed.clone().text());
  const verified = await f.status(), response = await verified.json();
  assert.equal(response.state, "verified");
  assert.equal(response.telegram_verified, true);
  assert.equal(response.telegram_username, "fixture_contact");
  assert.equal(Object.hasOwn(response, "telegram_user_id"), false);
  assert.equal(Object.hasOwn(response, "model_record_id"), false);
  const owner = await call(f.testEnv, "/public/api/jobs/internal/jobs/" + f.job.id + "/candidates", { headers: { "x-internal-token": "owner-test-token" } });
  const candidate = (await owner.json()).candidates.find(row => row.application_ref === f.applicationRef);
  assert.equal(candidate.notification_contact.telegram.verified, true);
  assert.equal(candidate.notification_contact.telegram.telegram_user_id, "123456789");
  assert.equal(candidate.identity.identity_class, "UNVERIFIED_CANDIDATE");
  assert.equal(candidate.identity.verified_model_record_id, null);
  assert.equal(await (await f.testEnv.PUBLIC_ACCESS_EVIDENCE.get(f.applicationKey)).text(), original);
  const publicData = await call(f.testEnv, f.path + "/data", { headers: { cookie: f.cookie } });
  assert.doesNotMatch(await publicData.text(), /fixture_contact|123456789|telegram_user_id/);
});

test("Telegram routes require a submitted owner session, exact origin and current viewer access", async () => {
  const f = await submittedTelegramFixture();
  assert.equal((await f.start({}, { cookie: "" })).status, 401);
  assert.equal((await f.start({ application_ref: "" })).status, 400);
  assert.equal((await f.start({ application_ref: "APP-NOT-OWNED" })).status, 404);
  const stranger = await call(f.testEnv, f.path), strangerCookie = stranger.headers.get("set-cookie").split(";", 1)[0];
  assert.equal((await f.start({}, { cookie: strangerCookie })).status, 403);
  assert.equal((await f.status({ cookie: strangerCookie })).status, 403);
  f.testEnv.ALLOWED_ORIGINS += ",https://www.mmdbkk.com";
  assert.equal((await f.start({}, { origin: "https://www.mmdbkk.com" })).status, 403, "allowlist does not override the contact endpoint same-origin requirement");
  assert.equal((await call(f.testEnv, f.path + "/telegram/start", { headers: { cookie: f.cookie } })).status, 405);
  assert.equal((await call(f.testEnv, f.path + "/telegram/status", { method: "POST", headers: { cookie: f.cookie }, body: { application_ref: f.applicationRef } })).status, 405);
  assert.equal((await call(f.testEnv, "/__internal/job-board/telegram/consume", { method: "POST", body: {} })).status, 403);
  const viewers = (await (await call(f.testEnv, "/public/api/jobs/internal/viewers", { headers: { "x-internal-token": "owner-test-token" } })).json()).viewers;
  const applicant = viewers.find(row => row.events.some(event => event.type === "interest_started"));
  assert.ok(applicant);
  assert.equal((await call(f.testEnv, "/public/api/jobs/internal/viewers/" + applicant.viewer_ref + "/action", {
    method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { action: "ban_job_link", job_id: f.job.id },
  })).status, 200);
  assert.equal((await f.start()).status, 404);
  assert.equal((await f.status()).status, 404);
  const draft = await submittedTelegramFixture("public", { submit: false });
  assert.equal((await draft.start()).status, 409, "starting intake does not count as a submitted application");
  const stillForm = await call(draft.testEnv, draft.path, { headers: { cookie: draft.cookie } });
  assert.match(await stillForm.text(), /data-short-interest/);
});

test("a closed job keeps only the submitted owner's Telegram receipt available without reopening intake", async () => {
  const f = await submittedTelegramFixture();
  const before = await call(f.testEnv, f.path, { headers: { cookie: f.cookie } });
  const receipt = await before.text();
  assert.equal(before.status, 200);
  assert.match(receipt, /data-job-submitted/);
  assert.match(receipt, new RegExp('data-telegram-application="' + f.applicationRef + '"'));
  assert.doesNotMatch(receipt, /data-short-interest|Fixture applicant|fixture-line/);
  const legacy = await call(f.testEnv, f.path + "/apply", { headers: { cookie: f.cookie } });
  assert.equal(legacy.status, 303);
  assert.equal(legacy.headers.get("location"), f.path + "#job-interest");
  const stranger = await call(f.testEnv, f.path);
  const strangerCookie = stranger.headers.get("set-cookie").split(";", 1)[0];
  assert.match(await stranger.text(), /data-short-interest/);
  const closed = await call(f.testEnv, "/public/api/jobs/internal/jobs/" + f.job.id + "/status", {
    method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { status: "closed" },
  });
  assert.equal(closed.status, 200);
  assert.equal((await f.start()).status, 200);
  assert.equal((await f.status()).status, 200);
  assert.equal((await call(f.testEnv, f.path + "/apply", { headers: { cookie: f.cookie } })).status, 200);
  assert.equal((await call(f.testEnv, f.path + "/apply")).status, 404);
  const closedReceipt = await call(f.testEnv, f.path, { headers: { cookie: f.cookie } });
  assert.equal(closedReceipt.status, 200);
  const closedHtml = await closedReceipt.text();
  assert.match(closedHtml, /data-job-submitted/);
  assert.match(closedHtml, new RegExp('data-telegram-application="' + f.applicationRef + '"'));
  assert.doesNotMatch(closedHtml, /data-short-interest|data-r5-job-brief|data-direct-contact-form|Fixture applicant|fixture-line/);
  assert.equal((await call(f.testEnv, f.path)).status, 404);
  assert.equal((await call(f.testEnv, f.path, { headers: { cookie: strangerCookie } })).status, 404);
  assert.equal((await call(f.testEnv, f.path + "/apply", { headers: { cookie: strangerCookie } })).status, 404);
  assert.equal((await call(f.testEnv, f.path + "/interest", { method: "POST", headers: { cookie: f.cookie }, body: { form_version: "job-interest-short-v1" } })).status, 404);
});

test("Private Telegram verification keeps Model login, reveal and existing identity requirements", async () => {
  const f = await submittedTelegramFixture("private");
  const anonOnly = f.cookie.split("; ").find(part => part.startsWith("mmd_pjb="));
  assert.equal((await f.start({}, { cookie: anonOnly })).status, 401);
  assert.equal((await f.status({ cookie: anonOnly })).status, 401);
  assert.equal((await f.start({}, { cookie: f.withoutReveal })).status, 403);
  assert.equal((await f.status({ cookie: f.withoutReveal })).status, 403);
  assert.equal((await call(f.testEnv, f.path + "/apply", { headers: { cookie: f.withoutReveal } })).status, 403);
  assert.equal((await f.start()).status, 200);
  assert.deepEqual(f.modelCalls, [
    { operation: "job_board_model_contact", model_record_id: "rec12345678901234" },
    { operation: "job_board_telegram_ready" },
  ]);
  const app = JSON.parse(await (await f.testEnv.PUBLIC_ACCESS_EVIDENCE.get(f.applicationKey)).text());
  assert.equal(app.identity.identity_class, "VERIFIED_LINE_MODEL");
  assert.equal(app.identity.verified_model_record_id, "rec12345678901234");
});

test("public recruitment short link opens a labelled intake without automatic Model login", async () => {
  const testEnv = env();
  const created = await ownerCreate(testEnv, { world: "public", listing_kind: "recruitment", brief: "เปิดรับโมเดลใหม่สำหรับงานอีเวนต์", confidentiality: false });
  const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  const markup = await landing.text();
  assert.match(markup, /ส่งโปรไฟล์และเวลาที่พร้อม เพื่อให้เราตรวจและจับคู่งาน/);
  assert.match(markup, /if \(true\) return/);
  assert.match(markup, /href="https:\/\/sigil.mmdbkk.com\/public\/api\/jobs\/JOB-20261001-DEMO01"/);
  const board = await call(testEnv, "/public/api/jobs");
  assert.match(await board.text(), /เปิดรับโมเดลใหม่ · รอจับคู่งาน/);
  const detail = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01");
  const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
  const detailHtml = await detail.text();
  assert.doesNotMatch(detailHtml, /data-job-inline-interest/);
  assert.match(detailHtml, /data-interest-cta href="\/public\/api\/jobs\/JOB-20261001-DEMO01\/apply"/);
  const form = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/apply", { headers: { cookie } });
  assert.equal(form.status, 200);
  const formHtml = await form.text();
  assert.doesNotMatch(formHtml, /jd-inline-form/);
  for (const field of ["age", "height_cm", "weight_kg", "area", "available_at", "work_scope"]) {
    assert.match(formHtml, new RegExp('name="' + field + '"[^>]*required'), "recruitment keeps its full profile form");
  }
});

test("entry modes preserve legacy routes and change the same broadcast link only when selected", async () => {
  const scenarios = [
    { world: "public", listing_kind: "job", legacy: true, expected: "my_model" },
    { world: "public", listing_kind: "recruitment", legacy: true, expected: "direct" },
    { world: "private", listing_kind: "job", legacy: true, expected: "my_model" },
    { world: "public", listing_kind: "job", application_entry_mode: "direct", expected: "direct" },
    { world: "public", listing_kind: "recruitment", application_entry_mode: "my_model", expected: "my_model" },
  ];
  for (const scenario of scenarios) {
    const testEnv = env();
    const created = await ownerCreate(testEnv, { ...scenario, id: "JOB-20261214-4B0C9E512589" });
    const key = "public-job-board/v2/jobs/" + created.job.id + ".json";
    if (scenario.legacy) {
      const job = JSON.parse(await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(key)).text());
      delete job.public.application_entry_mode;
      await testEnv.PUBLIC_ACCESS_EVIDENCE.put(key, JSON.stringify(job));
    }
    const before = await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(key)).text();
    for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
      const landing = await worker.fetch(new Request(`https://${host}/j/4B0C9E512589`), testEnv);
      assert.equal(landing.status, 200);
      const markup = await landing.text();
      const href = markup.match(/<a href="([^"]+)">สนใจส่งงานและฝากโปรไฟล์/)[1].replaceAll("&amp;", "&");
      const calls = [];
      const script = markup.match(/<script data-mmd-job-miniapp-handoff="v1">([\s\S]*?)<\/script>/)[1];
      runInNewContext(script, { window: {
        setTimeout(callback, delay) { calls.push(["timer", delay]); callback(); },
        location: { replace(target) { calls.push(["replace", target]); } },
      } });
      if (scenario.expected === "direct") {
        assert.equal(href, "https://sigil.mmdbkk.com/public/api/jobs/" + created.job.id);
        assert.deepEqual(calls, [], "backup mode never schedules a Mini App redirect");
      } else {
        const target = new URL(href);
        assert.equal(target.origin, "https://miniapp.line.me");
        assert.equal(target.pathname, "/2010864854-N34SgCqq/");
        assert.equal(target.searchParams.get("job_id"), created.job.id);
        assert.equal(target.searchParams.get("next"), "https://sigil.mmdbkk.com/public/api/jobs/" + created.job.id);
        assert.deepEqual(calls, [["timer", 60], ["replace", href]], "original MY MODEL handoff remains intact");
      }
    }
    const owner = await call(testEnv, "/public/api/jobs/internal/jobs", { headers: { "x-internal-token": "owner-test-token" } });
    assert.equal((await owner.json()).jobs[0].public.application_entry_mode, scenario.expected);
    assert.equal(await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(key)).text(), before, "viewing a legacy job does not migrate it");
  }
});

test("private announcements reject direct intake and changing a public job to Private restores its Model route", async () => {
  const testEnv = env();
  for (const [mode, world, error] of [
    ["direct", "private", "job_entry_mode_private_requires_my_model"],
    ["unknown", "public", "job_entry_mode_invalid"],
    [null, "public", "job_entry_mode_invalid"],
  ]) {
    const response = await call(testEnv, "/public/api/jobs/internal/jobs", {
      method: "POST", headers: { "x-internal-token": "owner-test-token" },
      body: { brief: "Fixture job", status: "published", world, application_entry_mode: mode },
    });
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, error);
  }
  assert.equal(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.size, 0);
  const { job } = await ownerCreate(testEnv, { world: "public", application_entry_mode: "direct" });
  const response = await call(testEnv, "/public/api/jobs/internal/jobs/" + job.id + "/status", {
    method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { world: "private" },
  });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).job.public.application_entry_mode, "my_model");
  const landing = await worker.fetch(new Request(job.broadcast_url), testEnv);
  assert.match(await landing.text(), /miniapp\.line\.me/);
  const apply = await call(testEnv, "/public/api/jobs/" + job.id + "/apply");
  assert.equal(apply.status, 302);
  assert.match(apply.headers.get("location"), /^https:\/\/www\.mmdbkk\.com\/sigil\/model\/login/);
});

test("direct intake recovers fresh or expired form sessions through the same job", async () => {
  const testEnv = env();
  const { job } = await ownerCreate(testEnv, { world: "public", application_entry_mode: "direct" });
  const path = "/public/api/jobs/" + job.id;
  const expiredBody = Buffer.from(JSON.stringify({ typ: "anon", id: "expired-session", exp: 1 })).toString("base64url");
  const expired = expiredBody + "." + createHmac("sha256", testEnv.PUBLIC_JOB_BOARD_SIGNING_SECRET).update(expiredBody).digest("base64url");
  const modelOnlyCookie = (await anonymousCookie(testEnv)).split(";", 1)[0];
  for (const cookie of ["", "mmd_pjb=invalid", "mmd_pjb=" + expired, modelOnlyCookie]) {
    const response = await call(testEnv, path + "/apply?next=https://example.invalid/", { headers: { cookie } });
    assert.ok([302, 303].includes(response.status), "legacy apply links recover through the same inline form");
    assert.equal(response.headers.get("location"), path + "#job-interest");
    assert.equal(response.headers.get("cache-control"), "no-store");
    const detail = await call(testEnv, response.headers.get("location"), { headers: { cookie } });
    assert.equal(detail.status, 200);
    const anon = detail.headers.get("set-cookie").split(";", 1)[0];
    assert.match(anon, /^mmd_pjb=/);
    const recoveredCookie = cookie === modelOnlyCookie ? cookie + "; " + anon : anon;
    const form = await call(testEnv, path + "/apply", { headers: { cookie: recoveredCookie } });
    assert.equal(form.status, 303);
    assert.equal(form.headers.get("location"), path + "#job-interest");
    assert.match(await detail.text(), /data-short-interest/);
    const recovered = await call(testEnv, path, { headers: { cookie: recoveredCookie } });
    assert.equal(recovered.status, 200);
    assert.equal(recovered.headers.get("set-cookie"), null, "the same session continues on the canonical board");
    assert.match(await recovered.text(), /data-job-inline-interest/);
  }
});

test("direct intake preserves viewer blocks and requires an existing session for submissions", async () => {
  const testEnv = env();
  const { job } = await ownerCreate(testEnv, { world: "public", application_entry_mode: "direct" });
  const path = "/public/api/jobs/" + job.id;
  const detail = await call(testEnv, path);
  const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
  const listed = await call(testEnv, "/public/api/jobs/internal/viewers", { headers: { "x-internal-token": "owner-test-token" } });
  const viewers = (await listed.json()).viewers;
  assert.equal(viewers.length, 1);
  const ref = viewers[0].viewer_ref;
  for (const action of ["ban_job_link", "suspend_session"]) {
    const blocked = await call(testEnv, "/public/api/jobs/internal/viewers/" + ref + "/action", {
      method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { action, job_id: job.id },
    });
    assert.equal(blocked.status, 200);
    const form = await call(testEnv, path + "/apply", { headers: { cookie } });
    assert.equal(form.status, 404);
    assert.equal((await form.json()).error, "job_unavailable");
    assert.equal(form.headers.get("set-cookie"), null);
    assert.equal((await call(testEnv, path, { headers: { cookie } })).status, 404, "inline intake preserves the same viewer block");
    const unblocked = await call(testEnv, "/public/api/jobs/internal/viewers/" + ref + "/action", {
      method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { action: "unban", job_id: job.id },
    });
    assert.equal(unblocked.status, 200);
    assert.equal((await call(testEnv, path + "/apply", { headers: { cookie } })).status, 303);
    assert.equal((await call(testEnv, path, { headers: { cookie } })).status, 200);
  }
  const noSessionWrite = await call(testEnv, path + "/interest", { method: "POST", body: { form_version: "job-interest-short-v1" } });
  assert.equal(noSessionWrite.status, 401, "form recovery never bypasses submission session checks");
});

test("Public job details place the existing inquiry at the bottom of the MMD × AI panel", async () => {
  for (const listing_kind of ["job", "recruitment"]) {
    const testEnv = env();
    const { job } = await ownerCreate(testEnv, { id: "JOB-20261214-4B0C9E512589", world: "public", listing_kind });
    const path = "/public/api/jobs/" + job.id;
    const storedKey = "public-job-board/v2/jobs/" + job.id + ".json";
    const before = await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(storedKey)).text();
    const detail = await call(testEnv, path);
    assert.equal(detail.status, 200);
    const markup = await detail.text();
    assert.match(markup, /<div class="job-detail-layout">/);
    assert.match(markup, /<aside class="mmd-ai-aside" aria-label="MMD × AI">/);
    assert.match(markup, /<details class="mmd-ai-info" data-mmd-ai-info>/, "informational details start collapsed without JS");
    assert.match(markup, /<img class="mmd-ai-tart" src="data:image\/webp;base64,UklGR[^"]+" alt="" aria-hidden="true"/);
    assert.match(markup, /\.mmd-ai-tart\{[^}]*pointer-events:none/);
    assert.match(markup, /\.mmd-ai-info\[open\] \.mmd-ai-tart\{[^}]*bottom:0;width:min\(280px,calc\(50vw - 470px\)\);height:auto/, "wide-screen TarT must be grounded at the panel base");
    assert.doesNotMatch(markup, /right:-114px;bottom:auto;top:0;width:118px/, "no detached miniature portrait");
    assert.match(markup, /หลังส่งงาน ยืนยัน Telegram ไว้เป็นช่องทางรับแจ้งผลการคัดเลือก/);
    assert.match(markup, /หากเลือกให้เราช่วยดูงานต่อ/);
    assert.match(markup, /ผู้ที่มีโปรไฟล์ใน MY MODEL แล้ว/);
    assert.match(markup, /การเงินตามข้อตกลงของงาน/);
    const panel = markup.slice(markup.indexOf('<aside class="mmd-ai-aside"'), markup.indexOf('</aside>'));
    const information = panel.slice(0, panel.indexOf('</details>') + '</details>'.length);
    assert.doesNotMatch(information, /<form|<input|<button|<a\b|real.?time|ทันที|การันตี|รับประกัน|ครั้งเดียวตลอดไป/i);
    const cta = markup.indexOf('data-interest-cta href="' + path + '/apply"');
    const aside = markup.indexOf('<aside class="mmd-ai-aside"');
    const inquiry = markup.indexOf('<dialog id="direct-contact" class="direct-contact direct-contact-dialog"');
    assert.ok(cta > 0 && aside > cta && inquiry > aside);
    assert.doesNotMatch(markup.slice(0, aside), /id="direct-contact"|data-direct-contact-form/, "no duplicate inquiry remains in the brief");
    assert.match(panel, /<\/details>\s*<button id="direct-contact-trigger" class="mmd-ai-contact-bar"/, "the bar stays below and outside the folded information");
    assert.equal((markup.match(/<form[^>]*data-direct-contact-form/g) || []).length, 1);
    const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
    const form = await call(testEnv, path + "/apply", { headers: { cookie } });
    assert.equal(form.status, 200);
    const formHtml = await form.text();
    assert.match(formHtml, /data-short-interest/);
    assert.doesNotMatch(formHtml, /data-mmd-ai-info/);
    assert.equal(await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(storedKey)).text(), before);
  }
  const testEnv = env();
  const privateJob = (await ownerCreate(testEnv)).job;
  const path = "/public/api/jobs/" + privateJob.id;
  const cookie = await anonymousCookie(testEnv);
  assert.doesNotMatch(await (await call(testEnv, path, { headers: { cookie } })).text(), /data-mmd-ai-info/);
  const reveal = await call(testEnv, path + "/reveal", { method: "POST", headers: { cookie } });
  const revealed = cookie + "; " + reveal.headers.get("set-cookie").split(";", 1)[0];
  assert.doesNotMatch(await (await call(testEnv, path, { headers: { cookie: revealed } })).text(), /data-mmd-ai-info/);
  const casting = (await ownerCreate(testEnv, { id: "JOB-20261128-DB176888EFA5", world: "public", listing_kind: "recruitment" })).job;
  assert.doesNotMatch(await (await call(testEnv, "/public/api/jobs/" + casting.id)).text(), /data-mmd-ai-info/);
});

test("compiled MMD × AI panel is folded on mobile, open on desktop, and never submits when expanded", async () => {
  const { build } = await import("esbuild"), { fileURLToPath } = await import("node:url");
  const { JSDOM, VirtualConsole } = await import("jsdom");
  const built = await build({ entryPoints: [fileURLToPath(new URL("../src/public-job-board-v2.js", import.meta.url))],
    bundle: true, format: "esm", platform: "browser", target: "es2022", keepNames: true, write: false });
  const compiled = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
  const testEnv = env();
  const { job } = await ownerCreate(testEnv, { id: "JOB-20261214-4B0C9E512589", world: "public" });
  const url = "https://sigil.mmdbkk.com/public/api/jobs/" + job.id;
  const response = await compiled.handlePublicJobBoardV2Request(new Request(url), testEnv);
  assert.equal(response.status, 200);
  const markup = await response.text();
  for (const width of [320, 390, 1024]) {
    const errors = [], requests = [], console = new VirtualConsole();
    console.on("jsdomError", error => errors.push(error.detail?.message || error.message));
    let resize;
    const dom = new JSDOM(markup, { url, runScripts: "dangerously", virtualConsole: console, beforeParse(window) {
      window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event("close")); };
      window.matchMedia = query => {
        assert.equal(query, "(min-width:900px)");
        return { matches: width >= 900, addEventListener(event, callback) { assert.equal(event, "change"); resize = callback; } };
      };
      window.fetch = async (...args) => { requests.push(args); return new Response(null, { status: 204 }); };
    } });
    try {
      const doc = dom.window.document, panel = doc.querySelector("[data-mmd-ai-info]");
      assert.deepEqual(errors, []);
      assert.equal(panel.open, width >= 900);
      assert.equal(doc.querySelector("#direct-contact").open, false);
      assert.equal(panel.querySelector("strong").textContent, "MMD × AI");
      panel.querySelector("summary").click();
      assert.equal(panel.open, width < 900);
      assert.equal(doc.querySelector("#direct-contact").open, false, "the existing inquiry remains independent");
      assert.equal(requests.length, 0);
      const trigger = doc.getElementById("direct-contact-trigger"), dialog = doc.getElementById("direct-contact");
      assert.equal(trigger.closest("details"), null, "the contact bar remains available when information is folded");
      assert.equal(panel.nextElementSibling, trigger);
      assert.equal(doc.querySelector("[data-r5-job-brief] [data-direct-contact-form]"), null);
      panel.open = false;
      trigger.click();
      assert.equal(dialog.open, true);
      assert.equal(panel.open, false, "opening contact does not expand the information panel");
      assert.equal(trigger.getAttribute("aria-expanded"), "true");
      assert.equal(doc.activeElement.id, "direct-contact-title");
      dialog.querySelector("[data-direct-contact-close]").click();
      assert.equal(dialog.open, false);
      assert.equal(doc.activeElement, trigger);
      assert.equal(trigger.getAttribute("aria-expanded"), "false");
      assert.equal(requests.length, 0, "opening and closing the dialog never submits");
      resize({ matches: width < 900 });
      assert.equal(panel.open, width < 900);
      assert.equal(doc.querySelector("[data-interest-cta]").href, url + "/apply");
      assert.equal(doc.querySelector(".job-detail-layout").firstElementChild.className, "detail");
      assert.match(markup, /@media\(min-width:900px\)\{\.job-detail-layout\{grid-template-columns:minmax\(0,1fr\) 300px/);
    } finally { dom.window.close(); }
  }
});

test("job board keeps readable short-link headings and moves photo advice to the existing picker", async () => {
  const testEnv = env();
  const created = await ownerCreate(testEnv, { world: "public", listing_kind: "recruitment", confidentiality: false, duration: "5", media_requirements: { count: 6 }, title: "งานทดสอบ", brief: "งานทดสอบ" });
  const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  const landingHtml = await landing.text();
  assert.match(visibleText(landingHtml), /5 ชั่วโมง/);
  assert.match(landingHtml, /class="mmd-curated-job-board is-public"/);
  assert.ok(landingHtml.includes(MMD_2027_LOGO));
  assert.match(landingHtml, /curated-job-mark/);
  assert.match(visibleText(landingHtml), /สนใจส่งงานและฝากโปรไฟล์/);
  const board = await call(testEnv, "/public/api/jobs");
  assert.match(visibleText(await board.text()), /5 ชั่วโมง/);
  const detail = await call(testEnv, "/public/api/jobs/" + created.job.id);
  assert.equal(detail.status, 200);
  const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
  const detailHtml = await detail.text();
  assert.match(detailHtml, /<dt>ระยะเวลา<\/dt><dd>5 ชั่วโมง<\/dd>/);
  assert.doesNotMatch(visibleText(detailHtml), /รูปที่แนะนำ/);
  assert.match(visibleText(detailHtml), /สนใจส่งงานและฝากโปรไฟล์/);
  const form = await call(testEnv, "/public/api/jobs/" + created.job.id + "/apply", { headers: { cookie } });
  assert.equal(form.status, 200);
  const formHtml = await form.text();
  assert.match(formHtml, /data-job-photo-guide[^>]*>[^<]*ไม่เกิน 6 รูป/);
  assert.ok(formHtml.indexOf("data-job-photo-guide") < formHtml.indexOf('<div class="jd-photos">'));
  assert.equal((formHtml.match(/data-slot="\d+"/g) || []).length, 10);
  assert.match(visibleText(formHtml), /สนใจส่งงานและฝากโปรไฟล์/);
});

test("existing announcements recommending 9–12 photos remain usable through the same short link", async () => {
  for (const count of [1, 8, 9, 12]) {
    const testEnv = env();
    const created = await ownerCreate(testEnv, {
      world: "public", listing_kind: "recruitment", confidentiality: false,
      title: "Fixture profile intake", brief: "Fixture profile intake",
      area: "สาทร", venue_name: "Fixture Venue", compensation: "3,500",
      media_requirements: { count },
    });
    const path = "/public/api/jobs/" + created.job.id;
    const storedKey = "public-job-board/v2/jobs/" + created.job.id + ".json";
    const before = await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(storedKey)).text();
    assert.equal(JSON.parse(before).public.media_requirements.count, count);
    const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
    assert.equal(landing.status, 200);
    assert.match(await landing.text(), /สนใจส่งงานและฝากโปรไฟล์/);
    const detail = await call(testEnv, path);
    assert.equal(detail.status, 200);
    const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
    const detailHtml = await detail.text();
    assert.match(detailHtml, /<dt>เขต<\/dt><dd>สาทร<\/dd>/);
    assert.match(detailHtml, /<dt>ชื่อสถานที่<\/dt><dd>Fixture Venue<\/dd>/);
    assert.match(detailHtml, /ค่าตอบแทน \(ถึงตัว\)/);
    const apply = await call(testEnv, path + "/apply", { headers: { cookie } });
    assert.equal(apply.status, 200, "legacy recommendation must not reject the form");
    const markup = await apply.text();
    assert.match(markup, new RegExp("แนะนำไม่เกิน " + Math.min(count, 8) + " รูป"));
    assert.match(markup, /แนบอย่างน้อย 1 รูป/);
    assert.equal((markup.match(/data-slot="\d+"/g) || []).length, 10);
    const form_version = "job-interest-short-v1";
    const started = await call(testEnv, path + "/interest", { method: "POST", headers: { cookie }, body: { form_version } });
    assert.equal(started.status, 201);
    const receipt = await started.json();
    assert.equal(receipt.media_required_count, 1);
    assert.equal(receipt.media_recommended_count, Math.min(count, 8));
    const app = path + "/applications/" + receipt.application_ref;
    const submit = () => call(testEnv, app + "/submit", {
      method: "POST", headers: { cookie },
      body: { form_version, nickname: "Fixture applicant", line_id: "fixture", share_profile_consent: true },
    });
    const empty = await submit();
    assert.equal(empty.status, 400);
    assert.equal((await empty.json()).error, "current_photo_required");
    const grantResponse = await call(testEnv, app + "/upload-grant", {
      method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/jpeg", size: 3 },
    });
    assert.equal(grantResponse.status, 200);
    const grant = await grantResponse.json();
    const upload = new URL(grant.upload.url, "https://sigil.mmdbkk.com");
    assert.equal((await call(testEnv, upload.pathname + upload.search, {
      method: "PUT", headers: { cookie, "content-type": "image/jpeg" },
      body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }),
    })).status, 200);
    assert.equal((await submit()).status, 200);
    assert.equal(await (await testEnv.PUBLIC_ACCESS_EVIDENCE.get(storedKey)).text(), before,
      "never rewrite an existing published job or its short code");
  }
});

test("private legacy photo guidance still requires the existing verified Model and reveal", async () => {
  const testEnv = env();
  const { job } = await ownerCreate(testEnv, { world: "private", media_requirements: { count: 12 } });
  const path = "/public/api/jobs/" + job.id;
  const detail = await call(testEnv, path);
  const anonymous = detail.headers.get("set-cookie").split(";", 1)[0];
  const blocked = await call(testEnv, path + "/apply", { headers: { cookie: anonymous } });
  assert.equal(blocked.status, 302);
  const login = new URL(blocked.headers.get("location"));
  assert.equal(login.origin, "https://www.mmdbkk.com");
  assert.match(login.pathname, /^\/sigil\/model\/login/);
  const cookie = await anonymousCookie(testEnv);
  assert.equal((await call(testEnv, path + "/apply", { headers: { cookie } })).status, 403);
  const reveal = await call(testEnv, path + "/reveal", { method: "POST", headers: { cookie } });
  assert.equal(reveal.status, 303);
  const revealed = cookie + "; " + reveal.headers.get("set-cookie").split(";", 1)[0];
  const apply = await call(testEnv, path + "/apply", { headers: { cookie: revealed } });
  assert.equal(apply.status, 200);
  assert.match(await apply.text(), /แนะนำไม่เกิน 8 รูป/);
});

test("ordinary landing, detail and application use one shared CTA for anonymous and verified Model sessions", async () => {
  const testEnv = env();
  const created = await ownerCreate(testEnv, { world: "public", listing_kind: "recruitment", confidentiality: false, brief: "งานอีเวนต์ตามโจทย์ลูกค้า" });
  const path = "/public/api/jobs/" + created.job.id;
  const firstDetail = await call(testEnv, path);
  const visitorCookie = firstDetail.headers.get("set-cookie").split(";", 1)[0];
  const modelCookie = await anonymousCookie(testEnv);
  let externalCalls = 0;
  testEnv.MODEL_AUTH = { fetch: async () => { externalCalls += 1; return Response.json({ ok: false }, { status: 503 }); } };
  for (const cookie of [visitorCookie, modelCookie]) {
    const landing = await worker.fetch(new Request(created.job.broadcast_url, { headers: { cookie } }), testEnv);
    assert.equal(landing.status, 200);
    const landingHtml = await landing.text();
    assert.match(landingHtml, /<a href="[^"]+">สนใจส่งงานและฝากโปรไฟล์(?:\s*<span aria-hidden="true">[^<]*<\/span>)?<\/a>/);
    const detail = await call(testEnv, path, { headers: { cookie } });
    assert.equal(detail.status, 200);
    const detailHtml = await detail.text();
    assert.match(detailHtml, /data-interest-cta[^>]*>สนใจส่งงานและฝากโปรไฟล์<\/a>/);
    const form = await call(testEnv, path + "/apply", { headers: { cookie } });
    assert.equal(form.status, 200);
    const formHtml = await form.text();
    assert.match(formHtml, /<button class="primary" type="submit">สนใจส่งงานและฝากโปรไฟล์<\/button>/);
    for (const markup of [landingHtml, detailHtml, formHtml]) {
      assert.doesNotMatch(markup, /ฝากลงชื่อ และส่งรูปโปรไฟล์|สนใจส่งงานและเพิ่มโปรไฟล์|สนใจส่งงานหรืออัพเดทโปรไฟล์/);
    }
  }
  assert.equal(externalCalls, 0, "rendering the shared CTA does not add a Model lookup or classification request");
});

test("explicit venue round-trips separately from district and is escaped in job detail and short landing", async () => {
  const testEnv = env();
  const venue = 'ห้อง <Garden> & "A"';
  const escapedVenue = "ห้อง &lt;Garden&gt; &amp; &quot;A&quot;";
  const created = await ownerCreate(testEnv, {
    world: "public", listing_kind: "recruitment", confidentiality: false,
    brief: "งานอีเวนต์ตามโจทย์ลูกค้า", area: "สาทร", venue_name: "  " + venue + "\n ", compensation: "3,500",
  });
  assert.equal(created.job.public.area, "สาทร");
  assert.equal(created.job.public.venue_name, venue);
  const data = await (await call(testEnv, "/public/api/jobs/data")).json();
  assert.equal(data.jobs.find(job => job.id === created.job.id).venue_name, venue);
  const stored = await testEnv.PUBLIC_ACCESS_EVIDENCE.get("public-job-board/v2/jobs/" + created.job.id + ".json");
  assert.equal(JSON.parse(await stored.text()).public.venue_name, venue);
  const detail = await call(testEnv, "/public/api/jobs/" + created.job.id);
  const detailHtml = await detail.text();
  const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  const landingHtml = await landing.text();
  for (const markup of [detailHtml, landingHtml]) {
    assert.match(markup, /<dt>เขต<\/dt><dd>สาทร<\/dd>/);
    assert.ok(markup.includes("<dt>ชื่อสถานที่</dt><dd>" + escapedVenue + "</dd>"));
    assert.doesNotMatch(markup, /<dt>พื้นที่<\/dt>|<Garden>/);
  }
  assert.match(detailHtml, /<dt>ค่าตอบแทน \(ถึงตัว\)<\/dt><dd>3,500<\/dd>/);
  assert.match(landingHtml, /<span>ค่าตอบแทน \(ถึงตัว\)<\/span><strong>3,500<\/strong>/);
});

test("missing venue uses an honest fallback for new and pre-existing job records", async () => {
  for (const legacy of [false, true]) {
    const testEnv = env();
    const created = await ownerCreate(testEnv, {
      world: "public", listing_kind: "recruitment", confidentiality: false,
      brief: "งานตามโจทย์ลูกค้า ย่านสาทร", area: "สาทร",
    });
    assert.equal(created.job.public.venue_name, "");
    if (legacy) {
      const job = structuredClone(created.job);
      delete job.public.venue_name;
      await testEnv.PUBLIC_ACCESS_EVIDENCE.put("public-job-board/v2/jobs/" + job.id + ".json", JSON.stringify(job));
    }
    const detail = await call(testEnv, "/public/api/jobs/" + created.job.id);
    const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
    for (const markup of [await detail.text(), await landing.text()]) {
      assert.match(markup, /<dt>เขต<\/dt><dd>สาทร<\/dd>/);
      assert.match(markup, /<dt>ชื่อสถานที่<\/dt><dd>แจ้งภายหลัง<\/dd>/);
      assert.doesNotMatch(markup, /<dt>ชื่อสถานที่<\/dt><dd>สาทร<\/dd>/);
    }
  }
});

for (const scenario of [
  { name: "recruitment", id: "JOB-20261214-F7CC26695601", listing_kind: "recruitment" },
  { name: "direct ordinary job", id: "JOB-20261214-4B0C9E512589", listing_kind: "job", application_entry_mode: "direct" },
  { name: "direct ordinary job with existing Model session", id: "JOB-20261214-4B0C9E512589", listing_kind: "job", application_entry_mode: "direct", verified: true },
]) test(`broadcast ${scenario.name} applicant finishes the embedded form and appears in the owner queue`, async () => {
  const testEnv = env();
  const { id } = scenario;
  const created = await ownerCreate(testEnv, {
    ...scenario, world: "public", confidentiality: true,
    title: "งานทดสอบ", brief: "งานทดสอบ", date: "ศุกร์ 18 ธค 69", time: "20.00",
    duration: "5", area: "สาทร", compensation: "3,500", customer_count: 3,
    media_requirements: { count: 6 },
  });
  assert.equal(created.job.broadcast_url, "https://mmdbkk.com/j/" + id.slice(-12));
  const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  assert.equal(landing.status, 200);
  const landingHtml = await landing.text();
  const href = landingHtml.match(/<a href="([^"]+)">สนใจส่งงานและฝากโปรไฟล์/)[1];
  assert.equal(href, "https://sigil.mmdbkk.com/public/api/jobs/" + id);
  const existingCookie = scenario.verified ? await anonymousCookie(testEnv) : "";
  const detail = await worker.fetch(new Request(href, { headers: { cookie: existingCookie } }), testEnv);
  assert.equal(detail.status, 200);
  const cookie = existingCookie || detail.headers.get("set-cookie").split(";", 1)[0];
  const detailHtml = await detail.text();
  const inlineJob = scenario.listing_kind === "job";
  let formHtml = detailHtml;
  if (!inlineJob) {
    const applyPath = detailHtml.match(/data-interest-cta href="([^"]+)"/)[1];
    assert.equal(applyPath, "/public/api/jobs/" + id + "/apply");
    const apply = await call(testEnv, applyPath, { headers: { cookie } });
    assert.equal(apply.status, 200);
    formHtml = await apply.text();
  }
  const { JSDOM } = await import("jsdom");
  const dom = new JSDOM(formHtml, { url: href, runScripts: "outside-only" });
  const doc = dom.window.document;
  assert.equal(doc.querySelectorAll("main").length, 1);
  assert.equal(doc.querySelectorAll("h1").length, 1);
  assert.equal(doc.querySelectorAll("[data-short-interest]").length, 1);
  for (const name of ["age", "height_cm", "weight_kg", "area", "available_at", "referral"]) {
    assert.equal(Boolean(doc.querySelector('[data-short-interest] [name="' + name + '"]')), !inlineJob);
  }
  if (inlineJob) {
    const panel = doc.querySelector("[data-job-inline-interest]");
    assert.equal(panel.open, false);
    const cta = panel.querySelector("summary[data-interest-cta]");
    assert.equal(cta.hasAttribute("href"), false);
    assert.equal(doc.querySelectorAll('a[href$="/apply"]').length, 0);
    cta.click();
    assert.equal(panel.open, true, "the primary action opens the form on the same page");
    assert.equal(dom.window.location.href, href);
    assert.equal(doc.querySelector("[data-short-interest] details"), null, "media is visible without a second disclosure");
    const support = doc.querySelector(".jd-support");
    for (const slot of [9, 10]) {
      const input = support.querySelector('[data-slot="' + slot + '"]');
      assert.equal(input.required, false);
      assert.equal(input.closest("details:not([open])"), null);
    }
    const message = doc.querySelector('textarea[name="customer_message"]');
    assert.equal(message.closest("label").textContent, "ต้องการเขียนบอกอะไรกับลูกค้าที่กำลังดูรูปคุณอยู่");
    assert.equal(message.required, false);
    assert.equal(message.maxLength, 500);
    assert.ok(doc.querySelector(".jd-photos").compareDocumentPosition(support) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.ok(support.compareDocumentPosition(message) & dom.window.Node.DOCUMENT_POSITION_FOLLOWING);
    assert.equal(doc.querySelector("[data-job-reassurance]"), null);
    panel.open = false;
    dom.window.history.replaceState(null, "", href + "#job-interest");
    dom.window.eval(doc.querySelector("[data-inline-interest-open]").textContent);
    assert.equal(panel.open, true, "an old apply URL opens this same light response");
    const oldApply = await call(testEnv, "/public/api/jobs/" + id + "/apply", { headers: { cookie } });
    assert.equal(oldApply.status, 303);
    assert.equal(oldApply.headers.get("location"), "/public/api/jobs/" + id + "#job-interest");
  } else {
    assert.equal(doc.querySelector("[data-job-inline-interest]"), null);
    assert.equal(doc.querySelector('[name="available_at"]').required, true);
    assert.equal(doc.querySelector('[name="customer_message"]'), null, "recruitment retains its existing full form");
  }
  dom.window.close();
  const script = [...formHtml.matchAll(/<script>([\s\S]*?)<\/script>/g)]
    .map(match => match[1]).find(value => value.includes("function mountShortInterest"));
  assert.ok(script, "actual embedded form submit script is present");

  // Minimal DOM event harness, running the actual embedded client script
  // against the Worker, without LINE accounts, external network, or real data.
  const control = extra => ({
    disabled: false, events: {}, ...extra,
    addEventListener(type, handler) { this.events[type] = handler; },
  });
  const status = { textContent: "" };
  const submit = control({ textContent: "สนใจส่งงานและฝากโปรไฟล์" });
  const bulk = control();
  const customerMessage = control();
  const slots = Array.from({ length: 10 }, (_, i) => {
    const preview = { hidden: true };
    return control({
      dataset: { slot: String(i + 1) }, files: [], preview,
      parentElement: { querySelector: () => preview },
    });
  });
  const form = control({
    dataset: inlineJob ? { jobReply: "true" } : {},
    querySelector(selector) {
      if (selector === "button[type=submit]") return submit;
      if (selector === "[data-bulk]") return bulk;
      const match = selector.match(/^\[data-slot="(\d+)"\]$/);
      return match ? slots[Number(match[1]) - 1] : null;
    },
    querySelectorAll(selector) {
      if (selector === "[data-slot]") return slots;
      if (selector === "input, select, textarea") return [...slots, bulk, ...(inlineJob ? [customerMessage] : [])];
      return [];
    },
  });
  const values = {
    nickname: "QA Broadcast", line_id: "qa-broadcast", phone: "",
    ...(inlineJob ? { customer_message: scenario.verified ? "  " : '  ยินดีดูแลในงานนี้\nชอบพูดคุยเรื่อง <ดนตรี> & "ภาพยนตร์"  ', work_scope: "หมายเหตุเฉพาะงาน" } : {}),
    ...(inlineJob ? {} : { age: "27", height_cm: "180", weight_kg: "72", area: "สาทร",
      available_at: "2026-12-18T20:00", work_scope: "งานอีเวนต์" }),
    referral: "", share_profile_consent: "on",
  };
  const requests = [];
  const context = {
    document: { querySelector: selector => selector === "[data-short-interest]" ? form : status },
    FormData: class { get(key) { return values[key] ?? null; } },
    URL: { createObjectURL: () => "blob:qa-photo", revokeObjectURL() {} },
    addEventListener() {},
    fetch: async (url, options) => {
      const target = new URL(url, "https://sigil.mmdbkk.com");
      const headers = new Headers(options.headers);
      headers.set("cookie", cookie);
      const response = await worker.fetch(new Request(target, { ...options, headers }), testEnv);
      requests.push({ method: options.method, path: target.pathname, status: response.status });
      return response;
    },
  };
  runInNewContext(script, context);
  const click = () => form.events.submit({ preventDefault() {} });
  await click();
  assert.match(status.textContent, /เพิ่มรูปปัจจุบัน/);
  assert.equal(requests.length, 0);
  const photo = new Blob([Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+X4dsAAAAASUVORK5CYII=", "base64")], { type: "image/png" });
  bulk.files = [photo, photo];
  bulk.events.change({ target: bulk });
  assert.equal(slots[0].preview.hidden, false);
  assert.equal(slots[1].preview.hidden, false);
  await click();
  assert.match(status.textContent, inlineJob ? /ได้รับข้อมูลและรูปสำหรับงานนี้แล้ว/ : /ได้รับโปรไฟล์และเวลาที่พร้อมแล้วครับ/);
  assert.equal(submit.textContent, inlineJob ? "ส่งงานแล้ว" : "ส่งข้อมูลแล้ว");
  assert.equal(submit.disabled, true);
  if (inlineJob) assert.equal(customerMessage.disabled, true, "submitted customer message cannot be edited accidentally");
  assert.deepEqual(requests.map(item => item.status), [201, 200, 200, 200, 200, 200]);
  await click();
  assert.equal(requests.length, 6, "completed form cannot submit twice");

  const ownerPath = "/public/api/jobs/internal/jobs/" + id + "/candidates";
  assert.equal((await call(testEnv, ownerPath)).status, 403);
  const ownerHeaders = { "x-internal-token": "owner-test-token" };
  const response = await call(testEnv, ownerPath, { headers: ownerHeaders });
  assert.equal(response.status, 200);
  const { candidates } = await response.json();
  assert.equal(candidates.length, 1);
  const candidate = candidates[0];
  assert.equal(candidate.job_id, id);
  assert.equal(candidate.identity.identity_class, scenario.verified ? "VERIFIED_LINE_MODEL" : "UNVERIFIED_CANDIDATE");
  assert.equal(candidate.identity.verified_model_record_id, scenario.verified ? "rec12345678901234" : null);
  assert.equal(candidate.controls.auto_bind, false);
  assert.equal(candidate.applicant.nickname, "QA Broadcast");
  assert.equal(candidate.applicant.line_id, "qa-broadcast");
  assert.equal(candidate.applicant.customer_message, inlineJob && !scenario.verified ? values.customer_message.trim() : undefined);
  assert.equal(candidate.applicant.work_scope, inlineJob ? "หมายเหตุเฉพาะงาน" : "งานอีเวนต์", "customer message stays separate from work notes");
  assert.equal(candidate.applicant.available_at, inlineJob ? undefined : "2026-12-18T20:00+07:00");
  if (inlineJob) {
    for (const field of ["age", "height_cm", "weight_kg", "area"]) assert.equal(candidate.applicant[field], undefined);
    const returned = await call(testEnv, "/public/api/jobs/" + id, { headers: { cookie } });
    const receiptHtml = await returned.text();
    assert.equal(returned.status, 200);
    assert.match(receiptHtml, /data-job-submitted/);
    assert.match(receiptHtml, /ส่งงานแล้ว/);
    assert.doesNotMatch(receiptHtml, /data-short-interest/);
    assert.match(receiptHtml, new RegExp('data-telegram-application="' + candidate.application_ref + '"'));
  }
  assert.equal(candidate.applicant.share_profile_consent, true);
  assert.equal(candidate.submission_status, "submitted");
  assert.equal(candidate.workflow_status, "candidate_pending_owner");
  assert.equal(candidate.media_status, "media_received");
  assert.equal(candidate.uploads.length, 2);
  assert.equal([...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].filter(key => key.includes("/private-media/")).length, 2);
  const duplicate = await call(testEnv, "/public/api/jobs/" + id + "/interest", {
    method: "POST", headers: { cookie }, body: { form_version: "job-interest-short-v1" },
  });
  assert.equal(duplicate.status, 409);
  const decision = await call(testEnv, ownerPath + "/" + candidate.application_ref + "/decision", {
    method: "POST", headers: ownerHeaders, body: { decision: "approve" },
  });
  assert.equal(decision.status, 200);
  const outcome = await decision.json();
  assert.equal(outcome.application.workflow_status, "owner_approved");
  assert.deepEqual(outcome.side_effects, { model_created: false, booked: false, rated: false, customer_replied: false });
});

test("validated exact-job model handoff writes a durable privacy-safe receipt", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { id: "JOB-20261001-HANDOFF1", world: "public", confidentiality: false });

  const response = await call(testEnv, "/public/api/jobs/JOB-20261001-HANDOFF1?mmd_job_board_handoff=real-signed-token-placeholder");
  assert.equal(response.status, 303, await response.text());

  const receiptKeys = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].filter((key) => key.includes("/handoffs/"));
  assert.equal(receiptKeys.length, 1);
  const receipt = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(receiptKeys[0]).bytes));
  assert.equal(receipt.schema, "mmd_public_job_board_v2.model_handoff_receipt");
  assert.equal(receipt.model_record_id, "rec12345678901234");
  assert.equal(receipt.job_id, "JOB-20261001-HANDOFF1");
  assert.equal(receipt.target_path, "/public/api/jobs/JOB-20261001-HANDOFF1");
  assert.match(receipt.receipt_ref, /^handoff_[a-f0-9]{24}$/);
  assert.equal(JSON.stringify(receipt).includes("real-signed-token-placeholder"), false);
  assert.equal(JSON.stringify(receipt).includes("line_user_id"), false);

  const owner = await call(testEnv, "/public/api/jobs/internal/handoffs?model_record_id=rec12345678901234&job_id=JOB-20261001-HANDOFF1", {
    headers: { "x-internal-token": "owner-test-token" },
  });
  const ownerBody = await owner.json();
  assert.equal(owner.status, 200, JSON.stringify(ownerBody));
  assert.equal(ownerBody.handoffs.length, 1);
  assert.equal(ownerBody.handoffs[0].receipt_ref, receipt.receipt_ref);
});

test("validated handoff mirrors a safe audit row when Airtable is configured", async () => {
  let captured = null;
  const testEnv = env({
    AIRTABLE_API_KEY: "pat-test",
    AIRTABLE_BASE_ID: "app-test",
    AIRTABLE_HTTP: {
      fetch: async (url, init) => {
        captured = { url: String(url), body: JSON.parse(init.body), authorization: init.headers.authorization };
        return Response.json({ id: "recAudit" }, { status: 200 });
      },
    },
  });

  const response = await call(testEnv, "/public/api/jobs/JOB-20261001-AUDIT1?mmd_job_board_handoff=real-signed-token-placeholder");
  assert.equal(response.status, 303, await response.text());
  assert.ok(captured);
  assert.match(captured.url, /System%20%E2%80%94%20Access%20Log$/);
  assert.equal(captured.authorization, "Bearer pat-test");
  assert.equal(captured.body.typecast, false);
  assert.equal(captured.body.fields.Action, "model_job_board_handoff_validated");
  assert.equal(captured.body.fields.Target, "JOB-20261001-AUDIT1");
  assert.equal(captured.body.fields.Result, "success");
  assert.equal(captured.body.fields.Actor, "public_access_worker");
  assert.equal(captured.body.fields["Identity Ref"], "rec12345678901234");
  assert.match(captured.body.fields["Event ID"], /^handoff_[a-f0-9]{24}$/);
  assert.doesNotMatch(JSON.stringify(captured.body), /real-signed-token-placeholder|line_user_id|cookie/i);
});

test("handoff receipt write failure never blocks an already validated Model", async () => {
  const testEnv = env();
  const originalPut = testEnv.PUBLIC_ACCESS_EVIDENCE.put.bind(testEnv.PUBLIC_ACCESS_EVIDENCE);
  testEnv.PUBLIC_ACCESS_EVIDENCE.put = async (key, value, options) => {
    if (key.includes("/handoffs/")) throw new Error("audit_store_unavailable");
    return originalPut(key, value, options);
  };
  const response = await call(testEnv, "/public/api/jobs?mmd_job_board_handoff=real-signed-token-placeholder");
  assert.equal(response.status, 303, await response.text());
  assert.ok(response.headers.get("set-cookie")?.includes("mmd_pjb_model_v2="));
});

test("free-form Per brief maps to the Public Job Board V2 contract", () => {
  const parsed = parsePublicJobBriefV2("งาน กินข้าว ลูกค้าเกย์ผู้ใหญ่ ขอหล่อ สูงหุ่นดี มีโปรไฟล์\n⏳ งาน 3 ชม.\n🏡 พฤ 1 ต.ค. 20:00 ย่านสุขุมวิท\n💰 10,000 ถึงตัว\n👤 ลูกค้า 1 ท่าน ร้านมีห้องส่วนตัว ไม่ล่วงเกิน 🔐\n🍌 ส่งด่วน รูปเดี่ยว 8 รูป");
  assert.equal(parsed.category, "dining");
  assert.equal(parsed.duration, "3 ชั่วโมง");
  assert.equal(parsed.time, "20:00");
  assert.equal(parsed.area, "สุขุมวิท");
  assert.equal(parsed.compensation, "10,000 ถึงตัว");
  assert.equal(parsed.customer_count, 1);
  assert.equal(parsed.customer_gender, "unspecified");
  assert.equal(parsed.confidentiality, true);
  assert.equal(parsed.media_requirements.count, 8);
});

test("confidentiality does not turn a Public MMD job into SIGIL Private", () => {
  const job = createJobRecord({
    id: "JOB-20260928-PUBLIC-CONF",
    status: "published",
    world: "public",
    confidentiality: true,
    brief: "งานกินข้าว 🔐\n⏳ งาน 3 ชม.\n🏡 พฤ 1 ต.ค. 20:00 ย่านสุขุมวิท\n💰 12,000 ถึงตัว",
  });
  assert.equal(job.public.world, "public");
  assert.equal(job.public.confidentiality, true);
});

test("explicit customer gender is structured without using orientation", () => {
  const male = parsePublicJobBriefV2("งานอีเวนต์\n👤 ลูกค้า 1 ท่าน ผู้ชาย\n💰 8,000 บาท\n🍌 รูปเดี่ยว 1 รูป");
  const female = parsePublicJobBriefV2("งานอีเวนต์\n👤 ลูกค้า 1 ท่าน ผู้หญิง\n💰 8,000 บาท\n🍌 รูปเดี่ยว 1 รูป");
  const couple = parsePublicJobBriefV2("งานอีเวนต์\n👤 ลูกค้า คู่ชายหญิง\n💰 8,000 บาท\n🍌 รูปเดี่ยว 1 รูป");
  assert.equal(male.customer_gender, "male");
  assert.equal(female.customer_gender, "female");
  assert.equal(couple.customer_gender, "couple");
});

test("runtime fails closed without durable R2 or a strong signing secret", async () => {
  let response = await call({ PUBLIC_JOB_BOARD_SIGNING_SECRET: "local-test-signing-secret-32-characters" }, "/public/api/jobs");
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "public_job_board_store_unavailable");
  response = await call({ PUBLIC_ACCESS_EVIDENCE: new MemoryR2(), PUBLIC_JOB_BOARD_SIGNING_SECRET: "short", MODEL_AUTH: env().MODEL_AUTH }, "/public/api/jobs?mmd_job_board_handoff=test-handoff");
  assert.equal(response.status, 503);
  assert.equal((await response.json()).error, "public_job_board_signing_unavailable");
});

test("owner short link renders a Curated job-first landing", async () => {
  const testEnv = env();
  const created = await ownerCreate(testEnv, { id: "JOB-20261001-A1B2C3D4E5F6", world: "public", confidentiality: true });
  assert.equal(created.job.broadcast_url, "https://mmdbkk.com/j/A1B2C3D4E5F6");

  const short = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  assert.equal(short.status, 200);
  assert.equal(short.headers.get("x-mmd-job-short-link"), "v2");
  const page = await short.text();
  assert.match(page, /CURATED · CONFIDENTIAL/);
  assert.match(page, /สนใจส่งงานและฝากโปรไฟล์/);
  assert.match(page, /อ่านรายละเอียดและเงื่อนไขก่อนส่งความสนใจ/);
  assert.doesNotMatch(page, /t\.me\/per_mmd/);
  assert.doesNotMatch(page, /LINE ใช้ยืนยันตัวตน|ยืนยันตัวตน/);
  assert.doesNotMatch(page.replace(/<(style|script)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ""), /PRIVATE JOB|SIGIL · PRIVATE JOB/);
  assert.match(page, /https:\/\/miniapp\.line\.me\/2010864854-N34SgCqq\//);
  assert.match(page, /intent=job_board/);
  assert.match(page, new RegExp(created.job.id));
  assert.doesNotMatch(page, /MY MODEL \| Welcome|สวัสดีครับ|ยินดีที่ได้รู้จัก/);
  assert.match(page, /og:image/i);
  assert.match(page, /twitter:image/i);
  assert.match(page, /summary_large_image/i);
  assert.match(page, /HYPE%20Ner%20Job-p-1080\.png/);
  assert.match(page, /og:image:type" content="image\/png"/);
  assert.doesNotMatch(page, /HYPE%20Ner%20Job\.webp/);
  assert.match(page, /data-mmd-job-miniapp-handoff="v1"/);
  assert.match(page, /window\.location\.replace\(target\)/);
  assert.match(page, /miniapp\.line\.me\/2010864854-N34SgCqq/);

  const direct = await call(testEnv, "/public/api/jobs");
  assert.equal(direct.status, 200);
  const publicDetail = await call(testEnv, `/public/api/jobs/${created.job.id}`);
  assert.equal(publicDetail.status, 200);
  assert.match(await publicDetail.text(), /10,000 ถึงตัว/);
  const application = await call(testEnv, `/public/api/jobs/${created.job.id}/apply`);
  assert.equal(application.status, 302);
  const login = new URL(application.headers.get("location"));
  assert.equal(login.origin, "https://www.mmdbkk.com");
  assert.equal(login.pathname, "/sigil/model/login");
  assert.equal(login.searchParams.get("intent"), "job_board");
});

test("branded short link renders an existing canonical job created before aliases existed", async () => {
  const testEnv = env();
  const job = createJobRecord({
    id: "JOB-20260928-3DE86201F471",
    status: "published",
    brief: "งานกินข้าว\n⏳ งาน 3 ชม.\n🏡 พฤ 1 ต.ค. 20:00 ย่านสุขุมวิท\n💰 12,000 ถึงตัว",
  }, new Date("2026-09-28T12:00:00.000Z"));
  await testEnv.PUBLIC_ACCESS_EVIDENCE.put(
    "public-job-board/v2/jobs/JOB-20260928-3DE86201F471.json",
    JSON.stringify(job),
  );

  const response = await worker.fetch(new Request("https://mmdbkk.com/j/3DE86201F471"), testEnv);
  assert.equal(response.status, 200);
  const page = await response.text();
  assert.match(page, /JOB-20260928-3DE86201F471/);
  assert.match(page, /สุขุมวิท/);
  assert.match(page, /miniapp\.line\.me\/2010864854-N34SgCqq/);
  assert.match(page, /CURATED · CONFIDENTIAL/);
  assert.doesNotMatch(page.replace(/<(style|script)[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, ""), /PRIVATE JOB|SIGIL · PRIVATE JOB/);
  assert.doesNotMatch(page, /สวัสดีครับ|ยินดีที่ได้รู้จัก/);
  assert.match(page, /data-mmd-job-miniapp-handoff="v1"/);
  assert.match(page, /window\.location\.replace\(target\)/);
});

test("Curated job board keeps Public plus Private in one feed", async () => {
  const testEnv = env();
  const created = await ownerCreate(testEnv);
  assert.equal(created.job.public.title, "กินข้าว ลูกค้าเกย์ผู้ใหญ่ ขอหล่อ สูงหุ่นดี มีโปรไฟล์");
  assert.equal(created.job.public.area, "สุขุมวิท");
  assert.equal(created.job.public.compensation, "10,000 ถึงตัว");
  const cookie = await anonymousCookie(testEnv);
  const response = await call(testEnv, "/public/api/jobs", { headers: { cookie } });
  const html = await response.text();
  assert.equal(response.status, 200);
  assert.match(html, /โอกาสร่วมงานที่ตรงกับคุณ/);
  assert.ok(html.includes(MMD_2027_LOGO));
  assert.match(html, /Public และ Private/);
  assert.match(html, /งานที่เปิดรับ · PUBLIC \+ PRIVATE/);
  assert.match(html, /PRIVATE JOB/);
  assert.match(html, /แตะเพื่อดูรายละเอียด/);
  const copy = visibleText(html);
  for (const banned of ["Verify", "ยืนยันตัวตน", "Bind", "Candidate", "Identity review", "สมัครสมาชิก"]) assert.doesNotMatch(copy, new RegExp(banned, "i"));
  assert.doesNotMatch(html, /source_brief|owner_note|private-media/);
});

test("Model interest opens the compact form while existing fast-lane API remains valid", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const gate = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01", { headers: { cookie } });
  const gateHtml = await gate.text();
  assert.match(gateHtml, /รายละเอียดของงานนี้จะยังไม่แสดงบนหน้ารวมครับ/);
  assert.doesNotMatch(gateHtml, /ลูกค้าเกย์ผู้ใหญ่|สุขุมวิท|10,000/);

  const reveal = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/reveal", { method: "POST", headers: { cookie } });
  assert.equal(reveal.status, 303);
  const openedCookie = `${cookie}; ${reveal.headers.get("set-cookie").split(";", 1)[0]}`;
  const detail = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01", { headers: { cookie: openedCookie } });
  const detailHtml = await detail.text();
  assert.match(detailHtml, /<h1>กินข้าว ลูกค้าเกย์ผู้ใหญ่ ขอหล่อ สูงหุ่นดี มีโปรไฟล์<\/h1>/);
  assert.match(detailHtml, /data-interest-cta[^>]*>สนใจส่งงานและฝากโปรไฟล์<\/a>/);

  const apply = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/apply", { headers: { cookie: openedCookie } });
  const applyHtml = await apply.text();
  assert.match(applyHtml, /data-short-interest/);
  assert.match(applyHtml, /ชื่อเล่น/);
  assert.match(applyHtml, /LINE หรือเบอร์โทรอย่างใดอย่างหนึ่ง/);
  assert.equal((applyHtml.match(/data-slot="\d+"/g) || []).length, 10);
  assert.doesNotMatch(applyHtml, /เพศสภาพ|รับงานกับลูกค้า|apply\/public-model/);
  assert.doesNotMatch(applyHtml, /Verify|ยืนยันตัวตน|Identity review|สมัครสมาชิก/i);

  const interested = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/interest", {
    method: "POST",
    headers: { cookie: openedCookie },
    body: { fast_lane: true },
  });
  const result = await interested.json();
  assert.equal(interested.status, 201, JSON.stringify(result));
  assert.equal(result.fast_lane, true);
  assert.equal(result.model_record_id, "rec12345678901234");
  const key = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find((item) => item.endsWith(`/${result.application_ref}.json`));
  const application = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(key).bytes));
  assert.equal(application.submission_status, "submitted");
  assert.equal(application.workflow_status, "candidate_pending_owner");
  assert.equal(application.applicant.fast_lane, true);
});

test("Public and Private share one feed while Private teaser leaks no sensitive detail", async () => {
  const testEnv = env();
  const { job } = await ownerCreate(testEnv, { budget_disclosure_approved: true, customer_gender: "male", venue_name: "PRIVATE-VENUE-FIXTURE" });
  await ownerCreate(testEnv, { id: "JOB-20261001-PUBLIC1", world: "public", confidentiality: false, brief: "งานอีเวนต์ ขอคนมีโปรไฟล์\n⏳ งาน 4 ชม.\n🏡 ศ 2 ต.ค. 18:00 ย่านสาทร\n💰 6,000 บาท\n🍌 รูปเดี่ยว 1 รูป" });
  const cookie = await anonymousCookie(testEnv);
  const response = await call(testEnv, "/public/api/jobs", { headers: { cookie } });
  const page = await response.text();
  assert.match(page, /งานที่เปิดรับ · PUBLIC \+ PRIVATE/);
  assert.match(page, /PUBLIC JOB/);
  assert.match(page, /PRIVATE JOB/);
  assert.doesNotMatch(visibleText(page), /🔒|🔐/);
  assert.match(page, /ดูรายละเอียดงาน/);
  assert.match(page, /ดูงาน Private · 10,000 ถึงตัว/);
  assert.doesNotMatch(page, /BUDGET · 10,000|ลูกค้า · ชาย|ลูกค้าเกย์ผู้ใหญ่|PRIVATE-VENUE-FIXTURE/);

  const data = await (await call(testEnv, "/public/api/jobs/data", { headers: { cookie } })).json();
  const privateJob = data.jobs.find((job) => job.world === "private");
  assert.equal(privateJob.compensation, "10,000 ถึงตัว");
  assert.equal(privateJob.title, "PRIVATE JOB");
  assert.equal(privateJob.date, "");
  assert.equal(privateJob.time, "");
  assert.equal(privateJob.area, "");
  assert.equal(privateJob.venue_name, "");
  assert.equal(privateJob.customer_count, null);
  assert.equal(privateJob.customer_gender, "unspecified");
  const landing = await worker.fetch(new Request(job.broadcast_url), testEnv);
  assert.doesNotMatch(await landing.text(), /PRIVATE-VENUE-FIXTURE/);
  const gate = await call(testEnv, "/public/api/jobs/" + job.id, { headers: { cookie } });
  assert.doesNotMatch(await gate.text(), /PRIVATE-VENUE-FIXTURE/);
  const reveal = await call(testEnv, "/public/api/jobs/" + job.id + "/reveal", { method: "POST", headers: { cookie } });
  assert.equal(reveal.status, 303);
  const revealedCookie = cookie + "; " + reveal.headers.get("set-cookie").split(";", 1)[0];
  const detail = await call(testEnv, "/public/api/jobs/" + job.id, { headers: { cookie: revealedCookie } });
  assert.match(await detail.text(), /<dt>ชื่อสถานที่<\/dt><dd>PRIVATE-VENUE-FIXTURE<\/dd>/);
});

test("Private reveal is server-issued and pause invalidates an opened link immediately", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { budget_disclosure_approved: true });
  const cookie = await anonymousCookie(testEnv);
  const blockedApply = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/apply", { headers: { cookie } });
  assert.equal(blockedApply.status, 403);
  const reveal = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/reveal", { method: "POST", headers: { cookie } });
  const openedCookie = `${cookie}; ${reveal.headers.get("set-cookie").split(";", 1)[0]}`;
  assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01", { headers: { cookie: openedCookie } })).status, 200);
  const paused = await call(testEnv, "/public/api/jobs/internal/jobs/JOB-20261001-DEMO01/status", { method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { status: "paused" } });
  assert.equal(paused.status, 200, await paused.text());
  assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01", { headers: { cookie: openedCookie } })).status, 404);
});

test("Private reveal token expires and returns to the redacted gate", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const issuedAt = Date.now();
  const reveal = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/reveal", { method: "POST", headers: { cookie } });
  const openedCookie = `${cookie}; ${reveal.headers.get("set-cookie").split(";", 1)[0]}`;
  const realNow = Date.now;
  try {
    Date.now = () => issuedAt + 31 * 60 * 1000;
    const detail = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01", { headers: { cookie: openedCookie } });
    const page = await detail.text();
    assert.equal(detail.status, 200);
    assert.match(page, /รายละเอียดของงานนี้จะยังไม่แสดงบนหน้ารวมครับ/);
    assert.doesNotMatch(page, /ลูกค้าเกย์ผู้ใหญ่/);
    assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/apply", { headers: { cookie: openedCookie } })).status, 403);
  } finally { Date.now = realNow; }
});

test("anonymous viewer summaries trigger owner alerts without storing direct identity and remain owner-controlled", async () => {
  const alerts = [];
  const testEnv = env({ PUBLIC_JOB_OWNER_ALERTS: { fetch: async (_url, init) => { alerts.push(JSON.parse(init.body)); return new Response(null, { status: 202 }); } } });
  for (const id of ["JOB-20261001-PRIV01", "JOB-20261001-PRIV02", "JOB-20261001-PRIV03"]) await ownerCreate(testEnv, { id, world: "private", confidentiality: true });
  const cookie = await anonymousCookie(testEnv);
  for (const id of ["JOB-20261001-PRIV01", "JOB-20261001-PRIV02", "JOB-20261001-PRIV03"]) {
    const opened = await call(testEnv, `/public/api/jobs/${id}/reveal`, { method: "POST", headers: { cookie } });
    assert.equal(opened.status, 303, await opened.text());
  }
  const viewerResponse = await call(testEnv, "/public/api/jobs/internal/viewers", { headers: { "x-internal-token": "owner-test-token" } });
  const viewers = (await viewerResponse.json()).viewers;
  assert.equal(viewerResponse.status, 200);
  assert.equal(viewers.length, 1);
  assert.equal(viewers[0].alert_level, "SUSPICIOUS");
  assert.equal(viewers[0].viewer_status, "interested_not_applied");
  assert.equal(Object.hasOwn(viewers[0], "ip"), false);
  assert.equal(Object.hasOwn(viewers[0], "line_id"), false);
  assert.equal(alerts.length, 1);
  assert.equal(Object.hasOwn(alerts[0], "events"), false);

  const ref = viewers[0].viewer_ref;
  const restricted = await call(testEnv, `/public/api/jobs/internal/viewers/${ref}/action`, { method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { action: "restrict_private" } });
  assert.equal(restricted.status, 200, await restricted.text());
  for (let i = 0; i < 3; i += 1) assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-PRIV01", { headers: { cookie } })).status, 404);
  const escalated = await call(testEnv, "/public/api/jobs/internal/viewers", { headers: { "x-internal-token": "owner-test-token" } });
  assert.equal((await escalated.json()).viewers[0].alert_level, "HIGH_RISK");
  assert.equal(alerts.length, 2);
  const unbanned = await call(testEnv, `/public/api/jobs/internal/viewers/${ref}/action`, { method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { action: "unban" } });
  assert.equal(unbanned.status, 200, await unbanned.text());
  assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-PRIV01", { headers: { cookie } })).status, 200);
});

test("brief reading time and CTA signals are stored as bounded anonymous events", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { id: "JOB-20261001-PUBLIC2", world: "public", confidentiality: false });
  const cookie = await anonymousCookie(testEnv);
  assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-PUBLIC2", { headers: { cookie } })).status, 200);
  const ping = await call(testEnv, "/public/api/jobs/events", { method: "POST", headers: { cookie }, body: { type: "read_ping", job_id: "JOB-20261001-PUBLIC2", read_seconds: 42 } });
  assert.equal(ping.status, 204, await ping.text());
  const owner = await call(testEnv, "/public/api/jobs/internal/viewers", { headers: { "x-internal-token": "owner-test-token" } });
  const viewers = (await owner.json()).viewers;
  const event = viewers[0].events.find((item) => item.type === "read_ping");
  assert.equal(event.read_seconds, 42);
  assert.equal(event.job_id, "JOB-20261001-PUBLIC2");
});

test("LIFF-verified model interest stays verified and duplicate interest is rejected", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const first = await interest(testEnv, cookie);
  const created = await first.json();
  assert.equal(first.status, 201);
  assert.equal(created.status, "received");
  assert.doesNotMatch(JSON.stringify(created), /candidate|identity|verify/i);
  const applicationKey = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find((key) => key.includes("/applications/"));
  const application = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(applicationKey).bytes));
  assert.equal(application.identity.identity_class, "VERIFIED_LINE_MODEL");
  assert.equal(application.identity.verified_model_record_id, "rec12345678901234");
  assert.equal(application.workflow_status, "existing_model_unbound");
  const second = await interest(testEnv, cookie);
  assert.equal(second.status, 409);
  assert.equal((await second.json()).error, "job_interest_already_exists");
});

test("verified model gate is authoritative for interest while owner binding stays manual", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const response = await interest(testEnv, cookie, { existing_model_claim: "MMD Model A" });
  const body = await response.json();
  assert.equal(response.status, 201, JSON.stringify(body));
  const key = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find((item) => item.includes("/applications/"));
  const application = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(key).bytes));
  assert.equal(application.identity.identity_class, "VERIFIED_LINE_MODEL");
  assert.equal(application.identity.verified_model_record_id, "rec12345678901234");
  assert.equal(application.workflow_status, "existing_model_unbound");
  assert.equal(application.controls.auto_bind, false);
  assert.equal(application.controls.auto_book, false);
});

test("upload grant is bound to job application slot and media remains private", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const created = await (await interest(testEnv, cookie)).json();
  const bytes = new Blob([new Uint8Array([1, 2, 3, 4])], { type: "image/jpeg" });
  const grantResponse = await call(testEnv, `/public/api/jobs/JOB-20261001-DEMO01/applications/${created.application_ref}/upload-grant`, { method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/jpeg", size: 4 } });
  const grant = await grantResponse.json();
  assert.equal(grantResponse.status, 200, JSON.stringify(grant));
  const upload = await call(testEnv, new URL(grant.upload.url, "https://sigil.mmdbkk.com").pathname + new URL(grant.upload.url, "https://sigil.mmdbkk.com").search, { method: "PUT", headers: { cookie, "content-type": "image/jpeg" }, body: bytes });
  const uploaded = await upload.json();
  assert.equal(upload.status, 200, JSON.stringify(uploaded));
  assert.equal(uploaded.private, true);
  assert.equal(Object.hasOwn(uploaded, "object_key"), false);
  const mediaKeys = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].filter((key) => key.includes("/private-media/"));
  assert.equal(mediaKeys.length, 1);
  assert.equal(mediaKeys[0].includes(created.application_ref), true);
});

test("upload contract rejects invalid MIME size slot payload and expired grants", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { media_requirements: { count: 1 } });
  const cookie = await anonymousCookie(testEnv);
  const created = await (await interest(testEnv, cookie)).json();
  const base = `/public/api/jobs/JOB-20261001-DEMO01/applications/${created.application_ref}/upload-grant`;
  assert.equal((await call(testEnv, base, { method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/gif", size: 3 } })).status, 415);
  assert.equal((await call(testEnv, base, { method: "POST", headers: { cookie }, body: { slot: 2, content_type: "image/png", size: 3 } })).status, 400);
  assert.equal((await call(testEnv, base, { method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/png", size: 10 * 1024 * 1024 + 1 } })).status, 400);
  let grant = await (await call(testEnv, base, { method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/png", size: 3 } })).json();
  let target = new URL(grant.upload.url, "https://sigil.mmdbkk.com");
  assert.equal((await call(testEnv, target.pathname + target.search, { method: "PUT", headers: { cookie, "content-type": "image/png" }, body: new Blob([new Uint8Array([1, 2])], { type: "image/png" }) })).status, 400);
  const realNow = Date.now;
  try {
    const issuedAt = realNow();
    grant = await (await call(testEnv, base, { method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/png", size: 3 } })).json();
    target = new URL(grant.upload.url, "https://sigil.mmdbkk.com");
    Date.now = () => issuedAt + 11 * 60 * 1000;
    assert.equal((await call(testEnv, target.pathname + target.search, { method: "PUT", headers: { cookie, "content-type": "image/png" }, body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" }) })).status, 401);
  } finally { Date.now = realNow; }
});

test("submission preserves self-described gender and customer scope without inference", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const created = await (await interest(testEnv, cookie)).json();
  for (let slot = 1; slot <= 2; slot += 1) {
    const grant = await (await call(testEnv, `/public/api/jobs/JOB-20261001-DEMO01/applications/${created.application_ref}/upload-grant`, { method: "POST", headers: { cookie }, body: { slot, content_type: "image/png", size: 3 } })).json();
    const target = new URL(grant.upload.url, "https://sigil.mmdbkk.com");
    const upload = await call(testEnv, target.pathname + target.search, { method: "PUT", headers: { cookie, "content-type": "image/png" }, body: new Blob([new Uint8Array([slot, 2, 3])], { type: "image/png" }) });
    assert.equal(upload.status, 200, await upload.text());
  }
  const submitted = await call(testEnv, `/public/api/jobs/JOB-20261001-DEMO01/applications/${created.application_ref}/submit`, { method: "POST", headers: { cookie }, body: { nickname: "เอ", age: 25, height_cm: 180, weight_kg: 70, profile: "งานแสดง", gender: "self_described", gender_note: "nonbinary", customer_scope: "both", work_scope: "งานสังคมและงานแสดง", unavailable_scope: "ไม่รับงานสัมผัสตัว", clothing_size: "M" } });
  const result = await submitted.json();
  assert.equal(submitted.status, 200, JSON.stringify(result));
  assert.equal(result.auto_bound, false);
  const key = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find((item) => item.endsWith(`/${created.application_ref}.json`));
  const application = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(key).bytes));
  assert.equal(application.applicant.gender, "self_described");
  assert.equal(application.applicant.gender_note, "nonbinary");
  assert.equal(application.applicant.customer_scope, "both");
  assert.equal(application.applicant.unavailable_scope, "ไม่รับงานสัมผัสตัว");
});

test("only owner decisions can bind and no decision auto-rates books or replies", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { media_requirements: { count: 1 } });
  const cookie = await anonymousCookie(testEnv);
  const created = await (await interest(testEnv, cookie)).json();
  const grant = await (await call(testEnv, `/public/api/jobs/JOB-20261001-DEMO01/applications/${created.application_ref}/upload-grant`, { method: "POST", headers: { cookie }, body: { slot: 1, content_type: "image/jpeg", size: 2 } })).json();
  const target = new URL(grant.upload.url, "https://sigil.mmdbkk.com");
  assert.equal((await call(testEnv, target.pathname + target.search, { method: "PUT", headers: { cookie, "content-type": "image/jpeg" }, body: new Blob([new Uint8Array([1, 2])], { type: "image/jpeg" }) })).status, 200);
  const submit = await call(testEnv, `/public/api/jobs/JOB-20261001-DEMO01/applications/${created.application_ref}/submit`, { method: "POST", headers: { cookie }, body: { nickname: "บี", age: 28, height_cm: 178, weight_kg: 68, gender: "male", customer_scope: "men", work_scope: "งานสังคม", unavailable_scope: "ไม่รับงานเกินบรีฟ" } });
  assert.equal(submit.status, 200, await submit.text());
  const unauthorized = await call(testEnv, `/public/api/jobs/internal/jobs/JOB-20261001-DEMO01/candidates/${created.application_ref}/decision`, { method: "POST", body: { decision: "bind_to_existing_model", model_record_id: "rec12345678901234" } });
  assert.equal(unauthorized.status, 403);
  const decision = await call(testEnv, `/public/api/jobs/internal/jobs/JOB-20261001-DEMO01/candidates/${created.application_ref}/decision`, { method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: { decision: "bind_to_existing_model", model_record_id: "rec12345678901234" } });
  const result = await decision.json();
  assert.equal(decision.status, 200, JSON.stringify(result));
  assert.equal(result.application.workflow_status, "bound_after_owner_review");
  assert.deepEqual(result.side_effects, { model_created: false, booked: false, rated: false, customer_replied: false });
});

test("draft paused closed and expired jobs never appear on the public board", async () => {
  for (const status of ["draft", "paused", "closed", "expired"]) {
    const record = createJobRecord({ id: `JOB-20261001-${status.toUpperCase()}`, status, brief: "งานอีเวนต์\n💰 5,000 บาท\n🍌 รูปเดี่ยว 1 รูป" });
    assert.equal(record.status, status);
  }
  const testEnv = env();
  await ownerCreate(testEnv, { status: "paused" });
  const cookie = await anonymousCookie(testEnv);
  const html = await (await call(testEnv, "/public/api/jobs", { headers: { cookie } })).text();
  assert.match(html, /ตอนนี้ยังไม่มีงานที่เปิดรับครับ/);
  assert.doesNotMatch(html, /JOB-20261001-DEMO01/);
});

test("owner UI requires a short-lived HttpOnly session and exposes create plus review controls", async () => {
  const testEnv = env();
  const blocked = await call(testEnv, "/public/api/jobs/internal");
  assert.equal(blocked.status, 403);
  const session = await call(testEnv, "/public/api/jobs/internal/session", { method: "POST", headers: { "x-internal-token": "owner-test-token" }, body: {} });
  assert.equal(session.status, 200, await session.text());
  const rawCookie = session.headers.get("set-cookie");
  assert.match(rawCookie, /mmd_pjb_owner=/);
  assert.match(rawCookie, /HttpOnly/);
  assert.match(rawCookie, /SameSite=Strict/);
  const page = await call(testEnv, "/public/api/jobs/internal", { headers: { cookie: rawCookie.split(";", 1)[0] } });
  const html = await page.text();
  assert.equal(page.status, 200, html);
  assert.match(html, /วางบรีฟตามภาษาที่เปอร์ใช้/);
  assert.match(html, /บันทึกงาน/);
  assert.match(html, /เพศลูกค้า/);
  assert.match(html, /ผู้สนใจต่อ Job/);
  assert.match(html, /รายการงาน/);
  assert.match(html, /request_more_information/);
  assert.match(html, /bind_to_existing_model/);
});

test("owner can list jobs and update status privacy plus budget disclosure server-side", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { world: "public", confidentiality: false });
  const headers = { "x-internal-token": "owner-test-token" };
  let response = await call(testEnv, "/public/api/jobs/internal/jobs", { headers });
  let body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.jobs.length, 1);
  response = await call(testEnv, "/public/api/jobs/internal/jobs/JOB-20261001-DEMO01/status", { method: "POST", headers, body: { world: "private", confidentiality: true, budget_disclosure_approved: true, customer_gender: "female" } });
  body = await response.json();
  assert.equal(body.job.public.world, "private");
  assert.equal(body.job.public.budget_disclosure_approved, true);
  assert.equal(body.job.public.customer_gender, "female");
  response = await call(testEnv, "/public/api/jobs/internal/jobs/JOB-20261001-DEMO01/status", { method: "POST", headers, body: { world: "public", confidentiality: false, budget_disclosure_approved: true } });
  body = await response.json();
  assert.equal(body.job.public.world, "public");
  assert.equal(body.job.public.budget_disclosure_approved, false);
});

test("viewer events honor seven-day retention and WATCH classification", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { world: "private", confidentiality: true });
  const cookie = await anonymousCookie(testEnv);
  const viewerKey = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find((key) => key.includes("/viewers/"));
  const record = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(viewerKey).bytes));
  record.events = Array.from({ length: 100 }, (_, i) => ({ type: "brief_open", job_id: "OLD", world: "private", at: new Date(Date.now() - 8 * 24 * 60 * 60 * 1000 - i).toISOString() }));
  await testEnv.PUBLIC_ACCESS_EVIDENCE.put(viewerKey, JSON.stringify(record));
  for (let i = 0; i < 3; i += 1) assert.equal((await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01", { headers: { cookie } })).status, 200);
  const owner = await call(testEnv, "/public/api/jobs/internal/viewers", { headers: { "x-internal-token": "owner-test-token" } });
  const viewer = (await owner.json()).viewers[0];
  assert.equal(viewer.alert_level, "WATCH");
  assert.equal(viewer.events.some((event) => event.job_id === "OLD"), false);
  assert.ok(viewer.events.length <= 100);
});

test("responsive board contract is four cards on desktop and two on mobile", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { world: "public", confidentiality: false });
  const page = await (await call(testEnv, "/public/api/jobs")).text();
  assert.match(page, /grid-template-columns:repeat\(4,minmax\(0,1fr\)\)/);
  assert.match(page, /@media\(max-width:640px\)[\s\S]*grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
});

test("job-board preflight allows the upload method and credentialed exact origin", async () => {
  const response = await worker.fetch(new Request("https://sigil.mmdbkk.com/public/api/jobs", { method: "OPTIONS", headers: { origin: "https://sigil.mmdbkk.com" } }), env({ ALLOWED_ORIGINS: "https://sigil.mmdbkk.com" }));
  assert.equal(response.status, 204);
  assert.match(response.headers.get("access-control-allow-methods"), /PUT/);
  assert.equal(response.headers.get("access-control-allow-credentials"), "true");
});

test("existing public-access health route still delegates to the original worker", async () => {
  const response = await call(env(), "/health", { headers: { origin: "https://sigil.mmdbkk.com" } });
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.worker, "public-access-worker");
  assert.equal(body.version, "v1");
});


test("anonymous Private teaser and interest require canonical Model login, not owner credentials", async () => {
  const testEnv = env();
  const created = await ownerCreate(testEnv, { title: "PRIVATE TITLE", owner_note: "OWNER-NOTE-NEVER-MODEL", budget_disclosure_approved: false });
  const detail = await call(testEnv, `/public/api/jobs/${created.job.id}`);
  assert.equal(detail.status, 200);
  const page = await detail.text();
  assert.doesNotMatch(page, /PRIVATE TITLE|10,000|OWNER-NOTE-NEVER-MODEL|สุขุมวิท/);
  for (const action of ["reveal", "interest"]) {
    const response = await call(testEnv, `/public/api/jobs/${created.job.id}/${action}`, { method: "POST", body: { fast_lane: true }, headers: { "x-internal-token": "owner-test-token" } });
    assert.equal(response.status, 401);
  }
  const cookie = await anonymousCookie(testEnv);
  const reveal = await call(testEnv, `/public/api/jobs/${created.job.id}/reveal`, { method: "POST", headers: { cookie } });
  const opened = await call(testEnv, `/public/api/jobs/${created.job.id}`, { headers: { cookie: `${cookie}; ${reveal.headers.get("set-cookie").split(";", 1)[0]}` } });
  assert.equal(opened.status, 200);
  assert.doesNotMatch(await opened.text(), /10,000|OWNER-NOTE-NEVER-MODEL/);
});

 test("Private list hides compensation unless owner explicitly approves disclosure", async () => {
  const testEnv = env();
  await ownerCreate(testEnv, { budget_disclosure_approved: false });
  const response = await call(testEnv, "/public/api/jobs");
  const page = await response.text();
  assert.doesNotMatch(page, /10,000|ดูงาน Private ·/);
  assert.match(page, /แตะเพื่อดูรายละเอียด/);
  const data = await (await call(testEnv, "/public/api/jobs/data")).json();
  assert.equal(data.jobs.find(job => job.world === "private").compensation, "");
});

 test("short interest persists job-bound photos clip and compcard with one contact", async () => {
  const testEnv = env();
  await ownerCreate(testEnv);
  const cookie = await anonymousCookie(testEnv);
  const reveal = await call(testEnv, "/public/api/jobs/JOB-20261001-DEMO01/reveal", { method: "POST", headers: { cookie } });
  const headers = { cookie: `${cookie}; ${reveal.headers.get("set-cookie").split(";", 1)[0]}` };
  const base = "/public/api/jobs/JOB-20261001-DEMO01";
  const form_version = "job-interest-short-v1";
  const started = await call(testEnv, base + "/interest", { method: "POST", headers, body: { form_version } });
  const { application_ref } = await started.json();
  const appPath = base + "/applications/" + application_ref;
  const resumed = await (await call(testEnv, base + "/interest", { method: "POST", headers, body: { form_version } })).json();
  assert.equal(resumed.application_ref, application_ref);
  const send = body => call(testEnv, appPath + "/submit", { method: "POST", headers, body: { form_version, ...body } });
  assert.equal((await send({ nickname: "Test" })).status, 400);
  assert.equal((await send({ nickname: "Test", phone: "0800000000" })).status, 400);
  for (let slot = 1; slot <= 10; slot++) {
    const content_type = slot === 9 ? "video/mp4" : "image/jpeg";
    const grantResponse = await call(testEnv, appPath + "/upload-grant", { method: "POST", headers, body: { slot, content_type, size: 3 } });
    assert.equal(grantResponse.status, 200, await grantResponse.clone().text());
    const grant = await grantResponse.json();
    const uploaded = await call(testEnv, grant.upload.url, { method: "PUT", headers: { ...headers, "content-type": content_type }, body: new Blob([new Uint8Array([1, 2, 3])]) });
    assert.equal(uploaded.status, 200, await uploaded.text());
  }
  for (const body of [{ slot: 9, content_type: "image/jpeg", size: 3 }, { slot: 10, content_type: "video/mp4", size: 3 }, { slot: 11, content_type: "image/jpeg", size: 3 }, { slot: 1, content_type: "image/jpeg", size: 26 * 1024 * 1024 }]) {
    const response = await call(testEnv, appPath + "/upload-grant", { method: "POST", headers, body });
    assert.ok(response.status >= 400);
  }
  const sent = await send({ nickname: "Test", phone: "0800000000", age: 24, height_cm: 182, weight_kg: 75, area: "สุขุมวิท", available_at: "2026-11-29T20:30+07:00", work_scope: "งานอีเวนต์", referral: "Partner", share_profile_consent: true });
  assert.equal(sent.status, 200, await sent.clone().text());
  const retry = await send({ nickname: "Changed", line_id: "changed" });
  assert.equal(retry.status, 200);
  const key = [...testEnv.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find(key => key.endsWith(`/${application_ref}.json`));
  const record = JSON.parse(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(key).bytes));
  assert.equal(record.job_id, "JOB-20261001-DEMO01");
  assert.equal(record.applicant.nickname, "Test");
  assert.equal(record.applicant.available_at, "2026-11-29T20:30+07:00");
  assert.equal(record.applicant.area, "สุขุมวิท");
  assert.equal(record.applicant.share_profile_consent, true);
  assert.equal(record.applicant.line_id, "");
  assert.equal(record.uploads.length, 10);
  assert.equal(record.uploads[8].kind, "clip");
  assert.equal(record.uploads[9].kind, "compcard");
  assert.equal(record.controls.auto_bind, false);
  assert.equal((await call(testEnv, appPath + "/upload-grant", { method: "POST", headers, body: { slot: 1, content_type: "image/jpeg", size: 3 } })).status, 409);
});

test("unlinked visitor can submit a short Public job interest without Model binding; Private remains gated", async () => {
  const e = env();
  await ownerCreate(e, { world: "public", confidentiality: true, deeper_interest_detail: "SECRET-BRIEF-NOT-PUBLIC" });
  await ownerCreate(e, { id: "JOB-PRIVATE-TEST", world: "private", confidentiality: true });
  const board = await call(e, "/public/api/jobs");
  const cookie = board.headers.get("set-cookie").split(";", 1)[0];
  const headers = { cookie };
  const base = "/public/api/jobs/JOB-20261001-DEMO01";
  const form = await call(e, base + "/apply", { headers });
  assert.equal(form.status, 200);
  assert.match(await form.text(), /data-short-interest/);
  const start = await call(e, base + "/interest", { method: "POST", headers, body: { form_version: "job-interest-short-v1" } });
  assert.equal(start.status, 201, await start.clone().text());
  const startedData = await start.json();
  assert.equal(startedData.interest_detail, "");
  const { application_ref } = startedData;
  const path = base + "/applications/" + application_ref;
  const otherBoard = await call(e, "/public/api/jobs");
  const otherCookie = otherBoard.headers.get("set-cookie").split(";", 1)[0];
  const otherGrant = await call(e, path + "/upload-grant", { method: "POST", headers: { cookie: otherCookie }, body: { slot: 1, content_type: "image/jpeg", size: 3 } });
  assert.equal(otherGrant.status, 403);
  const otherSubmit = await call(e, path + "/submit", { method: "POST", headers: { cookie: otherCookie }, body: { form_version: "job-interest-short-v1", nickname: "Other", phone: "0800000000" } });
  assert.equal(otherSubmit.status, 403);
  const grantResponse = await call(e, path + "/upload-grant", { method: "POST", headers, body: { slot: 1, content_type: "image/jpeg", size: 3 } });
  assert.equal(grantResponse.status, 200, await grantResponse.clone().text());
  const grant = await grantResponse.json();
  assert.equal((await call(e, grant.upload.url, { method: "PUT", headers: { ...headers, "content-type": "image/jpeg" }, body: new Blob([new Uint8Array([1, 2, 3])]) })).status, 200);
  const done = await call(e, path + "/submit", { method: "POST", headers, body: { form_version: "job-interest-short-v1", nickname: "Test", line_id: "line-example" } });
  assert.equal(done.status, 200, await done.clone().text());
  const key = [...e.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find(key => key.endsWith(`/${application_ref}.json`));
  const record = JSON.parse(new TextDecoder().decode(e.PUBLIC_ACCESS_EVIDENCE.rows.get(key).bytes));
  assert.equal(record.identity.identity_class, "UNVERIFIED_CANDIDATE");
  assert.equal(record.identity.verified_model_record_id, null);
  assert.equal(record.controls.auto_bind, false);
  assert.equal(record.workflow_status, "candidate_pending_owner");
  assert.equal((await call(e, "/public/api/jobs/JOB-PRIVATE-TEST/reveal", { method: "POST", headers })).status, 401);
  assert.equal((await call(e, "/public/api/jobs/JOB-PRIVATE-TEST/apply", { headers })).status, 302);
  assert.equal((await call(e, base + "/interest", { method: "POST", headers, body: { fast_lane: true } })).status, 401);
});


test("TarT casting keeps the intake on the campaign page with the original submission contract", async () => {
  const testEnv = env();
  const id = "JOB-20261128-DB176888EFA5";
  const created = await ownerCreate(testEnv, {
    id, world: "public", listing_kind: "recruitment",
    brief: "เปิดรับโมเดลใหม่สำหรับงานอีเวนต์", confidentiality: false,
  });
  const path = "/public/api/jobs/" + id;
  const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  assert.equal(landing.status, 200);
  assert.match(await landing.text(), /href="https:\/\/sigil\.mmdbkk\.com\/public\/api\/jobs\/JOB-20261128-DB176888EFA5"/);
  const detail = await call(testEnv, path);
  assert.equal(detail.status, 200);
  const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
  const page = await detail.text();
  assert.match(page, /tart-public-cafe-hero-desktop/);
  assert.match(page, /href="#casting-form"/);
  assert.match(page, /<button class="primary" type="submit">ส่งโปรไฟล์และแจ้งความพร้อม<\/button>/);
  assert.doesNotMatch(page, /สนใจส่งงานและฝากโปรไฟล์/);
  for (const field of ["nickname","line_id","phone","age","height_cm","weight_kg","work_province","work_district","work_location_code","available_at","work_scope","referral","share_profile_consent"]) {
    assert.match(page, new RegExp('name="' + field + '"'));
  }
  assert.equal([...page.matchAll(/data-slot="\d+"/g)].length, 10);
  const apply = await call(testEnv, path + "/apply", { headers: { cookie } });
  assert.equal(apply.status, 200);
  assert.match(await apply.text(), /สมัครร่วมงานกับ MMD/);
  const interest = await call(testEnv, path + "/interest", {
    method: "POST", headers: { cookie }, body: { form_version: "job-interest-short-v1" },
  });
  assert.equal(interest.status, 201);
  const { application_ref } = await interest.json();
  const applicationPath = path + "/applications/" + application_ref;
  const headers = { cookie };
  const photo = new Blob([new Uint8Array([1, 2, 3])], { type: "image/png" });
  const grant = await call(testEnv, applicationPath + "/upload-grant", {
    method: "POST", headers, body: { slot: 1, content_type: photo.type, size: photo.size },
  });
  assert.equal(grant.status, 200);
  const { upload } = await grant.json();
  assert.equal((await call(testEnv, upload.url, {
    method: "PUT", headers: { ...headers, "content-type": photo.type }, body: photo,
  })).status, 200);
  const done = await call(testEnv, applicationPath + "/submit", {
    method: "POST", headers, body: {
      form_version: "job-interest-short-v1", nickname: "Casting QA", line_id: "qa",
      share_profile_consent: true, work_location_code: "500108",
    },
  });
  assert.equal(done.status, 200);
  const list = await call(testEnv, "/public/api/jobs/internal/jobs/" + id + "/candidates", {
    headers: { "x-internal-token": "owner-test-token" },
  });
  const { candidates } = await list.json();
  assert.equal(candidates.length, 1);
  assert.equal(candidates[0].workflow_status, "candidate_pending_owner");
  assert.equal(candidates[0].applicant.area, "ตำบลสุเทพ อำเภอเมืองเชียงใหม่ จังหวัดเชียงใหม่");
  assert.deepEqual(candidates[0].applicant.work_location, {
    code: "500108", province: "เชียงใหม่", district: "เมืองเชียงใหม่", subdistrict: "สุเทพ",
  });
});

test("the panel inquiry popup preserves owner-only callback data and attachments without profile sharing", async () => {
  const testEnv = env();
  const {job} = await ownerCreate(testEnv, {world:"public", listing_kind:"recruitment", brief:"งานทดสอบ", confidentiality:false});
  const prefix = "/public/api/jobs/" + job.id;
  const landing = await worker.fetch(new Request(job.broadcast_url), testEnv);
  const landingHtml = await landing.text();
  assert.doesNotMatch(landingHtml, /data-direct-contact-toggle|t\.me\/per_mmd/);
  const detail = await call(testEnv, prefix);
  const cookie = detail.headers.get("set-cookie").split(";",1)[0];
  const html = await detail.text();
  const mainCTA = html.indexOf(">สนใจส่งงานและฝากโปรไฟล์</a>");
  const inquiry = html.indexOf('id="direct-contact"');
  assert.ok(mainCTA >= 0 && inquiry > mainCTA);
  assert.match(html, /<dialog id="direct-contact" class="direct-contact direct-contact-dialog" aria-labelledby="direct-contact-title">/);
  assert.doesNotMatch(html, /<dialog[^>]+id="direct-contact"[^>]*\bopen\b/);
  assert.match(html, /<button[^>]*data-direct-contact-toggle[^>]*aria-haspopup="dialog"[^>]*aria-expanded="false"/);
  const { JSDOM } = await import("jsdom");
  const inquiryLabel = JSDOM.fragment(html).querySelector("#direct-contact-trigger [data-direct-contact-label]");
  assert.equal(inquiryLabel.textContent.replace(/\s+/g, " ").trim(), "สำหรับคนที่มีโปรไฟล์ อยากสอบถามเพิ่มเติมเกี่ยวกับการดูแลความลับและความเป็นส่วนตัว");
  assert.match(html, /data-contact-symbol aria-hidden="true">\+<\/span>/);
  assert.ok(html.indexOf('id="direct-contact-panel"') > inquiry);
  assert.match(html, /name="attachments" type="file" multiple data-direct-contact-files/);
  assert.doesNotMatch(html, /name="attachments"[^>]*(?:\srequired|\saccept=)/);
  assert.match(html, /ข้อมูลและไฟล์ใช้เพื่อให้พี่เปอร์ติดต่อกลับเป็นการส่วนตัวเท่านั้น/);
  const messageHint = "เกริ่นคร่าวๆมาก่อนได้ ว่าสะดวกคุยกับพี่ตอนไหน เดี๋ยวติดต่อกลับน้าา :  )";
  const inquiryMarkup = html.slice(inquiry, html.indexOf("</dialog>", inquiry));
  const messageField = inquiryMarkup.match(/<textarea\b([^>]*\bname="message"[^>]*)>([\s\S]*?)<\/textarea>/);
  assert.ok(messageField, "the existing message field is inside the closed inquiry popup");
  assert.equal(messageField[1].match(/\bplaceholder="([^"]*)"/)[1], messageHint);
  assert.match(messageField[1], /\brows="4"/);
  assert.equal(messageField[2], "", "the example remains a placeholder, never a prefilled message");
  assert.equal(html.split(messageHint).length, 2, "the example appears only in the private textarea placeholder");
  assert.ok(!html.slice(0, inquiry).includes(messageHint));
  for (const match of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) if(match[1].includes("data-direct-contact-toggle")) assert.doesNotThrow(()=>new Function(match[1]));
  const payload = {contact_requested:true,nickname:"QA Only",line_id:"fixture-contact",message:"Test callback only"};
  const post = (body, headers={cookie}) => call(testEnv,prefix+"/direct-contact",{method:"POST",headers,body});
  assert.equal((await post(payload,{})).status,401);
  assert.equal((await post({...payload,contact_requested:false})).status,400);
  assert.equal((await post({...payload,line_id:""})).status,400);
  assert.equal((await post({...payload,message:""})).status,400);
  assert.equal((await post(payload,{cookie,origin:"https://other.example"})).status,403);
  const result = await post(payload);
  assert.equal(result.status,201,await result.clone().text());
  const receipt=await result.json();
  assert.equal(receipt.ok,true);
  assert.doesNotMatch(JSON.stringify(receipt),/fixture-contact|Test callback only/);
  const retry = await post({...payload,message:"must not overwrite"});
  assert.equal(retry.status,200);
  assert.equal((await retry.json()).contact_ref,receipt.contact_ref);
  const ordinary = await call(testEnv,prefix+"/apply",{headers:{cookie}});
  assert.equal(ordinary.status,200);
  const ordinaryHtml = await ordinary.text();
  assert.ok(!ordinaryHtml.includes(messageHint), "the ordinary application does not acquire the private message prompt");
  assert.doesNotMatch(ordinaryHtml, /<textarea[^>]*name="message"/);
  const candidates = "/public/api/jobs/internal/jobs/"+job.id+"/candidates";
  assert.equal((await call(testEnv,candidates)).status,403);
  const read = await call(testEnv,candidates,{headers:{"x-internal-token":"owner-test-token"}});
  assert.equal(read.status,200);
  const saved=(await read.json()).candidates;
  assert.equal(saved.length,1);
  const contact=saved[0];
  assert.equal(contact.application_kind,"direct_contact");
  assert.equal(contact.workflow_status,"direct_contact_pending_owner");
  assert.equal(contact.applicant.line_id,payload.line_id);
  assert.equal(contact.applicant.direct_contact_message,payload.message);
  assert.equal(contact.applicant.share_profile_consent,false);
  assert.deepEqual(contact.uploads,[]);
  assert.equal((await call(testEnv,candidates+"/"+receipt.contact_ref+"/decision",{method:"POST",headers:{"x-internal-token":"owner-test-token"},body:{decision:"approve"}})).status,409);
  const publicDetail=await call(testEnv,prefix,{headers:{cookie}});
  assert.doesNotMatch(await publicDetail.text(),/fixture-contact|Test callback only/);
});

test("discreet inquiry retains Private reveal gate", async () => {
  const testEnv=env();
  const {job}=await ownerCreate(testEnv);
  const prefix="/public/api/jobs/"+job.id;
  const anon=await call(testEnv,prefix);
  const anonCookie=anon.headers.get("set-cookie").split(";",1)[0];
  assert.doesNotMatch(await anon.text(),/data-direct-contact-toggle/);
  const body={contact_requested:true,nickname:"QA Only",phone:"fixture-phone",message:"Private callback"};
  assert.equal((await call(testEnv,prefix+"/direct-contact",{method:"POST",headers:{cookie:anonCookie},body})).status,401);
  const cookie=await anonymousCookie(testEnv);
  assert.equal((await call(testEnv,prefix+"/direct-contact",{method:"POST",headers:{cookie},body})).status,403);
  const reveal=await call(testEnv,prefix+"/reveal",{method:"POST",headers:{cookie}});
  assert.equal(reveal.status,303);
  const revealed=cookie+"; "+reveal.headers.get("set-cookie").split(";",1)[0];
  const detail=await call(testEnv,prefix,{headers:{cookie:revealed}});
  const privateMarkup=await detail.text();
  assert.match(privateMarkup,/<details id="direct-contact" class="direct-contact">/);
  assert.doesNotMatch(privateMarkup,/<dialog id="direct-contact"|mmd-ai-contact-bar" type="button"/);
  const result=await call(testEnv,prefix+"/direct-contact",{method:"POST",headers:{cookie:revealed},body});
  assert.equal(result.status,201,await result.clone().text());
});

test("saved discreet contact notifies canonical Telegram once without personal data, and retains intake on failure", async () => {
  for (const outcome of ["sent", "unconfirmed", "not_sent", "not_configured"]) {
    const testEnv = env(), alerts = [];
    const adminEnv = {
      PUBLIC_JOB_BOARD_WORKER: { fetch: request => worker.fetch(request, testEnv) },
      ...(outcome === "not_configured" ? {} : { AUTH_SERVICE_ADMIN_TO_TELEGRAM: "fixture-token", TELEGRAM_ROUTER: { fetch: async request => {
        assert.equal(new URL(request.url).pathname, "/telegram/internal/send");
        assert.equal(request.headers.get("authorization"), "Bearer fixture-token");
        const body = await request.json();
        assert.equal(body.flow, "public_model");
        assert.equal(body.disable_web_page_preview, true);
        assert.equal(body.chat_id, undefined);
        alerts.push(body);
        if (outcome === "unconfirmed") throw Error("fixture transport timeout");
        return Response.json({ ok: true, telegram: { ok: outcome === "sent" } });
      } } }),
    };
    testEnv.MODEL_AUTH = { fetch: request => handleJobBoardContactAlert(request, adminEnv) };
    const { job } = await ownerCreate(testEnv, { world: "public", listing_kind: "recruitment", brief: "งานทดสอบ" });
    const prefix = "/public/api/jobs/" + job.id;
    const detail = await call(testEnv, prefix);
    const cookie = detail.headers.get("set-cookie").split(";", 1)[0];
    const body = { contact_requested: true, nickname: "sensitive-name", line_id: "sensitive-line", phone: "sensitive-phone", message: "sensitive-message" };
    const post = () => call(testEnv, prefix + "/direct-contact", { method: "POST", headers: { cookie }, body });
    const first = await post();
    assert.equal(first.status, 201, await first.clone().text());
    const receipt = await first.json();
    assert.equal((await post()).status, 200);
    assert.equal(alerts.length, outcome === "not_configured" ? 0 : 1);
    if (alerts.length) {
      assert.match(alerts[0].text, /ขอติดต่อส่วนตัว/);
      assert.ok(alerts[0].text.includes(job.id));
      assert.ok(alerts[0].text.includes(receipt.contact_ref));
      assert.ok(alerts[0].text.includes("/internal/admin/jobs/job-board?job_id=" + job.id));
      assert.doesNotMatch(JSON.stringify(alerts[0]), /sensitive-/);
    }
    const owner = await call(testEnv, "/public/api/jobs/internal/jobs/" + job.id + "/candidates", { headers: { "x-internal-token": "owner-test-token" } });
    const [saved] = (await owner.json()).candidates;
    assert.equal(saved.applicant.direct_contact_message, body.message);
    assert.equal(saved.owner_notification.state, outcome);
    assert.equal(saved.applicant.share_profile_consent, false);
    const replay = await handleJobBoardContactAlert(new Request("https://model-auth.internal/__internal/job-board/direct-contact-alert", {
      method: "POST", headers: { "content-type": "application/json", "x-mmd-service-caller": "public-access-worker" },
      body: JSON.stringify({ job_id: job.id, contact_ref: receipt.contact_ref }),
    }), adminEnv);
    assert.notEqual(replay.status, 200);
    assert.equal(alerts.length, outcome === "not_configured" ? 0 : 1);
  }
});

test("confirmed recruitment copy removes only the old standalone test marker and preserves job facts and source", async () => {
  const testEnv = env();
  const id = "JOB-20261214-F7CC26695601";
  const originalBrief = "งานตามโจทย์ลูกค้า\nพื้นที่สาทร · ทดสอบ\nทดสอบ";
  const created = await ownerCreate(testEnv, {
    id, world: "public", listing_kind: "recruitment", confidentiality: true,
    title: "งานตามโจทย์ลูกค้า", brief: originalBrief,
    area: "สาทร · ทดสอบ", listing_description: "รับสมัครตามโจทย์ลูกค้า\nทดสอบ",
    date: "ศุกร์ 18 ธค 69", time: "20.00", duration: "5", compensation: "3,500", customer_count: 3,
  });
  const storedKey = "public-job-board/v2/jobs/" + id + ".json";
  const before = new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(storedKey).bytes);
  const landing = await worker.fetch(new Request(created.job.broadcast_url), testEnv);
  const text = visibleText(await landing.text());
  assert.doesNotMatch(text, /ทดสอบ/);
  assert.match(text, /สาทร/);
  assert.match(text, /5 ชั่วโมง/);
  assert.match(text, /3,500/);
  const data = await (await call(testEnv, "/public/api/jobs/data")).json();
  const projected = data.jobs.find(job => job.id === id);
  assert.equal(projected.area, "สาทร");
  assert.equal(projected.listing_description, "รับสมัครตามโจทย์ลูกค้า");
  assert.equal(projected.world, "public");
  assert.equal(projected.status, "published");
  assert.equal(projected.customer_count, 3);
  assert.equal(new TextDecoder().decode(testEnv.PUBLIC_ACCESS_EVIDENCE.rows.get(storedKey).bytes), before);
  assert.equal(JSON.parse(before).protected.source_brief, originalBrief);

  const titleRecord = JSON.parse(before);
  titleRecord.public.title = "งานทดสอบเสียง";
  await testEnv.PUBLIC_ACCESS_EVIDENCE.put(storedKey, JSON.stringify(titleRecord));
  const retained = await (await call(testEnv, "/public/api/jobs/data")).json();
  assert.equal(retained.jobs.find(job => job.id === id).title, "งานทดสอบเสียง");
  await ownerCreate(testEnv, {
    id: "JOB-20261214-A1B2C3D4E5F6", world: "public", listing_kind: "recruitment",
    title: "งานอีกคำขอ", brief: originalBrief,
    area: "สาทร · ทดสอบ", listing_description: "รับสมัครตามโจทย์ลูกค้า\nทดสอบ",
  });
  const unrelated = await (await call(testEnv, "/public/api/jobs/data")).json();
  const otherJob = unrelated.jobs.find(job => job.id === "JOB-20261214-A1B2C3D4E5F6");
  assert.equal(otherJob.area, "สาทร · ทดสอบ");
  assert.equal(otherJob.listing_description, "รับสมัครตามโจทย์ลูกค้า\nทดสอบ");
});
