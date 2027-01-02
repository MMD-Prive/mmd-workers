import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {fixture as profileFixture, IDS as profileIds, key as profileKey} from '../../mms-worker/test/helpers/therapist-profile-fixture.mjs';
import {maybeHandleMmsServiceZones} from '../../mms-worker/src/service-zones-runtime.mjs';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { maybeHandleTherapistWorkspace, renderTherapistWorkspace, therapistClient, THERAPIST_AI_LOGO_PATH } from '../src/mms-therapist-workspace.js';
import productionWorker, { isTherapistOriginPassthroughRequest } from '../src/my-mms-customer-front-gate-entry.js';
const origin='https://www.mmdbkk.com';
const path='/male-massage/therapists';
test('native work route gates session, entitlement and backend failure before returning a work page',async()=>{
  for(const [status,body,expected] of [[401,{ok:false},302],[403,{ok:false},403],[200,{ok:true,data:{access:'locked',can_open:false}},403],[200,{ok:true,data:{access:'approved',can_open:true}},200],[200,{ok:false},503]]){
    const calls=[];
    const res=await maybeHandleTherapistWorkspace(new Request(origin+path+'/app?source=miniapp',{headers:{cookie:'test-cookie'}}),{MMS_THERAPIST_UI_SOURCE:'native',MMS_WORKER:{async fetch(req){calls.push(req);return Response.json(body,{status});}}});
    assert.equal(res.status,expected);assert.equal(new URL(calls[0].url).pathname,path+'/api/app/access');assert.equal(new URL(calls[0].url).search,'');assert.equal(calls[0].headers.get('cookie'),'test-cookie');assert.match(res.headers.get('cache-control'),/no-store/);
  }
});
test('native pages own the LIFF endpoint, login, profile and app',async()=>{
  assert.equal(await maybeHandleTherapistWorkspace(new Request(origin+path+'/app'),{}),null);
  assert.equal(await maybeHandleTherapistWorkspace(new Request(origin+'/male-massage'),{MMS_THERAPIST_UI_SOURCE:'native'}),null);
  for(const suffix of ['', 'login','me']){const res=await maybeHandleTherapistWorkspace(new Request(origin+path+(suffix?'/'+suffix:'')),{MMS_THERAPIST_UI_SOURCE:'native'});assert.equal(res.status,200);assert.match(await res.text(),/native-workspace-v1/);}
  const head=await maybeHandleTherapistWorkspace(new Request(origin+path+'/me',{method:'HEAD'}),{MMS_THERAPIST_UI_SOURCE:'native'});assert.equal(await head.text(),'');
});
test('query-bearing registered LIFF endpoint reaches native login through the configured Cloudflare route', async () => {
  const config = readFileSync(new URL('../wrangler.toml', import.meta.url), 'utf8');
  const patterns = [...config.matchAll(/pattern = "([^"]+)"/g)].map(m => m[1]);
  for (const host of ['mmdbkk.com', 'www.mmdbkk.com']) {
    for (const suffix of ['', '?liff.state=%3Finvite%3Dtest-invite', '?liff_state=%3Finvite%3Dtest-invite', '?code=test-code&state=test-state', '/?liff.state=%3Finvite%3Dtest-invite']) {
      const url = `https://${host}${path}${suffix}`;
      // Cloudflare matches the complete URL, including query strings.
      assert.ok(patterns.some(pattern => new RegExp('^https?://' + pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*') + '$').test(url)), url);
      const response = await productionWorker.fetch(new Request(url), { MMS_THERAPIST_UI_SOURCE: 'native' });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get('x-mmd-ui-source'), 'mms-native-workspace-v1');
      const html = await response.text();
      assert.ok(html.includes('data-login="true"'));
      assert.ok(html.includes('mms-therapist-invite-v1'));
    }
  }
});
test('customer AI discriminator serves customer UI on reload while the bare Therapist LIFF endpoint stays native', async () => {
  const calls = [];
  const env = {
    MMS_THERAPIST_UI_SOURCE: 'native',
    MMS_CUSTOMER_UI: { async fetch(request) {
      calls.push(request);
      return new Response('<html><body>customer-ai</body></html>', { headers: { 'content-type': 'text/html' } });
    } },
  };
  for (const host of ['mmdbkk.com', 'www.mmdbkk.com']) {
    const customerRequest = new Request(`https://${host}${path}?mms_customer_ai=true`);
    const customer = await productionWorker.fetch(customerRequest, env);
    assert.equal(customer.status, 200);
    assert.equal(customer.headers.get('x-mmd-ui-source'), 'my-mms-therapist-github-via-cloudflare');
    assert.match(await customer.text(), /customer-ai/);
    assert.equal(new URL(calls.at(-1).url).pathname, '/therapists');
    assert.equal(new URL(calls.at(-1).url).search, '?mms_customer_ai=true');

    const therapist = await productionWorker.fetch(new Request(`https://${host}${path}?liff.state=%3Finvite%3Dsafe`), env);
    assert.equal(therapist.status, 200);
    assert.equal(therapist.headers.get('x-mmd-ui-source'), 'mms-native-workspace-v1');
    assert.match(await therapist.text(), /mms-therapist-invite-v1/);
  }
});
test('callback wildcard passes unrelated public pages and prefix lookalikes directly to origin', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async request => { calls.push(request); return new Response('original public page', { status: 200, headers: { 'x-public-origin': 'unchanged' } }); };
  const env = { MMS_THERAPIST_UI_SOURCE: 'native', MMS_WORKER: { async fetch() { throw new Error('public pages must not enter Therapist APIs'); } } };
  try {
    for (const suffix of ['/public-profile?source=line', '/login-help', '-directory?view=public', '/api/public/catalog']) {
      const request = new Request(origin + path + suffix);
      assert.equal(isTherapistOriginPassthroughRequest(request), true);
      const response = await productionWorker.fetch(request, env);
      assert.equal(await response.text(), 'original public page');
      assert.equal(response.headers.get('x-public-origin'), 'unchanged');
      assert.equal(calls.at(-1), request);
    }
    for (const suffix of ['', '?liff.state=test', '/login', '/me', '/app', '/api/auth/me', '/api/app/access']) {
      assert.equal(isTherapistOriginPassthroughRequest(new Request(origin + path + suffix)), false);
    }
    assert.equal(isTherapistOriginPassthroughRequest(new Request(origin + '/member/kenji')), false);
  } finally { globalThis.fetch = originalFetch; }
});
test('customer root wildcard passes marketing pages and lookalikes directly to origin', async (t) => {
  const requests=[];
  t.mock.method(globalThis,'fetch',async request=>{requests.push(request);return new Response('original public page');});
  for(const suffix of ['/home?from=line','/how-to-use','/my-mms','-other']){
    const request=new Request(origin+'/male-massage'+suffix);
    const response=await productionWorker.fetch(request,{});
    assert.equal(await response.text(),'original public page');
    assert.equal(requests.at(-1),request);
  }
});
test('customer wildcard preserves the existing Therapist auth and app API authority', async (t) => {
  t.mock.method(globalThis, 'fetch', async () => { throw new Error('Therapist APIs must not reach the public origin'); });
  const calls = [];
  const env = { MMS_WORKER: { async fetch(request) {
    calls.push(request);
    return Response.json({ ok: false, error: { code: 'THERAPIST_SESSION_REQUIRED' } }, { status: 401 });
  } } };
  for (const suffix of ['/api/auth/me', '/api/app/access']) {
    const request = new Request(origin + path + suffix, { headers: { origin, cookie: 'test-cookie' } });
    const response = await productionWorker.fetch(request, env);
    assert.equal(response.status, 401);
    assert.equal(response.headers.get('x-mmd-upstream-service'), 'mms-worker');
    assert.equal(new URL(calls.at(-1).url).pathname, path + suffix);
    assert.equal(calls.at(-1).headers.get('cookie'), 'test-cookie');
  }
});
test('rendered client parses without interpolating backend data',()=>{
  for(const login of [false,true]){const html=renderTherapistWorkspace(login);for(const [,script] of html.matchAll(/<script>([\s\S]*?)<\/script>/g))new vm.Script(script);assert.equal(html.includes('innerHTML'),false);}
});
test('mobile login keeps MMS branding, access guidance, and functional LINE controls',async()=>{
  const response=await maybeHandleTherapistWorkspace(new Request(origin+path+'/login'),{MMS_THERAPIST_UI_SOURCE:'native'});
  const html=await response.text();
  for(const marker of ['class="auth-page"','class="auth-shell"','LINE Seed Sans TH','6a8605ce469f1080c3c57ebe_mms-logo-horizontal-light.svg',THERAPIST_AI_LOGO_PATH,'alt="Male Massage AI"','Online / Offline','เลือกเขตบริการ','ดูงานใกล้คุณ','id="line-login"','id="notice"','.auth-card #notice.error{background:#271612;color:#ffe0d2','id="retry"','https://liff.line.me/2011425652-YqK1F6y8','data-login="true"'])assert.ok(html.includes(marker),marker);
  const navigation = html.match(/<nav class="mms-therapist-destinations"[^>]*>([\s\S]*?)<\/nav>/)?.[1] || "";
  assert.deepEqual([...navigation.matchAll(/<a href="([^"]+)"/g)].map(([, route]) => route), [
    "/therapists",
    "/apply/mms-therapist-benefits",
    "/apply/mms-therapist-rules",
    "/male-massage/apply/mms-fast-track",
    "/apply/mms-therapist",
    "/male-massage/therapists/login",
  ]);
  assert.match(navigation, /href="\/male-massage\/therapists\/login" aria-current="page">เข้า MY THERAPIST/);
  assert.equal(html.includes('คุยกับพี่เปอร์'),false);
  assert.match(response.headers.get('content-security-policy'),/font-src data: https:\/\/cdn\.prod\.website-files\.com/);
  const profile=await maybeHandleTherapistWorkspace(new Request(origin+path+'/me'),{MMS_THERAPIST_UI_SOURCE:'native'});
  assert.doesNotMatch(profile.headers.get('content-security-policy'),/cdn\.prod\.website-files\.com/);
  assert.equal((html.match(/id="line-login"/g)||[]).length,1);
  assert.equal((html.match(/id="notice"/g)||[]).length,1);
});
test('responsive login portraits are available through the production front gate', async () => {
  const env = {MMS_THERAPIST_UI_SOURCE:'native'};
  const login = await productionWorker.fetch(new Request(origin+path+'/login'), env);
  const html = await login.text();
  const mobile = html.match(/<source media="\(max-width: 819px\)" srcset="([^"]+)"/)?.[1];
  const desktop = html.match(/<img src="([^"]+\/login-desktop\.[^"]+)"/)?.[1];
  for (const asset of [mobile, desktop]) {
    assert.match(asset, /^\/male-massage\/therapists\/assets\/login-(mobile|desktop)\.[0-9a-f]{12}\.webp$/);
    const url = origin + asset;
    const response = await productionWorker.fetch(new Request(url), env);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('content-type'), 'image/webp');
    assert.match(response.headers.get('cache-control'), /public.*immutable/);
    const bytes = Buffer.from(await response.arrayBuffer());
    assert.equal(bytes.toString('ascii', 8, 12), 'WEBP');
    assert.ok(asset.endsWith(createHash('sha256').update(bytes).digest('hex').slice(0, 12) + '.webp'));
    const head = await productionWorker.fetch(new Request(url, {method:'HEAD'}), env);
    assert.equal(head.status, 200);
    assert.equal(await head.text(), '');
    assert.equal((await productionWorker.fetch(new Request(url, {method:'POST'}), env)).status, 405);
  }
});
test('public login logo reuses the approved image bytes without exposing the admin asset route',async()=>{
  const url=origin+THERAPIST_AI_LOGO_PATH;
  assert.equal(isTherapistOriginPassthroughRequest(new Request(url)),false);
  const response=await productionWorker.fetch(new Request(url),{MMS_THERAPIST_UI_SOURCE:'native'});
  assert.equal(response.status,200);
  assert.equal(response.headers.get('content-type'),'image/png');
  assert.match(response.headers.get('cache-control'),/public.*immutable/);
  assert.equal(createHash('sha256').update(Buffer.from(await response.arrayBuffer())).digest('hex'),'4ed6770759e92887e9c6c8eec7941ccb28fa58dd332fe44fea1e06511a9fb5b6');
  const head=await productionWorker.fetch(new Request(url,{method:'HEAD'}),{MMS_THERAPIST_UI_SOURCE:'native'});
  assert.equal(head.status,200);assert.equal(await head.text(),'');
  const post=await productionWorker.fetch(new Request(url,{method:'POST'}),{MMS_THERAPIST_UI_SOURCE:'native'});
  assert.equal(post.status,405);
});

class Element {
  constructor(tag='div'){this.tag=tag;this.children=[];this.dataset={};this.attrs={};this.hidden=false;this.disabled=false;this.value='';this.textContent='';this.listeners={};}
  append(...items){this.children.push(...items);for(const item of items)item.parent=this;}
  replaceChildren(...items){this.children=[];this.append(...items);}
  addEventListener(name,fn){this.listeners[name]=fn;}
  setAttribute(name,value){this.attrs[name]=value;}
  scrollIntoView(){}
  remove(){this.parent.children=this.parent.children.filter(x=>x!==this);}
  querySelectorAll(selector){return this.children.flatMap(c=>[...(selector==='[data-field]'&&c.dataset.field?[c]:[]),...(selector==='[data-service-zone]'&&c.dataset.serviceZone?[c]:[]),...c.querySelectorAll(selector)]);}
  querySelector(){return this.submit || null;}
  async click(){if(!this.disabled){if(this.onclick)await this.onclick();if(this.listeners.click)await this.listeners.click();}}
}
function clientHarness({access={therapist_id:'recTestTherapist',can_open:true,matching_enabled:true,verified_skills:['Sport'],availability_status:'Available',display_name:'Boss'},failure=null,profileOverride={},respond=null,responses={},graphics=null}={}) {
  const ids=['notice','entry','workspace','line-login','greeting','readiness','availability','save-availability','refresh','retry','ready-steps','offers','jobs','profile','offer-list','job-list','profile-form','display-name','intro','base-zone','coverage-zones','zone-status','visibility','courses','photos','upload','save-photos','add-course','logout','detail','zone-retry','zone-toggle','zone-editor','zone-conflict','zone-conflict-copy','zone-conflict-confirm','zone-summary','zone-search','zone-search-state','profile-state','profile-fields','profile-submit'];
  const els=Object.fromEntries(ids.map(id=>[id,new Element()]));els.workspace.hidden=true;els['profile-form'].hidden=true;
  els['profile-form'].submit=els['profile-submit']||new Element('button');
  const tabs=['offers','jobs','profile'].map(tab=>{const el=new Element('button');el.dataset.tab=tab;return el;});
  const jobId='mmsjob_'+'a'.repeat(24);let state='OFFERED';const calls=[];
  let failed=false;
  const context={document:{getElementById:id=>els[id],createElement:tag=>new Element(tag),querySelector:()=>({dataset:{login:'false'}}),querySelectorAll:selector=>selector==='[data-tab]'?tabs:[]},fetch:async(url,options={})=>{
    calls.push({url,options});const response=await respond?.(url,options);if(response!==undefined)return response;const override=responses[url.split('/').at(-1)];if(override)return override(url,options);let data;
    if(url.endsWith('/access'))data=access;
    else if(url.endsWith('/availability'))data={...access,availability_status:JSON.parse(options.body).availability_status};
    else if(url.endsWith('/profile'))data={therapist_id:'recTestTherapist',limits:{coverage_service_zones:45,courses:8},display_name:'Boss',intro:'',profile_visibility:'hidden',service_zone_conflicts:{unresolved_base_count:0,unresolved_coverage_count:0,base_not_in_coverage:false},service_zones:{base_service_zone_code:'BKK-PATHUMWAN',coverage_service_zone_codes:['BKK-PATHUMWAN']},courses:[],photos:[],...profileOverride};
    else if(url.endsWith('/service-zones'))data={zones:[{code:'BKK-PATHUMWAN',label_th:'ปทุมวัน',province_label_th:'กรุงเทพฯ'},{code:'BKK-SILOM',label_th:'สีลม',province_label_th:'กรุงเทพฯ'}]};
    else if(url.endsWith('/offers'))data=[{jobId,state,serviceLabel:'Sport',expiresAt:new Date(Date.now()+60000).toISOString()}];
    else if(url.endsWith('/jobs'))data=state==='OFFERED'?[]:[{jobId,state,serviceLabel:'Sport'}];
    else if(/\/(accept|start|complete)$/.test(url)){
      if(failure&&!failed){failed=true;return Response.json({ok:false,error:{code:failure}},{status:409});}
      state=url.endsWith('/accept')?'ACCEPTED':url.endsWith('/start')?'IN_PROGRESS':'COMPLETED';data={state};
    }else if(url.endsWith(jobId))data={jobId,state,serviceLabel:'Sport',payoutLabel:'1,610 บาท',expiresAt:new Date(Date.now()+60000).toISOString(),disclosure:{locationUnlocked:false}};
    else throw new Error('unmocked '+url);
    return Response.json({ok:true,data});
  },Response,URLSearchParams,Date,Map,Set,Array,Object,Number,String,JSON,setTimeout,clearTimeout,AbortController,crypto:globalThis.crypto,location:{assign(){},replace(){},pathname:path+'/app',href:origin+path+'/app',hash:''},history:{replaceState(){}},window:{confirm:()=>true,MmsGraphics:graphics}};
  const pendingRequests=new Set(),originalClientFetch=context.fetch;
  context.fetch=(...args)=>{const promise=originalClientFetch(...args);pendingRequests.add(promise);return promise.finally(()=>pendingRequests.delete(promise));};
  async function idle(){do{await Promise.allSettled([...pendingRequests]);await settle();}while(pendingRequests.size);}
  vm.runInNewContext('('+therapistClient.toString()+')()',context);
  return {els,tabs,calls,jobId,idle,access,get state(){return state;}};
}
const settle=()=>new Promise(resolve=>setImmediate(resolve));
function findButton(panel,label){return panel.children.find(el=>el.tag==='button'&&el.textContent===label);}
test('client completes offer → accept → start → complete using exact job and existing APIs',async()=>{
  const h=clientHarness();await settle();assert.equal(h.els.workspace.hidden,false);
  await findButton(h.els['offer-list'].children[0],'ดูรายละเอียด').click();
  await findButton(h.els.detail,'รับงานนี้').click();assert.equal(h.state,'ACCEPTED');
  await h.tabs[1].click();await findButton(h.els['job-list'].children[0],'ดูรายละเอียด').click();
  await findButton(h.els.detail,'เริ่มให้บริการ').click();assert.equal(h.state,'IN_PROGRESS');
  await findButton(h.els['job-list'].children[0],'ดูรายละเอียด').click();
  await findButton(h.els.detail,'ยืนยันจบงาน').click();assert.equal(h.state,'COMPLETED');
  assert.equal(h.calls.filter(c=>c.options.method==='POST').length,3);
  for(const call of h.calls.filter(c=>c.options.method==='POST'))assert.ok(JSON.parse(call.options.body).requestKey);
});
test('failed job action stays unsuccessful and retry reuses its idempotency key',async()=>{
  const h=clientHarness({failure:'INVALID_JOB_TRANSITION'});await settle();await findButton(h.els['offer-list'].children[0],'ดูรายละเอียด').click();
  const accept=findButton(h.els.detail,'รับงานนี้');await accept.click();assert.equal(h.state,'OFFERED');assert.equal(h.els.notice.className,'error');
  await accept.click();const calls=h.calls.filter(c=>c.url.endsWith('/accept'));assert.equal(calls[0].options.body,calls[1].options.body);
});
test('locked app shows approval reason without reading jobs',async()=>{
  const h=clientHarness({access:{can_open:false,access:'locked'}});await settle();assert.match(h.els.readiness.textContent,/รอพี่เปอร์อนุมัติ/);assert.equal(h.els['save-availability'].disabled,true);assert.equal(h.calls.some(c=>c.url.endsWith('/offers')),false);
});
test('availability self-service sends only the availability field',async()=>{
  const h=clientHarness();await settle();assert.equal(h.els['save-availability'].textContent,'พักรับงาน');await h.els['save-availability'].click();const call=h.calls.find(c=>c.url.endsWith('/availability'));assert.deepEqual(JSON.parse(call.options.body),{availability_status:'Paused'});assert.match(h.els.notice.textContent,/พักรับงานแล้ว/);assert.equal(h.els['save-availability'].textContent,'เปิดรับงาน');
});
test('the home card shows one checklist, one next step and a direct way to pick areas',async()=>{
  const steps=(done)=>['approval','line','services','zones','online'].map(key=>({key,done:done.includes(key)}));
  const base={therapist_id:'recTestTherapist',can_open:true,matching_enabled:true,verified_skills:['Sport'],availability_status:'Paused',display_name:'Boss'};
  const h=clientHarness({access:{...base,steps:steps(['approval','line','services'])}});await settle();
  assert.match(h.els.readiness.textContent,/เหลือเลือกเขต/);
  const items=h.els['ready-steps'].children;assert.equal(items.length,4);assert.deepEqual(items.map(i=>i.dataset.done),['yes','yes','no','no']);
  assert.equal(items[2].dataset.next,'yes');await findButton(items[2],'เลือกเขต').click();assert.equal(h.els.profile.hidden,false);
  const waiting=clientHarness({access:{...base,matching_enabled:false,steps:steps(['line','services','zones','online'])}});await settle();
  assert.match(waiting.els.readiness.textContent,/รอพี่เปอร์อนุมัติ/);
  const ready=clientHarness({access:{...base,availability_status:'Available',steps:steps(['approval','line','services','zones','online'])}});await settle();
  assert.match(ready.els.readiness.textContent,/พร้อมรับงานแล้ว/);assert.equal(ready.els['ready-steps'].hidden,true);
});
test('profile saves service area codes through the authenticated profile API',async()=>{
  const h=clientHarness();await settle();await h.tabs[2].click();
  assert.equal(h.els['base-zone'].value,'BKK-PATHUMWAN');
  assert.match(h.els['zone-status'].textContent,/สูงสุด 45 เขต/);
  h.els['base-zone'].value='BKK-SILOM';
  const checkboxes=h.els['coverage-zones'].querySelectorAll('[data-service-zone]');
  checkboxes.find(check=>check.dataset.serviceZone==='BKK-SILOM').checked=true;
  await h.els['profile-form'].onsubmit({preventDefault(){}}); await settle();
  const call=h.calls.filter(item=>item.url.endsWith('/profile')&&item.options.method==='PUT').at(-1);
  assert.deepEqual(JSON.parse(call.options.body).base_service_zone_code,'BKK-SILOM');
  assert.deepEqual(JSON.parse(call.options.body).coverage_service_zone_codes,['BKK-PATHUMWAN','BKK-SILOM']);
  assert.match(h.els.notice.textContent,/บันทึกโปรไฟล์แล้ว/);
});


test('name-only profile save omits canonical zones and never sends matching or availability',async()=>{
  const h=clientHarness();await settle();await h.tabs[2].click();
  h.els['display-name'].value='Edited local fixture';
  await h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
  const payload=JSON.parse(h.calls.find(c=>c.url.endsWith('/profile')&&c.options.method==='PUT').options.body);
  assert.equal(payload.display_name,'Edited local fixture');
  for(const field of ['base_service_zone_code','coverage_service_zone_codes','matching_enabled','availability_status','verified_skills'])assert.equal(Object.hasOwn(payload,field),false);
});
test('profile tab navigation preserves an unsaved course draft without fetching again',async()=>{
  const h=clientHarness();await settle();await h.tabs[2].click();h.els['display-name'].value='Unsaved';
  await h.tabs[0].click();await h.tabs[2].click();assert.equal(h.els['display-name'].value,'Unsaved');
  assert.equal(h.calls.filter(c=>c.url.endsWith('/profile')).length,1);
});

for(const profileOverride of [{therapist_id:'different-owner'},{courses:[{name:'Bad',duration_minutes:0,price_thb:4500}]},{courses:null}])test('invalid or cross-account profile response is not presented as an editable empty profile '+JSON.stringify(profileOverride),async()=>{
  const h=clientHarness({profileOverride});await settle();await h.tabs[2].click();
  assert.equal(h.els['profile-form'].hidden,true);
  assert.equal(h.els.notice.className,'error');
  assert.equal(h.calls.some(c=>c.options.method==='PUT'),false);
});


for (const profileOverride of [
  {service_zones:null,service_zone_conflicts:null},
  {limits:{photos:12,courses:8}},
]) test('unknown zone snapshot or legacy limit locks only zone writes '+JSON.stringify(profileOverride),async()=>{
  const h=clientHarness({profileOverride});await settle();await h.tabs[2].click();
  assert.equal(h.els['profile-form'].hidden,false,'ordinary profile remains editable');
  assert.equal(h.els['base-zone'].dataset.ready,'false');
  assert.equal(h.els['zone-toggle'].disabled,true);
  assert.equal(h.els['zone-retry'].hidden,false);
  h.els['base-zone'].value='BKK-SILOM';
  for(const el of h.els['coverage-zones'].querySelectorAll('[data-service-zone]'))el.checked=el.dataset.serviceZone==='BKK-SILOM';
  h.els['display-name'].value='Name draft';await h.els['add-course'].click();
  const course=h.els.courses.children[0];for(const el of course.querySelectorAll('[data-field]'))el.value=({name:'Women Massage',duration_minutes:'90',price_thb:'4500'})[el.dataset.field];
  h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
  const body=JSON.parse(h.calls.find(c=>c.options.method==='PUT').options.body);
  assert.equal(body.display_name,'Name draft');assert.equal(body.courses[0].price_thb,4500);
  assert.equal(Object.hasOwn(body,'base_service_zone_code'),false);
  assert.equal(Object.hasOwn(body,'coverage_service_zone_codes'),false);
});

test('zone recovery reads saved baseline without replacing unrelated unsaved draft',async()=>{
  const profileOverride={service_zones:null,service_zone_conflicts:null};
  const h=clientHarness({profileOverride});await settle();await h.tabs[2].click();
  h.els['display-name'].value='Unsaved name';h.els.intro.value='Unsaved intro';await h.els['add-course'].click();
  for(const el of h.els.courses.children[0].querySelectorAll('[data-field]'))el.value=({name:'Aroma Therapy Oil Massage',duration_minutes:'90',price_thb:'4500'})[el.dataset.field];
  profileOverride.service_zones={base_service_zone_code:'BKK-PATHUMWAN',coverage_service_zone_codes:['BKK-PATHUMWAN']};
  profileOverride.service_zone_conflicts={unresolved_base_count:0,unresolved_coverage_count:0,base_not_in_coverage:false};
  await h.els['zone-retry'].click();
  assert.equal(h.els['base-zone'].dataset.ready,'true');assert.equal(h.els['base-zone'].value,'BKK-PATHUMWAN');
  assert.equal(h.els['display-name'].value,'Unsaved name');assert.equal(h.els.intro.value,'Unsaved intro');
  assert.equal(h.els.courses.children[0].querySelectorAll('[data-field]')[0].value,'Aroma Therapy Oil Massage');
});

test('catalog changing after profile read cannot silently discard saved zones',async()=>{
  const h=clientHarness({profileOverride:{service_zones:{base_service_zone_code:'BKK-REMOVED',coverage_service_zone_codes:['BKK-REMOVED']}}});
  await settle();await h.tabs[2].click();assert.equal(h.els['base-zone'].dataset.ready,'false');
  h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
  const body=JSON.parse(h.calls.find(c=>c.options.method==='PUT').options.body);assert.equal(Object.hasOwn(body,'coverage_service_zone_codes'),false);
});

test('known inactive links need explicit replacement confirmation; unrelated edits preserve them',async()=>{
  const h=clientHarness({profileOverride:{service_zone_conflicts:{unresolved_base_count:0,unresolved_coverage_count:1,base_not_in_coverage:false}}});
  await settle();await h.tabs[2].click();
  h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
  assert.equal(Object.hasOwn(JSON.parse(h.calls.find(c=>c.options.method==='PUT').options.body),'coverage_service_zone_codes'),false);
  for(const el of h.els['coverage-zones'].querySelectorAll('[data-service-zone]'))el.checked=true;
  const before=h.calls.filter(c=>c.options.method==='PUT').length;
  h.els['profile-form'].onsubmit({preventDefault(){}});await settle();assert.equal(h.calls.filter(c=>c.options.method==='PUT').length,before);
  h.els['zone-conflict-confirm'].checked=true;h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
  assert.equal(h.calls.filter(c=>c.options.method==='PUT').length,before+1);
});

for(const status of [401,403])for(const malformed of [false,true])test('profile denial clears private fields and prevents stale edits '+status+' malformed='+malformed,async()=>{
  let denied=false;const h=clientHarness({respond:(url)=>denied&&url.endsWith('/profile')?(malformed?new Response('<html>Access denied</html>',{status}):Response.json({ok:false,error:{code:'THERAPIST_ACCESS_DENIED'}},{status})):undefined});
  await settle();await h.tabs[2].click();h.els.intro.value='Private draft';
  denied=true;h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
  assert.equal(h.els.workspace.hidden,true);assert.equal(h.els['profile-form'].hidden,true);assert.equal(h.els.intro.value,'');
});

for(const pendingMethod of ['GET','PUT'])test('late account A profile response cannot replace account B '+pendingMethod,async()=>{
  const access={therapist_id:'recTestTherapist',can_open:true,matching_enabled:false,verified_skills:[],availability_status:'Paused',display_name:'Fixture A'};
  let release,held=false;
  const data=(id)=>({therapist_id:id,display_name:id,intro:id,profile_visibility:'hidden',limits:{coverage_service_zones:45},courses:[],photos:[],service_zones:null});
  const h=clientHarness({access,respond:(url,options)=>{
    if(!url.endsWith('/profile'))return;
    const owner=access.therapist_id;
    if(owner==='recTestTherapist'&&(options.method||'GET')===pendingMethod&&!held){held=true;return new Promise(resolve=>{release=()=>resolve(Response.json({ok:true,data:data(owner)}));});}
    return Response.json({ok:true,data:data(owner)});
  }});
  await settle();const initial=h.tabs[2].click();await settle();
  if(pendingMethod==='PUT'){await initial;h.els.intro.value='Private A draft';h.els['profile-form'].onsubmit({preventDefault(){}});await settle();}
  access.therapist_id='fixture-b';access.display_name='Fixture B';await h.els.refresh.click();
  assert.equal(h.els['display-name'].value,'fixture-b');release();await settle();await initial;
  assert.equal(h.els['display-name'].value,'fixture-b');assert.equal(h.els.intro.value,'fixture-b');
  assert.equal(h.els.notice.textContent.includes('บันทึกโปรไฟล์แล้ว'),false);
});

test('client payload reaches real profile handler and readback with 45 zones and lost acknowledgement retry',async(t)=>{
  const f=profileFixture(t), peer=f.objects.get(profileKey(profileIds[1]));
  const access={therapist_id:profileIds[0],can_open:true,matching_enabled:false,manual_review_only:true,verified_skills:['Aroma Therapy Oil Massage'],availability_status:'Unavailable',display_name:'Local fixture'};
  const h=clientHarness({access,respond:async(url,options)=>{
    if(url.endsWith('/service-zones'))return maybeHandleMmsServiceZones(new Request(origin+url),f.env);
    if(!url.endsWith('/profile'))return;
    const {status,...body}=await f.call(options.method||'GET',options.body?JSON.parse(options.body):undefined,{strict:true,headers:options.headers});
    return Response.json(body,{status});
  }});
  await settle();await h.tabs[2].click();assert.equal(h.els['base-zone'].dataset.ready,'true');
  assert.equal(h.els['coverage-zones'].querySelectorAll('[data-service-zone]').filter(c=>c.checked).length,45);
  f.failure.catalog=true;
  // Force a fresh profile read, then recover only zones without losing course draft.
  await h.els['zone-retry'].click();assert.equal(h.els['base-zone'].dataset.ready,'false');
  h.els['display-name'].value='Local name draft';h.els.intro.value='Local intro draft';
  for(const el of h.els.courses.children[0].querySelectorAll('[data-field]'))el.value=({name:'Aroma Therapy Oil Massage',duration_minutes:'90',price_thb:'4500'})[el.dataset.field];
  f.failure.catalog=false;await h.els['zone-retry'].click();assert.equal(h.els['display-name'].value,'Local name draft');
  const changed=h.els['coverage-zones'].querySelectorAll('[data-service-zone]');
  changed.find(c=>c.dataset.serviceZone==='BKK-ZONE44').checked=false;changed.find(c=>c.dataset.serviceZone==='BKK-ZONE45').checked=true;
  f.failure.put='after';h.els['profile-form'].onsubmit({preventDefault(){}});
  await h.idle();
  assert.match(h.els.notice.textContent,/บันทึกข้อมูลได้ไม่ครบ/);assert.equal(h.els['display-name'].value,'Local name draft');
  f.failure.put=null;h.els['profile-form'].onsubmit({preventDefault(){}});
  await h.idle();
  assert.match(h.els.notice.textContent,/บันทึกโปรไฟล์แล้ว/);
  const result=await f.call();assert.equal(result.status,200);assert.equal(result.data.display_name,'Local name draft');
  assert.equal(result.data.service_zones.coverage_service_zone_codes.length,45);
  assert.ok(result.data.service_zones.coverage_service_zone_codes.includes('BKK-ZONE45'));
  assert.ok(!result.data.service_zones.coverage_service_zone_codes.includes('BKK-ZONE44'));
  assert.equal(result.data.courses[0].price_thb,4500);assert.equal(result.data.courses[0].duration_minutes,90);
  assert.equal(result.data.photos.length,1);assert.equal(f.objects.get(profileKey(profileIds[1])),peer);
  assert.equal(f.records[0].fields['Matching Enabled'],false);assert.equal(f.records[0].fields['Manual Review Only'],true);
  assert.equal(f.records[0].fields['Availability Status'],'Unavailable');
});

test('bare LIFF endpoint and callbacks use native login', async () => {
  const env={MMS_THERAPIST_UI_SOURCE:'native'};
  for(const query of ['', '?code=oauth&state=state','?liff.state=%3Finvite%3Dtest','?invite=test']) {
    const res=await maybeHandleTherapistWorkspace(new Request(origin+path+query),env);
    assert.equal(res.status,200);assert.match(await res.text(),/data-login="true"/);
  }
});
function loginHarness({url=origin+path+'/login?invite=test-invite', saved=null, loggedIn=true, token='valid-token', error=null, unavailableStorage=false, initNever=false, fastTimeout=false, initError=false, authResponse=null, networkError=false, pressVerify=true}={}) {
  const ids=['notice','entry','workspace','line-login','greeting','readiness','availability','save-availability','refresh','retry','offers','jobs','profile','offer-list','job-list','profile-form','display-name','intro','base-zone','coverage-zones','zone-status','visibility','courses','photos','upload','save-photos','add-course','logout','detail','save-profile','profile-save-status','verified-services','profile-info','profile-courses','profile-zones','profile-photos','zone-search','zone-summary','retry-zones','course-empty'];
  const els=Object.fromEntries(ids.map(id=>[id,new Element()]));
  const data=new Map(saved||[]), requests=[], redirects=[];let logouts=0;
  const parsed=new URL(url);
  const context={document:{getElementById:id=>els[id],querySelector:()=>({dataset:{login:'true'}}),querySelectorAll:()=>[]},
    fetch:async(url,options={})=>{requests.push({url,options});if(networkError==='abort')throw new DOMException('fixture abort','AbortError');if(networkError)throw new TypeError('fixture network');if(authResponse)return authResponse();if(url.endsWith('/me'))return Response.json({ok:false,error:{code:'THERAPIST_SESSION_REQUIRED'}},{status:401});return error?Response.json({ok:false,error:{code:error}},{status:401}):Response.json({ok:true,data:{therapist_id:"mmst_fixture_owner"}});},
    window:{sessionStorage:{getItem(k){if(unavailableStorage)throw Error();return data.get(k)||null;},setItem(k,v){if(unavailableStorage)throw Error();data.set(k,v);},removeItem(k){data.delete(k);}},liff:{async init(){if(initError)throw new Error('private SDK detail must not be displayed');if(initNever)await new Promise(()=>{});},isLoggedIn:()=>loggedIn,getIDToken:()=>token,logout(){logouts++;},login(o){redirects.push(o.redirectUri);}}},
    location:{href:url,hash:parsed.hash,pathname:parsed.pathname,assign(u){redirects.push(u);},replace(u){redirects.push(u);}},history:{replaceState(){}},URL,URLSearchParams,Response,Date,Map,Set,Array,Object,Number,String,JSON,AbortController,DOMException,setTimeout:fastTimeout?(fn,ms)=>ms===12000?setImmediate(fn):setTimeout(fn,ms):setTimeout,clearTimeout,crypto:globalThis.crypto};
  vm.runInNewContext('('+therapistClient.toString()+')(45)',context);
  if (pressVerify && !parsed.searchParams.has('logout') && !(parsed.searchParams.has('code') && parsed.searchParams.has('state'))) void els['line-login'].click();
  return {els,data,requests,redirects,get logouts(){return logouts;}};
}
test('query invite reaches backend and is removed only after success',async()=>{
  const h=loginHarness();await settle();
  assert.deepEqual(JSON.parse(h.requests[0].options.body),{id_token:'valid-token',invite_token:'test-invite'});
  assert.equal(h.data.has('mms-therapist-invite-v1'),false);assert.equal(h.redirects.at(-1),path+'/app');
});
test('failed LINE verification retains invite and triggers bounded fresh login',async()=>{
  const h=loginHarness({error:'LINE_ID_TOKEN_INVALID'});await settle();
  assert.equal(h.logouts,1);assert.ok(h.data.has('mms-therapist-invite-v1'));
  const redirect=new URL(h.redirects[0]);assert.equal(redirect.pathname,path+'/login');assert.equal(redirect.searchParams.get('line_recovery'),'1');assert.equal(new URLSearchParams(redirect.hash.slice(1)).get('invite'),'test-invite');
  await h.els['line-login'].click();assert.equal(h.logouts,1);assert.match(h.els.notice.textContent,/ติดต่อพี่เปอร์/);
});
test('OAuth callback resumes saved invitation without a second tap',async()=>{
  const h=loginHarness({url:origin+path+'?code=test&state=state',saved:[['mms-therapist-invite-v1',JSON.stringify({token:'saved-invite',until:Date.now()+60000})]]});
  await settle();assert.equal(JSON.parse(h.requests[0].options.body).invite_token,'saved-invite');assert.equal(h.redirects.at(-1),path+'/app');
});
test('missing ID token recovers once even when browser storage is blocked',async()=>{
  const h=loginHarness({token:null,unavailableStorage:true});await settle();assert.equal(h.requests.length,0);assert.equal(h.logouts,1);
  const h2=loginHarness({url:h.redirects[0],token:null,unavailableStorage:true});await settle();assert.equal(h2.logouts,0);assert.match(h2.els.notice.textContent,/ติดต่อพี่เปอร์/);
});
test('expired saved invitation is never used and failed access keeps current invitation',async()=>{
  const h=loginHarness({error:'THERAPIST_ACCESS_DENIED'});await settle();assert.ok(h.data.has('mms-therapist-invite-v1'));assert.equal(h.redirects.length,0);
  const expired=loginHarness({url:origin+path+'/login',saved:[['mms-therapist-invite-v1',JSON.stringify({token:'expired',until:Date.now()-1})]]});await settle();assert.equal(JSON.parse(expired.requests.at(-1).options.body).invite_token,undefined);
});
test('fresh Therapist login waits for Verify before authentication or navigation', async () => {
  for (const url of [origin + path, origin + path + '/login', origin + path + '/login?invite=test-invite']) {
    const h = loginHarness({ url, pressVerify: false });
    await settle();
    assert.deepEqual(h.requests, []);
    assert.deepEqual(h.redirects, []);
    assert.equal(h.els['line-login'].disabled, false);
    await h.els['line-login'].click();
    assert.equal(h.redirects.at(-1), path + '/app');
  }
});
test('Verify starts Telegram only after LINE and retains the invite while Telegram is pending', async () => {
  const authorizationUrl = 'https://oauth.telegram.org/auth?state=fixture-state';
  const h = loginHarness({
    pressVerify: false,
    authResponse: () => Response.json({ ok: true, data: { telegram_required: true, authorization_url: authorizationUrl } }),
  });
  await settle();
  assert.deepEqual(h.requests, []);
  assert.deepEqual(h.redirects, []);
  await h.els['line-login'].click();
  assert.deepEqual(h.requests.map(request => request.url), [path + '/api/auth/line']);
  assert.deepEqual(h.redirects, [authorizationUrl]);
  assert.ok(h.data.has('mms-therapist-invite-v1'));
  assert.match(h.els.notice.textContent, /Telegram/);
});
test('Telegram cancellation or an invalid authorization destination keeps the login page usable', async () => {
  const cancelled = loginHarness({ url: origin + path + '/login?telegram_verification=cancelled', pressVerify: false });
  await settle();
  assert.deepEqual(cancelled.requests, []);
  assert.deepEqual(cancelled.redirects, []);
  assert.match(cancelled.els.notice.textContent, /ยังยืนยัน Telegram ไม่เสร็จ/);
  const invalid = loginHarness({
    authResponse: () => Response.json({ ok: true, data: { telegram_required: true, authorization_url: 'https://other.example/auth' } }),
  });
  await settle();
  assert.deepEqual(invalid.redirects, []);
  assert.equal(invalid.els.retry.hidden, false);
});
test('Verify works from both Therapist LIFF entry paths',async()=>{
  for(const url of [origin+path,origin+path+'/login']){
    const h=loginHarness({url});await settle();assert.equal(h.redirects.at(-1),path+'/app');assert.equal(h.els['line-login'].disabled,false);
  }
});
test('stalled LIFF initialization releases the button with a useful fallback',async()=>{
  const h=loginHarness({url:origin+path,initNever:true,fastTimeout:true});await settle();await settle();
  assert.equal(h.els['line-login'].disabled,false);assert.equal(h.els.retry.hidden,false);assert.match(h.els.notice.textContent,/LINE Mini App/);assert.equal(h.redirects.length,0);
});

const webflowLogin = readFileSync(new URL('../../webflow/mms/therapist-login/therapist-login.js', import.meta.url), 'utf8');
function webflowHarness({error=null, callback=false, data={}}={}) {
  const button=new Element(), state=new Element(), values=new Map(), calls=[], redirects=[];
  const url=origin+path+'/login?invite=webflow-invite'+(callback?'&code=oauth&state=fixture':'');
  const root={dataset:{authReady:'true',liffId:'dedicated-liff',authEndpoint:path+'/api/auth/line'},querySelector:selector=>selector.includes('state-copy')?state:button};
  const window={location:{href:url,assign:target=>redirects.push(target)},history:{replaceState(){}},sessionStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v),removeItem:k=>values.delete(k)},liff:{async init(){},isLoggedIn:()=>true,getIDToken:()=> 'token',logout(){},login:options=>redirects.push(options.redirectUri)}};
  vm.runInNewContext(webflowLogin,{window,document:{getElementById:()=>root},URL,URLSearchParams,Date,JSON,String,fetch:async(url,options)=>{calls.push(JSON.parse(options.body));return error?Response.json({ok:false,error:{code:error}},{status:401}):Response.json({ok:true,data});}});
  return {button,state,values,calls,redirects};
}
test('Webflow compatibility login sends query invite and resumes callbacks',async()=>{
  const h=webflowHarness();await h.button.click();assert.equal(h.calls[0].invite_token,'webflow-invite');assert.equal(h.values.has('mms-therapist-invite-v1'),false);
  const callback=webflowHarness({callback:true});await settle();assert.equal(callback.calls[0].invite_token,'webflow-invite');
});
test('Webflow login opens Telegram only after Verify and keeps the first-link invite while pending', async () => {
  const authorizationUrl = 'https://oauth.telegram.org/auth?state=fixture';
  const h = webflowHarness({ data: { telegram_required: true, authorization_url: authorizationUrl } });
  assert.deepEqual(h.calls, []);
  assert.deepEqual(h.redirects, []);
  await h.button.click();
  assert.deepEqual(h.redirects, [authorizationUrl]);
  assert.ok(h.values.has('mms-therapist-invite-v1'));
});
test('Webflow failed LINE authentication keeps invite and bounds fresh login',async()=>{
  const h=webflowHarness({error:'LINE_ID_TOKEN_INVALID'});await h.button.click();assert.ok(h.values.has('mms-therapist-invite-v1'));assert.equal(new URLSearchParams(new URL(h.redirects[0]).hash.slice(1)).get('invite'),'webflow-invite');
  await h.button.click();assert.equal(h.redirects.length,1);assert.match(h.state.textContent,/ติดต่อพี่เปอร์/);
});


test('explicit Therapist logout clears cached LINE auth without automatically signing back in', async () => {
  const h=loginHarness({url:origin+path+'/login?logout=1', saved:[['mms-therapist-invite-v1',JSON.stringify({token:'old-invite',until:Date.now()+60000})]], loggedIn:true});
  await settle();
  assert.equal(h.logouts,1);
  assert.equal(h.requests.length,0);
  assert.equal(h.redirects.length,0);
  assert.equal(h.data.has('mms-therapist-invite-v1'),false);
  assert.equal(h.els['line-login'].disabled,false);
  assert.match(h.els.notice.textContent,/ออกจากบัญชีแล้ว/);
});


test('choosing LINE again after logout never reuses the prior access invite', async () => {
  const h=loginHarness({url:origin+path+'/login?logout=1', saved:[['mms-therapist-invite-v1',JSON.stringify({token:'old-invite',until:Date.now()+60000})]], loggedIn:false});
  await settle();
  assert.equal(h.redirects.length,0);
  await h.els['line-login'].click();
  assert.equal(h.redirects.length,1);
  assert.equal(new URL(h.redirects[0]).hash,'');
  assert.equal(h.requests.length,0);
});

test('revision conflict retains visible draft and sends its original backend revision',async()=>{
 let conflicting=false;
 const h=clientHarness({profileOverride:{profile_revision:7},respond:(url,options)=>conflicting&&url.endsWith('/profile')&&options.method==='PUT'?Response.json({ok:false,error:{code:'PROFILE_REVISION_CONFLICT'}},{status:409}):undefined});
 await settle();await h.tabs[2].click();h.els['display-name'].value='Unsaved concurrent name';h.els.intro.value='Keep draft';conflicting=true;
 h.els['profile-form'].onsubmit({preventDefault(){}});await settle();await settle();
 const put=h.calls.find(c=>c.options.method==='PUT');assert.equal(put.options.headers['X-Profile-Revision'],'7');assert.match(put.options.headers['X-Profile-Operation-Id'],/^[0-9a-f-]{36}$/);
 assert.equal(h.els['display-name'].value,'Unsaved concurrent name');assert.equal(h.els.intro.value,'Keep draft');assert.match(h.els.notice.textContent,/ข้อมูลเปลี่ยนจากอีกหน้าจอ/);assert.equal(h.els['profile-fields'].disabled,false);
});

test('unknown acknowledgement client retry preserves operation ID, body and base revision',async()=>{
 let attempts=0;
 const h=clientHarness({profileOverride:{profile_revision:4},respond:(url,options)=>{
  if(url.endsWith('/profile')&&options.method==='PUT'){attempts++;return Response.json({ok:false,error:{code:'PROFILE_SAVE_INCOMPLETE'}},{status:503});}
 }});
 await settle();await h.tabs[2].click();h.els.intro.value='Same operation';
 h.els['profile-form'].onsubmit({preventDefault(){}});await settle();await settle();
 h.els['profile-form'].onsubmit({preventDefault(){}});await settle();await settle();
 const calls=h.calls.filter(c=>c.options.method==='PUT');assert.equal(attempts,2);assert.equal(calls[0].options.headers['X-Profile-Operation-Id'],calls[1].options.headers['X-Profile-Operation-Id']);assert.equal(calls[0].options.headers['X-Profile-Revision'],'4');assert.equal(calls[0].options.body,calls[1].options.body);assert.equal(h.els.intro.value,'Same operation');
});

test('invalid durable journal preserves the draft and shows a stop-and-review message',async()=>{
 const h=clientHarness({profileOverride:{profile_revision:4},respond:(url,options)=>url.endsWith('/profile')&&options.method==='PUT'?Response.json({ok:false,error:{code:'PROFILE_JOURNAL_INVALID'}},{status:503}):undefined});
 await settle();await h.tabs[2].click();h.els.intro.value='Keep this draft';
 await h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
 assert.equal(h.els.intro.value,'Keep this draft');assert.match(h.els.notice.textContent,/ตรวจสอบก่อนบันทึกต่อ/);
 assert.equal(h.calls.filter(c=>c.options.method==='PUT').length,1);
});

// Current-main auth/progress/privacy regressions retained across renderer update.
test('saving courses without changing zones omits zone replacement fields',async()=>{
 const h=clientHarness();await settle();await h.tabs[2].click();h.els.intro.value='Fixture intro';await h.els['profile-form'].onsubmit({preventDefault(){}});await settle();
 const body=JSON.parse(h.calls.find(c=>c.url.endsWith('/profile')&&c.options.method==='PUT').options.body);
 assert.equal(Object.hasOwn(body,'coverage_service_zone_codes'),false);assert.equal(Object.hasOwn(body,'base_service_zone_code'),false);
});
test('catalog 503 keeps course editing and original zone links intact with explicit retry',async()=>{
 let fail=true;const h=clientHarness({responses:{'service-zones':()=>fail?Response.json({ok:false,error:{code:'UNAVAILABLE'}},{status:503}):Response.json({ok:true,data:{zones:[{code:'BKK-PATHUMWAN',label_th:'ปทุมวัน'}]}})}});
 await settle();await h.tabs[2].click();assert.equal(h.els['profile-fields'].disabled,false);assert.equal(h.els['base-zone'].dataset.ready,'false');assert.equal(h.els['zone-retry'].hidden,false);
 await h.els['profile-form'].onsubmit({preventDefault(){}});await settle();const body=JSON.parse(h.calls.find(c=>c.options.method==='PUT').options.body);assert.equal(Object.hasOwn(body,'coverage_service_zone_codes'),false);
 fail=false;await h.els['zone-retry'].click();assert.equal(h.els['base-zone'].dataset.ready,'true');
});
test('malformed 200 profile stays uneditable instead of becoming empty courses',async()=>{
 const h=clientHarness({responses:{profile:()=>Response.json({ok:true,data:{display_name:'Fixture'}})}});await settle();await h.tabs[2].click();assert.equal(h.els['profile-form'].hidden,true);assert.equal(h.els.notice.className,'error');assert.equal(h.calls.some(c=>c.options.method==='PUT'),false);
});
test('profile belonging to a different account clears private state',async()=>{
 const h=clientHarness({access:{therapist_id:'recTestTherapist',can_open:true,matching_enabled:false},responses:{profile:()=>Response.json({ok:true,data:{therapist_id:'fixture-B',display_name:'Private B',courses:[],photos:[]}})}});
 await settle();await h.tabs[2].click();assert.equal(h.els.workspace.hidden,true);assert.equal(h.els['display-name'].value,'');assert.equal(h.els['base-zone'].dataset.ready,'false');assert.equal(h.els['profile-form'].hidden,true);assert.equal(h.els.greeting.textContent,'');
});
test('old delayed catalog cannot repopulate profile after logout',async()=>{
 let release;const wait=new Promise(resolve=>release=resolve);
 const h=clientHarness({responses:{'service-zones':()=>wait,logout:()=>new Response(null,{status:204})}});await settle();const loading=h.tabs[2].click();await settle();await h.els.logout.click();
 release(Response.json({ok:true,data:{zones:[{code:'BKK-PATHUMWAN',label_th:'Old account zone'}]}}));await loading;await settle();
 assert.equal(h.els['coverage-zones'].children.length,0);assert.equal(h.els['base-zone'].children.length,0);assert.equal(h.els['display-name'].value,'');assert.equal(h.els.workspace.hidden,true);
});
test('uncertain save retains draft and requests readback without claiming unchanged backend',async()=>{
 const h=clientHarness({responses:{profile:(url,opt)=>opt.method==='PUT'?Response.json({ok:false,error:{code:'PROFILE_PARTIALLY_SAVED'}},{status:503}):Response.json({ok:true,data:{therapist_id:'recTestTherapist',display_name:'Fixture',courses:[],photos:[],service_zones:null}})}});
 await settle();await h.tabs[2].click();h.els.intro.value='Unsaved fixture';await h.els['profile-form'].onsubmit({preventDefault(){}});await settle();assert.equal(h.els.intro.value,'Unsaved fixture');assert.match(h.els.notice.textContent,/บางส่วน.*รีเฟรช/);assert.doesNotMatch(h.els.notice.textContent,/ข้อมูลเดิมยังอยู่|บันทึกโปรไฟล์แล้ว/);
});
test('course entry precedes the collapsed zone picker and has direct section controls',()=>{
 const html=renderTherapistWorkspace();assert.ok(html.indexOf('id="profile-courses"')<html.indexOf('id="coverage-zones"'));assert.match(html,/id="zone-editor" hidden/);assert.match(html,/data-profile-section="courses"/);assert.match(html,/id="zone-search" type="search"/);assert.match(html,/id="upload" type="file"/);
});


test('malformed profile does not advance progress to ready before schema validation',async()=>{
 let ready=0,failed=0;
 const h=clientHarness({graphics:{begin(){return 1;},received(){},ready(){ready++;},fail(){failed++;},failCurrent(){}},responses:{profile:()=>Response.json({ok:true,data:{display_name:'Incomplete fixture'}})}});
 await settle();const before=ready;await h.tabs[2].click();assert.equal(ready,before);assert.equal(failed,1);assert.equal(h.els['profile-form'].hidden,true);
});

test('LIFF init failure stays at login with safe actionable copy',async()=>{const h=loginHarness({initError:true});await settle();assert.match(h.els.notice.textContent,/Mini App/);assert.doesNotMatch(h.els.notice.textContent,/private SDK/);assert.equal(h.requests.length,0);});
test('LINE verification outage retries without logout or losing invite',async()=>{const h=loginHarness({error:'LINE_VERIFY_UNAVAILABLE'});await settle();assert.match(h.els.notice.textContent,/ระบบตรวจบัญชี LINE ยังไม่พร้อม/);assert.equal(h.logouts,0);assert.equal(h.redirects.length,0);await h.els['line-login'].click();assert.equal(h.requests.length,2);assert.ok(h.data.has('mms-therapist-invite-v1'));});
for(const [name,response] of [['html',()=>new Response('<html>unavailable</html>',{status:503})],['null',()=>Response.json(null)],['missing identity',()=>Response.json({ok:true,data:{}})]])test('malformed auth '+name+' never enters profile',async()=>{const h=loginHarness({authResponse:response});await settle();assert.match(h.els.notice.textContent,/ตอบข้อมูลไม่ครบ/);assert.equal(h.redirects.length,0);assert.ok(h.data.has('mms-therapist-invite-v1'));});
test('auth network error retains retry and invitation',async()=>{const h=loginHarness({networkError:true});await settle();assert.match(h.els.notice.textContent,/เชื่อมต่อระบบยืนยันบัญชีไม่ได้/);assert.equal(h.logouts,0);assert.ok(h.data.has('mms-therapist-invite-v1'));});

test("native AbortError uses auth timeout copy instead of numeric DOMException code",async()=>{const h=loginHarness({networkError:"abort"});await settle();assert.match(h.els.notice.textContent,/ใช้เวลานานเกินไป/);assert.equal(h.logouts,0);assert.equal(h.redirects.length,0);});

for(const data of [undefined,{zones:[]}])test('current-main invalid zone catalog never advances progress to ready '+JSON.stringify(data),async()=>{
 let ready=0,failed=0;const h=clientHarness({graphics:{begin(){return 1;},received(){},ready(){ready++;},fail(){failed++;},failCurrent(){}},responses:{'service-zones':()=>Response.json({ok:true,...(data===undefined?{}:{data})})}});
 await settle();const before=ready;await h.tabs[2].click();assert.equal(ready,before+1);assert.equal(failed,1);assert.equal(h.els['base-zone'].dataset.ready,'false');assert.equal(h.els['profile-form'].hidden,false);
});
test('job detail explains the split each job was agreed under',async()=>{
  const detail=async pricing=>{
    const h=clientHarness({respond:url=>/mmsjob_[a-z0-9]+$/.test(url)?Response.json({ok:true,data:{jobId:url.split('/').at(-1),state:'OFFERED',serviceLabel:'Aroma',payoutLabel:'x',pricing,expiresAt:new Date(Date.now()+60000).toISOString(),disclosure:{locationUnlocked:false}}}):undefined});
    await settle();await findButton(h.els['offer-list'].children[0],'ดูรายละเอียด').click();
    return h.els.detail.children.map(el=>el.textContent).join('\n');
  };
  const base={course_amount_thb:2000,travel_amount_thb:300,full_amount_thb:2300};
  const now=await detail({...base,mms_share_thb:600,therapist_share_thb:1700,split_policy:'course_70_travel_100_v2'});
  assert.match(now,/ค่าคอร์ส 70% \+ ค่าเดินทางเต็ม 100% = 1,700 บาท/);assert.match(now,/MMS 30% ของค่าคอร์ส: 600 บาท/);
  const old=await detail({...base,mms_share_thb:690,therapist_share_thb:1610});
  assert.match(old,/MMS 30%: 690 · ส่วนของคุณ 70%: 1,610 บาท/);assert.doesNotMatch(old,/100%/);
});
