import {oldTerms,legacyView} from './legacy-job-receipts.js';
import {jobAction,linkField,ownedJobCheckoutOpen,sessionMoney} from './owned-job-continue.js';
import { doubleMomentAdapters as db } from './double-moment-purchase-v1.js';
import { sessionCreditIdentity, sessionNeedsCreditRead } from './double-moment-balance.js';
import { balancePayment, readVerifiedSessionBalance, BALANCE_FIELDS as F } from './verified-session-balance.js';
import { projectJob } from '../shared/create-job-payment-view.mjs';

const clientTable='tblVv58TCbwh5j1fS', jobTable='tbl0jxIjN8QYwGABX';
const sessionTable='tblC98mKWbzmPuNzX', paymentTable='tblWGGJJOx5eBvBZJ';
const assert = ok => { if(!ok) throw Error('review_required'); };
const record = v => typeof v==='string' && /^rec[A-Za-z0-9]{14}$/.test(v);
const safe = v => typeof v==='string' && /^[-\w]{1,220}$/.test(v);
const owned = (v,id) => Array.isArray(v) && v.length===1 && v[0]===id;
const blank = s => s==null||s==='';
const today = () => new Date(Date.now()+7*3600000).toISOString().slice(0,10); // Bangkok
// Only a problem in one job's own data may be set aside; a failed read still stops the whole list.
const ownProblem = e => e?.status===undefined ? ['review_required','job_payment_review','legacy_review_required','invalid_amount'].includes(e?.message) : e.status===409;
const okState = s => ['Confirmed','Completed'].includes(s);
const json=(status,data)=>Response.json(data,{status,headers:{'cache-control':'private, no-store'}});
export const jobReaderUrl='https://payments.internal/v1/internal/payments/owned-jobs';

// Limit reads to the verified account's links. Never substitute a chat name or an amount from a URL.
async function rows(env,table,formula,fields) {
  const u=new URL('https://api.airtable.com/v0/'+env.AIRTABLE_BASE_ID+'/'+table);
  u.searchParams.set('filterByFormula',formula);
  u.searchParams.set('returnFieldsByFieldId','true');
  for(const id of fields) u.searchParams.append('fields[]',id);
  const result=await db.airtableFetch(env,u,{method:'GET',redirect:'manual'});
  assert(Array.isArray(result.records)&&!result.offset);
  return result.records;
}

// Written by Create Job. Older imports and held bookings are not.
function newTerms(fields) {
  try { return oldTerms(fields)===null; } catch { return false; }
}
const recordKeys=summary=>summary.records.flatMap(p=>['record:'+p.id,'reference:'+p.ref,
  ...(p.transaction?['txn:'+JSON.stringify([p.provider,p.transaction])]:[])]);
function claim(seen,keys) {
  for(const key of keys) {
    if(seen.has(key))throw Error('shared_receipt');
    seen.add(key);
  }
}

async function owner(env,subject) {
  const matches=await rows(env,clientTable,"{line_user_id}='"+subject+"'",
    ['fld5HfSGChKFbd4uh','fldd1A2G4mXPPuGPY','fld4XfUtSIA9N24YI']);
  const c=matches[0];
  assert(matches.length===1 && record(c.id) && c.fields.fld5HfSGChKFbd4uh===subject);
  const jobs=c.fields.fldd1A2G4mXPPuGPY??[],sessions=c.fields.fld4XfUtSIA9N24YI??[];
  for(const list of [jobs,sessions]) assert(Array.isArray(list)&&list.every(record)&&new Set(list).size===list.length);
  return {client:c.id,jobs,sessions};
}

async function documents(env,subject) {
  const account=await owner(env,subject);
  const {client,jobs,sessions}=account;
  if(!jobs.length)return [];
  assert(jobs.length<=40);
  const docs=await rows(env,jobTable,"OR("+jobs.map(id=>"RECORD_ID()='"+id+"'").join(',')+")",
    ['fldlPdR0pmynCY6fW','fldwreJwlz8sWd6GM','fldTR8yO6xv40HjOX','fld3pY2uK4JsHUeYe',
     'fldeZyprPfsxDO68t','fldXr5dLdOsUk7aSc','fldHKEaM4TuXKUhVq','fldgjajJ8hYV6Ddmh']);
  assert(docs.length===jobs.length && new Set(docs.map(j=>j.id)).size===jobs.length);
  const selected=[],open=ownedJobCheckoutOpen(env,client);
  for(const {id,fields:f} of docs) {
    assert(jobs.includes(id) && owned(f.fldlPdR0pmynCY6fW,client));
    const state=f.fld3pY2uK4JsHUeYe;
    // Create Job leaves this status empty, so an empty one follows the session. Older
    // imported jobs with an empty status are only looked up for their receipts.
    const receipts=f.fldeZyprPfsxDO68t?.length>0&&f.fldXr5dLdOsUk7aSc>0;
    if(!okState(state)&&(!blank(state)||(!receipts&&!open)))continue;
    const sid=f.fldTR8yO6xv40HjOX,jid=f.fldwreJwlz8sWd6GM;
    assert(safe(sid)&&safe(jid)&&!selected.some(j=>j.sid===sid||j.jid===jid));
    selected.push({id,sid,jid,job:f,receipts,follows:blank(state)&&open});
  }
  if(!selected.length)return [];
  const filter=selected.flatMap(j=>["{session_id}='"+j.sid+"'","{job_id}='"+j.jid+"'"]);
  const matches=await rows(env,sessionTable,'OR('+filter.join(',')+')',
    [F.sessionId,F.total,F.sessionStatus,linkField,sessionMoney,'fld57fhdWqIcOy4Jp','fld6P6if0vDZCeV0C','fldHw5HdDDdkHXMhG','fldojgjSQLaO0uQLX',
     'fldpnqoIsUMfN7y3c','fldEcDkF7CH9VixWM','fldwl9Gs5tYlXG5ls','fld5tzCzdTTh8AJyI',
     'fldzYGziqLqTQaoaK','fldxo2T68yebcpGkw','fldr4t9Cz58oCU96A','fldjK3U9bghnj7xUe',
     'fldgCJ71DKCLElneY','fld5VhzAXw0CKXvrO',F.paidSum,F.customerDue]);
  return selected.map(({id,sid,jid,job,receipts,follows})=>{
    const own=matches.filter(r=>r.fields[F.sessionId]===sid||r.fields.fldHw5HdDDdkHXMhG===jid);
    if(follows&&(!own.length||(!receipts&&!newTerms(own[0].fields))))return null;
    assert(own.length===1);
    const s=own[0];
    assert(s.fields[F.sessionId]===sid && sessions.includes(s.id));
    const identity=sessionCreditIdentity(s);
    assert(identity.client_record_id===client&&identity.job_id===jid&&identity.session_id===sid);
    assert(!s.fields.fld5tzCzdTTh8AJyI||s.fields.fld5tzCzdTTh8AJyI===subject);
    return {id,s,job,follows};
  }).filter(Boolean).sort((a,b)=>a.id.localeCompare(b.id));
}

// A credit issued FROM this session is not payment FOR this session.
// Only the coordinator can attest to an allocation. A separate movement
// cannot be netted against it without a common allocation identifier.
async function checkOtherCredits(env,docs) {
  if(!docs.length)return;
  const filter=docs.map(({s})=>"{session_id}='"+sessionCreditIdentity(s).session_id+"'");
  const moves=await rows(env,'tblSSdfeXNsHu3MRn','OR('+filter.join(',')+')',['fldNis6u5VILZVQtC']);
  assert(moves.length===0);
  const links=new Map();
  for(const {s} of docs) {
    for(const key of ['fldgCJ71DKCLElneY','fld5VhzAXw0CKXvrO']) {
      const ids=s.fields[key]??[];
      assert(Array.isArray(ids));
      for(const id of ids) {
        assert(record(id)&&!links.has(id));
        links.set(id,s);
      }
    }
  }
  if(!links.size)return;
  assert(links.size<=40);
  const query=[...links.keys()].map(id=>"RECORD_ID()='"+id+"'");
  const credits=await rows(env,'tblKvhl2zZm9yYBmT','OR('+query.join(',')+')',
    ['fldil7TkCWHRfIHVp','fldBQQZtj3BivZubi','fldKcF81477e1kTx6']);
  for(const {id,fields:f} of credits) {
    const s=links.get(id);
    assert(s&&owned(f.fldil7TkCWHRfIHVp,sessionCreditIdentity(s).client_record_id));
    assert(owned(f.fldBQQZtj3BivZubi,s.id));
    const applied=f.fldKcF81477e1kTx6??[];
    assert(Array.isArray(applied)&&!applied.some(target=>docs.some(d=>d.s.id===target)));
    links.delete(id);
  }
  assert(links.size===0);
}

async function history(env,subject,selection) {
  assert(/^app[a-zA-Z0-9]{14}$/.test(env.AIRTABLE_BASE_ID) && env.AIRTABLE_TABLE_SESSIONS===sessionTable &&
    env.AIRTABLE_TABLE_PAYMENTS===paymentTable && env.DOUBLE_MOMENT_COORDINATOR?.get &&
    !env.DOUBLE_MOMENT_CREDIT_READER && !env.QA_JOB_FIXTURE_LEDGER_V1);
  const docs=await documents(env,subject), result=[],seen=new Set();
  await checkOtherCredits(env,docs);
  for(const doc of docs) {
    const {id,s,job}=doc;
    const state=s.fields[F.sessionStatus];
    let terms,summary,ledger;
    try {
      terms=oldTerms(s.fields);
      // An empty job status follows the session; it never overrides a cancelled one.
      const follows=doc.follows&&terms===null;
      const jobState=follows?(okState(state)?state:'Confirmed'):job.fld3pY2uK4JsHUeYe;
      // A pending session can represent an agreed deposit on a confirmed job.
      // A pending job approval can never authorize a checkout.
      const pendingSession=state==='Pending' && (terms!==null||jobState==='Confirmed');
      if((!terms&&!okState(jobState)) || (!okState(state)&&!pendingSession)){if(!follows)result.push(null);continue;}
      assert(sessionNeedsCreditRead(env,s));
      summary=await readVerifiedSessionBalance(env,s,undefined,rows=>{ledger=rows;});
      if(terms){
        const {keys,...item}=await legacyView(rows,env,doc,summary,terms);
        claim(seen,keys);
        result.push(item);
        continue;
      }
      const {keys,history:ignored,...item}=projectJob(s,summary);
      for(const p of summary.records){
        const linked=p.record.fields.fldVR9a8setA4lBFZ;
        assert(!linked||owned(linked,id));
        // Slip approval records no bank reference; where there is one it must be complete.
        if(p.verified)assert(p.status==='paid'&&(!p.transaction||p.provider));
        const other=p.record.fields.fld0aatroI5poWOSo;
        assert(!other||other===p.verification);
      }
      assert(item.credit ? /^dm(?:2)?_[a-f0-9]{24}$/.test(summary.credit_claim_id) : !summary.credit_claim_id);
      claim(seen,keys);
      // Nobody closed it and nothing was paid: a past booking is not a bill.
      if(follows&&!item.received&&item.date<today())continue;
      const jobId=sessionCreditIdentity(s).job_id;
      const inconsistent=(jobState==='Completed'&&!item.received)||(state==='Pending'&&item.received>0&&!follows);
      const action=inconsistent ? {state:'review'} :
        await jobAction(env,s,summary,item,selection);
      result.push({...item,job:jobId,receiptOnly:false,action});
    } catch(error) {
      if(!ownProblem(error))throw error;
      // One unreadable job must not hide the others, but the bills in it still
      // count, so the same transfer can never be shown on two jobs.
      if(summary)claim(seen,recordKeys(summary));
      else if(ledger){
        // Duplicates inside this invalid job are local. A collision across jobs is not.
        const keys=recordKeys({records:ledger.map(row=>balancePayment(row,env))});
        claim(seen,new Set(keys.filter(key=>key!=='record:'&&key!=='reference:')));
      }
      if(!doc.follows)result.push(null);
    }
  }
  if(docs.length)assert(JSON.stringify(await documents(env,subject))===JSON.stringify(docs));
  if(selection){
    const chosen=result.filter(row=>row?.receiptOnly===false&&row.action?.key===selection);
    if(chosen.length!==1||!chosen[0].action.url) return {review:true};
    return {destination:chosen[0].action.url};
  }
  return {items:result};
}

export async function ownedJobHistory(request,env) {
  const key=env.AUTH_SERVICE_MEMBER_TO_PAYMENTS;
  if(request.url!==jobReaderUrl||request.method!=='POST'||!key||
     request.headers.get('x-internal-token')!==key)return json(403,{ok:false});
  try {
    const body=await request.json();
    const selection=body.selection;
    assert(selection===undefined || (typeof selection==='string'&&/^[a-f0-9]{64}$/.test(selection)));
    assert(Object.keys(body).length===(selection?2:1)&&typeof body.line_user_id==='string'&&/^U[0-9a-f]{32}$/i.test(body.line_user_id));
    const result=await history(env,body.line_user_id,selection);
    return json(200,{ok:true,authority:'owned_jobs_v1',...result});
  }catch{return json(503,{ok:false,status:'review'});}
}
