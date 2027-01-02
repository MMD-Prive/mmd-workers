import {replaceCastPortraits} from './cast-portraits.mjs';
import {renderCareBackAd} from './entry-brand.mjs';
import {withPaymentCenterLocale} from './payment-center-locale.mjs';
import {door, privateLogo, curatedLogo} from './locale-art.mjs';
import {fonts} from './locale-fonts.mjs';
import {localeCss,localeScript} from './member-locale.mjs';
import {artwork} from './home-art.mjs';
import {isMyMmdHomeLiffRequest} from './my-mmd-home-return.mjs';
import {renderLiffHomeReturnShell} from './liff-home-return-shell.mjs';
import {recentCurated,addRecentSection} from './curated-releases.mjs';

const root='/my-mmd/';
const home=root+'home';
const stories=new Map(['about-curated','about-sigil','sigil-lift','curated-booking'].map(key=>[root+'story/'+key,key]));
const signIn='/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry';
const headers={'Cache-Control':'private, no-store',Vary:'Cookie','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff'};
const go=location=>new Response(null,{status:303,headers:{...headers,location}});
const problem=(status,text)=>new Response(text,{status,headers:{...headers,'Content-Type':'text/plain; charset=utf-8'}});
const liff=view=>'/member/liff?intent=status&view='+view;

async function verifiedPendingIdentity(request,env,ctx,worker){
  try{
    const statusUrl=new URL('/member/api/liff/status',request.url);
    const headers=new Headers({accept:'application/json'});
    if(request.headers.has('cookie'))headers.set('cookie',request.headers.get('cookie'));
    const response=await worker.fetch(new Request(statusUrl,{headers,redirect:'manual',signal:AbortSignal.timeout(3500)}),env,ctx);
    if(!response.ok)return false;
    const body=await response.json();
    const d=body?.data;
    return body.ok===true && d?.identity_state==='pending_identity' && d.pending_identity===true && d.member_resolved===false
      && d.grants?.membership===false && d.grants.private_access===false;
  }catch{return false;}
}

function membershipReview(request,reason){
  const pending=reason==='identity_unresolved';
  const title=pending?'ยังไม่พบสมาชิกที่ผูกกับ LINE นี้':'ยังไม่พบสิทธิ์สมาชิกที่เปิดใช้งาน';
  const detail=pending?'ยืนยัน LINE แล้ว กรุณาตรวจสอบการเชื่อมบัญชีสมาชิก':'ยืนยัน LINE แล้ว กรุณาตรวจสอบสถานะสมาชิก';
  const html='<html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>MY MMD · ตรวจสอบสมาชิก</title><style>body{margin:0;background:#f6f0e7;color:#231e17;font:17px/1.65 system-ui,sans-serif}header{background:#121310;color:#e6c991;padding:16px 22px;letter-spacing:.12em}main{max-width:34rem;margin:9vh auto;padding:0 22px}h1{font-size:1.55rem;line-height:1.4}a{display:inline-block;padding:12px 18px;margin-top:8px;border-radius:8px;background:#211f1b;color:white}</style><header>MY MMD</header><main><h1>'+title+'</h1><p>'+detail+'</p><a href="/member/liff?intent=status&amp;view=account">ตรวจสอบบัญชีสมาชิก</a></main></html>';
  return new Response(request.method==='HEAD'?null:html,{status:403,headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'self'"}});
}

function wire(html,privateLane) {
  const about=root+'story/'+(privateLane?'about-sigil':'about-curated');
  const booking=privateLane?'https://sigil.mmdbkk.com/sigil/booking?scope=private&mode=search':root+'story/curated-booking';
  const destinations={entry:root,home,'sigil-home':home,booking,services:booking,history:liff('history'),wallet:'/my-mmd/points',membership:liff('package'),red:liff('package'),care:'/my-mmd/coupons',concierge:'/member/kenji',story:liff('digital-tmib-story'),about,article:about,news:liff('home'),profile:liff('profile'),recovery:liff('account'),settings:liff('account'),'sigil-entry':'/sigil/member/membership'};
  html=html.replace(/<button\b([^>]*?)\bdata-go="([^"]+)"([^>]*)>/g,(tag,before,key,after)=>Object.hasOwn(destinations,key)?'<button '+before+'data-go="'+key+'" data-destination="'+destinations[key]+'"'+after+'>':tag);
  const menu={'ค้นหาและจอง':booking,'คำขอและประวัติ':destinations.history,'Points & Wallet':destinations.wallet,'สมาชิก':destinations.membership,'สิทธิประโยชน์':destinations.care,'เรื่องราว':about,'ผู้ช่วย':destinations.concierge,'ข้อมูลบัญชี':destinations.profile};
  for(const [label,url] of Object.entries(menu))html=html.replace('<li>'+label+'</li>','<li><a style="display:block;color:inherit;text-decoration:none" href="'+url+'">'+label+'</a></li>');
  return html.replace('href="#booking-workspace"','href="https://www.mmdbkk.com/profiles#profiles"').replace('</html>','<script>('+onHome.toString()+')()</script></html>');
}

function onHome(){
  (function vipHome(){
  const node=document.getElementById('vip-term');
  if(!node)return;
  fetch('/api/member/app/membership',{credentials:'same-origin',redirect:'error',cache:'no-store',headers:{accept:'application/json'}})
    .then(r=>r.ok?r.json():null).then(data=>{
      const m=data?.data||data;
      if(m?.level!=='vip'||!m.levelVerified||!m.vipTerm)return;
      const t=m.vipTerm;
      if(t.state==='review')node.textContent='VIP · รอตรวจสอบวันหมดอายุและคะแนน';
      else if(t.state==='expired')node.textContent='สิทธิ์ VIP สิ้นสุดแล้ว คะแนนสะสมเดิมยังอยู่ตามอายุคะแนน';
      else if(t.state==='active'&&t.matchingBonus===1200&&Number.isSafeInteger(t.matchingScore)){
        const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(t.expiresAt));
        node.textContent=[7,30].includes(t.reminderDays)?
          'VIP จะหมดอายุใน '+t.reminderDays+' วัน ('+date+') หากไม่ได้ใช้บริการ โบนัส 1,200 คะแนนจะหมดพร้อมสิทธิ์ VIP คะแนนสะสมเดิมยังอยู่ตามอายุคะแนน':
          'VIP ถึง '+date+' · คะแนนจับคู่ '+t.matchingScore.toLocaleString('en-US')+' รวมโบนัส 1,200 คะแนน';
      }
      if(node.textContent)node.hidden=false;
    }).catch(()=>{});
})();
  document.addEventListener('click',e=>{
    const workHeading=e.target.closest('#home details[data-private-work] > summary');
    if(workHeading){
      e.preventDefault();
      workHeading.parentElement.open=!workHeading.parentElement.open;
      return;
    }
    const button=e.target.closest('button');
    if(!button)return;
    if(button.dataset.destination)location.assign(button.dataset.destination);
    else if(button.dataset.go==='menu'||button.classList.contains('next-menu')){
      const menu=document.querySelector('[data-fold],details');
      if(menu){menu.open=true;menu.scrollIntoView();}
      else location.assign('/my-mmd/home');
    }
  });
  const points=document.getElementById('member-points');
  if(!points)return;
  fetch('/api/member/app/points',{cache:'no-store',credentials:'same-origin',headers:{accept:'application/json'}})
    .then(async r=>{if(!r.ok)throw Error();return r.json()})
    .then(payload=>{
      const data=payload.data||payload;
      const summary=data.summary;
      if(data.state!=='resolved'||!Number.isFinite(summary?.confirmedBalance))throw Error();
      const totals=[['ใช้ได้',summary.confirmedBalance],['รอยืนยัน',summary.pendingPoints],['หมดอายุ',summary.expiredPoints]];
      points.replaceChildren();
      for(const [name,n] of totals.filter(([,n])=>Number.isFinite(n))){
        if(points.childNodes.length)points.append(' · ');
        const label=document.createElement('span');
        label.dataset.mmdLabel='';label.textContent=name;
        points.append(label,' '+n.toLocaleString(document.documentElement.lang));
      }
    }).catch(()=>{points.textContent='ยังอ่านคะแนนไม่ได้'});
}

export function withMemberHome(worker,readTruth,memberScope){
  return {...worker,async fetch(request,env,ctx){
    const url=new URL(request.url);
    if (['https://mmdbkk.com','https://www.mmdbkk.com'].includes(url.origin) && ['/my-mmd/payments/receipts','/my-mmd/payments/receipt-style-v1.css'].includes(url.pathname)) return env.MEMBER_PAGES_WORKER.fetch(request);
    const finalHome = env?.MY_MMD_PRODUCTION_NEXT_LV_ENABLED === 'true';
    if (isMyMmdHomeLiffRequest(request, finalHome)) {
      if (url.origin === 'https://www.mmdbkk.com') return go('https://mmdbkk.com'+url.pathname+url.search);
      return renderLiffHomeReturnShell(request, finalHome);
    }
    if(request.method==='GET' && ['https://mmdbkk.com','https://www.mmdbkk.com'].includes(url.origin) && /^\/my-mmd\/payments\/?$/.test(url.pathname))
      return withPaymentCenterLocale(await worker.fetch(request,env,ctx));
    const rootEntry=url.pathname===root||(url.pathname==='/my-mmd'&&!/(?:^|;\s*)mmd_care_back_wish_link=/.test(request.headers.get('cookie')||''));
    const homePath=rootEntry||[home,root+'entry'].includes(url.pathname)||stories.has(url.pathname);
    // V Final: with Production Next LV on, Home and its entry belong to the pinned
    // Next LV route in the inner gateway (it sends anonymous visitors to LINE and
    // serves the release-checked origin). Stories keep this handler.
    const nextLvHome=env?.MY_MMD_PRODUCTION_NEXT_LV_ENABLED==='true'&&typeof env?.MY_MMD_NEXT_LV_ORIGIN?.fetch==='function'&&
      /^[a-f0-9]{64}$/.test(env?.MY_MMD_NEXT_LV_RELEASE||'')&&(rootEntry||[home,root+'entry'].includes(url.pathname));
    if(nextLvHome)return worker.fetch(request,env,ctx);
    if(!['https://mmdbkk.com','https://www.mmdbkk.com'].includes(url.origin)||!homePath)return worker.fetch(request,env,ctx);
    // Deep links carrying an existing payment or campaign intent retain the original handler.
    if(rootEntry&&[...url.searchParams.keys()].some(k=>k!=='lang'))return worker.fetch(request,env,ctx);
    if(request.method!=='GET'&&request.method!=='HEAD')return worker.fetch(request,env,ctx);
    if(url.hostname==='www.mmdbkk.com')return go('https://mmdbkk.com'+url.pathname+url.search);
    try{
      const purpose=url.pathname===home&&url.searchParams.get('after_private_ad')==='1'?'private-ad-close':'member-home';
      const truth=await readTruth(request,env,purpose);
      if(!truth.ok && truth.status===403 && ['identity_unresolved','no_entitlement'].includes(truth.reason))return membershipReview(request,truth.reason);
      if(!truth.ok && truth.status===503 && await verifiedPendingIdentity(request,env,ctx,worker))return membershipReview(request,'identity_unresolved');
      if(!truth.ok)return truth.status===401?go(signIn):problem(503,'ยังอ่านข้อมูลสมาชิกไม่ได้');
      const scope=await memberScope(request,truth.payload);
      if(!scope||!['public','private'].includes(scope.lane))return problem(403,'ยังยืนยันสิทธิ์สมาชิกไม่ได้');
      const priv=scope.lane==='private',story=stories.get(url.pathname);
      if(story&&priv!==['about-sigil','sigil-lift'].includes(story))return problem(403,'เนื้อหานี้อยู่คนละสิทธิ์สมาชิก');
      let html;
      if(rootEntry||url.pathname===root+'entry'){
        html=renderCareBackAd(artwork('ad'),priv);
        if(priv) html=html.replace("location.replace('/my-mmd/home')", "location.replace('/my-mmd/home?after_private_ad=1')");
      }else{
        const english=Boolean(story && url.searchParams.get('lang')==='en');
        html=artwork(story||(priv?'private':english?'en':'th'));
        if(!priv && url.pathname===home){
          const state=await recentCurated(request,env);
          html=addRecentSection(html,state,english);
        }
        if(url.pathname===home){
          if(priv){
            html=html.replace(/(<main id="home"[^>]*>)<img [^>]*>/,(_,main)=>main+
              '<header class="sigil-mast"><img src="'+privateLogo+'" alt="SĪGIL 2027"><span>SĪGIL PRIVATE</span></header>'+
              '<section class="sigil-now"><img src="'+door+'" alt=""><h1>SĪGIL NOW</h1></section>');
            html=html.replace(/<img src="[^"]+" alt="ค้นหาและจอง งานของฉัน เมนูของคุณ">/,'<h2 class="sigil-menu-title" data-mmd-label>เมนูของคุณ</h2>');
            const dock=artwork('th').match(/<nav class="bottom-nav"[^>]*>[\s\S]*?<\/nav>/)?.[0];
            if(dock)html=html.replace(/<footer><img [^>]*><\/footer>/,()=>'<footer class="sigil-dock">'+dock+'</footer>');
            const discovery='<section class="mmd-discovery" style="margin:16px;padding:16px"><h2 data-mmd-label>นายแบบใหม่</h2><a data-mmd-label href="https://sigil.mmdbkk.com/sigil/booking?scope=private&amp;mode=search">ดูแคตตาล็อก</a></section>';
            html=html.replace('%%POINTS%%</div></section>',()=> '%%POINTS%%</div></section>'+discovery);
            html=html.replace('<details><summary>งานและการชำระเงิน</summary>',
              '<details data-private-work><summary>งานและการชำระเงิน</summary>');
            html=html.replace('<li>Points & Wallet</li>','<li>Points & Wallet</li><li><a style="display:block;color:inherit;text-decoration:none" href="/my-mmd/payments">Payment Center</a></li>');
          }else{
            html=replaceCastPortraits(html).replace(/(<span class="next-brand is-mmd"><img src=")[^"]+"/,(_,prefix)=>prefix+curatedLogo+'"');
            html=html.replace(/(<details\b[^>]*data-fold="work"[\s\S]*?<button\b[^>]*data-go="wallet"[^>]*>[\s\S]*?<\/button>)/,'$1<a class="row" href="/my-mmd/payments"><span>Payment Center</span></a>');
          }
        }
        if(url.pathname===home)html=html.replace(/(<section class="mmd-discovery" style="margin:16px;padding:16px[^>]*>[\s\S]*?)<\/section>/,(_,section)=>section+'<p><a data-mmd-label href="/member/kenji">ให้ Kenji หาตามสเปก</a></p></section>');
        if(!priv && url.pathname===home){
          const panel=html.match(/<section class="mmd-discovery"[^>]*>[\s\S]*?<\/section>/)?.[0];
          if(panel)html=html.replace(panel,'').replace('<main>',()=>'<main>'+panel);
        }
        if(priv && url.pathname===home)html=html.replace('%%POINTS%%','%%POINTS%%<span id="vip-term" hidden role="status" style="white-space:normal;color:#ffe2a9;background:#211e19;line-height:1.65"></span>');
        html=wire(html,priv)
        .replace('%%MEMBER%%',priv?'สมาชิก Private':'สมาชิก Curated')
        .replace('%%POINTS%%','<span id="member-points" aria-live="polite">กำลังอ่านคะแนน</span>');
      }
      if (!story) {
        const extras='<style>'+fonts+localeCss+' #home:has(.sigil-mast)::before{content:none}.sigil-menu-title{margin:20px 6% 8px}.sigil-mast{display:flex;align-items:center;justify-content:space-between;padding:8px 18px;color:#e5d7b8;letter-spacing:.1em}.sigil-mast img{width:90px;height:44px;object-fit:contain}.sigil-now{position:relative}.sigil-now img{width:100%;height:155px;object-fit:cover;display:block}.sigil-now h1{position:absolute;bottom:12px;left:20px;margin:0;color:#fff8ed;font-size:24px}.next-brand.is-mmd{height:38px}.next-brand.is-mmd img{position:static;width:auto;height:100%!important;max-width:100%!important;object-fit:contain}.sigil-dock{pointer-events:auto;background:#111312;border-top:1px solid #353431}.sigil-dock nav{display:flex;justify-content:space-evenly}.sigil-dock button{min-height:52px;flex:1;background:transparent;border:0;color:#e6d7b5}.sigil-dock svg{width:18px;height:18px;display:block;margin:0 auto 3px;fill:none;stroke:currentColor;stroke-width:1.6}.mmd-discovery a,.mmd-discovery a:visited{display:inline-flex;align-items:center;min-height:44px;color:inherit}.mmd-discovery h2{margin:0}.mmd-discovery p{margin:4px 0}'+'</style><script>'+localeScript('home',priv?'sigil':'public')+'</script>';
        html=html.replace('</html>',()=>extras+'</html>');
      }
      return new Response(request.method==='HEAD'?null:html,{headers:{...headers,'Content-Type':'text/html; charset=utf-8','Content-Security-Policy':"default-src 'none'; img-src data:; font-src data:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'self'"}});
    }catch{return problem(503,'ยังอ่านข้อมูลสมาชิกไม่ได้')}
  }};
}
