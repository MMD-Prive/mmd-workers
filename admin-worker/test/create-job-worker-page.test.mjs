import test from "node:test";
import assert from "node:assert/strict";
import {
  CREATE_JOB_WORKER_PATH,
  handleCreateJobWorkerPage,
  isCreateJobWorkerPageRequest,
  paymentMiniAppUrl,
  paymentConfirmationUrl,
  modelAvailabilityLabel,
} from "../src/create-job-worker-page.js";

test("Model search distinguishes unknown availability from an explicit unavailable decision", () => {
  assert.equal(modelAvailabilityLabel({ status: "active", available: false, availability_state: "unknown" }), "ยังไม่ยืนยันความพร้อม ต้องตรวจวันเวลาที่ตกลง");
  assert.equal(modelAvailabilityLabel({ available: false }), "ยังไม่ยืนยันความพร้อม ต้องตรวจวันเวลาที่ตกลง");
  assert.equal(modelAvailabilityLabel({ available: false, availability_state: "unavailable" }), "ระบุว่าไม่พร้อมตามข้อมูล API");
  assert.equal(modelAvailabilityLabel({ available: true, availability_state: "unavailable" }), "ระบุว่าไม่พร้อมตามข้อมูล API");
  assert.equal(modelAvailabilityLabel({ available: true, availability_state: "available" }), "พร้อมตามข้อมูล API");
});

test("Create Job is served by the Worker only at its exact page route", () => {
  assert.equal(isCreateJobWorkerPageRequest(CREATE_JOB_WORKER_PATH, "GET"), true);
  assert.equal(isCreateJobWorkerPageRequest(CREATE_JOB_WORKER_PATH + "/", "HEAD"), true);
  assert.equal(isCreateJobWorkerPageRequest(CREATE_JOB_WORKER_PATH, "POST"), false);
  assert.equal(isCreateJobWorkerPageRequest(CREATE_JOB_WORKER_PATH + "/assets/app.js", "GET"), false);
});

test("Worker-owned page calls canonical APIs and never loads Lovable assets", async () => {
  const response = handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job"));
  const html = await response.text();
  for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script[1]);
  assert.match(html, /\/internal\/admin\/jobs\/create-job\/preflight/);
  assert.match(html, /id="create" disabled/);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control"), "no-store, private");
  assert.equal(response.headers.get("x-mmd-route-owner"), "admin-worker-api-create-job");
  assert.match(html, /\/v1\/admin\/clients\/lineage-lookup/);
  assert.match(html, /getAll\('client_id'\)/);
  assert.match(html, /canonical_only:true/);
  assert.match(html, /String\(x\.client_id\|\|''\)\.trim\(\)===id/);
  assert.match(html, /loadRequestedClient\(\)/);
  assert.match(html, /\/v1\/admin\/models\/search/);
  assert.match(html, /private_work/);
  assert.match(html, /customer_lane/);
  assert.match(html, /selected_access_folder/);
  assert.match(html, /\/v1\/admin\/job\/create/);
  assert.match(html, /\/v1\/admin\/job\/owner-grant/);
  assert.doesNotMatch(html, /lovable\.app|\/assets\//i);
});

test("Create Job reveals fields in dependency order and avoids unrelated defaults", async () => {
  const response = handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job"));
  const html = await response.text();
  const steps = [...html.matchAll(/data-step="(\d)"/g)].map(match => Number(match[1]));
  assert.deepEqual(steps, [0, 1, 2, 3, 4, 5, 7]);
  assert.ok(html.indexOf("ค้นหาโมเดลก่อนกำหนดงาน") < html.indexOf("1. เลือกลูกค้า"));
  assert.ok(html.indexOf("1. เลือกลูกค้า") < html.indexOf("2. กำหนดขอบเขตงาน"));
  assert.ok(html.indexOf("2. กำหนดขอบเขตงาน") < html.indexOf("3. เลือกนายแบบ"));
  assert.match(html, /name="visibility" value="private"/);
  assert.match(html, /name="visibility" value="public"/);
  assert.match(html, /id="privateScope" class="grid hide"/);
  assert.match(html, /id="publicScope" class="grid hide"/);
  assert.match(html, /id="addons" class="hide"/);
  assert.match(html, /placeholder="พิมพ์ชื่อลูกค้าหรือข้อมูลติดต่อ"/);
  assert.doesNotMatch(html, /id="cq" placeholder="เช่น Ice T"/);
  assert.match(html, /ต้นทาง: /);
  assert.match(html, /API ไม่ระบุต้นทาง/);
  assert.match(html, /ไม่มีรูป/);
  assert.match(html, /customer_payment_url/);
  assert.match(html, /ระบบจะแสดงลิงก์ชำระมัดจำ และส่งลิงก์ยืนยันหลังตรวจยอด/);
  assert.match(html, /ระบบจะแสดงลิงก์ยืนยันให้ลูกค้าและนายแบบ ยอดเต็มครบกำหนดเมื่อจบงาน/);
});

test("Create Job leaves payment method selection to the customer's payment page", async () => {
  const html = await handleCreateJobWorkerPage(
    new Request("https://mmdbkk.com/internal/admin/jobs/create-job"),
  ).text();
  assert.doesNotMatch(html, /summaryRow\('ช่องทาง'/);
  assert.doesNotMatch(html, /Payment backend ปัจจุบัน \(payment_method: promptpay\)/);
  assert.doesNotMatch(html, /payment_method:'promptpay'/);
  assert.match(html, /ลูกค้าเลือกวิธีชำระเงินเองในหน้าชำระเงิน/);
});

test("Worker-owned page supports HEAD without returning the HTML body", async () => {
  const response = handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job", { method: "HEAD" }));
  assert.equal(response.status, 200);
  assert.equal(await response.text(), "");
});

test("Create Job restores the published Payment Mini App contract", async () => {
  assert.equal(
    paymentMiniAppUrl("https://mmdbkk.com/sigil/pay?t=abc_DEF.123-xyz"),
    "https://miniapp.line.me/2010830159-0n1O3ANK?t=abc_DEF.123-xyz",
  );
  for (const value of [
    "https://mmdbkk.com/pay/checkout?t=abc.def",
    "https://evil.example/sigil/pay?t=abc.def",
    "http://mmdbkk.com/sigil/pay?t=abc.def",
    "https://mmdbkk.com/sigil/pay?t=abc.def&t=other",
    "https://mmdbkk.com/sigil/pay?t=abc.def&client=other",
    "https://mmdbkk.com/sigil/pay?t=not-signed",
  ]) assert.equal(paymentMiniAppUrl(value), null);

  const html = await handleCreateJobWorkerPage(
    new Request("https://mmdbkk.com/internal/admin/jobs/create-job"),
  ).text();
  assert.match(html, /2010830159-0n1O3ANK/);
  assert.match(html, /คัดลอก URL ชำระมัดจำผ่าน LINE/);
});

test("Create Job shows up to five recent photos for members and models without a horizontal scroller", async () => {
  const html = await handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job")).text();
  assert.match(html, /PHOTO_MAX=5/);
  assert.match(html, /\/v1\/admin\/booking-models\/'\+encodeURIComponent\(id\)\+'\/drive/);
  assert.match(html, /\/v1\/admin\/clients\/profile-photo\/sync/);
  assert.match(html, /hydratePhotos\('model',item,button,strip\)/);
  assert.match(html, /Per Rename/);
  assert.match(html, /\.thumbs\{display:flex;flex-wrap:wrap/);
  assert.doesNotMatch(html, /overflow-x:\s*(auto|scroll)/);
});

test("Private Model deposit choices default to 30% in five point steps", async () => {
  const html = await handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job")).text();
  const options = [...html.matchAll(/<option value="(20|25|30|35|40)"(?: selected)?>(?:20|25|30|35|40)%<\/option>/g)].map(match => Number(match[1]));
  assert.deepEqual(options, [20, 25, 30, 35, 40]);
  assert.match(html, /<option value="30" selected>30%<\/option>/);
  assert.match(html, /หมายเหตุ: เฉพาะงาน Private Model คิดมัดจำจากยอดบริการหลังลด ไม่รวมค่าเดินทาง/);
});

test("Travel fee option gives the 25 km Siam Square case only as an example and readiness failure shows its cause", async () => {
  const html = await handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job")).text();
  assert.match(html, /เช่น สถานที่ไกลเกิน 25 กม\./);
  assert.match(html, /สยามสแควร์ กรุงเทพ/);
  assert.match(html, /สาเหตุ: /);
  for (const script of html.matchAll(/<script>([\s\S]*?)<\/script>/g)) new Function(script[1]);
});

test("client search result without Client ID explains pending reconcile", async () => {
  const html = await handleCreateJobWorkerPage(new Request("https://mmdbkk.com/internal/admin/jobs/create-job")).text();
  assert.match(html, /ยังไม่มี Client ID · รอจับคู่ลูกค้าหลัก/);
  assert.match(html, /ยังไม่ผูกลูกค้าหลัก/);
});

test("Create Job adds a web fallback link to payment confirmation from the same token, without changing the LINE link", async () => {
  assert.equal(
    paymentConfirmationUrl("https://mmdbkk.com/sigil/pay?t=abc_DEF.123-xyz"),
    "https://www.mmdbkk.com/sigil/confirm/payment-confirmation?t=abc_DEF.123-xyz",
  );
  for (const value of [
    null,
    "https://mmdbkk.com/pay/checkout?t=abc.def",
    "https://evil.example/sigil/pay?t=abc.def",
    "http://mmdbkk.com/sigil/pay?t=abc.def",
    "https://mmdbkk.com/sigil/pay?t=abc.def&t=other",
    "https://mmdbkk.com/sigil/pay?t=abc.def&client=other",
    "https://mmdbkk.com/sigil/pay?t=not-signed",
    "https://mmdbkk.com/sigil/pay?t=abc.def#frag",
  ]) assert.equal(paymentConfirmationUrl(value), null);
  const html = await handleCreateJobWorkerPage(
    new Request("https://mmdbkk.com/internal/admin/jobs/create-job"),
  ).text();
  assert.match(html, /2010830159-0n1O3ANK/);
  assert.match(html, /คัดลอก URL ชำระมัดจำผ่าน LINE/);
  assert.match(html, /คัดลอก URL หน้าชำระบนเว็บ/);
  assert.match(html, /sigil\/confirm\/payment-confirmation/);
});
