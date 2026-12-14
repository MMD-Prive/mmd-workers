import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import { handlePublicJobBoardV2Request } from "../src/public-job-board-v2.js";

const ROOT = "public-job-board/v2";
const PREFIX = "/public/api/jobs";
const JOB_ID = "JOB-20261214-ATTACHMENTS";
const SECRET = "local-test-signing-secret-32-characters";
const ownerHeaders = { "x-internal-token": "owner-test-token" };
const contact = { contact_requested: true, nickname: "Private contact", line_id: "fixture-contact", message: "Please review privately" };

test("compiled inquiry mounts, expands without submitting, and sends its selected attachment with the explicit message", async t => {
  const built = await build({entryPoints: [fileURLToPath(new URL("../src/job-board-direct-contact-form.js", import.meta.url))],
    bundle: true, format: "esm", platform: "browser", target: "es2022", keepNames: true, write: false});
  const code = built.outputFiles[0].text;
  assert.match(code, /\b__name\(/, "exercise the deployment's function-name instrumentation");
  const compiled = await import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
  const errors = [], calls = [], console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error.detail?.message || error.message));
  const ref = "DCA-" + "a".repeat(32), endpoint = `https://sigil.mmdbkk.com${PREFIX}/${JOB_ID}/direct-contact`;
  const dom = new JSDOM(compiled.directContactMarkup(JOB_ID), {url: endpoint, runScripts: "dangerously", virtualConsole: console,
    beforeParse(window) {
      window.fetch = async (url, options) => {
        calls.push({url, method: options.method, body: options.body});
        if (url === endpoint + "/upload-grant") return Response.json({ok: true, upload: {url: endpoint + "/uploads/1?token=fixture", content_type: "application/octet-stream"}});
        if (options.method === "PUT") return Response.json({ok: true, attachment_ref: ref});
        assert.equal(url, endpoint);
        return Response.json({ok: true});
      };
    },
  });
  t.after(() => dom.window.close());
  const doc = dom.window.document, section = doc.getElementById("direct-contact"), form = doc.getElementById("direct-contact-form");
  assert.deepEqual(errors, []);
  assert.equal(dom.window.__name, undefined, "the compatibility helper stays local to this script");
  assert.equal(section.open, false);
  section.querySelector("summary").click();
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(section.open, true);
  assert.equal(section.querySelector("summary").getAttribute("aria-expanded"), "true");
  assert.equal(calls.length, 0, "opening + does not submit an inquiry");
  for (const name of ["nickname", "line_id", "message"]) form.elements.namedItem(name).value = contact[name];
  const file = new dom.window.File(["fixture document"], "audit.pdf", {type: "application/pdf"});
  const input = form.querySelector("[data-direct-contact-files]");
  Object.defineProperty(input, "files", {value: [file]});
  input.dispatchEvent(new dom.window.Event("change", {bubbles: true}));
  assert.match(section.querySelector("[data-direct-contact-file-list]").textContent, /audit\.pdf/);
  assert.equal(calls.length, 0);
  form.dispatchEvent(new dom.window.Event("submit", {bubbles: true, cancelable: true}));
  for (let i = 0; i < 100 && !form.hidden; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(form.hidden, true);
  assert.deepEqual(calls.map(call => call.method), ["POST", "PUT", "POST"]);
  assert.deepEqual(JSON.parse(calls[2].body), {...contact, phone: "", attachments: [ref]});
  assert.deepEqual(errors, []);
});

test("compiled popup preserves its draft and selected files across close, native cancel and a failed send", async t => {
  const built = await build({entryPoints: [fileURLToPath(new URL("../src/job-board-direct-contact-form.js", import.meta.url))],
    bundle: true, format: "esm", platform: "browser", target: "es2022", keepNames: true, write: false});
  const compiled = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
  const errors = [], calls = [], revoked = [], console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error.detail?.message || error.message));
  const ref = "DCA-" + "b".repeat(32), endpoint = `https://sigil.mmdbkk.com${PREFIX}/${JOB_ID}/direct-contact`;
  let failSend = true;
  const dom = new JSDOM(compiled.directContactMarkup(JOB_ID, {popup: true}), {url: endpoint, runScripts: "dangerously", virtualConsole: console,
    beforeParse(window) {
      // JSDOM exposes dialog elements but not the browser's modal lifecycle.
      window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
      window.HTMLDialogElement.prototype.close = function () { this.open = false; this.dispatchEvent(new window.Event("close")); };
      window.URL.createObjectURL = () => "blob:fixture-private-photo";
      window.URL.revokeObjectURL = url => revoked.push(url);
      window.fetch = async (url, options) => {
        calls.push({url, method: options.method, body: options.body});
        if (url === endpoint + "/upload-grant") return Response.json({ok: true, upload: {url: endpoint + "/uploads/1?token=fixture", content_type: "image/jpeg"}});
        if (options.method === "PUT") return Response.json({ok: true, attachment_ref: ref});
        assert.equal(url, endpoint);
        if (failSend) { failSend = false; return Response.json({ok: false, error: "fixture_retry"}, {status: 503}); }
        return Response.json({ok: true});
      };
    },
  });
  t.after(() => dom.window.close());
  const doc = dom.window.document, dialog = doc.getElementById("direct-contact"), trigger = doc.getElementById("direct-contact-trigger");
  const form = doc.getElementById("direct-contact-form"), close = dialog.querySelector("[data-direct-contact-close]"), submit = form.querySelector("button[type=submit]");
  assert.equal(dialog.tagName, "DIALOG");
  assert.equal(dialog.open, false);
  assert.equal(trigger.getAttribute("aria-haspopup"), "dialog");
  assert.equal(trigger.getAttribute("aria-controls"), dialog.id);
  trigger.click();
  assert.equal(dialog.open, true);
  assert.equal(doc.activeElement.id, dialog.getAttribute("aria-labelledby"));
  for (const name of ["nickname", "line_id", "message"]) form.elements.namedItem(name).value = contact[name];
  const file = new dom.window.File(["fixture private picture"], "private-picture.jpg", {type: "image/jpeg"});
  const input = form.querySelector("[data-direct-contact-files]");
  Object.defineProperty(input, "files", {value: [file]});
  input.dispatchEvent(new dom.window.Event("change", {bubbles: true}));
  const fileRow = form.querySelector("[data-direct-contact-file-list]").firstElementChild;
  close.click();
  assert.equal(dialog.open, false);
  assert.equal(doc.activeElement, trigger);
  assert.equal(trigger.getAttribute("aria-expanded"), "false");
  trigger.click();
  assert.equal(doc.getElementById("direct-contact-form"), form, "the same mounted form is reused");
  for (const name of ["nickname", "line_id", "message"]) assert.equal(form.elements.namedItem(name).value, contact[name]);
  assert.equal(form.querySelector("[data-direct-contact-file-list]").firstElementChild, fileRow);
  assert.deepEqual(revoked, [], "closing does not discard selected file objects or previews");
  assert.equal(calls.length, 0, "opening, closing and selecting a file never sends it");
  form.dispatchEvent(new dom.window.Event("submit", {bubbles: true, cancelable: true}));
  assert.equal(form.elements.namedItem("message").disabled, true);
  for (let i = 0; i < 100 && submit.disabled; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(submit.disabled, false);
  assert.equal(form.hidden, false);
  assert.equal(form.elements.namedItem("message").value, contact.message);
  assert.match(dialog.querySelector("[data-direct-contact-status]").textContent, /ข้อมูลที่กรอกและไฟล์ยังอยู่/);
  // The browser delivers cancel for Esc, then closes unless it was prevented.
  const cancel = new dom.window.Event("cancel", {cancelable: true});
  dialog.dispatchEvent(cancel);
  assert.equal(cancel.defaultPrevented, false, "native Escape dismissal is not blocked");
  dialog.close();
  assert.equal(doc.activeElement, trigger);
  trigger.click();
  assert.equal(form.querySelector("[data-direct-contact-file-list]").firstElementChild, fileRow);
  assert.deepEqual(revoked, []);
  form.dispatchEvent(new dom.window.Event("submit", {bubbles: true, cancelable: true}));
  for (let i = 0; i < 100 && !form.hidden; i++) await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(form.hidden, true);
  assert.equal(dialog.open, false);
  assert.equal(doc.activeElement, trigger);
  assert.match(trigger.textContent, /ได้รับข้อความส่วนตัวแล้ว/);
  assert.deepEqual(calls.map(call => call.method), ["POST", "PUT", "POST", "POST"], "retry reuses the same privately uploaded attachment");
  assert.equal(calls[1].body, file, "the selected file survives dialog close and reopen");
  assert.deepEqual(JSON.parse(calls[3].body), {...contact, phone: "", attachments: [ref]});
  assert.deepEqual(revoked, ["blob:fixture-private-photo"]);
  assert.deepEqual(errors, []);
});

class MemoryR2 {
  constructor() { this.rows = new Map(); this.failReceiptOnce = false; }
  async put(key, value, options = {}) {
    if (this.failReceiptOnce && key.includes("/direct-contact-attachments/")) {
      this.failReceiptOnce = false;
      throw Error("fixture_receipt_write_failed");
    }
    if (options.onlyIf?.etagDoesNotMatch === "*" && this.rows.has(key)) return null;
    const bytes = typeof value === "string" ? new TextEncoder().encode(value) : new Uint8Array(value);
    this.rows.set(key, { bytes: bytes.slice(), options });
    return { key };
  }
  async get(key) {
    const row = this.rows.get(key);
    return row ? {
      size: row.bytes.byteLength, customMetadata: row.options.customMetadata || {},
      text: async () => new TextDecoder().decode(row.bytes),
      arrayBuffer: async () => row.bytes.slice().buffer,
    } : null;
  }
  async head(key) { return this.get(key); }
  async delete(key) { this.rows.delete(key); }
  async list({ prefix = "", limit = 1000 } = {}) {
    return { objects: [...this.rows.keys()].filter(key => key.startsWith(prefix)).slice(0, limit).map(key => ({ key })) };
  }
}

function environment() {
  const alerts = [];
  return {
    PUBLIC_ACCESS_EVIDENCE: new MemoryR2(), PUBLIC_JOB_BOARD_SIGNING_SECRET: SECRET,
    INTERNAL_TOKEN: "owner-test-token", ALLOWED_ORIGINS: "https://sigil.mmdbkk.com", alerts,
    MODEL_AUTH: { fetch: async request => {
      const url = new URL(request.url);
      assert.equal(url.hostname, "model-auth.internal", "fixture never calls a real notification service");
      const body = await request.json();
      if (url.pathname === "/__internal/model-job-board/validate") {
        assert.ok(body.token);
        return Response.json({ ok: true, model_record_id: "rec12345678901234" });
      }
      assert.equal(url.pathname, "/__internal/job-board/direct-contact-alert");
      alerts.push(body);
      return Response.json({ ok: true, delivery: "sent" });
    } },
  };
}

async function call(env, path, { method = "GET", body, headers = {} } = {}) {
  const init = { method, headers: new Headers(headers) };
  if (body !== undefined) {
    if (body instanceof Blob) init.body = body;
    else { init.body = JSON.stringify(body); init.headers.set("content-type", "application/json"); }
  }
  return handlePublicJobBoardV2Request(new Request(`https://sigil.mmdbkk.com${path}`, init), env);
}

async function createJob(env, id = JOB_ID, overrides = {}) {
  const response = await call(env, `${PREFIX}/internal/jobs`, { method: "POST", headers: ownerHeaders, body: {
    id, status: "published", world: "public", listing_kind: "recruitment",
    title: "Local attachment fixture", brief: "Local attachment fixture", ...overrides,
  } });
  assert.equal(response.status, 201, await response.clone().text());
}

async function cookieFor(env, id = JOB_ID, model = false) {
  let cookie = "";
  if (model) {
    const handoff = await call(env, `${PREFIX}?mmd_job_board_handoff=fixture-model`);
    assert.equal(handoff.status, 303);
    cookie = handoff.headers.get("set-cookie").split(";", 1)[0];
  }
  const detail = await call(env, `${PREFIX}/${id}`, { headers: { cookie } });
  assert.equal(detail.status, 200);
  return [cookie, detail.headers.get("set-cookie").split(";", 1)[0]].filter(Boolean).join("; ");
}

async function fixture(overrides = {}) {
  const env = environment();
  await createJob(env, JOB_ID, overrides);
  const cookie = await cookieFor(env);
  return { env, cookie, endpoint: `${PREFIX}/${JOB_ID}/direct-contact` };
}

async function grant(env, cookie, { id = JOB_ID, slot = 1, name = "private-file.pdf", content_type = "application/pdf", size = 3 } = {}) {
  const response = await call(env, `${PREFIX}/${id}/direct-contact/upload-grant`, {
    method: "POST", headers: { cookie }, body: { slot, name, content_type, size },
  });
  assert.equal(response.status, 200, await response.clone().text());
  return response.json();
}

function upload(env, cookie, granted, bytes = [1, 2, 3], extraHeaders = {}) {
  return call(env, granted.upload.url, {
    method: "PUT", headers: { cookie, "content-type": granted.upload.content_type, ...extraHeaders },
    body: new Blob([new Uint8Array(bytes)]),
  });
}

async function attach(env, cookie, options = {}) {
  const granted = await grant(env, cookie, options);
  const result = await upload(env, cookie, granted);
  assert.equal(result.status, 200, await result.clone().text());
  return { granted, ...(await result.json()) };
}

function send(env, cookie, body = contact, id = JOB_ID) {
  return call(env, `${PREFIX}/${id}/direct-contact`, { method: "POST", headers: { cookie }, body });
}

async function candidates(env, id = JOB_ID) {
  const response = await call(env, `${PREFIX}/internal/jobs/${id}/candidates`, { headers: ownerHeaders });
  assert.equal(response.status, 200);
  return (await response.json()).candidates;
}

test("optional unrestricted attachments remain private until the complete inquiry is atomically submitted", async () => {
  const { env, cookie, endpoint } = await fixture();
  const types = ["application/pdf", "image/svg+xml", "application/zip", "audio/mpeg", ""];
  const refs = [];
  for (let i = 0; i < types.length; i += 1) {
    const uploaded = await attach(env, cookie, { slot: i + 1, name: i ? `private-${i}.file` : "../ประวัติ\r\n\u202e.pdf", content_type: types[i] });
    assert.match(uploaded.attachment_ref, /^DCA-[a-f0-9]{32}$/);
    assert.equal(uploaded.private, true);
    assert.doesNotMatch(JSON.stringify(uploaded), /private-media|ประวัติ|private-\d/);
    refs.push(uploaded.attachment_ref);
  }
  assert.deepEqual(await candidates(env), [], "uploads are not yet owner-queue inquiries");
  const result = await send(env, cookie, { ...contact, attachments: refs });
  assert.equal(result.status, 201, await result.clone().text());
  assert.doesNotMatch(await result.text(), /private-media|private-\d|ประวัติ/);
  const [saved] = await candidates(env);
  assert.equal(saved.application_kind, "direct_contact");
  assert.equal(saved.submission_status, "submitted");
  assert.equal(saved.workflow_status, "direct_contact_pending_owner");
  assert.equal(saved.applicant.share_profile_consent, false);
  assert.equal(saved.media_status, "media_received");
  assert.deepEqual(saved.uploads.map(item => item.attachment_ref), refs);
  assert.deepEqual(saved.uploads.map(item => item.content_type), [...types.slice(0, -1), "application/octet-stream"]);
  assert.equal(saved.uploads[0].name, "__ประวัติ .pdf");
  assert.deepEqual(saved.controls, { auto_bind: false, auto_rate: false, auto_book: false, auto_reply: false });
  for (const item of saved.uploads) {
    assert.equal(item.kind, "attachment");
    assert.equal(item.bytes, 3);
    assert.match(item.sha256, /^[a-f0-9]{64}$/);
    assert.equal(item.key, `${ROOT}/private-media/${JOB_ID}/${saved.application_ref}/${item.slot}-${item.attachment_ref}.bin`);
    const stored = env.PUBLIC_ACCESS_EVIDENCE.rows.get(item.key);
    assert.equal(stored.options.httpMetadata.contentType, "application/octet-stream");
    assert.deepEqual([...stored.bytes], [1, 2, 3]);
  }
  assert.equal(env.alerts.length, 1);
  assert.doesNotMatch(JSON.stringify(env.alerts), /private-media|private-\d|ประวัติ|fixture-contact|Please review/);
  assert.equal((await call(env, `${PREFIX}/internal/jobs/${JOB_ID}/candidates`)).status, 403);
  const publicPage = await call(env, `${PREFIX}/${JOB_ID}`, { headers: { cookie } });
  assert.doesNotMatch(await publicPage.text(), /DCA-[a-f0-9]{32}|private-media|ประวัติ/);
  const newGrant = await call(env, endpoint + "/upload-grant", { method: "POST", headers: { cookie }, body: { slot: 1, size: 3 } });
  assert.equal(newGrant.status, 409);
});

test("a message without files keeps the existing no-consent inquiry contract", async () => {
  const { env, cookie } = await fixture();
  const result = await send(env, cookie);
  assert.equal(result.status, 201);
  const [saved] = await candidates(env);
  assert.deepEqual(saved.uploads, []);
  assert.equal(saved.media_status, "not_requested");
  assert.equal(saved.applicant.share_profile_consent, false);
  assert.equal(saved.identity.verified_model_record_id, null);
});

test("attachment grants and refs are scoped to the anonymous session, job and slot", async () => {
  const { env, cookie, endpoint } = await fixture();
  const body = { slot: 1, name: "file.pdf", content_type: "application/pdf", size: 3 };
  assert.equal((await call(env, endpoint + "/upload-grant", { method: "POST", body })).status, 401);
  assert.equal((await call(env, endpoint + "/upload-grant", { method: "POST", headers: { cookie, origin: "https://other.example" }, body })).status, 403);
  const granted = await grant(env, cookie);
  const otherCookie = await cookieFor(env);
  assert.equal((await upload(env, otherCookie, granted)).status, 403);
  assert.equal((await upload(env, cookie, granted, [1, 2, 3], { origin: "https://other.example" })).status, 403);
  assert.equal((await upload(env, cookie, { upload: { ...granted.upload, url: granted.upload.url.replace("/uploads/1?", "/uploads/2?") } })).status, 403);
  await createJob(env, "JOB-OTHER-ATTACHMENTS");
  assert.equal((await upload(env, cookie, { upload: { ...granted.upload, url: granted.upload.url.replace(JOB_ID, "JOB-OTHER-ATTACHMENTS") } })).status, 403);
  const result = await upload(env, cookie, granted);
  const ref = (await result.json()).attachment_ref;
  assert.equal((await send(env, otherCookie, { ...contact, attachments: [ref] })).status, 403);
  assert.equal((await send(env, cookie, { ...contact, attachments: [ref] }, "JOB-OTHER-ATTACHMENTS")).status, 403);
  assert.deepEqual(await candidates(env), []);
  assert.deepEqual(await candidates(env, "JOB-OTHER-ATTACHMENTS"), []);
});

test("attachment upload limits reject mismatched and oversized bodies without storing them", async () => {
  const { env, cookie, endpoint } = await fixture();
  for (const invalid of [{ slot: 0, size: 3 }, { slot: 6, size: 3 }, { slot: 1, size: 0 }, { slot: 1, size: 25 * 1024 * 1024 + 1 }, { slot: 1, size: 3, name: {} }]) {
    const response = await call(env, endpoint + "/upload-grant", { method: "POST", headers: { cookie }, body: invalid });
    assert.equal(response.status, 400);
  }
  const granted = await grant(env, cookie);
  assert.equal((await upload(env, cookie, { upload: { ...granted.upload, url: granted.upload.url.replace(/token=[^&]+/, "token=bad.invalid") } })).status, 401);
  assert.equal((await upload(env, cookie, granted, [1, 2])).status, 400);
  assert.equal((await upload(env, cookie, granted, [1, 2, 3, 4])).status, 413);
  assert.equal((await upload(env, cookie, granted, [1, 2, 3], { "content-type": "text/html" })).status, 400);
  assert.equal([...env.PUBLIC_ACCESS_EVIDENCE.rows.keys()].filter(key => key.includes("/private-media/")).length, 0);
  const url = new URL(granted.upload.url, "https://sigil.mmdbkk.com");
  const [body] = url.searchParams.get("token").split(".");
  const expired = { ...JSON.parse(Buffer.from(body, "base64url").toString("utf8")), exp: 1 };
  const expiredBody = Buffer.from(JSON.stringify(expired)).toString("base64url");
  url.searchParams.set("token", expiredBody + "." + createHmac("sha256", SECRET).update(expiredBody).digest("base64url"));
  assert.equal((await upload(env, cookie, { upload: { ...granted.upload, url: url.pathname + url.search } })).status, 401);
});

test("immutable uploads can retry identical bytes and recover a lost receipt without replacing files", async () => {
  const { env, cookie } = await fixture();
  const granted = await grant(env, cookie);
  env.PUBLIC_ACCESS_EVIDENCE.failReceiptOnce = true;
  const interrupted = await upload(env, cookie, granted);
  assert.equal(interrupted.status, 500);
  assert.deepEqual(await candidates(env), []);
  const recovered = await upload(env, cookie, granted);
  assert.equal(recovered.status, 200, await recovered.clone().text());
  const ref = (await recovered.json()).attachment_ref;
  assert.equal((await upload(env, cookie, granted)).status, 200);
  assert.equal((await upload(env, cookie, granted, [3, 2, 1])).status, 409);
  assert.equal((await send(env, cookie, { ...contact, attachments: [ref] })).status, 201);
  const [saved] = await candidates(env);
  assert.deepEqual([...env.PUBLIC_ACCESS_EVIDENCE.rows.get(saved.uploads[0].key).bytes], [1, 2, 3]);
  assert.equal((await upload(env, cookie, granted)).status, 409, "sent inquiries cannot receive late uploads");
});

test("missing, duplicate, expired and incomplete attachment selections never create partial inquiries", async () => {
  const { env, cookie } = await fixture();
  const first = await attach(env, cookie);
  const sameSlot = await attach(env, cookie, { name: "replacement.pdf" });
  const ref = first.attachment_ref;
  for (const attachments of [null, {}, "bad", [ref, ref], Array(6).fill(ref), ["DCA-" + "0".repeat(32)], [ref, sameSlot.attachment_ref]]) {
    const response = await send(env, cookie, { ...contact, attachments });
    assert.ok([400, 403].includes(response.status), `${JSON.stringify(attachments)}: ${await response.text()}`);
    assert.deepEqual(await candidates(env), []);
  }
  const receiptKey = [...env.PUBLIC_ACCESS_EVIDENCE.rows.keys()].find(key => key.includes("/direct-contact-attachments/") && key.endsWith(`${ref}.json`));
  const receipt = JSON.parse(await (await env.PUBLIC_ACCESS_EVIDENCE.get(receiptKey)).text());
  await env.PUBLIC_ACCESS_EVIDENCE.put(receiptKey, JSON.stringify({ ...receipt, expires_at: "2000-01-01T00:00:00.000Z" }));
  assert.equal((await send(env, cookie, { ...contact, attachments: [ref] })).status, 410);
  await env.PUBLIC_ACCESS_EVIDENCE.put(receiptKey, JSON.stringify(receipt));
  await env.PUBLIC_ACCESS_EVIDENCE.delete(receipt.upload.key);
  assert.equal((await send(env, cookie, { ...contact, attachments: [ref] })).status, 409);
  assert.deepEqual(await candidates(env), []);
  assert.equal(env.alerts.length, 0);
});

test("concurrent submissions preserve one complete message and attachment set, with one notification", async () => {
  const { env, cookie } = await fixture();
  const first = await attach(env, cookie);
  const second = await attach(env, cookie, { slot: 2, name: "second.zip", content_type: "application/zip" });
  const payloads = [
    { ...contact, message: "First complete selection", attachments: [first.attachment_ref] },
    { ...contact, message: "Second complete selection", attachments: [second.attachment_ref] },
  ];
  const results = await Promise.all(payloads.map(payload => send(env, cookie, payload)));
  assert.deepEqual(results.map(result => result.status).sort(), [200, 201]);
  const receipts = await Promise.all(results.map(result => result.json()));
  assert.equal(receipts[0].contact_ref, receipts[1].contact_ref);
  const [saved] = await candidates(env);
  const winner = payloads.find(payload => payload.message === saved.applicant.direct_contact_message);
  assert.ok(winner);
  assert.deepEqual(saved.uploads.map(item => item.attachment_ref), winner.attachments);
  const before = JSON.stringify(saved);
  assert.equal((await send(env, cookie, { ...contact, message: "Retry must not replace", attachments: [] })).status, 200);
  assert.equal(JSON.stringify((await candidates(env))[0]), before);
  assert.equal(env.alerts.length, 1);
});

test("Private attachments require a current Model session and reveal on grant, upload and final submit", async () => {
  const { env, cookie, endpoint } = await fixture({ world: "private", confidentiality: true });
  const body = { slot: 1, name: "private.pdf", content_type: "application/pdf", size: 3 };
  assert.equal((await call(env, endpoint + "/upload-grant", { method: "POST", headers: { cookie }, body })).status, 401);
  const modelCookie = await cookieFor(env, JOB_ID, true);
  assert.equal((await call(env, endpoint + "/upload-grant", { method: "POST", headers: { cookie: modelCookie }, body })).status, 403);
  const reveal = await call(env, `${PREFIX}/${JOB_ID}/reveal`, { method: "POST", headers: { cookie: modelCookie } });
  assert.equal(reveal.status, 303);
  const revealed = modelCookie + "; " + reveal.headers.get("set-cookie").split(";", 1)[0];
  const granted = await grant(env, revealed);
  assert.equal((await upload(env, modelCookie, granted)).status, 403);
  const uploaded = await upload(env, revealed, granted);
  assert.equal(uploaded.status, 200);
  const ref = (await uploaded.json()).attachment_ref;
  assert.equal((await send(env, modelCookie, { ...contact, attachments: [ref] })).status, 403);
  assert.deepEqual(await candidates(env), []);
  assert.equal((await send(env, revealed, { ...contact, attachments: [ref] })).status, 201);
});

test("closing a job invalidates unused upload grants and unsent attachment selections", async () => {
  const { env, cookie } = await fixture();
  const { attachment_ref: ref } = await attach(env, cookie);
  const pending = await grant(env, cookie, { slot: 2 });
  const close = await call(env, `${PREFIX}/internal/jobs/${JOB_ID}/status`, { method: "POST", headers: ownerHeaders, body: { status: "closed" } });
  assert.equal(close.status, 200);
  assert.equal((await upload(env, cookie, pending)).status, 404);
  assert.equal((await send(env, cookie, { ...contact, attachments: [ref] })).status, 404);
  assert.deepEqual(await candidates(env), []);
});

test("a viewer restriction revokes file uploads and unsent attachments using the current session", async () => {
  const { env, cookie } = await fixture();
  const { attachment_ref: ref } = await attach(env, cookie);
  const pending = await grant(env, cookie, { slot: 2 });
  const viewers = await (await call(env, `${PREFIX}/internal/viewers`, { headers: ownerHeaders })).json();
  assert.equal(viewers.viewers.length, 1);
  const block = await call(env, `${PREFIX}/internal/viewers/${viewers.viewers[0].viewer_ref}/action`, {
    method: "POST", headers: ownerHeaders, body: { action: "ban_job_link", job_id: JOB_ID },
  });
  assert.equal(block.status, 200);
  assert.equal((await upload(env, cookie, pending)).status, 404);
  assert.equal((await send(env, cookie, { ...contact, attachments: [ref] })).status, 404);
  assert.deepEqual(await candidates(env), []);
});

test("the TarT campaign and ordinary application uploads do not acquire the unrestricted attachment path", async () => {
  const { env, cookie } = await fixture();
  const tart = "JOB-20261128-DB176888EFA5";
  await createJob(env, tart);
  const tartCookie = await cookieFor(env, tart);
  assert.equal((await call(env, `${PREFIX}/${tart}/direct-contact/upload-grant`, { method: "POST", headers: { cookie: tartCookie }, body: { slot: 1, size: 3 } })).status, 404);
  const interest = await call(env, `${PREFIX}/${JOB_ID}/interest`, { method: "POST", headers: { cookie }, body: { form_version: "job-interest-short-v1" } });
  assert.equal(interest.status, 201);
  const { application_ref } = await interest.json();
  const ordinary = await call(env, `${PREFIX}/${JOB_ID}/applications/${application_ref}/upload-grant`, {
    method: "POST", headers: { cookie }, body: { slot: 1, size: 3, content_type: "application/pdf" },
  });
  assert.equal(ordinary.status, 415, "ordinary application photo rules stay unchanged");
});
