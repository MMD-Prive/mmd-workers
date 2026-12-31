// QA only: booking records and attempt evidence have distinct storage prefixes.
export function createBookingTestApi({authorize, store}) {
 const reply=(status,body)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
 const digest=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))),b=>b.toString(16).padStart(2,'0')).join('');
 return async function(request) {
  const url=new URL(request.url),world=url.searchParams.get('world');
  if(!['curated','sigil'].includes(world))return reply(400,{error:'world_required'});
  async function denied(status,error){
   if(request.method!=='POST'||request.headers.get('origin')!==url.origin)return reply(status,{error});
   const attemptId=crypto.randomUUID(),raw=request.headers.get('X-QA-Run')||'';
   const run=/^[a-zA-Z0-9_-]{1,64}$/.test(raw)?raw:'unlabelled';
   const event={version:2,attemptId,at:new Date().toISOString(),run,world,outcome:error,responseStatus:status,bookingId:null,bookingWriteApplied:false,fixture:true};
   let logged=false;try{logged=await store.putIfAbsent('booking-audit-denied/v1/'+world+'/'+attemptId,event);}catch{}
   return reply(status,{error,fixture:true,audit:{attemptId,outcome:error,bookingWriteApplied:false,logged}});
  }
  const account=await authorize(request);
  if(!account?.id)return denied(401,'qa_session_required');
  if(world==='sigil'&&account.privateAllowed!==true)return denied(403,'private_access_required');
  const owner=await digest(account.id),prefix='booking-test/v1/'+owner+'/'+world+'/',auditPrefix='booking-audit/v1/'+owner+'/'+world+'/';
  if(request.method==='GET'){
   if(url.pathname==='/booking-test/api/audit'){
    const run=url.searchParams.get('run');
    const items=(await store.list(auditPrefix)).filter(x=>!run||x.run===run).sort((a,b)=>a.at.localeCompare(b.at));
    return reply(200,{items,fixture:true});
   }
   return reply(200,{items:await store.list(prefix),fixture:true});
  }
  if(request.method!=='POST'||url.pathname==='/booking-test/api/audit')return reply(405,{error:'method_not_allowed'});
  if(request.headers.get('origin')!==url.origin)return reply(403,{error:'origin_required'});
  const attemptId=crypto.randomUUID(),at=new Date().toISOString();
  const rawRun=request.headers.get('X-QA-Run')||'';
  const run=/^[a-zA-Z0-9_-]{1,64}$/.test(rawRun)?rawRun:'unlabelled';
  let saved=null,created=false;
  async function execute(){
   let body;try{body=await request.json();}catch{return {status:400,body:{error:'invalid_json'}};}
   const {draft,model,budget,guestCount}=body??{};
   if(typeof draft!=='string'||!/^[a-zA-Z0-9_-]{1,80}$/.test(draft)||model!=='White'||budget!==10000||!Number.isSafeInteger(guestCount)||guestCount<1||guestCount>100)return {status:400,body:{error:'invalid_test_booking'}};
   const {slot='',venue='',specialCare=''}=body;
   if([slot,venue,specialCare].some(x=>typeof x!=='string'||x.length>300))return {status:400,body:{error:'invalid_details'}};
   const payload={world,model,budget,guestCount,slot,venue,specialCare};
   const key=prefix+await digest(draft);
   const item={id:'QA-'+crypto.randomUUID(),draft,...payload,status:'pending_test_review',fixture:true,recordWrites:1};
   created=await store.putIfAbsent(key,item);
   saved=created?item:await store.get(key);
   if(!saved)return {status:503,body:{error:'test_store_unavailable'}};
   if(Object.keys(payload).some(k=>saved[k]!==payload[k]))return {status:409,body:{error:'draft_payload_conflict'}};
   return {status:created?201:200,body:{item:saved,duplicate:!created,fixture:true}};
  }
  let result;try{result=await execute();}catch{result={status:503,body:{error:'test_store_unavailable'}};}
  const outcome=result.status===201?'created':result.body.duplicate===true?'duplicate':result.status===409?'conflict':result.status>=500?'unavailable':'rejected';
  const event={version:1,attemptId,at,run,world,outcome,responseStatus:result.status,bookingId:saved?.id||null,bookingWriteApplied:created,fixture:true};
  try{
   if(!await store.putIfAbsent(auditPrefix+attemptId,event))throw new Error('audit_conflict');
  }catch{return reply(503,{error:'qa_audit_unavailable',bookingMayExist:created||Boolean(saved),fixture:true});}
  return reply(result.status,{...result.body,audit:{attemptId,outcome,bookingWriteApplied:created,logged:true}});
 };
}
