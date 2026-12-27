import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
