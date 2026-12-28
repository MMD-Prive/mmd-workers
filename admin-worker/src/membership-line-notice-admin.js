import { LINE_NOTICE_PATH, NOTICE_MODES, NoticeError, REASONS, approvedMembership, buildNotice, noticeStatus, readNoticeSettings, reasonText, sendQaTest, validRef, writeNoticeSettings } from "./membership-line-notice.js";
import { isOwnerActor } from "./owner-my-mmd-recovery-diagnostic.js";

// Owner page for the LINE notice sent after a membership is approved: choose the QA account,
// send it a test, then switch the notice on for customers.
export { LINE_NOTICE_PATH };
const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store, private", "x-content-type-options": "nosniff" } });

const view = (env, doc, canEdit, extra = {}) => ({ ok: true, can_edit: canEdit, revision: doc.revision, mode: doc.mode,
  qa: doc.qa && { account: "…" + doc.qa.line_user_id.slice(-6), payment_ref: doc.qa.payment_ref, tested_at: doc.qa.tested_at || null },
  ready: { line: Boolean(env.LINE_CHANNEL_ACCESS_TOKEN), telegram: Boolean(env.TELEGRAM_CHAT_ID && env.AUTH_SERVICE_ADMIN_TO_TELEGRAM && (env.TELEGRAM_ROUTER?.fetch || env.TELEGRAM_INTERNAL_SEND_URL)), points: Boolean(env.MEMBER_PAGES_MEMBER_WALLET?.fetch) },
  log: doc.log.slice(-10).reverse(), ...extra });

export async function handleLineNoticeAdmin(request, env, actor, now = Date.now()) {
  if (!actor?.id || !["owner", "admin"].includes(actor.role)) return json({ ok: false, error: "forbidden" }, 403);
  const url = new URL(request.url), canEdit = isOwnerActor(actor), bucket = env.LINE_SLIP_EVIDENCE;
  if (["GET", "HEAD"].includes(request.method) && !url.searchParams.has("data")) return page(request);
  try {
    if (!bucket?.get || !bucket?.put) throw new NoticeError("settings_unavailable", { status: 503 });
    const { doc, etag } = await readNoticeSettings(bucket);
    if (request.method === "GET") return json(view(env, doc, canEdit));
    if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
    if (request.headers.get("origin") !== url.origin || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return json({ ok: false, error: "origin_required" }, 403);
    const command = await request.json().catch(() => null), ref = command?.payment_ref;
    if (["check", "set_qa", "test"].includes(command?.action) && !validRef(ref)) throw new NoticeError("payment_ref_required", { status: 400 });
    if (command?.action === "check") {
      const status = await noticeStatus(env, ref);
      const preview = await buildNotice(env, ref, now).then(n => ({ text: n.text, account: "…" + n.to.slice(-6) }),
        error => ({ problem: reasonText(error.code) }));
      return json(view(env, doc, canEdit, { check: { ...status, ...preview } }));
    }
    if (!canEdit) return json({ ok: false, error: "owner_required" }, 403);
    if (command?.revision !== doc.revision) throw new NoticeError("settings_changed_reload");
    const save = async (patch, action) => {
      const next = { ...doc, ...patch, revision: doc.revision + 1, log: [...doc.log, { at: new Date(now).toISOString(), by: actor.id, action }].slice(-50) };
      await writeNoticeSettings(bucket, next, etag);
      return json(view(env, next, canEdit));
    };
    if (command.action === "set_qa") {
      const { to } = await approvedMembership(env, ref, now);
      // A new QA account must be tested before customers can be switched on again.
      return await save({ qa: { line_user_id: to, payment_ref: ref }, mode: "off" }, "set_qa");
    }
    if (command.action === "test") {
      if (!/^[0-9a-f-]{36}$/.test(command.nonce || "")) throw new NoticeError("invalid_request", { status: 400 });
      await sendQaTest(env, ref, command.nonce, doc.qa);
      return await save({ qa: { ...doc.qa, tested_at: new Date(now).toISOString() } }, "test_sent");
    }
    if (command.action === "set_mode" && NOTICE_MODES.includes(command.mode)) {
      if (command.mode !== "off" && !doc.qa) throw new NoticeError("qa_required");
      if (command.mode === "live" && !(doc.qa.tested_at && command.received === true)) throw new NoticeError("qa_test_required");
      return await save({ mode: command.mode }, "mode_" + command.mode);
    }
    throw new NoticeError("invalid_request", { status: 400 });
  } catch (error) {
    if (error instanceof NoticeError) return json({ ok: false, error: error.code }, error.status);
    console.error("membership_line_notice_admin_failed", error?.name);
    return json({ ok: false, error: "settings_unavailable" }, 503);
  }
}

function page(request) {
  const nonce = crypto.randomUUID().replace(/-/g, "");
  return new Response(request.method === "HEAD" ? null : HTML.replaceAll("__NONCE__", nonce), { headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store, private",
    "content-security-policy": `default-src 'none'; style-src 'nonce-${nonce}'; script-src 'nonce-${nonce}'; font-src https://cdn.prod.website-files.com; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'`,
    "x-content-type-options": "nosniff", "referrer-policy": "same-origin", "x-robots-tag": "noindex, nofollow",
  } });
}

const HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>แจ้งสมาชิกทาง LINE</title>
<style nonce="__NONCE__">
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-display:swap}
:root{--ink:#252824;--muted:#646a60;--line:#dddfd5;--canvas:#f3f2ed;--dark:#202822;--green:#276648;--red:#9d403a;--gold:#84632e}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.6 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:20px 16px 64px}nav{display:flex;gap:18px;flex-wrap:wrap}a{color:var(--gold)}
h1{font-size:28px;line-height:1.3;margin:20px 0 4px}h2{font-size:19px;margin:0 0 4px}p{margin:0}.muted{color:var(--muted);font-size:14px}
section{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;margin-top:16px}
label{display:grid;gap:4px;font-size:14px;color:var(--muted);margin-top:12px}label.tick{display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px}
input,button{font:inherit;min-height:46px;border-radius:10px;border:1px solid #b9bdb1;background:#fff;color:var(--ink);padding:8px 12px}input[type=text]{width:100%}input[type=checkbox]{min-height:22px;width:22px;flex:none}
button{cursor:pointer}button.primary{background:var(--dark);border-color:var(--dark);color:#fff;font-weight:700}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid #b98b3e;outline-offset:2px}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
.now{font-size:21px;font-weight:700}pre{white-space:pre-wrap;overflow-wrap:anywhere;font:inherit;background:#eef3ea;border-radius:12px;padding:14px;margin:12px 0 0}
#message{position:sticky;top:8px;z-index:2;background:var(--dark);color:#fff;border-radius:10px;padding:10px 14px;margin-top:14px}#message.bad{background:var(--red)}[hidden]{display:none!important}
</style></head><body><main>
<nav><a href="/internal/admin/console">หน้าหลักแอดมิน</a><a href="/internal/admin/payments">รับเงิน</a></nav>
<h1>แจ้งสมาชิกทาง LINE</h1><p class="muted">ส่งให้ลูกค้าเมื่ออนุมัติสมาชิก บอกแพ็กเกจ วันหมดอายุ แต้มที่ยืนยันแล้ว และลิงก์ MY STATUS</p>
<div id="message" role="status" hidden></div>
<section><h2>สถานะตอนนี้</h2><p class="now" id="mode">กำลังโหลด…</p><p class="muted" id="ready"></p></section>
<section><h2>ดูข้อความของรายการ</h2><label>รหัสชำระเงิน<input id="ref" type="text" maxlength="120" autocomplete="off" spellcheck="false" placeholder="pay_…"></label>
<div class="actions"><button id="check">ดูข้อความและสถานะ</button></div><div id="result" aria-live="polite"></div></section>
<section id="owner" hidden><h2>ทดสอบกับบัญชี QA</h2><p class="muted" id="qa"></p>
<div class="actions"><button id="set">ใช้รายการข้างบนเป็นบัญชี QA</button><button id="test" class="primary">ส่งทดสอบให้บัญชี QA</button></div></section>
<section id="switch" hidden><h2>เปิดหรือปิดการส่ง</h2><p class="muted">เริ่มส่งจากรายการที่อนุมัติหลังเปิดเท่านั้น ไม่ส่งย้อนหลัง</p>
<label class="tick"><input id="received" type="checkbox">เห็นข้อความทดสอบใน LINE ของบัญชี QA แล้ว</label>
<div class="actions"><button data-mode="off">ปิด</button><button data-mode="qa">ส่งเฉพาะบัญชี QA</button><button data-mode="live" class="primary">เปิดส่งลูกค้าจริง</button></div></section>
</main><script nonce="__NONCE__">
const $=id=>document.getElementById(id);let state,busy=false;
const MODES={off:"ปิดอยู่ ยังไม่ส่งให้ใคร",qa:"ส่งเฉพาะบัญชี QA",live:"เปิดส่งลูกค้าจริงแล้ว"};
const STATUS={none:"ยังไม่เคยส่ง",sent:"ส่งแล้ว",queued:"รอส่งใหม่อัตโนมัติ",failed:"ส่งไม่สำเร็จ ต้องแจ้งลูกค้าเอง",handled_by_hand:"แอดมินบันทึกไว้แล้ว ระบบไม่ส่งซ้ำ"};
const ERRORS=Object.assign(${JSON.stringify(REASONS)},{payment_ref_required:"ใส่รหัสชำระเงินก่อน",owner_required:"เฉพาะเจ้าของเท่านั้นที่เปลี่ยนได้",settings_changed_reload:"มีคนเปลี่ยนค่าก่อนหน้านี้ โหลดหน้าใหม่แล้วลองอีกครั้ง",qa_required:"ตั้งบัญชี QA ก่อน",qa_test_required:"ส่งทดสอบให้บัญชี QA และติ๊กว่าเห็นข้อความแล้วก่อน",not_the_qa_account:"รายการนี้ไม่ใช่ของบัญชี QA"});
const when=v=>new Date(v).toLocaleString("th-TH",{timeZone:"Asia/Bangkok",dateStyle:"medium",timeStyle:"short"});
function say(text,bad){const m=$("message");m.textContent=text;m.className=bad?"bad":"";m.hidden=!text}
function draw(){const s=state;$("mode").textContent=MODES[s.mode];
const missing=[!s.ready.line&&"LINE",!s.ready.telegram&&"Telegram แจ้งแอดมิน",!s.ready.points&&"แต้มสะสม"].filter(Boolean);
$("ready").textContent=missing.length?"ยังไม่ได้เชื่อม: "+missing.join(", "):"เชื่อม LINE แต้มสะสม และ Telegram แล้ว";
$("owner").hidden=$("switch").hidden=!s.can_edit;
$("qa").textContent=s.qa?"บัญชี QA "+s.qa.account+(s.qa.tested_at?" · ส่งทดสอบแล้ว "+when(s.qa.tested_at):" · ยังไม่ได้ส่งทดสอบ"):"ยังไม่ได้ตั้งบัญชี QA ใส่รหัสชำระเงินของบัญชีทดสอบข้างบนก่อน";
$("test").disabled=busy||!s.qa;$("set").disabled=$("check").disabled=busy;
for(const b of document.querySelectorAll("[data-mode]"))b.disabled=busy||b.dataset.mode===s.mode||(b.dataset.mode!=="off"&&!s.qa)||(b.dataset.mode==="live"&&!(s.qa?.tested_at&&$("received").checked))}
function show(c){const box=$("result");box.replaceChildren();const p=document.createElement("p");p.style.marginTop="12px";
p.textContent=(STATUS[c.status]||c.status)+(c.at?" · "+when(c.at):"")+(c.reason&&c.status!=="sent"?" · "+c.reason:"");box.append(p);
if(c.text){const t=document.createElement("pre");t.textContent=c.text;const n=document.createElement("p");n.className="muted";n.textContent="ผู้รับ LINE "+c.account;box.append(t,n)}
else{const n=document.createElement("p");n.textContent="ยังสร้างข้อความไม่ได้: "+c.problem;box.append(n)}}
async function call(body){if(busy)return;busy=true;if(state)draw();say("");try{
const r=await fetch(location.pathname+(body?"":"?data=1"),body?{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify({...body,revision:state.revision})}:{});
const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok){say(ERRORS[d.error]||(/^line_http_/.test(d.error)?"LINE ไม่รับข้อความ":"ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง"),true);return}
state=d;return d}catch{say("เชื่อมต่อไม่ได้ ลองใหม่อีกครั้ง",true)}finally{busy=false;if(state)draw()}}
const ref=()=>$("ref").value.trim();
$("check").onclick=async()=>{const d=await call({action:"check",payment_ref:ref()});if(d)show(d.check)};
$("set").onclick=async()=>{if(await call({action:"set_qa",payment_ref:ref()})){$("received").checked=false;draw();say("ตั้งบัญชี QA แล้ว กดส่งทดสอบต่อได้เลย")}};
$("test").onclick=async()=>{if(await call({action:"test",payment_ref:state.qa.payment_ref,nonce:crypto.randomUUID()}))say("ส่งทดสอบแล้ว เปิด LINE ของบัญชี QA เพื่อดูข้อความ")};
$("received").onchange=draw;
for(const b of document.querySelectorAll("[data-mode]"))b.onclick=async()=>{if(await call({action:"set_mode",mode:b.dataset.mode,received:$("received").checked}))say(MODES[state.mode])};
call();
</script></body></html>`;
