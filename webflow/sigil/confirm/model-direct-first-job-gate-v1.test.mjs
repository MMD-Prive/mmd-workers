import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

const confirm = readFileSync(new URL("./model-direct-first-job-gate-v1.js", import.meta.url), "utf8");
const jobDay = readFileSync(new URL("../model/job-day-direct-first-gate-v1.js", import.meta.url), "utf8");
const consoleLinks = readFileSync(new URL("../model/model-console-rules-links-v1.js", import.meta.url), "utf8");

test("confirmation details are intercepted behind canonical direct-job gate",()=>{
  assert.match(confirm,/\/v1\/model\/direct-job-gate\/status/);
  assert.match(confirm,/url\.pathname !== DETAILS/);
  assert.match(confirm,/throw new Error\("job_day_rules_required"\)/);
  assert.match(confirm,/อ่านกติกาวันทำงาน/);
  assert.match(confirm,/ก่อนดูรายละเอียดงานแรก/);
});

test("Job Day acknowledgement returns only to exact signed model confirmation path",()=>{
  assert.match(jobDay,/\/v1\/model\/direct-job-gate\/ack/);
  assert.match(jobDay,/params\.get\("source"\) !== "direct_first_job"/);
  assert.match(jobDay,/u\.pathname !== "\/sigil\/confirm\/job-model"/);
  assert.match(jobDay,/ฉันอ่านและเข้าใจแล้ว/);
  assert.match(jobDay,/เปิดรายละเอียดงาน/);
});

for (const [query, htmlLang, english] of [["en", "th", true], ["th", "en", false], ["", "en-GB", true]]) {
  test(`Job Day acknowledgement and retry follow ${query || htmlLang} and keep the same job`, async () => {
    const status = {};
    const button = {dataset: {}, setAttribute() {}, addEventListener(_, fn) { this.click = fn; }};
    const root = {querySelector: s => s.includes("btn-primary") ? button : status};
    const replies = [{status: 500}, {status: 401, error: "model_session_expired"}, {status: 200, ok: true}];
    const dest = "/sigil/confirm/job-model?t=test-only";
    let target;
    runInNewContext(jobDay, {
      URL,
      document: {documentElement: {lang: htmlLang}, getElementById: () => root},
      location: {
        href: "https://qa.invalid/guide?source=direct_first_job&t=test-only&lang=" + query,
        replace: url => { target = url; },
      },
      fetch: async () => {
        const reply = replies.shift();
        return {...reply, json: async () => reply};
      },
      setTimeout: fn => fn(),
    });
    const label = english ? "I’ve read and understood the guide" : "ฉันอ่านและเข้าใจแล้ว";
    const click = () => button.click({preventDefault() {}});
    assert.equal(button.textContent, label);
    const saving = click();
    assert.equal(button.textContent, english ? "Saving…" : "กำลังบันทึก…");
    await click();
    await saving;
    assert.equal(replies.length, 2);
    assert.equal(button.textContent, label);
    assert.match(status.textContent, english ? /try again/ : /ลองอีกครั้ง/);
    await click();
    const login = new URL(target);
    assert.equal(login.searchParams.get("return_to"), dest);
    if (english) assert.equal(login.searchParams.get("lang"), "en");
    button.dataset.busy = "0";
    await click();
    assert.equal(button.textContent, english ? "Open job details" : "เปิดรายละเอียดงาน");
    assert.match(status.textContent, english ? /Returning to your job/ : /กำลังกลับไปที่งาน/);
    assert.equal(target, dest + '&lang=' + (english ? 'en' : 'th'));
  });
}

test("Model Console exposes only the two world-level rules links",()=>{
  assert.match(consoleLinks,/href="\/rules\/model"/);
  assert.match(consoleLinks,/href="\/rules\/public-model-work"/);
  assert.doesNotMatch(consoleLinks,/rules\/model\/private\/job-day/);
  assert.equal((consoleLinks.match(/<a class=/g)||[]).length,2);
});


test("first-job status and acknowledgement both use the canonical session host with credentials", () => {
  assert.match(confirm, /const STATUS = "https:\/\/mmdbkk\.com\/v1\/model\/direct-job-gate\/status"/);
  assert.match(jobDay, /const ACK = "https:\/\/mmdbkk\.com\/v1\/model\/direct-job-gate\/ack"/);
  assert.match(confirm, /credentials: "include"/);
  assert.match(jobDay, /credentials: "include"/);
});

test("job-model return_to carries only the signed token so MY MODEL accepts it", () => {
  const runtime = readFileSync(new URL("./job-model-runtime-v1.js", import.meta.url), "utf8");
  const worker = readFileSync(new URL("../../../model-dashboard-presentation-worker/src/index.js", import.meta.url), "utf8");
  const normalize = new Function(`${worker.match(/function normalizeModelConfirmationReturnTo[\s\S]*?\n}\n/)[0]}; return normalizeModelConfirmationReturnTo;`)();
  const t = "eyJzZXNzaW9uX2lkIjoic2Vzc19hYmMxMjM0NTYifQ.sig";
  assert.equal(normalize(`/sigil/confirm/job-model?t=${t}&lang=th`), "");
  assert.notEqual(normalize(`/sigil/confirm/job-model?t=${t}`), "");
  assert.match(confirm, /function modelReturnTo\(token\) \{\s*return "\/sigil\/confirm\/job-model\?t=" \+ encodeURIComponent\(token\);\s*\}/);
  assert.match(runtime, /function b\(e\)\{return"\/sigil\/confirm\/job-model\?t="\+encodeURIComponent\(e\)\}/);
  assert.doesNotMatch(runtime, /function b\(e\)\{[^}]*lang/);
});
