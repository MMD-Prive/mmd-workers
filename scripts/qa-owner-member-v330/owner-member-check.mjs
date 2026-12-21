import {authorizeEnrollmentOwner} from './enrollment-access.mjs';
// Internal diagnostic only. No route, user input or forwarding of credentials.
const expected='3bd8332de9970c812c04aafed774815aeba581e66b34971985834f126ec40c8a';
const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/liff-payment/member.js';
async function inspectMember(env){
  const unavailable={result:'NOT_PROVEN'};
  try {
    if(env.QA_ENABLED!=='true'||env.MY_MMD_QA_MEMBER_SESSION!=='true')return unavailable;
    const res=await env.QA_LIFF_PAYMENT_UI.fetch(new Request(url,{redirect:'manual'}));
    if(res.status!==200||res.redirected!==false||(res.url&&res.url!==url)||
       res.headers.has('location')||res.headers.has('content-range')||
       !['text/javascript','application/javascript'].includes(res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()))return unavailable;
    const bytes=await res.arrayBuffer();
    if(!bytes.byteLength)return unavailable;
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    return {result:hash===expected?'STATIC_MATCH':'STATIC_MISMATCH',sha256:hash,size:bytes.byteLength};
  }catch{return unavailable}
}


export const checkPath='/qa/owner/static/member-sha256';
const endpoint='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'+checkPath;
const headers={'Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer'};
const deny=()=>new Response(null,{status:404,headers});

export async function checkOwnerMember(request,env){
  if(request.url!==endpoint || request.method!=='GET' || request.body!==null ||
     env.QA_ENABLED!=='true' || env.MY_MMD_QA_MEMBER_SESSION!=='true' ||
     !request.headers.get('Cf-Access-Jwt-Assertion') ||
     request.headers.get('Sec-Fetch-Site')==='cross-site')return deny();
  try { if(await authorizeEnrollmentOwner(request,env)!==true)return deny(); }
  catch { return deny(); }
  const receipt=await inspectMember(env);
  const status=receipt.result==='STATIC_MATCH'?200:receipt.result==='STATIC_MISMATCH'?409:503;
  return Response.json(receipt,{status,headers});
}
