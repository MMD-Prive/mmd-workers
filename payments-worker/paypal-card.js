import { withPaymentEvidenceLock } from "../shared/canonical-payment-evidence.mjs";
import { isAllowedOrigin, withCors } from "./confirmation-details.js";

// Sandbox only. Keep credentials and the merchant account out of Webflow.
const BASE = "https://api-m.sandbox.paypal.com";
export const CARD_PATH = "/v1/confirm/paypal-card";
const idPattern = /^[A-Z0-9]{10,32}$/;

export function sandboxHost(request, env) {
  const host = new URL(request.url).origin;
  return env.PAYPAL_MODE === "sandbox" && (
    /^https:\/\/[a-z0-9-]+-qa\.malemodel-bkk\.workers\.dev$/.test(host) ||
    (host === "http://127.0.0.1:43752" && env.PAYPAL_SANDBOX_ORIGIN === "http://127.0.0.1:43751")
  );
}

function sandboxReady(request, env) {
  const local = new URL(request.url).origin === "http://127.0.0.1:43752";
  return sandboxHost(request, env) && (local || env.PAYPAL_SANDBOX_ORIGIN === "https://mmdprive.webflow.io") &&
    /^[a-zA-Z0-9_-]{10,200}$/.test(env.PAYPAL_SANDBOX_CLIENT_ID || "") &&
    !!env.PAYPAL_SANDBOX_CLIENT_SECRET && idPattern.test(env.PAYPAL_SANDBOX_MERCHANT_ID || "") &&
    !!env.PAYMENT_SLIP_EVIDENCE?.put && !!env.PAYMENT_SLIP_EVIDENCE?.get;
}

export function cardSandbox(request, env) {
  return sandboxReady(request, env) && env.PAYPAL_SANDBOX_ORIGIN === request.headers.get("origin") &&
    isAllowedOrigin(request, env);
}

function stop(code, status = 409) {
  throw Object.assign(new Error(code), { cardCode: code, status });
}

async function paypal(env, endpoint, authorization, body, requestId) {
  const headers = { Authorization: authorization, Accept: "application/json" };
  if (body) headers["Content-Type"] = typeof body === "string" ? "application/x-www-form-urlencoded" : "application/json";
  if (requestId) {
    headers["PayPal-Request-Id"] = requestId;
    headers.Prefer = "return=representation";
  }
  const response = await (env.PAYPAL_HTTP || globalThis).fetch(BASE + endpoint, {
    method: body ? "POST" : "GET", redirect: "error", headers, signal: AbortSignal.timeout(8000),
    body: typeof body === "string" ? body : JSON.stringify(body),
  });
  if (!response.ok) stop("paypal_unavailable", 502);
  return response.json();
}

async function authorizedClient(env) {
  const basic = btoa(env.PAYPAL_SANDBOX_CLIENT_ID + ":" + env.PAYPAL_SANDBOX_CLIENT_SECRET);
  const auth = await paypal(env, "/v1/oauth2/token", "Basic " + basic, "grant_type=client_credentials");
  if (!auth.access_token || auth.token_type !== "Bearer") stop("paypal_unavailable", 502);
  return (path, body, key) => paypal(env, "/v2/checkout/orders" + path, "Bearer " + auth.access_token, body, key);
}

function checkOrder(order, state) {
  const unit = order.purchase_units?.[0];
  if (order.id !== state.order || order.intent !== "CAPTURE" || order.purchase_units?.length !== 1 ||
      unit.reference_id !== state.invoice || unit.invoice_id !== state.invoice ||
      unit.payee?.merchant_id !== state.merchant || unit.amount?.currency_code !== "THB" ||
      unit.amount.value !== state.value) stop("paypal_order_mismatch");
  return unit;
}

async function cardAction(env, requestBody, readInstructions) {
  async function quote() {
    const response = await readInstructions(requestBody.t);
    if (!response.ok) stop("payment_not_available", response.status);
    const data = await response.json();
    if (!data.available || data.instructions?.paypal_card?.mode !== "paypal_sandbox" ||
        data.currency !== "THB" || !data.instructions.paypal_card.enabled ||
        !data.payment_ref || !data.session_id || !(data.amount_due_thb > 0) ||
        data.instructions.paypal_card.amount_due_thb !== data.amount_due_thb) stop("payment_not_available");
    return { ref: data.payment_ref, session: data.session_id, stage: data.stage,
      value: data.amount_due_thb.toFixed(2), merchant: env.PAYPAL_SANDBOX_MERCHANT_ID };
  }
  const initial = await quote();
  const bucket = env.PAYMENT_SLIP_EVIDENCE;
  return withPaymentEvidenceLock(bucket, initial.ref, async () => {
    const current = await quote();
    if (JSON.stringify(current) !== JSON.stringify(initial)) stop("payment_changed");
    const key = "paypal-sandbox/orders/" + encodeURIComponent(current.ref) + ".json";
    const existing = await bucket.get(key);
    let state = existing ? JSON.parse(await existing.text()) : null;
    const save = async () => {
      if (!await bucket.put(key, JSON.stringify(state))) stop("paypal_storage_unavailable", 503);
    };
    const same = state && Object.keys(current).every(k => current[k] === state[k]);
    if (requestBody.action === "create") {
      if (state?.capturing || state?.capture) stop("paypal_already_submitted");
      if (!same || Date.now() >= state.expires) {
        state = { ...current, invoice: crypto.randomUUID(), captureKey: crypto.randomUUID(),
          expires: Date.now() + 20 * 60000 };
        await save();
      }
      if (!state.order) {
        const call = await authorizedClient(env);
        // Job confirmations are services. Do not request a shipping address.
        const order = await call("", {
          intent: "CAPTURE",
          payment_source: { paypal: { experience_context: {
            shipping_preference: "NO_SHIPPING", user_action: "PAY_NOW",
          } } },
          purchase_units: [{
            reference_id: state.invoice, invoice_id: state.invoice,
            payee: { merchant_id: state.merchant },
            amount: { currency_code: "THB", value: state.value },
          }],
        }, state.invoice);
        if (!idPattern.test(order.id || "") || !["CREATED", "PAYER_ACTION_REQUIRED"].includes(order.status)) stop("paypal_creation_failed", 502);
        state.order = order.id;
        await save();
      }
      return { orderID: state.order, amount_due_thb: Number(state.value) };
    }
    if (!same || requestBody.orderID !== state.order) stop("payment_changed");
    if (state.capture) return { status: "COMPLETED" };
    if (Date.now() >= state.expires && !state.capturing) stop("paypal_order_expired");
    const call = await authorizedClient(env);
    let order = await call("/" + state.order);
    checkOrder(order, state);
    if (order.status === "APPROVED") {
      if (JSON.stringify(await quote()) !== JSON.stringify(current)) stop("payment_changed");
      if (Date.now() >= state.expires) stop("paypal_order_expired");
      state.capturing = true;
      await save(); // On timeout, reconcile this order instead of creating a second charge.
      order = await call("/" + state.order + "/capture", {}, state.captureKey);
    }
    const unit = checkOrder(order, state);
    const captures = unit.payments?.captures;
    const receipt = captures?.[0];
    if (order.status !== "COMPLETED" || captures?.length !== 1 || receipt?.status !== "COMPLETED" ||
        !idPattern.test(receipt.id || "") || receipt.amount?.currency_code !== "THB" ||
        receipt.amount.value !== state.value) stop("paypal_not_confirmed");
    state.capture = receipt.id;
    state.capturing = false;
    await save();
    return { status: "COMPLETED" };
  });
}

export async function handleCard(request, env, readInstructions) {
  const reply = (data, status) => withCors(request, env, Response.json(data, { status }));
  if (!cardSandbox(request, env)) return reply({ error: "paypal_disabled" }, 403);
  if (request.method === "OPTIONS") return reply({}, 200);
  if (request.method !== "POST") return reply({ error: "method_not_allowed" }, 405);
  const body = await request.json().catch(() => null);
  if (!body || typeof body.t !== "string" || !body.t || body.t.length > 12000 ||
      !(body.action === "create" && Object.keys(body).sort().join() === "action,t" ||
        body.action === "capture" && typeof body.orderID === "string" && idPattern.test(body.orderID) &&
        Object.keys(body).sort().join() === "action,orderID,t")) return reply({ error: "invalid_request" }, 400);
  try {
    return reply({ ok: true, ...await cardAction(env, body, readInstructions) }, 200);
  } catch (error) {
    return reply({ error: error.cardCode || "paypal_unavailable" }, error.cardCode ? error.status : 503);
  }
}

// Render the SDK on the API origin without the customer's link, identity or signed t.
export function cardWidget(request, env) {
  const parent = env.PAYPAL_SANDBOX_ORIGIN;
  if (request.method !== "GET" || !sandboxReady(request, env)) return new Response(null, {status:404});
  const sdk = "https://www.paypal.com/sdk/js?components=buttons&currency=THB&intent=capture&client-id=" +
    encodeURIComponent(env.PAYPAL_SANDBOX_CLIENT_ID);
  return new Response(`<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<style>body{font:16px system-ui;margin:0;background:#fff;color:#171717}p{padding:8px}</style>
<p role="status">กำลังตรวจว่าบัตรใช้ได้หรือไม่…</p><div id="buttons"></div>
<script>
const statusText = document.querySelector("p");
const parentOrigin = ${JSON.stringify(parent)};
function unavailable(){
  statusText.textContent = "ยังใช้บัตรผ่าน PayPal ไม่ได้ครับ กรุณาเลือกช่องทางอื่น";
}
function requestOrder(action, orderID) {
  return new Promise((resolve,reject)=>{
    const id = crypto.randomUUID();
    const timer = setTimeout(()=>{removeEventListener("message",receive);reject(new Error("timeout"))},30000);
    function receive(event){
      if (event.origin !== parentOrigin || event.source !== parent || event.data?.id !== id) return;
      clearTimeout(timer);
      removeEventListener("message",receive);
      if (event.data.ok) resolve(event.data);
      else reject(new Error("unavailable"));
    }
    addEventListener("message",receive);
    parent.postMessage({type:"paypal_card",id,action,orderID},parentOrigin);
  });
}
function ready(){
  const button = paypal.Buttons({
    fundingSource:paypal.FUNDING.CARD,
    createOrder:async()=> (await requestOrder("create")).orderID,
    onApprove:async data=>{
      statusText.textContent = "กำลังตรวจรายการกับ PayPal…";
      const result = await requestOrder("capture",data.orderID);
      if(result.status !== "COMPLETED") throw new Error("unconfirmed");
      document.querySelector("#buttons").hidden = true;
      statusText.textContent = "ทดสอบสำเร็จ · ไม่มีการเรียกเก็บเงินจริง";
    },
    onCancel:()=>{statusText.textContent="ยกเลิกการชำระแล้วครับ"},
    onError:()=>{statusText.textContent="ยังยืนยันรายการไม่ได้ครับ กรุณาตรวจสอบก่อนลองอีกครั้ง"}
  });
  if(!button.isEligible())return unavailable();
  statusText.textContent = "PayPal Sandbox · ใช้ข้อมูลทดสอบเท่านั้น";
  button.render("#buttons").catch(unavailable);
}
</script><script src="${sdk}" onload="ready()" onerror="unavailable()"></script></html>`, {
    headers: { "content-type":"text/html; charset=utf-8", "cache-control":"private, no-store",
      "referrer-policy":"no-referrer", "content-security-policy":"frame-ancestors " + parent + "; base-uri 'none'",
      "x-content-type-options":"nosniff" },
  });
}
