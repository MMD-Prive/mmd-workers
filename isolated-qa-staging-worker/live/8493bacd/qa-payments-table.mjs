// Fixed QA base only. No live Payments bindings or notification paths.
const base='https://api.airtable.com/v0/appTHAbI1W34FPxUg/';
const members='tblRxTSGFu6QZsZge',sessions='tblZU6gaBh7FDaCeB',bills='tblxE7ysGU2oNLBv0';
const check=(x,code='QA-CHECK')=>{if(!x)throw new ReadFailure(code)};
const linked=(ids,id)=>Array.isArray(ids)&&ids.length===1&&ids[0]===id;
// Use the same GET format as staging-access. Only fixed, non-personal codes
// can reach the authenticated QA trial response.
const columns={
  [members]:['QA Client','Active'],
  [sessions]:['client_id','session_id','booking_ref','model_session_state','customer_rate_thb'],
  [bills]:['QA Member','Job Session','job_id','session_id','environment','notification_mode',
    'sales_reporting','checkout_mode','payment_stage','Payment Reference','Amount',
    'Payment Status','Verification Status','Payment Intent Status','proof_state','qa_slip_receipt']
};
class ReadFailure extends Error {}
export function readCode(e){
  if(e instanceof ReadFailure)return e.message;
  if(e?.message==='qa_balance_check')return 'QA-BALANCE';
  if(e?.message==='qa_trial_unavailable')return 'QA-SLIP';
  return 'QA-CHECK';
}
async function api(env,route,signal,receipt){
  const tag=route.startsWith(members)?'M':route.startsWith(sessions)?'S':'P';
  const fail=reason=>{throw new ReadFailure('QA-'+tag+'-'+reason)};
  if(!(env.QA_ENABLED==='true'&&env.PRIVATE_HANDOFF_QA==='true'&&env.QA_LIFF_ID==='2012247942-w3oDpgpB'&&env.AIRTABLE_API_KEY))fail('CONFIG');
  const headers={Authorization:'Bearer '+env.AIRTABLE_API_KEY};
  const init={headers,redirect:'manual',signal,method:'GET'};
  if(receipt){
    init.method='PATCH';
    headers['Content-Type']='application/json';
    init.body=JSON.stringify({fields:{qa_slip_receipt:receipt},typecast:false});
  }
  let response;
  try{response=await fetch(base+route,init)}
  catch{fail(signal?.aborted?'TIME':'FETCH')}
  if(!response.ok)fail([401,403,404,422,429].includes(response.status)?response.status:'HTTP');
  try{return await response.json()}catch{fail(signal?.aborted?'TIME':'FORMAT')}
}
async function list(env,table,key,id,signal,expected=1){
  check(/^[-\w]+$/.test(id));
  const q=new URLSearchParams({filterByFormula:'{'+key+'}='+JSON.stringify(id),maxRecords:String(expected+1)});
  for(const field of columns[table])q.append('fields[]',field);
  const data=await api(env,table+'?'+q,signal);
  if(!Array.isArray(data?.records)||data.offset||data.records.length!==expected||
    !data.records.every(x=>/^rec[a-zA-Z0-9]+$/.test(x?.id)&&x.fields)){
    throw new ReadFailure('QA-'+(table===members?'M':table===sessions?'S':'P')+'-ROWS');
  }
  return data.records;
}
export async function readBills(env,owner,signal){
  const {fixture,prefix,id}=owner;
  const sid=prefix+'-session',final=id==='QA-A';
  const [ms,ss,ps]=await Promise.all([
    list(env,members,'QA Client',fixture,signal),
    list(env,sessions,'session_id',sid,signal),
    list(env,bills,'session_id',sid,signal,final?2:1)
  ]);

  const m=ms[0],s=ss[0],f=s.fields;
  check(m.fields.Active===true&&m.fields['QA Client']===fixture&&f.client_id===fixture&&
    f.session_id===sid&&f.booking_ref===id&&f.model_session_state==='QA_ONLY_NO_DISPATCH'&&
    f.customer_rate_thb===(final?12300:20000),'QA-OWNER');
  for(const {fields:p} of ps){
    check(linked(p['QA Member'],m.id)&&linked(p['Job Session'],s.id)&&
      p.job_id===id&&p.session_id===sid&&p.environment==='isolated_qa'&&
      p.notification_mode==='off'&&p.sales_reporting==='excluded'&&p.checkout_mode==='simulation_only'&&
      ['deposit','final'].includes(p.payment_stage)&&p['Payment Reference']===prefix+'-'+p.payment_stage,'QA-LINK');
  }
  const dep=ps.find(x=>x.fields.payment_stage==='deposit'),due=ps.find(x=>x.fields.payment_stage===(final?'final':'deposit'));
  check(dep&&due&&dep.fields.Amount===(final?4000:6000),'QA-AMOUNT');
  if(final)check(dep.id!==due.id&&dep.fields['Payment Status']==='Paid'&&dep.fields['Verification Status']==='verified'&&
    dep.fields['Payment Intent Status']==='Confirmed'&&dep.fields.proof_state==='simulated_prior_deposit'&&!dep.fields.qa_slip_receipt,'QA-PRIOR');
  const p=due.fields;
  check(p.Amount===(final?8300:6000)&&p['Payment Status']==='Pending'&&p['Verification Status']==='pending_review'&&
    p['Payment Intent Status']==='pending_review'&&p.proof_state==='simulated_slip_in_review','QA-STATUS');
  const receipt='TEST-'+p['Payment Reference']+'-01';
  check(!p.qa_slip_receipt||p.qa_slip_receipt===receipt,'QA-RECEIPT');
  return {sid,member:m.id,session:s.id,total:f.customer_rate_thb,deposit:dep.fields.Amount,rows:ps.map(x=>x.fields),
    receipt,record:due.id,saved:p.qa_slip_receipt===receipt};
}

// Only the immutable simulated slip ID is written. Re-read once after an ambiguous write.
// R2 reservations stay closed on uncertain outcomes, with no automatic retries.
export async function persistSlip(env,trial){
  const {table,slip,row}=trial;
  const archive=trial.archive===true&&row?.state==='confirmed'&&trial.account==='primary'&&
    slip.job==='QA-C'&&slip.ref==='QA-M-C-deposit'&&slip.amountSatang===600000&&
    slip.stage==='deposit'&&slip.slipId==='TEST-QA-M-C-deposit-01';
  if(table.saved||(!archive&&row?.state!=='review')||slip.slipId!==table.receipt||!slip.simulationOnly)return 409;
  const lock='qa-payments-receipt/v1/'+table.record;
  if(!await env.QA_STORAGE.put(lock,table.receipt,{onlyIf:{etagDoesNotMatch:'*'}}))return 409;
  // POST has just loaded the three linked rows. One PATCH and one record GET
  // keep this operation within five requests. A timeout cannot trigger a second write.
  const route=bills+'/'+table.record;
  try{await api(env,route,AbortSignal.timeout(5500),table.receipt)}catch{}
  const result=await api(env,route,AbortSignal.timeout(5500));
  const p=result.fields;
  check(result.id===table.record&&p.qa_slip_receipt===table.receipt&&
    linked(p['QA Member'],table.member)&&linked(p['Job Session'],table.session)&&
    p['Payment Reference']===slip.ref&&p.session_id===table.sid&&p.Amount*100===slip.amountSatang&&
    p.environment==='isolated_qa'&&p.notification_mode==='off'&&p.sales_reporting==='excluded'&&
    p.checkout_mode==='simulation_only'&&p['Verification Status']==='pending_review');
  return 303;
}
