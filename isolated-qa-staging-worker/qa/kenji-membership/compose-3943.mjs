// Version-pinned Kenji QA changes only. Never applies to a Production Worker.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
export const BASE_VERSION='f8b23b2f-09b0-48ec-96f8-c30676d0225b';
export const SOURCE_SHA='f8e030f0b678d7035221797232658002b1dfbc17';
export const TARGET='mmd-isolated-qa-staging';
export const BASE_PIN='1d3ad5fc3b368bc16c763b2ba10a5817c4578faf1eaee011c8f521b909d98822';
export const SOURCE_PINS=Object.freeze({
  "payments-worker/reviewed-membership-write-through.js": "39540ea088318da5e8eb104b6c68c259e974f4cf",
  "payments-worker/liff-proof-projection.mjs": "fd9df1c3b8a4dde3808da1d5727b2d68fcb096ab",
  "auth-worker/src/member-entitlement-resolver.js": "c82eb0ab9e10caa1c9dbd4b6a64b82d49be25f42",
  "shared/hype-protected-room-change.mjs": "a8dbd3627737820bda4e82c0e6e85bf27a97a203",
  "shared/membership-promotions.mjs": "b9472c45ca634ad4503ee49e7f8137a02eae5055",
  "payments-worker/membership-promotions-read.js": "9dfc88502107eafdab4227e2b538fd1d81de8975",
  "shared/owner-renewal-approval.mjs": "00a05f21a6687c518bfd9c3a7efead59b4973b56",
  "shared/public-renewal.mjs": "07b43410b09199e4b8c782df07ae7da2dddc1be5",
  "shared/payment-intelligence.mjs": "27bdc52efec4912d7d7f0d311aa54d67b6bdbf2f",
  "shared/membership-promotion-policy.mjs": "cd3dcedf7767f44b5869a1a844476b7f2535ba4e",
  "payments-worker/lib/payment-primitives.js": "849909c289145914cfc67a6eb6703cc9a4412175",
  "payments-worker/membership-line-binding.js": "1f7f3c2b80ccdb6336a63eb944123d0ac493ec0a",
  "shared/liff-signup-package.mjs": "c5d9d117e17f9c5696e528bdf61cb40e1975115a",
  "payments-worker/lib/membership-airtable.js": "3ce17cde2c9fdba990bc81bd803b8a565d444122",
  "shared/care-back-one-plus-one.mjs": "6d5937ce99b3c5bf063472308c7c16ed881710db"
});
export const PREVIOUS=Object.freeze({
  "pr3943/shared/public-renewal.mjs": "6bf128272d66ded06865629f11ff740ccee702b9d1929bc44b2eec9ccb1a0834",
  "pr3943/shared/hype-protected-room-change.mjs": "441d43342ccfbb32c401bf74540a9de31a6311afc9774166d8c42d93d5e9a8ef",
  "pr3943/shared/membership-promotion-policy.mjs": "8625bf2778bd4231d0ea7846fafed5f335c3b11327ebd622afc6559492a2ca25",
  "pr3943/payments-worker/membership-line-binding.js": "92080a36593ddd1290c8c201e1b942bb527d2646e924c08b113427100cf2c2b8",
  "pr3943/isolated-qa-staging-worker/qa/kenji-membership/post-payment-projection-3943.mjs": "b73659393211d8d15982545c4cb34e1c9ed4714402f4b6c47f2fbb76397b4c55",
  "pr3943/auth-worker/src/member-entitlement-resolver.js": "bc96e87a4b3fcda12233bd8d9de90d77e6619f28d078cec1491eb8583270f52b",
  "pr3943/payments-worker/lib/payment-primitives.js": "4e62b2e5fe945ea425fb8aa3961b42bdd427e3b99069e31ca566b6aed45a9d9d",
  "pr3943/shared/payment-intelligence.mjs": "ac2a5372b93aa3da02d50395e218d95c9f4184e405dedb3b677c7ed90f41f8da",
  "pr3943/payments-worker/liff-proof-projection.mjs": "dc02cc12e8bb321e630f51d6ccceaa87c4d9cc666883fcda8c3116e3f2bd3d55",
  "pr3943/payments-worker/membership-promotions-read.js": "0e335e5cb0211c329771aed28099d1dcd8679a28f510687ba6893618c86d28db",
  "pr3943/shared/liff-signup-package.mjs": "2d6e2e81635cc6863ffcc74eff490eaafc8d20019da51db45648b8ddccf59799",
  "pr3943/shared/membership-promotions.mjs": "5774c49c0aa0400820f80ce174cd3fc66d7a63b5e0532281cda03580b1bbc649",
  "pr3943/payments-worker/reviewed-membership-write-through.js": "659ee1c8188b8f4aff87e9c2fbbf418aa069fcc2d6a4861f8096b9406deb173f",
  "pr3943/shared/owner-renewal-approval.mjs": "94df38eccdbc90c0552c7030e99aa8e388be078533d64da48bb532d055d092e7"
});
const SOURCE_DIR='isolated-qa-staging-worker/qa/kenji-membership';
export const sha256=content=>createHash('sha256').update(content).digest('hex');
function gitSha(body){const b=Buffer.from(body);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
export function patchHandoff(source){
  if(sha256(source)!==BASE_PIN || !source.includes("ROOT+'/post-payment-check'"))throw Error('Kenji QA v444 baseline mismatch');
  return source;
}
export const MENU_PIN='a15ccd1748b15f58959313463bb6aeb751ab786e3dbd7c3e42d126fb6063e37f';
export function patchMenu(source,route){
  if(sha256(source)!==MENU_PIN)throw Error('QA menu drift');
  if(route!=='https://liff.line.me/2012247942-w3oDpgpB/?intent=status&view=home&section=updates')throw Error('Wrong Next LV route');
  const anchor="<h1>Rich Menu</h1><nav>";
  if(source.split(anchor).length!==2)throw Error('Ambiguous menu');
  return source.replace(anchor,anchor+'<a href="'+route.replaceAll('&','&amp;')+'"><small>Private</small> PRIVÉ UPDATE ↗</a>').replace('ทั้ง 7 ปุ่ม','Rich Menu');
}
// Delta for #3942 only. v445 already includes the v444 -> v445 payment and menu work.
export const NEWS_BASE='edad25c2-91d8-4f07-8b35-9181dcb0ceab';
const NEWS_PIN='c3bc1cd81d16b8910f81392cae7e587b7da104d2c4d1f5831ceb016f50f5ee0e';

// A display preference, consumed only after the existing account/tier confirmation.
// Never derive an arbitrary navigation target or an access decision from it.
export function resumeNews(url, started, marker, now) {
  const q=url.searchParams;
  const age=now-Number(started);
  if(!started || marker!==started || !(age>=0 && age<600000)) return false;
  if(url.pathname!=='/member/liff' || url.hash || !q.get('code') || !q.get('state')) return false;
  const expected={intent:'status',return_to:'/my-mmd/entry',view:'home',section:'updates'};
  const transport=['code','state','liffClientId','liffRedirectUri','friendship_status_changed','lineAppVersion'];
  return Object.entries(expected).every(([key,val])=>q.get(key)===val) &&
    [...q.keys()].every(k=>q.getAll(k).length===1 && (Object.hasOwn(expected,k) || transport.includes(k)));
}

export function patchNews(source) {
  if(sha256(source)!==NEWS_PIN) throw Error('v445 LINE shell drift');
  function edit(anchor,value){
    if(source.split(anchor).length!==2) throw Error('unexpected LINE shell anchor: '+anchor);
    source=source.replace(anchor,()=>value);
  }
  const start='window.sessionStorage.setItem(switchKey, String(Date.now()));';
  edit(start,`const startedAt = String(Date.now());
      window.sessionStorage.setItem(switchKey, startedAt);
      if (config.focusUpdates) window.sessionStorage.setItem(switchKey + ":news", startedAt);
      else window.sessionStorage.removeItem(switchKey + ":news");`);
  const callback='const callbackUrl = new URL(window.location.href);';
  edit(callback,`${callback}
  ${resumeNews.toString()}
  let returnToNews = false;
  if (confirmSwitch) try {
    const marker = window.sessionStorage.getItem(switchKey + ":news");
    window.sessionStorage.removeItem(switchKey + ":news");
    returnToNews = resumeNews(callbackUrl, window.sessionStorage.getItem(switchKey), marker, Date.now());
  } catch { returnToNews = false; }`);
  edit('proceed.onclick=()=>{if(live())openVerifiedHome()};',`proceed.onclick=()=>{
          if (!live()) return;
          if (returnToNews) config.focusUpdates = true;
          openVerifiedHome();
        };`);
  edit('if (config.entryPath === "/my-mmd/entry" && !config.switching) {',`if (config.focusUpdates) {
      link.searchParams.set("view", "home");
      link.searchParams.set("section", "updates");
    } else if (config.entryPath === "/my-mmd/entry" && !config.switching) {`);
  edit('freshIdentity: vfinalParity ||', 'freshIdentity: vfinalParity || (!commerceReturn && wantsUpdates(request)) ||');
  edit('/?intent=status${vfinalParity ?', '/?intent=status${!commerceReturn && !vfinalParity && !switching && wantsUpdates(request) ? "&amp;view=home&amp;section=updates" : ""}${vfinalParity ?');
  return source;
}

async function composeNews(input,output){
  const name='liff-home-return-shell.mjs';
  const body=patchNews(await readFile(join(input,name),'utf8'));
  const manifest={worker:TARGET,base_version:NEWS_BASE,modules:{
    [name]:{before:NEWS_PIN,after:sha256(body),bytes:Buffer.byteLength(body)}
  }};
  await mkdir(output,{recursive:false});
  await writeFile(join(output,name),body,{flag:'wx'});
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}

// Follow-up to merged #3980. This opt-in view preserves the existing diagnostic and
// every account/checkout path; v452 includes unrelated TMIB work and must be preserved.
export const ELITE_BASE='7fe988d5-cf90-406c-8fb3-09fa6df2ad56';
const ELITE_HANDOFF_PIN='c174de12caa3bb8eb44f228381c05ad7482ece00baca749b0119261ccca79d3a';
const ELITE_ADAPTER_PIN='da2ef221c9e367e0a763df8fce16dd7237794d66eb7f3d643ff59a6602501417';
const ELITE_ADAPTER_AFTER='063b2f06a42be046b4dc3eb11feb25e7e139bc49de13abb8595db502fce25716';
export function patchElitePreviewHandoff(source){
  if(sha256(source)!==ELITE_HANDOFF_PIN)throw Error('Elite QA handoff drift');
  const edit=(from,to)=>{
    if(source.split(from).length!==2)throw Error('Elite QA anchor drift');
    source=source.replace(from,()=>to);
  };
  edit('import {runSignup22PostPaymentCheck} from', 'import {runSignup22PostPaymentCheck,runEliteCardPreview} from');
  edit("if(url.search!=='?candidate=3943')return fail(400,'QA_INPUT');",
       "if(url.search==='?candidate=3943&view=elite-card')return runEliteCardPreview();\n    if(url.search!=='?candidate=3943')return fail(400,'QA_INPUT');");
  return source;
}
async function composeElitePreview(input,output,repoRoot){
  const handoff='kenji-membership-signup.mjs';
  const adapterPath=SOURCE_DIR+'/post-payment-projection-3943.mjs';
  const adapter='pr3943/'+adapterPath;
  const old=await readFile(join(input,adapter));
  if(sha256(old)!==ELITE_ADAPTER_PIN)throw Error('Elite QA diagnostic drift');
  const candidate=await readFile(join(repoRoot,adapterPath),'utf8');
  if(sha256(candidate)!==ELITE_ADAPTER_AFTER)throw Error('Elite QA preview source drift');
  const changes={
    [handoff]:patchElitePreviewHandoff(await readFile(join(input,handoff),'utf8')),
    [adapter]:candidate
  };
  const manifest={worker:TARGET,base_version:ELITE_BASE,scope:'elite-preview',modules:{}};
  await mkdir(output,{recursive:false});
  for(const [name,body] of Object.entries(changes)){
    const p=join(output,name);await mkdir(dirname(p),{recursive:true});
    await writeFile(p,body,{flag:'wx'});
    manifest.modules[name]={before:name===handoff?ELITE_HANDOFF_PIN:ELITE_ADAPTER_PIN,after:sha256(body),bytes:Buffer.byteLength(body)};
  }
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
// #3982 mobile follow-up: ChatGPT appends a presentation-only UTM.
 // Keep every access guard, fixture, and JSON diagnostic request unchanged.
export const ELITE_INPUT_BASE='9d63cec1-0d59-4857-b855-911b81ae599a';
const ELITE_INPUT_PIN='c60a8669dc6d976bac54fd01640816f6429497e9e0d1c1646bff8ebaba24b01c';
export function isElitePreviewQuery(url){
  const q=url.searchParams;
  return q.getAll('candidate').length===1 && q.get('candidate')==='3943' &&
    q.getAll('view').length===1 && q.get('view')==='elite-card' &&
    (q.getAll('utm_source').length===0 ||
      (q.getAll('utm_source').length===1 && q.get('utm_source')==='chatgpt.com')) &&
    [...q.keys()].every(k=>['candidate','view','utm_source'].includes(k));
}
export function patchEliteInputHandoff(source){
  if(sha256(source)!==ELITE_INPUT_PIN)throw Error('Elite QA v455 handoff drift');
  const anchor="if(url.search==='?candidate=3943&view=elite-card')return runEliteCardPreview();";
  if(source.split(anchor).length!==2)throw Error('Elite QA input anchor drift');
  return source.replace(anchor,()=>`if((${isElitePreviewQuery.toString()})(url))return runEliteCardPreview();`);
}
async function composeEliteInput(input,output){
  const name='kenji-membership-signup.mjs';
  const body=patchEliteInputHandoff(await readFile(join(input,name),'utf8'));
  const manifest={worker:TARGET,base_version:ELITE_INPUT_BASE,scope:'elite-input',modules:{
    [name]:{before:ELITE_INPUT_PIN,after:sha256(body),bytes:Buffer.byteLength(body)}
  }};
  await mkdir(output,{recursive:false});
  await writeFile(join(output,name),body,{flag:'wx'});
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
// Render only the existing #3943 verified, replay-checked fixtures. The injected
// reader receives synthetic dependencies, never the Worker's account or storage.
export async function renderStatusCards(runPackage,homeGrants,confirmedStatusText){
  const names={mmd_member:['MMD Member','member'],elite:['Elite','elite'],standard:['Standard','standard'],premium:['Premium','premium']};
  const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const headers={'Content-Type':'text/html; charset=utf-8','Cache-Control':'private, no-store',
    'Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow','X-Content-Type-Options':'nosniff',
    'Content-Security-Policy':"default-src 'none'; img-src 'self'; style-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'"};
  const requireMatch=ok=>{if(!ok)throw Error('QA status mismatch')};
  const cards=[];
  try{
    for(const [pkg,[label,art]] of Object.entries(names)){
      const r=await runPackage(pkg,true);
      requireMatch(r.passed&&r.package_code===pkg&&r.replay_no_write&&r.immutable_payment_proof_member_entitlement);
      const world=r.canonical_capability==='public_member'?'public':'private';
      const ref='QA-00000000-0000-4000-8000-'+String(cards.length+1).padStart(12,'0');
      const plan={ref,package_code:pkg,amount_thb:r.amount_thb,total_years:r.years,bonus_days:r.bonus_days,
        proof_pending:true,review_required:false,grant:{count:1,start:r.fixture_paid_at,end:r.fixture_expire_at,capability:r.canonical_capability}};
      const read=async scope=>{
        const request=new Request(origin+'/qa/kenji-membership/signup/home/'+scope,{method:'POST',
          headers:{Origin:origin,'X-Kenji-View':'home','Content-Type':'application/json'},body:'{}'});
        const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942'};
        const response=await homeGrants(request,env,{
          verifiedHomeAccount:async()=>({subject:'fixture-'+pkg,accountKey:'fixture-'+pkg}),
          checkout:async()=>Response.json({ok:true,simulation:true,production_write:false,plans:[plan]})
        },scope);
        const data=await response.json();
        requireMatch(response.ok&&data.ok&&data.world===scope&&Array.isArray(data.rows));
        return data;
      };
      const data=await read(world);
      requireMatch(data.rows.length===1&&data.rows[0].label===label&&data.rows[0].ref===ref.slice(-5)&&data.rows[0].end===r.fixture_expire_at);
      requireMatch((await read(world==='public'?'private':'public')).rows.length===0);
      const status=confirmedStatusText(data,world);
      requireMatch(status.startsWith(label+' · ')&&!/[<>&]/.test(status));
      const term=r.years+' ปี'+(r.bonus_days?' + '+r.bonus_days+' วัน':'');
      cards.push(`<section data-world="${world}"><h2>${label}</h2><figure class="member-card-art"><img src="/my-mmd-next-lv/member-card/${art}.webp" alt="บัตรทดสอบ ${label}"><span class="member-card-flag">แพ็กเกจทดสอบ</span></figure><p>${status}</p><div class="quiet-meta"><span>แพ็กเกจ</span><strong>฿${r.amount_thb.toLocaleString('en-US')} · ${term}</strong></div></section>`);
    }
    return new Response(`<!doctype html><html lang="th" data-mmd-app="2027"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><title>MY STATUS · Kenji QA</title><link rel="stylesheet" href="/my-mmd-next-lv/skin.css"><link rel="stylesheet" href="/my-mmd-next-lv/next-lv.css"><link rel="stylesheet" href="/my-mmd-next-lv/next-runtime.css"></head><body><div id="app"><main data-fixture="3943"><p class="eyebrow">KENJI QA · ทดสอบการแสดงผล</p><h1>MY STATUS</h1><p>ข้อมูลจำลอง 4 บัญชีแยกกัน ไม่มีการรับเงินหรือบันทึกสิทธิ์จริง</p>${cards.join('')}</main></div></body></html>`,{headers});
  }catch{return new Response('QA status unavailable',{status:503,headers})}
}

export const STATUS_BASE='92fd4e39-e02d-42c0-a851-32464e292260';
export function isStatusQuery(url){
  const q=url.searchParams;
  return q.getAll('candidate').length===1&&q.get('candidate')==='3943'&&
    q.getAll('view').length===1&&q.get('view')==='status-cards'&&
    (!q.has('utm_source')||(q.getAll('utm_source').length===1&&q.get('utm_source')==='chatgpt.com'))&&
    [...q.keys()].every(k=>['candidate','view','utm_source'].includes(k));
}
export function statusChanges(handoff,adapter,home){
  if(sha256(handoff)!=='d46a376f7dbbcf42f40fe19a706fc6c4db69a5feedd41ba6a66265425395c99f'||
     sha256(adapter)!=='063b2f06a42be046b4dc3eb11feb25e7e139bc49de13abb8595db502fce25716'||
     sha256(home)!=='91aeaec4a0765a65feb437fd745d2373e9313ef7b935debece462f83d6cf6125')throw Error('QA v456 source mismatch');
  const edit=(a,b)=>{
    if(handoff.split(a).length!==2)throw Error('Status anchor drift');
    handoff=handoff.replace(a,()=>b);
  };
  edit("import {homeGrants} from","import {homeGrants,confirmedStatusText as statusText3943} from");
  edit('runSignup22PostPaymentCheck,runEliteCardPreview}', 'runSignup22PostPaymentCheck,runEliteCardPreview,runStatusCards}');
  const anchor='if((function isElitePreviewQuery(url){';
  edit(anchor,`if((${isStatusQuery.toString()})(url))return runStatusCards(homeGrants,statusText3943);\n    ${anchor}`);
  return {'kenji-membership-signup.mjs':handoff,['pr3943/'+SOURCE_DIR+'/post-payment-projection-3943.mjs']:
    adapter+'\n'+renderStatusCards.toString()+'\nexport function runStatusCards(home,text){return renderStatusCards(runPackage,home,text)}\n'};
}
async function composeStatus(input,output){
  const name='pr3943/'+SOURCE_DIR+'/post-payment-projection-3943.mjs';
  const read=k=>readFile(join(input,k),'utf8');
  const before={'kenji-membership-signup.mjs':await read('kenji-membership-signup.mjs'),[name]:await read(name)};
  const changes=statusChanges(before['kenji-membership-signup.mjs'],before[name],await read('home-grants.mjs'));
  const manifest={worker:TARGET,base_version:STATUS_BASE,scope:'status-cards',modules:{}};
  await mkdir(output,{recursive:false});
  for(const [key,value] of Object.entries(changes)){
    const f=join(output,key);
    await mkdir(dirname(f),{recursive:true});
    await writeFile(f,value,{flag:'wx'});
    manifest.modules[key]={before:sha256(before[key]),after:sha256(value),bytes:Buffer.byteLength(value)};
  }
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}

// Keep the pinned Home renderer intact. Run only in the QA adapter after
// its runtime digest check, before it binds fetch to the live-session guard.
export const HOME_BASE='40ef1acf-5521-4ea9-b5f1-06477a6c250d';
const HOME_ENTRY='188216e59eb4572ea98a0286de1332cb0b6497d84d4b8841b1ce46b18d736cc7';
export function preferPublicReceipts(source,once){
  const start=source.indexOf("    if(world==='public'){\n      const profile=await fetch('/member/kenji/profile'");
  const end=source.indexOf("    if(world==='private'){",start);
  const valid="    if(!data.ok||data.world!==world||!Array.isArray(data.rows))throw Error();";
  if(start<0||end<=start||source.indexOf(valid)<end)throw Error('QA receipt reader drift');
  // Preserve the existing Curated demo only for a successful empty lookup.
  // A failed lookup must never show the demo in place of a confirmed receipt.
  const demo=source.slice(start,end);
  once(demo,'');
  once(valid,[
    valid,
    "    if(world==='public'&&data.rows.length){",
    "      const tiers=new Set(['MMD Member','Elite']);",
    "      for(const row of data.rows){",
    "        if(!tiers.delete(row.label)||typeof row.ref!=='string'||!/^[a-f0-9]{5}$/.test(row.ref)||",
    "           typeof row.end!=='string'||!(Date.parse(row.end)>Date.now()))throw Error();",
    "      }",
    "      if(badge)badge.textContent='QA · MY STATUS · ถาม Kenji ↗';",
    "    }",
    demo.replace("if(world==='public'){","if(world==='public'&&!data.rows.length){")
  ].join('\n'));
}

export function patchHomeStatus(entry,home){
  if(sha256(entry)!==HOME_ENTRY||sha256(home)!=='91aeaec4a0765a65feb437fd745d2373e9313ef7b935debece462f83d6cf6125')
    throw Error('Home QA source mismatch');
  const anchor="  once('async function readHome(rt,m){',";
  if(entry.split(anchor).length!==2)throw Error('Home QA adapter mismatch');
  return entry.replace(anchor,()=>'  ('+preferPublicReceipts.toString()+')(source,once);\n'+anchor);
}

async function composeHomeStatus(input,output){
  const name='entry3250.mjs';
  const before=await readFile(join(input,name),'utf8');
  const after=patchHomeStatus(before,await readFile(join(input,'home-grants.mjs'),'utf8'));
  const manifest={worker:TARGET,base_version:HOME_BASE,scope:'home-status',modules:{
    [name]:{before:sha256(before),after:sha256(after),bytes:Buffer.byteLength(after)}
  }};
  await mkdir(output,{recursive:false});
  await writeFile(join(output,name),after,{flag:'wx'});
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}

export async function compose(input,output,repoRoot,version,scope='signup'){
  if(scope==='home-status'){
    if(version!==HOME_BASE)throw Error('Home QA version mismatch');
    return composeHomeStatus(input,output);
  }
  if(scope==='status-cards'){
    if(version!==STATUS_BASE)throw Error('Status QA version mismatch');
    return composeStatus(input,output);
  }
  if(scope==='elite-input'){
    if(version!==ELITE_INPUT_BASE)throw Error('Active Elite QA input version mismatch');
    return composeEliteInput(input,output);
  }
  if(scope==='elite-preview'){
    if(version!==ELITE_BASE)throw Error('Active Elite QA version mismatch');
    return composeElitePreview(input,output,repoRoot);
  }
  if(scope==='news'){
    if(version!==NEWS_BASE) throw Error('Active news QA version mismatch');
    return composeNews(input,output);
  }
  if(scope!=='signup') throw Error('Unknown QA scope');
  if(version!==BASE_VERSION)throw Error('Active QA version mismatch');
  patchHandoff(await readFile(join(input,'kenji-membership-signup.mjs'),'utf8'));
  const changes={};
  for(const [path,pin] of Object.entries(SOURCE_PINS)){
    const src=await readFile(join(repoRoot,path),'utf8');
    if(gitSha(src)!==pin)throw Error('Candidate blob mismatch: '+path);
    changes['pr3943/'+path]=src;
  }
  const adapterPath=SOURCE_DIR+'/post-payment-projection-3943.mjs';
  const adapter=await readFile(join(repoRoot,adapterPath),'utf8');
  if(!adapter.includes("export const CANDIDATE_SHA = '"+SOURCE_SHA+"'"))throw Error('Diagnostic source mismatch');
  changes['pr3943/'+adapterPath]=adapter;
  const manifest={worker:TARGET,base_version:BASE_VERSION,candidate_sha:SOURCE_SHA,modules:{}};
  for(const [name,body] of Object.entries(changes)){
    const before=await readFile(join(input,name)).then(sha256,e=>{if(e.code==='ENOENT')return null;throw e;});
    if(before!==(PREVIOUS[name]??null))throw Error('QA module drift: '+name);
    const after=sha256(body);
    if(before!==after)manifest.modules[name]={before,after,bytes:Buffer.byteLength(body)};
  }
  // Generate the link from the same trusted request path as the QA navigation test.
  const {resolveRichMenuNavigation}=await import('../../../member-dashboard-chat-worker/src/rich-menu-navigation-reply.mjs');
  const event={type:'postback',postback:{data:'mmd_action=rich_menu&menu=private&button=4'}};
  const qaRequest=new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/line-menu');
  const reply=await resolveRichMenuNavigation(event,{qaRequest});
  const menu='qa-menu-links.mjs';
  changes[menu]=patchMenu(await readFile(join(input,menu),'utf8'),reply.cta_route);
  manifest.modules[menu]={before:MENU_PIN,after:sha256(changes[menu]),bytes:Buffer.byteLength(changes[menu])};
  await mkdir(output,{recursive:false});
  for(const name of Object.keys(manifest.modules)){
    const p=join(output,name);await mkdir(dirname(p),{recursive:true});await writeFile(p,changes[name],{flag:'wx'});
  }
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
if(process.argv[1]&&await realpath(resolve(process.argv[1])).catch(()=>null)===fileURLToPath(import.meta.url)){
  const [,,input,output,repoRoot,version,scope]=process.argv;
  if(!input||!output||!repoRoot||!version)throw Error('usage: node compose-3943.mjs <pinned-qa-export> <new-delta-directory> <candidate-repo-root> <active-version-id> [signup|news|elite-preview|elite-input|status-cards|home-status]');
  console.log(JSON.stringify(await compose(resolve(input),resolve(output),resolve(repoRoot),version,scope),null,2));
}
