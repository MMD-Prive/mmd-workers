export function renderTmibCommentsPage(nonce) {
  return `<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>ความเห็น TMIB | MMD Internal</title><style nonce="${nonce}">
:root{font-family:'LINE Seed Sans TH','Noto Sans Thai',system-ui,sans-serif;color:#272525;background:#efeeed;font-size:17px;line-height:1.6}*{box-sizing:border-box}[hidden]{display:none!important}
body{margin:0}main{max-width:860px;margin:auto;padding:20px 16px 64px}h1{font-size:26px;line-height:1.35;margin:0 0 4px}p{margin:0}a{color:inherit;text-underline-offset:3px}
#status{min-height:28px;margin:12px 0}details{background:#fff;border-radius:6px;margin:0 0 12px}summary{display:flex;justify-content:space-between;gap:12px;align-items:center;min-height:56px;padding:12px 16px;cursor:pointer;list-style:none;font-weight:700}summary::-webkit-details-marker{display:none}summary span{font-weight:400}
ul{list-style:none;margin:0;padding:0 16px}li{border-top:1px solid #dcd9d7;padding:16px 0;display:grid;gap:10px}li p{white-space:pre-line;overflow-wrap:anywhere}li small{font-size:15px;color:#5d5957}
li.on p{border-left:4px solid #8c0f1f;padding-left:12px}button{font:inherit;font-weight:700;min-height:48px;padding:8px 18px;border:2px solid #272525;border-radius:6px;background:#fff;color:#272525;cursor:pointer;justify-self:start}li:not(.on) button{background:#272525;color:#fff}button:disabled{opacity:.45;cursor:default}:focus-visible{outline:3px solid #8c0f1f;outline-offset:2px}
</style></head><body><main><p><a href="/internal/admin/console">กลับ Console</a></p><h1>ความเห็นจากผู้อ่าน TMIB</h1><p>เลือกโชว์ได้ตอนละ 3 ข้อความ ข้อความที่ไม่ได้เลือกจะเห็นเฉพาะหน้านี้</p><p id="status" role="status">กำลังโหลด</p><div id="list"></div></main><script nonce="${nonce}">
(()=>{
const url='/internal/admin/tmib-comments/data',status=document.getElementById('status'),list=document.getElementById('list');
const why={LOGIN_REQUIRED:'หมดเวลาเข้าสู่ระบบ โหลดหน้านี้ใหม่เพื่อเข้าสู่ระบบอีกครั้ง',SHOWN_LIMIT:'ตอนนี้โชว์ครบ 3 ข้อความแล้ว เอาข้อความเดิมออกก่อน',CHANGED:'ผู้อ่านเพิ่งแก้ข้อความนี้ อ่านฉบับใหม่ก่อนเลือกโชว์',NOT_FOUND:'ไม่พบข้อความนี้แล้ว'};
const el=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
async function call(options){const r=await fetch(url,{cache:'no-store',...options});const j=await r.json().catch(()=>({}));if(!j.ok)throw Error(why[j.error]||'เชื่อมต่อไม่สำเร็จ ลองอีกครั้ง');return j}
function draw(data){
  const open=new Set([...list.querySelectorAll('details[open]')].map(d=>d.dataset.ep)),first=!list.children.length;
  list.replaceChildren(...data.episodes.map(({episode,comments})=>{
    const shown=comments.filter(c=>c.show).length,d=el('details'),s=el('summary',episode.toUpperCase()),ul=el('ul');
    d.dataset.ep=episode;d.open=first||open.has(episode);s.append(el('span','โชว์ '+shown+' จาก '+data.limit+'　ทั้งหมด '+comments.length));
    ul.append(...comments.map(c=>{
      const li=el('li'),b=el('button',c.show?'เอาออกจากหน้าเว็บ':'โชว์บนหน้าเว็บ');li.className=c.show?'on':'';
      const when=new Date(c.at).toLocaleString('th-TH',{timeZone:'Asia/Bangkok',dateStyle:'medium',timeStyle:'short'});
      b.disabled=!c.show&&shown>=data.limit;b.setAttribute('aria-label',b.textContent+' ข้อความของ '+c.name);
      b.onclick=async()=>{list.querySelectorAll('button').forEach(x=>{x.disabled=true});status.textContent='กำลังบันทึก';let note;
        try{await call({method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({episode,id:c.id,show:!c.show,name:c.name,text:c.text})});note=c.show?'เอาออกจากหน้าเว็บแล้ว':'โชว์บนหน้าเว็บแล้ว'}catch(e){note=e.message}
        await load(note)};
      li.append(el('p',c.text),el('small',c.name+'　'+when),b);return li}));
    d.append(s,ul);return d}));
}
async function load(note){try{const data=await call();draw(data);status.textContent=note||(data.episodes.length?'':'ยังไม่มีข้อความจากผู้อ่าน')}catch(e){status.textContent=note&&note!==e.message?note+' '+e.message:e.message;list.querySelectorAll('button').forEach(x=>{x.disabled=false})}}
load();
})();
</script></body></html>`;
}
