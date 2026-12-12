// Server-rendered Fold. No grants, job mutations, authentication or data fetch here.
export const root = '/sigil/model/console/fold';
export const assets = '/sigil/model/dashboard-assets/';
export const portraits = ['public','sigil'].flatMap(side => ['opening','dash','avatar','ask'].map(k=>'tart-'+k+'-'+side+'-r5.png'));
export const r5Assets = [...portraits,'MMD-2027-Wine-Red.svg','SIGIL-2027-App-Logo.png',
  'inter-regular-BMa5IoM-.ttf','inter-semibold-BEUPqj-s.ttf','noto-thai-thai-DvQ_ZkZP.woff2','sigil-wall-RhKnl0AA.webp',
  'r5-home.css','r5-console.css','r5-worker.css','r5-profile.css','r5-opening.js'];
const words = {
 th: ['พร้อมสำหรับ','งานวันนี้','ข้าม','ดูงานและอัปเดตสถานะ','เปิดหน้างาน','แดชบอร์ดของคุณ','สวัสดี','LINE ยืนยันแล้ว','งานใหม่','ก่อนออกเดินทาง','เช็กเวลาและจุดนัดหมายใน Console ก่อนออกเดินทาง หากมีอะไรเปลี่ยนแปลง ให้ติดต่อทีมงาน','ข้อมูลของฉัน','ทางลัด','งานวันนี้','ตอนนี้','พรีวิว QA · ดูได้อย่างเดียว','หน้าแรก','งาน','หน้างาน','คุณ','งาน Private ของฉัน','งานทั้งหมด','ยืนยันงานแล้ว','ดูเวลานัดและรายละเอียดงานใน Console','งานที่ได้รับมอบหมาย','ไม่พบรายละเอียดเพิ่มเติม','ประเภทงาน'],
 en: ['Your day,','at a glance','Skip','Your jobs and updates','Opening dashboard','Your dashboard','Hello','LINE verified','New job','Before you leave','Check the time and meeting point in Console. Contact the team if anything changes.','My information','Shortcuts','Today’s job','Now','QA preview · Read only','Home','Jobs','Console','You','My Private jobs','All jobs','Confirmed','Check your schedule and job details in Console.','Assigned jobs','No further details','Job type'],
 zh: ['你的工作','一目了然','跳过','查看工作和状态','正在打开工作台','你的工作台','你好','LINE 已验证','新工作','出发前准备','请在工作台确认时间和会面地点。如有变动，请联系团队。','我的资料','快捷入口','今日工作','当前状态','QA 预览 · 仅供查看','首页','工作','工作台','我的','我的私人工作','全部工作','已确认','请在工作台查看时间和工作详情。','已分配的工作','暂无更多详情','工作类型']
};
const laneNames={th:['งาน Public','งาน Private'],en:['Public job','Private job'],zh:['公开工作','私人工作']};
const names = ['welcome','welcome2','skip','ready','loading','dashboard','hello','verified','fresh','news','notice','info','links','today','now','readonly','home','jobs','console','me','private','all','confirmed','tip','assigned','noMore','kind'];
export function strings(lang) {
  return {...Object.fromEntries(names.map((k,i)=>[k,words[lang][i]])),laneNames:laneNames[lang]};
}
export const esc = value => String(value ?? '').replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
export function link(path,lang,session) {
  const params=new URLSearchParams();
  if(session!==undefined) params.set('session_id',session);
  params.set('lang',lang);
  return esc(path+'?'+params);
}
const mark = side => '<span class="max-mark '+(side==='sigil'?'max-mark-sigil':'')+'"><img alt="'+(side==='sigil'?'SĪGIL':'MMD')+' 2027" src="'+assets+(side==='sigil'?'SIGIL-2027-App-Logo.png':'MMD-2027-Wine-Red.svg')+'"></span>';
const portrait=(side,role)=>'<img data-portrait="'+role+'" alt="TarT" src="'+assets+'tart-'+role+'-'+side+'-r5.png">';
const icons={
 home:'M3 10 12 3l9 7v11h-6v-7H9v7H3z',
 jobs:'M3 7h18v13H3zM8 7V4h8v3M3 12h18',
 console:'M3 4h18v16H3zM7 9l3 3-3 3m6 0h4',
 me:'M5 21v-3a7 6 0 0 1 14 0v3M16 7a4 4 0 1 1-8 0 4 4 0 1 1 8 0',
 date:'M3 5h18v16H3zM8 3v4m8-4v4M3 10h18M8 15l3 3 5-5',
 arrow:'M4 12h16m-6-6 6 6-6 6', ask:'M5 19 18 6M7 6h11v11'
};
function icon(key) {
 return '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="'+icons[key]+'"/></svg>';
}
export function welcome(side,c) {
 return '<dialog class="blend-opening" aria-label="'+c.welcome+' '+c.welcome2+'"><div class="blend-opening-inner">'+
   '<div class="blend-opening-top">'+mark(side)+'<form method="dialog"><button>'+c.skip+'</button></form></div>'+
   '<p class="blend-opening-label">'+(side==='sigil'?'SĪGIL':'MMD PRIVÉ')+' · MY MODEL</p><h1>'+c.welcome+'<br>'+c.welcome2+'</h1>'+
   '<figure>'+portrait(side,'opening')+'<figcaption>YOUR NEXT MOMENT</figcaption></figure>'+
   '<div class="blend-opening-foot"><span>'+c.ready+'</span><span>'+c.loading+'</span></div>'+
   '<div class="blend-opening-progress"><span></span></div></div></dialog><script defer src="'+assets+'r5-opening.js"></script>';
}
export function bar(side,c,langLinks,view,text,lang,id) {
 const home=view==='dashboard', back=link(view==='tart'?root+'/job':root,lang,view==='tart'?id:undefined);
 return '<header class="r5-bar"><a class="r5-name" href="'+back+'">'+mark(side)+'<span>'+
   (view==='tart'?text.title[2]:(home?'':'← &nbsp;')+'MY MODEL')+(home?'<small>'+c.dashboard+'</small>':'')+
   '</span></a>'+(view==='tart'?'<a class="close" href="'+back+'" aria-label="'+text.backConsole+'">×</a>':'')+langLinks+'</header>';
}
export function dock(c,lang,id,view,showPreview=false) {
 const home=link(root,lang), active=view==='dashboard'?'home':'console';
 const items=[['home',home],['jobs',home+'#jobs'],['console',link(root+'/job',lang,id)],['me',showPreview?link(root+'/profile',lang):home+'#account']];
 return '<nav class="r5-dock">'+items.map(([key,url])=>'<a href="'+url+'"'+(key===active?' aria-current="page"':'')+'>'+icon(key)+c[key]+'</a>').join('')+'</nav>';
}
export function dashboardItem({side,c,lang,text,id,title,status,details,summary,first,fresh}) {
 const to=link(root+'/job',lang,id), ask=link(root+'/tart',lang,id);
 const hero=first?'<a data-tart-current-job="dashboard" class="preview-tart-hero preview-tart--dashboard" href="'+ask+'">'+portrait(side,'dash')+
   '<span class="preview-tart-copy"><b>'+text.title[2]+icon('ask')+'</b><small data-tart-summary>'+summary+'</small></span></a>':'';
 return '<section data-view="dashboard" data-fold-side="'+side+'">'+hero+'<div class="surface-card r5-card"><article class="max-job">'+
  '<div class="max-job-meta"><span>'+icon('date')+text.myJob+'</span>'+(fresh?'<span class="r5-new">'+c.fresh+'</span>':'')+'</div>'+
  '<h2>'+title+'</h2><p class="max-status">'+status+'</p>'+details+'<a class="max-cta" href="'+to+'">'+text.open+icon('arrow')+'</a>'+
  (first?'':'<a class="r5-short" href="'+ask+'">'+text.title[2]+' ↗</a>')+'</article></div></section>';
}
export function panels({side,c,text,lang,id,count,privateEnabled,showPreview}) {
 const box=(label,body,extra='')=>'<details class="model-fold" '+extra+'><summary>'+label+'<span>＋</span></summary><div class="r5-panel">'+body+'</div></details>';
 const jumps='<a href="'+link(root+'/job',lang,id)+'">'+text.open+' →</a><a href="'+link(root+'/tart',lang,id)+'">'+text.title[2]+' ↗</a>';
 const privateLink=privateEnabled?'<a href="/sigil/model/console/private-jobs">'+c.private+' →</a>':'';
 return box('<strong class="blend-news-heading">'+(side==='sigil'?'SĪGIL':'MMD')+' NEWS</strong> '+c.news,c.notice)+
   box(c.assigned+' · '+count,'<a href="#jobs">'+c.all+' ↑</a>')+
   box(c.info,c.verified+' · '+c.readonly+(showPreview?'<a href="'+link(root+'/profile',lang)+'">'+c.info+' →</a>':'')+privateLink,'id="account"')+box(c.links,jumps);
}
export function consoleItem({side,c,text,lang,id,status,title,details,labels,next}) {
 const prompts=labels.map(([key,label])=>'<button type="button" data-action="'+key+'" disabled>'+label+'</button>').join('');
 return '<section id="sigil-model-console-v3" data-fold-side="'+side+'" data-view="console"><div data-view="work">'+
  '<article class="smcv3-card smcv3-summary"><small class="smcv3-kicker">'+c.today+'</small><h1 class="smcv3-h1">'+title+'</h1>'+(details||'<p class="no-more">'+c.noMore+'</p>')+'</article>'+
  '<article class="smcv3-state"><small class="smcv3-kicker">'+c.now+'</small><h2 data-stage-title>'+status+'</h2>'+
  (next?'<p data-stage-copy>'+next+'</p>':'')+(prompts?'<div data-primary-actions>'+prompts+'</div>':'')+
  '<a class="ask-link" data-console-tart href="'+link(root+'/tart',lang,id)+'">'+portrait(side,'avatar')+'<b>'+text.title[2]+'</b><span>↗</span></a>'+
  '<small class="smcv3-helper">'+c.readonly+'</small></article>'+
  '<details class="smcv3-card"><summary class="smcv3-summary-row">'+text.details+'</summary><small data-session-id>'+esc(id)+'</small></details>'+
  '<details class="smcv3-card"><summary class="smcv3-summary-row">'+c.news+'</summary><p class="r5-panel">'+c.notice+'</p></details>'+
  '<a class="r5-return" href="'+link(root,lang)+'">← '+text.back+'</a></div></section>';
}
export function tartItem({side,c,text,lang,id,status,title,details,next}) {
 return '<section data-fold-side="'+side+'" data-view="tart">'+
  '<div class="ask-hero">'+portrait(side,'ask')+'<b>TarT</b></div>'+
  '<details data-fold-answer class="surface-card"><summary>'+text.myJob+'</summary><div data-tart-summary class="max-answer"><strong>'+title+'</strong>'+
  (status?' · '+status:'')+(next?' · <b>'+next+'</b>':'')+'</div>'+details+'<small hidden data-session-id>'+esc(id)+'</small></details>'+
  '<a class="r5-return" href="'+link(root+'/job',lang,id)+'">← '+text.backConsole+'</a></section>';
}
