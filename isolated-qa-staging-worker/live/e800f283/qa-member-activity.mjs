import {readJournal,readOpeningAndJournal} from './qa-points-journal.mjs';
import {identity as bookingIdentity} from './booking-qa-gateway.mjs';
import {readQaWallet} from './qa-home-wallet-readers.mjs';
import {privateBookingQa} from './private-handoff/worker.mjs';
import {qaCustomerLinks,subjectDigest} from './private-handoff/customer-identity.mjs';

import {points3534} from './qa-pr3534.mjs';
const credits = '/api/member/app/credits';
const routes = new Map([[credits,'wallet'],['/api/member/app/points','points'],['/api/member/app/history','history']]);
export const activityRoute = path => routes.get(path);
const unavailable = () => ({resolution:'unresolved',state:'checking'});
const valid = condition => { if (!condition) throw Error('incomplete QA activity'); };

// Read-only projection scoped to the isolated fixtures. Never award on GET.
// Existing anonymous ledger rows cannot be linked by amount or assumed to be new.
const YEAR_MS = 365 * 86400000;
const RATE_THB = 100;
function postedLedger(data,payment,now) {
  // An explicit, complete Phase 1 snapshot is ordered oldest first. Never blend an
  // unlinked legacy balance or an incomplete export into the posted history.
  valid(data.accountKey===payment.accountKey && data.member_id===payment.memberId &&
    data.complete===true && Array.isArray(data.rows) && !Object.hasOwn(data,'entries'));
  let remainder=0, previous=0;
  const refs=new Set(),entries=[];
  for (const row of data.rows) {
    const {member_id,payment_ref,eligible_amount_thb,posted_at,expires_at}=row;
    const posted=Date.parse(posted_at),expires=Date.parse(expires_at);
    valid(member_id===payment.memberId && typeof payment_ref==='string' && payment_ref.trim()===payment_ref &&
      payment_ref && !refs.has(payment_ref) && row.idempotency_key==='base_phase1:'+payment_ref &&
      row.points_bucket==='base_phase1' && row.transaction_status==='posted' &&
      Number.isSafeInteger(eligible_amount_thb) && eligible_amount_thb>0 &&
      Number.isSafeInteger(remainder+eligible_amount_thb) && row.prior_remainder_thb===remainder &&
      typeof posted_at==='string' && typeof expires_at==='string' && posted>=previous &&
      posted<=now && expires===posted+YEAR_MS);
    if (payment_ref===payment.ref) valid(eligible_amount_thb===payment.amount && posted>=Date.parse(payment.verifiedAt));
    const pool=remainder+eligible_amount_thb;
    remainder=pool%RATE_THB;
    valid(row.points===Math.floor(pool/RATE_THB) && row.remainder_after_thb===remainder);
    refs.add(payment_ref);
    previous=posted;
    if(row.points) entries.push({id:row.idempotency_key,delta:row.points,occurredAt:posted_at,
      status:expires<=now?'expired':'available'});
  }
  // A posted ledger is authoritative, even if the latest receipt is not posted yet.
  return {entries,source:'base_phase1',remainder,review:!refs.has(payment.ref)};
}

// QA only. The append-only verified receipts are the journal. A read never
// awards points. Replay by confirmation time, using integer satang throughout.
const SATANG_PER_POINT = 10000;
const cutover = Date.parse('2026-12-12T19:16:00Z');
// A reviewed opening is an attestation in isolated storage, never a client
// parameter. Without it the old receipt AND its remainder stay quarantined.
async function reconcileOpening(storage,payment,opening,data,now) {
  if(data.source!=='existing_qa_ledger')return;
  const doc=await storage.get('points-reconciliation/v1/'+payment.accountKey+'/'+payment.ref+'.json');
  if(!doc)return;
  const proof=await doc.json();
  const carry=proof.carrySatang;
  valid(proof.environment==='isolated-qa' && proof.synthetic===true && proof.complete===true &&
    proof.accountKey===payment.accountKey && proof.memberId===payment.memberId &&
    proof.openingHash===await subjectDigest(JSON.stringify(opening)) &&
    proof.paymentRef===payment.ref && proof.amountThb===payment.amount &&
    proof.verifiedAt===payment.verifiedAt && proof.status==='approved' &&
    typeof proof.evidenceRef==='string' && /^QA-[A-Z0-9-]{3,80}$/.test(proof.evidenceRef) &&
    Number.isSafeInteger(carry) && carry>=0 && carry<SATANG_PER_POINT);
  const matches=opening.entries.filter(r=>[r.id,r.paymentRef,r.payment_ref,r.sourceRef,r.source_ref]
    .some(x=>typeof x==='string' && x.trim().replace(/^(payment:|base_phase1:)/,'')===payment.ref));
  if(proof.decision==='included'){
    const linked=opening.entries.filter(r=>r.id===proof.entryId);
    valid(typeof proof.entryId==='string' && !!proof.entryId && linked.length===1 &&
      linked[0].delta>0 && ['available','expired'].includes(linked[0].status) &&
      matches.every(r=>r===linked[0]) && [linked[0].paymentRef,linked[0].payment_ref,linked[0].sourceRef,linked[0].source_ref]
        .every(x=>x===undefined||String(x).trim().replace(/^(payment:|base_phase1:)/,'')===payment.ref));
    data.remainder=carry/100;
  }else{
    valid(proof.decision==='excluded' && !matches.length && proof.entryId===undefined &&
      proof.noLaterOpeningPayments===true && Date.parse(payment.verifiedAt)<cutover);
    const pool=carry+payment.amount*100;
    valid(Number.isSafeInteger(pool) && pool>0);
    const delta=Math.floor(pool/SATANG_PER_POINT);
    if(delta)data.entries.push({id:'base_phase1:'+payment.ref,delta,occurredAt:payment.verifiedAt,
      status:Date.parse(payment.verifiedAt)+YEAR_MS<=now?'expired':'available'});
    data.remainder=(pool%SATANG_PER_POINT)/100;
  }
  data.review=false;
  data.accrued=true;
}
async function accrue(storage,payment,opening,data,signal,journal) {
  const now=Date.now();
  const [events]=await Promise.all([readJournal(storage,payment,opening,signal,journal),
    reconcileOpening(storage,payment,opening,data,now)]);
  if(!events.length)return;
  const known=new Set([payment.ref]);
  for(const row of opening?.rows??[])known.add(row.payment_ref);
  for(const row of opening?.entries??[]){
    for(const value of [row.id,row.payment_ref,row.paymentRef,row.source_ref,row.sourceRef]){
      if(typeof value==='string')known.add(value.replace(/^(?:payment:|base_phase1:)/,''));
    }
  }
  let carry=Math.round((data.remainder??0)*100);
  const after=Math.max(cutover,Date.parse(opening?.rows?.at(-1)?.posted_at??'1970-01-01'));
  for(const {ref,cents,at,adjusted} of events){
    signal?.throwIfAborted();
    if(known.has(ref))valid(!adjusted);
    if(ref===payment.ref){
      valid(cents===payment.amount*100 && at===Date.parse(payment.verifiedAt));
      continue; // already projected or held for review, including its remainder
    }
    if(known.has(ref)){
      const posted=opening?.rows?.find(x=>x.payment_ref===ref);
      if(posted)valid(posted.eligible_amount_thb*100===cents);
      continue;
    }
    valid(at>=after && Number.isSafeInteger(carry+cents));
    const pool=carry+cents,delta=Math.floor(pool/SATANG_PER_POINT);
    carry=pool%SATANG_PER_POINT;
    if(delta)data.entries.push({id:'base_phase1:'+ref,delta,occurredAt:new Date(at).toISOString(),
      status:at+YEAR_MS<=now?'expired':'available'});
  }
  data.accrued=true;
  data.remainder=carry/100;
}

async function points(env, {accountKey,qaPayment:payment,standard},request,signal) {
  valid(payment && payment.accountKey===accountKey && payment.stage==='membership');
  const [row,journal] = await readOpeningAndJournal(env.QA_STORAGE,accountKey);
  signal.throwIfAborted();
  let data,opening=null;
  if (row===null) {
    // This isolated Premium test scenario has exactly one eligible receipt and
    // no previous points file. Never apply this rule to an unspecified account.
    if (standard || payment.standalone!==true) return unavailable();
    const date=Date.parse(payment.verifiedAt);
    valid(Number.isFinite(date) && date<=Date.now());
    const delta=Math.floor(payment.amount/RATE_THB);
    data={source:'isolated_qa_receipt',remainder:payment.amount%RATE_THB,
      entries:delta?[{id:'base_phase1:'+payment.ref,delta,occurredAt:payment.verifiedAt,
      status:date+YEAR_MS<=Date.now()?'expired':'available'}]:[]};
  } else {
    const stored=opening=await row.json();
    if(stored?.format==='base_phase1') data=postedLedger(stored,payment,Date.now());
    else {
      valid(stored && !Object.hasOwn(stored,'format') && !Object.hasOwn(stored,'rows') &&
        (stored.member_id===undefined || stored.member_id===payment.memberId) &&
        (stored.accountKey===undefined || stored.accountKey===accountKey));
      data={entries:stored.entries.slice(),source:'existing_qa_ledger',review:true};
    }
  }
  valid(Array.isArray(data.entries));
  await accrue(env.QA_STORAGE,payment,opening,data,signal,journal);
  const totals = {available:0,pending:0,expired:0};
  const ids = new Set(), sources = new Set();
  const ledger = data.entries.map((entry,index) => {
    valid(entry && (entry.accountKey === undefined || entry.accountKey === accountKey));
    valid(entry.member_id===undefined || entry.member_id===payment.memberId);
    const {status='available',delta,occurredAt,id} = entry;
    if (data.source==='existing_qa_ledger') {
      const refs=[entry.payment_ref,entry.paymentRef,entry.source_ref,entry.sourceRef,
        typeof id==='string' && id.startsWith('base_phase1:') ? id : undefined]
        .filter(x=>x!==undefined).map(x=>{
          valid(typeof x==='string');
          const ref=x.trim().replace(/^(?:payment:|base_phase1:)/,'');
          valid(ref.length>0);
          return ref;
        });
      if (refs.length) {
        valid(new Set(refs).size===1 && !sources.has(refs[0]));
        sources.add(refs[0]);
      }
    }
    valid(typeof status === 'string' && Object.hasOwn(totals,status) && Number.isSafeInteger(delta));
    totals[status] += delta;
    valid(Number.isSafeInteger(totals[status]));
    if (id !== undefined) {
      valid(typeof id === 'string' && id.length && !ids.has(id));
      ids.add(id);
    }
    if (occurredAt != null) valid(typeof occurredAt === 'string' && Number.isFinite(Date.parse(occurredAt)));
    const label = status === 'expired' ? 'หมดอายุ' : status === 'pending' ? 'คะแนน' : delta < 0 ? 'ใช้คะแนน' : 'คะแนนที่ยืนยันแล้ว';
    return {id:'points-'+index,label,occurredAt:occurredAt ?? null,delta,state:status==='available'?'confirmed':status};
  });
  valid(Object.values(totals).every(n=>n>=0));
  return {resolution:'resolved',source:data.source,reviewRequired:data.review===true,
    ...(data.remainder===undefined?{}:{remainderThb:data.remainder}),summary:{...(data.accrued?{carryThb:data.remainder}:{}),...points3534(totals)},ledger};
}

async function wallet(env, {subject,premiumSubject,premiumChat}, request, signal) {
  const data = await readQaWallet(credits,subject,env,signal,premiumChat === true && subject === premiumSubject);
  valid(data.state === 'resolved' && data.verificationState === 'verified_only' &&
    data.balance?.currency === 'THB' && Number.isFinite(data.balance.available) && data.balance.available >= 0);
  // Only customer-facing fields. No payment references or notes.
  const items = data.items.map(({creditType,verified,status,availableAmountThb,originalAmountThb,issuedAt,expiresAt}) =>
    ({creditType,verified,status,availableAmountThb,originalAmountThb,issuedAt,expiresAt}));
  return {...data,items,transactions:items.map((item,index)=>({
    id:'credit-'+index,label:'ได้รับเครดิต',amountThb:item.originalAmountThb,
    occurredAt:Number.isFinite(Date.parse(item.issuedAt)) ? item.issuedAt : null,status:item.status
  }))};
}

export function prepareHistoryPolicy(request,env) {
  // Request local. A failed policy read is a denial, never a reason to retry.
  return bookingIdentity(request,env).catch(()=>null);
}

async function history(env, {subject,historyPolicy}, request, signal) {
  // Preserve the existing Private booking policy in addition to the receipt owner check.
  const policy = await (historyPolicy ?? prepareHistoryPolicy(request,env));
  valid(!signal.aborted && policy?.privateAllowed === true);
  const client = qaCustomerLinks(env).find(([candidate])=>candidate===subject)?.[1];
  valid(client);
  const handler = privateBookingQa({store:env.QA_STORAGE,historySignal:signal,authorize:()=>({id:client,role:'customer',privateAllowed:policy.privateAllowed})});
  const result = await handler(new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/private-booking/my-jobs'));
  valid(result.ok);
  const {jobs,pending} = await result.json();
  valid(Array.isArray(jobs) && Array.isArray(pending));
  const labels = {pending:'รอดำเนินการ',offered:'รอยืนยันนัด',confirmed:'ยืนยันนัดแล้ว',completed:'ใช้บริการแล้ว',cancelled:'ยกเลิกแล้ว'};
  const seen = new Set();
  function item(ref,status,model) {
    valid(typeof ref === 'string' && ref && !seen.has(ref) && typeof status==='string' && Object.hasOwn(labels,status));
    seen.add(ref);
    return {title:'บริการ Private',statusLabel:labels[status],status,
      ...(['Mek','Uri'].includes(model)?{modelDisplay:model}:{})};
  }
  return {resolution:'resolved',items:[...jobs.map(j=>item(j.booking_ref,j.status,j.model)),
    ...pending.map(j=>item(j.booking_ref,'pending',j.model))]};
}

// Only after the session, active directory link and matching receipt have passed.
async function reconciledPoints(env,access,request,signal) {
  let phase='identity';
  try {
  const client=qaCustomerLinks(env).find(([subject])=>subject===access.subject)?.[1];
  valid(client===(access.standard?'qa-private-line-fixture':'qa-private-line-second-fixture'));
  phase='receipt';
  valid(access.accountKey && access.qaPayment?.accountKey===access.accountKey &&
    access.qaPayment.stage==='membership' && /^rec[A-Za-z0-9]{14}$/.test(access.qaDirectoryRecord));
  phase='read';
  if(env.AIRTABLE_BASE_ID && env.AIRTABLE_BASE_ID!=='appTHAbI1W34FPxUg')throw Error('QA_LINK');
  const fieldIds={"tblxfag3R3ZXbLaco":{"qa_client":"fldK5m0nZ03RNVlXw","qa_member_record":"fldszqfewYesxVuDQ","tier":"fldo4jgZPEeaz2WJx","environment":"fldAbvwB4RywHh9pM"},"tblC12ahgnwC0nmhv":{"idempotency_key":"fldeEczcfa8dVgCXn","qa_client":"fld3F47Wo0h2oSrUs","qa_member_record":"fldJz0XmESF8ZDvfd","environment":"fldgOuyU22IF7mJLI","source":"fldjui2dJjnCXV9WU","transaction_status":"fldF2SYKl7wvWruNm","points":"fld2Oug88Ahcs1Th1","pending_points":"fldWWyvkMvYcIHadB","expired_points":"fldUe19TeQPb5BhyY","remainder_after_thb":"fldoVjU6l8KATIcRh"}};
  const read=async(table,columns)=>{
    const url=new URL('https://api.airtable.com/v0/appTHAbI1W34FPxUg/'+table);
    url.searchParams.set('filterByFormula',"{qa_client}='"+client+"'");
    url.searchParams.set('maxRecords','2');url.searchParams.set('returnFieldsByFieldId','true');
    for(const field of ['qa_client','qa_member_record','environment',...columns])url.searchParams.append('fields[]',fieldIds[table][field]);
    const response=await fetch(url,{method:'GET',signal,redirect:'manual',headers:{Authorization:'Bearer '+env.AIRTABLE_API_KEY}}).catch(()=>{throw Error(columns.length===1?'QA_CLIENT_FETCH':'QA_LEDGER_FETCH')});
    if(!response.ok)console.info('QA_CHECKPOINT_HTTP',{kind:columns.length===1?'client':'ledger',code:response.status});
    if(!response.ok)throw Error('QA_HTTP_'+response.status);
    const {records,offset}=await response.json().catch(()=>{throw Error('QA_FORMAT')});
    if(offset || !Array.isArray(records) || records.length!==1)throw Error('QA_ROWS');
    const fields=records[0].fields;
    const row=Object.fromEntries(Object.entries(fieldIds[table]).map(([name,id])=>{
      if(Object.hasOwn(fields,id)&&Object.hasOwn(fields,name))valid(fields[id]===fields[name]);
      return [name,Object.hasOwn(fields,id)?fields[id]:fields[name]];
    }));
    if(row.environment!=='staging'||row.qa_client!==client||row.qa_member_record!==access.qaDirectoryRecord)throw Error('QA_LINK');
    return row;
  };
  const [value,c,p]=await Promise.all([points(env,access,request,signal).catch(()=>{throw Error('QA_JOURNAL')}),read('tblxfag3R3ZXbLaco',['tier']),read('tblC12ahgnwC0nmhv',['points','pending_points','expired_points','remainder_after_thb','transaction_status','source','idempotency_key'])]);
  phase='tier';
  valid(c.tier===(access.standard?'Standard':'Premium') && p.transaction_status==='checkpoint' &&
    p.source==='qa_journal_v359' && p.idempotency_key==='qa-opening-v1:'+client);
  phase='summary';
  const s=value.summary;
  if(!(s && Number.isFinite(s.carryThb) && s.carryThb>=0 && s.carryThb<100 &&
    s.confirmedBalance===p.points && s.pendingBalance===p.pending_points &&
    s.expiredBalance===p.expired_points && s.carryThb===p.remainder_after_thb))throw Error('QA_SUMS');
  console.info('QA_CHECKPOINT_V4',{phase:'matched',tier:c.tier});
  return value;
  } catch(e) {
    console.info('QA_CHECKPOINT_V4',{phase,reason:/^QA_(HTTP_[0-9]{3}|ROWS|LINK|SUMS|CLIENT_FETCH|LEDGER_FETCH|JOURNAL|FORMAT)$/.test(e?.message)?e.message:'validation'});
    throw e;
  }
}

export async function activity(env,access,section,request,deadline=Date.now()+1800) {
  const reader = {points:reconciledPoints,wallet,history}[section];
  const withheld = reason => {
    if(section==='points')console.info('QA_POINTS_WITHHELD',{reason});
    if (section==='wallet') console.info('QA_WALLET_WITHHELD', {reason});
    return unavailable();
  };
  let timer;
  const controller = new AbortController();
  try {
    valid(access?.status===200 && access.privateMember && env.QA_ENABLED==='true' && env.PRIVATE_HANDOFF_QA==='true');
    // Points and history retain their existing limit. Wallet shares this deadline across both reads.
    const now = Date.now();
    const cutoff = Math.min(deadline, now + (section!=='history' ? 3450 : 1800));
    const remaining = cutoff - now;
    if (!(remaining>0)) return withheld('no_time');
    const limit=new Promise(resolve=>{
      timer=setTimeout(()=>{resolve(withheld('timeout'));controller.abort()},remaining);
    });
    const value=await Promise.race([reader(env,access,request,controller.signal),limit]);
    if (controller.signal.aborted) return unavailable();
    return Date.now()>=cutoff ? withheld('late') : value;
  } catch(e) { return section==='points'?{...unavailable(),reason:/^QA_(HTTP_[0-9]{3}|ROWS|LINK|SUMS)$/.test(e.message)?e.message:'QA_CHECK'}:withheld('read_or_validation'); }
  finally { clearTimeout(timer); controller.abort(); }
}

export async function statusActivity(env,access,request,deadline,ms={}) {
  const [p,w,h] = await Promise.all(['points','wallet','history'].map(async key=>{
    const start=Date.now();
    try { return await activity(env,key==='wallet'?{...access,premiumChat:true}:access,key,request,deadline); }
    finally { ms[key+'Ms']=Date.now()-start; }
  }));
  return {qaCheck:p.reason||'QA_TIME',points:p.summary??null,walletThb:w.balance?.available??null,
    history:h.items ? {total:h.items.length,completed:h.items.filter(i=>i.status==='completed').length,
      confirmed:h.items.filter(i=>i.status==='confirmed').length} : null};
}
