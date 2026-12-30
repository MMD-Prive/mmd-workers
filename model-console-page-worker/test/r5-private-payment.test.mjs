import test from "node:test";
import assert from "node:assert/strict";
import { JSDOM } from "jsdom";
import { bootProductionFold } from "../src/r5-fold-browser.js";

const id = "sess_private_QA";
const flush = () => new Promise(resolve => setImmediate(resolve));
async function fixture(t, lane = "private_model", lang = "th", path = "/job", state = "confirmed", actions = ["start_travel"], pending_confirmation, jobType = "Studio QA") {
  const dom = new JSDOM('<main data-r5-fold-shell></main>', {
    url: "https://mmdbkk.com/sigil/model/console/fold" + path + "?session_id=" + id + "&lang=" + lang,
    pretendToBeVisual: true
  });
  const w = dom.window, doc = w.document;
  t.after(() => { w.dispatchEvent(new w.Event("pagehide")); w.close(); });
  const payment = { schema: "model_customer_payment_v1", source: "payments_verified_ledger",
    session_id: id, status: "pending", amount_thb: 987654, payment_ref: "PAYMENT_SECRET" };
  const job = { session_id: id, model_work_lane: lane, payout_terms: { money_lane: lane },
    normalized_state: state, state, allowed_actions: actions, pending_confirmation,
    job_type: jobType, job_date: "2026-12-29", pay_model_thb: 2500, customer_payment: payment };
  const reads = [], timers = new Map();
  let seq = 0, http = 200, stall;
  w.setTimeout = (fn, ms) => { timers.set(++seq, { fn, ms }); return seq; };
  w.clearTimeout = n => timers.delete(n);
  w.fetch = async (raw, options) => {
    const url = new URL(raw, w.location.href);
    if (url.pathname === "/v1/model/profile") return Response.json({ ok: true, model: { id: "recTest", working_name: "Test" } });
    if (url.pathname !== "/v1/model/session/current") throw Error("unexpected path");
    reads.push({ url, options });
    if (stall) return stall;
    return Response.json({ ok: http === 200, session: job }, { status: http });
  };
  await bootProductionFold(w);
  const query = s => doc.querySelector(s);
  const status = () => query("[data-customer-payment] dd")?.textContent;
  const tick = async () => {
    const found = [...timers].find(([, x]) => x.ms === 30000);
    assert.ok(found, "missing payment timer");
    timers.delete(found[0]); await found[1].fn();
  };
  const hide = hidden => {
    Object.defineProperty(doc, "hidden", { configurable: true, value: hidden });
    doc.dispatchEvent(new w.Event("visibilitychange"));
  };
  return { w, doc, reads, payment, job, timers, query, status, tick, hide,
    fail(code) { http = code; }, hold(promise) { stall = promise; } };
}

test("Private follows verified status without changing job, ETA or customer amount visibility", async t => {
  const x = await fixture(t);
  const title = x.query("[data-stage-title]"), stage = title.textContent;
  const field = x.doc.createElement("input");
  x.query("[data-view=work]").append(field);
  field.value = "23"; field.focus();
  assert.equal(x.status(), "รอยืนยันการชำระเงิน");
  for (const [key, expected] of [["deposit_paid","ชำระมัดจำแล้ว"],["fully_paid","ชำระครบแล้ว"],["pending","รอยืนยันการชำระเงิน"]]) {
    x.payment.status = key; await x.tick();
    assert.equal(x.status(), expected);
    assert.equal(x.query("[data-stage-title]"), title);
    assert.equal(title.textContent, stage);
    assert.equal(x.doc.activeElement, field); assert.equal(field.value, "23");
    assert.doesNotMatch(x.doc.body.innerHTML, /987,?654|PAYMENT_SECRET/);
  }
  assert.equal(x.reads.length, 4);
  for (const {url, options} of x.reads.slice(1)) {
    assert.equal(url.href, "https://mmdbkk.com/v1/model/session/current?session_id=" + id);
    assert.equal(options.method, "GET"); assert.equal(options.cache, "no-store");
    assert.equal(options.credentials, "same-origin"); assert.equal(options.body, undefined);
  }
});
test("Public has no payment row or payment timer", async t => {
  const x = await fixture(t,"public_model");
  assert.equal(x.status(), undefined);
  assert.equal([...x.timers.values()].some(x => x.ms === 30000), false);
});
test("Private dashboard remains unchanged", async t => {
  const x = await fixture(t,"private_model","th","");
  assert.equal(x.status(), undefined);
});
test("Wrong job or lane, missing authority and untrusted fields cannot signal paid", async t => {
  const x = await fixture(t);
  x.payment.status = "fully_paid";
  for (const [part, key, value] of [[x.job,"session_id","other"],[x.payment,"session_id","other"],
    [x.job,"model_work_lane","public_model"],[x.payment,"source","slip"],[x.payment,"schema","unknown"],
    [x.payment,"status","987654 <img>"],[x.job,"customer_payment",null]]) {
    const saved = part[key]; part[key] = value; await x.tick();
    assert.equal(x.status(), "ตรวจสอบสถานะไม่ได้"); part[key] = saved;
  }
  await x.tick(); assert.equal(x.status(), "ชำระครบแล้ว");
  for (const code of [401,403,404,503]) {
    x.fail(code); await x.tick(); assert.equal(x.status(), "ตรวจสอบสถานะไม่ได้");
  }
  x.fail(200); await x.tick(); assert.equal(x.status(),"ชำระครบแล้ว");
});
test("Background stops reads and a stale response cannot replace the newer status", async t => {
  const x = await fixture(t);
  let release;
  x.hold(new Promise(r => {release = r;}));
  const old = x.tick();
  x.hide(true);
  assert.equal(x.reads.at(-1).options.signal.aborted,true);
  assert.ok(![...x.timers.values()].some(x => x.ms === 30000));
  x.hold(null); x.payment.status = "deposit_paid"; x.hide(false); await flush();
  assert.equal(x.status(),"ชำระมัดจำแล้ว");
  x.payment.status = "fully_paid"; release(Response.json({ok:true,session:x.job})); await old;
  assert.equal(x.status(),"ชำระมัดจำแล้ว");
  x.w.dispatchEvent(new x.w.Event("pagehide"));
  assert.ok(![...x.timers.values()].some(x => x.ms === 30000));
});
for (const [lang, label] of [["en","Paid in full"],["zh","已付全款"]]) {
  test("Verified label in " + lang, async t => {
    const x = await fixture(t,"private_model",lang);
    x.payment.status = "fully_paid"; await x.tick(); assert.equal(x.status(),label);
  });
}

const travel = ["mark_nearby", "mark_arrived"];
const actionBtn = (x, a) => x.query('[data-action="' + a + '"]');
const notice = x => x.query("[data-primary-actions]").previousElementSibling.textContent;
for (const [state, action, target] of [
  ["en_route","mark_nearby","nearby"], ["en_route","mark_arrived","arrived"], ["nearby","mark_arrived","arrived"]
]) {
  test("Private " + state + " → " + target + " via one authenticated action", async t => {
    const x = await fixture(t, "private_model","th","/job", state, travel);
    const calls = [];
    x.w.fetch = async (url, options) => {
      calls.push([url,options]);
      return Response.json({ok:true,session:{...x.job,normalized_state:target,state:target},notification:{delivered:true}});
    };
    assert.match(notice(x), /แจ้งลูกค้าทาง LINE/);
    if (state === "nearby") assert.ok(actionBtn(x,"mark_nearby")?.disabled ?? true);
    const button = actionBtn(x,action);
    assert.equal(button.disabled,false);
    button.click(); button.click();
    for (const a of travel) actionBtn(x,a)?.click();
    await flush();
    assert.equal(calls.length,1);
    const [[url,o]] = calls;
    assert.equal(url,"/v1/model/session/action");
    assert.deepEqual([o.method,o.credentials,o.redirect],["POST","same-origin","error"]);
    assert.deepEqual(JSON.parse(o.body),{action,session_id:id});
    assert.match(notice(x), /ส่งเข้า LINE แล้ว/);
    assert.ok([...x.timers.values()].some(v => v.ms===1500));
    assert.doesNotMatch(x.doc.body.textContent,/987654|PAYMENT_SECRET/);
  });
}
for (const mode of ["pending","timeout","wrong job","wrong state","denied"]) {
  test("No delivery claim or automated retry on " + mode, async t => {
    const x = await fixture(t,"private_model","th","/job","en_route",travel);
    let calls = 0;
    x.w.fetch = async () => {
      calls++;
      if(mode==="timeout") throw Error();
      return Response.json({ok:true,session:{...x.job,session_id:mode==="wrong job"?"sess_other":id,
        normalized_state:mode==="wrong state"?"arrived":"nearby"},notification:{delivered:mode!=="pending"}},
        {status:mode==="denied"?409:200});
    };
    const b=actionBtn(x, "mark_nearby"); b.click(); await flush();
    assert.equal(calls,1);
    assert.match(notice(x),mode==="pending"?/ยังไม่ยืนยันการส่ง LINE/:/ตรวจสอบสถานะอีกครั้ง/);
    assert.equal(b.textContent,"ตรวจสอบสถานะอีกครั้ง");
    assert.equal(actionBtn(x,"mark_arrived").disabled,true);
    assert.ok(![...x.timers.values()].some(v=>v.ms===1500));
  });
}
test("Private actions fail closed on stale DOM, other lane, forbidden state or missing permission", async t => {
  for(const [lane,state,permissions] of [["public_model","en_route",travel],["private_model","arrived",travel],["private_model","en_route",["send_eta"]]]) {
    const x=await fixture(t,lane,"th","/job",state,permissions);
    for(const a of travel) assert.ok(actionBtn(x,a)?.disabled ?? true);
  }
  const x=await fixture(t,"private_model","th","/job","en_route",travel);
  x.query("[data-session-id]").textContent="sess_other";
  let sent=false; x.w.fetch = async()=>{sent=true;};
  actionBtn(x,"mark_arrived").click(); await flush(); assert.equal(sent,false);
});

test("Private confirmation keeps selected job and enables start after acknowledgment",async t=>{
  const x=await fixture(t,"private_model","th","/job","confirmed",[], "customer_confirmation_pending");
  const link=x.query("[data-r5-console-link]");
  assert.ok(link);assert.equal(link.href,x.w.location.href);
  assert.equal(x.query("[data-travel-gate]").textContent,"รอลูกค้ายืนยันงาน");
  assert.doesNotMatch(x.doc.body.textContent,/เปิด Console เพื่ออัปเดตงาน/);
  assert.equal(actionBtn(x,"start_travel"),null);
  x.job.allowed_actions=["start_travel"];await x.tick();
  assert.equal(actionBtn(x,"start_travel"),null);
  delete x.job.pending_confirmation;await x.tick();await x.tick();
  assert.equal(actionBtn(x,"start_travel").textContent,"เริ่มเดินทาง");
  assert.equal(x.doc.querySelectorAll("[data-travel-send]").length,1);
  let sent=[];
  x.w.fetch=async (url,o)=>{sent.push([url,JSON.parse(o.body)]);return Response.json({ok:true,session:{...x.job,normalized_state:"en_route"},notification:{delivered:true}})};
  const btn=actionBtn(x,"start_travel");btn.click();btn.click();await flush();
  assert.deepEqual(sent,[["/v1/model/session/action",{action:"start_travel",session_id:id}]]);
  assert.match(notice(x),/ส่งเข้า LINE แล้ว/);
});
test("Private travel can't start on stale or mismatched data",async t=>{
  const x=await fixture(t);assert.equal(actionBtn(x,"start_travel").disabled,false);
  x.job.session_id="sess_other";await x.tick();assert.equal(actionBtn(x,"start_travel"),null);
  x.job.session_id=id;await x.tick();assert.equal(actionBtn(x,"start_travel").disabled,false);
  x.fail(503);await x.tick();assert.equal(actionBtn(x,"start_travel"),null);
  x.fail(200);x.job.allowed_actions=[];await x.tick();assert.equal(actionBtn(x,"start_travel"),null);
});
test("Other lanes and later stages keep their own actions",async t=>{
 for(const [lane,state] of [["public_model","confirmed"],["private_model","arrived"]]){
  const x=await fixture(t,lane,"th","/job",state,[]);
  assert.equal(x.query("[data-travel-gate]"),null);
  assert.notEqual(x.query("[data-r5-console-link]")?.textContent,"ตรวจสอบสถานะงานนี้อีกครั้ง");
 }
});
for(const lang of ["th","en","zh"])test("Pinned Private link in "+lang,async t=>{
 const x=await fixture(t,"private_model",lang,"/job","en_route",travel);
 assert.equal(x.query("[data-r5-console-link]").href,x.w.location.href);
});

for (const [step, state, actions, pending] of [
  ["waiting for the customer", "confirmed", [], "customer_confirmation_pending"],
  ["ready", "confirmed", ["start_travel"]],
  ["on the way", "en_route", ["mark_nearby", "mark_arrived", "send_eta"]],
  ["ETA", "en_route", ["send_eta"]],
  ["nearby", "nearby", ["mark_arrived", "send_eta"]],
  ["arrived", "arrived", ["mark_met_customer"]],
]) test("Console shows PN without mutating the job while " + step, async t => {
  const x = await fixture(t, "private_model", "th", "/job", state, actions, pending, "pn");
  assert.equal(x.query(".smcv3-summary h1").textContent, "PN");
  assert.equal(x.job.job_type, "pn");
  assert.equal(x.job.normalized_state, state);
  assert.equal(x.reads.length, 1);
});

test("Only the standalone PN label changes on the job console", async t => {
  for (const [name, expected] of [["PN", "PN"], [" pN ", "PN"], ["pn Plus", "pn Plus"], ["Studio QA", "Studio QA"]]) {
    const x = await fixture(t, "private_model", "en", "/job", "confirmed", [], undefined, name);
    assert.equal(x.query(".smcv3-summary h1").textContent, expected);
  }
  const home = await fixture(t, "private_model", "th", "", "confirmed", [], undefined, "pn");
  assert.ok(home.doc.body.textContent.includes("pn"));
});
