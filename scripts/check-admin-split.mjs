// Copied to the isolated test directory by check-receipts.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { runInNewContext } from 'node:vm';
import { handlePaymentReviewRequest as review, handleMoneyControlWorkerHome, safeQueueItem, inspectPaymentProof,
  reserveOwnerReceipt, validatedSplit, buildApprovalContext } from './admin-instrumented.mjs';
const owner={id:'owner_fixture',role:'owner'};
const input={action:'split_transfer',proof_id:'web_one',transfer_total_thb:4199,job_thb:3000,membership_thb:1199,
  evidence_checked:true,admin_reason:'Synthetic combined transfer',idempotency_key:'synthetic-split'};
const base='https://example.invalid';
const liff='MMD — LIFF Renewal Sessions';
function fixture(){
  const bytes=Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=','base64'),hash=createHash('sha256').update(bytes).digest('hex');
  const key='web-payment-proofs/2026/12/webproof_'+'a'.repeat(24)+'/original.png';
  const parent={id:'recOriginal',fields:{proof_id:'web_one',channel:'web_pay',amount_thb:3000,payment:['recJob'],payment_ref:'job_ref',
    Client:['recClient'],status:'pending',paid_at:'2026-12-30T04:00:00Z',note:'schema=mmd_web_payment_proof_v1;r2_key='+key+';evidence_sha256='+hash}};
  const job={id:'recJob',fields:{payment_stage:'deposit',Amount:3000,'Payment Status':'Pending','Payment Reference':'job_ref',session_id:'sess_job'}};
  const bill={id:'recMemberBill',fields:{payment_stage:'membership',Amount:1199,'Payment Status':'Pending','Payment Reference':'member_ref',
      session_id:'sess_login','Package Code':'standard',Member:['recOne'],member_email:'qa@example.invalid'}};
  const login={id:'recLogin',fields:{line_user_id:'synthetic-one',payment_intent_session_id:'sess_login',renewal_amount_thb:1199,requested_package:'standard',liff_intent:'signup'}};
  const proofs=[parent], bills=[bill], writes=[], locks=new Map();
  const bucket={
    get:async k=>k===key?{size:bytes.length,body:bytes,httpMetadata:{contentType:'image/png'},arrayBuffer:async()=>bytes}:locks.get(k),
    head:async k=>locks.get(k),
    put:async(k,v,opts)=>{
      assert.equal(opts.onlyIf.etagDoesNotMatch,'*');
      if(locks.has(k))return null;
      const obj={etag:crypto.randomUUID(),json:async()=>JSON.parse(v)};
      locks.set(k,obj);return obj;
    },delete:async k=>locks.delete(k)
  };
  const http={async fetch(r){
    const url=new URL(r.url), [, , , table,id]=decodeURIComponent(url.pathname).split('/');
    const formula=url.searchParams.get('filterByFormula')||'';
    if(r.method==='GET'){
      if(table==='Payments' && id)return Response.json(id===job.id?job:bill);
      const data={tblC98mKWbzmPuNzX:[{id:'recSession',fields:{session_id:'sess_job',Client:['recClient'],amount_thb:10000}}],Proofs:formula.startsWith('{proof_id}=')?proofs.filter(p=>formula==="{proof_id}='"+p.fields.proof_id+"'"):proofs,
        Payments:formula.includes("sess_job")||formula.includes("job_ref")?[job]:bills,Logins:[login],Members:[{id:'recOne',fields:{line_id:'synthetic-one','Contact Email':'qa@example.invalid',Clients:['recClient']}}],Clients:[{id:'recClient',fields:{line_user_id:'synthetic-one',mmd_client_name:'Synthetic customer'}}],'Payout Evidence':[],Audit:[]};
      assert.ok(Object.hasOwn(data,table),table);
      return Response.json({records:data[table]});
    }
    writes.push(r.method+' '+table);
    if(r.method==='POST' && ['Audit','Proofs'].includes(table)){
      const row={id:table==='Audit'?'recAudit':'recChild',fields:(await r.json()).records[0].fields};
      if(table==='Proofs')proofs.push(row);
      return Response.json({records:[row]});
    }
    assert.equal(table,'Proofs');assert.equal(r.method,'PATCH');assert.equal(id,parent.id);
    Object.assign(parent.fields,(await r.json()).fields);return Response.json(parent);
  }};
  const env={AIRTABLE_HTTP:http,AIRTABLE_BASE_ID:'appOffline',AIRTABLE_API_KEY:'fixture',LINE_SLIP_EVIDENCE:bucket,
    AIRTABLE_TABLE_PAYMENT_PROOFS:'Proofs',AIRTABLE_TABLE_PAYMENTS:'Payments',AIRTABLE_TABLE_CLIENTS:'Clients',AIRTABLE_TABLE_MEMBERS:'Members',
    AIRTABLE_TABLE_LIFF_RENEWAL_SESSIONS:'Logins',AIRTABLE_TABLE_ACCESS_LOG:'Audit'};
  const post=async(extra={},actor=owner)=>(await review(new Request(base+'/v1/admin/payments/review',
    {method:'POST',body:JSON.stringify({...input,...extra})}),env,actor)).json();
  return {post,proofs,bill,bills,job,login,parent,env,writes,bucket,locks,hash,key};
}
test('v1875 review endpoint, exact bill, both private image responses, replay and owner locks',async()=>{
  const f=fixture(),{post,parent,proofs,env}=f;
  assert.equal(safeQueueItem(parent).can_split_transfer,true);
  const result=await post();
  assert.equal(result.ok,true,JSON.stringify(result));assert.equal(result.money_truth_changed,false);assert.equal(result.approval_performed,false);
  assert.equal((await post()).idempotent,true);
  assert.equal((await post({idempotency_key:'another_key'})).ok,false);
  assert.equal((await post({membership_thb:1200,job_thb:2999})).ok,false);
  assert.deepEqual(f.writes,['POST Audit','POST Proofs','PATCH Proofs']);
  assert.deepEqual(proofs.map(p=>[p.fields.amount_thb,p.fields.payment,p.fields.payment_ref,p.fields[liff]]),
    [[3000,['recJob'],'job_ref',undefined],[1199,['recMemberBill'],'member_ref',['recLogin']]]);
  for(const row of proofs){
    const item=safeQueueItem(row);
    assert.equal(item.can_split_transfer,false);assert.equal(item.reviewable,true);
    assert.equal(JSON.parse(row.fields.note).evidence_sha256,f.hash);
    const image=await review(new Request(base+item.evidence_preview_url),env,owner);
    assert.equal(createHash('sha256').update(Buffer.from(await image.arrayBuffer())).digest('hex'),f.hash);assert.match(image.headers.get('cache-control'),/no-store/);
    assert.equal((await inspectPaymentProof(env,row)).status,'clear');
    const incomplete=await post({action:'owner_receive',proof_id:item.proof_id});
    assert.equal(incomplete.error,'owner_snapshot_required');
    const preview=await post({action:'owner_preview',proof_id:item.proof_id});
    const queue=await (await review(new Request(base+'/v1/admin/payments/review-queue?include_context=1&proof_id='+item.proof_id),env,owner)).json();
    assert.equal(queue.items[0].slip_category,row===parent?'deposit':'signup');
    assert.equal(preview.ok,true,JSON.stringify(preview));
    assert.equal(preview.summary.amount,row.fields.amount_thb);
    const approval=await buildApprovalContext(env,row,item,owner);
    assert.equal(approval.payment_ref,row.fields.payment_ref);
    assert.equal(approval.payment_stage,row===parent?'deposit':'membership');
    await reserveOwnerReceipt(env,row,approval,'fixture');
    await assert.rejects(reserveOwnerReceipt(env,row,approval,'fixture'),/owner_receipt_reconcile/);
  }
  assert.equal(f.locks.size,5); // two orders, two proofs and a shared image
  proofs.push({...structuredClone(parent),id:'recThird',fields:{...parent.fields,proof_id:'third'}});
  assert.notEqual((await inspectPaymentProof(env,parent)).status,'clear');
  proofs[1].fields.amount_thb=999;
  await assert.rejects(validatedSplit(env,parent),/reconcile/);
});
for(const [name,change] of Object.entries({
  ambiguous:f=>f.bills.push({...f.bill,id:'recOther'}),missing:f=>f.bills.pop(),
  unlinked:f=>delete f.bill.fields.Member,wrongMember:f=>f.bill.fields.Member=['recDifferent'],
  blocked:f=>f.login.fields.renewal_flow_status='blocked',otherPackage:f=>f.login.fields.requested_package='premium',
  wrongAccount:f=>f.login.fields.line_user_id='other',wrongSession:f=>f.bill.fields.session_id='elsewhere',
  wrongAmount:f=>f.bill.fields.Amount=99,missingRef:f=>f.bill.fields['Payment Reference']='',
  paid:f=>f.bill.fields['Payment Status']='Paid',jobMismatch:f=>f.job.fields.Amount=5000,
  hashChanged:f=>f.parent.fields.note=f.parent.fields.note.replace(f.hash,'b'.repeat(64)),
  missingImage:f=>f.bucket.get=async()=>null,receiptStarted:f=>f.bucket.put=async()=>null,
  duplicate:f=>f.proofs.push({id:'recOther',fields:{...f.parent.fields,proof_id:'another'}})
})) test('no writes on '+name,async()=>{
  const f=fixture();change(f);const r=await f.post();assert.equal(r.ok,false);assert.deepEqual(f.writes,[]);
});
test('permission, confirmation and amount checks',async()=>{
  const f=fixture();
  for(const [body,actor] of [[{},null],[{},{id:'reader',role:'reader'}],[{evidence_checked:false}],[{job_thb:3001}],[{membership_thb:1199.001}]]){
    assert.equal((await f.post(body,actor)).ok,false);
  }
  assert.deepEqual(f.writes,[]);
});
test('simultaneous clicks create only one child',async()=>{
  const f=fixture();const results=await Promise.all([f.post(),f.post()]);
  assert.equal(results.filter(r=>r.ok && !r.idempotent).length,1);assert.equal(f.proofs.length,2);
  assert.equal(f.writes.length,3);
});
test('existing detail page script and split button submit to real handler using a fake DOM',async()=>{
  const html=await (await handleMoneyControlWorkerHome(new Request(base+'/internal/admin/payments?proof_id=web_one'))).text();
  for(const id of ['split-transfer','split-save','slip-type','job-bind'])assert.ok(html.includes('id="'+id+'"'),id);
  const script=html.split('<script>').find(s=>s.includes('function splitClick()')).split('</script>')[0];
  new Function(script);
  const form={},f=fixture();let click,loads=0;
  for(const id of ['transfer','total','membership','job','status','save','checked'])form['split-'+id]={addEventListener:(_,cb)=>click=cb};
  const context={document:{getElementById:id=>form[id]},ownerLocked:false,bindingBusy:false,bindingRequest:null,proofFocus:'web_one',
    crypto,money:String,load:async()=>{loads++},bindingReset:()=>{},bindingApi:async(url,body)=>f.post(body)};
  runInNewContext(script.slice(script.indexOf('(function splitClick()'),script.indexOf('function bindingReset()')),context);
  form['split-total'].value=4199;form['split-membership'].value=1199;form['split-job'].value=3000;
  await click();assert.equal(f.writes.length,0);
  form['split-checked'].checked=true;await click();
  assert.equal(loads,1,form['split-status'].textContent);assert.equal(f.proofs.length,2);
});

test('uncertain child write leaves receipt blocked and retry cannot create another child',async()=>{
  const f=fixture(), http=f.env.AIRTABLE_HTTP, original=http.fetch;
  http.fetch=async req=>req.method==='PATCH'?Response.json({},{status:503}):original(req);
  assert.equal((await f.post()).ok,false);
  assert.equal((await f.post()).ok,false);
  assert.equal(f.proofs.length,2);
  assert.equal(f.locks.size,1);
  for(const row of f.proofs)assert.equal((await f.post({action:'owner_preview',proof_id:row.fields.proof_id})).ok,false);
});
