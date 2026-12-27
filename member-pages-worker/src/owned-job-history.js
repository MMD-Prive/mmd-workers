// Only the member site receives figures. Chat can ask whether history is available.
const root='https://member-pages-worker.internal/__internal/kenji/owned-jobs';
const json=(status,body)=>Response.json(body,{status,headers:{'cache-control':'private, no-store'}});
export async function memberJobHistory(request,env,readOwner) {
  const resume=request.url===root+'/continue' && request.method==='POST';
  const chat=request.url===root && request.method==='POST';
  if((!chat && !resume && !(request.url===root+'/history' && request.method==='GET')) ||
    request.headers.get('x-mmd-internal-call')!=='true' ||
    request.headers.get('x-mmd-service-binding')!=='member-dashboard-chat-worker')return json(404,{ok:false});
  try {
    const input=chat||resume?await request.json():null;
    if(resume && (Object.keys(input).length!==1||typeof input.selection!=='string'||
       !/^[a-f0-9]{64}$/.test(input.selection)))return json(400,{ok:false});
    const owner=chat?null:await readOwner(request,env);
    const subject=chat?input.line_user_id:owner?.lineUserId;
    if(typeof subject!=='string'||!/^U[0-9a-f]{32}$/i.test(subject)||
      (chat&&Object.keys(input).length!==1)||(!chat&&!owner?.memberId))return json(401,{ok:false});
    if(!env.AUTH_SERVICE_MEMBER_TO_PAYMENTS||!env.PAYMENTS_WORKER?.fetch)throw Error();
    const response=await env.PAYMENTS_WORKER.fetch(new Request('https://payments.internal/v1/internal/payments/owned-jobs',{
      method:'POST',redirect:'manual',signal:AbortSignal.timeout(6500),
      headers:{'content-type':'application/json','x-internal-token':env.AUTH_SERVICE_MEMBER_TO_PAYMENTS},
      body:JSON.stringify({line_user_id:subject,...(resume?{selection:input.selection}:{})})
    }));
    const data=response.ok&&!response.redirected&&await response.json();
    if(data?.ok!==true||data.authority!=='owned_jobs_v1'||(!resume&&!Array.isArray(data.items)))throw Error();
    if(chat)return json(200,{ok:true,history:data.items.some(Boolean)});
    const current=await readOwner(request,env);
    if(current?.memberId!==owner.memberId||current.lineUserId!==subject)return json(401,{ok:false});
    // Only the internal dashboard binding gets the chat lookup digest, never the browser.
    const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('line_ofc:'+subject));
    const conversation=Array.from(new Uint8Array(hash),b=>b.toString(16).padStart(2,'0')).join('');
    if(resume)return json(200,{ok:true,conversation,destination:data.destination||null});
    return json(200,{ok:true,conversation,items:data.items});
  }catch{return json(503,{ok:false,status:'review'});}
}
