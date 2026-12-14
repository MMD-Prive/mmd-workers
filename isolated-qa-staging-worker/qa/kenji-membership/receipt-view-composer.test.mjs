// Portable QA adapter contracts: small public function fixtures and synthetic receipts only.
import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { webcrypto } from "node:crypto";
import { currentPrivateMembershipPromotion } from "../../../shared/membership-promotion-policy.mjs";
import { rewriteOwner, rewriteBooking, composeReceiptViewModules, RECEIPT_VIEW_PINS } from "./receipt-view-composer.mjs";

const OWNER_FIXTURE = [
  "import { bookingReturn } from \"./booking-flow.mjs\";",
  "async function privateCheckoutResponse(request, url, env, code, base) {",
  "  if (request.method !== \"GET\" && request.method !== \"POST\") return json({ error: \"method_not_allowed\" }, 405);",
  "  if (request.method === \"POST\" && request.headers.get(\"origin\") !== url.origin) return json({ error: \"qa_origin_required\" }, 403);",
  "  const tier = privateTiers[code];",
  "  try {",
  "    const account = await receiptStoreForAccount(request, env);",
  "    if (!account) return json({ error: \"qa_identity_required\" }, 401);",
  "    const afterCutoff = code === \"premium\" && url.searchParams.get(\"qa_case\") === \"after\";",
  "    const { key, record } = await readReceipt(account, code, afterCutoff);",
  "    if (temporaryCheckout(record)) return json({error:\"qa_receipt_not_found\"},404);",
  "    const checkoutPath = url.pathname + (afterCutoff ? \"?qa_case=after\" : \"\");",
  "    const selectedRef = url.searchParams.get(\"ref\");",
  "    if (selectedRef && (request.method !== \"GET\" || record?.ref !== selectedRef)) {",
  "      return json({ error: \"qa_receipt_not_found\" }, 404);",
  "    }",
  "    const d1 = premiumD1Qa(env.QA_PREMIUM90_DB, account.accountKey, record, afterCutoff);",
  "    const verify = d1 ?? premiumCheckoutSandbox(account.storage, account.accountKey, record, afterCutoff ? \"after\" : \"before\");",
  "    if (request.method === \"POST\" && request.headers.get(\"content-type\")?.startsWith(\"application/x-www-form-urlencoded\")) {",
  "      const submitted = await request.clone().formData();",
  "      const verifyRef = submitted.get(\"verify_ref\");",
  "      if (d1 && submitted.get(\"verify_run\") === \"parallel\") {",
  "        if (!record || record.ref !== verifyRef) return json({error:\"qa_receipt_not_found\"},404);",
  "        const results = await Promise.all([d1.confirm(),d1.confirm(),d1.confirm()]);",
  "        if (results.some(r=>!r)) return json({error:\"qa_settlement_conflict\"},409);",
  "        return json({source:\"qa-d1\",confirmations:results.map(r=>({",
  "          entitlementId:r.term.id,receiptId:r.audit.id,bonusReceiptId:r.grant?.id ?? null,",
  "          revision:r.revision,expiresAt:r.term.effectiveExpiry,bonusDays:r.grant?.days ?? 0",
  "        }))});",
  "      }",
  "      if (verifyRef !== null) {",
  "        if (!verify || record.ref !== verifyRef) return json({error:\"qa_receipt_not_found\"},404);",
  "        if (!d1) await verify.start();",
  "        if (!await verify.confirm()) return json({error:\"qa_settlement_conflict\"},409);",
  "        return new Response(null,{status:303,headers:{...common,location:`/qa/my-status?premium_checkout_ref=${record.ref}`}});",
  "      }",
  "    }",
  "    const settlement = verify ? await verify.status() : null;",
  "    const quote = currentSignupOffer(code);",
  "    const currentOffer = {",
  "      amountThb: quote.amount_thb,",
  "      totalYears: quote.total_years,",
  "      bonusDays: quote.bonus_days,",
  "      standardBonusStatus: quote.standard_180_days",
  "    };",
  "    if (request.method === \"POST\") {",
  "      if (!record) {",
  "        const record2 = { ref: \"QA-\" + crypto.randomUUID(), packageCode: code, offer: currentOffer };",
  "        const written = await env.QA_STORAGE.put(key, JSON.stringify(record2), { onlyIf: { etagDoesNotMatch: \"*\" }, httpMetadata: { contentType: \"application/json\" } });",
  "        if (!written && !await env.QA_STORAGE.head(key)) return json({ error: \"qa_receipt_unavailable\" }, 503);",
  "      }",
  "      return new Response(null, { status: 303, headers: { ...common, location: checkoutPath } });",
  "    }",
  "    const detail = record?.offer ?? currentOffer;",
  "    const historical = !!record && !Number.isSafeInteger(detail.totalYears);",
  "    const careBack = verify ? `<section class=\"info\"><h2>CARE BACK · Official Verify sandbox</h2>",
  "      <p>สมาชิกใหม่ Premium รวม ${checkoutPremiumOffer(record).totalYears} ปี รับโบนัส +90 วันครั้งเดียวเมื่อยืนยันยอดภายใน 31 ธ.ค. 2569 เวลา 23:59 น. ตามเวลาไทย</p>",
  "      ${checkoutVerifySummary(settlement)}",
  "      <form method=\"post\" action=\"${checkoutPath}\"><input type=\"hidden\" name=\"verify_ref\" value=\"${record.ref}\">",
  "      <button type=\"submit\" class=\"primary\">${settlement ? \"ทดสอบยืนยันซ้ำใน sandbox\" : \"ยืนยันยอดใน Official Verify sandbox\"}</button>",
  "      ${d1 ? '<button type=\"submit\" name=\"verify_run\" value=\"parallel\">ทดสอบ D1 พร้อมกัน 3 ครั้ง</button>' : \"\"}</form>",
  "      ${settlement ? `<a class=\"promotion-link\" href=\"/qa/my-status?premium_checkout_ref=${record.ref}\">ดู My Status รายการเดียวกัน</a>` : \"\"}</section>` : \"\";",
  "    const term = historical ? [detail.bonus, detail.total].filter((value) => typeof value === \"string\" && value).join(\" \\xB7 \") : `\\u0E23\\u0E27\\u0E21 ${detail.totalYears} \\u0E1B\\u0E35${detail.bonusDays > 0 ? \" \\u0E40\\u0E1E\\u0E34\\u0E48\\u0E21 \" + detail.bonusDays + \" \\u0E27\\u0E31\\u0E19\" : \"\"}`;",
  "    const title = record ? \"\\u0E43\\u0E1A\\u0E23\\u0E31\\u0E1A\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E0A\\u0E33\\u0E23\\u0E30\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\" : \"\\u0E15\\u0E23\\u0E27\\u0E08\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E01\\u0E48\\u0E2D\\u0E19\\u0E0A\\u0E33\\u0E23\\u0E30\";",
  "    const body = `${back(base, \"\\u0E01\\u0E25\\u0E31\\u0E1A\\u0E44\\u0E1B\\u0E40\\u0E25\\u0E37\\u0E2D\\u0E01\\u0E41\\u0E1E\\u0E47\\u0E01\\u0E40\\u0E01\\u0E08\")}${stage(title, \"\\u0E23\\u0E32\\u0E22\\u0E25\\u0E30\\u0E40\\u0E2D\\u0E35\\u0E22\\u0E14\\u0E15\\u0E32\\u0E21\\u0E41\\u0E1E\\u0E47\\u0E01\\u0E40\\u0E01\\u0E08\\u0E17\\u0E35\\u0E48\\u0E40\\u0E25\\u0E37\\u0E2D\\u0E01\", \"desk\")}",
  "      <div class=\"content flow\">",
  "        <div class=\"info\"><p class=\"eyebrow\">Private Membership</p><h2>${tier.name}</h2>",
  "          <dl><dt>\\u0E22\\u0E2D\\u0E14\\u0E17\\u0E14\\u0E2A\\u0E2D\\u0E1A</dt><dd>${money.format(detail.amountThb)} \\u0E1A\\u0E32\\u0E17</dd><dt>\\u0E23\\u0E30\\u0E22\\u0E30\\u0E2A\\u0E21\\u0E32\\u0E0A\\u0E34\\u0E01</dt><dd>${escapeText(term || \"\\u0E23\\u0E2D\\u0E15\\u0E23\\u0E27\\u0E08\\u0E23\\u0E32\\u0E22\\u0E25\\u0E30\\u0E40\\u0E2D\\u0E35\\u0E22\\u0E14\")}</dd>",
  "          <dt>\\u0E2A\\u0E16\\u0E32\\u0E19\\u0E30</dt><dd>\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07</dd></dl></div>",
  "        ${record ? `<div class=\"info receipt-detail\"><p>\\u0E23\\u0E2B\\u0E31\\u0E2A\\u0E43\\u0E1A\\u0E23\\u0E31\\u0E1A\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07</p><code>${record.ref}</code><p>\\u0E04\\u0E07\\u0E23\\u0E32\\u0E22\\u0E25\\u0E30\\u0E40\\u0E2D\\u0E35\\u0E22\\u0E14\\u0E02\\u0E13\\u0E30\\u0E1A\\u0E31\\u0E19\\u0E17\\u0E36\\u0E01</p></div>` : \"\"}",
  "        ${!record && detail.standardBonusStatus === \"not_returned\" ? '<p class=\"notice\">\\u0E2A\\u0E34\\u0E17\\u0E18\\u0E34\\u0E4C\\u0E40\\u0E1E\\u0E34\\u0E48\\u0E21\\u0E40\\u0E15\\u0E34\\u0E21\\u0E02\\u0E2D\\u0E07 Standard \\u0E2D\\u0E22\\u0E39\\u0E48\\u0E23\\u0E30\\u0E2B\\u0E27\\u0E48\\u0E32\\u0E07\\u0E15\\u0E23\\u0E27\\u0E08</p>' : \"\"}",
  "        ${!record ? campaignLink() : \"\"}",
  "        ${careBack}",
  "        ${afterCutoff ? \"<p>กรณี QA · ยืนยันยอดหลังปิดแคมเปญ</p>\" : code === \"premium\" ? `<a class=\"promotion-link\" href=\"${url.pathname}?qa_case=after\">เปิดกรณี QA หลัง cutoff</a>` : \"\"}",
  "        <form method=\"post\" action=\"${checkoutPath}\"><button class=\"primary\" type=\"submit\">${record ? \"\\u0E2A\\u0E48\\u0E07\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\\u0E0B\\u0E49\\u0E33\" : \"\\u0E2A\\u0E23\\u0E49\\u0E32\\u0E07\\u0E23\\u0E32\\u0E22\\u0E01\\u0E32\\u0E23\\u0E0A\\u0E33\\u0E23\\u0E30\\u0E08\\u0E33\\u0E25\\u0E2D\\u0E07\"}</button></form>",
  "        <a class=\"promotion-link\" href=\"${paymentHistory2}\">\\u0E14\\u0E39\\u0E1B\\u0E23\\u0E30\\u0E27\\u0E31\\u0E15\\u0E34\\u0E0A\\u0E33\\u0E23\\u0E30\\u0E40\\u0E07\\u0E34\\u0E19 QA \\u2197</a>",
  "      </div>`;",
  "    return lv15Page(title, body, { ...common, \"referrer-policy\": \"same-origin\" }, { active: \"card\", allowPaymentForm: true });",
  "  } catch {",
  "    return json({ error: \"qa_receipt_unavailable\" }, 503);",
  "  }",
  "}",
  "function currentSignupOffer(packageCode, paidAt = /* @__PURE__ */ new Date()) {",
  "  const promotion = currentPrivateMembershipPromotion({",
  "    package_code: packageCode,",
  "    paid_at: paidAt.toISOString(),",
  "    action: \"signup\",",
  "    existing_member: false",
  "  });",
  "  const standardBonus = promotion?.bonus_days === 180;",
  "  return {",
  "    package_code: packageCode,",
  "    amount_thb: privateTiers[packageCode].amountThb,",
  "    total_years: promotion?.total_years ?? (packageCode === \"premium\" ? 2 : 1),",
  "    bonus_days: promotion?.bonus_days ?? 0,",
  "    standard_180_days: packageCode === \"standard\" ? standardBonus ? \"applied\" : \"not_returned\" : \"not_applicable\",",
  "    fixture: true,",
  "    authority: \"shared/membership-promotion-policy.mjs\"",
  "  };",
  "}",
  "function authReturnFixture(request, env, proof) {",
  "  const url = new URL(request.url);",
  "  if (url.hostname !== \"mmd-isolated-qa-staging.malemodel-bkk.workers.dev\" || env.QA_ENABLED !== \"true\") return json({ ok: false }, 404);",
  "  if (proof?.fixture !== true) {",
  "    const checkoutTier = Object.keys(lineReturnPaths).find((code) => privateCheckout + code === url.pathname);",
  "    const target = bookingReturn(url.pathname + url.search) ?? (checkoutTier ? lineReturnPaths[checkoutTier] : root2);",
  "    return target;",
  "  }",
  "  return \"verified\";",
  "}"
].join("\n");

const BOOKING_FIXTURE = [
  "const origin = \"https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev\";",
  "function bookingReturn(value) {",
  "  try {",
  "    if (!value || value.length > 600 || !value.startsWith(\"/\") || value.startsWith(\"//\")) return null;",
  "    const u = new URL(value, origin);",
  "    if (u.origin !== origin) return null;",
  "  if (!u.hash && /^\\/qa\\/kenji-cta\\/private-new\\/checkout\\/(standard|premium)$/.test(u.pathname)",
  "      && /^\\?ref=QA-[a-f0-9-]{36}$/.test(u.search)) return u.pathname + u.search;",
  "    return null;",
  "  } catch { return null; }",
  "}"
].join("\n");


const ORIGIN = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const ROOT = "/qa/kenji-cta";
const REF = "QA-00000000-0000-4000-8000-000000000001";
const OTHER_REF = "QA-00000000-0000-4000-8000-000000000002";
const pathFor = tier => ROOT + "/private-new/checkout/" + tier;
const viewFor = tier => pathFor(tier) + "?ref=" + REF + "&view=receipt";
const classify = vm.runInNewContext(rewriteBooking(BOOKING_FIXTURE) + "\nbookingReturn;", { URL });
const patchedFixture = rewriteOwner(OWNER_FIXTURE).replace(/^import .+;\n/gm, "");

function harness(tier = "standard", override = {}) {
  const original = {
    ref: REF, packageCode: tier,
    offer: { name: tier, amountThb: tier === "premium" ? 2999 : 1199,
      bonus: "original bonus text", total: "original total text" },
  };
  const state = { record: original, account: { accountKey: "a".repeat(64), subject: "synthetic-subject", storage: {} },
    reads: 0, puts: 0, heads: 0, verificationCalls: 0, pages: [], ...override };
  const storage = {
    put: async (key, value) => { state.puts++; state.saved = JSON.parse(value); return {}; },
    head: async () => { state.heads++; return {}; },
  };
  class FixedDate extends Date {
    constructor(...args) { super(...(args.length ? args : ["2026-12-14T12:00:00Z"])); }
    static now() { return Date.parse("2026-12-14T12:00:00Z"); }
  }
  const context = {
    URL, Request, Response, Date: FixedDate, crypto: webcrypto, bookingReturn: classify,
    root2: ROOT, privateCheckout: ROOT + "/private-new/checkout/",
    lineReturnPaths: { standard: ROOT + "/private-new/standard", premium: ROOT + "/private-new/premium" },
    privateTiers: { standard: { name: "Standard", amountThb: 1199 }, premium: { name: "Premium", amountThb: 2999 } },
    common: {}, money: new Intl.NumberFormat("en-US"),
    json: (value, status = 200) => Response.json(value, { status }),
    receiptStoreForAccount: async () => { state.reads++; return state.account; },
    readReceipt: async () => ({ key: "synthetic-only", record: state.record }),
    temporaryCheckout: () => false,
    premiumD1Qa: () => { state.verificationCalls++; return null; },
    premiumCheckoutSandbox: () => { state.verificationCalls++; return null; },
    checkoutPremiumOffer: () => ({ amountThb: 2999, totalYears: 2 }),
    checkoutVerifySummary: () => "", back: () => "", stage: () => "", campaignLink: () => "",
    paymentHistory2: ROOT + "/resume/member/payments",
    escapeText: value => String(value).replace(/[&<>"]/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[char])),
    lv15Page: (title, body, headers, options) => { state.pages.push({ title, body, options }); return new Response(body); },
    currentSignupMembershipPromotion: currentPrivateMembershipPromotion,
    currentPrivateMembershipPromotion: () => { throw Error("Bundled signup policy must not run"); },
  };
  const api = vm.runInNewContext(patchedFixture + "\n({privateCheckoutResponse,currentSignupOffer,authReturnFixture});", context);
  const env = { QA_ENABLED: "true", QA_STORAGE: storage, QA_PREMIUM90_DB: {} };
  const request = (target, method = "GET") => new Request(ORIGIN + target, { method,
    headers: { Origin: ORIGIN, "Content-Type": "application/json" } });
  const run = async (target = viewFor(tier), method = "GET") => {
    const req = request(target, method);
    return api.privateCheckoutResponse(req, new URL(req.url), env, tier, ROOT + "/packages");
  };
  return { state, api, env, request, run, original };
}

test("central policy is used for signup, including December Standard +180 and Premium total two years", () => {
  const { api } = harness();
  const when = new Date("2026-12-14T12:00:00Z");
  const standard = api.currentSignupOffer("standard", when);
  const premium = api.currentSignupOffer("premium", when);
  assert.deepEqual([standard.amount_thb, standard.total_years, standard.bonus_days], [1199, 1, 180]);
  assert.deepEqual([premium.amount_thb, premium.total_years, premium.bonus_days], [2999, 2, 0]);
  assert.equal(api.currentSignupOffer("standard", new Date("2027-01-01T00:00:00+07:00")).bonus_days, 0);
});

test("new QA receipts use the same numeric policy as quote without retrofitting an old receipt", async () => {
  const { state, run } = harness("standard", { record: null });
  const response = await run(pathFor("standard"), "POST");
  assert.equal(response.status, 303);
  assert.equal(state.puts, 1);
  assert.deepEqual([state.saved.offer.amountThb, state.saved.offer.totalYears, state.saved.offer.bonusDays], [1199, 1, 180]);
  const existing = harness();
  await existing.run();
  assert.equal(existing.state.puts, 0);
  assert.equal(Object.hasOwn(existing.original.offer, "totalYears"), false);
  assert.equal(Object.hasOwn(existing.original.offer, "bonusDays"), false);
});

test("exact read-only checkout URL survives LINE return; legacy ref-only URL is unchanged", () => {
  for (const tier of ["standard", "premium"]) {
    const target = viewFor(tier);
    assert.equal(classify(target), target);
    const legacy = pathFor(tier) + "?ref=" + REF;
    assert.equal(classify(legacy), legacy);
    const h = harness(tier);
    assert.equal(h.api.authReturnFixture(h.request(target), h.env, null), target);
  }
});

test("unknown, duplicate, reordered, external and malformed receipt return queries fail closed", async () => {
  const invalid = [
    viewFor("standard") + "&ref=" + OTHER_REF,
    viewFor("standard") + "&view=receipt",
    viewFor("standard") + "&qa_case=after",
    viewFor("standard") + "&extra=1",
    pathFor("standard") + "?view=receipt&ref=" + REF,
    pathFor("standard") + "?ref=bad&view=receipt",
    pathFor("standard") + "?view=receipt",
    pathFor("standard") + "?ref=" + REF + "&view=mutate",
    ROOT + "/private-new/checkout/unknown?ref=" + REF + "&view=receipt",
    viewFor("standard") + "#fragment",
    "https://example.invalid" + viewFor("standard"),
    "//example.invalid" + viewFor("standard"),
  ];
  for (const target of invalid) assert.equal(classify(target), null, target);
  const h = harness();
  for (const target of invalid.filter(value => value.startsWith(ROOT) && !value.includes("#"))) {
    const result = h.api.authReturnFixture(h.request(target), h.env, null);
    assert.equal(result.status, 404, target);
  }
  assert.equal(h.state.puts, 0);
});

test("both legacy receipt views preserve ref and exact terms, render no mutation controls, and perform no writes", async () => {
  for (const tier of ["standard", "premium"]) {
    const h = harness(tier);
    const before = JSON.stringify(h.original);
    const response = await h.run();
    assert.equal(response.status, 200);
    const html = await response.text();
    assert.ok(html.includes(REF));
    assert.ok(html.includes(h.original.offer.total));
    assert.ok(html.includes(h.original.offer.bonus));
    assert.doesNotMatch(html, /<form\b|verify_ref|verify_run|qa_case=after|type=["']submit/i);
    assert.equal(h.state.pages[0].options.allowPaymentForm, false);
    assert.equal(h.state.puts, 0);
    assert.equal(h.state.heads, 0);
    assert.equal(h.state.verificationCalls, 0);
    assert.equal(JSON.stringify(h.original), before);
  }
});

test("read-only view keeps account/ref checks and rejects POST before any account or storage call", async () => {
  const noAccount = harness("standard", { account: null });
  assert.equal((await noAccount.run()).status, 401);
  const missing = harness("standard", { record: null });
  assert.equal((await missing.run()).status, 404);
  const crossRef = harness();
  assert.equal((await crossRef.run(viewFor("standard").replace(REF, OTHER_REF))).status, 404);
  for (const method of ["POST", "PUT", "DELETE", "HEAD"]) {
    const h = harness();
    assert.equal((await h.run(viewFor("standard"), method)).status, 405);
    assert.equal(h.state.reads, 0);
    assert.equal(h.state.puts, 0);
    assert.equal(h.state.verificationCalls, 0);
    assert.equal(h.api.authReturnFixture(h.request(viewFor("standard"), method), h.env, null).status, 405);
  }
});

test("existing ordinary checkout remains separate from explicit read-only mode", async () => {
  const h = harness();
  const response = await h.run(pathFor("standard") + "?ref=" + REF);
  assert.equal(response.status, 200);
  assert.match(await response.text(), /<form\b/);
  assert.equal(h.state.pages[0].options.allowPaymentForm, true);
  assert.equal(h.state.puts, 0);
});

test("rewriters are self-contained for remote serialization and reject missing, duplicate or already rewritten anchors", () => {
  for (const [rewrite, fixture] of [[rewriteOwner, OWNER_FIXTURE], [rewriteBooking, BOOKING_FIXTURE]]) {
    const remote = vm.runInNewContext("(" + rewrite.toString() + ")");
    assert.equal(remote(fixture), rewrite(fixture));
    assert.throws(() => rewrite(""), /Unexpected deployed anchor/);
    assert.throws(() => rewrite(fixture + fixture), /Unexpected deployed anchor/);
    assert.throws(() => rewrite(rewrite(fixture)), /Unexpected deployed anchor/);
  }
});

test("composition requires exact v289 modules and preserves the deployed central policy dependency", () => {
  assert.deepEqual(Object.keys(RECEIPT_VIEW_PINS.modules).sort(),
    ["booking-flow.mjs", "kenji-cta-qa.mjs", "kenji-membership-signup.mjs"]);
  assert.equal(RECEIPT_VIEW_PINS.baseNumber, 289);
  assert.equal(RECEIPT_VIEW_PINS.preservedPolicy.name, "shared/membership-promotion-policy.mjs");
  assert.throws(() => composeReceiptViewModules([], ""), /Expected module inventory/);
  assert.throws(() => composeReceiptViewModules([{ name: "x" }, { name: "x" }], ""), /Duplicate module names/);
  assert.throws(() => composeReceiptViewModules([{ name: "kenji-cta-qa.mjs", type: "application/javascript+module", body: OWNER_FIXTURE }], ""), /Unexpected baseline/);
});
