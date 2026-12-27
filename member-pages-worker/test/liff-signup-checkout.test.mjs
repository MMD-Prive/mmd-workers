import { handleMemberEmailRecovery } from "../src/member-email-recovery.js";
import { signupPaymentMutationFixture } from "./fixtures/signup-payment-mutation.mjs";
import assert from "node:assert/strict";
import fs from "node:fs";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { composeCheckout22, composeSignupCheckoutEligibility } from "../../scripts/liff-2027-production-rc/compose-checkout22.mjs";
import stableLiff from "../src/liff-stable-session-binding.js";
import { handlePublicMembershipPayment } from "../src/public-membership-payment.js";
import { withSignupPaymentLease } from "../src/liff-signup-payment-lease.js";
import { getLiffGatewayStore } from "../src/liff-gateway-airtable.js";

const origin = "https://mmdbkk.com";
const subject = "U" + "1".repeat(32);
const root = "/member/api/liff/";
const plans = [
  { package_code: "mmd_member", amount_thb: 690, duration_days: 365 },
  { package_code: "standard", amount_thb: 1199, duration_days: 365, pricing_lane: "standard_1199" },
  { package_code: "premium", amount_thb: 2999, duration_days: 730, pricing_lane: "premium_2999" },
];
const emptyReview = { membership_review: { exists: false, state: "none", authoritative: true }, source_state: "none" };
async function waitFor(read) {
  const expires = Date.now() + 3000;
  do {
    const result = read();
    if (result) return result;
    await new Promise(resolve => setTimeout(resolve, 10));
  } while (Date.now() < expires);
  return null;
}

function fixture(initial = "eligible", shared = null) {
  let outcome = initial, cookie = "", record = 0;
  const paymentCalls = shared?.paymentCalls ?? [];
  const { binding, leaseStates } = signupPaymentMutationFixture();
  const requests = [], sessions = new Map(), gatewayRows = new Map();
  const env = shared?.env ?? {
    LINE_LOGIN_CHANNEL_ID: "2010123456",
    LIFF_SESSION_SECRET: "fixture-session-secret-0123456789abcdef",
    MEMBER_STATUS_RESOLVER_SECRET: "fixture-member-resolver-secret-0123456789",
    AIRTABLE_BASE_ID: "fixture", AIRTABLE_API_KEY: "fixture",
    CUSTOMER_REQUEST_MUTATION: binding,
    LIFF_IDENTITY_KV: {
      async get(key) { return sessions.has(key) ? JSON.parse(sessions.get(key)) : null; },
      async put(key, value) { sessions.set(key, value); },
      async delete(key) { sessions.delete(key); },
    },
    LINE_ID_TOKEN_VERIFIER: {
      async fetch() { return Response.json({ sub: subject, aud: env.LINE_LOGIN_CHANNEL_ID, exp: Math.floor(Date.now() / 1000) + 600 }); },
    },
    MEMBER_STATUS_RESOLVER: {
      async fetch(request) {
        const status = new URL(request.url).pathname.endsWith("/resolve");
        if (status && outcome === "resolver_unavailable") return Response.json({ ok: false }, { status: 503 });
        if (status && outcome === "ambiguous") return Response.json({ ok: true, data: { member_exists: false, ambiguous: true } });
        if (!status && outcome === "profile_ambiguous") return Response.json({ ok: true, data: { member_exists: false, ambiguous: true } });
        if (!status && outcome === "profile_fallback") return Response.json({ ok: true, data: { member_exists: false } },
          { headers: { "x-mmd-member-resolution-fallback": "pending-identity-v1" } });
        if (outcome === "existing") {
          return Response.json({ ok: true, data: { member_exists: true, member_id: "fixture", profile: { tier: "standard" } } });
        }
        const review = outcome === "review_header";
        return Response.json({ ok: true, data: { member_exists: false } }, review ? {
          headers: { "x-mmd-identity-authority": "member-link-review", "x-mmd-line-identity-recovery": "owner_review_required" },
        } : {});
      },
    },
    AIRTABLE_HTTP: {
      async fetch(request) {
        const table = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1));
        if (table.includes("Identity Merge")) {
          if (outcome === "merge_failure") return Response.json({ records: [] }, { status: 503 });
          if (outcome === "merge_malformed") return Response.json({ records: [], offset: {} });
          if (outcome === "merge_pending") return Response.json({ records: [{ fields: { status: "pending_verification" } }] });
        }
        if (table.includes("LINE OFC")) {
          if (outcome === "known_client") return Response.json({
            records: [{ id: "rec_fixture", fields: { "LINE User ID": subject, "Canonical Client": ["fixture"] } }],
          });
          if (outcome === "canonical_malformed") return Response.json({ records: [{}] });
          if (outcome === "canonical_wrong_line") return Response.json({
            records: [{ id: "rec_fixture", fields: { "LINE User ID": "U" + "2".repeat(32) } }],
          });
        }
        return Response.json({ records: [] });
      },
    },
    LIFF_GATEWAY_STORE: {
      async upsertSession(session, id) {
        const recordId = id || "rec_fixture_" + ++record;
        gatewayRows.set(recordId, { ...gatewayRows.get(recordId), ...session });
        return { record_id: recordId };
      },
      async recordSignupPaymentBridge(bridge) {
        const row = gatewayRows.get(bridge.recordId);
        assert.equal(row.session_id, bridge.liffSessionId);
        assert.equal(row.line_user_id, bridge.lineUserId);
        assert.equal(row.renewal_flow_status, "identity_linked");
        row.renewal_flow_status = "renewal_pending_payment";
        row.payment_intent_session_id = bridge.paymentSessionId;
      },
      async recordDecision() {},
      async loadScreen() { return null; },
      async resolvePackage(code) { return plans.find(plan => plan.package_code === code) ?? null; },
      async hasHallAudienceInventory() { return false; },
      async resolveMembershipReview(_subject, query) {
        assert.equal(query.forSignup, true);
        return outcome === "gateway_pending" || [...gatewayRows.values()].some(row => row.renewal_flow_status === "renewal_pending_payment")
          ? { membership_review: { exists: true, state: "pending_payment_review", authoritative: true } }
          : emptyReview;
      },
    },
    PAYMENTS_WORKER: {
      async fetch(request) {
        const body = await request.json();
        paymentCalls.push(body);
        if (outcome === "timeout_after_send") throw new DOMException("fixture", "AbortError");
        return Response.json({
          ok: true, amount: body.amount, session_id: body.session_id, payment_ref: "pay_fixture",
          unified_payment_flow: "v1", customer_payment_url: origin +
            (body.package_code === "mmd_member" ? "/pay/checkout" : "/sigil/pay") + "?t=fixture",
        });
      },
    },
  };

  async function send(path, init = {}) {
    const headers = new Headers(init.headers);
    headers.set("origin", origin);
    if (cookie) headers.set("cookie", cookie);
    const request = new Request(origin + path, { method: init.method, body: init.body, headers });
    requests.push({ path, method: request.method, signupView: headers.get("x-mmd-signup-view"),
      body: init.body ? JSON.parse(init.body) : null });
    let response;
    if (path === root + "private-catalog") {
      response = Response.json({ ok: true, packages: plans.slice(1) });
    } else if (path.startsWith(root + "public-membership/")) {
      response = await handlePublicMembershipPayment(request, env);
    } else if (path === root + "recovery") {
      response = await handleMemberEmailRecovery(request, env);
    } else {
      response = await stableLiff.fetch(request, env);
    }
    for (const header of response.headers.getSetCookie()) {
      if (header.startsWith("__Host-mmd_liff_session=")) cookie = header.split(";")[0];
    }
    return response;
  }

  function post(path, body) {
    return send(root + path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
  }

  return { send, post, paymentCalls, requests, env, gatewayRows: shared?.gatewayRows ?? gatewayRows,
    leaseStates: shared?.leaseStates ?? leaseStates, setOutcome: value => { outcome = value; } };
}

function start(fx) {
  return fx.post("start", { id_token: "fixture", liff_intent: "signup" });
}

test("new signup clearance and gateway review are read again before either payment path", async () => {
  const fx = fixture();
  const initial = await (await start(fx)).json();
  assert.equal(initial.data.signup_checkout_allowed, true);
  assert.equal(initial.data.next_screen_key, "audience_select");
  assert.equal(Boolean(initial.data.recovery_binding), true);
  const selection = await fx.post("package", { requested_package_code: "standard" });
  assert.equal(selection.status, 200);
  fx.setOutcome("merge_pending");
  const privatePayment = await fx.post("payment-intent", { package_code: "standard", payment_stage: "membership" });
  assert.equal(privatePayment.status, 409);
  assert.equal((await privatePayment.json()).error.code, "SIGNUP_ACCOUNT_CHECK_REQUIRED");
  const publicPayment = await fx.post("public-membership/purchase", { package_code: "mmd_member", expected_amount_thb: 690 });
  assert.equal(publicPayment.status, 409);
  assert.deepEqual(fx.paymentCalls, []);
});

for (const outcome of ["existing", "review_header", "ambiguous", "resolver_unavailable", "known_client",
  "merge_failure", "merge_malformed", "merge_pending", "gateway_pending", "profile_ambiguous", "profile_fallback",
  "canonical_malformed", "canonical_wrong_line"]) {
  test("signup requires account review for " + outcome, async () => {
    const fx = fixture(outcome);
    const started = await (await start(fx)).json();
    assert.equal(started.data.signup_checkout_allowed, false);
    assert.equal(Boolean(started.data.recovery_binding), true);
    assert.equal((await fx.post("package", { requested_package_code: "premium" })).status, 409);
    assert.equal((await fx.post("public-membership/purchase", { package_code: "mmd_member" })).status, 409);
    assert.deepEqual(fx.paymentCalls, []);
  });
}

test("Public rejects the displayed quote when the server price differs, before reaching Payments", async () => {
  const fx = fixture();
  await start(fx);
  const response = await fx.post("public-membership/purchase", { package_code: "mmd_member", expected_amount_thb: 689 });
  assert.equal(response.status, 409);
  assert.deepEqual(fx.paymentCalls, []);
});

test("a saved Public intent sends a repeat request to account status without calling Payments again", async () => {
  const fx = fixture();
  await start(fx);
  const quote = { package_code: "mmd_member", expected_amount_thb: 690 };
  const first = await fx.post("public-membership/purchase", quote);
  assert.equal(first.status, 200);
  assert.equal((await first.json()).entitlement_granted, false);
  const repeat = await fx.post("public-membership/purchase", quote);
  assert.equal(repeat.status, 409);
  assert.equal((await repeat.json()).error.code, "SIGNUP_ACCOUNT_CHECK_REQUIRED");
  assert.equal(fx.paymentCalls.length, 1);
});

const publicPurchase = fx => fx.post("public-membership/purchase", { package_code: "mmd_member", expected_amount_thb: 690 });
const privatePurchase = fx => fx.post("payment-intent", { package_code: "standard", payment_stage: "membership" });
const selectPrivate = fx => fx.post("package", { requested_package_code: "standard" });

for (const scenario of ["private-private", "public-private", "public-public"]) {
  test("separate signup sessions share one payment write for " + scenario, async () => {
    const one = fixture();
    const two = fixture("eligible", one);
    await Promise.all([start(one), start(two)]);
    if (scenario === "private-private") assert.equal((await selectPrivate(one)).status, 200);
    if (scenario !== "public-public") assert.equal((await selectPrivate(two)).status, 200);
    const results = await Promise.all([
      scenario === "private-private" ? privatePurchase(one) : publicPurchase(one),
      scenario === "public-public" ? publicPurchase(two) : privatePurchase(two),
    ]);
    assert.equal(results.filter(response => response.status === 200).length, 1);
    assert.equal(one.paymentCalls.length, 1);
    assert.equal(one.leaseStates.size, 0);
    const pending = [...one.gatewayRows.values()].filter(row => row.renewal_flow_status === "renewal_pending_payment");
    assert.equal(pending.length, 1);
    const refresh = await (await start(one)).json();
    assert.equal(refresh.data.signup_checkout_allowed, false);
    assert.ok((await selectPrivate(two)).status >= 400);
    assert.equal(pending[0].payment_intent_session_id, one.paymentCalls[0].session_id);
    assert.equal(one.paymentCalls.length, 1);
  });
}

test("timeout after a payment write keeps the shared hold through refresh and lane changes", async () => {
  const one = fixture();
  const two = fixture("eligible", one);
  assert.equal((await start(one)).status, 200);
  assert.equal((await start(two)).status, 200);
  assert.equal((await selectPrivate(two)).status, 200);
  one.setOutcome("timeout_after_send");
  assert.ok((await publicPurchase(one)).status >= 400);
  assert.equal(one.paymentCalls.length, 1);
  assert.equal([...one.leaseStates.values()][0].status, "uncertain");
  assert.ok((await privatePurchase(two)).status >= 400);
  const refreshed = await (await start(two)).json();
  assert.equal(refreshed.data.signup_checkout_allowed, false);
  assert.ok((await publicPurchase(two)).status >= 400);
  assert.equal(one.paymentCalls.length, 1);
  assert.equal([...one.leaseStates.values()][0].status, "uncertain");
});

test("signup review query includes older payment evidence regardless of a newer LINE login", async t => {
  const store = getLiffGatewayStore({ AIRTABLE_BASE_ID: "fixture", AIRTABLE_API_KEY: "fixture" });
  t.mock.method(globalThis, "fetch", async url => {
    const query = new URL(url).searchParams;
    assert.match(query.get("filterByFormula"), /identity_linked.*payment_intent_session_id.*verified_at/);
    assert.equal(query.get("maxRecords"), "6");
    assert.equal(query.get("sort[0][field]"), null);
    return Response.json({ records: [{ fields: { renewal_flow_status: "renewal_pending_payment" } }] });
  });
  assert.equal((await store.resolveMembershipReview(subject, { forSignup: true })).membership_review.state, "incomplete");
});

for (const conflict of [{ verified_at: "2026-12-21T00:00:00Z" }, { hype_decision_status: "manual_review" }]) {
  test("a concurrent gateway review after PATCH keeps the original payment hold", async t => {
    const methods = [];
    const { binding, leaseStates } = signupPaymentMutationFixture();
    const env = {
      AIRTABLE_BASE_ID: "fixture", AIRTABLE_API_KEY: "fixture", CUSTOMER_REQUEST_MUTATION: binding,
      LIFF_SESSION_SECRET: "fixture-session-secret-0123456789abcdef",
    };
    const store = getLiffGatewayStore(env);
    const fields = { line_user_id: subject, renewal_session_id: "liff_fixture", renewal_flow_status: "identity_linked" };
    t.mock.method(globalThis, "fetch", async (_url, options) => {
      methods.push(options.method);
      if (options.method === "PATCH") Object.assign(fields, JSON.parse(options.body).fields, conflict);
      return Response.json({ id: "rec_fixture", fields });
    });
    await assert.rejects(withSignupPaymentLease(env, subject, async lease => {
      await lease.writeStarted();
      await store.recordSignupPaymentBridge({
        recordId: "rec_fixture", liffSessionId: "liff_fixture", lineUserId: subject,
        paymentSessionId: "pay_fixture", packageCode: "standard", amountThb: 1199,
      });
      await lease.commit();
    }), /LIFF_SIGNUP_PAYMENT_BRIDGE_UNCONFIRMED/);
    assert.deepEqual(methods, ["GET", "PATCH", "GET"]);
    assert.equal([...leaseStates.values()][0].status, "uncertain");
  });
}

test("stale Private package and payment preflight leave the pending row untouched", async () => {
  const fx = fixture();
  await start(fx);
  assert.equal((await selectPrivate(fx)).status, 200);
  const [recordId, row] = [...fx.gatewayRows.entries()][0];
  row.renewal_flow_status = "renewal_pending_payment";
  row.payment_intent_session_id = "existing_fixture";
  assert.equal((await privatePurchase(fx)).status, 409);
  assert.equal((await selectPrivate(fx)).status, 409);
  assert.equal(fx.gatewayRows.get(recordId).payment_intent_session_id, "existing_fixture");
  assert.equal(fx.gatewayRows.get(recordId).renewal_flow_status, "renewal_pending_payment");
  assert.deepEqual(fx.paymentCalls, []);
});

// Set LIFF_V638_BASELINE to the reviewed entry to test the assembled browser.
// Only runtime platform and external service boundaries are simulated.
const baseline = process.env.LIFF_V638_BASELINE;
test("Signup22 browser renders and clicks the assembled checkout with the real API decision", { skip: !baseline }, async () => {
  const historicalBundle = composeCheckout22(fs.readFileSync(baseline, "utf8"));
  const marker = "var LIFF_SIGNUP22_CLIENT = ";
  const assemble = bundle => JSON.parse(bundle.split(marker)[1].split("\n")[0].slice(0, -1))
    .replace("window.location.assign(url.href)", "window.testDestination = url.href")
    .replace("const go = mode => location.assign(entryUrl(mode));", "const go = mode => window.testStatusDestination = entryUrl(mode);");
  const run = async (plan, outcome, patched) => {
    const fx = fixture(outcome);
    const dom = new JSDOM('<main><div id="art"></div><h1 id="heading"></h1><div id="signup-status"></div><div id="signup-plans"></div></main>', {
      url: origin + "/member/liff", runScripts: "outside-only",
    });
    try {
      const w = dom.window;
      w.__SIGNUP22__ = {
        mode: "signup", liffId: "fixture", scenes: Array(22).fill(["a", "b", "label", "title", "heading"]),
        startEndpoint: root + "start", catalogEndpoint: root + "public-membership/catalog", privateCatalogEndpoint: root + "private-catalog",
        entries: { status: "status22" },
      };
      w.liff = { init: async () => {}, isLoggedIn: () => true, getIDToken: () => "fixture" };
      w.fetch = fx.send;
      w.sessionStorage.setItem("mmd-signup22-selection", plan.package_code);
      w.eval(assemble(patched ? composeSignupCheckoutEligibility(historicalBundle) : historicalBundle));
      const buttons = await waitFor(() => {
        const items = [...w.document.querySelectorAll("button")];
        return items.some(button => button.textContent === "กลับไปเลือกแพ็กเกจ") ? items : null;
      });
      assert.ok(buttons, w.document.querySelector("#signup-status").textContent);
      assert.equal(fx.requests.find(request => request.path === root + "start").signupView, patched ? "signup22" : null);
      assert.ok(w.document.body.textContent.includes(plan.amount_thb.toLocaleString("en-US")),
        [plan.package_code, outcome, patched, w.document.querySelector("#signup-status").textContent].join(" / "));
      const pay = buttons.find(button => button.textContent === "ไปชำระเงิน ฿" + plan.amount_thb.toLocaleString("en-US"));
      assert.equal(Boolean(pay), patched && outcome === "eligible");
      if (!pay) {
        const accountStatus = buttons.find(button => button.textContent === "ดู MY STATUS");
        assert.equal(Boolean(accountStatus), patched);
        if (accountStatus) {
          accountStatus.click();
          assert.equal(w.testStatusDestination, "/member/liff?intent=status&view=status22");
        }
        assert.deepEqual(fx.paymentCalls, []);
        return;
      }
      pay.click();
      pay.click();
      const destination = await waitFor(() => w.testDestination);
      assert.ok(destination);
      assert.equal(fx.paymentCalls.length, 1);
      assert.equal(fx.paymentCalls[0].amount, plan.amount_thb);
      assert.equal(new URL(destination).pathname, plan.package_code === "mmd_member" ? "/pay/checkout" : "/sigil/pay");
    } finally {
      dom.window.close();
    }
  };
  for (const plan of plans) {
    await run(plan, "eligible", false);
    await run(plan, "merge_pending", true);
    await run(plan, "eligible", true);
  }
});

test("Status22 reuses only an exact verified LINE request and lets canonical resolution win", async () => {
  const fx = fixture();
  const ref = "IMR-" + "A".repeat(20);
  let lookups = 0;
  fx.env.AIRTABLE_HTTP.fetch = async request => {
    assert.equal(request.method, "GET");
    const url = new URL(request.url);
    if (!decodeURIComponent(url.pathname).includes("Identity Merge")) return Response.json({records:[]});
    lookups++;
    assert.ok(url.searchParams.get("filterByFormula").includes(subject));
    return Response.json({records:[{fields:{line_user_id:subject,status:"pending_verification",merge_request_id:ref,source_path:"/member/api/liff/recovery"}}]});
  };
  const read = async () => (await fx.send(root+"start", {method:"POST",headers:{"content-type":"application/json","x-mmd-status-view":"status22"},
    body:JSON.stringify({id_token:"fixture",liff_intent:"status"})})).json();
  const result = await read();
  assert.deepEqual(result.data?.identity_recovery,{state:"review_required",merge_request_id:ref});
  assert.equal(result.data.recovery_binding, undefined);
  assert.equal(result.data.member_resolved,false);
  assert.equal(lookups,1);
  fx.setOutcome("existing");
  const linked = await read();
  assert.equal(linked.data?.member_resolved,true);
  assert.equal(linked.data.identity_recovery,undefined);
  assert.equal(lookups,1);
  assert.equal(fx.paymentCalls.length,0);
});

test("a stale recovery form reuses the current case without reading new hints or writing", async () => {
  const fx = fixture();
  const ref = "IMR-" + "D".repeat(20);
  const started = await (await fx.post("start", {id_token:"fixture",liff_intent:"status"})).json();
  assert.ok(started.data.recovery_binding);
  const calls = [];
  fx.env.AIRTABLE_HTTP.fetch = async request => {
    const table = decodeURIComponent(new URL(request.url).pathname.split("/").at(-1));
    assert.equal(request.method,"GET");
    const formula = new URL(request.url).searchParams.get("filterByFormula") || "";
    assert.ok(!formula.includes("another@example.com"));
    // The assembled Worker also performs the existing customer lifecycle
    // checks by verified LINE before entering the recovery handler.
    if (table !== "MMD — Identity Merge Requests") return Response.json({records:[]});
    calls.push([request.method,table]);
    return Response.json({records:[{id:"recReviewABC12345",fields:{
      line_user_id:subject,status:"pending_verification",merge_request_id:ref,source_path:"/member/api/liff/recovery"}}]});
  };
  const response = await fx.post("recovery",{recovery_binding:started.data.recovery_binding,email:"another@example.com"});
  const body = await response.json();
  assert.equal(body.data?.merge_request_id,ref,JSON.stringify(body.error));
  assert.equal(body.data.next_action,"manual_review");
  assert.equal(body.data.verification_available,false);
  assert.ok(Object.values(body.data.grants).every(v=>v===false));
  assert.deepEqual(calls,[["GET","MMD — Identity Merge Requests"]]);
});
