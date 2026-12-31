const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
export const nameCheckPath='/qa/private-standard-enrollment';
const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});

export async function checkStandardName(request,env,{verify,links,readSmallBody}) {
  if (request.method!=='POST') return json(405,{error:'method_not_allowed'});
  if (new URL(request.url).origin!==origin || request.headers.get('Origin')!==origin)
    return json(403,{error:'origin_required'});
  let body;
  try { body=JSON.parse(await readSmallBody(request,8192)); } catch { return json(400,{error:'bad_request'}); }
  if (body?.action!=='check-name' || typeof body.id_token!=='string' || !body.id_token)
    return json(400,{error:'bad_request'});
  if (!links.length) return json(503,{error:'qa_links_unavailable'});
  let result;
  try { result=await verify(body.id_token,env.QA_LINE_CHANNEL_ID); } catch { return json(503,{error:'line_verify_unavailable'}); }
  if (!/^U[a-f0-9]{32}$/i.test(result?.subject||'')) return json(401,{error:'line_identity_unverified'});
  const name=typeof result.name==='string'?result.name.trim().slice(0,80):'';
  if (!name) return json(422,{error:'line_profile_name_missing'});
  const distinct=!links.some(([id])=>id.toLowerCase()===result.subject.toLowerCase());
  return json(200,{displayName:name,distinct});
}

export function standardNamePage(liffId) {
  if (!/^\d+-[\w-]+$/.test(liffId||'')) return json(503,{error:'liff_unavailable'});
  const nonce=crypto.randomUUID();
  const html=`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Private QA · ตรวจชื่อ LINE</title>
  <main data-liff="${liffId}"><h1>ตรวจชื่อบัญชี Standard QA</h1><p>หน้านี้ตรวจชื่ออย่างเดียว</p><p role="status"></p>
  <button disabled>เข้าสู่ LINE เพื่อเช็กชื่อ</button></main><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script>
  <script nonce="${nonce}">
  (async()=>{
    const status=document.querySelector('[role=status]'), login=document.querySelector('button');
    try {
      await liff.init({liffId:document.querySelector('main').dataset.liff});
      if(!liff.isLoggedIn()){
        login.disabled=false;
        login.onclick=()=>liff.login({redirectUri:location.origin+'/member/liff?enroll=private-standard'});
        return;
      }
      login.hidden=true;
      const response=await fetch('${nameCheckPath}',{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({action:'check-name',id_token:liff.getIDToken()})});
      const result=await response.json();
      if(response.ok){
        status.textContent='LINE ยืนยันชื่อ: '+result.displayName+' · '+(result.distinct?'บัญชีแยกจาก QA เดิม':'บัญชีนี้อยู่ใน QA เดิมแล้ว');
      }else{
        status.textContent=result.error==='line_profile_name_missing'?'LINE ไม่ส่งชื่อบัญชี':'ยังตรวจชื่อ LINE ไม่สำเร็จ · '+result.error;
      }
    }catch{status.textContent='ยังเริ่ม LINE QA ไม่สำเร็จ';}
  })();
  </script></html>`;
  return new Response(html,{headers:{'content-type':'text/html; charset=utf-8','cache-control':'private, no-store','referrer-policy':'no-referrer',
    'content-security-policy':`default-src 'none'; script-src 'nonce-${nonce}' https://static.line-scdn.net; connect-src 'self' https://api.line.me https://access.line.me https://liff.line.me https://liffsdk.line-scdn.net; frame-ancestors 'none'; base-uri 'none'`}});
}
