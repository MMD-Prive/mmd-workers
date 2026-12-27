import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = readFileSync(new URL("./sigil-pay-v21.js", import.meta.url), "utf8");
const start = source.indexOf("function privatePaymentQr(url){");
const end = source.indexOf("var qrPanel=", start);
const fn = source.slice(start, end);
const URL_OK = "https://promptpay.io/0829528889/16500.00.png";

test("without the qrcode library the promptpay.io image URL is used as is", () => {
  const run = runInNewContext(`${fn}; privatePaymentQr`, { URL });
  assert.equal(run(URL_OK), URL_OK);
});

test("with the library the QR is drawn locally from the amount", () => {
  const code = { addData() {}, make() {}, createSvgTag: () => "<svg/>" };
  const run = runInNewContext(`${fn}; privatePaymentQr`, { URL, qrcode: () => code });
  assert.match(run(URL_OK), /^data:image\/svg\+xml/);
});

test("other hosts pass through and a bad promptpay path still fails", () => {
  const run = runInNewContext(`${fn}; privatePaymentQr`, { URL, qrcode: () => ({}) });
  assert.equal(run("https://example.com/qr.png"), "https://example.com/qr.png");
  assert.throws(() => run("https://promptpay.io/abc/1.png"));
});
