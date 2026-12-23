import { currentPrivateMembershipPromotion, PROMO_HONORED_BEFORE } from "../../shared/membership-promotion-policy.mjs";
import { changePrice, changePromotions, currentPrice, promotionState, readPromotions, writePromotions, PromotionError } from "../../shared/membership-promotions.mjs";
import { isOwnerActor } from "./owner-my-mmd-recovery-diagnostic.js";

// Pricing & Promotion page. The page and its data share one path because only existing
// Worker routes are used. The signup screen reads Standard and Premium prices from the packages
// table, so a new price is first saved here, where approval accepts it, and then put there.
export const PROMOTIONS_PATH = "/internal/admin/work/promotions";
const PACKAGES = "tblg2z8dENx75yHka", MIRRORED = ["standard", "premium"], PRICE_FIELD = { signup: "price", renewal: "renew_price" };
export const PRICES = Object.freeze([
  { package_code: "mmd_member", label: "MMD Member", audiences: ["signup"], term: "1 ปี" },
  { package_code: "standard", label: "Standard", audiences: ["signup", "renewal"], term: "1 ปี" },
  { package_code: "premium", label: "Premium", audiences: ["signup", "renewal"], term: "สมัครใหม่ 2 ปี · ต่ออายุ 1 ปี" },
  { package_code: "elite", label: "Elite", audiences: [], signup_thb: 4990, term: "2 ปี" },
  { package_code: "red_card", label: "Red Card", audiences: [], signup_thb: 11499, term: "365 วัน" },
]);

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store, private", "x-content-type-options": "nosniff" } });

// What a customer who pays at this moment gets, from the same rule approval uses.
function appliesNow(items, now) {
  const paid_at = new Date(now).toISOString(), soon = new Date(now + 10 * 86400000).toISOString();
  return ["signup", "renewal"].flatMap(action => ["standard", "premium"].map(package_code => {
    const renewal = action === "renewal";
    const base = { package_code, paid_at, action, existing_member: renewal, prior_expire_at: renewal ? soon : "" };
    const promotion = currentPrivateMembershipPromotion({ ...base, promotions: items });
    const scheduled = items.find(item => item.audience === action && item.package_code === package_code && promotionState(item, now) === "active");
    const until = scheduled?.ends_at || (promotion ? PROMO_HONORED_BEFORE : null);
    return { audience: action, package_code, source: scheduled ? "scheduled" : promotion ? "built_in" : "none", name: scheduled?.name || null,
      days: promotion?.bonus_days || 0, months: promotion?.bonus_months || 0, years: promotion?.bonus_years || 0, until };
  }));
}

async function packagesRequest(env, path, init = {}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new PromotionError("packages_unavailable", 503);
  const url = `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(env.AIRTABLE_TABLE_PACKAGES || PACKAGES)}${path}`;
  const call = new Request(url, { ...init, headers: { authorization: `Bearer ${env.AIRTABLE_API_KEY}`, "content-type": "application/json" }, signal: AbortSignal.timeout(8000) });
  const response = await (env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(call) : fetch(call)).catch(() => null);
  if (!response?.ok) throw new PromotionError("packages_unavailable", 503);
  return response.json();
}
async function packageRow(env, code) {
  const { records } = await packagesRequest(env, "?maxRecords=2&filterByFormula=" + encodeURIComponent(`{code}="${code}"`));
  if (records?.length !== 1 || records[0].fields?.code !== code) throw new PromotionError("package_row_unclear", 409);
  return records[0];
}
async function putPackagePrice(env, { audience, package_code }, amount) {
  const field = PRICE_FIELD[audience], row = await packageRow(env, package_code);
  if (row.fields[field] === amount) return;
  await packagesRequest(env, "/" + row.id, { method: "PATCH", body: JSON.stringify({ fields: { [field]: amount } }) });
  if ((await packageRow(env, package_code)).fields[field] !== amount) throw new PromotionError("package_price_not_saved", 503);
}
// Prices as customers get them. "pending" marks a price that is saved here but not on the signup screen.
async function pricesNow(env, doc) {
  const shown = Object.fromEntries(await Promise.all(MIRRORED.map(async code => [code, await packageRow(env, code).then(row => row.fields.price, () => null)])));
  return PRICES.map(({ audiences, ...row }) => {
    const set = audience => audiences.includes(audience) ? currentPrice(doc.prices, audience, row.package_code) : row[audience + "_thb"] ?? null;
    const signup = set("signup");
    return { ...row, editable: audiences, signup_thb: signup, renewal_thb: set("renewal"),
      pending: MIRRORED.includes(row.package_code) && shown[row.package_code] !== signup, shown_thb: shown[row.package_code] ?? null };
  });
}

function view(doc, now, canEdit, prices) {
  return { ok: true, can_edit: canEdit, revision: doc.revision, prices, now: appliesNow(doc.items, now),
    items: doc.items.map(item => ({ ...item, state: promotionState(item, now) })).sort((a, b) => b.starts_at.localeCompare(a.starts_at)),
    log: doc.log.slice(-20).reverse() };
}

export async function handleMembershipPromotionsAdmin(request, env, actor, now = Date.now()) {
  if (!actor?.id || !["owner", "admin"].includes(actor.role)) return json({ ok: false, error: "forbidden" }, 403);
  const url = new URL(request.url), canEdit = isOwnerActor(actor);
  const bucket = env.LINE_SLIP_EVIDENCE;
  if (["GET", "HEAD"].includes(request.method) && !url.searchParams.has("data")) return page(request);
  try {
    if (!bucket?.get || !bucket?.put) throw new PromotionError("promotions_unavailable", 503);
    if (request.method === "GET") {
      const { doc } = await readPromotions(bucket);
      return json(view(doc, now, canEdit, await pricesNow(env, doc)));
    }
    if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
    if (request.headers.get("origin") !== url.origin || !/^application\/json(?:\s*;|$)/i.test(request.headers.get("content-type") || "")) return json({ ok: false, error: "origin_required" }, 403);
    if (!canEdit) return json({ ok: false, error: "owner_required" }, 403);
    const command = await request.json().catch(() => null);
    const { doc, etag } = await readPromotions(bucket);
    // The page sends the revision it showed, so nobody changes a schedule they have not seen.
    if (command?.revision !== doc.revision) throw new PromotionError("promotions_changed_reload", 409);
    if (command.action === "set_price") {
      const { audience, package_code, amount_thb } = command;
      // The same price again finishes a save that did not reach the packages table.
      const again = MIRRORED.includes(package_code) && Object.hasOwn(PRICE_FIELD, audience) && currentPrice(doc.prices, audience, package_code) === amount_thb;
      const saved = again ? doc : changePrice(doc, command, { now, actor: actor.id });
      if (!again) await writePromotions(bucket, saved, etag);
      if (MIRRORED.includes(package_code)) await putPackagePrice(env, command, amount_thb);
      return json(view(saved, now, canEdit, await pricesNow(env, saved)));
    }
    const next = changePromotions(doc, command, { now, actor: actor.id, id: "pr_" + crypto.randomUUID().replace(/-/g, "").slice(0, 12) });
    await writePromotions(bucket, next, etag);
    return json(view(next, now, canEdit, await pricesNow(env, next)));
  } catch (error) {
    if (error instanceof PromotionError) return json({ ok: false, error: error.code }, error.status);
    console.error("membership_promotions_admin_failed", error?.name);
    return json({ ok: false, error: "promotions_unavailable" }, 503);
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

const HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>ราคาและโปรโมชัน</title>
<style nonce="__NONCE__">
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-display:swap}
:root{--ink:#252824;--muted:#646a60;--line:#dddfd5;--canvas:#f3f2ed;--dark:#202822;--green:#276648;--red:#9d403a;--gold:#84632e}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.6 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}
main{max-width:880px;margin:0 auto;padding:20px 16px 64px}nav{display:flex;gap:18px;flex-wrap:wrap}a{color:var(--gold)}
h1{font-size:28px;line-height:1.3;margin:20px 0 4px}h2{font-size:19px;margin:0 0 4px}p{margin:0}.muted{color:var(--muted);font-size:14px}
section{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;margin-top:16px}
.scroll{overflow-x:auto}table{width:100%;border-collapse:collapse;margin-top:10px}th,td{text-align:left;padding:9px 12px 9px 0;border-top:1px solid var(--line);vertical-align:top}th{font-size:13px;color:var(--muted);border-top:0}td.num,th.num{text-align:right;font-variant-numeric:tabular-nums}
form{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-top:12px}label{display:grid;gap:4px;font-size:14px;color:var(--muted)}.wide{grid-column:1/-1}
input,select,button{font:inherit;min-height:46px;border-radius:10px;border:1px solid #b9bdb1;background:#fff;color:var(--ink);padding:8px 12px;width:100%;min-width:0}
button{width:auto;cursor:pointer}button.primary{background:var(--dark);border-color:var(--dark);color:#fff;font-weight:700}button.danger{color:var(--red);border-color:var(--red)}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid #b98b3e;outline-offset:2px}
.promo{border-top:1px solid var(--line);padding:14px 0}.promo:first-child{border-top:0}.promo strong{display:block}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px;align-items:end}.actions input{width:170px}
.tag{display:inline-block;font-size:13px;border-radius:99px;padding:1px 10px;background:#e9ebe3}.active{background:#dcecdf;color:var(--green)}.scheduled{background:#f5e9d2;color:#6f4d12}
#message{position:sticky;top:8px;z-index:2;background:var(--dark);color:#fff;border-radius:10px;padding:10px 14px;margin-top:14px}#message.bad{background:var(--red)}[hidden]{display:none!important}
@media(max-width:560px){form{grid-template-columns:1fr}}
</style></head><body><main>
<nav><a href="/internal/admin/console">หน้าหลักแอดมิน</a><a href="/internal/admin/payments">รับเงิน</a></nav>
<h1>ราคาและโปรโมชัน</h1><p class="muted">โปรคิดจากวันเวลาที่ลูกค้าโอน ไม่ใช่วันที่อนุมัติ</p>
<div id="message" role="status" hidden></div>
<section><h2>ถ้าลูกค้าโอนตอนนี้ ได้วันเพิ่มเท่าไร</h2><div class="scroll"><table><thead><tr><th>รายการ</th><th>วันเพิ่ม</th><th>ใช้ถึง</th><th>มาจาก</th></tr></thead><tbody id="now"><tr><td colspan="4">กำลังโหลด…</td></tr></tbody></table></div></section>
<section id="create" hidden><h2>ตั้งโปรใหม่</h2><p class="muted">โปรที่ตั้งจะใช้แทนโปรเดิมของรายการนั้นเฉพาะช่วงวันที่เลือก</p>
<form id="form"><label class="wide">ชื่อโปร<input name="name" maxlength="80" required placeholder="เช่น โปรปีใหม่ Standard"></label>
<label>ใช้กับ<select name="audience"><option value="signup">สมัครใหม่</option><option value="renewal">ต่ออายุ</option></select></label>
<label>แพ็กเกจ<select name="package_code"><option value="standard">Standard</option><option value="premium">Premium</option></select></label>
<label>แบบวันเพิ่ม<select name="unit"><option value="days">เพิ่มเป็นวัน</option><option value="months">เพิ่มเป็นเดือน</option><option value="years">เพิ่ม 1 ปี</option><option value="none">ไม่แถม (ปิดโปรเดิม)</option></select></label>
<label id="amount-label">จำนวน<input name="amount" type="number" inputmode="numeric" min="1" max="365" value="30" required></label>
<label>วันแรก (เร็วสุดพรุ่งนี้)<input name="first_day" type="date" required></label><label>วันสุดท้าย (ใช้ได้ถึง 23:59 น.)<input name="last_day" type="date" required></label>
<div class="wide"><button class="primary">บันทึกโปร</button></div></form></section>
<section><h2>โปรที่ตั้งไว้</h2><p class="muted">โปรที่เริ่มแล้วแก้ได้เฉพาะวันสุดท้าย คนที่โอนในช่วงโปรยังได้ตามเดิม</p><div id="items"></div></section>
<section><h2>ราคา</h2><p class="muted">เปลี่ยนแล้วใช้ทันทีในหน้าสมัครและต่ออายุใน LINE ลูกค้าที่เปิดรายการจ่ายไว้แล้วจ่ายราคาเดิมได้</p>
<form id="price-form" hidden><label>รายการ<select name="lane"></select></label><label>ราคาใหม่ (บาท)<input name="amount" type="number" inputmode="numeric" min="100" max="50000" step="1" required></label><div class="wide"><button class="primary">เปลี่ยนราคา</button></div></form><div class="scroll"><table><thead><tr><th>แพ็กเกจ</th><th class="num">สมัครใหม่</th><th class="num">ต่ออายุ</th><th>อายุปกติ</th></tr></thead><tbody id="prices"></tbody></table></div></section>
<section><h2>ประวัติการแก้</h2><div id="log" class="muted"></div></section>
</main><script nonce="__NONCE__">
(()=>{'use strict';
const $=id=>document.getElementById(id),URL_='${PROMOTIONS_PATH}?data=1',form=$('form'),field=form.elements;let revision=null,busy=false;
const who={signup:'สมัครใหม่',renewal:'ต่ออายุ'},pack={standard:'Standard',premium:'Premium'},states={scheduled:'ยังไม่เริ่ม',active:'ใช้อยู่',ended:'จบแล้ว'},did={create:'ตั้งโปร',delete:'ลบโปร',set_last_day:'แก้วันสุดท้าย',set_price:'เปลี่ยนราคา'};const priceForm=$('price-form');
const errors={price_invalid:'ราคาต้องเป็นจำนวนเต็ม 100 ถึง 50,000 บาท',price_unchanged:'ราคานี้ใช้อยู่แล้ว',price_means_another_package:'ราคานี้ใช้กับแพ็กเกจหรือรายการอื่นอยู่ ระบบจะแยกสลิปไม่ออก กรุณาใช้ตัวเลขอื่น',packages_unavailable:'บันทึกแล้ว แต่ราคายังไม่ขึ้นหน้าสมัคร กรุณากดเปลี่ยนราคาเดิมอีกครั้ง',package_price_not_saved:'บันทึกแล้ว แต่ราคายังไม่ขึ้นหน้าสมัคร กรุณากดเปลี่ยนราคาเดิมอีกครั้ง',package_row_unclear:'ข้อมูลแพ็กเกจใน Airtable ไม่ชัดเจน ราคายังไม่ขึ้นหน้าสมัคร',promotion_overlaps:'มีโปรของรายการนี้ในช่วงวันเดียวกันอยู่แล้ว',promotions_changed_reload:'มีคนแก้ข้อมูลไปก่อนหน้านี้ โหลดข้อมูลใหม่ให้แล้ว กรุณาตรวจและกดอีกครั้ง',first_day_too_early:'วันแรกต้องเป็นพรุ่งนี้หรือหลังจากนั้น',last_day_before_first:'วันสุดท้ายต้องไม่ก่อนวันแรก และต้องไม่ผ่านไปแล้ว',period_too_long:'ตั้งโปรได้ครั้งละไม่เกิน 400 วัน',bonus_invalid:'จำนวนวันเพิ่มไม่ถูกต้อง (วันไม่เกิน 365 เดือนไม่เกิน 12)',name_invalid:'กรุณาใส่ชื่อโปร ไม่เกิน 80 ตัวอักษร',date_invalid:'กรุณาเลือกวันที่',owner_required:'บัญชีนี้ดูได้อย่างเดียว',promotion_already_ended:'โปรนี้จบแล้ว',promotion_already_started:'โปรนี้เริ่มแล้ว ลบไม่ได้ ให้กดจบสิ้นวันนี้แทน'};
const el=(tag,text,cls)=>{const n=document.createElement(tag);if(text!=null)n.textContent=text;if(cls)n.className=cls;return n};
const day=(v,options)=>new Intl.DateTimeFormat('th-TH',{timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric',...options}).format(new Date(v));
const last=v=>day(Date.parse(v)-1),iso=v=>new Date((typeof v==='number'?v:Date.parse(v))+25200000).toISOString().slice(0,10);
const bonus=b=>b.unit==='none'?'ไม่แถม':'+'+b.amount+' '+{days:'วัน',months:'เดือน',years:'ปี'}[b.unit];
function say(text,bad){const m=$('message');m.textContent=text;m.className=bad?'bad':'';m.hidden=!text}
function row(cells,nums=[]){const tr=el('tr');cells.forEach((c,i)=>tr.append(el('td',c,nums.includes(i)?'num':'')));return tr}
function render(d){revision=d.revision;$('create').hidden=!d.can_edit;
$('now').replaceChildren(...d.now.map(x=>{const parts=[x.years&&x.years+' ปี',x.months&&x.months+' เดือน',x.days&&x.days+' วัน'].filter(Boolean);return row([who[x.audience]+' '+pack[x.package_code],parts.length?'+'+parts.join(' '):'ไม่มี',x.until&&x.source!=='none'?last(x.until):'—',x.source==='scheduled'?x.name:x.source==='built_in'?'โปรเดิมในระบบ':'—'])}));
$('prices').replaceChildren(...d.prices.map(x=>row([x.label,x.signup_thb.toLocaleString('th-TH'),x.renewal_thb?x.renewal_thb.toLocaleString('th-TH'):'—',x.term+(x.pending?' · หน้าสมัครแสดง '+(x.shown_thb===null?'ไม่ทราบ':x.shown_thb.toLocaleString('th-TH')):'')],[1,2])));
priceForm.hidden=!d.can_edit;const chosen=priceForm.elements.lane.value;priceForm.elements.lane.replaceChildren(...d.prices.flatMap(x=>x.editable.map(a=>{const o=el('option',who[a]+' '+x.label);o.value=a+':'+x.package_code;return o})));if(chosen)priceForm.elements.lane.value=chosen;
$('items').replaceChildren(...d.items.map(x=>{const box=el('div',null,'promo');box.append(el('strong',x.name),el('span',states[x.state],'tag '+x.state),el('p',who[x.audience]+' '+pack[x.package_code]+' · '+bonus(x.bonus)+' · '+day(x.starts_at)+' ถึง '+last(x.ends_at)));
if(d.can_edit&&x.state!=='ended'){const a=el('div',null,'actions'),l=el('label','วันสุดท้าย'),i=el('input'),b=el('button','บันทึกวันสุดท้าย');i.type='date';i.value=iso(Date.parse(x.ends_at)-1);l.append(i);b.type='button';b.onclick=()=>send({action:'set_last_day',id:x.id,last_day:i.value},'บันทึกวันสุดท้ายแล้ว');
const live=x.state==='active',c=el('button',live?'จบสิ้นวันนี้':'ลบ','danger');c.type='button';c.onclick=()=>{if(c.dataset.sure){send(live?{action:'set_last_day',id:x.id,last_day:iso(Date.now())}:{action:'delete',id:x.id},live?'โปรนี้จะจบสิ้นวันนี้':'ลบโปรแล้ว')}else{c.dataset.sure='1';c.textContent=live?'กดอีกครั้งเพื่อจบสิ้นวันนี้':'กดอีกครั้งเพื่อลบ'}};a.append(l,b,c);box.append(a)}return box}));
if(!d.items.length)$('items').append(el('p','ยังไม่มีโปรที่ตั้งเอง ระบบใช้โปรเดิมตามตารางด้านบน'));
$('log').replaceChildren(...d.log.map(x=>el('p',day(x.at,{hour:'2-digit',minute:'2-digit'})+' · '+x.actor+' · '+did[x.action]+' · '+(x.price?who[x.price.audience]+' '+(pack[x.price.package_code]||'MMD Member')+' '+x.price.from_thb.toLocaleString('th-TH')+' → '+x.price.amount_thb.toLocaleString('th-TH'):x.promotion.name))));if(!d.log.length)$('log').textContent='ยังไม่มีการแก้'}
async function call(init){const r=await fetch(URL_,{credentials:'same-origin',cache:'no-store',...init});if(r.redirected||r.status===401){location.href='/internal/admin/login?next='+encodeURIComponent(location.pathname);throw Error('login')}const d=await r.json();if(!d.ok)throw Object.assign(Error(d.error),{code:d.error});return d}
async function load(){try{render(await call())}catch(e){say('โหลดข้อมูลโปรไม่ได้ กรุณาลองเปิดหน้านี้ใหม่',true)}}
async function send(command,done){if(busy)return false;busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);let ok=false;try{render(await call({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({...command,revision})}));say(done);ok=true}catch(e){if(e.code==='promotions_changed_reload'||/^package/.test(e.code||''))await load();say(errors[e.code]||(e.code?'บันทึกไม่ได้ · '+e.code:'ยังไม่ทราบผลการบันทึก กรุณาเปิดหน้านี้ใหม่เพื่อตรวจ'),true)}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false)}return ok}
field.unit.onchange=()=>{const u=field.unit.value,a=field.amount;$('amount-label').hidden=u==='none'||u==='years';a.max=u==='months'?12:365;if(Number(a.value)>Number(a.max))a.value=a.max;if(u==='none'||u==='years')a.value=1};
form.onsubmit=async e=>{e.preventDefault();const unit=field.unit.value;if(await send({action:'create',name:field.name.value,audience:field.audience.value,package_code:field.package_code.value,bonus:{unit,amount:unit==='none'?0:unit==='years'?1:Number(field.amount.value)},first_day:field.first_day.value,last_day:field.last_day.value},'บันทึกโปรแล้ว')){form.reset();field.unit.onchange()}};
const priceButton=priceForm.querySelector('button'),unsure=()=>{delete priceButton.dataset.sure;priceButton.textContent='เปลี่ยนราคา'};priceForm.oninput=unsure;
priceForm.onsubmit=async e=>{e.preventDefault();const [audience,package_code]=priceForm.elements.lane.value.split(':'),amount_thb=Number(priceForm.elements.amount.value),name=priceForm.elements.lane.selectedOptions[0].textContent;
if(!priceButton.dataset.sure){priceButton.dataset.sure='1';priceButton.textContent='กดอีกครั้งเพื่อเปลี่ยน '+name+' เป็น '+amount_thb.toLocaleString('th-TH')+' บาท';return}
unsure();if(await send({action:'set_price',audience,package_code,amount_thb},'เปลี่ยนราคา '+name+' แล้ว'))priceForm.elements.amount.value=''};
load()})();
</script></body></html>`;
