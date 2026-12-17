// Shared owner-side curation controls. Job Board mounts them in its selected job; the request queue keeps its independent customer-origin flow.
export const applicantMatchingScript = String.raw`
(() => {
  const list = document.getElementById('jb-curated-list') || document.getElementById('list');
  if(!list)return;
  const jobBoard=list.id==='jb-curated-list';
  const handoff=jobBoard?null:(()=>{const params=new URLSearchParams(location.hash?.slice(1)||''),job=params.get('jb_job'),record=params.get('jb_record'),refs=params.getAll('jb_ref'),valid=/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;if(!valid.test(job||'')||!/^rec[A-Za-z0-9]{14}$/.test(record||'')||!refs.length||refs.length>12||new Set(refs).size!==refs.length||refs.some(ref=>!valid.test(ref)))return null;return{job,record,refs:new Set(refs)};})();
  function handoffFor(section){
    if(jobBoard){
      if(section.dataset.audience!=='public'||!/^rec[A-Za-z0-9]{14}$/.test(section.dataset.record||'')||!/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(section.dataset.sourceJob||''))return null;
      let refs;try{refs=JSON.parse(section.dataset.jbRefs||'[]')}catch{return null}
      if(!Array.isArray(refs)||!refs.length||refs.length>12||new Set(refs).size!==refs.length||refs.some(ref=>typeof ref!=='string'||!/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(ref)))return null;
      return{job:section.dataset.sourceJob,record:section.dataset.record,refs:new Set(refs)};
    }
    return handoff&&section.dataset.sourceJob===handoff.job&&section.dataset.record===handoff.record&&section.dataset.audience==='public'?handoff:null;
  }
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
  const presentationStyle = node('style');
  presentationStyle.textContent = '.curated-owner{font-size:16px;line-height:1.55;margin-top:18px;padding-top:16px;border-top:1px solid #555;overflow-wrap:anywhere}.curated-owner h3,.curated-owner h4{margin:12px 0 8px}.curated-owner label{display:block;margin:10px 0}.curated-owner label>span{display:block;margin-bottom:4px}.curated-owner textarea{min-height:92px;resize:vertical}.curated-owner button,.curated-owner a{min-height:44px}.curated-actions{display:flex;flex-wrap:wrap;gap:8px;margin:12px 0}.curated-people{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,230px),1fr));gap:10px}.curated-person{padding:12px;border:1px solid #555;border-radius:8px;min-width:0}.curated-person p{margin:8px 0}.curated-owner [data-link]{display:block;word-break:break-all}.curated-candidate label{display:flex;gap:8px;align-items:flex-start;margin:10px 0}.curated-candidate input[type=checkbox]{width:auto;flex:0 0 auto;min-height:22px}.curated-owner input,.curated-owner select,.curated-owner textarea{font-size:16px;max-width:100%}.curated-owner pre{white-space:pre-wrap;font:inherit}.curated-primary{font-weight:700;border-color:#c9b38b}';
  presentationStyle.textContent += '.curated-owner{color-scheme:light;color:#26201c;background:#faf6ed;border:1px solid #ded4c4;border-top:3px solid #8f2636;border-radius:14px;padding:16px}.curated-owner :is(p,small,label,legend,summary,pre){color:#655a50}.curated-owner :is(h3,h4,strong){color:#26201c}.curated-owner h3{margin-top:0}.curated-owner .curated-person,.curated-owner .curated-timing,.curated-owner .curated-revision{background:#fffdf7;border:1px solid #ded4c4;border-radius:10px;padding:12px;margin:12px 0;min-width:0}.curated-owner :is(input,select,textarea){color:#26201c;background:#fffdf7;border:1px solid #cfc3b3;border-radius:8px;font:inherit;min-width:0;padding:9px;box-sizing:border-box}.curated-owner input:not([type=checkbox]):not([type=radio]),.curated-owner select,.curated-owner textarea{width:100%;min-height:44px}.curated-owner input:is([type=checkbox],[type=radio]){accent-color:#8f2636}.curated-owner :is(button,a){font:inherit;color:#8f2636;max-width:100%;white-space:normal;overflow-wrap:anywhere}.curated-owner button{border:1px solid #c89da3;background:#fff5f3;border-radius:8px;padding:9px 12px;cursor:pointer}.curated-owner button.curated-primary{background:#8f2636;color:#fff;border-color:#8f2636}.curated-owner button:disabled{opacity:.6;cursor:not-allowed}.curated-owner :is(button,input,select,textarea,a):focus-visible{outline:2px solid #8f2636;outline-offset:3px}.curated-owner [hidden]{display:none!important}.curated-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:0 12px}.curated-wide{grid-column:1/-1}.curated-owner .curated-grid label{min-width:0}.curated-owner summary{cursor:pointer;min-height:44px;padding:8px 0}.curated-owner .curated-meta{display:grid;gap:6px;margin:12px 0;padding:12px;border:1px solid #ded4c4;border-radius:10px;background:#fffdf7}.curated-owner .curated-meta p{margin:0}.curated-owner .curated-tbc{border-left:3px solid #a66a22;padding:8px 10px;background:#fff4df}.curated-owner .curated-review-needed{color:#8f2636;font-weight:600}.curated-owner .curated-matches{padding-left:20px}.curated-owner .curated-matches>li{margin:16px 0}.curated-owner .curated-candidate{margin:10px 0;padding:12px;border:1px solid #ded4c4;border-radius:8px;min-width:0}.curated-owner .curated-candidate input[type=checkbox]{width:20px;min-height:20px}.curated-owner .curated-person>label:has(input[type=radio]){display:flex;gap:8px;align-items:flex-start}@media(max-width:520px){.curated-owner{padding:12px}.curated-owner .curated-actions button{flex:1 1 140px}.curated-owner .curated-grid .curated-deadline{grid-column:1/-1}.curated-owner .curated-people{grid-template-columns:1fr}}';
  if(jobBoard)presentationStyle.textContent += '#jb-review .curated-owner :is(input,select,textarea){color:#26201c;background:#fffdf7;border-color:#cfc3b3}#jb-review .curated-owner :is(button,a){color:#8f2636}#jb-review .curated-owner button{background:#fff5f3;border-color:#c89da3}#jb-review .curated-owner button.curated-primary{background:#8f2636;color:#fff}#jb-review .curated-owner input:not([type=checkbox]):not([type=radio]){width:100%;max-width:100%}#jb-review .curated-owner input:is([type=checkbox],[type=radio]){width:20px;min-height:20px}';
  if(jobBoard)presentationStyle.textContent += '#jb-review .jb-match{list-style:none;padding:12px;border:1px solid #ded4c4;border-radius:10px;margin:8px 0}#jb-review .jb-match p{margin:4px 0}#jb-review .jb-match fieldset label:has([data-curated-slot]){display:inline-flex;flex-direction:column;align-items:center;vertical-align:top;width:calc(25% - 8px);min-width:64px;margin:4px;padding:4px;box-sizing:border-box;border:1px solid #ded4c4;border-radius:8px}#jb-review .jb-match fieldset img{width:100%;height:100px;object-fit:contain;background:#eee7da}#jb-review .jb-match fieldset label:has([data-curated-slot]:checked){border-color:#8f2636;outline:1px solid #8f2636}#jb-review .jb-match details{margin:4px 0}#jb-review .jb-match-nav{display:grid;grid-template-columns:minmax(0,1fr) auto auto;gap:6px;align-items:center;margin:8px 0}#jb-review .jb-match-nav select{min-width:0;width:100%}#jb-review .jb-match-nav p{grid-column:1/-1;margin:0;font-size:13px}#jb-review .jb-match[hidden],#jb-review .jb-match-nav[hidden]{display:none!important}';
  if(jobBoard)presentationStyle.textContent += '#jb-review #jb-curated-list .jb-match{padding:8px;margin:6px 0}#jb-review #jb-curated-list .jb-match .curated-candidate{padding:8px;margin:8px 0;min-width:0}#jb-review #jb-curated-list .jb-match .curated-candidate>label{margin:8px 0;line-height:1.4;font-size:14px}#jb-review #jb-curated-list .jb-match .jb-picker-photos{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin:8px 0}#jb-review #jb-curated-list .jb-match .jb-picker-photos label{width:100%;min-width:0;margin:0;padding:4px;gap:3px;min-height:44px;font-size:12px}#jb-review #jb-curated-list .jb-match .jb-picker-photos img{height:clamp(64px,16vw,96px);max-height:96px;object-fit:contain}#jb-review #jb-curated-list .jb-match-nav{margin:4px 0}#jb-review #jb-curated-list .jb-match-nav button{padding:6px 9px}#jb-review #jb-curated-list .jb-match-nav select{font-size:14px}#jb-review #jb-curated-list .jb-match-nav~ol{margin:4px 0;padding:0}#jb-review #jb-curated-list [data-jb-picker-focus]{max-width:680px;margin:8px auto;padding:10px}#jb-review #jb-curated-list [data-jb-picker-focus]>.curated-actions{margin:6px 0}#jb-review #jb-curated-list [data-jb-picker-focus]>.jb-picker-description{display:none}#jb-review #jb-curated-list [data-jb-picker-focus] [data-curated-volume]{margin:6px 0;padding:8px}#jb-review #jb-curated-list [data-jb-picker-focus] [data-curated-volume]>summary{padding:3px 0;min-height:0}#jb-review #jb-curated-list [data-jb-picker-focus] .jb-revise-card{margin:6px 0;padding:8px;font-size:14px}#jb-review #jb-curated-list [data-jb-picker-focus] .jb-picker-secondary{margin-top:10px}#jb-review #jb-curated-list [data-jb-picker-focus] [data-curated-volume]>button.curated-primary{display:block;width:100%;margin-top:8px}@media(max-width:350px){#jb-review #jb-curated-list .jb-match .jb-picker-photos{grid-template-columns:repeat(3,minmax(0,1fr))}}';
  document.head.append(presentationStyle);
  async function pages(url, consume) {
    const seen = new Set();
    do {
      const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
      const page = await response.json();
      if (!response.ok || !page.ok) throw Error('โหลดไม่สำเร็จ กรุณาตรวจสิทธิ์และลองอีกครั้ง');
      consume(page);
      if (page.next_cursor === null) return;
      if (!page.next_cursor || seen.has(page.next_cursor)) throw Error('โหลดรายการได้ไม่ครบ กรุณาลองอีกครั้ง');
      seen.add(page.next_cursor);
      url.searchParams.set('cursor', page.next_cursor);
    } while (list.isConnected);
  }

  async function matchedApplicants(section,includeClosed,onProgress,isConnected){
    const jobs=new Map(),rows=[],sourceJob=section.dataset.sourceJob||'';
    let linkedJob=null;
    if(sourceJob&&!/^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/.test(sourceJob))throw Error('ข้อมูลอ้างอิงงานของคำขอนี้ไม่พร้อม กรุณาโหลดคำขออีกครั้ง');
    await pages(new URL('/v1/admin/jobs/broadcast?limit=50',location.origin),page=>{
      for(const job of page.jobs){
        const supported=job.public?.listing_kind==='recruitment'||job.public?.world==='public'&&job.public.listing_kind==='job';
        if((!sourceJob||job.id===sourceJob)&&(job.status==='published'||(includeClosed&&job.status==='closed'))&&supported&&job.public.world===section.dataset.audience){
          jobs.set(job.id,job.public.title||job.id);
          if(job.id===sourceJob)linkedJob={title:job.public.title,date:job.public.date,time:job.public.time};
        }
      }
    });
    if(sourceJob&&!jobs.has(sourceJob))throw Error('ยังไม่พบงานที่ผูกกับคำขอนี้ในประกาศที่อนุญาตให้คัดผู้สมัคร');
    for(const [id,title] of jobs){
      if(!isConnected())return{jobs,rows:[]};
      onProgress('กำลังเทียบผู้สมัครจาก '+title);
      const url=new URL('/v1/admin/my-mmd/your-request',location.origin);
      url.searchParams.set('match_record',section.dataset.record);url.searchParams.set('job',id);
      if(includeClosed)url.searchParams.set('include_closed','1');
      await pages(url,page=>{for(const row of page.matches)rows.push({...row,job_id:id,job_title:title});});
    }
    rows.sort((a,b)=>Number(!!a.historical)-Number(!!b.historical)||b.rank-a.rank||a.job_id.localeCompare(b.job_id)||a.application_ref.localeCompare(b.application_ref));
    return{jobs,rows,linkedJob};
  }

  function selectedCandidates(root){
    return [...root.querySelectorAll('[data-curated-candidate]')].map(el=>({
      job_id:el.dataset.job,application_ref:el.dataset.application,slots:[...el.querySelectorAll('[data-curated-slot]:checked')].map(x=>Number(x.dataset.curatedSlot)),
      display_name:el.querySelector('[data-curated-name]').value.trim(),reviewed:el.querySelector('[data-curated-reviewed]').checked,
      guest_share:el.querySelector('[data-curated-guest]').checked,guest_consent_reference:el.querySelector('[data-curated-guest-ref]').value.trim()
    })).filter(x=>x.slots.length);
  }
  function candidateError(candidates,existing=[]){
    if(candidates.some(x=>!x.reviewed||!x.display_name||!x.guest_share||!x.guest_consent_reference))return 'เลือกรูป ตรวจชื่อและข้อความถึงลูกค้า แล้วยืนยันหลักฐานสิทธิ์เสนอแก่ผู้เลือกทั้งกลุ่ม';
    if(existing.length+candidates.length>12)return 'เสนอได้สูงสุด 12 โมเดลต่อ Presentation';
    if(candidates.some(x=>x.slots.length>4)||existing.reduce((n,x)=>n+(x.slots?.length||0),0)+candidates.reduce((n,x)=>n+x.slots.length,0)>20)return 'เลือกรูปได้สูงสุด 4 รูปต่อโมเดล และไม่เกิน 20 รูปรวม';
    return '';
  }
  function prepareCandidateSet(root,existing=[]){
    const chosen=selectedCandidates(root),known=new Set([...existing,...chosen].map(x=>x.job_id+':'+x.application_ref));
    let models=existing.length+chosen.length,photos=[...existing,...chosen].reduce((n,x)=>n+(x.slots?.length||0),0),added=0,lastPhoto=null;
    if(models>12||photos>20||[...existing,...chosen].some(x=>(x.slots?.length||0)>4))return 'ชุดที่เลือกไว้เกินจำนวนที่รองรับ · ปรับให้ไม่เกิน 12 โมเดล / 4 รูปต่อโมเดล / 20 รูปรวม';
    for(const candidate of root.querySelectorAll('[data-curated-candidate]')){
      const key=candidate.dataset.job+':'+candidate.dataset.application;
      if(known.has(key)||models>=12||photos>=20)continue;
      const photo=candidate.querySelector('[data-curated-slot][data-curated-auto="true"]');
      if(!photo)continue;
      photo.checked=true;lastPhoto=photo;known.add(key);models++;photos++;added++;
    }
    if(jobBoard&&lastPhoto)lastPhoto.dispatchEvent(new Event('change',{bubbles:true}));
    return 'เลือกเพิ่ม '+added+' โมเดล · ชุดร่าง '+models+' โมเดล / '+photos+' รูป · แก้รูปและข้อความได้ก่อนสร้างลิงก์';
  }
  function preparationBrief(section,job){
    let source={};try{source=JSON.parse(section.dataset.curatedSource||'{}');}catch{}
    const spec=typeof source.spec==='string'?source.spec:'',area=typeof source.area==='string'?source.area:'';
    const validStart=typeof source.start==='string'&&/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}\+07:00$/.test(source.start)&&Number.isFinite(Date.parse(source.start));
    const date=validStart?source.start.slice(0,10):job?.date,time=validStart?source.start.slice(11,16):job?.time;
    const schedule=typeof date==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(date)&&typeof time==='string'&&/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time)&&Number.isFinite(Date.parse(date+'T'+time+':00+07:00'))?{date,time}:null;
    const count=source.model_count, rate=source.rate_thb;
    const quoted=Number.isSafeInteger(count)&&count>0&&count<=5&&Number.isSafeInteger(rate)&&rate>0&&rate*count===source.budget;
    const lines=[spec&&'สเปก · '+spec,schedule&&'วันงาน · '+schedule.date+' '+schedule.time+' (เวลาไทย)',area&&'พื้นที่ · '+area,
      quoted?rate.toLocaleString('th-TH')+' บาท × '+count+' คน = '+source.budget.toLocaleString('th-TH')+' บาท':Number.isSafeInteger(source.budget)&&source.budget>0?'งบรวมลูกค้า · '+source.budget.toLocaleString('th-TH')+' บาท':''].filter(Boolean);
    return{title:(typeof job?.title==='string'&&job.title.trim()||spec||'Selection สำหรับกลุ่มของคุณ').slice(0,120),details:lines.join('\n').slice(0,2000),schedule,selectionLimit:quoted?count:3};
  }
  const when=value=>value&&Number.isFinite(Date.parse(value))?new Date(value).toLocaleString('th-TH',{timeZone:'Asia/Bangkok',dateStyle:'medium',timeStyle:'short'}):'ยังไม่ระบุ';
  const localTime=value=>value&&Number.isFinite(Date.parse(value))?new Date(Date.parse(value)+7*60*60*1000).toISOString().slice(0,16):'';

  function renderMatch(row, allowPresentation) {
    const li = node('li');
    if(jobBoard)li.className='jb-match';
    const time = row.available_at ? row.available_at.slice(0, 16).replace('T', ' ') + ' น. (ไทย)' : 'ต้องยืนยันเวลา';
    const profile = [row.age ? 'อายุ ' + row.age + ' ปี' : '', row.height_cm ? 'สูง ' + row.height_cm + ' ซม.' : '', row.weight_kg ? 'น้ำหนัก ' + row.weight_kg + ' กก.' : ''].filter(Boolean).join(' · ');
    li.append(node('strong', row.nickname || 'ไม่ระบุชื่อ'),
      node('p', profile || 'ยังไม่มีอายุ / ส่วนสูง / น้ำหนักที่ยืนยันได้'),
      node('p', (row.historical ? 'โปรไฟล์จากประกาศที่ปิดแล้ว · ต้องยืนยันความพร้อมใหม่' : 'ข้อมูลเวลาที่แจ้ง · ต้องยืนยันความพร้อม') + ' · ' + time),
      node('p', 'พื้นที่ที่เคยแจ้ง · ' + (row.area || 'ไม่ระบุย่าน') +
        ' · ' + (row.area_matches ? 'ตรงย่านที่ขอ' : 'ต้องยืนยันพื้นที่')),
      node('p', 'งานที่รับได้ · ' + (row.work_scope || 'ต้องสอบถาม')),
      node('small', row.job_title + ' · ' + row.application_ref));
    if(typeof row.customer_message==='string'&&row.customer_message.trim()){
      const message=node('section'),text=node('p',row.customer_message);message.className='curated-customer-message';text.style.whiteSpace='pre-wrap';
      message.append(node('strong','ข้อความถึงลูกค้า · ตรวจข้อความก่อนเสนอ'),text);li.append(message);
    }
    for (const slot of row.media_slots) {
      const a = node('a', ' เปิดสื่อ ' + slot);
      a.href = '/v1/admin/jobs/broadcast/' + encodeURIComponent(row.job_id) + '/candidates/' +
        encodeURIComponent(row.application_ref) + '/media/' + slot;
      a.target = '_blank';
      a.rel = 'noopener';
      li.append(a);
    }
    if(allowPresentation){
      const review=node('fieldset');
      review.className='curated-candidate';
      review.dataset.curatedCandidate='true';
      review.dataset.job=row.job_id;review.dataset.application=row.application_ref;
      review.append(node('legend','รูปที่อนุมัติเพื่อเสนอในคำขอนี้'));
      const name=node('input');name.type='text';name.maxLength=80;name.value=row.nickname||'';name.dataset.curatedName='true';name.setAttribute('aria-label','ชื่อที่อนุญาตให้แสดง');review.append(name);
      const photoGrid=jobBoard?node('div'):review;
      if(jobBoard){photoGrid.className='jb-picker-photos';review.append(photoGrid);}
      for(const slot of row.media_slots.filter(x=>x>=1&&x<=8)){
        const l=node('label'),cb=node('input');cb.type='checkbox';cb.dataset.curatedSlot=String(slot);
        if(Array.isArray(row.presentation_photo_slots)&&row.presentation_photo_slots.includes(slot))cb.dataset.curatedAuto='true';
        l.append(cb,document.createTextNode(' รูป '+slot));
        if(jobBoard&&row.presentation_photo_slots?.includes(slot)){
          const thumb=node('img');thumb.alt='รูป '+slot;thumb.loading='lazy';thumb.decoding='async';
          thumb.src=row.presentation_heic_slots?.includes(slot)
            ? '/v1/admin/model-selections/curated/job-board-preview/'+encodeURIComponent(row.job_id)+'/'+encodeURIComponent(row.application_ref)+'/'+slot
            : '/v1/admin/jobs/broadcast/'+encodeURIComponent(row.job_id)+'/candidates/'+encodeURIComponent(row.application_ref)+'/media/'+slot;
          thumb.addEventListener('error',()=>{thumb.hidden=true;l.append(node('small','เปิดรูปไม่ได้ · ใช้ลิงก์เปิดสื่อเดิม'))});l.append(thumb);
        }
        photoGrid.append(l);
      }
      const checked=node('input');checked.type='checkbox';checked.dataset.curatedReviewed='true';
      const reviewLabel=node('label');reviewLabel.append(checked,document.createTextNode(jobBoard?' ตรวจรูป ชื่อ และข้อความแล้ว · เหมาะกับงานและไม่มีข้อมูลติดต่อส่วนตัว':' ประเมินแล้ว · ตรวจรูป ชื่อ และข้อความถึงลูกค้าว่าเหมาะกับคำขอนี้ ไม่มีข้อมูลติดต่อส่วนตัว'));review.append(reviewLabel);
      const guest=node('input');guest.type='checkbox';guest.dataset.curatedGuest='true';
      const guestLabel=node('label');guestLabel.append(guest,document.createTextNode(jobBoard?' ได้รับอนุญาตให้แชร์รูปแก่ผู้เลือกสูงสุด 5 คน รวมเพื่อนที่จะเพิ่มภายหลัง':' ได้รับอนุญาตให้เสนอรูปชุดนี้แก่ผู้เลือกทั้งกลุ่มสูงสุด 5 คน รวมเพื่อนที่จะเพิ่มภายหลัง'));review.append(guestLabel);
      const consent=node('input');consent.type='text';consent.maxLength=160;consent.placeholder='อ้างอิงหลักฐานสิทธิ์แชร์ (ไม่ใส่ข้อมูลส่วนตัว)';consent.dataset.curatedGuestRef='true';consent.hidden=true;guest.addEventListener('change',()=>{consent.hidden=!guest.checked});review.append(consent);
      li.append(review);
    }
    if(jobBoard){
      const meta=node('details');meta.append(node('summary','รายละเอียดและไฟล์ต้นฉบับ'));
      for(const child of [...li.children])if(child.tagName==='A'||child.tagName==='SMALL'||(child.tagName==='P'&&child!==li.children[1]))meta.append(child);
      li.insertBefore(meta,li.querySelector('fieldset')||null);
    }
    return li;
  }

  function compactMatchReview(matches){
    if(!jobBoard||!matches.children.length)return;
    const cards=[...matches.children],nav=node('div'),select=node('select'),prev=node('button','ย้อน'),next=node('button','ถัดไป'),counter=node('p');
    nav.className='jb-match-nav';select.setAttribute('aria-label','ตรวจรูปและสิทธิ์ทีละคน');
    prev.type=next.type='button';counter.setAttribute('role','status');
    cards.forEach((card,index)=>{const option=node('option',card.querySelector('strong')?.textContent||'ผู้สมัคร '+(index+1));option.value=String(index);select.append(option);});
    function show(){
      const index=Number(select.value);
      cards.forEach((card,n)=>{card.hidden=index!==n;if(index===n)for(const img of card.querySelectorAll('img'))img.loading='eager';});
      prev.disabled=index===0;next.disabled=index===cards.length-1;
      const ready=card=>!!(card.querySelector('[data-curated-slot]:checked')&&card.querySelector('[data-curated-reviewed]')?.checked&&card.querySelector('[data-curated-guest]')?.checked&&card.querySelector('[data-curated-guest-ref]')?.value.trim());
      cards.forEach((card,n)=>{select.options[n].textContent=(ready(card)?'✓ ':'')+(card.querySelector('strong')?.textContent||'ผู้สมัคร '+(n+1));});
      const approved=cards.filter(ready).length,photos=cards[index]?.querySelectorAll('[data-curated-slot]:checked').length||0;
      counter.textContent='คนที่ '+(index+1)+' / '+cards.length+' · เลือก '+photos+'/4 รูป · ตรวจครบ '+approved+'/'+cards.length+' คน';
    }
    select.onchange=show;prev.onclick=()=>{select.value=String(Number(select.value)-1);show()};next.onclick=()=>{select.value=String(Number(select.value)+1);show()};
    matches.addEventListener('change',show);matches.addEventListener('input',show);
    nav.append(select,prev,next,counter);matches.before(nav);show();
  }
  function presentationControls(section,panel,manageOnly=false,linkedJob=null){
    const area=node('section'),status=node('p'),form=node('div'),result=node('div'),links=node('div');
    area.className='curated-owner';
    status.setAttribute('role','status');
    const prepare=node('button','เตรียมชุดอัตโนมัติ'),generate=node('button','สร้าง Presentation และลิงก์รายคน'),inspect=node('button','อัปเดตผลการเลือก'),revoke=node('button','ปิดลิงก์ทุกคน');
    for(const button of [prepare,generate,inspect,revoke])button.type='button';
    generate.className='curated-primary';revoke.disabled=true;
    function field(labelText,input){const label=node('label'),text=node('span',labelText);label.append(text,input);return label;}
    function timingControls(item,required=false,initialSchedule=null){
      const box=node('fieldset'),grid=node('div');box.className='curated-timing';grid.className='curated-grid';box.append(node('legend','วันงานและกำหนดส่ง · เวลาไทย'));
      const date=node('input'),time=node('input'),end=node('input'),friend=node('input'),customer=node('input');
      date.type='date';time.type=end.type='time';friend.type=customer.type='datetime-local';
      date.value=item?.jobSchedule?.date||initialSchedule?.date||'';time.value=item?.jobSchedule?.time||initialSchedule?.time||'';end.value=item?.jobSchedule?.endTime||'';
      friend.value=localTime(item?.deadlines?.friendSelectionAt);customer.value=localTime(item?.deadlines?.customerReturnAt);
      friend.required=customer.required=required;time.step=end.step=friend.step=customer.step='60';
      grid.append(field('วันงาน',date),field('เวลาเริ่มงาน',time),field('เวลาสิ้นสุด (ถ้าทราบ)',end));
      for(const [text,input] of [['เพื่อนส่งตัวเลือกภายใน',friend],['ลูกค้าส่งกลับ MMD ภายใน',customer]]){const label=field(text,input);label.className='curated-deadline';grid.append(label);}
      const original={date:date.value,time:time.value,end:end.value,friend:friend.value,customer:customer.value};
      box.append(grid,node('small','กำหนดส่งเพื่อนต้องมาก่อนลูกค้าส่งกลับ และอยู่ภายในอายุลิงก์ 3 วัน · ยังไม่ทราบวันงานให้เว้นว่าง (TBC)'));
      return{box,read(){
        const payload={},deadlineChanged=!item||friend.value!==original.friend||customer.value!==original.customer;
        if(deadlineChanged){
          if((required||friend.value||customer.value)&&(!friend.value||!customer.value))throw Error('กำหนดเวลาให้ครบทั้งเพื่อนส่งตัวเลือกและลูกค้าส่งกลับ MMD');
          if(friend.value&&customer.value){
            const values=[friend.value,customer.value];
            if(values.some(value=>!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(value)))throw Error('เลือกกำหนดส่งเป็นวันและเวลาไทย');
            const [friendAt,customerAt]=values.map(value=>value+':00+07:00'),a=Date.parse(friendAt),b=Date.parse(customerAt),expires=item?Date.parse(item.expires_at):Date.now()+3*24*60*60*1000;
            if(!Number.isFinite(a)||!Number.isFinite(b)||a<=Date.now()||b<=a||b>expires)throw Error('เพื่อนต้องส่งก่อนลูกค้า และกำหนดส่งต้องอยู่ในอนาคตภายในอายุลิงก์ 3 วัน');
            payload.deadlines={friend_selection_at:friendAt,customer_return_at:customerAt};
          }else if(item)throw Error('ระบุกำหนดส่งทั้งสองเวลาให้ครบ');
        }
        if(!item||date.value!==original.date||time.value!==original.time||end.value!==original.end){
          if(date.value||time.value||end.value||item?.jobSchedule){
            if(!date.value||!time.value)throw Error('ระบุวันงานและเวลาเริ่มงานให้ครบ หรือเว้นว่างทั้งคู่เมื่อยังไม่ทราบ');
            payload.job_schedule={date:date.value,time:time.value,...(end.value?{end_time:end.value}:{})};
          }
        }
        return payload;
      }};
    }
    const initial=preparationBrief(section,linkedJob);
    const title=node('input');title.maxLength=120;title.value=initial.title;
    const details=node('textarea');details.maxLength=2000;details.value=initial.details;details.placeholder='สเปก · จำนวนคนที่ต้องการ · วันเวลา · พื้นที่ · งบประมาณ · เงื่อนไขที่ทุกคนต้องใช้เลือก';
    const limit=node('select');for(let n=1;n<=5;n++){const opt=node('option',String(n)+' คนต่อผู้เลือก');opt.value=String(n);opt.selected=n===initial.selectionLimit;limit.append(opt);}
    const count=node('select');for(let n=1;n<=5;n++){const opt=node('option',String(n)+' คน');opt.value=String(n);count.append(opt);}
    const people=node('div');people.className='curated-people';
    const primaryGroup='curated-primary-'+crypto.randomUUID();
    const participantFields=Array.from({length:5},(_,index)=>{
      const box=node('fieldset');box.className='curated-person';box.append(node('legend','ผู้เลือก '+(index+1)));
      const label=node('input');label.maxLength=60;label.value='ลูกค้า '+(index+1);
      const brief=node('textarea');brief.maxLength=500;brief.placeholder='เงื่อนไขเฉพาะของคนนี้ (ถ้ามี)';
      const primary=node('input');primary.type='radio';primary.name=primaryGroup;primary.checked=index===0;primary.style.width='auto';
      const primaryLabel=node('label');primaryLabel.append(primary,document.createTextNode(' ลูกค้าหลัก · เห็นยอดและชำระเงิน'));
      box.append(field('ชื่อเรียกบนลิงก์',label),field('โจทย์ส่วนตัว',brief),primaryLabel);people.append(box);return{box,label,brief,primary};
    });
    const updateCount=()=>{participantFields.forEach((p,i)=>{p.box.hidden=i>=Number(count.value);});if(participantFields.findIndex(p=>p.primary.checked)>=Number(count.value))participantFields[0].primary.checked=true;};count.onchange=updateCount;updateCount();
    const newTiming=timingControls(null,true,initial.schedule),choices=node('div');choices.className='curated-grid';choices.append(field('เลือกได้สูงสุด',limit),field('จำนวนผู้เลือก',count));
    form.append(field('ชื่อ Presentation',title),field('โจทย์ที่ให้ทุกคนใช้เลือก',details),newTiming.box,choices,people);
    form.hidden=manageOnly;prepare.hidden=manageOnly;generate.hidden=manageOnly;
    prepare.onclick=()=>{status.textContent=prepareCandidateSet(panel);};
    const actions=node('div');actions.className='curated-actions';actions.append(prepare,generate,inspect,revoke);
    const heading=node('h3','Curated Selection'),description=node('p','Presentation เดียวสำหรับลูกค้าหลักและเพื่อน · เริ่มจากลูกค้าหลัก 1 คน แล้วเพิ่มเพื่อนได้เอง รวมสูงสุด 5 คน · หมดอายุใน 3 วัน');description.className='jb-picker-description';
    area.append(heading,description,form,actions,status,links,result);
    if(!manageOnly)area.append(node('small','ใช้เฉพาะชื่อและรูปที่ตรวจแล้ว พร้อมสิทธิ์เสนอแก่ทั้งกลุ่ม · สูงสุด 4 รูปต่อโมเดล / 20 รูปรวม'));
    panel.append(area);
    const endpoint='/v1/admin/model-selections/curated',record_id=section.dataset.record;
    let busy=false,currentItem=null,autoAddPending=!!handoffFor(section);
    const operationIds=new Map();
    function operation(action,payload){
      const value={...payload,selection_version:currentItem.selectionVersion||1},key=JSON.stringify({action,...value});
      if(!operationIds.has(key))operationIds.set(key,crypto.randomUUID());
      return{...value,operation_id:operationIds.get(key)};
    }
    const invitationMap=new Map();
    const messages={volume_closed:'เพิ่ม Vol. 2 ไม่ได้แล้ว กรุณาอัปเดตผลการเลือก',presentation_already_exists:'มี Presentation ของคำขอนี้แล้ว กดอัปเดตผลการเลือก',group_consent_required:'ตรวจสิทธิ์เสนอรูปแก่ผู้เลือกทุกคนก่อนสร้างลิงก์',guest_consent_required:'ตรวจสิทธิ์เสนอรูปแก่ผู้เลือกทุกคนก่อนสร้างลิงก์',guest_consent_reference_required:'กรอกหลักฐานสิทธิ์เสนอรูปแก่กลุ่ม',revision_conflict:'มีการอัปเดตพร้อมกัน กรุณาอัปเดตผลแล้วลองอีกครั้ง',selection_version_conflict:'รายการเปลี่ยนแล้ว กรุณาอัปเดตผลก่อนส่ง',link_closed:'Presentation ปิดหรือหมดอายุแล้ว',source_review_required:'ข้อมูลผู้สมัครเปลี่ยนแล้ว กรุณาตรวจสิทธิ์และรูปอีกครั้ง',request_scope_unavailable:'คำขอนี้ไม่พร้อมสร้าง Presentation',preparation_closed:'ชุดนี้เริ่มใช้งานแล้ว ให้ลูกค้าหลักขอปรับตัวเลือกผ่าน Presentation เดิม',revision_request_required:'ยังไม่มีคำขอปรับรอบใหม่จากลูกค้าหลัก',revision_limit_reached:'ใช้สิทธิ์ขอปรับครบ 2 รอบแล้ว',presentation_finalized:'ลูกค้า Final แล้ว แก้รายการนี้ไม่ได้',invalid_deadlines:'ตรวจวันกำหนดส่งเพื่อนและลูกค้าภายในอายุลิงก์',invalid_job_schedule:'ตรวจวันและเวลางานอีกครั้ง'};
    async function call(action,payload={}){
      const res=await fetch(action==='inspect'?endpoint+'?record_id='+encodeURIComponent(record_id):endpoint,{
        method:action==='inspect'?'GET':'POST',credentials:'same-origin',cache:'no-store',redirect:'error',...(action==='inspect'?{}:{headers:{'content-type':'application/json'},body:JSON.stringify({action,record_id,...payload})})
      });
      const data=await res.json();if(!res.ok||!data.ok)throw Error(messages[data.error]||data.error||'โหลด Presentation ไม่สำเร็จ');return data;
    }
    function showInvitations(invitations){
      if(!Array.isArray(invitations)||!invitations.length)return;
      for(const invite of invitations){
        if(/^https:\/\/mmdbkk\.com\/partner\/models\?curated=selection#p=[a-f0-9]{32}&u=[a-f0-9]{32}&t=[A-Za-z0-9_-]{43}$/.test(invite.url||''))invitationMap.set(invite.participant_id,invite);
      }
      links.replaceChildren(node('h4','ลิงก์สำหรับส่งให้แต่ละคน'),node('p','ทุกลิงก์เปิดชุดโมเดลเดียวกัน · ใช้ปุ่มคัดลอกลิงก์เท่านั้น ที่อยู่บนเบราว์เซอร์หลังเปิดจะไม่มีรหัสเข้าชม · หากออกลิงก์ใหม่ ลิงก์เดิมของคนนั้นจะหยุดใช้'));
      for(const invite of invitationMap.values()){
        const row=node('div');row.className='curated-person';
        const link=node('a',invite.label+' · เปิด Presentation');link.href=invite.url;link.target='_blank';link.rel='noopener noreferrer';link.dataset.link='true';
        const copy=node('button','คัดลอกลิงก์ '+invite.label);copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(invite.url);status.textContent='คัดลอกลิงก์ '+invite.label+' แล้ว';}catch{status.textContent='คัดลอกไม่ได้ กดค้างที่ลิงก์เพื่อคัดลอก';}};
        row.append(link,copy);links.append(row);
      }
    }
    function additionalCandidates(item,container,retained=()=>item.models,preparing=false){
      const extra=node('div'),load=node('button','เลือกโมเดลเพิ่มจากผู้สมัคร'),include=node('input'),includeLabel=node('label');
      load.type='button';include.type='checkbox';include.style.width='auto';
      includeLabel.append(include,document.createTextNode(' รวมโปรไฟล์จากประกาศที่ปิดแล้ว · ต้องยืนยันความพร้อมใหม่'));
      load.onclick=async()=>{
        if(busy)return;busy=true;load.disabled=true;extra.replaceChildren(node('p','กำลังค้นหาผู้สมัคร…'));
        try{
          const selected=handoffFor(section);if(jobBoard&&!selected&&!preparing){extra.replaceChildren(node('p','กลับไปเลือกคนผ่านเข้ารอบใน Job Board แล้วกดเตรียม Presentation เพื่อเพิ่มชุดเดิม'));return;}const {rows}=await matchedApplicants(section,include.checked||!!selected,text=>{extra.replaceChildren(node('p',text));},()=>container.isConnected);
          if(!container.isConnected)return;
          const present=new Set(item.models.map(model=>model.job_id+':'+model.application_ref)),available=rows.filter(row=>!present.has(row.job_id+':'+row.application_ref)&&(!selected||selected.refs.has(row.application_ref)));
          const matches=node('ol');matches.className='curated-matches';for(const row of available)matches.append(renderMatch(row,true));
          const auto=node('button','เตรียมชุดอัตโนมัติ');auto.type='button';auto.onclick=()=>{status.textContent=prepareCandidateSet(extra,retained());};
          extra.replaceChildren(node('p',available.length?'เลือกเพิ่มจาก '+available.length+' ใบสมัคร · ไม่นับผู้ที่มีในชุดเดิม':'ยังไม่มีผู้สมัครใหม่ที่เข้าเงื่อนไข'),...(available.length?[auto]:[]),matches);compactMatchReview(matches);if(selected){status.textContent='ชุดเสนอ '+item.models.length+' โมเดล · '+prepareCandidateSet(extra,retained())+' · เฉพาะคนที่ผ่านเข้ารอบจาก Job Board · ตรวจชื่อ รูป และสิทธิ์ก่อนเพิ่ม';}
        }catch(error){extra.replaceChildren(node('p',error.message));}finally{busy=false;load.disabled=false;}
      };
      return{extra,load,includeLabel};
    }
    function volumeContext(item){
      const names=new Map(item.models.map(m=>[m.id,m.name]));
      const labels=ids=>(ids||[]).map(id=>names.get(id)).filter(Boolean);
      const lines=[];
      for(const person of item.participants||[]){
        const who=person.role==='primary'?'ลูกค้า':person.label||'เพื่อน';
        const selected=labels(person.response?.modelIds),stars=labels(person.starredModelIds);
        if(selected.length)lines.push(who+(person.status==='submitted'?'เลือกแล้ว':'เลือกไว้ในร่าง')+' · '+selected.join(', '));
        if(stars.length)lines.push('★ '+who+'สนใจ · '+stars.join(', '));
      }
      return {count:item.models.length,lines};
    }
    function showSettings(item,editable){
      const meta=node('div'),schedule=item.jobSchedule,rounds=item.revisionRounds||{used:0,limit:2,pending:null};meta.className='curated-meta';
      meta.append(node('p','วันงาน · '+(schedule?schedule.date+' · '+schedule.time+(schedule.endTime?'–'+schedule.endTime:'')+' (เวลาไทย)':'TBC · ยังไม่ระบุวันและเวลา')),
        node('p','เพื่อนส่งตัวเลือกภายใน · '+when(item.deadlines?.friendSelectionAt||item.expires_at)),
        node('p','ลูกค้าส่งกลับ MMD ภายใน · '+when(item.deadlines?.customerReturnAt||item.expires_at)),
        node('p','ขอปรับแล้ว '+rounds.used+' / '+rounds.limit+' รอบ'+(rounds.pending?' · รอเพิ่มตัวเลือก / ปรับโจทย์':'')));
      if(item.finalization)meta.append(node('p','ลูกค้า Final แล้ว · ปิดการแก้ไขตัวเลือก'));
      result.append(meta);
      if(!editable)return;
      const configure=node('details'),timing=timingControls(item),save=node('button','บันทึกวันงานและกำหนดส่ง');
      configure.dataset.curatedSettings='true';save.type='button';
      configure.append(node('summary','แก้วันงาน / กำหนดส่ง'),timing.box,node('p','เมื่อวันงานเปลี่ยน ผู้เลือกต้องทบทวนแล้วส่งคำตอบใหม่ · คำขอคิว TBC เดิมจะหมดสถานะ'));
      save.onclick=()=>{try{const payload=timing.read();if(!Object.keys(payload).length){status.textContent='ยังไม่มีการเปลี่ยนแปลงวันงานหรือกำหนดส่ง';return;}perform('configure',operation('configure',payload));}catch(error){status.textContent=error.message;}};
      configure.append(save);result.append(configure);
      const additions=item.models.filter(m=>m.volume===2);
      if(additions.length){
        const copy=node('button','คัดลอกข้อความส่ง Vol. 2');
        copy.type='button';copy.onclick=async()=>{
          const primary=item.participants.find(p=>p.role==='primary'),url=invitationMap.get(primary?.id)?.url;
          const message='มีตัวเลือกเพิ่มเติมใน Presentation Vol. 2 อีก '+additions.length+' คนครับ เปิดลิงก์เดิมเพื่อเลือกจากทั้งสองชุดได้เลยครับ'+(url?'\n'+url:'');
          try{await navigator.clipboard.writeText(message);status.textContent=url?'คัดลอกข้อความพร้อมลิงก์ลูกค้าหลักแล้ว':'คัดลอกข้อความแล้ว · ส่งตอบกลับข้อความที่มีลิงก์เดิมของลูกค้า';}
          catch{status.textContent=message;}
        };
        result.append(node('p','Vol. 2 · เพิ่ม '+additions.length+' คนแล้ว · ลูกค้าและเพื่อนเปิดลิงก์เดิมได้'),copy);
      }
      if(item.can_append_volume===true && item.source_job_id===section.dataset.sourceJob){
        const volume=node('details'),send=node('button','เผยแพร่ Vol. 2 บนลิงก์เดิม');
        volume.className='curated-revision';volume.dataset.curatedVolume='2';
        const {extra,load,includeLabel}=additionalCandidates(item,volume,()=>[],true);
        if(jobBoard){
          const context=volumeContext(item);
          const intro=node('div');intro.className='jb-revise-card';intro.dataset.jbVolumeIntro='true';
          intro.append(node('strong','Revise 2 · เพิ่มตัวเลือกใน Present เดิม'),
            node('div','เก็บครบ '+context.count+' คน พร้อมผลเลือกและดาวของลูกค้าและเพื่อน'));
          for(const line of context.lines)intro.append(node('div',line));
          const pick=node('button','+ ADD คนใหม่เข้า Vol. 2');pick.type='button';pick.className='curated-primary';
          pick.onclick=()=>list.closest('#jb-review')?.dispatchEvent(new CustomEvent('mmd-job-board-volume-review',{detail:{job:item.source_job_id,context,refs:item.models.filter(m=>m.job_id===item.source_job_id).map(m=>m.application_ref)}}));
          const retained=node('details');
          retained.append(node('summary','ดูรายชื่อเดิม '+context.count+' คน'),node('p',item.models.map(m=>m.name).join(' · ')));
          intro.append(retained,pick);result.append(intro);
        }
        send.type='button';send.className='curated-primary';
        volume.prepend(node('summary','เพิ่ม Presentation Vol. 2'));volume.append(node('p','เลือกเพิ่มได้อีก 12 คน · ไม่เกิน 20 รูป · คงรายชื่อและผลเลือก Vol. 1 ไม่หักรอบปรับ · ทุกคนที่มีลิงก์จะเห็นทันทีเมื่อเผยแพร่'),includeLabel,load,extra,send);
        send.onclick=()=>{
          const candidates=selectedCandidates(extra),error=candidateError(candidates);
          if(error||!candidates.length){status.textContent=error||'เลือกคนเพิ่มสำหรับ Vol. 2 ก่อนเผยแพร่';return;}
          perform('append_volume',operation('append_volume',{candidates}));
        };
        if(jobBoard&&section.dataset.jbIntent==='volume'){
          const recap=node('p');recap.className='jb-revise-card';
          recap.textContent='Revise 2 · คงเดิม '+item.models.length+' คน';
          const refreshTotal=()=>{
            const count=selectedCandidates(extra).length;
            recap.textContent='Revise 2 · เดิม '+item.models.length+' + เพิ่ม '+count+' = '+(item.models.length+count)+' คนบนลิงก์เดิม';
          };
          extra.addEventListener('change',refreshTotal);
          extra.addEventListener('click',refreshTotal);
          volume.insertBefore(recap,extra);
          const loadCandidates=load.onclick;
          load.onclick=async()=>{await loadCandidates();refreshTotal();};
        }
        result.append(volume);
        if(autoAddPending&&(section.dataset.jbIntent==='volume'||!item.can_prepare_candidates||item.models.length>=12)){
          autoAddPending=false;volume.open=true;queueMicrotask(()=>{if(volume.isConnected)load.click();});
        }
      }
      if((item.can_prepare_candidates===true||item.can_edit_models===true)&&section.dataset.jbIntent!=='volume'){
        const preparation=node('details'),send=node('button',item.can_edit_models===true?'บันทึกรายชื่อ Vol. 2':'บันทึกการแก้ไข Presentation'),saveAction=item.can_edit_models===true?'edit_models':'prepare_candidates';
        preparation.className='curated-revision';preparation.dataset.curatedPreparation='true';send.type='button';send.className='curated-primary';
        const remove=new Set(),retained=()=>item.models.filter(model=>!remove.has(model.id));
        const existing=node('div'),remaining=node('p');remaining.textContent='เก็บไว้ '+item.models.length+' โมเดล';
        for(const model of item.models){
          const label=node('label'),check=node('input');check.type='checkbox';check.dataset.curatedRemove=model.id;
          check.onchange=()=>{if(check.checked)remove.add(model.id);else remove.delete(model.id);remaining.textContent='เก็บไว้ '+retained().length+' โมเดล · นำออก '+remove.size+' โมเดล';};
          label.append(check,document.createTextNode(' นำออก · '+model.name));existing.append(label);
        }
        const {extra,load,includeLabel}=additionalCandidates(item,preparation,retained,true);
        preparation.append(node('summary',item.can_edit_models===true?'แก้รายชื่อโมเดล Vol. 2':'แก้รายชื่อ Presentation'),node('p',item.can_edit_models===true?'ติ๊กคนที่จะนำออก หรือเลือกคนใหม่เพิ่ม แล้วบันทึก · ใช้ลิงก์เดิม · ไม่นับรอบขอปรับ · ★ ของคนที่นำออกจะหายไป · แก้ได้จนกว่าจะมีคนส่งคำตอบกลับ':'ติ๊กคนที่จะนำออก หรือเลือกคนใหม่เพิ่ม แล้วบันทึก · ใช้ลิงก์เดิม · ไม่ใช้รอบขอปรับของลูกค้า'),existing,remaining,includeLabel,load,extra,send);
        send.onclick=()=>{
          const candidates=selectedCandidates(extra),error=candidateError(candidates,retained());
          if(error||(!candidates.length&&!remove.size)){status.textContent=error||'เลือกคนที่จะนำออกหรือเพิ่มคนใหม่ก่อนบันทึก';return;}
          if(!retained().length&&!candidates.length){status.textContent='ต้องเหลืออย่างน้อย 1 โมเดลใน Presentation';return;}
          perform(saveAction,operation(saveAction,{candidates,...(remove.size?{remove_model_ids:[...remove]}:{})}));
        };
        result.append(preparation);
        if(autoAddPending&&section.dataset.jbIntent!=='volume'){autoAddPending=false;preparation.open=true;queueMicrotask(()=>{if(preparation.isConnected)load.click();});}
      }
      if(!rounds.pending)return;
      const revision=node('section'),note=node('textarea'),send=node('button','ส่งตัวเลือก / โจทย์รอบใหม่');
      revision.className='curated-revision';revision.dataset.curatedRevision=rounds.pending.id;
      const {extra,load,includeLabel}=additionalCandidates(item,revision,()=>additions.length?additions:item.models);
      note.maxLength=2000;note.value=item.brief?.details||'';send.type='button';send.className='curated-primary';
      revision.append(node('h4','คำขอปรับรอบที่ '+rounds.pending.round+' / '+rounds.limit),node('p',rounds.pending.note||'ลูกค้าขอให้ปรับตัวเลือก'),node('small','เพิ่มเฉพาะรูปและชื่อที่ตรวจแล้วพร้อมสิทธิ์แชร์ทั้งกลุ่ม · ตัวเลือกเดิมยังอยู่'),includeLabel,load,extra,field('ปรับโจทย์รอบนี้ (ถ้าต้องการ)',note));
      send.onclick=()=>{
        const candidates=selectedCandidates(extra),error=candidateError(candidates,additions.length?additions:item.models),briefChanged=note.value.trim()!==(item.brief?.details||'');
        if(error){status.textContent=error;return;}
        if((!candidates.length&&!briefChanged)||!note.value.trim()){status.textContent='เลือกโมเดลเพิ่มหรือปรับโจทย์ก่อนส่งรอบใหม่';return;}
        const payload={revision_request_id:rounds.pending.id,candidates,...(briefChanged?{brief:{...item.brief,details:note.value.trim()}}:{})};
        perform('fulfill_revision',operation('fulfill_revision',payload));
      };
      revision.append(node('p','เมื่อส่งรอบใหม่ ลูกค้าและเพื่อนจะทบทวนก่อนส่งคำตอบอีกครั้ง · คิวยังต้องยืนยัน'),send);result.append(revision);
    }
    function show(item){
      currentItem=item;result.replaceChildren();delete area.dataset.jbPickerFocus;heading.textContent='Curated Selection';
      if(jobBoard){
        list.closest('#jb-review')?.dispatchEvent(new CustomEvent('mmd-job-board-presentation-state',{detail:{job:section.dataset.sourceJob,context:item?.can_append_volume&&item.source_job_id===section.dataset.sourceJob?volumeContext(item):null,refs:(item?.models||[]).filter(m=>m.job_id===section.dataset.sourceJob).map(m=>m.application_ref)}}));
        // Once an existing active presentation is known, the original matching
        // list is redundant: its candidates belong only in the add/revise panel.
        const keepInitial=item?.state==='revoked'&&item?.can_reissue===true;
        for(const el of panel.children)if(el!==area)el.hidden=!!item&&!keepInitial;
      }
      if(!item){
        status.textContent=section.dataset.jbIntent==='volume'?'ไม่พบ Presentation เดิม จึงไม่สามารถเพิ่ม Vol. 2 ได้':'ยังไม่ได้สร้าง Presentation';
        if(section.dataset.jbIntent==='volume'){form.hidden=true;prepare.hidden=true;generate.hidden=true;}
        return;
      }
      const open=item.state==='active'&&item.request_active!==false&&Date.parse(item.expires_at)>Date.now();
      status.textContent=item.finalization?'ลูกค้า Final แล้ว · ดูผลการเลือกที่ยืนยันแล้ว':open?'ชุดเสนอ '+item.models.length+' โมเดล'+(item.can_prepare_candidates===true?' · แก้รายชื่อได้ก่อนเริ่มเลือก':''):'ปิดหรือหมดอายุแล้ว · ยังดูคำตอบที่ได้รับได้';
      form.hidden=true;prepare.hidden=true;generate.hidden=true;
      const picked=handoffFor(section);
      if(!manageOnly&&picked&&item.state==='revoked'&&item.can_reissue===true&&item.source_job_id===picked.job){
        const issue=node('button','ออกลิงก์ใหม่จากผู้ผ่านเข้ารอบ');
        issue.type='button';issue.className='curated-primary';issue.dataset.curatedReissue='true';
        issue.onclick=()=>{
          const candidates=selectedCandidates(panel),error=candidateError(candidates);
          if(error){status.textContent=error;return;}
          const refs=new Set(candidates.map(c=>c.application_ref));
          if(refs.size!==picked.refs.size||candidates.length!==refs.size||candidates.some(c=>c.job_id!==picked.job||!picked.refs.has(c.application_ref))){
            status.textContent='ตรวจรายชื่อและเลือกรูปให้ครบทุกคนที่ผ่านเข้ารอบ';return;
          }
          if(window.confirm('ออกลิงก์ใหม่สำหรับ '+candidates.length+' คน โดยใช้โจทย์ ราคา และกำหนดตอบเดิม? ลิงก์เก่าจะยังปิดอยู่'))perform('reissue',{expected_revision:item.revision,candidates});
        };
        result.append(node('p','ใช้โจทย์ ราคา และกำหนดตอบเดิม · ลิงก์เดิมยังปิดอยู่'),issue);
      }
      const total=item.summary?.total||item.participants?.length||0,submitted=item.summary?.submitted||0;
      result.append(node('h4',item.brief?.title||'ผลการเลือก'),node('p','ส่งแล้ว '+submitted+' / '+total+' คน · ยังรอ '+(total-submitted)+' คน'),node('small','ลิงก์หมดอายุ '+when(item.expires_at)+' (เวลาไทย)'));
      const models=node('details'),modelList=node('ol');models.dataset.curatedModels='true';
      for(const model of item.models)modelList.append(node('li',(item.models.some(m=>m.volume===2)?(model.volume===2?'Vol. 2 · ':'Vol. 1 · '):'')+model.name));
      models.append(node('summary','โมเดลในชุดนี้ · '+item.models.length+' โมเดล'),modelList);result.append(models);
      showSettings(item,open&&!item.finalization);
      if(section.dataset.jbIntent==='volume'&&!item.can_append_volume&&autoAddPending){
        autoAddPending=false;status.textContent='ไม่สามารถเพิ่ม Vol. 2 ในสถานะปัจจุบันได้ · ตรวจผลการเลือกเดิมก่อน ไม่ได้แก้ชุดเดิม';
      }
      const brief=node('details');brief.append(node('summary','ดูโจทย์ที่ใช้เลือก'),node('pre',item.brief?.details||''));result.append(brief);
      const ranking=item.summary?.ranking||[];
      if(ranking.length){
        const ranked=node('ol');for(const row of ranking)if(row.votes>0||row.interest_stars>0)ranked.append(node('li',row.name+' · '+row.votes+' คนเลือก · อันดับแรก '+row.first_choices+' คน'+(row.interest_stars?' · ★ สนใจ '+row.interest_stars+' คน':'')));
        if(ranked.childElementCount)result.append(node('h4','ผลเลือกและความสนใจ'),ranked);
      }
      const group=node('div');group.className='curated-people';
      for(const person of item.participants||[]){
        const box=node('section');box.className='curated-person';
        box.append(node('h4',person.label+(person.role==='primary'?' · ลูกค้าหลัก':'')),node('p',({pending:'ยังไม่เริ่มส่ง',draft:'บันทึกร่างแล้ว · ยังไม่ส่ง',submitted:'ส่งคำตอบแล้ว'})[person.status]||'รอคำตอบ'));
        const profile=person.profile,reportedName=typeof profile?.nickname==='string'?profile.nickname.trim():'',reportedContact=profile?.contactPermission===true&&typeof profile.contact==='string'?profile.contact.trim():'';
        if(profile?.source==='self_reported'&&profile.purpose==='this_request'&&(reportedName||reportedContact)){
          const reported=node('div');reported.dataset.curatedProfile=person.id;
          if(reportedName)reported.append(node('p','ชื่อที่แจ้ง · '+reportedName));
          reported.append(node('small',(person.role==='primary'?'ลูกค้าหลัก':'เพื่อนของลูกค้า')+'ใน Presentation นี้ · กรอกเอง ยังไม่ยืนยันตัวตน / ไม่ใช่ Per Rename · ใช้เฉพาะคำขอนี้'));
          if(reportedContact)reported.append(node('p','ติดต่อเรื่องคำขอนี้ · '+reportedContact));
          box.append(reported);
        }
        if(person.needsReview){const changed=node('p','มีตัวเลือกหรือวันงานใหม่ · รอทบทวนและส่งคำตอบอีกครั้ง');changed.className='curated-review-needed';box.append(changed);}
        if(person.brief)box.append(node('p','โจทย์ส่วนตัว · '+person.brief));
        const starred=(person.starredModelIds||[]).map(id=>item.models.find(m=>m.id===id)?.name).filter(Boolean);
        if(starred.length)box.append(node('p','★ สนใจ · '+starred.join(', ')+' · ยังไม่ใช่ผล Final'));
        if(!item.finalization&&person.queueRequest?.state==='TBC'&&Date.parse(person.queueRequest.expiresAt)>Date.now()&&person.queueRequest.selectionVersion===item.selectionVersion){
          const names=person.queueRequest.modelIds.map(id=>item.models.find(m=>m.id===id)?.name).filter(Boolean),tbc=node('p','TBC · ขอเช็กคิว '+names.join(', ')+' · รอยืนยัน ไม่ใช่การจอง · ถึง '+when(person.queueRequest.expiresAt));
          tbc.className='curated-tbc';box.append(tbc);
        }
        if(person.response){
          if(person.needsReview)box.append(node('small','คำตอบรอบก่อน · ยังไม่นับในผลรอบนี้'));
          if(person.response.noMatch)box.append(node('p','ยังไม่มีคนที่ตรงโจทย์'));
          else {const chosen=node('ol');for(const id of person.response.modelIds||[])chosen.append(node('li',item.models.find(m=>m.id===id)?.name||'โปรไฟล์ที่เลือก'));box.append(chosen);}
          if(person.response.note)box.append(node('p',person.response.note));
        }
        if(open){
          const rotate=node('button','ออกลิงก์ใหม่ให้ '+person.label);rotate.type='button';
          rotate.onclick=()=>{if(window.confirm('ออกลิงก์ใหม่ให้ '+person.label+'? ลิงก์เดิมของคนนี้จะหยุดใช้ แต่คำตอบเดิมยังอยู่'))perform('rotate_link',{participant_id:person.id});};box.append(rotate);
        }
        group.append(box);
      }
      result.append(group,node('p','นับคะแนนจากคำตอบที่ส่งแล้วเท่านั้น · ผลเลือกใช้ประกอบการคัดสรร ยังไม่ใช่การยืนยันจอง'));
      if(item.payment){
        const names=item.payment.model_ids.map(id=>item.models.find(m=>m.id===id)?.name).filter(Boolean);
        result.append(node('h4','ใบแจ้งยอดสำหรับลูกค้าหลัก'),node('p',item.payment.session_id+' · '+names.join(', ')),node('p','มัดจำ 20% / ยอดที่เหลือ 80% · เมื่อลูกค้าหลักส่งผลเลือกตรงชุดนี้ ระบบอ่านสถานะจริงก่อนเปิด Checkout'));
      }else if(open){
        const payment=node('details'),paymentForm=node('div');
        payment.append(node('summary','ผูกใบแจ้งยอด 20% / 80% ให้ลูกค้าหลัก'));
        paymentForm.append(node('p','ใช้รหัสงานจากใบแจ้งยอดที่ออกให้ลูกค้าหลักแล้ว เลือกโมเดลที่ใบแจ้งยอดครอบคลุม เมื่อลูกค้าเลือกตรงชุดนี้ จะเปิดชำระมัดจำได้ทันที'));
        const session=node('input');session.maxLength=180;session.autocomplete='off';paymentForm.append(field('รหัสงานจากใบแจ้งยอด',session));
        const covered=[];
        for(const model of item.models){const checked=node('input');checked.type='checkbox';checked.style.width='auto';const label=node('label');label.append(checked,document.createTextNode(' '+model.name));paymentForm.append(label);covered.push({id:model.id,checked});}
        const approved=node('input');approved.type='checkbox';approved.style.width='auto';
        const approval=node('label');approval.append(approved,document.createTextNode(' ตรวจแล้วว่าใบแจ้งยอดเป็นของลูกค้าหลักงานนี้ และตรงกับโมเดลที่เลือก'));
        const attach=node('button','ตรวจยอดและผูกใบแจ้งยอด');attach.type='button';
        attach.onclick=()=>{const modelIds=covered.filter(x=>x.checked.checked).map(x=>x.id);if(!session.value.trim()||!modelIds.length||!approved.checked){status.textContent='กรอกรหัสงาน เลือกโมเดล และยืนยันใบแจ้งยอดให้ครบ';return;}perform('attach_payment',{session_id:session.value.trim(),payable_model_ids:modelIds,reviewed:true});};
        paymentForm.append(approval,attach);payment.append(paymentForm);result.append(payment);
      }
      // Only the explicit Job Board Vol. 2 draft enters this focused picker.
      // Keep every existing result and owner control mounted in a disclosure.
      if(jobBoard&&section.dataset.jbIntent==='volume'&&item.can_append_volume===true){
        const volume=result.querySelector('[data-curated-volume]'),intro=result.querySelector('[data-jb-volume-intro]');
        if(volume&&intro){
          area.dataset.jbPickerFocus='true';heading.textContent='Present Picker · Revise 2';
          const secondary=node('details');secondary.className='jb-picker-secondary';
          secondary.append(node('summary','รายละเอียด Present / ผลเลือกเดิม'));
          for(const child of [...result.children])if(child!==intro&&child!==volume)secondary.append(child);
          result.prepend(intro,volume);result.append(secondary);
        }
      }
    }
    async function perform(action,payload={}){
      if(busy)return;busy=true;
      for(const b of area.querySelectorAll('button'))b.disabled=true;
      try{
        status.textContent='กำลังดำเนินการ…';const data=await call(action,payload);
        // Keep an operation ID only while its result is uncertain. A later
        // intentional return to a prior deadline must be a new operation.
        for(const [key,id] of operationIds)if(id===payload.operation_id)operationIds.delete(key);
        if(action==='reissue'){invitationMap.clear();links.replaceChildren();}show(data.item);if(data.invitations)showInvitations(data.invitations);if(action==='revoke'){invitationMap.clear();links.replaceChildren();}
      }
      catch(error){status.textContent=error.message;}
      finally{busy=false;for(const b of area.querySelectorAll('button'))b.disabled=false;revoke.disabled=!currentItem||currentItem.state!=='active';}
    }
    generate.onclick=()=>{
      const candidates=selectedCandidates(panel),error=candidateError(candidates);
      if(!candidates.length||error){status.textContent=error||'เลือกรูป ตรวจชื่อ และยืนยันหลักฐานสิทธิ์เสนอแก่ผู้เลือกทั้งกลุ่ม';return;}
      const participants=participantFields.slice(0,Number(count.value)).map(p=>({label:p.label.value.trim(),brief:p.brief.value.trim(),role:p.primary.checked?'primary':'participant'}));
      if(!title.value.trim()||!details.value.trim()||participants.some(p=>!p.label)||new Set(participants.map(p=>p.label.toLowerCase())).size!==participants.length){status.textContent='กรอกชื่อ Presentation โจทย์ และชื่อเรียกผู้เลือกให้ครบโดยไม่ซ้ำกัน';return;}
      try{perform('generate',{candidates,brief:{title:title.value.trim(),details:details.value.trim(),selection_limit:Number(limit.value)},participants,...newTiming.read()});}catch(error){status.textContent=error.message;}
    };
    inspect.onclick=()=>perform('inspect');
    revoke.onclick=()=>{if(window.confirm('ปิดลิงก์ของผู้เลือกทุกคน? คำตอบที่ได้รับยังเก็บไว้'))perform('revoke');};
    if(manageOnly||handoffFor(section))perform('inspect');
  }

  list.addEventListener('click', async event => {
    const manage=event.target.closest('[data-presentation-manage]');
    if(manage){
      const section=manage.closest('[data-curated-manage]'),panel=section.querySelector('[data-curated-panel]');
      panel.replaceChildren();presentationControls(section,panel,true);return;
    }
    const start = event.target.closest('[data-start]');
    if (!start) return;
    const section = start.closest('[data-matching]');
    const panel = section.querySelector('[data-panel]');
    const selected=handoffFor(section);
    if(jobBoard&&!selected)return;
    const includeClosed = section.querySelector('[data-include-closed]')?.checked === true||!!selected;
    const status = node('p', 'กำลังค้นหาประกาศรับสมัคร…');
    status.setAttribute('role', 'status');
    panel.replaceChildren(status);
    start.disabled = true;
    try {
      const {jobs,rows:allRows,linkedJob}=await matchedApplicants(section,includeClosed,text=>{status.textContent=text;},()=>panel.isConnected);
      const rows=selected?allRows.filter(row=>row.job_id===selected.job&&selected.refs.has(row.application_ref)):allRows;
      if (!panel.isConnected) return;
      if (!jobs.size) { status.textContent = 'ยังไม่มีประกาศรับสมัครที่เข้าเงื่อนไขสำหรับคำขอประเภทนี้'; return; }
      status.textContent = rows.length
        ? 'พบ ' + rows.length + ' ใบสมัครจากประกาศที่ตรวจ ' + jobs.size + ' ประกาศ · แสดงประกาศที่เปิดอยู่ก่อน แล้วตามเวลาที่แจ้งและย่าน'
        : 'ตรวจแล้ว ' + jobs.size + ' ประกาศ ยังไม่มีใบสมัครที่เข้าเงื่อนไข';
      if (rows.length) {
        const results = node('ol');
        const allowPresentation=section.dataset.audience==='public'&&(!jobBoard||!!selected);
        for (const row of rows) results.append(renderMatch(row,allowPresentation));
        panel.append(node('p', 'ตรวจสเปก รูป ขอบเขตงาน ความพร้อม และยืนยันเรทกับผู้สมัครก่อนเสนอให้ลูกค้า โปรไฟล์เก่าไม่ถือว่ายังว่างโดยอัตโนมัติ'), results);compactMatchReview(results);
        if(selected){status.textContent='ผ่านเข้ารอบจาก Job Board '+rows.length+' / '+selected.refs.size+' คน · '+prepareCandidateSet(panel)+' · ตรวจชื่อ รูป และสิทธิ์ก่อนสร้างลิงก์';}
        if(allowPresentation) presentationControls(section,panel,false,linkedJob);
      } else if(jobBoard&&selected) presentationControls(section,panel,true,linkedJob);
    } catch (error) {
      status.textContent = error.message;
    } finally {
      start.disabled = false;
    }
  });
  if(handoff){const launch=()=>{const sections=[...list.querySelectorAll('[data-matching]')].filter(section=>handoffFor(section));if(sections.length!==1)return false;sections[0].querySelector('[data-start]')?.click();return true;};if(!launch()){const observer=new MutationObserver(()=>{if(launch())observer.disconnect();});observer.observe(list,{childList:true,subtree:true});}}
})();`;
