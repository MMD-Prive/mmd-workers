import test from "node:test";
import assert from "node:assert/strict";
import { runInNewContext } from "node:vm";
import { handlePublicJobBoardV2Request, createJobRecord } from "../src/public-job-board-v2.js";
import { r5JobBoardHomeUrl, r5JobBoardPhotosUrl, r5JobBoardPublicUrl, r5JobBoardVerifyUrl } from "../../shared/model-r5-job-board-navigation.mjs";

const ORIGIN = "https://sigil.mmdbkk.com";
const JOB = "JOB-20261215-R5NAV01";
const A = "recAAAAAAAAAAAAAA";
const B = "recBBBBBBBBBBBBBB";
const VERSION = "job-interest-short-v1";
const UI = "model_ui=r5&lang=en";
const firstCookie = response => response.headers.get("set-cookie")?.split(";", 1)[0] || "";
const attributes = (html, name) => [...html.matchAll(new RegExp(`\\b${name}="([^"]*)"`, "g"))].map(match => match[1].replace(/&amp;/g, "&"));

class MemoryR2 {
  rows = new Map();
  revision = 0;
  async put(key, value, options = {}) {
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.rows.has(key)) return null;
    if (options.onlyIf?.etagMatches && this.rows.get(key)?.etag !== options.onlyIf.etagMatches) return null;
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
    this.rows.set(key, { bytes, options, etag: "fixture-" + ++this.revision });
    return { key };
  }
  async get(key) {
    const row = this.rows.get(key);
    return row ? { etag: row.etag, text: async () => new TextDecoder().decode(row.bytes),
      arrayBuffer: async () => row.bytes.buffer.slice(row.bytes.byteOffset, row.bytes.byteOffset + row.bytes.byteLength),
      customMetadata: row.options.customMetadata || {} } : null;
  }
  async list({ prefix = "", limit = 1000 } = {}) {
    return { objects: [...this.rows.keys()].filter(key => key.startsWith(prefix)).slice(0, limit).map(key => ({ key })) };
  }
  async delete(key) { this.rows.delete(key); }
}

async function fixture(overrides = {}) {
  const modelCalls = [];
  const env = {
    PUBLIC_ACCESS_EVIDENCE: new MemoryR2(),
    PUBLIC_JOB_BOARD_SIGNING_SECRET: "r5-navigation-local-fixture-secret-32-characters",
    ALLOWED_ORIGINS: ORIGIN,
    MODEL_AUTH: { async fetch(request) {
      const url = new URL(request.url);
      const body = await request.json();
      modelCalls.push({ path: url.pathname, body });
      assert.equal(url.origin, "https://model-auth.internal");
      if (url.pathname === "/__internal/telegram-identity-bind") return Response.json({ ok: true, telegram_verified: false });
      assert.equal(url.pathname, "/__internal/model-job-board/validate");
      assert.equal(request.headers.get("x-mmd-service-caller"), "public-access-worker");
      const model = { "model-a": A, "model-b": B }[body.token];
      return model ? Response.json({ ok: true, model_record_id: model }) : Response.json({ ok: false, error: "model_handoff_invalid" }, { status: 401 });
    } },
  };
  const job = createJobRecord({ id: JOB, status: "published", world: "public", application_entry_mode: "direct",
    title: "Fixture assignment", brief: "Fixture assignment\nงาน 3 ชั่วโมง\nรูปปัจจุบัน 1 รูป", ...overrides });
  await env.PUBLIC_ACCESS_EVIDENCE.put(`public-job-board/v2/jobs/${job.id}.json`, JSON.stringify(job));
  const path = "/public/api/jobs/" + job.id;
  async function call(target, { method = "GET", body, cookie = "", headers = {} } = {}) {
    const requestHeaders = new Headers({ ...headers, ...(cookie ? { cookie } : {}) });
    const init = { method, headers: requestHeaders };
    if (body !== undefined) {
      requestHeaders.set("origin", ORIGIN);
      if (body instanceof Blob) init.body = body;
      else { requestHeaders.set("content-type", "application/json"); init.body = JSON.stringify(body); }
    }
    return handlePublicJobBoardV2Request(new Request(new URL(target, ORIGIN), init), env);
  }
  async function handoff(token, cookie = "", target = path + "?" + UI) {
    const url = new URL(target, ORIGIN);
    url.searchParams.set("mmd_job_board_handoff", token);
    const response = await call(url, { cookie });
    assert.equal(response.status, 303, await response.clone().text());
    return { response, cookie: firstCookie(response) };
  }
  async function anonymous() {
    const response = await call("/public/api/jobs");
    assert.equal(response.status, 200);
    const cookie = firstCookie(response);
    assert.match(cookie, /^mmd_pjb=/);
    return cookie;
  }
  async function start(cookie) {
    const response = await call(path + "/interest?" + UI, { method: "POST", cookie, body: { form_version: VERSION } });
    assert.equal(response.status, 201, await response.clone().text());
    return (await response.json()).application_ref;
  }
  async function grant(cookie, ref) {
    const response = await call(path + "/applications/" + ref + "/upload-grant?" + UI, {
      method: "POST", cookie, body: { slot: 1, content_type: "image/jpeg", size: 3 },
    });
    assert.equal(response.status, 200, await response.clone().text());
    return (await response.json()).upload.url;
  }
  async function upload(cookie, ref) {
    const url = await grant(cookie, ref);
    const response = await call(url, { method: "PUT", cookie, headers: { "content-type": "image/jpeg" }, body: new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" }) });
    assert.equal(response.status, 200, await response.clone().text());
  }
  const payload = { form_version: VERSION, nickname: "Fixture applicant", line_id: "fixture-line", share_profile_consent: true };
  async function submit(cookie, ref) {
    return call(path + "/applications/" + ref + "/submit?" + UI, { method: "POST", cookie, body: payload });
  }
  async function row(ref) { return JSON.parse(await (await env.PUBLIC_ACCESS_EVIDENCE.get(`public-job-board/v2/applications/${job.id}/${ref}.json`)).text()); }
  return { env, job, path, call, handoff, anonymous, start, grant, upload, submit, row, payload, modelCalls };
}

test("explicit r5 feed and detail links keep the same job and language with a fixed Stage home", async () => {
  const f = await fixture();
  const response = await f.call("/public/api/jobs?" + UI);
  const html = await response.text();
  assert.equal(response.headers.get("x-mmd-model-navigation"), "r5");
  assert.ok(attributes(html, "href").includes(r5JobBoardHomeUrl({ lang: "en" })));
  assert.ok(attributes(html, "href").includes(r5JobBoardPublicUrl({ jobId: JOB, lang: "en" })));
  const detail = await f.call(f.path + "?" + UI, { cookie: firstCookie(response) });
  const detailHtml = await detail.text();
  assert.match(detailHtml, /data-short-interest/);
  assert.ok(attributes(detailHtml, "href").includes(r5JobBoardPublicUrl({ lang: "en" })));
  assert.match(detailHtml, /data-model-r5-auth-recovery hidden/);
  assert.ok(attributes(detailHtml, "href").includes(r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" })));
  assert.match(detailHtml, /target="_blank" rel="noopener noreferrer"/);
  assert.equal(f.modelCalls.length, 0, "the presentation marker grants no Model identity");
});

test("untagged, invalid and duplicate presentation queries keep the existing Public page", async () => {
  const f = await fixture();
  for (const suffix of ["", "?model_ui=other", "?model_ui=r5&model_ui=r5", "?model_ui=r5&lang=en&lang=zh", "?model_ui=r5&lang=xx"]) {
    const response = await f.call("/public/api/jobs" + suffix);
    const html = await response.text();
    assert.equal(response.headers.get("x-mmd-model-navigation"), null);
    assert.doesNotMatch(html, /data-model-r5-navigation|data-model-r5-auth-recovery/);
    assert.ok(attributes(html, "href").includes(f.path));
  }
});

test("r5 linked Model application and update-photo links stay within the fixed Stage route", async () => {
  const f = await fixture({ listing_kind: "recruitment", application_entry_mode: "my_model" });
  const anon = await f.anonymous(), model = (await f.handoff("model-a", anon)).cookie;
  const cookie = model + "; " + anon;
  const detail = await f.call(f.path + "?model_ui=r5&lang=zh", { cookie });
  const links = attributes(await detail.text(), "href");
  assert.ok(links.includes(r5JobBoardPublicUrl({ jobId: JOB, lang: "zh" }).replace("?", "/apply?")));
  const form = await f.call(f.path + "/apply?model_ui=r5&lang=zh", { cookie });
  const formHtml = await form.text();
  assert.equal(form.status, 200);
  assert.ok(attributes(formHtml, "href").includes(r5JobBoardPhotosUrl({ jobId: JOB, lang: "zh" })));
  assert.doesNotMatch(formHtml, /https:\/\/www\.mmdbkk\.com\/sigil\/model\/dashboard\/photos/);
});

test("Private reveal keeps its signed gate and returns through the same r5 job", async () => {
  const f = await fixture({ world: "private", application_entry_mode: "my_model" });
  const anon = await f.anonymous();
  const teaser = await f.call(f.path + "?" + UI, { cookie: anon });
  assert.ok(attributes(await teaser.text(), "action").includes(r5JobBoardPublicUrl({ jobId: JOB, lang: "en" }).replace("?", "/reveal?")));
  const denied = await f.call(f.path + "/reveal?" + UI, { method: "POST", cookie: anon });
  assert.equal(denied.status, 401);
  assert.equal((await denied.json()).login_url, r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" }));
  const guard = await f.call(f.path + "/apply?" + UI, { cookie: anon });
  assert.equal(guard.status, 302);
  assert.equal(guard.headers.get("location"), r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" }));
  const model = (await f.handoff("model-a", anon)).cookie;
  const reveal = await f.call(f.path + "/reveal?" + UI, { method: "POST", cookie: model + "; " + anon });
  assert.equal(reveal.status, 303);
  assert.equal(reveal.headers.get("location"), r5JobBoardPublicUrl({ jobId: JOB, lang: "en" }));
  assert.match(firstCookie(reveal), /^mmd_pjb_open_/);
  const detail = await f.call(reveal.headers.get("location"), { cookie: model + "; " + anon + "; " + firstCookie(reveal) });
  assert.equal(detail.status, 200);
  assert.match(await detail.text(), /data-r5-job-brief/);
});

test("old direct apply URLs preserve r5 context through the existing inline-form redirect", async () => {
  const f = await fixture();
  const response = await f.call(f.path + "/apply?" + UI, { cookie: await f.anonymous() });
  assert.equal(response.status, 303);
  assert.equal(response.headers.get("location"), r5JobBoardPublicUrl({ jobId: JOB, lang: "en" }) + "#job-interest");
});

test("submitted receipt retains r5 navigation without rebuilding or resubmitting the application", async () => {
  const f = await fixture(), anon = await f.anonymous(), ref = await f.start(anon);
  await f.upload(anon, ref);
  assert.equal((await f.submit(anon, ref)).status, 200);
  const before = JSON.stringify(await f.row(ref));
  const response = await f.call(f.path + "?" + UI, { cookie: anon });
  const html = await response.text();
  assert.match(html, /data-job-submitted/);
  assert.doesNotMatch(html, /data-short-interest|data-model-r5-auth-recovery/);
  assert.ok(attributes(html, "href").includes(r5JobBoardHomeUrl({ lang: "en" })));
  assert.equal(JSON.stringify(await f.row(ref)), before);
});

test("fresh Model handoff overrides an older gate, consumes its URL token and preserves the anonymous cookie", async () => {
  const f = await fixture(), anon = await f.anonymous();
  const old = (await f.handoff("model-a", anon)).cookie;
  const next = await f.handoff("model-b", old + "; " + anon);
  assert.notEqual(next.cookie, old);
  assert.equal(next.response.headers.get("location"), r5JobBoardPublicUrl({ jobId: JOB, lang: "en" }));
  assert.doesNotMatch(next.response.headers.get("set-cookie"), /(?:^|,\s*)mmd_pjb=/);
  const applied = await f.call(f.path + "/interest", { method: "POST", cookie: next.cookie + "; " + anon, body: { fast_lane: true } });
  assert.equal(applied.status, 201);
  assert.equal((await applied.json()).model_record_id, B);
  assert.deepEqual(f.modelCalls.filter(row => row.path.endsWith("/validate")).map(row => row.body.token), ["model-a", "model-b"]);
});

test("invalid, empty or duplicated explicit handoffs cannot fall back to an old signed gate", async () => {
  const f = await fixture(), old = (await f.handoff("model-a")).cookie;
  for (const suffix of ["mmd_job_board_handoff=bad", "mmd_job_board_handoff=", "mmd_job_board_handoff=model-b&mmd_job_board_handoff=model-a"]) {
    const response = await f.call(f.path + "?" + UI + "&" + suffix, { cookie: old });
    assert.equal(response.status, 401);
    assert.equal((await response.json()).error, "model_handoff_invalid");
    assert.equal(response.headers.get("set-cookie"), null);
  }
});

test("verified drafts require the same Model for resume, upload and submit without changing their owner", async () => {
  const f = await fixture(), anon = await f.anonymous();
  const a = (await f.handoff("model-a", anon)).cookie + "; " + anon;
  const ref = await f.start(a), uploadUrl = await f.grant(a, ref);
  const same = await f.call(f.path + "/interest?" + UI, { method: "POST", cookie: a, body: { form_version: VERSION } });
  assert.equal(same.status, 200);
  assert.deepEqual(await same.json(), { ok: true, application_ref: ref, resumed: true });
  const b = (await f.handoff("model-b", a)).cookie + "; " + anon;
  const before = JSON.stringify(await f.row(ref));
  for (const [cookie, status, error] of [[anon, 401, "model_login_required"], [b, 403, "application_model_mismatch"]]) {
    const actions = [
      [f.path + "/interest?" + UI, { form_version: VERSION }],
      [f.path + "/applications/" + ref + "/upload-grant?" + UI, { slot: 1, content_type: "image/jpeg", size: 3 }],
      [f.path + "/applications/" + ref + "/submit?" + UI, f.payload],
    ];
    for (const [path, body] of actions) {
      const response = await f.call(path, { method: "POST", cookie, body });
      assert.equal(response.status, status);
      assert.deepEqual(await response.json(), { ok: false, error, login_url: r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" }) });
    }
    const upload = await f.call(uploadUrl, { method: "PUT", cookie, headers: { "content-type": "image/jpeg" }, body: new Blob([new Uint8Array([1, 2, 3])]) });
    assert.equal(upload.status, status);
    assert.equal((await upload.json()).error, error);
  }
  assert.equal(JSON.stringify(await f.row(ref)), before);
  await f.upload(a, ref);
  assert.equal((await f.submit(a, ref)).status, 200);
  const completed = JSON.stringify(await f.row(ref));
  assert.equal((await f.submit(a, ref)).status, 200, "same-account retry remains idempotent");
  assert.equal(JSON.stringify(await f.row(ref)), completed);
});

test("expired verified receipts reauthenticate while a different account receives an explicit hold without a redirect loop", async () => {
  const f = await fixture(), anon = await f.anonymous();
  const a = (await f.handoff("model-a", anon)).cookie + "; " + anon;
  const ref = await f.start(a);
  await f.upload(a, ref);
  assert.equal((await f.submit(a, ref)).status, 200);
  const b = (await f.handoff("model-b", a)).cookie + "; " + anon;
  const expired = await f.call(f.path + "?" + UI, { cookie: anon });
  assert.equal(expired.status, 302);
  assert.equal(expired.headers.get("location"), r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" }));
  const before = JSON.stringify(await f.row(ref));
  for (const suffix of ["?" + UI, ""]) {
    const response = await f.call(f.path + suffix, { cookie: b });
    assert.equal(response.status, 403);
    assert.equal(response.headers.get("location"), null);
    assert.equal(response.headers.get("set-cookie"), null);
    const html = await response.text();
    assert.match(html, /data-model-account-hold/);
    assert.match(html, />ยืนยันบัญชีเดิม<\/a>/);
    assert.doesNotMatch(html, /data-job-submitted|data-short-interest|Fixture applicant|fixture-line|window\.location|http-equiv="refresh"/);
    assert.equal(html.includes(ref), false, "the hold exposes no application reference");
    const href = /data-model-account-change href="([^"]+)"/.exec(html)[1].replace(/&amp;/g, "&");
    const recovery = new URL(href);
    if (suffix) {
      const expected = new URL(r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" }));
      expected.searchParams.set("account", "change");
      assert.equal(recovery.href, expected.href);
    } else {
      assert.equal(recovery.origin, "https://www.mmdbkk.com");
      assert.equal(recovery.pathname, "/sigil/model/login");
      assert.equal(recovery.searchParams.get("job_id"), JOB);
    }
  }
  assert.equal(JSON.stringify(await f.row(ref)), before, "the hold never modifies the application");
  const own = await f.call(f.path + "?" + UI, { cookie: a });
  assert.equal(own.status, 200);
  assert.match(await own.text(), /data-job-submitted/);
});

test("anonymous draft survives LINE verification with the same reference and remains explicitly unbound", async () => {
  const f = await fixture(), anon = await f.anonymous(), ref = await f.start(anon);
  const b = (await f.handoff("model-b", anon)).cookie + "; " + anon;
  const resumed = await f.call(f.path + "/interest?" + UI, { method: "POST", cookie: b, body: { form_version: VERSION } });
  assert.equal(resumed.status, 200);
  assert.equal((await resumed.json()).application_ref, ref);
  await f.upload(b, ref);
  assert.equal((await f.submit(b, ref)).status, 200);
  const row = await f.row(ref);
  assert.equal(row.identity.identity_class, "UNVERIFIED_CANDIDATE");
  assert.equal(row.identity.verified_model_record_id, null);
  assert.equal(row.controls.auto_bind, false);
  assert.equal(row.controls.auto_book, false);
});

test("an expired form keeps fields and Files, exposes only a fixed verification link and retries the same application", async () => {
  const f = await fixture(), anon = await f.anonymous();
  const cookie = (await f.handoff("model-a", anon)).cookie + "; " + anon;
  const html = await (await f.call(f.path + "?" + UI, { cookie })).text();
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map(match => match[1]);
  const formScript = scripts.find(script => script.includes("function mountShortInterest"));
  const recoveryScript = scripts.find(script => script.includes("function mountModelR5AuthRecovery"));
  assert.ok(formScript && recoveryScript);
  const recoveryHref = /data-model-r5-auth-recovery hidden><a href="([^"]+)"/.exec(html)[1].replace(/&amp;/g, "&");
  assert.equal(recoveryHref, r5JobBoardVerifyUrl({ jobId: JOB, lang: "en" }));
  const control = extra => ({ disabled: false, handlers: new Map(), ...extra,
    addEventListener(type, handler) { const handlers = this.handlers.get(type) || []; handlers.push(handler); this.handlers.set(type, handlers); },
    dispatchEvent(event) { event.target = this; for (const handler of this.handlers.get(event.type) || []) handler(event); return true; },
  });
  const status = { textContent: "" }, submit = control({ textContent: "Submit" }), bulk = control();
  const fields = { nickname: "Draft person", line_id: "draft-line", phone: "", customer_message: "Keep this exact draft", share_profile_consent: "on" };
  const slots = Array.from({ length: 10 }, (_, i) => {
    const preview = { hidden: true };
    return control({ dataset: { slot: String(i + 1) }, files: [], preview, parentElement: { querySelector: () => preview } });
  });
  const form = control({ dataset: { jobReply: "true" }, querySelector(selector) {
    if (selector === "button[type=submit]") return submit;
    if (selector === "[data-bulk]") return bulk;
    const match = /^\[data-slot="(\d+)"\]$/.exec(selector);
    return match ? slots[Number(match[1]) - 1] : null;
  }, querySelectorAll(selector) { return selector === "[data-slot]" ? slots : selector === "input, select, textarea" ? [...slots, bulk] : []; } });
  const recovery = { hidden: true, href: recoveryHref }, requests = [];
  let expired = true;
  const context = {
    document: { querySelector(selector) { return { "[data-short-interest]": form, "[data-short-status]": status, "[data-model-r5-auth-recovery]": recovery }[selector] || null; } },
    FormData: class { get(key) { return fields[key] ?? null; } },
    CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init.detail; } },
    URL: { createObjectURL: () => "blob:fixture", revokeObjectURL() {} }, addEventListener() {},
    fetch: async (path, options) => {
      const isGrant = path.includes("/upload-grant");
      const body = options.body instanceof Blob ? options.body : JSON.parse(options.body);
      const response = await f.call(path, { method: options.method, body, headers: options.headers, cookie: expired && isGrant ? anon : cookie });
      requests.push({ path, method: options.method, body, status: response.status });
      return response;
    },
  };
  runInNewContext(formScript, context);
  runInNewContext(recoveryScript, context);
  form.dispatchEvent({ type: "job-board-auth-required", detail: { status: 500, error: "model_login_required", login_url: "https://attacker.invalid" } });
  assert.equal(recovery.hidden, true);
  form.dispatchEvent({ type: "job-board-auth-required", detail: { status: 403, error: "origin_not_allowed" } });
  assert.equal(recovery.hidden, true);
  const photo = new Blob([new Uint8Array([1, 2, 3])], { type: "image/jpeg" });
  slots[0].files = [photo];
  slots[0].dispatchEvent({ type: "change" });
  const click = () => Promise.all((form.handlers.get("submit") || []).map(handler => handler({ preventDefault() {} })));
  await click();
  assert.deepEqual(requests.map(row => row.status), [201, 401]);
  assert.equal(recovery.hidden, false);
  assert.equal(submit.disabled, false);
  assert.ok(slots.every(slot => !slot.disabled));
  assert.equal(slots[0].preview.hidden, false);
  assert.equal(fields.customer_message, "Keep this exact draft");
  assert.equal(recovery.href, recoveryHref);
  form.dispatchEvent({ type: "job-board-auth-required", detail: { status: 401, error: "model_login_required", login_url: "https://attacker.invalid" } });
  assert.equal(recovery.href, recoveryHref, "the event cannot choose a redirect destination");
  assert.equal(requests.length, 2, "auth recovery does not replay a request or navigate");
  expired = false;
  await click();
  assert.deepEqual(requests.map(row => row.status), [201, 401, 200, 200, 200]);
  assert.equal(requests.filter(row => row.path.endsWith("/interest")).length, 1);
  assert.equal(requests.find(row => row.method === "PUT").body, photo, "the original selected File/Blob remains in memory");
  assert.equal(recovery.hidden, true);
  assert.equal(submit.disabled, true);
  const ref = /\/applications\/([^/]+)\/upload-grant/.exec(requests[1].path)[1];
  const row = await f.row(ref);
  assert.equal(row.applicant.customer_message, fields.customer_message);
  assert.equal(row.identity.verified_model_record_id, A);
  assert.equal(row.submission_status, "submitted");
});

test("the keepNames production bundle embeds a self-contained r5 recovery runtime", async () => {
  const { build } = await import("esbuild"), { fileURLToPath } = await import("node:url");
  const built = await build({ entryPoints: [fileURLToPath(new URL("../src/public-job-board-v2.js", import.meta.url))],
    bundle: true, format: "esm", platform: "browser", target: "es2022", keepNames: true, write: false });
  const compiled = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
  const f = await fixture(), anon = await f.anonymous();
  const response = await compiled.handlePublicJobBoardV2Request(new Request(ORIGIN + f.path + "?" + UI, { headers: { cookie: anon } }), f.env);
  assert.equal(response.status, 200);
  const html = await response.text();
  const script = /<script data-model-r5-auth-recovery-script>([\s\S]*?)<\/script>/.exec(html)?.[1];
  assert.ok(script);
  const handlers = {}, recovery = { hidden: true };
  const form = { addEventListener(type, listener) { handlers[type] = listener; } };
  runInNewContext(script, { document: { querySelector: selector => selector === "[data-short-interest]" ? form : recovery } });
  handlers["job-board-auth-required"]({ detail: { status: 401, error: "model_login_required" } });
  assert.equal(recovery.hidden, false);
  handlers.submit();
  assert.equal(recovery.hidden, true);
});
