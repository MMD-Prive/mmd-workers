import { paper, wall, arc, lines } from "./application-art.js";

export function applicationStyle(isPrivate) {
  const background = isPrivate
    ? 'linear-gradient(90deg,#080809 0%,#080809da 32%,transparent 92%),url('+wall+') right center/cover'
    : 'linear-gradient(90deg,#f7eee4 0%,#f7eee4ed 34%,transparent 86%),url('+paper+') center 60%/cover';
  return `
@layer adminNight {
#list:has(.ap-entry){padding:9px;display:grid;grid-auto-rows:max-content;align-content:start;max-height:max(410px,76vh)!important;gap:14px;grid-template-columns:minmax(0,1fr)}
.ap-entry{container-type:inline-size;min-width:0;padding:0!important;overflow:hidden;border-radius:17px;--ap-ink:#f2f2f3;--ap-base:#19191c;--ap-key:#ddc69a;--ap-edge:#c5b18b66;--ap-btn:#c5b18b;--ap-on:#080809}
.ap-entry.ap-light{--ap-ink:#301e20;--ap-base:#faf6f0;--ap-key:#642b33;--ap-edge:#9b736766;--ap-btn:#642b33;--ap-on:#fff}
.ap-entry .ap-face{position:relative;isolation:isolate;display:grid;align-content:center;gap:14px;padding:17px 44% 17px 5%;min-height:clamp(174px,52cqw,250px);background:${background};color:var(--ap-key);overflow-wrap:anywhere}
.ap-face:before{content:"";position:absolute;inset:0;z-index:-1;background:url(${isPrivate?lines:arc}) right center/cover;mask-image:linear-gradient(90deg,transparent 15%,black 75%);opacity:.62}
.ap-face .ap-title{font:normal clamp(28px,10.5cqw,54px)/1 Georgia,serif;letter-spacing:${isPrivate?'.09em':'-.04em'}}
.ap-face .ap-id{font:10px/1.35 system-ui;letter-spacing:.07em}
.ap-face .ap-wordmark{font:bold 10px system-ui;letter-spacing:.18em}
.ap-entry .ap-shot{position:absolute;right:3%;top:7%;width:40%;height:86%;padding:0;border:1px solid var(--ap-edge)!important;background:var(--ap-base)!important;color:var(--ap-ink)!important;border-radius:12px;overflow:hidden;cursor:zoom-in;opacity:1}
.ap-shot img{display:block;width:100%;height:100%;object-fit:cover;object-position:50% 24%}
.ap-entry [hidden],.ap-modal [hidden]{display:none!important}
.ap-shot .ap-count{position:absolute;right:6px;bottom:6px;background:#080809cd;color:white;padding:4px 9px;border-radius:12px;font:12px system-ui;max-width:94%}
.ap-entry .ap-info{padding:16px 5%;background:var(--ap-base);color:var(--ap-ink);overflow-wrap:anywhere}
.ap-info .ap-name{font:600 23px Georgia,serif;margin:0 0 6px}
.ap-info .ap-state{color:var(--ap-key);font-size:13px;margin-top:6px}
.ap-tools{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:6px;border-top:1px solid var(--ap-edge);margin-top:13px;padding-top:13px}
.ap-tools .ap-nav,.ap-modal .ap-nav{display:flex;gap:6px;align-items:center}
.ap-tools .ap-nav button,.ap-modal .ap-nav button{width:44px;height:44px;border-radius:50%;padding:0;font:24px Arial;border:1px solid var(--ap-edge)!important;color:var(--ap-key)!important;background:transparent!important;cursor:pointer}
.ap-entry .ap-tools .ap-open{width:auto!important;display:inline-flex!important;align-items:center;justify-content:center;background:var(--ap-btn)!important;color:var(--ap-on)!important;text-decoration:none;min-height:44px;border:0;border-radius:9px;padding:0 14px!important;font:600 14px system-ui;cursor:pointer}
.ap-entry:has(.row.active){outline:2px solid var(--ap-btn);outline-offset:-2px}
.ap-entry .queue-controls{margin:0;padding:8px 5%}
.ap-modal{width:min(90vw,740px);max-height:95dvh;padding:12px;border:1px solid #514b40;border-radius:16px;background:#19191c;color:white;--ap-key:#ddc69a;--ap-edge:#c5b18b88}
.ap-modal::backdrop{background:#000c}
.ap-modal img{display:block;width:100%;height:70dvh;object-fit:contain}
.ap-modal .ap-nav{justify-content:space-between;margin-top:10px}
.ap-modal button{min-height:44px;cursor:pointer}
.ap-entry button:focus-visible{outline-offset:-4px}
}
`;
}

// Shared by the two server-rendered queues. Use only the existing admin asset route.
export const applicationGallery = String.raw`
function mountApplications(root, rows, read, isPrivate) {
  const pending = [];
  let active = 0;
  const observer = new IntersectionObserver(entries=>{
    for(const entry of entries) if(entry.isIntersecting){
      observer.unobserve(entry.target);
      pending.push(entry.target);
    }
    pump();
  },{rootMargin:'120px'});
  function pump(){
    while(active<2 && pending.length){
      const card=pending.shift();
      if(!card.isConnected) continue;
      active++;
      load(card).finally(()=>{active--;pump()});
    }
  }
  async function load(card){
    const shot=card.querySelector('.ap-shot'), count=shot.querySelector('.ap-count');
    const path='/v1/admin/model-applications/'+encodeURIComponent(card.dataset.application);
    try{
      const {application}=await read(path);
      if(!card.isConnected)return;
      const photos=application.assets.filter(x=>x.kind==='photo' && x.reviewable!==false &&
        ['attached','uploaded'].includes(x.upload_status) && /^image\//i.test(x.content_type) &&
        /^pmua_[A-Za-z0-9_-]{8,120}$/.test(x.asset_id) && x.url===path+'/assets/'+x.asset_id);
      if(!photos.length){count.textContent='ยังไม่มีรูป';return}
      const nav=card.querySelector('.ap-nav');
      nav.hidden=photos.length<2;
      let index=0, modal=null;
      function show(n){
        index=(n+photos.length)%photos.length;
        const url=photos[index].url, label=(index+1)+' / '+photos.length;
        const image=new Image();
        image.alt='รูปผู้สมัคร '+(index+1);
        shot.disabled=true;
        count.textContent='กำลังโหลด…';
        image.onload=()=>{if(image.isConnected){count.textContent=label;shot.disabled=false}};
        image.onerror=()=>{if(image.isConnected){image.hidden=true;count.textContent='เปิดรูปไม่ได้ · '+label}};
        shot.firstElementChild.replaceWith(image);
        image.src=url;
        if(modal){
          const full=modal.querySelector('img');
          full.alt=image.alt;
          full.src=url;
          modal.querySelector('output').textContent=label;
        }
      }
      function move(delta){return ()=>show(index+delta)}
      nav.firstElementChild.onclick=move(-1);
      nav.lastElementChild.onclick=move(1);
      shot.onclick=()=>{
        modal=document.createElement('dialog');
        modal.className='ap-modal';
        modal.setAttribute('aria-label','รูปผู้สมัคร');
        modal.innerHTML='<img alt="รูปผู้สมัคร"><div class="ap-nav"><button type="button" aria-label="รูปก่อนหน้า">‹</button><output aria-live="polite"></output><button type="button" aria-label="รูปถัดไป">›</button><button type="button">ปิด ×</button></div>';
        const [prev,next,close]=modal.querySelectorAll('button');
        prev.hidden=next.hidden=photos.length<2;
        prev.onclick=move(-1);next.onclick=move(1);close.onclick=()=>modal.close();
        modal.onkeydown=e=>{
          if(e.key==='ArrowLeft')show(index-1);
          if(e.key==='ArrowRight')show(index+1);
        };
        modal.onclose=()=>{modal.remove();modal=null};
        document.body.append(modal);
        modal.querySelector('img').src=photos[index].url;
        modal.querySelector('output').textContent=count.textContent;
        modal.showModal();
      };
      show(0);
    }catch{count.textContent='โหลดรูปไม่ได้'}
  }
  root.querySelectorAll(isPrivate?'.row':'.queue-card').forEach((entry,i)=>{
    const a=rows[i], open=isPrivate?entry:entry.querySelector('.q');
    const card=isPrivate?document.createElement('article'):entry;
    if(isPrivate)entry.before(card);
    card.classList.add('ap-entry',isPrivate?'ap-dark':'ap-light');
    card.dataset.application=a.application_id;
    const face=document.createElement('div');
    face.className='ap-face';
    face.innerHTML='<div class="ap-wordmark">'+(isPrivate?'PRIVATE MODEL':'MMD PRIVÉ')+'</div><div class="ap-title">'+(isPrivate?'SĪGIL':'Curated')+'</div><div class="ap-id"></div><button class="ap-shot" type="button" aria-label="ขยายรูปผู้สมัคร" disabled><span></span><div class="ap-count" aria-live="polite">กำลังโหลด…</div></button>';
    face.querySelector('.ap-id').textContent=a.application_id;
    const info=document.createElement('div');
    info.className='ap-info';
    info.innerHTML='<div class="ap-name"></div><div class="ap-meta"></div><div class="ap-state"></div><div class="ap-tools"><div class="ap-nav" hidden><button type="button" aria-label="รูปก่อนหน้า">‹</button><button type="button" aria-label="รูปถัดไป">›</button></div></div>';
    info.querySelector('.ap-name').textContent=a.nickname||'ไม่ระบุชื่อ';
    info.querySelector('.ap-meta').textContent=[a.age&&a.age+' ปี',a.height_cm&&a.height_cm+' cm',a.location,isPrivate?a.submitted_at:a.public_model_category].filter(Boolean).join(' · ');
    info.querySelector('.ap-state').textContent=(isPrivate?[a.review_status,a.handoff_status]:[a.status,a.intake_status]).filter(Boolean).join(' · ');
    open.classList.remove('q');
    open.classList.add('ap-open');
    open.textContent='ดูใบสมัคร →';
    info.querySelector('.ap-tools').append(open);
    card.prepend(face,info);
    observer.observe(card);
  });
}
`;
