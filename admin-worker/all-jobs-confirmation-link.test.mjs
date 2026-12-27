import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const html = readFileSync(new URL("../webflow/internal/admin/jobs/all/all-jobs.html", import.meta.url), "utf8");
const start = html.indexOf("function confirmationUrl(raw){");
const end = html.indexOf("async function copyText(t){", start);
const confirmationUrl = runInNewContext(`${html.slice(start, end)}; confirmationUrl`, { URL });
const TOKEN = "synthetic.payload." + "a".repeat(64);

test("the job card hands out the customer confirmation link, not the payment link", () => {
  assert.equal(confirmationUrl(`https://mmdbkk.com/sigil/pay?t=${TOKEN}`), `https://mmdbkk.com/sigil/confirm/job-confirmation?t=${TOKEN}`);
  assert.equal(confirmationUrl(`https://www.mmdbkk.com/sigil/pay/?t=${TOKEN}`), `https://www.mmdbkk.com/sigil/confirm/job-confirmation?t=${TOKEN}`);
});

test("anything that is not an https signed /sigil/pay link is refused", () => {
  for (const raw of ["", "not a url", "http://mmdbkk.com/sigil/pay?t=x", "https://mmdbkk.com/sigil/pay", "https://mmdbkk.com/other?t=x"]) {
    assert.equal(confirmationUrl(raw), "");
  }
});

test("the card shows the confirmation wording and no payment-link wording", () => {
  assert.match(html, /data-pay-get="\$\{esc\(job\.id\)\}">ลิงก์ยืนยันงาน<\/button>/);
  assert.doesNotMatch(html, /ลิงก์ชำระเงิน/);
  assert.match(html, /const url=confirmationUrl\(d\.payment_link\.url\)/);
});
