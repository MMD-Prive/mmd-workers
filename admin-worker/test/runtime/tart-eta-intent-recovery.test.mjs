import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {randomBytes,createHmac} from 'node:crypto';
import {setTimeout as delay} from 'node:timers/promises';
import {Miniflare,Log,LogLevel} from 'miniflare';
import {build} from 'esbuild';
import toml from '@iarna/toml';

const source = new URL('../../../', import.meta.url);
const names = { admin:'model-tart-admin-staging', events:'model-tart-events-staging' };
const bundles = await Promise.all(Object.keys(names).map(async role => {
  const dir = new URL(role+'-worker/',source);
  const { main } = toml.parse(readFileSync(new URL('wrangler.toml',dir),'utf8'));
  const result = await build({entryPoints:[fileURLToPath(new URL(main,dir))],bundle:true,write:false,
    format:'esm',target:'es2022',external:['node:*','cloudflare:*'],logLevel:'silent'});
  return [role,result.outputFiles[0].text];
}));
const scripts = Object.fromEntries(bundles);
const origin='https://local.invalid',base='appLocalSimulation',internal='/__internal/model/session/eta';
const secret=randomBytes(32).toString('hex'),service=randomBytes(32).toString('hex');
const sessionCookie=(row,exp=Math.floor(Date.now()/1000)+3600)=>{
  const payload=Buffer.from(JSON.stringify({kind:'model_session',role:'model',session_id:row.fields.session_id,model_record_id:row.fields.model_record_id,exp})).toString('base64url');
  return 'mmd_model_session_v1='+payload+'.'+createHmac('sha256',secret).update(payload).digest('hex');
};
async function fixture(){
  const sessions=['public_model','private_model'].map((lane,i)=>({
    id:'recSession'+i,fields:{session_id:'session-test-'+i,'Canonical Model':['recModel'+i],model_record_id:'recModel'+i,
      model_work_lane:lane,model_session_state:'en_route',state:'en_route',member_id:'recCustomer'+i,
      model_name:'Test '+i,location_name:'Test lobby '+i,job_date:new Date().toISOString().slice(0,10)}
  }));
  const jobs=sessions.map((s,i)=>({id:'recJob'+i,fields:{session_id:s.fields.session_id,job_id:'job-test-'+i,events_json:'[]'}}));
  const models=sessions.map(s=>({id:s.fields.model_record_id,fields:{status:'active',working_name:'Test',model_work_lane:s.fields.model_work_lane}}));
  const stats={attempts:[],writes:[],unexpected:[],lost:false,reject:null,failJobRead:false};
  const outbound=async req=>{
    const url=new URL(req.url);
    const [,version,baseId,table,id]=url.pathname.split('/').map(decodeURIComponent);
    if(url.hostname==='api.airtable.com'&&version==='v0'&&baseId===base){
      const rows=({sessions,Jobs:jobs,models})[table];
      if(req.method==='GET'){
        if(table==='Jobs'&&stats.failJobRead)return Response.json({error:'synthetic_read_unavailable'},{status:503});
        if(!rows)return Response.json({error:'not_configured'},{status:404});
        if(id){const row=rows.find(r=>r.id===id);return row?Response.json(row):Response.json({error:'not_found'},{status:404});}
        const formula=url.searchParams.get('filterByFormula')||'';
        const session=formula.match(/session-test-\d+/)?.[0],model=formula.match(/recModel\d+/)?.[0];
        return Response.json({records:rows.filter(r=>(!session||r.fields.session_id===session)&&(!model||r.id===model||r.fields['Canonical Model']?.includes(model)))});
      }
      if(req.method==='PATCH'&&table==='Jobs'&&jobs.some(j=>j.id===id)){
        const patch=(await req.json()).fields;
        assert.deepEqual(Object.keys(patch).sort(),['events_json','last_update_at']);
        stats.attempts.push(id);
        if(stats.reject){
          const failure=stats.reject;stats.reject=null;
          if(failure==='timeout'){
            // The upstream write can survive cancellation of the HTTP request.
            stats.commitLate=()=>{
              delete stats.commitLate;
              Object.assign(jobs.find(j=>j.id===id).fields,patch);
              stats.writes.push(id);
            };
            await delay(5500);
            return Response.json({error:'synthetic_timeout_without_commit'},{status:504});
          }
          return Response.json({error:'synthetic_rejection'},{status:failure});
        }
        Object.assign(jobs.find(j=>j.id===id).fields,patch);stats.writes.push(id);
        if(stats.lost){stats.lost=false;return Response.json({error:'synthetic_response_lost_after_commit'},{status:504});}
        return Response.json(jobs.find(j=>j.id===id));
      }
    }
    stats.unexpected.push([req.method,url.hostname,table]);return Response.json({error:'external_io_blocked'},{status:503});
  };
  const common={AIRTABLE_BASE_ID:base,AIRTABLE_API_KEY:'fixture-only',AIRTABLE_TABLE_SESSIONS:'sessions',AIRTABLE_TABLE_JOBS:'Jobs',
    AUTH_SERVICE_ADMIN_TO_EVENTS:service,MODEL_RECONFIRM_ENABLED:'false',ALLOWED_ORIGINS:origin};
  const worker=(role,options)=>({name:names[role],script:scripts[role],modules:true,compatibilityDate:'2026-06-20',
    compatibilityFlags:['nodejs_compat'],outboundService:outbound,...options});
  const runtime=new Miniflare({host:'127.0.0.1',log:new Log(LogLevel.ERROR),workers:[
    worker('admin',{bindings:{...common,MODEL_SESSION_SIGNING_SECRET:secret,AT_SESSIONS__MODEL_RECORD_ID:'model_record_id',AT_SESSIONS__STATE:'model_session_state',AIRTABLE_TABLE_MODELS:'models'},
      r2Buckets:['PRIVATE_MODEL_MEDIA'],serviceBindings:{EVENTS_WORKER:names.events}}),
    // A string binding must never grant entry to the coordinated write path.
    worker('events',{bindings:{...common,ETA_COORDINATED:'true'},durableObjects:{ETA_INTENTS:{className:'EtaIntentCoordinator',useSQLite:true}}})
  ]});
  try{
    const a={fetch:runtime.dispatchFetch.bind(runtime)}, e=await runtime.getWorker(names.events);
    const request=async(target,path,body,headers)=>{
      const r=await target.fetch(origin+path,{method:body?'POST':'GET',headers:{...(target===a?{origin}:{}),'content-type':'application/json',...headers},...(body?{body:JSON.stringify(body)}:{})});
      const text=await r.text();let parsed;try{parsed=JSON.parse(text);}catch{parsed=text.slice(0,160);}
      return {status:r.status,body:parsed};
    };
    return {runtime,sessions,jobs,stats,action:(cookie,b,headers={})=>request(a,'/v1/model/session/action',b,{cookie,...headers}),
      get:(cookie,p)=>request(a,p,null,{cookie}),direct:(b,token='')=>request(e,internal,b,{'x-internal-token':token})};
  }catch(err){await runtime.dispose();throw err;}
}
function check(r,...codes){assert.ok(codes.includes(r.status),JSON.stringify(r));return r.body;}
const make=(s,key='local-pair-intent-0001')=>({action:'send_eta',session_id:s.fields.session_id,intent_key:key,eta_minutes:15,expected_eta_updated_at:null});
const eight=f=>Promise.all(Array.from({length:8},f));
test('local configured Admin -> Events pair',async t=>{
  const f=await fixture();
  try{
    const [pub,priv]=f.sessions;
    await t.test('missing, expired, wrong job, wrong origin and unauthenticated Events write nothing',async()=>{
      const body=make(pub);
      check(await f.action('',body),401);check(await f.action(sessionCookie(pub,1),body),401);
      check(await f.action(sessionCookie(priv),{...body,model_record_id:pub.fields.model_record_id,model_work_lane:'public_model'}),403,404,409);
      check(await f.action(sessionCookie(pub),body,{origin:'https://wrong.invalid'}),403);
      check(await f.direct(body),401,403);check(await f.direct(body,'wrong'),401,403);
      assert.equal(f.stats.writes.length,0);
    });
    await t.test('Events independently rejects the wrong owner even from the trusted local service',async()=>{
      const b={...make(pub,'local-foreign-owner-0001'),model_record_id:priv.fields.model_record_id};
      check(await f.direct(b,service),403);assert.equal(f.stats.writes.length,0);
    });
    for(const [i,s] of f.sessions.entries())await t.test(s.fields.model_work_lane+': first writes, uncertain response, old replay and wrong-location share the coordinator',async()=>{
      const cookie=sessionCookie(s),post=b=>f.action(cookie,b),body=make(s),job=f.jobs[i];
      const entries=()=>JSON.parse(job.fields.events_json),count=()=>f.stats.writes.filter(id=>id===job.id).length;
      const current=check(await f.get(cookie,'/v1/model/session/current'),200).session;
      assert.equal(current.session_id,s.fields.session_id);assert.equal(current.model_work_lane,s.fields.model_work_lane);
      check(await post({...body,intent_key:''}),400);assert.equal(count(),0);
      const receipts=(await eight(()=>post(body))).map(r=>check(r,200).eta);
      assert.equal(new Set(receipts.map(x=>x.updated_at)).size,1);assert.equal(count(),1);
      check(await post({...body,eta_minutes:30}),409);
      check(await post({...body,intent_key:'local-stale-intent-0003'}),409);
      const next={...body,eta_minutes:27,intent_key:'local-lost-intent-0002',expected_eta_updated_at:receipts[0].updated_at};
      f.stats.lost=true;check(await post(next),503);assert.equal(count(),2);
      const recovered=(await eight(()=>post(next))).map(r=>check(r,200).eta);
      assert.equal(new Set(recovered.map(x=>x.updated_at)).size,1);
      for(const r of await eight(()=>post(body)))assert.equal(check(r,200).eta.updated_at,receipts[0].updated_at);
      assert.equal(count(),2);assert.deepEqual(entries().map(x=>x.eta_minutes),[15,27]);
      const travel=check(await f.get(cookie,'/v1/model/session/travel?session_id='+s.fields.session_id),200);
      assert.equal(travel.eta.updated_at,recovered[0].updated_at);assert.ok(travel.context_binding);
      const report={action:'report_wrong_location',session_id:s.fields.session_id,context_binding:travel.context_binding,expected_eta_updated_at:travel.eta.updated_at,
        report:{report_id:'local-location-intent-01',current_place:'Other test lobby',eta_minutes:31,transport_mode:'grab_taxi'}};
      check(await post({...report,context_binding:'wrong'}),403,409);
      for(const r of await eight(()=>post(report)))check(r,200);
      assert.equal(count(),3);assert.deepEqual(entries().map(x=>x.eta_minutes),[15,27,31]);
      assert.equal(entries().at(-1).location_issue.report_id,report.report.report_id);
      console.log(s.fields.model_work_lane+': Jobs PATCH=3; ETA events=3; latest=31');
    });
    await t.test('a saved intent grants neither the former model nor a closed job permission to replay',async()=>{
      const s=pub,b=make(s),cookie=sessionCookie(s),direct={...b,model_record_id:s.fields.model_record_id};
      s.fields.model_session_state='arrived';
      check(await f.action(cookie,b),409);check(await f.direct(direct,service),409);
      s.fields.model_session_state='closed';
      check(await f.direct(direct,service),409);
      s.fields.model_session_state='en_route';s.fields['Canonical Model']=['recReplacement'];
      check(await f.action(cookie,b),403,404,409);check(await f.direct(direct,service),403);
      assert.equal(f.stats.writes.length,6);
    });
    assert.deepEqual(f.stats.unexpected,[]);console.log('Unhandled outbound requests or sends: 0');
  }finally{await f.runtime.dispose();}
});

for(const failure of [422,429,'timeout'])test(failure==='timeout'
  ? 'a late PATCH blocks newer ETA until its commit is visible and cannot overwrite it'
  : 'ETA can advance after upstream '+failure,async()=>{
  const f=await fixture();
  try{
    const s=f.sessions[0],job=f.jobs[0],post=b=>f.action(sessionCookie(s),b);
    const before=make(s,'local-rejected-intent-01');
    const after={...before,intent_key:'local-next-intent-0001',eta_minutes:29};
    f.stats.reject=failure;
    const failed=check(await post(before),typeof failure==='number'?failure:503);
    assert.equal(failed.error,failure==='timeout'?'eta_write_uncertain':'eta_storage_write_failed');
    assert.equal(f.stats.attempts.length,1);assert.equal(f.stats.writes.length,0);
    if(failure==='timeout'){
      f.stats.failJobRead=true;
      assert.equal(check(await post(after),503).error,'eta_reconcile_unavailable');
      f.stats.failJobRead=false;
      job.fields.events_json='{invalid';
      assert.equal(check(await post(after),503).error,'eta_reconcile_unavailable');
      job.fields.events_json='[]';
      for(const r of await eight(()=>post(after)))assert.equal(check(r,409).error,'eta_write_uncertain');
      assert.equal(check(await post(before),409).error,'eta_write_uncertain');
      assert.equal(f.stats.attempts.length,1);
      f.stats.commitLate();
      const [saved]=JSON.parse(job.fields.events_json);
      const newer={...after,expected_eta_updated_at:saved.ts};
      for(const r of await eight(()=>post(newer)))check(r,200);
      for(const r of await eight(()=>post(before)))assert.equal(check(r,200).eta.updated_at,saved.ts);
      assert.deepEqual(f.stats.attempts,[job.id,job.id]);
      assert.deepEqual(f.stats.writes,[job.id,job.id]);
      assert.deepEqual(JSON.parse(job.fields.events_json).map(e=>e.intent_key),[before.intent_key,after.intent_key]);
      assert.deepEqual(f.stats.unexpected,[]);
      return;
    }
    const receipts=(await eight(()=>post(after))).map(r=>check(r,200).eta.updated_at);
    assert.equal(new Set(receipts).size,1);
    assert.deepEqual(f.stats.attempts,[job.id,job.id]);
    assert.deepEqual(f.stats.writes,[job.id]);
    assert.deepEqual(JSON.parse(job.fields.events_json).map(e=>e.intent_key),[after.intent_key]);
    assert.equal(check(await post(before),409).error,'eta_context_changed');
    assert.deepEqual(f.stats.unexpected,[]);
  }finally{await f.runtime.dispose();}
});

test('pre-PATCH validation rejects a mismatched location ETA without blocking that intent key',async()=>{
  const f=await fixture();
  try{
    const s=f.sessions[0],job=f.jobs[0],b={...make(s),model_record_id:s.fields.model_record_id,
      agreed_location:s.fields.location_name,location_report:{report_id:'local-location-invalid-01',current_place:'Other test lobby',
        eta_minutes:30,transport_mode:'grab_taxi'}};
    assert.equal(check(await f.direct(b,service),400).error,'eta_minutes_invalid');
    assert.deepEqual(f.stats.attempts,[]);
    for(const r of await eight(()=>f.direct({...b,eta_minutes:30},service)))check(r,200);
    assert.deepEqual(f.stats.attempts,[job.id]);assert.deepEqual(f.stats.writes,[job.id]);
    assert.deepEqual(f.stats.unexpected,[]);
  }finally{await f.runtime.dispose();}
});

test('repeated absence after a gateway timeout is not proof the PATCH cannot commit',async()=>{
  const f=await fixture();
  try{
    const s=f.sessions[0],job=f.jobs[0],post=b=>f.action(sessionCookie(s),b),before=make(s);
    const after={...before,intent_key:'local-unresolved-next-01',eta_minutes:32};
    f.stats.reject=504;
    check(await post(before),503);
    for(let round=0;round<2;round++){
      for(const r of await eight(i=>post(i%2?before:after)))
        assert.equal(check(r,409).error,'eta_write_uncertain');
    }
    assert.deepEqual(f.stats.attempts,[job.id]);
    assert.deepEqual(f.stats.writes,[]);
    assert.deepEqual(JSON.parse(job.fields.events_json),[]);
    assert.deepEqual(f.stats.unexpected,[]);
  }finally{await f.runtime.dispose();}
});

test('a new ETA reconciles a committed pending intent without waiting for the old client',async()=>{
  const f=await fixture();
  try{
    const s=f.sessions[1],job=f.jobs[1],post=b=>f.action(sessionCookie(s),b),before=make(s);
    f.stats.lost=true;
    check(await post(before),503);
    const [saved]=JSON.parse(job.fields.events_json);
    assert.equal(saved.intent_key,before.intent_key);
    const after={...before,intent_key:'local-next-intent-0002',eta_minutes:31,expected_eta_updated_at:saved.ts};
    assert.equal(check(await post(after),200).eta.eta_minutes,31);
    for(const r of await eight(()=>post(before)))assert.equal(check(r,200).eta.updated_at,saved.ts);
    assert.deepEqual(f.stats.attempts,[job.id,job.id]);assert.deepEqual(f.stats.writes,[job.id,job.id]);
    assert.deepEqual(JSON.parse(job.fields.events_json).map(e=>e.intent_key),[before.intent_key,after.intent_key]);
    assert.deepEqual(f.stats.unexpected,[]);
  }finally{await f.runtime.dispose();}
});
