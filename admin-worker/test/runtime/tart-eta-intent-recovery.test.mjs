import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,existsSync} from 'node:fs';
import {mkdtemp,mkdir,writeFile,readFile,readdir,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
test('Events Wrangler config provisions ETA_INTENTS as the SQLite coordinator',()=>{
  const config=toml.parse(readFileSync(new URL('events-worker/wrangler.toml',source),'utf8'));
  const bindings=config.durable_objects.bindings.filter(binding=>binding.name==='ETA_INTENTS');
  assert.deepEqual(bindings,[{name:'ETA_INTENTS',class_name:'EtaIntentCoordinator'}]);
  const migrations=config.migrations.filter(migration=>migration.new_sqlite_classes?.includes('EtaIntentCoordinator'));
  assert.deepEqual(migrations,[{tag:'eta-intents-v1',new_sqlite_classes:['EtaIntentCoordinator']}]);
});
const origin='https://local.invalid',base='appLocalSimulation',internal='/__internal/model/session/eta';
const secret=randomBytes(32).toString('hex'),service=randomBytes(32).toString('hex');
const sessionCookie=(row,exp=Math.floor(Date.now()/1000)+3600)=>{
  const payload=Buffer.from(JSON.stringify({kind:'model_session',role:'model',session_id:row.fields.session_id,model_record_id:row.fields.model_record_id,exp})).toString('base64url');
  return 'mmd_model_session_v1='+payload+'.'+createHmac('sha256',secret).update(payload).digest('hex');
};
async function fixture(history,durableObjectsPersist,protocol='immutable-v1',flags={admin:!!history,events:!!history}){
  const sessions=['public_model','private_model'].map((lane,i)=>({
    id:'recSession'+i,fields:{session_id:'session-test-'+i,'Canonical Model':['recModel'+i],model_record_id:'recModel'+i,
      model_work_lane:lane,model_session_state:'en_route',state:'en_route',member_id:'recCustomer'+i,
      model_name:'Test '+i,location_name:'Test lobby '+i,job_date:new Date().toISOString().slice(0,10)}
  }));
  const jobs=sessions.map((s,i)=>({id:'recJob'+i,fields:{session_id:s.fields.session_id,job_id:'job-test-'+i,events_json:'[]'}}));
  const models=sessions.map(s=>({id:s.fields.model_record_id,fields:{status:'active',working_name:'Test',model_work_lane:s.fields.model_work_lane}}));
  const stats={attempts:[],writes:[],sessionWrites:[],unexpected:[],lost:false,reject:null,failJobRead:false,failNextReadAfterLostWrite:false};
  const outbound=async req=>{
    const url=new URL(req.url);
    const [,version,baseId,table,id]=url.pathname.split('/').map(decodeURIComponent);
    if(url.hostname==='api.airtable.com'&&version==='v0'&&baseId===base){
      const rows=({sessions,Jobs:jobs,models})[table];
      if(req.method==='GET'){
        if(table==='Jobs'&&stats.failJobRead){
          if(stats.failJobRead==='once')stats.failJobRead=false;
          return Response.json({error:'synthetic_read_unavailable'},{status:503});
        }
        if(!rows)return Response.json({error:'not_configured'},{status:404});
        if(id){const row=rows.find(r=>r.id===id);return row?Response.json(row):Response.json({error:'not_found'},{status:404});}
        const formula=url.searchParams.get('filterByFormula')||'';
        const session=formula.match(/session-test-\d+/)?.[0],model=formula.match(/recModel\d+/)?.[0];
        const records=rows.filter(r=>(!session||r.fields.session_id===session)&&(!model||r.id===model||r.fields['Canonical Model']?.includes(model)));
        const response=Response.json({records});
        if(table==='sessions'&&stats.afterSessionRead){
          const afterSessionRead=stats.afterSessionRead;
          delete stats.afterSessionRead;
          afterSessionRead(records[0]);
        }
        return response;
      }
      if(req.method==='PATCH'&&table==='sessions'&&sessions.some(s=>s.id===id)){
        const {fields}=await req.json();
        assert.deepEqual(Object.keys(fields),['model_session_state']);
        const session=sessions.find(s=>s.id===id);
        Object.assign(session.fields,fields);
        stats.sessionWrites.push({id,fields});
        return Response.json(session);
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
        stats.afterJobWrite?.();
        if(stats.lost){
          stats.lost=false;
          if(stats.failNextReadAfterLostWrite)stats.failJobRead='once';
          return Response.json({error:'synthetic_response_lost_after_commit'},{status:504});
        }
        return Response.json(jobs.find(j=>j.id===id));
      }
    }
    stats.unexpected.push([req.method,url.hostname,table]);return Response.json({error:'external_io_blocked'},{status:503});
  };
  const flag=on=>on?{ETA_LOCAL_AUTHORITY:'prototype'}:{};
  const common={AIRTABLE_BASE_ID:base,AIRTABLE_API_KEY:'fixture-only',AIRTABLE_TABLE_SESSIONS:'sessions',AIRTABLE_TABLE_JOBS:'Jobs',
    AUTH_SERVICE_ADMIN_TO_EVENTS:service,MODEL_RECONFIRM_ENABLED:'false',ALLOWED_ORIGINS:origin};
  const worker=(role,options)=>({name:names[role],script:scripts[role],modules:true,compatibilityDate:'2026-06-20',
    compatibilityFlags:['nodejs_compat'],outboundService:outbound,...options});
  const runtime=new Miniflare({durableObjectsPersist,host:'127.0.0.1',log:new Log(LogLevel.ERROR),workers:[
    worker('admin',{bindings:{...common,...flag(flags.admin),MODEL_SESSION_SIGNING_SECRET:secret,AT_SESSIONS__MODEL_RECORD_ID:'model_record_id',AT_SESSIONS__STATE:'model_session_state',AIRTABLE_TABLE_MODELS:'models'},
      r2Buckets:['PRIVATE_MODEL_MEDIA'],serviceBindings:{EVENTS_WORKER:names.events}}),
    // A string binding must never grant entry to the coordinated write path.
    worker('events',{...(history?{serviceBindings:{LOCAL_ETA_HISTORY:history}}:{}),bindings:{...common,...flag(flags.events),LOCAL_HISTORY_PROTOCOL:protocol,ETA_COORDINATED:'true'},durableObjects:{ETA_INTENTS:{className:'EtaIntentCoordinator',useSQLite:true}}})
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
// LOCAL ONLY: needs the Console preview embeds from a sibling folder that is not in this repository.
// CI and a fresh checkout report this test as skipped with the reason below; API-level tests do not depend on it.
const previewAssets=process.env.ETA_PREVIEW_ASSETS?new URL('file://'+process.env.ETA_PREVIEW_ASSETS.replace(/\/?$/,'/')):new URL('../tart-restored-20261121/',source);
const playwrightEntry=new URL('tools/browser/node_modules/playwright/index.mjs',source);
const browserManifest=new URL('tools/browser/package.json',source);
const browserSkip=!process.env.ETA_BROWSER_TEST?'local-only Chrome 390 px check: set ETA_BROWSER_TEST=1'
  :!existsSync(previewAssets)?'local-only Chrome 390 px check: preview embeds not found at '+previewAssets.pathname+' (set ETA_PREVIEW_ASSETS)'
  :!existsSync(browserManifest)?'local-only Chrome 390 px check: include tools/browser in the checkout (git sparse-checkout add tools/browser)'
  :!existsSync(playwrightEntry)?'local-only Chrome 390 px check: run npm ci --prefix tools/browser first':false;
test('local Chrome Console survives history correction and full browser/runtime restart',{skip:browserSkip},async()=>{
  const {chromium}=await import(playwrightEntry.href);
  const root=await mkdtemp(join(tmpdir(),'eta-console-ui-')),disk=join(root,'do');
  const read=(dir,name)=>readFileSync(new URL(name,dir),'utf8');
  const assets=previewAssets;
  const html=read(source,'scripts/fixtures/model-lv15/console-shell.html').replace('</body>',()=>
    ['model-console-decline-options','model-console-atelier-v3','model-console-lv15-skin'].map(n=>read(assets,n+'.embed.html')).join('\n')+'</body>');
  const rows=[],pending=[],methods=[],old=[],profiles=[];
  const sink=async req=>{
    methods.push(req.method);
    const [,sid,key]=new URL(req.url).pathname.slice(1).split('/');
    if(req.method==='GET')return Response.json({records:rows.filter(r=>r.fields.session_id===sid&&r.fields.intent_key===key)});
    assert.equal(req.method,'PATCH');const row=await req.json();
    if(JSON.parse(row.fields.event_json).eta_minutes===15){pending.push(row);return new Response(null,{status:504});}
    rows.push(row);return Response.json({records:[row]});
  };
  let f,ctx;
  const revealEta=async p=>{
    const form=p.locator('[data-travel-eta]');
    await form.waitFor({state:'attached'});
    for(const d of await form.locator('xpath=ancestor::details').all())
      if(!await d.evaluate(el=>el.open))await d.locator(':scope>summary').click();
    return form;
  };
  const enter=async(i,first)=>{
    const s=f.sessions[i],sid=s.fields.session_id;
    ctx=await chromium.launchPersistentContext(profiles[i],{channel:process.env.MMD_BROWSER_CHANNEL||'chrome',headless:true,viewport:{width:390,height:844},serviceWorkers:'block'});
    if(first)await ctx.addCookies([{name:'mmd_model_session_v1',value:sessionCookie(s).split('=')[1],url:origin,httpOnly:true,expires:Math.floor(Date.now()/1000)+3600}]);
    const p=ctx.pages()[0];p.setDefaultTimeout(6500);
    await ctx.route('**/*',async route=>{
      const req=route.request(),u=new URL(req.url());
      if(u.origin!==origin)return route.abort();
      if(u.pathname==='/sigil/model/console')return route.fulfill({contentType:'text/html; charset=utf-8',body:html});
      if(!u.pathname.startsWith('/v1/model/'))return route.abort();
      const resp=await f.runtime.dispatchFetch(req.url(),{method:req.method(),headers:await req.allHeaders(),body:req.postData()??undefined});
      return route.fulfill({status:resp.status,contentType:'application/json',body:await resp.text()});
    });
    await p.goto(origin+'/sigil/model/console?session_id='+sid);
    return {p,form:await revealEta(p)};
  };
  const replay=(p,body,n)=>p.evaluate(async({body,n})=>Promise.all(Array.from({length:n},async()=>{
    const r=await fetch('/v1/model/session/action',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    return r.status;
  })),{body,n});
  try{
    f=await fixture(sink,disk,'observe-v1');
    for(const i of [0,1]){
      profiles[i]=join(root,'profile-'+i);
      const {p,form}=await enter(i,true);
      for(const value of [15,29]){
        await form.locator('input').fill(String(value));
        const result=p.waitForResponse(r=>r.url()===origin+'/v1/model/session/action'&&r.request().postDataJSON()?.action==='send_eta');
        await form.locator('button').click();
        const response=await result;assert.equal(response.status(),200,await response.text());
        if(value===15)old[i]=response.request().postDataJSON();
        await p.getByText(new RegExp(value+'\\s*นาที')).first().waitFor();
      }
      rows.push(pending.shift());const before=methods.length;
      assert.deepEqual(await replay(p,old[i],1),[200]);assert.deepEqual(methods.slice(before),['GET']);
      await ctx.close();ctx=null;
    }
    await f.runtime.dispose();f=null;f=await fixture(sink,disk,'observe-v1');
    for(const i of [0,1]){
      const before=methods.length,{p}=await enter(i,false);
      await p.getByText(/29\s*นาที/).first().waitFor();
      assert.deepEqual(await replay(p,old[i],8),Array(8).fill(200));
      await p.reload();await revealEta(p);await p.getByText(/29\s*นาที/).first().waitFor();
      assert.equal(methods.length,before);
      assert.deepEqual(rows.filter(r=>r.fields.session_id===old[i].session_id).map(r=>JSON.parse(r.fields.event_json).eta_minutes),[29,15]);
      await ctx.close();ctx=null;
    }
  }finally{await ctx?.close();await f?.runtime.dispose();await rm(root,{recursive:true,force:true});}
});
test('local authority keeps newest Console ETA when old history PATCH commits late',async()=>{
  const attempts=[],rows=[],late=[];
  const f=await fixture(async req=>{
    if(req.method==='GET'){
      const [,sid,key]=new URL(req.url).pathname.slice(1).split('/');
      const found=rows.find(r=>r.fields.session_id===sid && r.fields.intent_key===key);
      return found?Response.json(found):new Response(null,{status:404});
    }
    assert.equal(req.method,'PUT');assert.equal(req.headers.get('if-none-match'),'*');
    const row=await req.json();
    attempts.push(row);
    if(JSON.parse(row.fields.event_json).eta_minutes===15){
      late.push(()=>rows.push(row));
      return new Response(null,{status:504});
    }
    rows.push(row);return Response.json(row,{status:201});
  });
  try{
    for(const s of f.sessions){
      const cookie=sessionCookie(s),post=b=>f.action(cookie,b),old=make(s);
      const first=check(await post(old),200).eta;
      const next={...old,eta_minutes:29,intent_key:'local-authority-new-02',expected_eta_updated_at:first.updated_at};
      const receipts=(await eight(()=>post(next))).map(r=>check(r,200).eta.updated_at);
      assert.equal(new Set(receipts).size,1);
      const read=async()=>check(await f.get(cookie,'/v1/model/session/travel?session_id='+s.fields.session_id),200).eta;
      assert.equal((await read()).updated_at,receipts[0]);
      late.shift()();
      // Apply the snapshot a legacy Jobs PATCH could have captured before the second intent.
      const stale=JSON.parse(rows.at(-1).fields.event_json);
      Object.assign(f.jobs.find(j=>j.fields.session_id===s.fields.session_id).fields,
        {events_json:JSON.stringify([stale]),last_update_at:stale.ts});
      for(const r of await eight(()=>post(old)))assert.equal(check(r,200).eta.updated_at,first.updated_at);
      const eta=await read();assert.equal(eta.updated_at,receipts[0]);assert.equal(eta.arrival_at,new Date(Date.parse(receipts[0])+29*60000).toISOString());
      const mine=rows.filter(r=>r.fields.session_id===s.fields.session_id);
      assert.deepEqual(mine.map(r=>JSON.parse(r.fields.event_json).eta_minutes),[29,15]);
      assert.equal(new Set(mine.map(r=>r.fields.intent_key)).size,2);
    }
    assert.equal(attempts.length,4);assert.equal(f.stats.attempts.length,0);assert.deepEqual(f.stats.unexpected,[]);
  }finally{await f.runtime.dispose();}
});
for(const mode of ['without restart','after disk restart','after history correction'])test('non-deduplicating history: eight retries only read '+mode,async t=>{
  const restart=mode!=='without restart',corrected=mode==='after history correction';
  const rows=[],calls=[],pending=new Map(),receipts=[];
  let readsUntilCommit=0,readFault=null;
  const adapter=async req=>{
    const [,sid,key]=new URL(req.url).pathname.slice(1).split('/');
    calls.push([req.method,sid,key]);
    if(req.method==='GET'){
      if(readFault){
        const row=pending.get(sid);
        assert.equal(row.fields.intent_key,key);
        if(readFault==='unavailable')return new Response(null,{status:503});
        if(readFault==='duplicates')return Response.json({records:[{...row,id:'recA'},{...row,id:'recB'}]});
        assert.equal(readFault,'mismatch');
        const event={...JSON.parse(row.fields.event_json),eta_minutes:17};
        return Response.json({records:[{fields:{...row.fields,event_json:JSON.stringify(event)}}]});
      }
      if(readsUntilCommit && --readsUntilCommit===0){
        assert.ok(pending.has(sid));rows.push(pending.get(sid));pending.delete(sid);
      }
      return Response.json({records:rows.filter(r=>r.fields.session_id===sid && r.fields.intent_key===key)});
    }
    assert.equal(req.method,'PATCH');
    const row=await req.json();
    assert.equal(row.fields.session_id,sid);assert.equal(row.fields.intent_key,key);
    if(JSON.parse(row.fields.event_json).eta_minutes===15){
      pending.set(sid,row);
      return new Response(null,{status:504});
    }
    rows.push(row);return Response.json({records:[row]});
  };
  const disk=restart?await mkdtemp(join(tmpdir(),'eta-observe-restart-')):undefined;
  let f;
  try{
    f=await fixture(adapter,disk,'observe-v1');
    for(const s of f.sessions){
      const cookie=sessionCookie(s),sid=s.fields.session_id,old=make(s),post=b=>f.action(cookie,b);
      const first=check(await post(old),200).eta;
      const latest=check(await post({...old,intent_key:'local-observe-new-02',eta_minutes:29,expected_eta_updated_at:first.updated_at}),200).eta;
      receipts.push({first,latest});
    }
    assert.equal(pending.size,2);assert.equal(rows.length,2);
    if(restart){
      await f.runtime.dispose();f=null;
      f=await fixture(adapter,disk,'observe-v1');
    }
    for(const [i,s] of f.sessions.entries()){
      const {first,latest}=receipts[i];
      const cookie=sessionCookie(s),sid=s.fields.session_id,old=make(s),post=b=>f.action(cookie,b);
      const minutes=()=>rows.filter(r=>r.fields.session_id===sid).map(r=>JSON.parse(r.fields.event_json).eta_minutes);
      const verify=async()=>{
        const {eta}=check(await f.get(cookie,'/v1/model/session/travel?session_id='+sid),200);
        assert.equal(eta.updated_at,latest.updated_at);
        assert.equal(eta.arrival_at,new Date(Date.parse(latest.updated_at)+29*60000).toISOString());
      };
      await verify();assert.deepEqual(minutes(),[29]);
      if(restart)for(const fault of ['unavailable','duplicates','mismatch']){
        await t.test(s.fields.model_work_lane+': '+fault,async()=>{
          readFault=fault;
          try{
            const before=calls.length;
            for(const r of await eight(()=>post(old)))assert.equal(check(r,200).eta.updated_at,first.updated_at);
            assert.deepEqual(calls.slice(before),Array.from({length:8},()=>['GET',sid,old.intent_key]));
            // A further replay must still consult history: no accepted marker was cached by the eighth retry.
            assert.equal(check(await post(old),200).eta.updated_at,first.updated_at);
            assert.deepEqual(calls.slice(before+8),[['GET',sid,old.intent_key]]);
            await verify();
          }finally{readFault=null;}
        });
      }
      const start=calls.length;
      if(corrected){
        rows.push(pending.get(sid));pending.delete(sid);
        assert.equal(rows.filter(r=>r.fields.session_id===sid && r.fields.intent_key===old.intent_key).length,1);
        for(const r of await eight(()=>post(old)))assert.equal(check(r,200).eta.updated_at,first.updated_at);
        assert.deepEqual(calls.slice(start),[['GET',sid,old.intent_key]]);
        assert.deepEqual(minutes(),[29,15]);await verify();
        continue;
      }
      for(const r of await eight(()=>post(old)))assert.equal(check(r,200).eta.updated_at,first.updated_at);
      assert.deepEqual(calls.slice(start),Array.from({length:8},()=>['GET',sid,old.intent_key]));
      assert.deepEqual(minutes(),[29]);await verify();
      readsUntilCommit=3;
      for(const r of await eight(()=>post(old)))assert.equal(check(r,200).eta.updated_at,first.updated_at);
      assert.deepEqual(calls.slice(start+8),Array.from({length:3},()=>['GET',sid,old.intent_key]));
      await verify();
      assert.deepEqual(minutes(),[29,15]);
    }
    if(corrected){
      await f.runtime.dispose();f=null;
      f=await fixture(adapter,disk,'observe-v1');
      const before=calls.length;
      for(const [i,s] of f.sessions.entries()){
        const cookie=sessionCookie(s),{first,latest}=receipts[i];
        for(const r of await eight(()=>f.action(cookie,make(s))))assert.equal(check(r,200).eta.updated_at,first.updated_at);
        const {eta}=check(await f.get(cookie,'/v1/model/session/travel?session_id='+s.fields.session_id),200);
        assert.equal(eta.updated_at,latest.updated_at);
        assert.equal(eta.arrival_at,new Date(Date.parse(latest.updated_at)+29*60000).toISOString());
      }
      assert.equal(calls.length,before);
    }
    assert.equal(calls.filter(([method])=>method==='PATCH').length,4);
    assert.equal(pending.size,0);assert.equal(rows.length,4);
    assert.equal(f.stats.attempts.length,0);assert.deepEqual(f.stats.unexpected,[]);
  }finally{try{if(f)await f.runtime.dispose();}finally{if(disk)await rm(disk,{recursive:true,force:true});}}
});
test('disk restart recovers each missing event once under eight retries without regressing Console',async()=>{
  const root=await mkdtemp(join(tmpdir(),'eta-restart-')),history=join(root,'rows');
  await mkdir(history);
  const attempts=[],writes=[],receipts=[];
  const adapter=(drop,unreadable=false)=>async req=>{
    const [,sid,key]=new URL(req.url).pathname.slice(1).split('/');
    const path=join(history,encodeURIComponent(sid+'_'+key));
    if(req.method==='GET'){
      if(unreadable)return new Response(null,{status:503});
      try{return Response.json(JSON.parse(await readFile(path,'utf8')));}
      catch(e){if(e.code!=='ENOENT')throw e;return new Response(null,{status:404});}
    }
    assert.equal(req.method,'PUT');assert.equal(req.headers.get('if-none-match'),'*');
    const row=await req.json();assert.equal(row.fields.session_id,sid);assert.equal(row.fields.intent_key,key);
    attempts.push(sid+':'+key);
    if(drop && JSON.parse(row.fields.event_json).eta_minutes===15)return new Response(null,{status:504});
    try{await writeFile(path,JSON.stringify(row),{flag:'wx'});}
    catch(e){if(e.code!=='EEXIST')throw e;return new Response(null,{status:412});}
    writes.push(sid+':'+key);
    // The first recovery really wrote, but the receipt never came back.
    if(!drop)return new Response(null,{status:504});
    return Response.json(row,{status:201});
  };
  let f;
  try{
    const disk=join(root,'coordinator');
    f=await fixture(adapter(true),disk);
    for(const s of f.sessions){
      const post=b=>f.action(sessionCookie(s),b),old=make(s);
      const first=check(await post(old),200).eta;
      const newest=check(await post({...old,intent_key:'local-restart-new-002',eta_minutes:29,expected_eta_updated_at:first.updated_at}),200).eta;
      receipts.push({first,newest});
    }
    assert.equal((await readdir(history)).length,2);assert.equal(attempts.length,4);
    await f.runtime.dispose();f=null;
    let blocked=true;
    f=await fixture(req=>adapter(false,blocked)(req),disk);
    for(const [i,s] of f.sessions.entries()){
      const {first,newest}=receipts[i],old=make(s),cookie=sessionCookie(s);
      const read=async()=>check(await f.get(cookie,'/v1/model/session/travel?session_id='+s.fields.session_id),200).eta;
      const verify=async()=>{const eta=await read();assert.equal(eta.updated_at,newest.updated_at);
        assert.equal(eta.arrival_at,new Date(Date.parse(newest.updated_at)+29*60000).toISOString());};
      await verify();
      blocked=true;const before=attempts.length;
      check(await f.action(cookie,old),200);assert.equal(attempts.length,before);
      blocked=false;
      for(const r of await eight(()=>f.action(cookie,old)))assert.equal(check(r,200).eta.updated_at,first.updated_at);
      await verify();assert.equal(attempts.length,before+1);
      const row=JSON.parse(await readFile(join(history,s.fields.session_id+'_'+old.intent_key),'utf8'));
      assert.equal(JSON.parse(row.fields.event_json).ts,first.updated_at);
    }
    assert.equal((await readdir(history)).length,4);assert.equal(writes.length,4);
    assert.equal(new Set(writes).size,4);assert.equal(attempts.length,6);
    assert.equal(f.stats.attempts.length,0);assert.deepEqual(f.stats.unexpected,[]);
  }finally{if(f)await f.runtime.dispose();await rm(root,{recursive:true,force:true});}
});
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
      f.stats.lost=true;
      const firstRecovery=check(await post(next),200).eta;
      assert.equal(firstRecovery.eta_minutes,27);
      assert.equal(count(),2);
      const recovered=(await eight(()=>post(next))).map(r=>check(r,200).eta);
      assert.ok(recovered.every(eta=>eta.updated_at===firstRecovery.updated_at));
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

for(const [laneIndex,from,lost] of [[0,'nearby',true],[0,'nearby',false],[1,'arrived',true],[1,'arrived',false],[1,'en_route',true]]) {
  test(`wrong-location report from ${from} with ${lost?'lost':'successful'} Jobs response never patches Sessions`,async()=>{
    const f=await fixture();
    try{
      const session=f.sessions[laneIndex],job=f.jobs[laneIndex],cookie=sessionCookie(session);
      const setState=value=>{session.fields.state=session.fields.model_session_state=value;};
      setState(from);
      const travel=check(await f.get(cookie,'/v1/model/session/travel?session_id='+session.fields.session_id),200);
      const body={action:'report_wrong_location',session_id:session.fields.session_id,context_binding:travel.context_binding,
        expected_eta_updated_at:travel.eta.updated_at??null,report:{report_id:'location-readback-test-01',
          current_place:'Other fixture lobby',eta_minutes:31,transport_mode:'grab_taxi'}};
      let lastReadState;
      f.stats.lost=lost;
      if(from==='nearby')f.stats.afterJobWrite=()=>{
        f.stats.afterSessionRead=snapshot=>{
          // Response.json has already serialized the last GET as nearby.
          lastReadState=snapshot.fields.model_session_state;
          setState('arrived');
        };
      };
      const response=await f.action(cookie,body);
      const replay=await f.action(cookie,body);
      if(from==='en_route'){
        assert.equal(check(response,200).eta.idempotent,true);
        assert.equal(check(replay,200).eta.idempotent,true);
        assert.equal(session.fields.model_session_state,'en_route');
      }else{
        assert.equal(check(response,409).error,'location_report_state_review_required');
        assert.equal(check(replay,409).error,'location_report_state_review_required');
        if(from==='nearby')assert.equal(lastReadState,'nearby');
        assert.equal(session.fields.model_session_state,'arrived');
      }
      assert.deepEqual(f.stats.sessionWrites,[]);
      assert.deepEqual(f.stats.attempts,[job.id]);
      assert.deepEqual(f.stats.writes,[job.id]);
      assert.deepEqual(JSON.parse(job.fields.events_json).map(event=>event.location_issue?.report_id),[body.report.report_id]);
      assert.deepEqual(f.stats.unexpected,[]);
    }finally{await f.runtime.dispose();}
  });
}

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

test('a new ETA reconciles a committed pending intent after the first readback fails',async()=>{
  const f=await fixture();
  try{
    const s=f.sessions[1],job=f.jobs[1],post=b=>f.action(sessionCookie(s),b),before=make(s);
    f.stats.lost=true;
    f.stats.failNextReadAfterLostWrite=true;
    check(await post(before),503);
    assert.equal(f.stats.failJobRead,false,'the first request tried the readback');
    assert.deepEqual(f.stats.attempts,[job.id]);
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

// Admin and Events read the same flag name in separate Workers. Any half configuration must refuse
// before a write and must not fall back to Airtable for the Console read.
for(const [name,history,flags,status,error] of [
  ['only Admin declares the prototype store',false,{admin:true,events:false},409,'eta_authority_mismatch'],
  ['only Events enables the prototype store',true,{admin:false,events:true},409,'eta_authority_mismatch'],
  ['Events has the flag but no test history binding',false,{admin:true,events:true},503,'eta_authority_misconfigured'],
  ['Events has the test history binding but no flag',true,{admin:true,events:false},503,'eta_authority_misconfigured'],
])test('half ETA authority configuration refuses before any write: '+name,async()=>{
  const sink=[];
  const f=await fixture(history?async req=>{sink.push(req.method);return new Response(null,{status:500});}:null,undefined,'immutable-v1',flags);
  try{
    for(const s of f.sessions){
      const cookie=sessionCookie(s),job=f.jobs.find(j=>j.fields.session_id===s.fields.session_id);
      const before=job.fields.events_json;
      const r=await f.action(cookie,make(s,'half-config-intent-'+s.id.slice(-1).padStart(4,'0')));
      assert.equal(r.status,status,JSON.stringify(r));assert.equal(r.body.error,error);
      const travel=check(await f.get(cookie,'/v1/model/session/travel?session_id='+s.fields.session_id),200);
      if(flags.admin)assert.equal(travel.eta.status,'unavailable');
      assert.equal(job.fields.events_json,before);
    }
    assert.deepEqual(f.stats.attempts,[]);assert.deepEqual(f.stats.writes,[]);
    assert.deepEqual(sink,[]);assert.deepEqual(f.stats.unexpected,[]);
  }finally{await f.runtime.dispose();}
});
