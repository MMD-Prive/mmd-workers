import test from "node:test";
import { runInNewContext } from "node:vm";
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

test("an expired model session offers LINE verification with a valid return target in both languages", async () => {
  const runtime = readFileSync(new URL("./job-model-runtime-v1.js", import.meta.url), "utf8");
  const gate = runtime.split(/\/\* script: [^*]+ \*\/\n/)[1];
  const worker = readFileSync(new URL("../../../model-dashboard-presentation-worker/src/index.js", import.meta.url), "utf8");
  const normalize = runInNewContext("(" + worker.match(/function normalizeModelConfirmationReturnTo[\s\S]*?\n}\n/)[0] + ")", { URL });
  for (const lang of ["th", "en"]) {
    const token = "fixture_" + lang + ".test";
    const location = new URL("https://qa.test/sigil/confirm/job-model?t=" + token + "&lang=" + lang);
    const links = [], requests = [];
    const document = {
      getElementById: () => ({}), querySelector: () => null,
      body: { appendChild() {} },
      createElement(tag) {
        const node = { style: {}, append() {}, appendChild() {}, prepend() {}, setAttribute() {}, replaceChildren() {} };
        if (tag === "a") links.push(node);
        return node;
      },
    };
    const window = { fetch: async url => {
      requests.push(new URL(url).pathname);
      return Response.json({ error: "model_session_expired" }, { status: 401 });
    } };
    runInNewContext(gate, { location, window, document, URL, Request, setTimeout, clearTimeout });
    await assert.rejects(window.fetch("https://qa.test/v1/confirm/details", {
      method: "POST", body: JSON.stringify({ expected_role: "model", t: token }),
    }), /model_session_expired/);
    assert.deepEqual(requests, ["/v1/model/direct-job-gate/status"]);
    const login = new URL(links.find(a => a.href.startsWith("https://miniapp.line.me/")).href);
    assert.equal(login.searchParams.get("handoff"), "job-confirmed");
    assert.equal(login.searchParams.get("lang"), lang);
    const back = login.searchParams.get("return_to");
    assert.equal(back, "/sigil/confirm/job-model?t=" + token);
    assert.equal(normalize(back), back);
    assert.equal(normalize(back + "&lang=" + lang), "");
  }
});
