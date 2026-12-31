// Run against trusted QA release sources. No external network or persisted changes.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {basename,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createHash} from 'node:crypto';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import {compose,targets} from './compose-qa-renewal-spend.mjs';
const base=resolve(process.argv[2]);
const [reader,gateway,liff,events]=targets.map(([name])=>{
  const source=readFileSync(resolve(base,basename(name)),'utf8');
  const out=compose(name,source);
  assert.throws(()=>compose(name,out));
  execFileSync(process.execPath,['--input-type=module','--check'],{input:out});
  console.log('DIGEST',name,createHash('sha256').update(out).digest('hex'));
  return out;
});
const policy=async name=>import(pathToFileURL(resolve(base,'member-pages-worker/src/'+name+'.js')));
const {readMemberHistoryPreload}=await policy('member-history-preload');
const {evaluateRenewalSpend,resolveCanonicalRenewalOffer}=await policy('renewal-offer');
const line='U'+'a'.repeat(32),key='synthetic',client='rec'+'A'.repeat(14);
const term={tier:'Premium',state:'active',expiresAt:'2028-10-22',payment_enabled:false};
const inquiry=vm.runInNewContext('('+reader.slice(reader.lastIndexOf('async function premiumInquiry('))+')',
  {readMemberHistoryPreload,evaluateRenewalSpend,resolveCanonicalRenewalOffer,KENJI_QA_EVIDENCE_CLIENTS:{[key]:client}});
const patchStart=gateway.indexOf('const renewal22=');
const route=vm.runInNewContext('(async (r,env,subject,access,headers={},fail=status=>new Response(null,{status}))=>{'+
  gateway.slice(patchStart,gateway.indexOf('const member=await env.QA_STANDARD_READER.readRenewalView',patchStart))+
  gateway.slice(gateway.lastIndexOf('function inquiryResponse('))+'})',{Response});
const record=vm.runInNewContext(events.slice(events.indexOf('function renewalKind('),events.indexOf('\n}',events.indexOf('function renewalEvidence('))+2)+';renewalEvidence');
const embedded=name=>JSON.parse(liff.split('\n').find(x=>x.startsWith('const '+name+' = ')).split(' = ').slice(1).join(' = ').slice(0,-1));
const baseAdapter=embedded('ADAPTER'),care=embedded('CARE_CLIENT');
const adapter=vm.runInNewContext(liff.split('\n').find(l=>l.startsWith('const RENEW_ADAPTER = '))+';RENEW_ADAPTER',{ADAPTER:baseAdapter});
const original=readFileSync(resolve(base,'liff2027-rc22-qa.mjs'),'utf8');
async function page(source,mode){
  const mod=await import('data:text/javascript;base64,'+Buffer.from(source).toString('base64'));
  const url='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/member/liff?intent='+mode+'&view='+mode+'22';
  const html=await mod.handleRc22Qa(new Request(url),{QA_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB'}).text();
  assert.ok(html.includes('window.__SIGNUP22__'));
  return html.replace(/nonce="[0-9a-f]+"/g,'');
}
for(const mode of ['signup','status'])assert.equal(await page(liff,mode),await page(original,mode));
const renewalPage=await page(liff,'renew');
for(const value of [adapter,care,'Hito-SIGIL-Smile.webp','6.95cqw']) assert.ok(renewalPage.includes(value));
new vm.Script(care);
const renew=care.slice(care.indexOf('async function renewal()'),care.indexOf('async function myStatus()'));
const origin='https://qa.invalid';
async function exercise(body,mode='renew'){
  const view=mode==='renew'?'rc22-renew':'rc22';
  let called=0;
  const window={__SIGNUP22__:{mode,renewalOfferEndpoint:'/renew',membershipEndpoint:'/status'},
    liff:{getIDToken:()=>'fixture'},fetch:async (path,opts)=>{
      called++;
      assert.equal(path,'/qa/renewal/current');
      assert.equal(opts.headers['X-Kenji-View'],view);
      return Response.json(body);
    }};
  const heading={},document={addEventListener(){},querySelector:()=>heading};
  vm.runInNewContext(mode==='renew'?adapter:baseAdapter,{window,document,MutationObserver:class{observe(){}},Response,URL,location:new URL(origin)});
  const response=await window.fetch('/'+mode);
  assert.equal(response.status,200);
  assert.equal(called,1);
  const data=await response.json();
  if(mode==='renew'&&body.offer===null){
    const actions=[];
    await vm.runInNewContext(renew+';renewal()',{document,getJson:async()=>({ok:true,status:200,body:data}),
      CONFIG:{},privateLevels:['premium'],page:(n,msg,w)=>{assert.equal(n,7);assert.equal(w,'private')},
      previewButton(){actions.push('preview')},action(label){actions.push(label)},home(){}});
    assert.deepEqual(actions,['preview','ดู MY STATUS','กลับหน้าหลัก']);
    assert.equal(heading.textContent,data.status==='below_threshold'?'ยอดยังไม่ถึงเกณฑ์':'รอตรวจยอดบริการ');
  }
  return data;
}
const now=Date.now(),iso=ms=>new Date(now+ms).toISOString();
const row={schema:'my_mmd_batch_preload_v1',computed_at:iso(-1000),as_of_date:iso(25200000).slice(0,10),
  points_policy:{mode:'expiring_lots',expires:true},client_id:client,member_id:key,
  identity:{member_linked:true,member_match_count:1,state:'ready'},history_backfill_status:'reconciled',
  completed_service_count:1,unresolved_history_reviews:0,unqueued_legacy_history_count:0,private_history_candidate_count:0,
  amount_anomaly_count:0,missing_or_unverified_amount_count:0,eligible_service_spend_365d_thb:0};
const pending='pending_verification',stale='pending_refresh';
for(const [label,change,expected] of [
  ['stale',{computed_at:iso(-19*3600000)},stale],
  ['different Bangkok day',{as_of_date:'2000-01-01'},stale],
  ['open reviews',{unresolved_history_reviews:5,history_backfill_status:'review_required',completed_service_count:0},pending],
  ['incomplete',{completed_service_count:0},pending],
  ['wrong member',{member_id:'another',eligible_service_spend_365d_thb:20500},pending],
  ['wrong client',{client_id:'another'},pending],
  ['future',{computed_at:iso(60000)},pending],
  ['missing',{},pending],['unavailable',{},pending],
  ['under',{eligible_service_spend_365d_thb:19999},'below_threshold'],
  ['at',{eligible_service_spend_365d_thb:20000},'eligible'],
  ['over',{eligible_service_spend_365d_thb:20500},'eligible']
]){
  const requests=[];
  const env={QA_ISOLATED_STATUS:true,QA_DISPLAY_ONLY:true,QA_CARE_BACK_EVIDENCE_BASE_ID:'fixture',
    AIRTABLE_API_KEY:'fixture',AIRTABLE_HTTP:{async fetch(req){
      const url=new URL(req.url);
      requests.push([req.method,url.pathname.split('/').pop()]);
      if(label==='unavailable')return new Response(null,{status:503});
      const records=requests.length===1?[{id:client}]:label==='missing'?[]:[{fields:{projection_json:JSON.stringify({...row,...change})}}];
      return Response.json({records});
    }}};
  const assessment=await inquiry(env,line,key,term);
  assert.deepEqual(requests,label==='unavailable'?[['GET','tblVv58TCbwh5j1fS']]:[['GET','tblVv58TCbwh5j1fS'],['GET','tblNV1b5sMC2fQPxt']]);
  assert.equal(assessment.state,expected,label);
  const service={QA_STANDARD_READER:{async isolatedStatus(a,b,mode){
    assert.equal(mode,'premium-inquiry');
    return {...term,assessment};
  }}};
  const access={premiumSubject:line,accountKey:'fixture',qaDirectoryRecord:true};
  const request=new Request(origin,{headers:{'X-Kenji-View':'rc22-renew'}});
  const body=await (await route(request,service,line,access)).json();
  assert.equal(body.assessment,expected,label);
  assert.equal(body.payment_available,false);
  const evidence=record({account:'secondary'},body,'rc22-renew');
  assert.equal(evidence.reason,({pending_refresh:'spend_stale',pending_verification:'spend_pending',
    below_threshold:'spend_below',eligible:'renewal_ready'})[expected]);
  assert.equal(record({account:'primary'},body,'rc22-renew').reason,'authorization');
  const result=await exercise(body);
  assert.equal(result.status,expected==='eligible'?'ready':expected);
  assert.equal(result.payment_available,false);
  if(expected==='eligible')assert.equal(result.amount_thb,2500);
  else assert.equal(body.offer,null);
  console.log('PASS',label,expected);
}
const access={premiumSubject:line,accountKey:'fixture',qaDirectoryRecord:true};
const service={QA_STANDARD_READER:{async isolatedStatus(a,b,mode){assert.equal(mode,'premium-display');return term}}};
const req=new Request(origin,{headers:{'X-Kenji-View':'rc22'}});
assert.equal((await route(req,service,line,{})).status,403);
const status=await (await route(req,service,line,access)).json();
assert.equal(status.offer,null);
assert.equal(record({account:'secondary'},status,'rc22').reason,'member_read');
assert.equal((await exercise(status,'status')).data.expiresAt,term.expiresAt);
console.log('PASS status, authorization, adapter, telemetry and unchanged expiration');
