// This is a new mode of the existing selection page, not a MY MMD Home version.
// Only the member's verified request API or the independent guest token opens data.
export function curatedPresentationPage(nonce,logo){
  return '<!doctype html><html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="robots" content="noindex,nofollow,noarchive"><meta name="referrer" content="no-referrer"><title>Curated Selection</title><style nonce="'+nonce+'">'+
  '*{box-sizing:border-box}body{margin:0;background:#f7f3eb;color:#261f1a;font:16px/1.55 system-ui,sans-serif}header{padding:16px 24px;background:#191715;color:#f5e7cf;display:flex;align-items:center;gap:18px}header img{width:105px;height:auto}header span{font-size:11px;letter-spacing:.12em}main{max-width:920px;margin:auto;padding:26px 18px 40px}h1{font-size:clamp(27px,5vw,42px);font-weight:500;line-height:1.25;margin:8px 0}h2{font-size:20px;font-weight:600}p{margin:8px 0}.muted{color:#6e6256;font-size:13px}.kicker{letter-spacing:.14em;font-size:11px;color:#856c40}.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:24px 0}.card{min-width:0;border:1px solid #ded3bf;border-radius:13px;overflow:hidden;background:#fffcf7}.portrait{width:100%;display:block;aspect-ratio:3/4;object-fit:contain;background:#e8e0d6}.card-body{padding:12px}.card h2{margin:0;font-size:19px;overflow-wrap:anywhere}.more{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:5px;margin-top:8px}.more img{width:100%;aspect-ratio:3/4;object-fit:contain;background:#e8e0d6}.choice{display:flex;align-items:center;gap:6px;margin-top:10px;font-size:14px}.choice input{width:20px;height:20px;flex-shrink:0;accent-color:#8a6739}button,textarea{font:inherit}button{min-height:44px;padding:10px 16px;border:1px solid #cbb897;border-radius:9px;background:#fffdf8;color:#3b3023;cursor:pointer}button.primary{background:#25201a;color:#f7ecd7;border-color:#25201a}button:disabled{opacity:.55;cursor:default}textarea{width:100%;min-height:80px;padding:12px;border:1px solid #cbb897;border-radius:9px;background:#fffdf8}section.actions{margin-top:18px;border-top:1px solid #ded3bf;padding-top:18px}section.actions button{width:100%;margin-top:10px}#share-url{overflow-wrap:anywhere;font-size:13px}#status{min-height:25px}a{color:#78542c}details summary{cursor:pointer;font-size:14px}.friend{padding:8px 0;border-top:1px solid #ded3bf} [hidden]{display:none!important} @media(min-width:750px){.grid{grid-template-columns:repeat(3,minmax(0,1fr))}}'+
  '</style></head><body><header><img src="'+logo+'" alt="MMD Privé"><span>CURATED SELECTION</span></header><main><p class="kicker">SELECTED FOR YOUR REQUEST</p><h1 id="heading">คัดไว้สำหรับคุณ</h1><p id="intro">เฉพาะโปรไฟล์ที่ได้รับการประเมินและอนุมัติสำหรับคำขอนี้</p><p class="muted" id="expires"></p><p id="status" role="status" aria-live="polite">กำลังตรวจสิทธิ์…</p><div id="models" class="grid"></div><section id="actions" class="actions" hidden><label for="note">ข้อความเพิ่มเติม (ถ้ามี)</label><textarea id="note" maxlength="1000"></textarea><button id="select" class="primary" type="button">ส่งตัวเลือก</button><div id="share-box" hidden><h2>แชร์ให้เพื่อน</h2><p class="muted">เลือกคนที่ต้องการแชร์ ระบบจะส่งเฉพาะโปรไฟล์ที่มีสิทธิ์ส่งต่อ ลิงก์เพื่อนหมดอายุภายใน 24 ชั่วโมง ไม่ใช่ลิงก์บัญชีของคุณ</p><button id="share" type="button">สร้างลิงก์แชร์</button><p id="share-url"></p></div><section id="feedback" hidden><h2>ความคิดเห็นจากเพื่อน</h2><div id="feedback-list"></div></section></section><p class="muted">การเลือกยังไม่ใช่การยืนยันงาน ราคา หรือการชำระเงิน โปรดเก็บรูปและข้อมูลไว้เพื่อการพิจารณางานนี้เท่านั้น</p></main><script nonce="'+nonce+'">('+mount.toString()+')();</script></body></html>';
}
function mount(){
  "use strict";
  const q=id=>document.getElementById(id),node=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e;};
  const url=new URL(location.href),mode=url.searchParams.get("curated"),fragment=new URLSearchParams(url.hash.slice(1));
  const reqPattern=/^req_[A-Za-z0-9_-]{12,80}$/,idPattern=/^[a-f0-9]{32}$/,tokenPattern=/^[A-Za-z0-9_-]{43}$/;
  let requestId="",presentationId="",guestToken="",data=null,busy=false,operation=null,operationSignature="";
  const selected=new Set(),shareSelected=new Set(),objects=new Set();
  const status=text=>{q("status").textContent=text;};
  try{
    if(mode==="member"){
      requestId=fragment.get("r")||url.searchParams.get("r")||"";
      if(!reqPattern.test(requestId))throw Error("invalid");
      url.searchParams.set("r",requestId);
    }else if(mode==="guest"){
      presentationId=fragment.get("p")||url.searchParams.get("p")||"";
      if(!idPattern.test(presentationId))throw Error("invalid");
      guestToken=fragment.get("g")||sessionStorage.getItem("mmd-curated-guest:"+presentationId)||"";
      if(!tokenPattern.test(guestToken))throw Error("invalid");
      sessionStorage.setItem("mmd-curated-guest:"+presentationId,guestToken);
      url.searchParams.set("p",presentationId);
    }else throw Error("invalid");
    url.hash="";url.searchParams.delete("g");url.searchParams.delete("t");history.replaceState(null,"",url.pathname+url.search);
  }catch{
    history.replaceState(null,"",location.pathname+"?curated="+(mode==="guest"?"guest":"member"));
    status("กรุณาเปิดลิงก์ฉบับเต็มที่ได้รับ");return;
  }
  const memberApi="/member/api/liff/customer-requests";
  const guestApi="/v1/partner/model-selections/curated/"+presentationId+"/";
  async function api(op,extra={},photoId=null){
    let res;
    if(mode==="member")res=await fetch(memberApi,{method:"POST",credentials:"same-origin",cache:"no-store",headers:{"content-type":"application/json"},body:JSON.stringify({action:"curated_presentation",operation:op,request_id:requestId,...extra,...(photoId?{photo_id:photoId}:{})})});
    else res=await fetch(guestApi+op+(photoId?"/"+encodeURIComponent(photoId):""),{method:op==="feedback"?"POST":"GET",credentials:"omit",cache:"no-store",headers:{authorization:"Bearer "+guestToken,...(op==="feedback"?{"content-type":"application/json"}:{})},...(op==="feedback"?{body:JSON.stringify(extra)}:{})});
    if(!res.ok){const body=await res.json().catch(()=>null);throw Object.assign(Error(typeof body?.error==="string"?body.error:body?.error?.code||"request_failed"),{status:res.status});}
    if(photoId){if((res.headers.get("content-type")||"").split(";")[0]!=="image/webp")throw Error("invalid_media");return res.blob();}
    const payload=await res.json();if(!payload.ok)throw Error("request_failed");return payload;
  }
  async function imageFor(photo,alt){
    const img=node("img");img.className="portrait";img.alt=alt;img.loading="lazy";img.draggable=false;
    try{const blob=await api("media",{},photo.id),object=URL.createObjectURL(blob);objects.add(object);img.src=object;}
    catch(error){img.alt="เปิดรูปไม่ได้";}
    return img;
  }
  function clearPhotos(){for(const object of objects)URL.revokeObjectURL(object);objects.clear();q("models").replaceChildren();}
  function checkbox(label,set,id,checked){
    const l=node("label"),c=node("input");l.className="choice";c.type="checkbox";c.checked=checked;if(checked)set.add(id);
    c.addEventListener("change",()=>{if(c.checked)set.add(id);else set.delete(id);});
    l.append(c,document.createTextNode(" "+label));return l;
  }
  async function render(){
    clearPhotos();selected.clear();shareSelected.clear();
    const initial=mode==="member"?data.selection:data.feedback;
    for(const m of data.models){
      const card=node("article");card.className="card";
      if(m.photos[0])card.append(await imageFor(m.photos[0],m.name));
      const body=node("div");body.className="card-body";
      body.append(node("h2",m.name),node("p",[m.age?m.age+" ปี":"",m.height?m.height+" ซม.":"",m.weight?m.weight+" กก.":""].filter(Boolean).join(" · ")));
      if(m.photos.length>1){
        const details=node("details"),more=node("div");more.className="more";details.append(node("summary","ดูรูปเพิ่มเติม"),more);
        let loaded=false;details.addEventListener("toggle",async()=>{if(details.open&&!loaded){loaded=true;for(const photo of m.photos.slice(1))more.append(await imageFor(photo,m.name));}});
        body.append(details);
      }
      body.append(checkbox("สนใจคนนี้",selected,m.id,initial?.modelIds?.includes(m.id)===true));
      if(mode==="member"&&m.guestShare)body.append(checkbox("เลือกสำหรับแชร์",shareSelected,m.id,false));
      card.append(body);q("models").append(card);
    }
    q("expires").textContent="เปิดดูได้ถึง "+new Date(data.expiresAt).toLocaleString("th-TH",{timeZone:"Asia/Bangkok"})+" น. (เวลาไทย)";
    q("note").value=initial?.note||"";
    q("actions").hidden=false;q("share-box").hidden=mode!=="member"||!data.canShare;
    q("feedback").hidden=mode!=="member"||!data.friendFeedback?.length;
    q("feedback-list").replaceChildren();
    if(mode==="member")for(const item of data.friendFeedback||[]){
      const names=item.modelIds.map(id=>data.models.find(m=>m.id===id)?.name).filter(Boolean);
      const p=node("p",names.join(", ")+" · "+item.note);p.className="friend";q("feedback-list").append(p);
    }
    if(mode==="guest"&&data.feedback){q("select").disabled=true;q("note").disabled=true;status("ส่งความคิดเห็นแล้ว");}
    else{q("select").disabled=false;status(initial?"บันทึกตัวเลือกไว้แล้ว":"เลือกคนที่สนใจได้เลย");}
  }
  async function refresh(){
    data=await api("view");if(!Array.isArray(data.models)||!data.models.length)throw Error("no_models");
    await render();
  }
  q("heading").textContent=mode==="guest"?"ช่วยเพื่อนเลือก":"คัดไว้สำหรับคุณ";
  q("select").textContent=mode==="guest"?"ส่งความคิดเห็นให้เพื่อน":"บันทึกตัวเลือกของฉัน";
  q("select").onclick=async()=>{
    if(busy||!selected.size){if(!busy)status("เลือกอย่างน้อย 1 คนก่อน");return;}
    busy=true;q("select").disabled=true;
    const ids=[...selected].sort(),note=q("note").value;
    try{
      if(mode==="member"){
        const sig=JSON.stringify({ids,note});
        if(!operation||operationSignature!==sig){operation=crypto.randomUUID();operationSignature=sig;}
        await api("select",{model_ids:ids,note,revision:data.revision,operation_id:operation});operation=null;
      }else await api("feedback",{model_ids:ids,note});
      await refresh();status(mode==="member"?"บันทึกตัวเลือกกลับเข้าคำขอของคุณแล้ว":"ส่งความคิดเห็นให้เพื่อนแล้ว");
    }catch(error){status(error.status===409?"ข้อมูลมีการอัปเดต กรุณาเปิดใหม่ก่อนส่งตัวเลือก":"ยังบันทึกไม่ได้ กรุณาลองใหม่");q("select").disabled=false;}
    finally{busy=false;}
  };
  q("share").onclick=async()=>{
    if(mode!=="member"||busy)return;
    if(!shareSelected.size){status("เลือกรูปที่อนุญาตให้แชร์ก่อน");return;}
    busy=true;q("share").disabled=true;
    try{
      const result=await api("share",{model_ids:[...shareSelected]});
      const link=new URL(result.url);
      if(link.origin!=="https://mmdbkk.com"||link.pathname!=="/partner/models"||link.searchParams.get("curated")!=="guest"||!link.hash)throw Error("invalid_link");
      const out=q("share-url");out.replaceChildren();const a=node("a","เปิดลิงก์สำหรับเพื่อน");a.href=link.href;a.rel="noreferrer";out.append(a);
      const copy=node("button","คัดลอกลิงก์");copy.type="button";copy.onclick=async()=>{try{await navigator.clipboard.writeText(link.href);status("คัดลอกลิงก์แล้ว");}catch{out.append(node("p",link.href));}};out.append(copy);
      if(navigator.share){const share=node("button","แชร์ผ่าน LINE / แอปอื่น");share.type="button";share.onclick=()=>navigator.share({title:"Curated Selection",url:link.href}).catch(()=>{});out.append(share);}
      const fresh=await api("view");data.revision=fresh.revision;status("สร้างลิงก์สำหรับเพื่อนแล้ว");
    }catch(error){status("สร้างลิงก์ไม่ได้ กรุณาตรวจสิทธิ์แชร์อีกครั้ง");}finally{busy=false;q("share").disabled=false;}
  };
  addEventListener("pagehide",clearPhotos,{once:true});
  refresh().catch(error=>{q("actions").hidden=true;clearPhotos();status(error.status===401?"กรุณาเปิดจากบัญชี MY MMD ที่ยืนยันผ่าน LINE แล้ว":error.status===410?"ลิงก์นี้หมดอายุหรือปิดแล้ว":"ยังเปิด Presentation ไม่ได้ กรุณาตรวจสิทธิ์อีกครั้ง");});
}
