// Installed on the internal request queue. Event delegation survives its search refresh.
export const applicantMatchingScript = String.raw`
(() => {
  const list = document.getElementById('list');
  const node = (tag, text) => {
    const element = document.createElement(tag);
    if (text) element.textContent = text;
    return element;
  };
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

  function renderMatch(row, allowPresentation) {
    const li = node('li');
    const time = row.available_at ? row.available_at.slice(0, 16).replace('T', ' ') + ' น. (ไทย)' : 'ต้องยืนยันเวลา';
    const profile = [row.age ? 'อายุ ' + row.age + ' ปี' : '', row.height_cm ? 'สูง ' + row.height_cm + ' ซม.' : '', row.weight_kg ? 'น้ำหนัก ' + row.weight_kg + ' กก.' : ''].filter(Boolean).join(' · ');
    li.append(node('strong', row.nickname || 'ไม่ระบุชื่อ'),
      node('p', profile || 'ยังไม่มีอายุ / ส่วนสูง / น้ำหนักที่ยืนยันได้'),
      node('p', (row.historical ? 'โปรไฟล์จากประกาศที่ปิดแล้ว · ต้องยืนยันความพร้อมใหม่' : 'ข้อมูลเวลาที่แจ้ง · ต้องยืนยันความพร้อม') + ' · ' + time),
      node('p', 'พื้นที่ที่เคยแจ้ง · ' + (row.area || 'ไม่ระบุย่าน') +
        ' · ' + (row.area_matches ? 'ตรงย่านที่ขอ' : 'ต้องยืนยันพื้นที่')),
      node('p', 'งานที่รับได้ · ' + (row.work_scope || 'ต้องสอบถาม')),
      node('small', row.job_title + ' · ' + row.application_ref));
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
      review.dataset.curatedCandidate='true';
      review.dataset.job=row.job_id;review.dataset.application=row.application_ref;
      review.append(node('legend','รูปที่อนุมัติเพื่อเสนอในคำขอนี้'));
      const name=node('input');name.type='text';name.maxLength=80;name.value=row.nickname||'';name.dataset.curatedName='true';name.setAttribute('aria-label','ชื่อที่อนุญาตให้แสดง');review.append(name);
      for(const slot of row.media_slots.filter(x=>x>=1&&x<=8)){
        const l=node('label'),cb=node('input');cb.type='checkbox';cb.dataset.curatedSlot=String(slot);l.append(cb,document.createTextNode(' รูป '+slot));review.append(l);
      }
      const checked=node('input');checked.type='checkbox';checked.dataset.curatedReviewed='true';
      const reviewLabel=node('label');reviewLabel.append(checked,document.createTextNode(' ประเมินแล้ว · ตรวจรูปและชื่อที่แสดงว่าเหมาะกับคำขอนี้ ไม่มีข้อมูลติดต่อส่วนตัว'));review.append(reviewLabel);
      const guest=node('input');guest.type='checkbox';guest.dataset.curatedGuest='true';
      const guestLabel=node('label');guestLabel.append(guest,document.createTextNode(' ได้รับอนุญาตเพิ่มเติมให้ลูกค้าแชร์รูปที่เลือกกับเพื่อน'));review.append(guestLabel);
      const consent=node('input');consent.type='text';consent.maxLength=160;consent.placeholder='อ้างอิงหลักฐานสิทธิ์แชร์ (ไม่ใส่ข้อมูลส่วนตัว)';consent.dataset.curatedGuestRef='true';consent.hidden=true;guest.addEventListener('change',()=>{consent.hidden=!guest.checked});review.append(consent);
      li.append(review);
    }
    return li;
  }

  function presentationControls(section,panel){
    const area=node('section'),status=node('p'),generate=node('button','สร้าง Presentation จากรูปที่อนุมัติ'),inspect=node('button','ตรวจผลการเลือก'),revoke=node('button','ปิด Presentation');
    for(const button of [generate,inspect,revoke])button.type='button';
    status.setAttribute('role','status');area.append(node('h3','Curated Selection'),node('p','เลือกเฉพาะรูปที่ตรวจแล้ว ไม่เกิน 4 รูปต่อคน / 20 รูปรวม · ลิงก์หมดอายุ 3 วัน'),generate,inspect,revoke,status);
    const result=node('div');area.append(result);panel.append(area);
    const endpoint='/v1/admin/model-selections/curated',record_id=section.dataset.record;
    async function call(action,candidates){
      const res=await fetch(action==='inspect'?endpoint+'?record_id='+encodeURIComponent(record_id):endpoint,{
        method:action==='inspect'?'GET':'POST',credentials:'same-origin',cache:'no-store',...(action==='inspect'?{}:{headers:{'content-type':'application/json'},body:JSON.stringify({action,record_id,candidates})})
      });
      const data=await res.json();if(!res.ok||!data.ok)throw Error(data.error||'presentation_unavailable');return data.item;
    }
    function show(item){
      result.replaceChildren();
      if(!item){status.textContent='ยังไม่ได้สร้าง Presentation';return;}
      status.textContent=item.state==='active'?'สร้าง Presentation แล้ว':'ปิด Presentation แล้ว';
      if(item.state==='active'&&typeof item.presentation_url==='string'&&item.presentation_url.startsWith('/partner/models?curated=member#r=')){
        const a=node('a','เปิด Presentation (ต้องใช้บัญชีลูกค้า)');a.href=item.presentation_url;result.append(a);
        const copy=node('button','คัดลอกลิงก์ลูกค้า');copy.type='button';copy.onclick=async()=>{try{await navigator.clipboard.writeText(new URL(item.presentation_url,location.origin).href);status.textContent='คัดลอกลิงก์แล้ว'}catch{status.textContent='คัดลอกไม่ได้ กรุณาคัดลอกจากลิงก์'}};result.append(copy);
      }
      result.append(node('p','ลูกค้าเลือก: '+(item.selected_names||[]).join(', ')),node('p','ความคิดเห็นจากเพื่อน '+(item.friend_feedback_count||0)+' รายการ'));
      for(const g of item.guests||[]){
        const names=(g.feedback?.modelIds||[]).map(id=>item.models.find(m=>m.id===id)?.name).filter(Boolean);
        result.append(node('p',names.join(', ')+' · '+(g.feedback?.note||'')));
      }
    }
    async function perform(action,candidates){
      for(const b of [generate,inspect,revoke])b.disabled=true;
      try{status.textContent='กำลังดำเนินการ…';show(await call(action,candidates));}
      catch(error){status.textContent=error.message;}
      finally{for(const b of [generate,inspect,revoke])b.disabled=false;}
    }
    generate.onclick=()=>{
      const candidates=[...panel.querySelectorAll('[data-curated-candidate]')].map(el=>({
        job_id:el.dataset.job,application_ref:el.dataset.application,slots:[...el.querySelectorAll('[data-curated-slot]:checked')].map(x=>Number(x.dataset.curatedSlot)),
        display_name:el.querySelector('[data-curated-name]').value,reviewed:el.querySelector('[data-curated-reviewed]').checked,
        guest_share:el.querySelector('[data-curated-guest]').checked,guest_consent_reference:el.querySelector('[data-curated-guest-ref]').value
      })).filter(x=>x.slots.length);
      if(!candidates.length||candidates.some(x=>!x.reviewed||!x.display_name.trim()||(x.guest_share&&!x.guest_consent_reference.trim()))){status.textContent='เลือกรูป ยืนยันการประเมิน และกรอกหลักฐานสิทธิ์แชร์ (ถ้าเปิดแชร์)';return;}
      perform('generate',candidates);
    };
    inspect.onclick=()=>perform('inspect');
    revoke.onclick=()=>{if(window.confirm('ปิดการเข้าถึงของลูกค้าและเพื่อนทั้งหมด?'))perform('revoke');};
  }

  list.addEventListener('click', async event => {
    const start = event.target.closest('[data-start]');
    if (!start) return;
    const section = start.closest('[data-matching]');
    const panel = section.querySelector('[data-panel]');
    const includeClosed = section.querySelector('[data-include-closed]')?.checked === true;
    const status = node('p', 'กำลังค้นหาประกาศรับสมัคร…');
    status.setAttribute('role', 'status');
    panel.replaceChildren(status);
    start.disabled = true;
    try {
      const jobs = new Map();
      await pages(new URL('/v1/admin/jobs/broadcast?limit=50', location.origin), page => {
        for (const job of page.jobs) {
          if ((job.status === 'published' || (includeClosed && job.status === 'closed')) && job.public?.listing_kind === 'recruitment' &&
              job.public.world === section.dataset.audience) jobs.set(job.id, job.public.title || job.id);
        }
      });
      if (!panel.isConnected) return;
      if (!jobs.size) { status.textContent = 'ยังไม่มีประกาศรับสมัครที่เข้าเงื่อนไขสำหรับคำขอประเภทนี้'; return; }
      const rows = [];
      for (const [id, title] of jobs) {
        if (!panel.isConnected) return;
        status.textContent = 'กำลังเทียบผู้สมัครจาก ' + title;
        const url = new URL('/v1/admin/my-mmd/your-request', location.origin);
        url.searchParams.set('match_record', section.dataset.record);
        url.searchParams.set('job', id);
        if (includeClosed) url.searchParams.set('include_closed', '1');
        await pages(url, page => {
          for (const row of page.matches) rows.push({ ...row, job_id: id, job_title: title });
        });
      }
      rows.sort((a, b) => Number(!!a.historical) - Number(!!b.historical) || b.rank - a.rank || a.job_id.localeCompare(b.job_id) || a.application_ref.localeCompare(b.application_ref));
      status.textContent = rows.length
        ? 'พบ ' + rows.length + ' ใบสมัครจากประกาศที่ตรวจ ' + jobs.size + ' ประกาศ · แสดงประกาศที่เปิดอยู่ก่อน แล้วตามเวลาที่แจ้งและย่าน'
        : 'ตรวจแล้ว ' + jobs.size + ' ประกาศ ยังไม่มีใบสมัครที่เข้าเงื่อนไข';
      if (rows.length) {
        const results = node('ol');
        const allowPresentation=section.dataset.audience==='public';
        for (const row of rows) results.append(renderMatch(row,allowPresentation));
        panel.append(node('p', 'ตรวจสเปก รูป ขอบเขตงาน ความพร้อม และยืนยันเรทกับผู้สมัครก่อนเสนอให้ลูกค้า โปรไฟล์เก่าไม่ถือว่ายังว่างโดยอัตโนมัติ'), results);
        if(allowPresentation) presentationControls(section,panel);
      }
    } catch (error) {
      status.textContent = error.message;
    } finally {
      start.disabled = false;
    }
  });
})();`;
