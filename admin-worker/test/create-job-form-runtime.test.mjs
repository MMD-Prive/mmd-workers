import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { handleCreateJobWorkerPage } from '../src/create-job-worker-page.js';
import { validateJobServicePricing } from '../src/job-service-pricing.js';
import { run } from './fixtures/create-job-form-runtime.mjs';
const CLIENT = 'recCLIENT00000001', MODEL = 'recMODEL000000001';
const VERIFIED_SOURCE = {ok:true,status:'verified',items:[{partner_record_id:'recPARTNER0000001',partner_name:'Fixture Partner',relationship_status:'verified',source_revision:'fixture-revision'}]};
const DIRECT_SOURCE = {ok:true,status:'unknown',items:[]};
const settle = async () => { for (let i=0;i<8;i++) await new Promise(resolve=>setImmediate(resolve)); };
async function page({ create, preflight, grant, sources=DIRECT_SOURCE, models, privateBackend=false, origin='https://mmdbkk.com' }={}) {
  const calls=[], errors=[];
  let outcome;
  const html=await handleCreateJobWorkerPage(new Request('https://mmdbkk.com/internal/admin/jobs/create-job')).text();
  const dom=new JSDOM(html,{url:origin+'/internal/admin/jobs/create-job',runScripts:'dangerously',beforeParse(w){
    w.scrollTo=()=>{};
    w.addEventListener('error',e=>errors.push(e.error));
    w.fetch=async(path,opts={})=>{
      calls.push({path,body:opts.body?JSON.parse(opts.body):null});
      if(path==='/v1/admin/clients/lineage-lookup')return Response.json({records:[{client_id:CLIENT,client_name:'Client',canonical_name:'Client',line_user_id:privateBackend?'U11111111111111111111111111111111':'U-client',lineage_source:'canonical_client'}]});
      if(path.startsWith('/internal/admin/jobs/create-job/model-sources?')){
        const result=typeof sources==='function'?await sources(new URL(path,origin)):sources;
        return result instanceof Response?result.clone():Response.json(result);
      }
      if(path.startsWith('/v1/admin/models/search?'))return Response.json({items:models||[{model_id:MODEL,model_name:'Mira',model_lookup_key:privateBackend?'private/standard/Mira':'public/travel/Mira',visibility:privateBackend?'private':'public',access_folder:privateBackend?'standard':'travel',availability_state:'unknown'}]});
      if(path==='/internal/admin/jobs/create-job/preflight')return Response.json(await (preflight?.(calls.at(-1).body)||{ok:true,can_create:true,message:'Synthetic readiness passed'}));
      if(path==='/v1/admin/job/owner-grant'&&grant)return Response.json(await grant(calls.at(-1).body));
      if(path==='/v1/admin/job/create'){
        if(create)return create(calls.at(-1).body);
        outcome=await run(calls.at(-1).body,{privateJob:privateBackend});
        return Response.json(outcome.data,{status:outcome.status});
      }
      throw Error('Unexpected fetch: '+path);
    };
  }});
  const w=dom.window,d=w.document,$=id=>d.getElementById(id);
  const fill=(id,v)=>{$(id).value=v;$(id).dispatchEvent(new w.Event('input',{bubbles:true}));$(id).dispatchEvent(new w.Event('change',{bubbles:true}));};
  const click=async id=>{if(!$(id).disabled)await $(id).onclick.call($(id),new w.MouseEvent('click'));await settle();};
  async function selectInitialModel({visibility='public',query='Synthetic',index=0}={}){
    assert.equal(d.querySelector('.step:not(.hide)').dataset.step,'0');
    fill('initialVisibility',visibility);
    fill('initialModelQuery',query);await click('initialModelSearch');
    const result=d.querySelectorAll('#initialModelResults .result')[index];
    assert.ok(result,'Initial model search must return a selectable model');
    result.click();await settle();
    assert.equal($('initialModelNext').disabled,true,'A model result must not silently choose a source');
  }
  async function chooseInitialModel({sourceChoice='direct',...options}={}){
    await selectInitialModel(options);
    const choice=d.querySelector('#initialModelSources [data-source-choice="'+sourceChoice+'"]');
    assert.ok(choice,'The owner must be able to explicitly choose the job source: '+sourceChoice);
    choice.click();await settle();
    assert.equal($('initialModelNext').disabled,false);
    await click('initialModelNext');
    assert.equal(d.querySelector('.step:not(.hide)').dataset.step,'1');
  }
  async function completeNewForm({visibility='public', sourceChoice='direct', addons=[], manualDiscount, moneyLane, bundledAddons=false, amount='10000', payout='7000'}={}){
    assert.equal($('date').value,'');assert.equal($('amount').value,'');assert.equal($('modelWorkLane').value,'');
    await chooseInitialModel({visibility,sourceChoice});
    fill('cq','Synthetic');await click('cs');d.querySelector('#clients .result').click();await click('next1');
    const radio=d.querySelector('input[name="visibility"][value="'+visibility+'"]');radio.click();
    if(visibility==='public'){fill('publicFormat','event');fill('publicFolder','travel');}
    else{fill('ptype','pn');fill('folder','standard');fill('orientation','gay');}
    for (const key of addons) d.querySelector('[data-addon][value="'+key+'"]').click();
    if (addons.includes('other')) fill('otherName','บริการทดสอบ');
    await click('next2');fill('mq','Synthetic');await click('ms');d.querySelector('#models .result').click();await click('next3');
    fill('date','2026-11-20');fill('time','19:00');fill('duration',visibility==='public'?'180':'120');fill('location','Synthetic fixture location');
    if(visibility==='public'){fill('duties','Synthetic event hosting');fill('customerCount','2');}
    await click('next4');fill('modelWorkLane',moneyLane||(visibility==='private'?'private_model':'public_model'));fill('amount',amount);fill('payout',payout);if(visibility==='public')fill('curatedBalanceDue','before_start');
    if (!bundledAddons) for (const key of addons) { fill('client_'+key,'500'); fill('model_'+key,'200'); }
    if (manualDiscount) { fill('discType','manual'); fill('discManual',manualDiscount); fill('discKind','discount'); fill('discReason','Fixture discount'); }
    fill('brief','Synthetic model brief');fill('note','Synthetic internal note');await click('next5');
    assert.deepEqual(errors,[]);
    assert.equal(d.querySelector('.step:not(.hide)').dataset.step,'7');
  }
  return{dom,w,d,$,fill,click,selectInitialModel,chooseInitialModel,completeNewForm,calls,errors,get outcome(){return outcome;}};
}

function assertDirectPayloads(h){
  const requests=h.calls.filter(x=>x.path==='/internal/admin/jobs/create-job/preflight'||x.path==='/v1/admin/job/create');
  assert.ok(requests.some(x=>x.path==='/internal/admin/jobs/create-job/preflight'));
  assert.ok(requests.some(x=>x.path==='/v1/admin/job/create'));
  for(const {body} of requests){
    assert.equal(body.model.model_id,MODEL);
    assert.equal(body.model_source_choice,'direct');
    assert.equal(Object.hasOwn(body,'partner_attribution'),false,'Direct jobs must not inherit Partner attribution');
  }
}

test('new blank form searches, reviews, persists through canonical workers and displays its payment URL only',async t=>{
  const h=await page();t.after(()=>h.dom.window.close());await h.completeNewForm();assert.equal(h.$('create').disabled,false);await h.click('create');
  assertDirectPayloads(h);
  assert.equal(h.outcome.status,200,JSON.stringify(h.outcome.data));
  assert.equal(h.outcome.records.get('tblC98mKWbzmPuNzX').length,1);assert.equal(h.outcome.records.get('tblWGGJJOx5eBvBZJ').length,1);assert.equal(h.outcome.records.get('tbl0jxIjN8QYwGABX').length,1);
  assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/create').length,1);
  const url=new URL(h.d.querySelector('.payment-url').value);assert.equal(url.origin,'https://www.mmdbkk.com');assert.equal(url.pathname,'/sigil/confirm/payment-confirmation');
  const other=new URL(h.d.querySelectorAll('.payment-url')[1].value);assert.equal(other.origin,'https://miniapp.line.me');
  assert.deepEqual([...other.searchParams],[...url.searchParams]);assert.deepEqual([...url.searchParams.keys()],['t']);assert.ok(url.searchParams.get('t'));
  assert.equal(url.searchParams.get('t'),new URL(h.outcome.data.customer_payment_url).searchParams.get('t'));
  assert.equal(h.outcome.data.amount_due_thb,2000);assert.equal(h.outcome.data.confirmation_release_state,'held_until_payment_approved');
  assert.doesNotMatch(h.$('notice').textContent,/job-confirmation\?t=|job-model\?t=/);
  assert.equal(h.outcome.issuances[0].model_work_lane,'public_model');assert.equal(h.outcome.records.get('tblC98mKWbzmPuNzX')[0].fields.fldzYGziqLqTQaoaK,'public_model');assert.equal(h.outcome.issuances[0].payment_method,'');assert.equal(h.$('create').disabled,true);
});

test('Create Job forwards Public visibility and accepts exactly 4000 THB for 180 minutes', async t => {
  const h = await page();
  t.after(() => h.dom.window.close());
  await h.completeNewForm({amount:'4000', payout:'2500'});
  await h.click('create');
  assert.equal(h.outcome.status, 200);
  const [issued] = h.outcome.issuances;
  assert.equal(issued.job_visibility, 'public');
  assert.equal(issued.original_amount_thb, 4000);
  assert.equal(issued.start_time, '19:00');
  assert.equal(issued.end_time, '22:00');
  assert.equal(h.outcome.data.amount_due_thb, 800);
});

for (const [price, minutes, error] of [
  [3999, 180, 'public_service_minimum_4000'],
  [4000, 179, 'public_duration_minimum_180'],
]) test('Create Job rejects Public '+price+' THB / '+minutes+' minutes before persistence', async t => {
  const h = await page();
  t.after(() => h.dom.window.close());
  await h.completeNewForm({amount:'4000', payout:'2500'});
  // Submit the reviewed form directly to the create route, without relying on UI validation.
  const body = structuredClone(h.calls.find(c => c.path.endsWith('/preflight')).body);
  body.amount_thb = body.original_amount_thb = body.service_amount_thb = price;
  body.payment.amount_thb = body.payment.service_amount_thb = price;
  if (body.service_pricing) {
    body.service_pricing.client_base_amount_thb = body.service_pricing.client_total_amount_thb = price;
  }
  body.job_details.duration_minutes = minutes;
  body.end_time = body.job_details.end_time = minutes === 179 ? '21:59' : '22:00';
  const result = await run(body);
  assert.equal(result.status, 422, result.data.error?.code || result.data.error);
  assert.equal(result.data.error, error);
  assert.equal(result.issuances.length, 1);
  assert.equal(result.issuances[0].job_visibility, 'public');
  for (const table of ['tblC98mKWbzmPuNzX','tblWGGJJOx5eBvBZJ','tbl0jxIjN8QYwGABX']) {
    assert.equal(result.records.get(table)?.length ?? 0, 0);
  }
  assert.equal(result.kv.size, 0);
  assert.equal(result.data.customer_payment_url, undefined);
});

test('preflight failure preserves the new form and does not send create until recheck succeeds',async t=>{
  let ready=false;const h=await page({preflight:()=>({ok:true,can_create:ready,message:ready?'Ready':'Unavailable'})});t.after(()=>h.dom.window.close());await h.completeNewForm();
  assert.equal(h.$('create').disabled,true);assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/create').length,0);assert.equal(h.$('amount').value,'10000');
  ready=true;await h.click('recheck');assert.equal(h.$('create').disabled,false);assert.equal(h.$('location').value,'Synthetic fixture location');
});

test('private unknown availability requires explicit acknowledgement before submission',async t=>{
  const h=await page({preflight:()=>({ok:true,can_create:true,availability:'unknown',message:'Availability unknown'}),create:()=>Response.json({ok:true,session_id:'sess_fixture',customer_payment_url:'https://mmdbkk.com/sigil/pay?t=abc.def'})});t.after(()=>h.dom.window.close());await h.completeNewForm({visibility:'private'});
  assert.equal(h.$('create').disabled,true);h.$('availabilityAck').click();assert.equal(h.$('create').disabled,false);await h.click('create');assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/create').length,1);
});

test('uncertain backend creation locks resubmission and displays recovery identifiers',async t=>{
  const h=await page({create:async payload=>{const result=await run(payload,{failPayment:true});assert.equal(result.data.creation_outcome,'unknown');return Response.json(result.data,{status:result.status});}});t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');
  assert.equal(h.$('create').disabled,true,'An uncertain create must not be repeated');
  assert.match(h.$('notice').textContent,/Session|session/);assert.ok(h.d.querySelector('#notice a[href^="/internal/admin/jobs/all?session_id="]'));
  await h.click('recheck');assert.equal(h.$('create').disabled,true);assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/create').length,1);
});

test('successful creation cannot be re-enabled by the readiness button',async t=>{
  const h=await page();t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');await h.click('recheck');assert.equal(h.$('create').disabled,true);
});

test('in-flight create cannot be re-enabled by recheck and dispatches once',async t=>{
  let finish;const pending=new Promise(resolve=>{finish=resolve;});const h=await page({create:()=>pending});t.after(()=>h.dom.window.close());await h.completeNewForm();h.$('create').click();await settle();await h.click('recheck');assert.equal(h.$('create').disabled,true);
  finish(Response.json({ok:true,session_id:'sess_fixture',customer_payment_url:'https://mmdbkk.com/sigil/pay?t=abc.def'}));await settle();assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/create').length,1);
});

test('a transport failure after POST preserves inputs and requires existing-job review',async t=>{
  const h=await page({create:()=>{throw new TypeError('Network failure after submission');}});t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');
  assert.equal(h.$('create').disabled,true);assert.equal(h.$('recheck').disabled,true);assert.equal(h.$('amount').value,'10000');assert.equal(h.$('location').value,'Synthetic fixture location');
  assert.ok(h.d.querySelector('#notice a[href="/internal/admin/jobs/all"]'));assert.doesNotMatch(h.$('notice').textContent,/สร้างงานสำเร็จ/);
});

test('a definite validation rejection allows recheck without clearing the form',async t=>{
  let count=0;const h=await page({create:()=>{count++;return count===1?Response.json({ok:false,error:{code:'invalid_input',message:'Check input'}},{status:400}):Response.json({ok:true,session_id:'sess_fixture',customer_payment_url:'https://mmdbkk.com/sigil/pay?t=abc.def'});}});t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');
  assert.equal(h.$('create').disabled,true);assert.equal(h.$('recheck').disabled,false);assert.equal(h.$('amount').value,'10000');await h.click('recheck');assert.equal(h.$('create').disabled,false);await h.click('create');assert.match(h.$('notice').textContent,/สร้างงานสำเร็จ/);assert.equal(count,2);
});

for(const url of [undefined,'https://evil.example/sigil/pay?t=abc.def','https://mmdbkk.com/sigil/pay?t=not-signed'])test('an incomplete or untrusted payment URL never claims success: '+String(url),async t=>{
  const h=await page({create:()=>Response.json({ok:true,session_id:'sess_fixture',customer_payment_url:url})});t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');assert.equal(h.$('create').disabled,true);assert.equal(h.d.querySelector('.payment-url'),null);assert.doesNotMatch(h.$('notice').textContent,/สร้างงานสำเร็จ/);assert.match(h.$('notice').textContent,/sess_fixture/);
});

test('new private form reaches canonical membership/model gates and returns a signed deposit URL',async t=>{
  const h=await page({privateBackend:true});t.after(()=>h.dom.window.close());await h.completeNewForm({visibility:'private'});await h.click('create');
  assertDirectPayloads(h);
  assert.equal(h.outcome.issuances[0].job_visibility,'private');
  assert.equal(h.outcome.issuances[0].model_work_lane,'private_model');
  assert.equal(h.outcome.records.get('tblC98mKWbzmPuNzX')[0].fields.fldzYGziqLqTQaoaK,'private_model');
  assert.equal(h.outcome.status,200,JSON.stringify(h.outcome.data));assert.equal(h.outcome.data.amount_due_thb,3000);assert.equal(h.outcome.records.get('tblC98mKWbzmPuNzX').length,1);assert.equal(h.outcome.records.get('tblWGGJJOx5eBvBZJ').length,1);assert.equal(h.outcome.records.get('tbl0jxIjN8QYwGABX').length,1);assert.ok(h.d.querySelector('.payment-url'));
});

test('money policy is an explicit price-step choice independent of the job visibility', async t => {
  const h=await page();t.after(()=>h.dom.window.close());
  await h.completeNewForm({visibility:'public',moneyLane:'private_model'});
  assert.match(h.$('review').textContent,/Private Money · ราคาเฉพาะงาน/);
  await h.click('create');
  const payload=h.calls.find(call=>call.path==='/v1/admin/job/create').body;
  assert.equal(h.outcome.issuances[0].job_visibility,'public');
  assert.equal(payload.job_visibility,'public');
  assert.equal(payload.model_work_lane,'private_model');
  assert.equal(h.outcome.records.get('tblC98mKWbzmPuNzX')[0].fields.fldzYGziqLqTQaoaK,'private_model');
});

test('removing the explicit money policy blocks create without replacing it from Public scope', async t => {
  const h=await page();t.after(()=>h.dom.window.close());await h.completeNewForm();
  h.fill('modelWorkLane','');await h.click('recheck');
  assert.equal(h.$('create').disabled,true);
  assert.equal(h.calls.filter(call=>call.path==='/v1/admin/job/create').length,0);
  assert.match(h.$('priceNotice').textContent,/เลือกรูปแบบค่าตอบแทนโมเดล/);
  assert.equal(h.$('amount').value,'10000');
});

for(const [body,status] of [[{ok:false,error:'not_created',creation_outcome:'not_created'},503],[{ok:false,error:'unknown',creation_outcome:'unknown',session_id:'sess_fixture',payment_ref:'pay_fixture'},400],[{ok:false,error:'indeterminate',creation_outcome:'indeterminate'},500],[{ok:false,error:'backend_failure'},500]])test('resubmission follows explicit outcome, not only HTTP status: '+body.error,async t=>{
  const h=await page({create:()=>Response.json(body,{status})});t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');assert.equal(h.$('recheck').disabled,body.creation_outcome!=='not_created');
  if(body.payment_ref)assert.match(h.$('notice').textContent,/pay_fixture/);
});

test('HTTP-200 failure and malformed successful response are never presented as created',async t=>{
  for(const response of [Response.json({ok:false,error:'invalid_input'}),new Response('not JSON',{status:200})]){
    const h=await page({create:()=>response});t.after(()=>h.dom.window.close());await h.completeNewForm();await h.click('create');assert.doesNotMatch(h.$('notice').textContent,/สร้างงานสำเร็จ/);assert.equal(h.d.querySelector('.payment-url'),null);
  }
});


for (const visibility of ['public','private']) {
  test(visibility + ' supports GG and PK as agreed add-ons', async t => {
    let payload;
    const h = await page({create: async body => {
      payload = body;
      return Response.json({ok:true, session_id:'fixture'});
    }});
    t.after(() => h.dom.window.close());
    await h.completeNewForm({visibility, addons:['gg','pk']});
    assert.match(h.$('review').textContent, /ยอดจ่ายโมเดลรวม.*7,400/);
    await h.click('create');
    assert.deepEqual(payload.work.service_options, ['gg','pk']);
    const quote = validateJobServicePricing(payload);
    assert.equal(quote.client_total_amount_thb, 11000);
    assert.equal(quote.model_total_payout_thb, 7400);
  });
}

test('private add-ons left without a rate are saved as bundled at zero and the form moves on', async t => {
  let payload;
  const h = await page({create: body => { payload = body; return Response.json({ok:true, session_id:'fixture'}); }});
  t.after(() => h.dom.window.close());
  await h.completeNewForm({visibility:'private', addons:['live','gg','burn'], bundledAddons:true});
  await h.click('create');
  assert.deepEqual([...payload.work.service_options].sort(), ['burn','gg','live']);
  const quote = validateJobServicePricing(payload);
  assert.deepEqual(quote.addons.map(a => [a.option, a.client_amount_thb, a.model_payout_thb]).sort(), [['burn',0,0],['gg',0,0],['live',0,0]]);
  assert.equal(quote.client_total_amount_thb, 10000);
  assert.equal(quote.model_total_payout_thb, 7000);
});

test('private Other retains the agreed name and rates and is rejected on public jobs', async t => {
  let payload;
  const h = await page({create: body => { payload = body; return Response.json({ok:true, session_id:'fixture'}); }});
  t.after(() => h.dom.window.close());
  await h.completeNewForm({visibility:'private', addons:['other']});
  assert.match(h.$('review').textContent, /บริการทดสอบ/);
  await h.click('create');
  const quote = validateJobServicePricing(payload);
  assert.deepEqual(quote.addons[0], {option:'other', label:'บริการทดสอบ', client_amount_thb:500, model_payout_thb:200});
  payload.work.job_visibility = payload.job_visibility = 'public';
  assert.throws(() => validateJobServicePricing(payload));
});


test('manual discount stays exact and completed staging fixture exposes no customer link', async t => {
  const origin='https://mmd-admin-console-3143-staging.malemodel-bkk.workers.dev';
  let payload;
  const h=await page({origin,create:body=>{
    payload=body;
    return Response.json({fixture:true,ok:true,session_id:'sess_fixture',payment_ref:'pay_fixture',
      customer_payment_url:origin+'/qa/create-job/evidence'});
  }});
  t.after(()=>h.dom.window.close());
  await h.completeNewForm({visibility:'private',manualDiscount:'1234'});
  await h.click('create');
  assert.equal(payload.amount_thb,8766);
  assert.equal(validateJobServicePricing(payload).discount.entry_mode,'manual_amount');
  assert.equal(payload.customer_discount.amount_thb,1234);
  assert.match(h.$('notice').textContent,/สร้าง Payment intent จำลองแล้ว/);
  assert.equal(h.d.querySelector('.payment-url'),null);
  assert.equal(h.$('notice').querySelector('a'),null);
  assert.equal(h.$('create').disabled,true);
});

test('verified Partner appears on the search card without selecting the model', async t => {
  const h=await page({sources:VERIFIED_SOURCE});
  t.after(()=>h.dom.window.close());
  h.fill('initialVisibility','public');
  h.fill('initialModelQuery','Mira');
  await h.click('initialModelSearch');
  assert.match(h.$('initialModelResults').textContent,/Partner: Fixture Partner/);
  assert.equal(h.$('initialModelSources').children.length,0);
  assert.equal(h.$('initialModelNext').disabled,true);
});

test('a model with no verified Partner can explicitly choose direct and select a customer',async t=>{
  const h=await page();t.after(()=>h.dom.window.close());
  await h.selectInitialModel();
  await h.click('initialModelNext');
  assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'0');
  const direct=h.d.querySelector('#initialModelSources [data-source-choice="direct"]');
  assert.ok(direct);
  assert.equal(h.d.querySelector('#initialModelSources [data-source-choice="partner"]'),null);
  direct.click();await h.click('initialModelNext');
  assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'1');
  h.fill('cq','Synthetic');await h.click('cs');
  h.d.querySelector('#clients .result').click();await h.click('next1');
  assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'2');
  assert.match(h.$('clientPicked').textContent,/Client/);
  assert.deepEqual(h.errors,[]);
});

test('verified Partner selection keeps the Partner and source revision in preflight and create',async t=>{
  const h=await page({sources:VERIFIED_SOURCE,create:()=>Response.json({ok:true,session_id:'sess_fixture',customer_payment_url:'https://mmdbkk.com/sigil/pay?t=abc.def'})});
  t.after(()=>h.dom.window.close());
  await h.completeNewForm({sourceChoice:'partner'});await h.click('create');
  const requests=h.calls.filter(x=>x.path==='/internal/admin/jobs/create-job/preflight'||x.path==='/v1/admin/job/create');
  assert.ok(requests.some(x=>x.path==='/v1/admin/job/create'));
  for(const {body} of requests){
    assert.equal(body.model.model_id,MODEL);
    assert.equal(body.model_source_choice,'partner');
    assert.deepEqual(body.partner_attribution,{partner_record_id:'recPARTNER0000001',source_revision:'fixture-revision'});
  }
  assert.deepEqual(h.errors,[]);
});

for(const [label,sources] of [
  ['review required',{ok:true,status:'review_required',items:[]}],
  ['unknown without items',{ok:true,status:'unknown'}],
  ['unknown with contradictory Partner items',{ok:true,status:'unknown',items:VERIFIED_SOURCE.items}],
  ['verified without a Partner',{ok:true,status:'verified',items:[]}],
  ['verified without a source revision',{ok:true,status:'verified',items:[{...VERIFIED_SOURCE.items[0],source_revision:''}]}],
  ['HTTP 503',()=>Response.json({ok:false,status:'unavailable',error:'model_sources_unavailable'},{status:503})],
  ['transport failure',()=>{throw new TypeError('Synthetic source lookup failure');}],
])test('source lookup does not silently become a direct job: '+label,async t=>{
  const h=await page({sources});t.after(()=>h.dom.window.close());
  await h.selectInitialModel();
  assert.equal(h.d.querySelector('#initialModelSources [data-source-choice]'),null);
  await h.click('initialModelNext');
  assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'0');
  assert.equal(h.calls.some(x=>x.path==='/v1/admin/clients/lineage-lookup'),false);
  assert.deepEqual(h.errors,[]);
});

for(const [id,value] of [
  ['initialModelQuery','Another model'],['initialVisibility','private'],
  ['initialFolder','premium'],['initialLane','straight'],
])test('changing '+id+' clears the chosen model source before continuing',async t=>{
  const h=await page();t.after(()=>h.dom.window.close());
  await h.selectInitialModel();
  h.d.querySelector('#initialModelSources [data-source-choice="direct"]').click();
  assert.equal(h.$('initialModelNext').disabled,false);
  h.fill(id,value);
  assert.equal(h.$('initialModelNext').disabled,true);
  assert.equal(h.d.querySelector('#initialModelSources [data-source-choice]'),null);
  await h.click('initialModelNext');
  assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'0');
});

for(const reselectSameModel of [false,true])test('a late source result cannot replace the chosen source after '+(reselectSameModel?'reselecting the same model':'switching models'),async t=>{
  const OTHER='recMODEL000000002',counts=new Map();let resolvePrevious;
  const h=await page({models:[{model_id:MODEL,model_name:'First'},{model_id:OTHER,model_name:'Second'}],sources:url=>{
    const id=url.searchParams.get('model_record_id'),count=(counts.get(id)||0)+1;counts.set(id,count);
    // Search-card badge reads complete before the explicit selections below.
    if(count===1)return DIRECT_SOURCE;
    if(id===MODEL&&count===2)return new Promise(resolve=>{resolvePrevious=resolve;});
    return VERIFIED_SOURCE;
  }});
  t.after(()=>h.dom.window.close());
  h.fill('initialVisibility','public');
  h.fill('initialModelQuery','Synthetic');await h.click('initialModelSearch');
  const [first,second]=h.d.querySelectorAll('#initialModelResults .result');
  first.click();await settle();assert.equal(typeof resolvePrevious,'function');
  (reselectSameModel?first:second).click();await settle();
  const partner=h.d.querySelector('#initialModelSources [data-source-choice="partner"]');
  assert.ok(partner);partner.click();assert.equal(h.$('initialModelNext').disabled,false);
  resolvePrevious(DIRECT_SOURCE);await settle();
  assert.equal(h.d.querySelector('#initialModelSources [data-source-choice="partner"]'),partner);
  assert.equal(h.d.querySelector('#initialModelSources [data-source-choice="direct"]'),null);
  assert.equal(h.$('initialModelNext').disabled,false);
  await h.click('initialModelNext');
  assert.equal(h.d.querySelector('.step:not(.hide)').dataset.step,'1');
  assert.deepEqual(h.errors,[]);
});

test('owner may approve one exact model-first private draft and must still recheck before create',async t=>{
  let granted=false;
  const h=await page({privateBackend:true,preflight:()=>granted?{ok:true,can_create:true,availability:'available',message:'One-job grant matched'}:{ok:true,can_create:false,code:'AUTHORITATIVE_MEMBER_NOT_FOUND'},
    grant:body=>{assert.equal(body.client_id,CLIENT);assert.equal(body.model.model_id,MODEL);assert.equal(body.model_source_choice,'direct');assert.equal(body.owner_grant_reason_code,'AUTHORITATIVE_MEMBER_NOT_FOUND');granted=true;return {grant_status:'pending'};}});
  t.after(()=>h.dom.window.close());await h.completeNewForm({visibility:'private'});
  assert.equal(h.$('create').disabled,true);
  h.$('grantConfirm').click();await h.click('grant');
  assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/owner-grant').length,1);
  assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/create').length,0);
  assert.equal(h.$('create').disabled,false);
  assert.match(h.d.body.textContent,/One-job grant matched/);
});

test('model-first preview and changed draft never write owner grants',async t=>{
  for(const origin of ['https://mmd-admin-console-3143-staging.malemodel-bkk.workers.dev','https://mmdbkk.com']){
    const h=await page({origin,privateBackend:true,preflight:()=>({ok:true,can_create:false,code:'AUTHORITATIVE_MEMBER_NOT_FOUND'}),grant:()=>{assert.fail('Blocked path may not write an owner grant');}});
    t.after(()=>h.dom.window.close());await h.completeNewForm({visibility:'private'});
    if(origin==='https://mmdbkk.com')h.fill('amount','11000');
    h.$('grantConfirm').click();await h.click('grant');
    assert.equal(h.calls.filter(x=>x.path==='/v1/admin/job/owner-grant').length,0);
    assert.equal(h.$('create').disabled,true);
  }
});
