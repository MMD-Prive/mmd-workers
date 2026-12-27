import test from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { JSDOM, VirtualConsole } from "jsdom";
import { jobBoardTelegramMarkup, jobBoardTelegramScript } from "../src/job-board-telegram-form.js";

const JOB = "JOB-20261214-4B0C9E512589", APP = "APP-FORM-TELEGRAM";
const BASE = "/public/api/jobs/" + JOB;
const LINK = "https://t.me/mmdprivebot?start=jbt_" + "a".repeat(43);
const notConnected = { ok: true, state: "not_connected", telegram_verified: false };
const pending = { ok: true, state: "connect_required", telegram_verified: false, connect_url: LINK };
let compiled;
async function formCode() {
  if (!compiled) {
    const built = await build({ entryPoints: [fileURLToPath(new URL("../src/job-interest-short-form.js", import.meta.url))],
      bundle: true, format: "esm", platform: "browser", target: "es2022", keepNames: true, write: false });
    compiled = await import("data:text/javascript;base64," + Buffer.from(built.outputFiles[0].text).toString("base64"));
  }
  return compiled;
}
async function settle(predicate) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (predicate()) return;
    await new Promise(resolve => setImmediate(resolve));
  }
  assert.ok(predicate(), "client action settled");
}
async function fixture({ holdUploads = false, startResponse, statusResponse, submissionResponse, receiptOnly = false } = {}) {
  const code = await formCode(), calls = [], errors = [], nav = [];
  const markup = receiptOnly ? jobBoardTelegramMarkup(APP) + jobBoardTelegramScript(JOB)
    : code.shortFormMarkup(JOB, "Fixture job", String) + code.shortFormScript(JOB);
  const console = new VirtualConsole();
  console.on("jsdomError", error => errors.push(error.detail?.message || error.message));
  const dom = new JSDOM(markup, { url: "https://sigil.mmdbkk.com" + BASE + "/apply", runScripts: "dangerously", virtualConsole: console,
    beforeParse(window) {
      window.URL.createObjectURL = () => "blob:fixture";
      window.URL.revokeObjectURL = () => {};
      window.open = (...args) => { nav.push(args); };
      window.XMLHttpRequest = class {
        upload = {};
        open(method,url) { this.method=method; this.url=url; }
        setRequestHeader(name,value) { this.type=value; }
        send(file) {
          assert.equal(this.method,"PUT");
          assert.equal(this.type,file.type);
          const slot = this.url.match(/uploads\/(\d+)/)[1];
          calls.push({url:this.url,options:{method:this.method,body:file},xhr:this,slot});
          if (!holdUploads) this.finish(slot);
        }
        finish(slot) {
          this.status=200; this.response={ok:true, upload_ref: APP+":"+slot}; this.onload();
        }
      };
      window.fetch = async (url, options) => {
        calls.push({ url, options });
        assert.equal(options.credentials, "same-origin");
        if (url === BASE + "/interest") return Response.json({ ok: true, application_ref: APP });
        if (url.endsWith("/upload-grant")) return Response.json({ ok: true, upload: { url: BASE + "/applications/" + APP + "/uploads/" + JSON.parse(options.body).slot + "?token=fixture" } });
        if (url.endsWith("/submit")) return submissionResponse ? submissionResponse() : Response.json({ ok: true, application_ref: APP });
        assert.equal(options.cache, "no-store");
        if (url === BASE + "/telegram/start") {
          assert.equal(options.method, "POST");
          assert.deepEqual(JSON.parse(options.body), { application_ref: APP });
          return startResponse ? startResponse() : Response.json(pending);
        }
        assert.equal(url, BASE + "/telegram/status?application_ref=" + APP);
        assert.equal(options.method, "GET");
        return statusResponse ? statusResponse() : Response.json(notConnected);
      };
    },
  });
  const q = selector => dom.window.document.querySelector(selector);
  async function submit() {
    const form = q("[data-short-interest]");
    for (const [key, value] of Object.entries({ nickname: "Fixture", line_id: "fixture", age: "27", height_cm: "180", weight_kg: "72", area: "สาทร", available_at: "2026-12-18T20:00", work_scope: "Events" })) {
      form.elements.namedItem(key).value = value;
    }
    form.elements.namedItem("share_profile_consent").checked = true;
    const input = q('[data-slot="1"]');
    Object.defineProperty(input, "files", { value: [new dom.window.File(["fixture photo"], "photo.jpg", { type: "image/jpeg" })] });
    input.dispatchEvent(new dom.window.Event("change", { bubbles: true }));
    form.dispatchEvent(new dom.window.Event("submit", { bubbles: true, cancelable: true }));
    if (holdUploads) return;
    await settle(() => calls.some(call => call.url.endsWith("/submit")) && /ได้รับโปรไฟล์|ยังยืนยัน/.test(q("[data-short-status]").textContent));
    await settle(() => !q("[data-job-telegram-contact]").hidden || /ยังยืนยัน/.test(q("[data-short-status]").textContent));
  }
  async function click(selector) {
    q(selector).click();
    await settle(() => !q(selector).disabled);
  }
  return { dom, q, calls, errors, nav, submit, click };
}

test("compiled form offers optional Telegram only after successful submission and never opens an app automatically", async () => {
  let connected = false;
  const f = await fixture({ statusResponse: () => Response.json(connected ? { ok: true, state: "verified", telegram_verified: true, telegram_username: "fixture_person" } : notConnected) });
  try {
    assert.deepEqual(f.errors, []);
    assert.equal(f.q("[data-job-telegram-contact]").hidden, true);
    assert.equal(f.calls.length, 0);
    await f.submit();
    await settle(() => !f.q("[data-telegram-check]").disabled);
    assert.match(f.q("[data-short-status]").textContent, /ได้รับโปรไฟล์/);
    assert.equal(f.q('[data-short-interest] button[type="submit"]').disabled, true);
    assert.equal(f.calls.filter(call => call.url.endsWith("/telegram/start")).length, 0);
    await f.click("[data-telegram-start]");
    assert.equal(f.q("[data-telegram-open]").href, LINK);
    assert.equal(f.q("[data-telegram-open]").target, "_blank");
    assert.equal(f.q("[data-telegram-open]").rel, "noopener noreferrer");
    assert.match(f.q("[data-telegram-status]").textContent, /กลับมาหน้าเว็บเดิมนี้/);
    assert.deepEqual(f.nav, []);
    connected = true;
    f.dom.window.dispatchEvent(new f.dom.window.Event("focus"));
    await settle(() => f.q("[data-telegram-start]").hidden && !f.q("[data-telegram-check]").disabled);
    assert.equal(f.q("[data-telegram-status]").textContent, "ยืนยันช่องทาง Telegram แล้ว · @fixture_person");
    assert.equal(f.q("[data-telegram-open]").hasAttribute("href"), false);
    assert.equal(f.calls.filter(call => call.url.endsWith("/submit")).length, 1);
    assert.doesNotMatch(f.q("[data-telegram-status]").textContent, /Model|MY MODEL|ยืนยันตัวตน/);
    assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test("Telegram failures and expiry never undo or repeat the submitted profile", async () => {
  let expired = false, fail = true;
  const f = await fixture({ startResponse: () => fail ? Response.json({ ok: false }, { status: 503 }) : Response.json(pending),
    statusResponse: () => Response.json(expired ? { ok: true, state: "expired", telegram_verified: false } : notConnected) });
  try {
    await f.submit(); await settle(() => !f.q("[data-telegram-check]").disabled);
    await f.click("[data-telegram-start]");
    assert.match(f.q("[data-telegram-status]").textContent, /ข้อมูลสมัครของคุณส่งแล้ว/);
    assert.equal(f.q('[data-short-interest] button[type="submit"]').disabled, true);
    fail = false; await f.click("[data-telegram-start]");
    assert.equal(f.q("[data-telegram-open]").href, LINK);
    expired = true; await f.click("[data-telegram-check]");
    assert.match(f.q("[data-telegram-status]").textContent, /หมดอายุ/);
    assert.equal(f.q("[data-telegram-open]").hasAttribute("href"), false);
    assert.equal(f.q("[data-telegram-start]").hidden, false);
    assert.equal(f.calls.filter(call => call.url.endsWith("/telegram/start")).length, 2, "expiry does not automatically request a new token");
    assert.equal(f.calls.filter(call => call.url.endsWith("/submit")).length, 1);
  } finally { f.dom.window.close(); }
});

test("a returned receipt must confirm this exact application before enabling Telegram", async () => {
  const f = await fixture({ submissionResponse: () => Response.json({ ok: true, application_ref: "APP-SOMEONE-ELSE" }) });
  try {
    await f.submit();
    assert.equal(f.q("[data-job-telegram-contact]").hidden, true);
    assert.equal(f.calls.some(call => call.url.includes("/telegram/")), false);
  } finally { f.dom.window.close(); }
});

test("unsafe bot links and contradictory verification states never become verified UI", async () => {
  for (const response of [
    { ...pending, connect_url: "javascript:alert(1)" },
    { ...pending, connect_url: LINK.replace("t.me/", "evil.example/") },
    { ...pending, connect_url: LINK + "&next=https://evil.example/" },
    { ok: true, state: "verified", telegram_verified: false },
  ]) {
    const f = await fixture({ receiptOnly: true, startResponse: () => Response.json(response) });
    try {
      await settle(() => !f.q("[data-telegram-check]").disabled);
      await f.click("[data-telegram-start]");
      assert.equal(f.q("[data-telegram-open]").hasAttribute("href"), false);
      assert.doesNotMatch(f.q("[data-telegram-status]").textContent, /ยืนยันช่องทาง Telegram แล้ว/);
      assert.equal(f.q("[data-telegram-start]").hidden, false);
      assert.deepEqual(f.nav, []);
    } finally { f.dom.window.close(); }
  }
});

test("server-rendered submission receipt restores contact status with a read and no form resubmission", async () => {
  const f = await fixture({ receiptOnly: true, statusResponse: () => Response.json({ ok: true, state: "verified", telegram_verified: true }) });
  try {
    await settle(() => f.q("[data-telegram-start]").hidden);
    assert.equal(f.q("[data-job-telegram-contact]").hidden, false);
    assert.equal(f.q("[data-short-interest]"), null);
    assert.deepEqual(f.calls.map(call => call.options.method), ["GET"]);
    assert.match(f.q("[data-telegram-status]").textContent, /ยืนยันช่องทาง Telegram แล้ว/);
    assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test("photo progress shows actual bytes and waits for storage", async () => {
  const f = await fixture({holdUploads:true});
  try {
    const {q,dom,calls} = f, meter = q("[data-upload-progress]"), button=q("button[type=submit]");
    const uploads = () => calls.filter(c=>c.xhr);
    await f.submit();
    await settle(()=>uploads().length===1);
    const first=uploads()[0].xhr;
    first.upload.onprogress({lengthComputable:true,loaded:3,total:12});
    assert.equal(meter.value,25);
    assert.equal(meter.hidden,false);
    first.upload.onload();
    assert.match(q("[data-short-status]").textContent,/รอระบบบันทึก/);
    assert.equal(calls.some(c=>c.url.endsWith("/submit")),false);
    first.finish("1");
    await settle(()=>button.textContent==="ส่งข้อมูลแล้ว");
    assert.equal(meter.hidden,true);
  } finally { f.dom.window.close(); }
});

test("clip progress and retry keep a saved photo and do not submit on a mismatched receipt",async()=>{
  const f=await fixture({holdUploads:true});
  try {
    const {q,dom,calls}=f;
    const uploads=()=>calls.filter(c=>c.xhr);
    const retry=()=>q("[data-short-interest]").dispatchEvent(new dom.window.Event("submit",{cancelable:true}));
    const clip=q('[data-slot="9"]');
    await f.submit();
    await settle(()=>uploads().length===1);
    uploads()[0].xhr.onerror();
    const button=q("button[type=submit]");
    await settle(()=>!button.disabled);
    Object.defineProperty(clip,"files",{value:[new dom.window.File(["1234567890"],"clip.mp4",{type:"video/mp4"})]});
    clip.dispatchEvent(new dom.window.Event("change"));
    retry();
    await settle(()=>uploads().length===2);
    uploads()[1].xhr.finish("1");
    await settle(()=>uploads().length===3);
    const xhr=uploads()[2].xhr;
    xhr.upload.onprogress({lengthComputable:false,loaded:7,total:0});
    assert.match(button.textContent,/คลิป.*70%/);
    assert.match(q("[data-short-status]").textContent,/ไฟล์ 2\/2/);
    xhr.upload.onload();
    assert.equal(button.disabled,true);
    assert.equal(q("[data-upload-progress]").value,100);
    retry();
    xhr.finish("1");
    await settle(()=>!button.disabled);
    assert.match(q("[data-short-status]").textContent,/บันทึกแล้ว 1\/2/);
    assert.equal(calls.some(c=>c.url.endsWith("/submit")),false);
    retry();
    await settle(()=>uploads().length===4);
    assert.deepEqual(uploads().map(c=>c.slot),["1","1","9","9"]);
    uploads()[3].xhr.finish("9");
    await settle(()=>button.textContent==="ส่งข้อมูลแล้ว");
    assert.equal(calls.filter(c=>c.url.endsWith("/submit")).length,1);
    assert.deepEqual(f.errors,[]);
  } finally { f.dom.window.close(); }
});
