// Review candidate; read-only view of the existing member-pages owner-checked reader.
const internal='https://member-pages-worker.internal/__internal/kenji/owned-jobs/history';
const path='/api/member/app/owned-job-receipts';
const hosts=new Set(['mmdbkk.com','www.mmdbkk.com','mmd-isolated-qa-staging.malemodel-bkk.workers.dev']);
const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer'};
const response=(status,data)=>Response.json(data,{status,headers});

export async function ownedJobReceipts(request,env) {
  const u=new URL(request.url);
  if(!hosts.has(u.hostname)||u.pathname!==path||u.search)return response(404,{ok:false});
  if(request.method!=='GET')return response(405,{ok:false});
  if(request.headers.get('origin') && request.headers.get('origin')!==u.origin)return response(403,{ok:false});
  if(request.headers.get('sec-fetch-site')==='cross-site')return response(403,{ok:false});
  const cookie=request.headers.get('cookie');
  if(!cookie)return response(401,{ok:false});
  // A real service binding is mandatory. No fixture fallback or browser identity.
  if(!env.MEMBER_PAGES_WORKER?.fetch)return response(503,{ok:false});
  try{
    const r=await env.MEMBER_PAGES_WORKER.fetch(new Request(internal,{method:'GET',redirect:'manual',
      signal:AbortSignal.timeout(7200),headers:{cookie,'x-mmd-internal-call':'true',
      'x-mmd-service-binding':'member-dashboard-chat-worker'}}));
    if(r.status===401)return response(401,{ok:false});
    if(!r.ok||r.redirected)return response(503,{ok:false});
    const data=await r.json();
    if(data?.ok!==true||!Array.isArray(data.items)||data.items.length>40)return response(503,{ok:false});
    const items=data.items.map(row=>{
      if(!row)return null;
      const {date,total,deposit,paid,received,credit,creditPaid,creditBonus,left,receiptOnly}=row;
      if(typeof date!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(date)||
         ![total,deposit,paid,received,credit,creditPaid,creditBonus,left].every(n=>Number.isSafeInteger(n)&&n>=0)||
         !deposit||deposit>total||received>paid||received>deposit||creditPaid+creditBonus!==credit||total-paid-credit!==left)return null;
      return {date,total,deposit,paid,received,credit,left,receiptOnly:receiptOnly===true};
    });
    return response(200,{ok:true,items});
  }catch{return response(503,{ok:false})}
}
