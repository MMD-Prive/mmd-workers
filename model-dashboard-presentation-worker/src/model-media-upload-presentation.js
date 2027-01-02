export const MODEL_MEDIA_UPLOAD_CSS = `
#mmd-media-upload-v1{margin:16px auto;padding:18px;width:min(calc(100% - 24px),760px);border:1px solid rgba(224,197,132,.34);border-radius:20px;background:#151515;color:#f7f2e8;font-family:system-ui,-apple-system,sans-serif}
#mmd-media-upload-v1 *{box-sizing:border-box}#mmd-media-upload-v1 h2{margin:0 0 6px;font-size:20px;color:#fff}#mmd-media-upload-v1 p{margin:6px 0;color:#cfc8ba;line-height:1.5;font-size:14px}
#mmd-media-upload-v1 .mmu-note{padding:10px 12px;border-radius:12px;background:#222;color:#e4d7b7}#mmd-media-upload-v1 input{display:block;width:100%;margin:14px 0;padding:12px;border:1px dashed #8c7a55;border-radius:12px;background:#0d0d0d;color:#fff}
#mmd-media-upload-v1 button{min-height:44px;padding:10px 15px;border:1px solid #c9aa69;border-radius:12px;background:#d9bd80;color:#17130b;font:inherit;font-weight:750}#mmd-media-upload-v1 button:disabled{opacity:.48}
#mmd-media-upload-v1 ul{list-style:none;padding:0;margin:14px 0 0;display:grid;gap:9px}#mmd-media-upload-v1 li{padding:11px;border:1px solid #38342c;border-radius:12px;background:#0f0f0f}#mmd-media-upload-v1 .mmu-row{display:flex;align-items:center;justify-content:space-between;gap:10px}#mmd-media-upload-v1 .mmu-name{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:13px}#mmd-media-upload-v1 .mmu-preview{display:block;width:88px;height:88px;margin-top:10px;border-radius:10px;object-fit:cover;background:#080808}#mmd-media-upload-v1 progress{width:100%;height:8px;margin-top:8px;accent-color:#d9bd80}#mmd-media-upload-v1 .mmu-error{color:#ffb9ae}#mmd-media-upload-v1 .mmu-ok{color:#bde7bd}#mmd-media-upload-v1 .mmu-private{margin-top:24px;padding-top:20px;border-top:1px solid #38342c}#mmd-media-upload-v1 .mmu-consent{display:flex;gap:9px;align-items:flex-start;font-size:13px;color:#eee}#mmd-media-upload-v1 .mmu-consent input{width:auto;margin:3px 0}
@media(max-width:540px){#mmd-media-upload-v1{margin:10px 12px;width:auto;padding:15px}#mmd-media-upload-v1 .mmu-row{align-items:flex-start;flex-direction:column}#mmd-media-upload-v1 button{width:100%}}
`;

export const MODEL_MEDIA_UPLOAD_JS = `(async () => {
  'use strict';
  if (!/\\/photos\\/?$/.test(location.pathname) || document.getElementById('mmd-media-upload-v1')) return;
  const MAX_BYTES=25*1024*1024,MAX_PHOTOS=8,MAX_CLIPS=1,DRAFT='mmd:model-media-upload:v1';
  const imageTypes=new Set(['image/jpeg','image/png','image/webp','image/heic','image/heif']);
  const clipTypes=new Set(['video/mp4','video/quicktime','video/webm']);
  const root=document.createElement('section');root.id='mmd-media-upload-v1';root.setAttribute('aria-label','ส่งรูปและคลิปให้ MMD ตรวจ');
  const target=document.querySelector('#screen-photos')||document.querySelector('main')||document.body;
  target.append(root);
  root.setAttribute('role','status');
  root.textContent='กำลังตรวจสอบสิทธิ์จัดการรูป';
  let initial;
  try {
    const res=await fetch('/v1/model/media',{credentials:'include',cache:'no-store'});
    if(!res.ok)throw new Error();
    initial=await res.json();
    if(!initial.ok||!Array.isArray(initial.lanes)||!Array.isArray(initial.media))throw new Error();
  } catch {root.textContent='ตรวจสอบสิทธิ์ไม่ได้ กรุณาโหลดหน้าใหม่';return}
  const showPublic=initial.lanes.includes('public_model'),showPrivate=initial.lanes.includes('private_model');
  const preview=initial.device_preview===true && !initial.lanes.length && !initial.media.length;
  if(!preview&&!showPublic&&!showPrivate){root.textContent='ยังไม่เปิดให้จัดการรูป กรุณาติดต่อทีมงาน';return}
  root.removeAttribute('role');
  root.innerHTML=(showPublic?'<h2>ส่งรูปและคลิป Public ให้ MMD ตรวจ</h2><p>Public: รูปสูงสุด 8 รูป · คลิปสูงสุด 1 คลิป · ไฟล์ละไม่เกิน 25 MB</p><p class="mmu-note">แนะนำภาพไลฟ์สไตล์ที่เป็นตัวเอง เห็นใบหน้าชัด ยิ้มสดใสหรือดูเท่ และมีภาพเล่นกีฬาได้ ควรให้ผู้อื่นช่วยถ่าย เลี่ยงภาพสตูดิโอ แว่นดำ หมวก เซลฟี่ที่บังหน้า แต่งหน้าจัด และรูปคู่ คำแนะนำนี้ไม่ใช่การคัดออกอัตโนมัติ</p><p class="mmu-note">ไฟล์ชุดนี้เป็น Public candidate และจะยังไม่แสดงต่อสาธารณะจนกว่า Studio จะอนุมัติ คลิปไม่บังคับ ส่งรูปก่อนได้</p><input id="mmu-files" type="file" multiple accept="image/jpeg,image/png,image/webp,image/heic,image/heif,video/mp4,video/quicktime,video/webm"><button id="mmu-upload" type="button" disabled>ส่ง Public media</button><p id="mmu-state" role="status" aria-live="polite"></p><ul id="mmu-list"></ul>':'')+
    (showPrivate?'<section class="mmu-private"><h2>ส่ง Private media สำหรับ SIGIL</h2><p>Private: รูปสูงสุด 2 รูป · คลิปสูงสุด 1 คลิป · ไฟล์ละไม่เกิน 25 MB</p><p class="mmu-note">เก็บไฟล์ในพื้นที่จำกัดสิทธิ์เพื่อให้เปอร์ตรวจสอบ ไม่บังคับส่งคลิป</p><label class="mmu-consent"><input id="mmu-private-consent" type="checkbox"><span>ยินยอมให้ MMD เก็บและตรวจไฟล์นี้เพื่อใช้ในพื้นที่ Private SIGIL ตามสิทธิ์ที่กำหนด</span></label><input id="mmu-private-files" type="file" multiple accept="image/jpeg,image/png,image/webp,video/mp4"><button id="mmu-private-upload" type="button" disabled>ส่ง Private media</button><p id="mmu-private-state" role="status" aria-live="polite"></p><ul id="mmu-private-list"></ul></section>':'');
  const input=root.querySelector('#mmu-files'),button=root.querySelector('#mmu-upload'),state=root.querySelector('#mmu-state'),list=root.querySelector('#mmu-list'),privateInput=root.querySelector('#mmu-private-files'),privateButton=root.querySelector('#mmu-private-upload'),privateState=root.querySelector('#mmu-private-state'),privateList=root.querySelector('#mmu-private-list'),privateConsent=root.querySelector('#mmu-private-consent');let queue=[],privateQueue=[],current=initial.media;
  const say=(text,error=false)=>{if(!state)return;state.textContent=text;state.className=error?'mmu-error':''};
  const normalizedMime=file=>{let type=String(file?.type||'').trim().toLowerCase();if(type==='image/jpg')type='image/jpeg';if(imageTypes.has(type)||clipTypes.has(type))return type;const name=String(file?.name||'').toLowerCase(),ext=(name.match(/\.([a-z0-9]+)$/)||[])[1]||'';return({jpg:'image/jpeg',jpeg:'image/jpeg',png:'image/png',webp:'image/webp',heic:'image/heic',heif:'image/heif',mp4:'video/mp4',mov:'video/quicktime',webm:'video/webm'})[ext]||type};
  const kind=file=>{const type=normalizedMime(file);return imageTypes.has(type)?'photo':clipTypes.has(type)?'clip':''};
  const mediaKind=item=>item.media_type==='intro_video'?'clip':'photo';
  const retained=item=>!['rejected','deleted','archived'].includes(String(item.review_status||'').toLowerCase());
  function saveDraft(){try{sessionStorage.setItem(DRAFT,JSON.stringify(queue.filter(x=>x.mediaId).map(x=>({media_id:x.mediaId,name:x.file.name,status:x.status}))))}catch{}}
  function loadDraft(){try{return JSON.parse(sessionStorage.getItem(DRAFT)||'[]')}catch{return[]}}
  function row(item,target=list,retryAction=uploadOne){const li=document.createElement('li');li.innerHTML='<div class="mmu-row"><span class="mmu-name"></span><button type="button" hidden>ลองอีกครั้ง</button></div><progress max="100" value="0"></progress><p></p>';li.querySelector('.mmu-name').textContent=item.file.name;const preview=document.createElement(item.type==='clip'?'video':'img');preview.className='mmu-preview';preview.src=URL.createObjectURL(item.file);if(item.type==='clip'){preview.muted=true;preview.playsInline=true;preview.controls=true}else preview.alt='ตัวอย่างไฟล์ที่เลือก';li.append(preview);item.node=li;item.progress=li.querySelector('progress');item.message=li.querySelector('p');const retry=li.querySelector('button');retry.onclick=()=>retryAction(item);item.retry=retry;target.append(li);return item}
  function counts(extra=[]){const all=current.filter(item=>item.self_managed&&retained(item)).map(mediaKind).concat(extra.map(x=>kind(x.file)));return{photos:all.filter(x=>x==='photo').length,clips:all.filter(x=>x==='clip').length}}
  function privateCounts(extra=[]){const all=current.filter(item=>!item.self_managed&&retained(item)&&['private_gallery','flash_preview'].includes(item.media_type)).map(item=>item.file_type==='video/mp4'?'clip':'photo').concat(extra.map(x=>kind(x.file)));return{photos:all.filter(x=>x==='photo').length,clips:all.filter(x=>x==='clip').length}}
  async function readBack(){const response=await fetch('/v1/model/media',{credentials:'include',cache:'no-store',headers:{accept:'application/json'}}),data=await response.json().catch(()=>null);if(!response.ok||!data?.ok||!Array.isArray(data.media))throw new Error('อ่านรายการที่ส่งแล้วไม่สำเร็จ');current=data.media;const pending=current.filter(x=>x.review_status==='pending_review').length;say('อ่านรายการล่าสุดแล้ว'+(pending?' · รอตรวจ '+pending+' ไฟล์':''));return data.media}
  function validate(files){const seen=new Set(),accepted=[];for(const file of files){const type=kind(file);if(!type)throw new Error('รองรับเฉพาะ JPG, PNG, WebP, HEIC, MP4, MOV และ WebM');if(file.size<1||file.size>MAX_BYTES)throw new Error('ไฟล์ '+file.name+' ต้องมีขนาดไม่เกิน 25 MB');const key=[file.name,file.size,file.lastModified].join(':');if(seen.has(key))continue;seen.add(key);accepted.push({file,type,contentType:normalizedMime(file)})}const total=counts(accepted);if(total.photos>MAX_PHOTOS)throw new Error('เลือกรูปได้สูงสุด 8 รูป รวมรายการที่ส่งไว้แล้ว');if(total.clips>MAX_CLIPS)throw new Error('เลือกคลิปได้สูงสุด 1 คลิป รวมรายการที่ส่งไว้แล้ว');return accepted}
  function validatePrivate(files){const seen=new Set(),accepted=[];for(const file of files){const type=kind(file);const contentType=normalizedMime(file);if(!type||!['image/jpeg','image/png','image/webp','video/mp4'].includes(contentType))throw new Error('Private รองรับ JPG, PNG, WebP และ MP4');if(file.size<1||file.size>MAX_BYTES)throw new Error('ไฟล์ '+file.name+' ต้องมีขนาดไม่เกิน 25 MB');const key=[file.name,file.size,file.lastModified].join(':');if(seen.has(key))continue;seen.add(key);accepted.push({file,type,contentType})}const total=privateCounts(accepted);if(total.photos>2)throw new Error('Private เลือกรูปได้สูงสุด 2 รูป รวมรายการที่ส่งไว้แล้ว');if(total.clips>1)throw new Error('Private เลือกคลิปได้สูงสุด 1 คลิป รวมรายการที่ส่งไว้แล้ว');return accepted}
  if(preview){
    root.innerHTML='<strong style="color:#e5c68c">Per — TEST ONLY</strong><p>ดูตัวอย่างบนเครื่องนี้เท่านั้น ไม่ส่งไฟล์ให้ทีมงานหรือลูกค้า</p>';
    for(const [label,limit,types,check] of [
      ['Public',8,[...imageTypes,...clipTypes],validate],
      ['Private',2,['image/jpeg','image/png','image/webp','video/mp4'],validatePrivate]
    ]){
      const panel=document.createElement('section');
      panel.innerHTML='<h2>'+label+'</h2><p>สูงสุด '+limit+' รูป · 1 คลิป · ไฟล์ละ 25 MB</p>'+
        '<input type="file" multiple aria-label="เลือกไฟล์ '+label+'"><p role="status"></p><div></div>'+
        '<button type="button" hidden>ล้างตัวอย่าง '+label+'</button>';
      if(label==='Private')panel.style.marginTop='32px';
      root.append(panel);
      const picker=panel.querySelector('input'),status=panel.querySelector('[role=status]');
      const gallery=panel.querySelector('div'),clear=panel.querySelector('button');
      picker.accept=types.join(',');
      const urls=[];
      let selected=[];
      picker.insertAdjacentHTML('beforebegin','<p>เลือกรูปก่อน แล้วเพิ่มคลิป'+(label==='Private'?' MP4 ':'')+'ได้ เลือกใหม่จะแทนที่เฉพาะรูปหรือคลิปที่เลือก</p>');
      function reset(){
        selected=[];
        gallery.replaceChildren();
        for(const url of urls.splice(0)) URL.revokeObjectURL(url);
        picker.value='';status.textContent='';clear.hidden=true;
      }
      picker.onchange=()=>{
        const files=Array.from(picker.files);
        if(!files.length)return;
        picker.value='';
        let items;
        try{
          items=check(files);
          const incoming=new Set(items.map(item=>item.type));
          items=selected.filter(item=>!incoming.has(item.type)).concat(items);
          items.sort((a,b)=>Number(a.type==='clip')-Number(b.type==='clip'));
        }catch(e){
          status.textContent=e.message;
          return;
        }
        reset();
        selected=items;
        try{
          for(const item of items){
            const el=document.createElement(item.type==='clip'?'video':'img');
            if(item.type==='clip')el.controls=true;
            else el.alt=label+' · ตัวอย่าง';
            el.style.cssText='width:100%;max-height:260px;object-fit:contain';
            const url=URL.createObjectURL(item.file);
            urls.push(url);el.src=url;gallery.append(el);
          }
          clear.hidden=!urls.length;
          const clips=items.filter(item=>item.type==='clip').length;
          const detail=(items.length-clips)+' รูป · '+clips+' คลิป · ';
          if(urls.length)status.textContent='ตัวอย่าง '+urls.length+' ไฟล์ · '+detail+'ยังไม่ได้อัปโหลด';
        }catch(e){reset();status.textContent=e.message}
      };
      clear.onclick=()=>{
        if(selected.length && window.confirm('ล้างตัวอย่าง '+label+' ทั้ง '+selected.length+' ไฟล์บนเครื่องนี้หรือไม่?'))reset();
      };
      window.addEventListener('pagehide',reset);
    }
    return;
  }
  function putWithProgress(item,url){return new Promise((resolve,reject)=>{const xhr=new XMLHttpRequest();xhr.open('PUT',url);xhr.withCredentials=true;xhr.setRequestHeader('content-type',item.contentType||normalizedMime(item.file));xhr.upload.onprogress=e=>{if(e.lengthComputable)item.progress.value=Math.round(e.loaded/e.total*100)};xhr.onload=()=>{let data=null;try{data=JSON.parse(xhr.responseText)}catch{}if(xhr.status>=200&&xhr.status<300&&data?.ok)resolve(data);else reject(new Error(data?.error||'ส่งไฟล์ไม่สำเร็จ'))};xhr.onerror=()=>reject(new Error('เครือข่ายขัดข้อง กรุณาลองอีกครั้ง'));xhr.send(item.file)})}
  async function uploadOne(item){if(item.busy||item.status==='done')return;item.busy=true;item.retry.hidden=true;item.message.className='';item.message.textContent='กำลังขอสิทธิ์ส่งไฟล์…';try{if(!item.plan||Date.parse(item.plan.expires_at)<=Date.now()+5000){const response=await fetch('/v1/model/media/upload-url',{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({media_type:item.type==='clip'?'intro_video':'public_gallery',file_name:item.file.name,content_type:item.contentType||normalizedMime(item.file),file_size_bytes:item.file.size})});const plan=await response.json().catch(()=>null);if(!response.ok||!plan?.ok)throw new Error(plan?.error||'ขอสิทธิ์ส่งไฟล์ไม่สำเร็จ');item.plan=plan}item.message.textContent='กำลังส่งไฟล์…';const result=await putWithProgress(item,item.plan.upload_url);item.mediaId=result.media?.media_id||item.plan.media_id;item.status='done';item.progress.value=100;item.message.className='mmu-ok';item.message.textContent='ส่งแล้ว · รอ Studio ตรวจ';saveDraft();await readBack()}catch(error){item.status='error';item.message.className='mmu-error';item.message.textContent='ยังส่งไม่ได้: '+(error.message||'unknown_error');item.retry.hidden=false}finally{item.busy=false}}
  async function uploadPrivate(item){if(item.busy||item.status==='done')return;item.busy=true;item.retry.hidden=true;item.message.className='';item.message.textContent='กำลังขอสิทธิ์ส่ง Private media…';try{if(!privateConsent.checked)throw new Error('กรุณายืนยัน consent สำหรับ Private media');if(!item.uploadRef)item.uploadRef='media_'+crypto.randomUUID().replace(/-/g,'');if(!item.plan||(!item.plan.upload_complete&&Date.parse(item.plan.expires_at)<=Date.now()+5000)){const response=await fetch('/v1/model/media/private-upload-plan',{method:'POST',credentials:'include',headers:{'content-type':'application/json'},body:JSON.stringify({upload_ref:item.uploadRef,purpose:'sigil_private_profile',consent_version:'mmd-private-media-v1-20260927',file_name:item.file.name,content_type:item.contentType||normalizedMime(item.file),file_size_bytes:item.file.size})});const plan=await response.json().catch(()=>null);if(!response.ok||!plan?.ok)throw new Error(plan?.error||'ขอสิทธิ์ส่ง Private media ไม่สำเร็จ');item.plan=plan}if(!item.plan.upload_complete){item.message.textContent='กำลังส่งเข้า private storage…';const response=await fetch(item.plan.upload_endpoint,{method:'POST',credentials:'include',headers:{'content-type':item.contentType||normalizedMime(item.file)},body:item.file}),result=await response.json().catch(()=>null);if(!response.ok||!result?.ok)throw new Error(result?.error||'ส่ง Private media ไม่สำเร็จ')}item.status='done';item.progress.value=100;item.message.className='mmu-ok';item.message.textContent='ส่งแล้ว · รอ Per ตรวจ';await readBack()}catch(error){item.status='error';item.message.className='mmu-error';item.message.textContent='ยังส่งไม่ได้: '+(error.message||'unknown_error');item.retry.hidden=false}finally{item.busy=false}}
  input?.addEventListener('change',()=>{try{queue=validate([...input.files]).map(x=>row({...x,status:'ready',mediaId:''}));button.disabled=!queue.length;say(queue.length?'พร้อมส่ง '+queue.length+' ไฟล์':'')}catch(error){input.value='';queue=[];button.disabled=true;say(error.message,true)}});
  button?.addEventListener('click',async()=>{button.disabled=true;for(const item of queue)await uploadOne(item);button.disabled=!queue.some(x=>x.status==='error')});
  privateInput?.addEventListener('change',()=>{try{privateQueue=validatePrivate([...privateInput.files]).map(x=>row({...x,status:'ready'},privateList,uploadPrivate));privateButton.disabled=!privateQueue.length||!privateConsent.checked;privateState.textContent=privateQueue.length?'พร้อมส่ง Private '+privateQueue.length+' ไฟล์':'';privateState.className=''}catch(error){privateInput.value='';privateQueue=[];privateButton.disabled=true;privateState.textContent=error.message;privateState.className='mmu-error'}});
  privateConsent?.addEventListener('change',()=>{privateButton.disabled=!privateQueue.length||!privateConsent.checked});
  privateButton?.addEventListener('click',async()=>{privateButton.disabled=true;for(const item of privateQueue)await uploadPrivate(item);privateButton.disabled=!privateQueue.some(x=>x.status==='error')});
  if(showPublic && loadDraft().some(x=>current.some(m=>m.media_id===x.mediaId)))say('ตรวจสอบรายการที่ส่งไว้แล้ว');
})();
(() => {
  'use strict';
  if (!/\\/(photos|profile)\\/?$/.test(location.pathname) || document.getElementById('mmd-card-status')) return;
  const status=document.createElement('p');status.id='mmd-card-status';status.setAttribute('role','status');status.setAttribute('aria-live','polite');status.hidden=true;
  status.style.cssText='margin:16px auto;padding:14px 18px;max-width:736px;border:1px solid #514737;border-radius:14px;color:#eadcc3;background:#181715;font:14px/1.6 system-ui,sans-serif';
  (document.querySelector('main')||document.body).prepend(status);
  const labels={queued:'เลือกรูปหลักแล้ว กำลังเตรียมสร้างการ์ด',preparing:'กำลังเตรียมการ์ดของคุณ',generating:'กำลังสร้างภาพการ์ด ออกจากหน้านี้ได้',rendering:'กำลังจัดชื่อและข้อมูลบนการ์ด',awaiting_owner_review:'สร้างการ์ดแล้ว รอ MMD ตรวจภาพและข้อมูล',waiting_profile:'บันทึกรูปหลักแล้ว การ์ดรอข้อมูลโปรไฟล์จาก MMD',waiting_configuration:'บันทึกรูปหลักแล้ว การ์ดรอ MMD ดำเนินการ',source_changed:'รูปหลักหรือข้อมูลเปลี่ยนแล้ว MMD จะตรวจการ์ดอีกครั้ง',needs_review:'บันทึกรูปหลักแล้ว MMD จะตรวจงานสร้างการ์ด',paused:'บันทึกรูปหลักแล้ว งานสร้างการ์ดพักไว้ชั่วคราว'};
  let count=0,timer;
  async function refresh(){try{const response=await fetch('/v1/model/media/card-status',{credentials:'include',cache:'no-store'});if(response.status===401||response.status===403)return;const data=await response.json();if(data.ok&&data.enabled){status.hidden=false;status.textContent=data.job?labels[data.job.state]||'MMD กำลังตรวจสถานะการ์ด':'เลือกและบันทึกรูปหลักที่ผ่านการตรวจ แล้วระบบจะสร้างการ์ดให้หนึ่งครั้งอัตโนมัติ'}}catch{}if(++count<30)timer=setTimeout(refresh,20000)}
  window.addEventListener('pagehide',()=>clearTimeout(timer));refresh();
})();`;
