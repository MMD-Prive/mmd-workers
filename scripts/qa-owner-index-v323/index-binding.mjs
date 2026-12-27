// Internal diagnostic only. No route, user input or forwarding of credentials.
export const expected='65dc4a3fb9778e819061d2ada93eca04f99563a925870ad14b954e62ee3a45a7';
const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/liff-payment/index.html';
export async function inspectIndex(env){
  const unavailable={result:'NOT_PROVEN'};
  try {
    if(env.QA_ENABLED!=='true'||env.MY_MMD_QA_MEMBER_SESSION!=='true')return unavailable;
    const res=await env.QA_LIFF_PAYMENT_UI.fetch(new Request(url,{redirect:'manual'}));
    if(res.status!==200||res.redirected!==false||(res.url&&res.url!==url)||
       res.headers.has('location')||res.headers.has('content-range')||
       res.headers.get('content-type')?.split(';')[0].trim().toLowerCase()!=='text/html')return unavailable;
    const bytes=await res.arrayBuffer();
    if(!bytes.byteLength)return unavailable;
    const digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
    return {result:hash===expected?'STATIC_MATCH':'STATIC_MISMATCH',sha256:hash,size:bytes.byteLength};
  }catch{return unavailable}
}
