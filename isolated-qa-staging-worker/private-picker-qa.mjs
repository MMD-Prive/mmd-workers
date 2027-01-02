import {stageAccess} from './staging-access.mjs';
const script=String.raw`(()=>{
const q=new URLSearchParams(location.search);
if(q.get('world')!=='sigil'||q.get('server')!=='1')return;
let scope='', shelf='', viewer='';
const fav=new Set(),cart=new Set();
function savedActions(owner,rows){
 viewer=owner;
 scope=owner?'sigil-picker:'+owner:'';
 for(const [key,set] of [['fav',fav],['cart',cart]]){
  set.clear();
  if(!scope)continue;
  try{
   const ids=JSON.parse(sessionStorage.getItem(scope+':'+key));
   if(Array.isArray(ids))for(const row of rows)if(ids.includes(row.id))set.add(row.id);
  }catch{}
 }
}
function toggleSaved(key,set,id){
 if(set.has(id))set.delete(id);else set.add(id);
 try{if(scope)sessionStorage.setItem(scope+':'+key,JSON.stringify([...set]))}catch{}
}
let group='all',items,chosen='',query='';
let revoked=false, cancelPhoto;
const listRequest=new AbortController();
function clearPrivate(){
 revoked=true;
 listRequest.abort();
 cancelPhoto?.();
 fav.clear();cart.clear();
 items=null;chosenDate=null;scope=shelf=viewer=chosen=query='';
 if(typeof state!=='undefined' && state.booking)state.booking={};
 document.querySelector('.qa-private-choice')?.remove();
}
window.addEventListener('qa:clear-private',clearPrivate,{once:true});
const norm=s=>s.toUpperCase().replace(/[\s-]/g,'');
function openPhotos(rows,start){
 if(revoked)return;
 const slides=rows.flatMap(row=>Array.from({length:row.photoCount||1},(_,i)=>({id:row.id,i})));
 let pos=slides.findIndex(x=>x.id===start),pending,origin,ended=false;
 const d=document.createElement('dialog');
 d.className='private-full';d.setAttribute('aria-label','ดูภาพเต็มจอ');
 d.innerHTML='<img draggable="false" alt=""><div role="status"></div><button type="button" aria-label="ปิดภาพ">×</button>';
 const img=d.querySelector('img'),msg=d.querySelector('div');
 function clear(){
  pending?.abort();img.removeAttribute('src');
 }
 async function render(){
  clear();msg.textContent='';const {id,i}=slides[pos];
  const ac=pending=new AbortController();
  try{
   const res=await fetch('/booking-test/api/private-profiles?model='+encodeURIComponent(id)+'&photo='+i,{credentials:'same-origin',cache:'no-store',redirect:'error',headers:{'X-Booking-View':'sigil','X-Picker-Scope':viewer},signal:ac.signal});
   if(!ac.signal.aborted && (res.status===401||res.status===403)){window.dispatchEvent(new Event('qa:clear-private'));location.replace('/my-mmd/home');return}
   if(!res.ok||!/^image\/(jpeg|png|webp)$/i.test(res.headers.get('content-type')))throw Error();
   const blob=await res.blob();if(ac.signal.aborted||!d.open)return;
   const src=await new Promise((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve(reader.result);reader.onerror=reject;reader.readAsDataURL(blob)});
   if(ac.signal.aborted||!d.open)return;
   img.src=src;await img.decode()
  }catch{if(!ac.signal.aborted){clear();msg.textContent='เปิดภาพนี้ไม่ได้'}}
 }
 function exit(back=true){
  if(ended)return;ended=true;cancelPhoto=null;clear();d.close();d.remove();
  window.removeEventListener('popstate',pop);window.removeEventListener('pagehide',pop);
  document.removeEventListener('visibilitychange',hide);
  if(back&&history.state?.privatePhoto)history.back();
 }
 const pop=()=>exit(false),hide=()=>{if(document.hidden)exit()};
 function move(n){const next=pos+n;if(next>=0&&next<slides.length){pos=next;render()}}
 d.onpointerdown=e=>{if(e.isPrimary&&e.target!==d.querySelector('button')){origin=[e.clientX,e.clientY];d.setPointerCapture(e.pointerId)}};
 d.onpointercancel=()=>{origin=null};
 d.onpointerup=e=>{if(!origin||!e.isPrimary)return;const dx=e.clientX-origin[0],dy=e.clientY-origin[1];origin=null;if(Math.abs(dx)>36&&Math.abs(dx)>Math.abs(dy))move(dx<0?1:-1)};
 d.onkeydown=e=>{if(e.key==='ArrowRight'||e.key==='ArrowLeft'){e.preventDefault();move(e.key==='ArrowRight'?1:-1)}};
 d.oncancel=e=>{e.preventDefault();exit()};d.querySelector('button').onclick=()=>exit();
 cancelPhoto=()=>exit(false);
 document.body.append(d);d.showModal();history.pushState({...history.state,privatePhoto:true},'');
 window.addEventListener('popstate',pop);window.addEventListener('pagehide',pop);document.addEventListener('visibilitychange',hide);render()
}
function syncService(){
 if(!items||typeof world==='undefined'||world!=='sigil'||state.mode!=='pick')return;
 const model=items.find(x=>x.id===chosen&&x.id===state.booking.rank1);
 const select=document.querySelector('#schedule-form select[name="activity"]');
 if(!model||!select||select.dataset.synced===model.id)return;
 select.dataset.synced=model.id;
 const allowed=model.group==='VIP'?['VIP','PN']:['PN'];
 for(const opt of [...select.options])if(!allowed.includes(opt.value))opt.remove();
 const update=value=>{select.value=allowed.includes(value)?value:allowed[0];state.booking.activity=select.value};
 update(state.booking.activity);
 select.addEventListener('change',()=>update(select.value));
 select.form.addEventListener('submit',()=>update(select.value),true);
}
let chosenDate;
function syncBangkokDate(){
 if(q.get('demo')!=='1'||typeof world==='undefined'||world!=='sigil')return;
 const input=document.querySelector('#schedule-form input[name="date"]');
 if(!input||input.dataset.bangkokDate)return;
 input.dataset.bangkokDate='1';
 const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Bangkok'}).format(new Date());
 input.min=today;
 state.booking.date=input.value=chosenDate??today;
 const remember=()=>{state.booking.date=chosenDate=input.value};
 input.addEventListener('input',remember);
 input.addEventListener('change',remember);
}
function mount(){
 if(revoked)return;
 syncBangkokDate();
 syncService();
 const form=document.querySelector('#choose-form'),grid=form?.querySelector('.models'),rank=form?.querySelector('[name=rank1],#rank1');
 if(!grid||!rank||grid.dataset.privateReady||typeof world==='undefined'||world!=='sigil'||form.closest('[hidden],[inert]'))return;
 grid.dataset.privateReady='1';rank.value='';state.booking.rank1='';
 const panel=document.createElement('section');
 panel.className='qa-private-choice';
 grid.replaceWith(panel);
 for(const e of form.querySelectorAll('.filter-panel,.result-head,.search,#search-empty'))e.style.setProperty('display','none','important');
 panel.innerHTML='<p role="status">กำลังโหลดโปรไฟล์…</p>';
 function show(){
 if(revoked||!form.isConnected)return;
 if(!items){panel.textContent='ยังโหลดโปรไฟล์ไม่ได้';return}
 if(!chosen&&items.some(x=>x.id===rank.value))chosen=rank.value;
 rank.value=chosen;state.booking.rank1=chosen;
 panel.innerHTML='<input type="search" aria-label="ค้นหารหัส" placeholder="ค้นหารหัส เช่น B-01"><div class="qgroups"></div><div class="qgroups saved"><button type="button"></button><button type="button"></button></div><p role="status"></p><div class="qgrid"></div>';
 const search=panel.querySelector('input');search.value=query;
 const status=panel.querySelector('p'),cards=panel.querySelector('.qgrid');
 const [favorites,basket]=panel.querySelectorAll('.saved button');
 function switchShelf(key){
  shelf=shelf===key?'':key;group='all';search.value=query='';paint();
 }
 favorites.onclick=()=>switchShelf('fav');
 basket.onclick=()=>switchShelf('cart');
 function paint(){
 favorites.textContent='♡ รายการโปรด · '+fav.size;
 basket.textContent='ตะกร้า · '+cart.size;
 favorites.setAttribute('aria-pressed',String(shelf==='fav'));
 basket.setAttribute('aria-pressed',String(shelf==='cart'));
 const list=shelf==='fav'?fav:shelf==='cart'?cart:null;
 const shown=items.filter(x=>(!list||list.has(x.id))&&(group==='all'||x.group===group)&&norm(x.id).includes(norm(query)));
 status.textContent=shown.length+' โปรไฟล์ · กรุงเทพฯ'+(chosen?' · เลือก '+chosen+' แล้ว':'');
 panel.querySelectorAll('[data-group]').forEach(b=>b.setAttribute('aria-pressed',String(!shelf&&b.dataset.group===group)));
 if(!shown.length)status.textContent=query?'ไม่พบรหัสนี้':shelf==='cart'?'ตะกร้าว่าง':shelf==='fav'?'ยังไม่มีรายการโปรด':'ไม่พบโปรไฟล์';
 cards.replaceChildren();
 for(const x of shown){
 const tile=document.createElement('div'),photo=document.createElement('button'),b=document.createElement('button');
 photo.type=b.type='button';photo.setAttribute('aria-label','ดูภาพเต็มจอ '+x.id);photo.onclick=()=>openPhotos(shown,x.id);tile.append(photo,b);
 b.setAttribute('aria-pressed',String(x.id===chosen));b.setAttribute('aria-label',[x.id,x.group,x.tier].join(' '));
 photo.innerHTML='<img alt="" draggable="false"><span></span>';b.innerHTML='<strong></strong><small></small>';
 photo.querySelector('img').src=x.thumb;photo.querySelector('span').textContent=x.group;b.querySelector('strong').textContent=x.id;b.querySelector('small').textContent=x.tier+" · เลือก";
 b.onclick=()=>{if(chosen!==x.id)state.booking.activity=x.group==='VIP'?'VIP':'PN';chosen=x.id;rank.value=chosen;state.booking.rank1=chosen;paint();cards.querySelector('button:not(.save)[aria-pressed=true]')?.focus({preventScroll:true})};
 for(const [key,set,off,on] of [['fav',fav,'♡ Fav','♥ Fav'],['cart',cart,'Add to cart','✓ ในตะกร้า']]){
  const action=document.createElement('button');
  action.type='button';action.className='save';
  action.textContent=set.has(x.id)?on:off;
  action.setAttribute('aria-label',(set.has(x.id)?(key==='cart'?'นำออกจากตะกร้า':'เลิก Fav'):off)+' '+x.id);
  action.setAttribute('aria-pressed',String(set.has(x.id)));
  action.onclick=()=>{
   toggleSaved(key,set,x.id);
   paint();
   const focus=[...cards.querySelectorAll('.save')].find(el=>el.dataset.key===key+x.id);
   (focus||(key==='cart'?basket:favorites)).focus({preventScroll:true});
  };
  action.dataset.key=key+x.id;
  tile.append(action);
 }
 cards.append(tile)
 }}
 for(const key of ['all','VIP','PN']){const b=document.createElement('button');b.type='button';b.dataset.group=key;b.textContent=(key==='all'?'ทั้งหมด':key)+' '+items.filter(x=>key==='all'||x.group===key).length;b.onclick=()=>{group=key;shelf='';paint()};panel.querySelector('.qgroups').append(b)}
 search.oninput=()=>{query=search.value;paint()};search.onkeydown=e=>{if(e.key==='Enter')e.preventDefault()};paint()
 }
 if(items)return show();
 fetch('/booking-test/api/private-profiles',{signal:listRequest.signal,cache:'no-store',credentials:'same-origin',headers:{'X-Booking-View':'sigil'}}).then(r=>r.ok?r.json().then(rows=>{const owner=r.headers.get('X-Picker-Scope');
  if(revoked||!owner||!/^[a-f0-9]{64}$/.test(owner))return null;
  savedActions(owner,rows);return rows}):null).then(data=>{if(!revoked&&Array.isArray(data)&&data.length===13)items=data;show()}).catch(()=>{panel.textContent='ยังโหลดโปรไฟล์ไม่ได้'});
}
new MutationObserver(mount).observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['hidden','inert']});mount()
})();`,style=".qa-private-choice{margin:12px 0;color:#f6ebd5}.qa-private-choice input{width:100%;box-sizing:border-box}.qa-private-choice .qgroups{display:flex;gap:6px;margin:12px 0}.qa-private-choice button{color:inherit;background:#1a1613;border:1px solid #483c30;border-radius:10px;font:inherit;cursor:pointer;min-width:0}.qa-private-choice .qgroups button{flex:1;font-size:14px;padding:10px 0}.qa-private-choice .qgroups button[aria-pressed=true]{background:#d6bd88;color:#16110d}.qa-private-choice p{font-size:13px;color:#d6bd88;margin:14px 0}.qa-private-choice .qgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px 7px}.qa-private-choice .qgrid button{position:relative;overflow:hidden;padding:0 0 7px;text-align:center}.qa-private-choice .qgrid img{width:100%;height:auto;aspect-ratio:10/11;display:block;object-fit:cover;margin-bottom:6px}.qa-private-choice .qgrid span{position:absolute;top:5px;left:5px;background:#140f0fd9;color:#f4dbac;border-radius:10px;padding:3px 6px;font:11px sans-serif}.qa-private-choice .qgrid strong,.qa-private-choice .qgrid small{display:block;line-height:1.4}.qa-private-choice .qgrid small{color:#dec695;font-size:12px}.qa-private-choice .qgrid button[aria-pressed=true]{border-color:#f5d898;box-shadow:0 0 0 1px #f5d898}.qa-private-choice .qgrid button[aria-pressed=true]:after{content:'✓';position:absolute;right:5px;top:5px;background:#f5d898;color:black;border-radius:50%;width:21px;line-height:21px}.qa-private-choice .qgrid button{display:block;width:100%;border-radius:0 0 10px 10px;padding:5px 0}.qa-private-choice .qgrid button:first-child{border-radius:10px 10px 0 0;padding:0}.qa-private-choice .qgrid img{margin:0}.qa-private-choice .qgrid button.save{min-height:44px;font-size:13px;border-radius:0;color:#dec695}.qa-private-choice .qgrid button.save:last-child{border-radius:0 0 10px 10px}.qa-private-choice .qgrid button.save[aria-pressed=true]{color:#17120f;background:#dec695;box-shadow:none}.qa-private-choice .qgrid button.save:after{display:none}.qa-private-choice .qgrid button:nth-child(2){border-radius:0}html:has(dialog.private-full[open]),body:has(dialog.private-full[open]){overflow:hidden}\ndialog.private-full[open]{position:fixed;inset:0;margin:0;padding:0;border:0;border-radius:0;background:black;color:white;display:grid;place-items:center;width:100vw;height:100dvh;max-width:none;max-height:none;overflow:hidden;touch-action:none;overscroll-behavior:none}\ndialog.private-full::backdrop{background:black}\ndialog.private-full img{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;border-radius:0;filter:none;user-select:none;-webkit-touch-callout:none}\ndialog.private-full img:not([src]){display:none}\ndialog.private-full button{position:absolute;top:max(10px,env(safe-area-inset-top));right:10px;border:0;border-radius:50%;width:44px;height:44px;padding:0;background:#0006;color:white;font:28px/44px sans-serif}";
const photos={"B-01":"e90a9f5028a1d05516b49bcd878e62d131492cff78413b1a6155a2eb32d551ed","B-02":"05fbc4ebe86eb9b192cc16febf34c463971e43ab7b38303d746f46f154418dc0","B-03":"b22509248c4c21d77be6e585dfcd10000963591e983e5fe52f2a04b1f743a318","B-04":"b44abb99c492322b61e94eeed05bdc26aa1a87fb4caf2608d03be766432e37a9","B-05":"60a8ddeb5b3e7a27f918b3c8328f7b2fef4efdc53fffbb3e11704b66ed6426c5","B-08":"aaad091cf7f9eeeb9c51bcdc46e5543cda190674407e1f060c43abdcea984e44","B-10":"6d9a360c52cb53bf02dac15906a39ec7af3a168c19d0138be4f4fbf0b8fae1dd","B-12":"327994f38b05b49511ebf4f7b7f28ce8bd0eeccce636c63c749253faa572c06a","B-13":"9f2d3b5dcb1483c50f3864df13bffc1a53bed3068ee16ca9eca7c62ac7c4714c","B-14":"471461db4448d4193ef7bdd2ae654cd8d78e3bc98888db4be7481479c4899dab","B-18":"8db72988604d7eaef6bc00db137f1207ae099ea2acca35372cc95799c5a5da01","B-20":"7aa11ce99025178e7afd290e4f4d8b50588aa01cba03f999312290eba1241003","B-21":"05feee78328569a984d00e759a87ca546732df29022f86ef23b82b1b5495e156"};
const items=[
  {
    "id": "B-01",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-02",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-03",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-04",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-05",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-08",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-10",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-12",
    "group": "VIP",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-18",
    "group": "PN",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-20",
    "group": "PN",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-21",
    "group": "PN",
    "tier": "Standard",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-13",
    "group": "VIP",
    "tier": "Premium",
    "thumb": "data:image/jpeg;base64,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"
  },
  {
    "id": "B-14",
    "group": "VIP",
    "tier": "Premium",
    "thumb": "data:image/jpeg;base64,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"
  }
];
export async function picker(request,env,identity){
 const u=new URL(request.url);
 const headers={'Cache-Control':'private,no-store','X-Content-Type-Options':'nosniff','Cross-Origin-Resource-Policy':'same-origin','Vary':'Cookie'};
 const deny=()=>new Response(null,{status:404,headers});
 if(u.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||env.QA_ENABLED!=='true'||request.method!=='GET'||(u.search&&u.pathname!=='/booking-test/api/private-profiles'))return deny();
 if(u.pathname==='/booking-test/private-picker.js')return new Response(script,{headers:{...headers,'Content-Type':'text/javascript; charset=utf-8'}});
 if(u.pathname==='/booking-test/private-picker.css')return new Response(style,{headers:{...headers,'Content-Type':'text/css; charset=utf-8'}});
 if(u.pathname!=='/booking-test/api/private-profiles'||request.headers.get('X-Booking-View')!=='sigil'||request.headers.get('sec-fetch-site')!=='same-origin')return deny();
 // The list and each full-size slide must belong to the same V Final QA viewer.
 if(env.MY_MMD_VFINAL_STAGING_RELEASE!=='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45')return deny();
 let a,b;
 try{[a,b]=await Promise.all([stageAccess(request,env,true),identity(request,env)])}
 catch{return deny()}
 if(a?.status!==200||a.privateMember!==true||a.standard||typeof a.subject!=='string'||!a.subject.trim()||a.subject!==a.premiumSubject||b?.privateAllowed!==true)return deny();
 const bytes=new TextEncoder().encode('sigil-picker-v1:'+a.subject);
 const hash=await crypto.subtle.digest('SHA-256',bytes);
 const owner=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
 if(!u.search){
  headers['X-Picker-Scope']=owner;
  return Response.json(items,{headers});
 }
 // This value only detects a stale list. It never replaces the two server checks.
 if(request.headers.get('X-Picker-Scope')!==owner)return deny();
 const model=u.searchParams.get('model');
 if(!Object.hasOwn(photos,model)||u.search!=='?model='+model+'&photo=0'||!items.some(x=>x.id===model))return deny();
 try{
  const obj=await env.QA_CURATED_FLUSH_MEDIA.get('sigil-booking-qa/5ee65b727ebc44d5/'+photos[model]+'.jpg');
  if(!obj||obj.size>600000)return deny();
  const bytes=await obj.arrayBuffer();
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(digest!==photos[model])return deny();
  return new Response(bytes,{headers:{...headers,'Content-Type':'image/jpeg'}});
 }catch{return deny()}
}