import {fonts} from './locale-fonts.mjs';
import {localeCss,localeScript} from './member-locale.mjs';
import {discovery} from './kenji-discovery.mjs';
import {kenjiPage,kenjiCss} from './kenji-live-skin.mjs';
import {kenjiLockedPage,lockedCss,lockedState} from './kenji-locked-page.mjs';

const headers={'cache-control':'private, no-store','referrer-policy':'no-referrer','x-content-type-options':'nosniff','x-robots-tag':'noindex'};
const csp="default-src 'none'; script-src 'self'; style-src 'self'; connect-src 'self'; img-src data:; font-src data:; frame-ancestors 'self'; form-action 'none'; base-uri 'none'";
const reply=(body,type,status=200)=>new Response(body,{status,headers:{...headers,'content-type':type,'content-security-policy':csp}});
const enc=new TextEncoder();

export async function memberScope(request, payload) {
  const m=payload?.membership;
  const r=payload?.resolver_snapshot;
  if(payload?.identity_status!=='resolved'||r?.fail_closed!==true||r.member_blocked!==false||m?.member_blocked!==false)return null;
  const privateTier=['private_standard','private_premium','vip','svip','black_card'].includes(m.level);
  const active=r.capability_state?.active??[];
  const expiring=r.capability_state?.expiring_soon??[];
  const lane=privateTier && [...active,...expiring].includes(m.level) && m.private_visibility_envelope && m.private_visibility_envelope!=='none'?'private':m.public_service_access===true?'public':null;
  const session=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd_liff_session=([^;]+)(?:;|$)/)?.[1];
  if(!session||!lane)return null;
  const key=await crypto.subtle.importKey('raw',enc.encode(session),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const sign=async purpose=>Array.from(new Uint8Array(await crypto.subtle.sign('HMAC',key,enc.encode('kenji-member-v1/'+lane+'/'+purpose))),x=>x.toString(16).padStart(2,'0')).join('');
  return {lane,thread:await sign('history'),sign};
}

function chatClient(){
  const form=document.querySelector('form'),input=form.elements.question,button=form.querySelector('button');
  const log=document.querySelector('[role=log]'),status=document.querySelector('[role=status]');
  const thread=document.body.dataset.thread,key='mmd.kenji.v1.'+thread;
  const catalogUrl=lane=>lane==='private'?'https://sigil.mmdbkk.com/sigil/booking?scope=private&mode=search':'https://www.mmdbkk.com/profiles#profiles';
  let turns=[];
  function load(){try{return JSON.parse(localStorage.getItem(key)||'[]').slice(-12)}catch{return turns}}
  function draw(){
    log.replaceChildren();
    for(const t of turns){
      for(const line of ['คุณ · '+t.q,'Kenji · '+t.a]){
        const p=document.createElement('p');p.textContent=line;log.append(p);
      }
      if(t===turns.at(-1) && t.context?.topic==='model-choice'){
        for(const label of ['ดูคนที่เพิ่งเพิ่ม','หาตามสเปก']){
          const choice=document.createElement('button');choice.type='button';choice.dataset.choiceLabel=label==='หาตามสเปก'?'find_match':'recent';choice.textContent=label;
          choice.onclick=()=>{input.value=label;form.requestSubmit()};log.append(choice);
        }
      }
      if(['offer-catalog','open-catalog'].includes(t.context?.topic)){
        const a=document.createElement('a');a.dataset.chatAction='catalog';a.href=catalogUrl(t.context.lane);a.textContent='ดูแคตตาล็อก';log.append(a);
      }
      if(t.coupons){const a=document.createElement('a');a.dataset.chatAction='coupons';a.href='/my-mmd/coupons';a.textContent='ดูคูปอง';log.append(a)}
    }
  }
  turns=load();draw();
  window.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});
  form.onsubmit=async e=>{
    e.preventDefault();const q=input.value.trim();if(!q||button.disabled)return;
    button.disabled=true;input.readOnly=true;status.textContent='Kenji กำลังตอบ…';
    try{
      turns=load();
      const res=await fetch('/api/member/kenji/chat',{method:'POST',credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json','x-kenji-thread':thread},body:JSON.stringify({message:q,previous:turns.at(-1)?.context}),signal:AbortSignal.timeout(30000)});
      const data=await res.json();
      if(res.status===401||res.status===409||data.error==='member_access_unavailable'){log.replaceChildren();location.reload();return}
      if(!res.ok||!data.ok||!data.reply){status.textContent=data.error==='capability_not_allowed'?'เรื่องนี้ต้องตรวจสิทธิ์ผ่านเมนูสมาชิกค่ะ':'ยังไม่ได้รับคำตอบ กรุณาลองอีกครั้ง';return}
      const turn={q,a:data.reply,context:data.kenji_context||null,coupons:!!data.action&&data.capability==='published_promotions'};
      const prior=turns.at(-1);
      turns=[...load(),turn].slice(-12);draw();input.value='';status.textContent='';
      try{localStorage.setItem(key,JSON.stringify(turns))}catch{status.textContent='เบราว์เซอร์นี้บันทึกประวัติไม่ได้'}
      if(turn.context?.topic==='open-catalog'){
        location.assign(catalogUrl(turn.context.lane));
      }
      if(turn.context?.topic==='open-sourcing'){
        const parts=[...(prior?.context?.topic==='model-choice'?[prior.q]:[]),q];
        const spec=parts.map(x=>x.replace(/\bnew\s*models?\b|อยากดูคนที่เพิ่งเพิ่ม|หาตามสเป[กค]|ให้หา(?:ตามสเป[กค])?|ช่วยหา(?:โมเดล|นายแบบ|คน)?(?:ใหม่)?(?:ให้)?/giu,'').trim()).filter(x=>x && !/^(?:ครับ|ค่ะ|คะ|มีไหม|มีไหมครับ|มีไหมคะ)$/u.test(x)).join(' ');
        try{sessionStorage.setItem('kenji.sourcing.draft',JSON.stringify({thread,spec,at:Date.now()}))}
        catch{status.textContent='เก็บสเปกไม่สำเร็จ กรุณาคัดลอกข้อความก่อนเปิดแบบฟอร์ม';return}
        location.assign('/member/liff?intent=status#kenji-model-request');
      }
    }catch{status.textContent='ติดต่อ Kenji ไม่สำเร็จ กรุณาลองอีกครั้ง'}finally{button.disabled=false;input.readOnly=false}
  };
}
export function kenjiAsset(path){
  if(path==='/member/kenji/skin.css')return reply(kenjiCss+fonts+localeCss,'text/css; charset=utf-8');
  if(path==='/member/kenji/client.js')return reply('('+chatClient.toString()+')();'+localeScript('kenji',null),'text/javascript; charset=utf-8');
}
async function lockedResponse(truth){
  const page=reply(kenjiLockedPage(lockedState(truth)),'text/html; charset=utf-8',truth.ok?403:truth.status);
  const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(lockedCss)));
  const assets='https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
  page.headers.set('content-security-policy',"default-src 'none'; style-src 'sha256-"+btoa(String.fromCharCode(...digest))+"'; img-src "+assets+"; font-src "+assets+"; frame-ancestors 'self'; form-action 'none'; base-uri 'none'");
  return page;
}
export async function lockedPage(request,truth){
  const scope=truth.ok&&await memberScope(request,truth.payload);
  if(!scope)return lockedResponse(truth);
  const page = reply(kenjiPage(scope.lane,scope.thread),'text/html; charset=utf-8');
  const brandCdn = 'https://cdn.prod.website-files.com/68f879d546d2f4e2ab186e90/';
  page.headers.set('content-security-policy', csp
    .replace('img-src data:;', `img-src data: ${brandCdn};`)
    .replace('font-src data:;', `font-src data: ${brandCdn};`));
  page.headers.set('x-mmd-kenji', 'member-app-next-lv');
  return page;
}

const topics=[
  ['member',/^(?:my mmd คืออะไร|my mmd ใช้ทำอะไร|หน้าสมาชิกดูอะไรได้บ้าง)$/i,'เรื่องพื้นที่สมาชิก ให้เปิด MY MMD แล้วเลือกดูสถานะสมาชิกของตัวเองครับ'],
  ['concierge',/^(?:kenji|เคนจิ|ผู้ช่วย)?\s*(?:ช่วยอะไรได้บ้าง|ทำอะไรได้บ้าง)$/i,'เรื่องที่ผมช่วยได้ ลองบอกก่อนว่าอยากไปหน้าไหนใน MY MMD ผมจะช่วยแนะนำทางให้ครับ'],
  ['general',/^mmd(?: privé)?\s*(?:คืออะไร|ให้บริการอะไรบ้าง)$/i,'เรื่องบริการของ MMD Privé เริ่มจากดูข้อมูลโมเดลที่เผยแพร่ไว้ แล้วเลือกคนที่สนใจได้ครับ']
];
export async function continuation(message,previous,scope){
  if(!scope)return {};
  const q=message.trim().replace(/[?？\s]+$/u,'').replace(/(?:ครับ|ค่ะ|คะ)$/u,'').trim();
  const navigation=await discovery(message,previous,scope);
  if(navigation)return navigation;
  const follow=/^(?:แล้ว|งั้น)?\s*(?:เริ่ม(?:ยังไง|อย่างไร|ตรงไหน)|ทำยังไงต่อ|ขั้นตอนต่อไป)$/u.test(q);
  const topic=topics.find(([id,regex])=>follow?id===previous?.topic:regex.test(q));
  if(!topic)return {};
  const signature=await scope.sign('topic/'+topic[0]);
  if(follow&&signature!==previous?.signature)return {};
  return {context:{topic:topic[0],signature},reply:follow?topic[2]:null};
}
