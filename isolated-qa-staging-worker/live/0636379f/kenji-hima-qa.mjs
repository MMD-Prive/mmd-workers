// Only the TMIB gallery uses this handler. Keep it outside ACT-001's free media tree.
export const galleryPath = "/member/api/liff/tmib/galleries/hima-after-05";
export const galleryKey = "qa/hima-after-05/v1/gallery.html";
const webOrigin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const accountOrigin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const members = new Set(["public_member", "elite", "red_card", "private_standard",
  "private_premium", "vip", "svip", "black_card"]);

function memberStatus(session, resolved) {
  if (!resolved) return 503;
  if (!resolved.memberId || resolved.memberId !== session.memberId) return 403;
  const s = resolved.entitlementSnapshot;
  if (!s || s.schema_version !== "my_mmd_entitlement_resolver_v1" ||
      s.source_status !== "verified" || s.fail_closed !== true ||
      !Array.isArray(s.capability_state?.active) || !Array.isArray(s.entitlements)) return 503;
  if (s.member_blocked !== false || s.fast_trust?.active === true) return 403;
  // The resolver includes expiring_soon in active. Guest Pass and grace alone are not memberships.
  const valid = s.capability_state.active.some(cap => members.has(cap) &&
    (cap === "red_card" ? s.access?.red_card_request_lane : s.access?.public_service_access) === true &&
    s.entitlements.some(row => row?.capability === cap &&
      ![row.member_status, row.access_status].some(state =>
        ["blocked","suspended","revoked","expired","pending","pending_review","under_review","restricted","inactive"].includes(state)) &&
      (row.lifecycle === "active" || row.lifecycle === "expiring_soon")));
  return valid ? 200 : 403;
}

export async function handleHimaGallery(request, env, readSession, readProfile) {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  const headers = new Headers({
    "Cache-Control": "private, no-store, max-age=0",
    "Vary": "Origin, Cookie",
    "X-Content-Type-Options": "nosniff",
    "X-Robots-Tag": "noindex, noarchive, noimageindex",
    "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
    "Cross-Origin-Resource-Policy": "same-site"
  });
  const empty = status => new Response(null, { status, headers });
  if (url.origin !== accountOrigin || url.pathname !== galleryPath || url.search) return empty(404);
  if (origin && origin !== webOrigin && origin !== accountOrigin) return empty(403);
  if (origin === webOrigin) {
    headers.set("Access-Control-Allow-Origin", webOrigin);
    headers.set("Access-Control-Allow-Credentials", "true");
    headers.set("Access-Control-Expose-Headers", "X-TMIB-Gallery");
  }
  if (request.method !== "GET") {
    headers.set("Allow", "GET");
    return empty(405);
  }
  try {
    const session = await readSession(request, env);
    if (!session?.lineUserId || session.readGraceOnly === true) return empty(401);
    if (session.memberExists !== true || !session.memberId) return empty(403);
    const status = memberStatus(session, await readProfile(env, session.lineUserId));
    if (status !== 200) return empty(status);
    const file = await env.PRIVATE_MODEL_MEDIA.get(galleryKey);
    if (!file?.body || !file.size) return empty(503);
    headers.set("Content-Type", "text/plain; charset=utf-8");
    headers.set("X-TMIB-Gallery", "hima-after-05-v1");
    return new Response(file.body, { headers });
  } catch {
    return empty(503);
  }
}

import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
import {qaCustomerLinks,subjectDigest} from './private-handoff/customer-identity.mjs';
import {readQaDirectory} from './staging-access.mjs';
import {loadQaReceiptBytes,verifyLinkedQaReceipt} from './qa-linked-receipt.mjs';
import {readSigilReceipt} from './qa-sigil-receipt.mjs';

const pagePath = '/qa/tmib/hima-after-05';
const page = `<!doctype html><html lang="th"><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>HIMA · หลัง EP05 | Kenji QA</title>
<style>body{margin:4vw auto;background:#15171a;color:#eee;font:16px/1.6 system-ui;width:min(92%,760px)}img{display:block;width:100%;margin:16px 0}a,button{color:#eef4c2}button{font:inherit;padding:8px 16px;background:#293836;border:1px solid #889}</style>
<main><small>KENJI QA · TMIB</small><h1>HIMA หลัง EP05</h1>
<button>ยืนยันสิทธิ์และเปิดแกลเลอรี</button>
<p role="status">ใช้บัญชี LINE ทดสอบของ Kenji QA</p>
<section></section></main>
<script>
const button=document.querySelector('button'), statusLine=document.querySelector('p'), gallery=document.querySelector('section');
let cycle=0;
function clearView(){
  cycle++;
  gallery.replaceChildren();
  button.disabled=false;
  statusLine.textContent='ยืนยันสิทธิ์ก่อนชมภาพ';
}
window.addEventListener('pagehide',clearView);
document.addEventListener('visibilitychange',()=>{if(document.hidden)clearView()});
button.onclick=async()=>{
  clearView();
  const current=cycle;
  button.disabled=true;
  statusLine.textContent='กำลังตรวจสิทธิ์…';
  try{
    const response=await fetch('${galleryPath}',{cache:'no-store'});
    if(current!==cycle)return;
    if(response.status===401){statusLine.textContent='กรุณาเข้า Kenji QA ผ่าน LINE แล้วกลับมาเปิดหน้านี้';return}
    if(response.status===403){statusLine.textContent='บัญชีทดสอบนี้ไม่มีสิทธิ์ชมภาพ';return}
    if(!response.ok||response.headers.get('X-TMIB-Gallery')!=='hima-after-05-v1')throw Error();
    const doc=new DOMParser().parseFromString(await response.text(),'text/html');
    const urls=Array.from(doc.images,img=>img.getAttribute('src'));
    if(urls.length!==5||new Set(urls).size!==5||urls.some(url=>!url?.startsWith('data:image/')))throw Error();
    const images=urls.map((url,i)=>{const img=new Image();img.alt='HIMA หลัง EP05 ภาพที่ '+(i+1);img.src=url;return img});
    await Promise.all(images.map(img=>img.decode()));
    if(current!==cycle)return;
    gallery.replaceChildren(...images);
    statusLine.textContent='เปิดครบ 5 รูป';
  }catch{if(current===cycle)statusLine.textContent='ตรวจสิทธิ์หรือโหลดภาพไม่สำเร็จ'}
  finally{if(current===cycle)button.disabled=false}
};
</script></html>`;

export async function himaQa(request,env) {
  const url=new URL(request.url);
  if(url.pathname!==pagePath && url.pathname!==galleryPath)return null;
  const headers={'Cache-Control':'private, no-store','X-Robots-Tag':'noindex, noarchive','Referrer-Policy':'no-referrer'};
  if(url.origin!==accountOrigin || env.QA_ENABLED!=='true' || env.MY_MMD_QA_MEMBER_SESSION!=='true' ||
     env.QA_LIFF_ID!=='2012247942-w3oDpgpB' || env.QA_LINE_CHANNEL_ID!=='2012247942' || url.search)
    return new Response(null,{status:404,headers});
  if(url.pathname===pagePath){
    if(request.method!=='GET')return new Response(null,{status:405,headers});
    return new Response(page,{headers:{...headers,'Content-Type':'text/html;charset=utf-8',
      'Content-Security-Policy':"default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'" }});
  }
  let account;
  async function session(){
    account=await verifiedHomeAccount(request,env);
    if(!account?.subject || !account.accountKey)return null;
    return {lineUserId:account.subject,memberId:account.fixtureId,memberExists:true};
  }
  async function profile(){
    // Gallery-only QA assignment. QA-C is the negative control, irrespective of other benefits.
    let active=[];
    if(account.fixtureId==='qa-private-line-second-fixture'){
      const receipt=await readSigilReceipt(env,account.subject,{
        qaCustomerLinks,subjectDigest,readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt
      });
      if(!receipt)return null;
      if(receipt.qaOnly===true && receipt.source==='isolated_qa_receipt' &&
         receipt.state==='active' && receipt.tier==='Premium')active=['private_premium'];
    }
    return {memberId:account.fixtureId,entitlementSnapshot:{
      schema_version:'my_mmd_entitlement_resolver_v1',source_status:'verified',fail_closed:true,
      member_blocked:false,capability_state:{active},access:{public_service_access:active.length>0},
      entitlements:active.map(capability=>({capability,lifecycle:'active',member_status:'active',access_status:'active'}))
    }};
  }
  return handleHimaGallery(request,{PRIVATE_MODEL_MEDIA:env.QA_STORAGE},session,profile);
}
