// Page for owner-membership-correction.js. Customer data arrives by POST and is placed with textContent only.
export const MEMBERSHIP_CORRECTION_HTML = `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow"><title>กำหนดระดับและวันหมดอายุสมาชิก</title>
<style nonce="__NONCE__">
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd598baf067153fd1cc_LINESeedSansTH_W_Rg.woff2") format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"LINE Seed Sans TH";src:url("https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/6a619dd4dc8d84b48cc84959_LINESeedSansTH_W_Bd.woff2") format("woff2");font-weight:700;font-display:swap}
:root{--ink:#252824;--muted:#646a60;--line:#dddfd5;--canvas:#f3f2ed;--dark:#202822;--red:#9d403a;--gold:#84632e}
*{box-sizing:border-box}body{margin:0;background:var(--canvas);color:var(--ink);font:16px/1.6 "LINE Seed Sans TH","Noto Sans Thai",system-ui,sans-serif}
main{max-width:720px;margin:0 auto;padding:20px 16px 64px}nav{display:flex;gap:18px;flex-wrap:wrap}a{color:var(--gold)}
h1{font-size:28px;line-height:1.3;margin:20px 0 4px}h2{font-size:19px;margin:0 0 4px;overflow-wrap:anywhere}p{margin:0;overflow-wrap:anywhere}.muted{color:var(--muted);font-size:14px}.warn{color:var(--red);font-weight:700}
section,li{background:#fff;border:1px solid var(--line);border-radius:14px;padding:18px;margin-top:16px}ul{list-style:none;margin:0;padding:0}
form{display:grid;gap:12px;margin-top:12px}label{display:grid;gap:4px;font-size:14px;color:var(--muted)}label.tick{display:flex;gap:10px;align-items:center;color:var(--ink);font-size:16px}
input,select,button{font:inherit;min-height:46px;border-radius:10px;border:1px solid #b9bdb1;background:#fff;color:var(--ink);padding:8px 12px}input:not([type=checkbox]),select{width:100%}input[type=checkbox]{width:22px;min-height:22px;flex:none}
button{cursor:pointer}button.primary{background:var(--dark);border-color:var(--dark);color:#fff;font-weight:700}button:disabled{opacity:.5;cursor:default}
:focus-visible{outline:3px solid #b98b3e;outline-offset:2px}.actions{display:flex;gap:8px;flex-wrap:wrap;margin-top:12px}
#message{position:sticky;top:8px;z-index:2;background:var(--dark);color:#fff;border-radius:10px;padding:10px 14px;margin-top:14px}#message.bad{background:var(--red)}[hidden]{display:none!important}
</style></head><body><main>
<nav><a href="/internal/admin/console">หน้าหลักแอดมิน</a><a href="/internal/admin/work/promotions">ราคาและโปรโมชัน</a></nav>
<h1>กำหนดระดับและวันหมดอายุสมาชิก</h1><p class="muted">ลูกค้าที่ซื้อผ่านระบบ ได้ระดับและวันหมดอายุเองเมื่ออนุมัติเงิน หน้านี้ใช้กำหนดเองหรือแก้ เฉพาะเจ้าของ ค่าเดิมถูกเก็บไว้ทุกครั้ง</p>
<div id="message" role="status" hidden></div>
<section><h2>ค้นหา</h2><form id="find"><label>ชื่อ รหัสสมาชิก หรือ LINE User ID<input id="query" maxlength="80" autocomplete="off" spellcheck="false" required minlength="2"></label><div><button class="primary">ค้นหา</button></div></form></section>
<ul id="results" aria-live="polite"></ul>
<section id="edit" hidden><h2 id="who"></h2><p class="muted" id="was"></p>
<form id="form"><label>ระดับ<select name="level"><option value="mmd_member">MMD Member</option><option value="elite">Elite</option><option value="standard">Standard (Lite)</option><option value="premium">Premium</option><option value="vip">VIP</option><option value="svip">SVIP</option><option value="black_card">Black Card</option></select></label>
<p class="warn" id="lower" hidden></p>
<label>ใช้ได้ถึงวันที่ (รวมวันนี้ทั้งวัน)<input type="date" name="last_day" min="2019-01-01" required></label>
<label id="joinedRow">เป็นสมาชิกตั้งแต่วันที่<input type="date" name="joined" min="2019-01-01"></label>
<label>เหตุผลที่แก้<input name="reason" maxlength="300" minlength="3" required autocomplete="off"></label>
<label class="tick"><input type="checkbox" name="checked" required><span id="confirm"></span></label>
<div class="actions"><button class="primary">บันทึก</button><button type="button" id="cancel">ยกเลิก</button></div></form>
<div id="past"></div></section>
</main><script nonce="__NONCE__">
const $=id=>document.getElementById(id),form=$("form"),field=form.elements;let items=[],current=null,busy=false;
const LEVEL={mmd_member:"MMD Member",elite:"Elite",standard:"Standard",premium:"Premium",vip:"VIP",svip:"SVIP",black_card:"Black Card"},RANK=Object.keys(LEVEL);
const SOURCE={payment:" · จากการซื้อที่อนุมัติแล้ว",owner:" · เจ้าของกำหนด"};
const ERRORS={owner_required:"เฉพาะเจ้าของเท่านั้นที่ใช้หน้านี้ได้",search_too_short:"พิมพ์อย่างน้อย 2 ตัวอักษร",
member_id_missing:"แถวนี้ยังไม่มีรหัสสมาชิก แก้ที่นี่ไม่ได้",member_blocked:"สมาชิกถูกระงับอยู่ แก้ที่หน้านี้ไม่ได้",
duplicate_member:"LINE นี้มีสมาชิกซ้ำ 2 แถว ต้องรวมแถวก่อน",duplicate_client:"LINE นี้มีข้อมูลลูกค้าซ้ำ ต้องรวมแถวก่อน",too_many_rights:"มีประวัติสิทธิ์มากเกินไป แก้ที่หน้านี้ไม่ได้",
client_line_missing:"ลูกค้ายังไม่ได้ผูก LINE จึงเพิ่มเป็นสมาชิกไม่ได้",client_already_linked:"ลูกค้าผูกกับสมาชิกแถวอื่นอยู่แล้ว ต้องตรวจก่อน",prior_rights_review:"LINE นี้เคยมีสิทธิ์อยู่แล้วแต่ไม่มีแถวสมาชิก ต้องตรวจก่อน",email_belongs_to_member:"อีเมลของลูกค้าเป็นของสมาชิกคนอื่นอยู่",
lower_level_unconfirmed:"ลูกค้ามีระดับที่สูงกว่าอยู่ ค้นหาใหม่แล้วตรวจอีกครั้ง",several_rights_rows:"มีสิทธิ์อีกแถวที่หมดหลังวันที่ใส่ ต้องตรวจก่อน",last_day_before_start:"วันหมดอายุอยู่ก่อนวันเริ่มสิทธิ์",last_day_before_joined:"วันหมดอายุอยู่ก่อนวันเป็นสมาชิก",
last_day_invalid:"วันหมดอายุไม่ถูกต้อง",joined_invalid:"ใส่วันที่เริ่มเป็นสมาชิกให้ถูกต้อง",reason_required:"ใส่เหตุผลที่แก้",level_invalid:"เลือกระดับก่อน",
member_changed_reload:"ข้อมูลเพิ่งถูกเปลี่ยน ค้นหาใหม่แล้วลองอีกครั้ง",member_not_found:"ไม่พบแถวนี้แล้ว ค้นหาใหม่อีกครั้ง",save_incomplete:"บันทึกไม่ครบ ค้นหาใหม่แล้วบันทึกค่าเดิมซ้ำอีกครั้ง",members_unavailable:"อ่านข้อมูลสมาชิกไม่ได้ ลองใหม่อีกครั้ง",history_unavailable:"ที่เก็บค่าเดิมใช้ไม่ได้ จึงยังไม่ให้แก้"};
const day=v=>v?new Date(v+"T12:00:00Z").toLocaleDateString("th-TH",{timeZone:"UTC",dateStyle:"long"}):"ไม่ระบุวัน";
const level=v=>LEVEL[v]||v||"ไม่มีระดับ";
function say(t,bad){const m=$("message");m.textContent=t;m.className=bad?"bad":"";m.hidden=!t}
function el(tag,t,cls){const n=document.createElement(tag);n.textContent=t;if(cls)n.className=cls;return n}
function lock(v){busy=v;for(const b of document.querySelectorAll("button"))b.disabled=v}
async function call(body){if(busy)return;lock(true);say("");try{
const r=await fetch(location.pathname,{method:"POST",headers:{"content-type":"application/json"},body:JSON.stringify(body)});
const d=await r.json().catch(()=>({}));if(!r.ok||!d.ok){say(ERRORS[d.error]||"ทำรายการไม่สำเร็จ ลองใหม่อีกครั้ง",true);return}return d}
catch{say("เชื่อมต่อไม่ได้ ตรวจผลด้วยการค้นหาใหม่ก่อนกดซ้ำ",true)}finally{lock(false)}}
// The rights row is what the customer sees; the Members row is only a copy.
const about=x=>x.kind==="client"?"ยังไม่เป็นสมาชิกในระบบ":x.right_level?level(x.right_level)+" · ถึง "+day(x.right_last_day)+(SOURCE[x.right_source]||""):level(x.level)+" · ถึง "+day(x.last_day);
const lowers=()=>current&&RANK.indexOf(field.level.value)<RANK.indexOf(current.top_level);
function draw(){const box=$("results");box.replaceChildren();if(!items.length){box.append(el("li","ไม่พบชื่อหรือรหัสนี้"));return}
for(const x of items){const li=document.createElement("li");li.append(el("h2",x.customer_name?x.customer_name+" ("+x.name+")":x.name),el("p",about(x)),el("p",[x.member_id,x.line&&"LINE "+x.line].filter(Boolean).join(" · "),"muted"));
if(x.kind==="member"&&!x.matches)li.append(el("p",x.right_level?"ตารางสมาชิกยังเป็นค่าเก่า: "+level(x.level)+" ถึง "+day(x.last_day)+" ลูกค้าเห็นค่าด้านบน":"ยังไม่มีสิทธิ์ในระบบ ลูกค้าจะไม่เห็นวันหมดอายุ",x.right_level?"muted":"warn"));
if(x.problem)li.append(el("p",ERRORS[x.problem]||"แก้ที่หน้านี้ไม่ได้","muted"));
else{const a=el("div","","actions"),b=el("button",x.kind==="client"?"เพิ่มเป็นสมาชิก":"แก้ไข");b.onclick=()=>open(x);a.append(b);li.append(a)}box.append(li)}}
function promise(){const low=lowers();$("lower").hidden=!low;$("lower").textContent=low?"ตอนนี้เป็น "+level(current.top_level)+" อยู่ ถ้าบันทึก สิทธิ์ "+level(current.top_level)+" จะหยุดทันที":"";$("confirm").textContent=field.last_day.value?"ตรวจแล้ว: "+level(field.level.value)+" ใช้ได้ถึง "+day(field.last_day.value):"ตรวจระดับและวันที่แล้ว"}
async function open(x){current=x;form.reset();$("who").textContent=x.customer_name||x.name;$("was").textContent="ตอนนี้: "+about(x);
field.level.value=[x.right_level,x.level,x.named_level].find(v=>LEVEL[v])||"standard";field.last_day.value=x.right_last_day||x.last_day||"";
const fresh=x.kind==="client";$("joinedRow").hidden=!fresh;field.joined.required=fresh;$("past").replaceChildren();promise();$("edit").hidden=false;$("edit").scrollIntoView({block:"start"});
if(fresh)return;const d=await call({action:"history",member_id:x.member_id});if(!d||current!==x||!d.rows.length)return;
$("past").append(el("h2","แก้ล่าสุด"));for(const h of d.rows)$("past").append(el("p",new Date(h.at).toLocaleString("th-TH",{timeZone:"Asia/Bangkok",dateStyle:"medium",timeStyle:"short"})+" · "+h.by+" · "+(h.before?level(h.before.level)+" ถึง "+day(h.before.last_day):"เพิ่มใหม่")+" → "+level(h.after.level)+" ถึง "+day(h.after.last_day)+" · "+h.reason+(h.done?"":" · บันทึกไม่ครบ"),"muted"))}
$("find").onsubmit=async e=>{e.preventDefault();$("edit").hidden=true;current=null;const d=await call({action:"search",query:$("query").value});if(d){items=d.items;draw()}};
field.level.onchange=field.last_day.oninput=()=>{field.checked.checked=false;promise()};
$("cancel").onclick=()=>{$("edit").hidden=true;current=null};
form.onsubmit=async e=>{e.preventDefault();if(!current)return;if(!field.checked.checked){say("กรุณายืนยันระดับและวันหมดอายุก่อนบันทึก",true);return}const x=current,d=await call({action:"save",kind:x.kind,id:x.id,seen:x.seen,level:field.level.value,last_day:field.last_day.value,lower:Boolean(lowers()&&field.checked.checked),reason:field.reason.value,...(x.kind==="client"?{joined:field.joined.value}:{})});
if(!d)return;items=items.map(i=>i===x?{...d.item,customer_name:x.customer_name||(x.kind==="client"?x.name:"")}:i);$("edit").hidden=true;current=null;draw();say(d.item.matches?"บันทึกแล้ว: "+level(d.item.level)+" ใช้ได้ถึง "+day(d.item.last_day):"บันทึกแล้วแต่สองตารางยังไม่ตรงกัน ตรวจอีกครั้ง",!d.item.matches)};
</script></body></html>`;
