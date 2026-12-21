import {readPaymentEvidence} from './q/payment-evidence.mjs';
import worker from './q/entry3250.mjs';
import {member,tokens,served,replay} from './fixtures.mjs';
export default {async test(){
  const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const path='/qa/owner/static/member-sha256';
  let reads=0, count=0;
  const ok=(v,name)=>{if(!v)throw Error(name)};
  async function run(label,o={},status=404){
    const before=reads;
    const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',
      QA_PRIVATE_STANDARD_ACCESS_AUD:'qa-test',QA_PRIVATE_STANDARD_OWNER_EMAIL:'owner@example.invalid',
      QA_LIFF_PAYMENT_UI:{async fetch(req){
        reads++;
        ok(req.url===origin+'/liff-payment/member.js'&&req.method==='GET'&&req.redirect==='manual'&&![...req.headers].length,'asset request');
        if(o.failure)throw Error('binding unavailable');
        return new Response(o.body??member,{status:o.code??200,headers:{'Content-Type':o.type??'application/javascript',...o.responseHeaders}});
      }},...o.env};
    const headers={'Cf-Access-Jwt-Assertion':tokens[o.token??'owner'],...o.headers};
    if(o.noJwt)delete headers['Cf-Access-Jwt-Assertion'];
    const req=new Request((o.origin??origin)+path+(o.query??''),{method:o.method??'GET',headers});
    const res=await worker.fetch(req,env,{});
    ok(res.status===status&&reads-before===(o.read??(status===404?0:1)),label+': '+res.status);
    ok(res.headers.get('cache-control').includes('no-store')&&!res.headers.has('set-cookie')&&!res.headers.has('location'),label);
    if(status===404)ok(!await res.text(),label);
    else {
      const receipt=await res.json();
      ok(Object.keys(receipt).every(k=>['result','sha256','size'].includes(k)),label);
      ok(receipt.result===({200:'STATIC_MATCH',409:'STATIC_MISMATCH',503:'NOT_PROVEN'})[status],label);
      if(status===200)ok(receipt.size===5428&&receipt.sha256==='3bd8332de9970c812c04aafed774815aeba581e66b34971985834f126ec40c8a',label);
    }
    count++;
  }
  await run('owner',{},200);
  await run('missing',{noJwt:true});
  await run('email alone',{noJwt:true,headers:{'Cf-Access-Authenticated-User-Email':'owner@example.invalid'}});
  for(const token of ['other','expired','future','wrongAud','wrongIssuer','invalidSignature'])await run(token,{token});
  for(const method of ['HEAD','POST','PUT','PATCH','DELETE','OPTIONS'])await run(method,{method});
  for(const key of ['QA_ENABLED','MY_MMD_QA_MEMBER_SESSION','QA_PRIVATE_STANDARD_ACCESS_AUD','QA_PRIVATE_STANDARD_OWNER_EMAIL'])await run(key,{env:{[key]:undefined}});
  await run('other host',{origin:'https://other.invalid'});
  await run('query',{query:'?path=/member'});
  await run('cross-site',{headers:{'Sec-Fetch-Site':'cross-site'}});
  await run('missing binding',{env:{QA_LIFF_PAYMENT_UI:null},read:0},503);
  await run('different bytes',{body:member+' '},409);
  await run('redirect',{code:302},503);
  await run('exception',{failure:true},503);
  await run('mime',{type:'application/json'},503);
  await run('denied',{code:403},503);
  await run('html',{type:'text/html'},503);
  await run('empty',{body:''},503);
  await run('partial',{code:206},503);
  await run('range',{responseHeaders:{'Content-Range':'bytes 0-5/30'}},503);
  await run('location',{responseHeaders:{Location:'/other'}},503);
  await run('cookie only',{noJwt:true,headers:{Cookie:'CF_Authorization='+tokens.owner}});
  await run('no forwarding',{headers:{Cookie:'test=mock',Authorization:'mock'},type:'text/javascript; charset=utf-8'},200);
  await run('served variant',{body:served},409);
  console.log('owner checks',count);
  const subject='U'+'a'.repeat(32);
  const client='qa-private-line-second-fixture';
  const expiresAt=Date.now()+60000;
  const subjectDigest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(subject))),b=>b.toString(16).padStart(2,'0')).join('');
  const cookie='__Host-mmd-qa='+crypto.randomUUID();
  const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',PRIVATE_HANDOFF_QA:'true',
    QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942',
    QA_LINE_SUBJECT:'U'+'c'.repeat(32),PRIVATE_QA_CLIENT_BY_SUBJECT:{[subject]:client},
    PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'qa-private-line-fixture',
    QA_AUTH_RESOLVER_SECRET:'mock'.repeat(10),
    QA_AUTH:{fetch:async(url,init)=>{
      ok(url==='https://qa-auth.invalid/__internal/member-status/resolve' && init.method==='POST' &&
        JSON.parse(init.body).purpose==='liff_identity_resolution','fixture resolver');
      return Response.json({data:{member_exists:true}});
    }},
    QA_STORAGE:{get:async key=>key.startsWith('session/')?{text:async()=>String(expiresAt)}:
      {json:async()=>({id:client,expiresAt,subjectDigest})}},
    QA_STANDARD_READER:{readRenewalView:async(a,b)=>{
      ok(a===subject&&b===subject,'identity');
      return {tier:'Premium',state:'expired',expiresAt:null,reviewRequired:true};
    }}};
  const open=suffix=>worker.fetch(new Request(origin+'/qa/kenji-cta/renewal'+suffix,{headers:{cookie}}),env,{waitUntil(){}});
  const renewal=await open('');
  ok(renewal.status===303 && renewal.headers.get('location')==='/member/liff?intent=renew&view=renew22','renewal '+renewal.status);
  ok((await open('?tier=Premium')).status===403,'override denied');
  ok((await worker.fetch(new Request(origin+path,{headers:{cookie}}),env,{})).status===404,'member is not owner');
  const id=crypto.randomUUID();
  const evidence=await readPaymentEvidence({...env,QA_PAYMENT_EVIDENCE_ENABLED:'true',
    QA_PAYMENT_EVIDENCE_VERSION:{id},QA_STORAGE:{list:async()=>({objects:[]}),get:async()=>null}});
  ok(evidence.ok && evidence.jobEvidence.schema==='kenji-job-evidence-v1' &&
    evidence.jobEvidence.producerId===id && evidence.paymentAuthority===false,'job evidence');
  if(replay){
    const denied={...env,QA_PROFILE_PREVIEW:'true',QA_STORAGE:{get:async key=>{
      ok(key==='booking-identity/v1/unlabelled/'+id,'unexpected lookup');
      return {json:async()=>({version:2,attemptId:id,at:new Date().toISOString(),
        reason:'identity_mismatch',tokenVerified:true,subjectMatched:false})};
    }}};
    const restricted=p=>worker.fetch(new Request(origin+p,{headers:{
      cookie:'__Host-mmd-qa-denial='+id,accept:'text/html'
    }}),denied,{waitUntil(){}});
    ok((await restricted('/my-mmd/entry')).status===403,'unlinked dashboard');
    const api=await restricted('/api/member/app/membership');
    ok(api.status===403 && (await api.json()).actual_access==='restricted','unlinked membership');
    const blocked=await restricted('/qa/kenji-cta/renewal');
    ok([401,403].includes(blocked.status) && !blocked.headers.has('location'),'unlinked renewal '+blocked.status);
    ok((await restricted(path)).status===404,'unlinked owner');
    console.log('unlinked checks 4');
  }
  console.log('combined checks 3; jobEvidence PASS');
}}
