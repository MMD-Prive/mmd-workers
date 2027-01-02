import { paper, wall, arc, sigilLogo, mmdLogo } from "./application-art.js";

export function applicationStyle(isPrivate) {
  const background = isPrivate
    ? 'linear-gradient(90deg,#080809 0%,#0808099c 32%,transparent 83%),url('+wall+') center center/cover'
    : 'linear-gradient(90deg,#1e3246 0%,#20384cee 36%,#31566755 90%),url('+paper+') center 60%/cover #315968';
  return `
@layer adminNight {
#list:has(.ap-entry){padding:9px;display:grid;grid-auto-rows:max-content;align-content:start;max-height:max(410px,76vh)!important;gap:14px;grid-template-columns:minmax(0,1fr)}
.ap-entry{container-type:inline-size;min-width:0;padding:0!important;overflow:hidden;border-radius:17px;--ap-ink:#f2f2f3;--ap-base:#19191c;--ap-key:#ddc69a;--ap-edge:#c5b18b66;--ap-btn:#c5b18b;--ap-on:#080809}
.ap-entry.ap-light{--ap-ink:#203140;--ap-base:#f1ede5;--ap-key:#254451;--ap-edge:#25445144;--ap-btn:#155363;--ap-on:#fff}
.ap-entry .ap-face{position:relative;isolation:isolate;display:grid;align-content:start;gap:10px;padding:18px 44% 17px 5%;min-height:clamp(174px,52cqw,250px);background:${background};color:var(--ap-key);overflow-wrap:anywhere}
.ap-light .ap-face{background-blend-mode:normal,luminosity,normal;color:#fffaf1}
.ap-light .ap-face:before{content:"";position:absolute;inset:0;z-index:-1;background:url(${arc}) right center/cover;mask-image:linear-gradient(90deg,transparent 22%,black 88%);opacity:.43}
.ap-face .ap-title{font:normal clamp(28px,9cqw,46px)/1.05 Georgia,serif;letter-spacing:-.03em;margin-top:12px}
.ap-dark .ap-face .ap-title{font:600 10px system-ui;letter-spacing:.16em;text-transform:uppercase;margin-top:14px}
.ap-face .ap-id{font:10px/1.35 system-ui;letter-spacing:.07em}
.ap-face .ap-wordmark{display:block;width:clamp(52px,16cqw,72px);aspect-ratio:240/103;background:url(${isPrivate?sigilLogo:mmdLogo}) center/contain no-repeat;overflow:hidden;text-indent:-1000px;white-space:nowrap;filter:brightness(0) invert(1)}
.ap-dark .ap-face .ap-wordmark{aspect-ratio:2;width:100px;max-width:100%;filter:none;margin:-9px 0 -9px -20px}
.ap-entry .ap-face{grid-template-columns:minmax(0,1fr)}
.ap-face .ap-id{opacity:.9}
.ap-dark .ap-face .ap-id{white-space:nowrap;letter-spacing:0;font:clamp(9px,3cqw,11px)/1.45 ui-monospace,monospace;overflow-x:auto}
@container (max-width:320px){.ap-dark .ap-face{padding-right:42%;padding-left:4%}.ap-dark .ap-shot{width:37%}}
#detail>.eyebrow{white-space:nowrap;overflow-x:auto;letter-spacing:.03em}
.drive-match{margin:18px 0;padding:14px;border:1px solid #c5b18b66;border-radius:14px;background:#171719;color:#f2eee4;overflow-wrap:anywhere}
.drive-match summary{cursor:pointer;color:#ebd2a3;font-weight:600}
.drive-match input{display:block;box-sizing:border-box;width:100%;font:inherit;padding:10px;margin:10px 0;background:#101012;color:#fff;border:1px solid #78694f;border-radius:8px}
.drive-match button,.drive-match a{margin:6px 4px 6px 0;min-height:44px}
.drive-match button.primary{display:block;width:100%;border:0;border-radius:10px;background:#c5b18b;color:#100f0c;cursor:pointer;font:600 15px system-ui}
.drive-match button:disabled{opacity:.65}
.drive-match a{color:#f2d9a6;display:inline-flex;align-items:center}
.drive-match p{font-size:14px;line-height:1.55}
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
.ap-entry.ap-light .ap-tools .ap-open:hover{background:#103e4c!important}
.ap-entry.ap-light .queue-controls{background:var(--ap-base)!important;padding:0 5% 16px}
.ap-entry.ap-light .queue-controls .btn.reject{background:#f7e9e6!important;color:#812e39!important;-webkit-text-fill-color:currentColor!important;border:1px solid #b9797d!important;border-radius:9px;min-height:44px}
.ap-entry.ap-light .queue-controls .btn.reject:hover{background:#eed6d4!important;color:#681d2b!important}
.ap-entry.ap-light :is(.ap-open,.queue-controls .btn):focus-visible{outline:3px solid #126578;outline-offset:2px}
.ap-modal{width:min(90vw,740px);max-height:95dvh;padding:12px;border:1px solid #514b40;border-radius:16px;background:#19191c;color:white;--ap-key:#ddc69a;--ap-edge:#c5b18b88}
.ap-modal::backdrop{background:#000c}
.ap-modal img{display:block;width:100%;height:70dvh;object-fit:contain}
.ap-modal .ap-nav{justify-content:space-between;margin-top:10px}
.ap-modal .ap-nav button.ap-close{display:inline-flex;align-items:center;justify-content:center;flex:none;width:auto!important;min-width:78px;white-space:nowrap;padding:0 13px!important;border-radius:22px;font:600 16px/1.2 system-ui}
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
        modal.innerHTML='<img alt="รูปผู้สมัคร"><div class="ap-nav"><button type="button" aria-label="รูปก่อนหน้า">‹</button><output aria-live="polite"></output><button type="button" aria-label="รูปถัดไป">›</button><button class="ap-close" type="button">ปิด ×</button></div>';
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
    face.innerHTML='<div class="ap-wordmark">'+(isPrivate?'SĪGIL System':'MMD Privé')+'</div><div class="ap-title">'+(isPrivate?'Private Model':'Curated')+'</div><div class="ap-id"></div><button class="ap-shot" type="button" aria-label="ขยายรูปผู้สมัคร" disabled><span></span><div class="ap-count" aria-live="polite">กำลังโหลด…</div></button>';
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
