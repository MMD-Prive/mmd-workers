(function () {
  'use strict';
  const base = '/v1/admin/compcards';
  const key = name => String(name||'').normalize('NFKC').toLowerCase()
    .replace(/\.(png|jpe?g|webp|pdf)$/i,'').replace(/comp[ -]?card/g,'').replace(/[\s._-]+/g,'');
  async function get(path, params={}, binary=false) {
    const response = await fetch(base+path+'?'+new URLSearchParams(params), {
      cache:'no-store', credentials:'same-origin', redirect:'error', signal:AbortSignal.timeout(30000)
    });
    if (!response.ok) throw Error('อ่านข้อมูลไม่ได้ ('+response.status+') ตรวจสิทธิ์ Drive และคลังการ์ด');
    if (binary) return response.blob();
    const data = await response.json();
    if (!data.ok) throw Error('โหลดข้อมูลไม่ครบ');
    return data;
  }
  async function pages(path, params, field='items') {
    const all = [], seen = new Set();
    let cursor = '';
    do {
      if (seen.has(cursor)) throw Error('พบหน้าข้อมูลซ้ำ');
      seen.add(cursor);
      const page = await get(path,{...params,cursor});
      all.push(...page[field]);
      cursor = page.next_cursor;
    } while (cursor);
    return all;
  }
  async function index() {
    const models = await pages('/backfill',{kind:'models'});
    const intakes = await pages('/backfill',{kind:'intake'});
    const cards = await pages('/backfill',{kind:'cards'});
    const library = await pages('',{});
    const linked = new Set(), suspects = new Set(), names = new Set();
    for (const c of library) {
      if (c.model_id) (c.status==='linked'?linked:suspects).add(c.model_id);
      for (const n of [c.name,c.model_name,c.original_name,...(c.aliases||[])]) if (n) names.add(key(n));
    }
    for (const c of cards) {
      c.ids.forEach(id=>suspects.add(id));
      if (c.name) names.add(key(c.name));
    }
    intakes.sort((a,b)=>b.date.localeCompare(a.date));
    return {models,intakes,linked,suspects,names};
  }
  function classify(row, db) {
    const matches = db.models.filter(m=>m.folder===row.folder);
    if (matches.length!==1) return ['Needs Info',matches.length?'มีหลาย Model ID':'ยังไม่เชื่อม Model ID'];
    const m = matches[0];
    if (db.linked.has(m.id)) return ['Completed','มีการ์ดเชื่อมแล้ว'];
    const work = db.intakes.find(i=>i.model===m.id);
    if (work) return ['Review','มีงาน Studio เดิม',work.id];
    if (row.card || db.suspects.has(m.id) || db.names.has(key(m.name)) || db.names.has(key(row.name)))
      return ['Needs Info','ตรวจการ์ดเดิมก่อน'];
    if (!m.ready || m.world!==row.world) return ['Needs Info','ตรวจข้อมูลและประเภทใน Models'];
    if (!row.photos.length) return ['Needs Info','ไม่มีรูปที่รองรับในช่วงนี้'];
    return ['Ready',m.name,m.id];
  }
  function sourceTime(file, until) {
    return Math.max(...[file.created_at,file.updated_at].map(Date.parse).filter(t=>t<until));
  }
  function mount(form, usePhoto) {
    const panel = document.createElement('details');
    panel.className='sf-details';
    panel.innerHTML='<summary>Backfill Queue · ทำการ์ดย้อนหลัง</summary><div class="sf-details-body sf-form-grid">'+
      '<label class="sf-field">Standard Package<input type="text" placeholder="ลิงก์โฟลเดอร์ Google Drive"></label>'+
      '<label class="sf-field">MMD Travel Models<input type="text" placeholder="ลิงก์โฟลเดอร์ Google Drive"></label>'+
      '<label class="sf-field">ตั้งแต่ (เวลาไทย)<input type="date" value="2026-06-17"></label>'+
      '<label class="sf-field">ถึง<input type="date" value="2026-12-17"></label>'+
      '<button class="sf-button" type="button">สแกนรูปใน Drive</button><select aria-label="สถานะคิว"><option>ทั้งหมด</option><option>Ready</option><option>Needs Info</option><option>Review</option><option>Completed</option></select>'+
      '<p role="status"></p><div style="grid-column:1/-1;overflow-wrap:anywhere"></div></div>';
    form.before(panel);
    const [standard,travel,start,end]=panel.querySelectorAll('input');
    const scan=panel.querySelector('button'), filter=panel.querySelector('select'), note=panel.querySelector('p');
    const list=panel.lastElementChild.lastElementChild;
    let db, rows=[], running=false, paused=false, pending=[], seen, from, until;
    const folderId = input => input.value.trim().match(/^(?:https:\/\/drive\.google\.com\/drive\/(?:u\/\d+\/)?folders\/)?([\w-]{10,180})(?:[?#].*)?$/)?.[1];
    const report = error => { note.textContent=error.message; };
    panel.addEventListener('toggle',async()=>{
      if (!panel.open || running || standard.value || travel.value) return;
      try {
        const {drive_roots}=await get('/config');
        if (running) return;
        for (const root of drive_roots) {
          if (root.name==='Standard Package' && !standard.value) standard.value=root.id;
          if (root.name==='MMD Travel Models' && !travel.value) travel.value=root.id;
        }
      } catch(error) { report(error); }
    });
    function draw() {
      list.replaceChildren();
      const counts={};
      for (const row of rows.sort((a,b)=>b.time-a.time)) {
        const [status,reason,id]=classify(row,db);
        counts[status]=(counts[status]||0)+1;
        if (filter.selectedIndex && filter.value!==status) continue;
        const line=document.createElement('section');
        line.className='sf-panel';
        const link=document.createElement('a');
        link.href='https://drive.google.com/drive/folders/'+row.folder;
        link.target='_blank'; link.rel='noreferrer'; link.textContent=row.name;
        const info=document.createElement('p');
        info.textContent=[row.world==='public'?'Travel':'Standard',new Date(row.time).toLocaleDateString('th-TH',{timeZone:'Asia/Bangkok'}),status,reason].join(' · ');
        line.append(link,info);
        if (status==='Review') {
          const resume=document.createElement('a');
          resume.href='/internal/admin/studio/review?intake_id='+encodeURIComponent(id);
          resume.textContent='เปิดงานเดิม'; resume.target='_blank'; resume.rel='noopener'; line.append(resume);
        }
        if (status==='Ready' && !pending.length && !running) {
          const choose=document.createElement('select');
          choose.setAttribute('aria-label','รูปของ '+row.name);
          for (const photo of row.photos) choose.add(new Option(photo.name,photo.id));
          const button=document.createElement('button');
          button.type='button'; button.className='sf-button'; button.textContent='เปิดใน Upload';
          button.onclick=async()=>{
            if (running || pending.length) return;
            running=true; panel.querySelectorAll("input,select").forEach(i=>i.disabled=true); scan.disabled=true; button.disabled=true;
            try {
              const photo=row.photos[choose.selectedIndex];
              db=await index();
              const check=classify(row,db);
              if (check[0]!=='Ready'||check[2]!==id) throw Error('ข้อมูลเปลี่ยนแล้ว กรุณาตรวจคิวอีกครั้ง');
              const files=await pages('/drive',{folder_id:row.folder},'files');
              if (files.some(f=>/comp[ _-]?card/i.test(f.name)) || !files.some(f=>f.id===photo.id && f.updated_at===photo.updated_at)) throw Error('รูปเปลี่ยนแล้ว กรุณาสแกนใหม่');
              const blob=await get('/drive/file',{file_id:photo.id},true);
              if (blob.type!==photo.content_type || !blob.size || blob.size>12582912) throw Error('ตรวจไฟล์รูปอีกครั้ง');
              await usePhoto({...row,id},new File([blob],photo.name,{type:blob.type}));
            } catch(error) { report(error); }
            finally { running=false; panel.querySelectorAll("input,select").forEach(i=>i.disabled=false); scan.disabled=false; button.disabled=false; }
          };
          line.append(choose,button);
        }
        list.append(line);
      }
      note.textContent=rows.length+' โฟลเดอร์ · '+Object.entries(counts).map(([s,n])=>s+' '+n).join(' · ')+(pending.length?' · เหลือสแกน '+pending.length:'');
    }
    filter.onchange=draw;
    scan.onclick=async()=>{
      if (running) { paused=true; return; }
      running=true; paused=false; panel.querySelectorAll("input").forEach(i=>i.disabled=true); scan.textContent='พักหลังจบโฟลเดอร์';
      try {
        if (!pending.length) {
          const roots=[standard,travel].filter(i=>i.value.trim()).map(i=>({folder:folderId(i),world:i===travel?'public':'private'}));
          if (!roots.length || roots.some(r=>!r.folder) || roots.length!==new Set(roots.map(r=>r.folder)).size) throw Error('ตรวจลิงก์โฟลเดอร์ต้นทาง');
          from=Date.parse(start.value+'T00:00:00+07:00'); until=Date.parse(end.value+'T00:00:00+07:00')+86400000;
          if (!(until>from)) throw Error('ตรวจช่วงวันที่');
          rows=[]; seen=new Set(); pending=roots; list.replaceChildren();
        }
        note.textContent='กำลังตรวจคลังการ์ดและงานเดิม…';
        db=await index();
        while (pending.length && !paused) {
          const row=pending[0];
          if (!seen.has(row.folder)) {
            const files=await pages('/drive',{folder_id:row.folder},'files');
            const time=f=>sourceTime(f,until);
            const photos=files.filter(f=>!f.folder && f.content_type.startsWith('image/') && time(f)>=from && time(f)<until).sort((a,b)=>time(b)-time(a));
            if (photos.length && row.name) {
              row.time=time(photos[0]); row.card=files.some(f=>/comp[ _-]?card/i.test(f.name)) || /comp[ _-]?card/i.test(row.name);
              row.photos=photos.filter(f=>f.bytes>0 && f.bytes<=12582912);
              rows.push(row);
            }
            for (const f of files) if (f.folder) pending.push({folder:f.id,name:f.name,world:row.world});
            seen.add(row.folder);
          }
          pending.shift();
          note.textContent='ตรวจแล้ว '+seen.size+' โฟลเดอร์ · รอ '+pending.length;
        }
      } catch(error) { running=false; draw(); report(error); return; }
      finally { running=false; panel.querySelectorAll("input").forEach(i=>i.disabled=false); scan.textContent=pending.length?'สแกนต่อ':'สแกนใหม่'; }
      draw();
    };
    for (const field of [standard,travel,start,end]) field.onchange=()=>{
      if (!running) {pending=[];rows=[];draw();scan.textContent='สแกนรูปใน Drive';}
    };
  }
  window.mountStudioBackfill=mount;
})();
