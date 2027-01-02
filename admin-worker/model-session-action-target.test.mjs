import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(new URL('./src/index.js', import.meta.url), 'utf8');
function extract(name) {
 const start = source.search(new RegExp('^(?:async )?function '+name+'\\(', 'm'));
 assert.ok(start >= 0);
 const rest = source.slice(start);
 const end = rest.slice(1).search(/\n(?:async )?function /);
 return end < 0 ? rest : rest.slice(0, end + 1);
}
const context = (id='recJobA', session_id='sess_a') => ({ok:true, payload:{},tables:{},session:{id,fields:{session_id}}});
const targetCode = extract('modelSessionActionTargetsContext');
const actionCode = [
 source.match(/^const MODEL_COMPLETION_ACTIONS = .*;$/m)[0],
 targetCode,
 extract('handleModelSessionAction'),
 extract('applyModelSessionAction'),
].join('\n');
const responseSession = (_tables, record) => record.fields;
test('action target requires the exact displayed session, including missing and invalid inputs', () => {
 const check=vm.runInNewContext(targetCode+';modelSessionActionTargetsContext', {modelSessionResponseSession:responseSession});
 assert.equal(check({session_id:'sess_a'}, context()),true);
 for(const body of [{},{session_id:null},{session_id:1},{session_id:''},{session_id:'sess_b'},{session_id:' sess_a'}])assert.equal(check(body,context()),false);
});
test('canonical ownership rejects absent, ambiguous, duplicate and mismatched links despite matching legacy names', () => {
 const owns=vm.runInNewContext(extract('modelSessionOwnsRecord')+';modelSessionOwnsRecord',{
  str:x=>String(x||''),modelSessionTables:()=>({sessions:{fields:{sessionId:'session_id',paymentRef:'payment_ref'}}}),
  modelSessionAssignmentKeys:()=>['sess_a'],modelSessionFieldValues:(f,keys)=>keys.flatMap(k=>f[k]?[f[k]]:[]),
  canonicalModelIds:r=>Array.isArray(r.fields['Canonical Model'])?r.fields['Canonical Model'].filter(x=>typeof x==='string'&&x.startsWith('rec')):[],
 });
 const payload={model_record_id:'recOwner',model_name:'same name'};
 for(const link of [undefined,[],['recOther'],['recOwner','recOther'],['recOwner','recOwner'],'recOwner']){
  const fields={session_id:'sess_a',Model:'recOwner','Model Name':'same name'};
  if(link!==undefined)fields['Canonical Model']=link;
  assert.equal(owns({},payload,{fields}),false);
 }
 assert.equal(owns({},payload,{fields:{session_id:'sess_a','Canonical Model':['recOwner']}}),true);
 assert.equal(owns({},payload,{fields:{session_id:'sess_other','Canonical Model':['recOwner']}}),false);
});
test('real action handler rejects changed or missing targets before extension, payment, writes or notifications', async()=>{
 for(const scenario of ['missing','wrong','reread-session','reread-record']){
  let reads=0;
  const body={action:'start_travel',...(scenario==='missing'?{}:{session_id:scenario==='wrong'?'sess_b':'sess_a'})};
  const scope={safeJson:async()=>body,resolveModelSessionContext:async()=>{
   reads++;return reads===1?context():scenario==='reread-session'?context('recJobB','sess_b'):context('recJobB','sess_a');
  },modelSessionResponseSession:responseSession,modelSessionJson:(body,status)=>({body,status}),str:x=>String(x||''),
  PUBLIC_EXTENSION_MODEL_ACTIONS:new Set(),MODEL_SESSION_MODEL_ALLOWED_ACTIONS:new Set(['start_travel']),
  MODEL_SESSION_MODEL_BLOCKED_ACTIONS:new Set(),normalizeModelSessionAction:x=>x,
  modelSessionStateFromRecord:()=>{throw Error('must reject before state transition');},
  airtablePatchById:()=>{throw Error('must not write');},notifyTravelEvent:()=>{throw Error('must not notify');}};
  const handle=vm.runInNewContext(actionCode+';handleModelSessionAction',scope);
  const result=await handle({},{});assert.equal(result.status,409,scenario);assert.equal(result.body.error,'session_context_changed');
  assert.equal(reads,['missing','wrong'].includes(scenario)?1:2);
 }
});

test('Admin safety CI executes and syntax-checks action-target regressions', () => {
 const workflow=fs.readFileSync(new URL('../.github/workflows/admin-workflow-safety-ci.yml',import.meta.url),'utf8');
 assert.match(workflow,/node --check admin-worker\/model-session-action-target\.test\.mjs/);
 assert.match(workflow,/node --experimental-global-webcrypto --test [^\n]*admin-worker\/model-session-action-target\.test\.mjs/);
 assert.equal(workflow.split("'admin-worker/**'").length-1,2,'source and tests trigger PR and main CI');
 assert.match(workflow,/contents: read/);
 assert.doesNotMatch(workflow,/wrangler.*deploy|workflow_dispatch|secrets\./);
});

test('extension actions reach the existing handler only with the displayed session target', async () => {
 for (const action of ['approve_extension','decline_extension']) {
  for (const session_id of ['sess_a','sess_b',undefined]) {
   let decisions=0;
   const scope={safeJson:async()=>({action,session_id,extension_request_id:'fixture_extension'}),
    resolveModelSessionContext:async()=>context(),modelSessionResponseSession:responseSession,
    modelSessionJson:(body,status)=>({body,status}),str:x=>String(x||''),
    PUBLIC_EXTENSION_MODEL_ACTIONS:new Set(['approve_extension','decline_extension']),
    handlePublicExtensionModelAction:async(_env,body,ctx)=>{decisions++;assert.equal(body.session_id,ctx.session.fields.session_id);return {status:200};}};
   const handle=vm.runInNewContext(actionCode+';handleModelSessionAction',scope);
   const result=await handle({},{});
   assert.equal(result.status,session_id==='sess_a'?200:409);
   assert.equal(decisions,session_id==='sess_a'?1:0);
  }
 }
});

for (const mode of ['private','public','wrong day','not travelling','wrong owner','wrong job','write failed','LINE pending','arrived']) {
 test('Private travel API: '+mode,async()=>{
  const c=context();
  c.tables.sessions={table:'jobs'};
  c.payload.model_record_id='recOwner';
  Object.assign(c.session.fields,{'Canonical Model':[mode==='wrong owner'?'recOther':'recOwner'],
   model_work_lane:mode==='public'?'public_model':'private_model',job_date:mode==='wrong day'?'yesterday':'today',
   model_session_state:mode==='not travelling'?'confirmed':'en_route'});
  const action=mode==='arrived'?'mark_arrived':'mark_nearby', target=mode==='arrived'?'arrived':'nearby';
  const effects=[];
  const scope={
   safeJson:async()=>({action,session_id:mode==='wrong job'?'sess_b':'sess_a'}),
   resolveModelSessionContext:async()=>c,modelSessionResponseSession:responseSession,
   modelSessionJson:(body,status=200)=>({body,status}),str:x=>String(x||''),
   PUBLIC_EXTENSION_MODEL_ACTIONS:new Set(),MODEL_SESSION_MODEL_BLOCKED_ACTIONS:new Set(),
   normalizeModelSessionAction:x=>x,normalizeSessionState:x=>x,
   modelSessionStateFromRecord:(_,r)=>({field:'model_session_state',state:r.fields.model_session_state}),
   modelSessionTables:()=>({sessions:{fields:{sessionId:'session_id',paymentRef:'payment_ref'}}}),
   modelSessionAssignmentKeys:p=>[p.session_id],modelSessionFieldValues:f=>[f.session_id],
   canonicalModelIds:r=>r.fields['Canonical Model'],isBangkokJobDay:d=>d==='today',
   readCuratedPaymentTerms:()=>null,modelCompletionAlreadyRecorded:()=>false,
   resolveModelSessionTransition:()=>({ok:true,to:target}),
   privateThirtyPercentDeposit:()=>0,isNoDepositPayBeforeStart:()=>false,
   activateFinalPaymentAfterArrival:async()=>{effects.push('balance');return {ok:true};},
   airtablePatchById:async(_,table,id,patch)=>{
    assert.equal(id,'recJobA'); assert.equal(table,'jobs');assert.deepEqual({...patch},{model_session_state:target});
    effects.push('write');return {ok:mode!=='write failed',id,fields:patch};
   },
   notifyTravelEvent:async(_,r,key,kind)=>{
    assert.equal(r.fields.model_session_state,target);assert.equal(key,action);assert.equal(kind,action);
    effects.push('notify');return {delivered:mode!=='LINE pending'};
   }
  };
  const allow=source.match(/^const MODEL_SESSION_MODEL_ALLOWED_ACTIONS = [^;]+;/m)[0];
  const handle=vm.runInNewContext(allow+'\n'+extract('modelSessionOwnsRecord').split('\n}')[0]+'\n}\n'+actionCode+';handleModelSessionAction',scope);
  const {body,status}=await handle({},{});
  if (['private','LINE pending','arrived'].includes(mode)){
   assert.equal(status,200);assert.equal(body.notification.delivered,mode!=='LINE pending');
   assert.deepEqual(effects,mode==='arrived'?['balance','write','notify']:['write','notify']);
  }else{
   assert.equal(status,mode==='write failed'?503:409);
   assert.deepEqual(effects,mode==='write failed'?['write']:[]);
  }
 });
}
