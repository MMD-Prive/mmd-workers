import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// No real session, photo or R2 access in CI.
const source = readFileSync(new URL('./private-picker-qa.mjs', import.meta.url), 'utf8');
const stub = source.replace("import {stageAccess} from './staging-access.mjs';",
  'const stageAccess = async (_, env) => env.access;');
const {picker} = await import('data:text/javascript;base64,' + Buffer.from(stub).toString('base64'));
const access = {status:200, privateMember:true, subject:'fixture', premiumSubject:'fixture'};
const call = (query='', overrides={}, privateAllowed=true) => picker(
  new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/booking-test/api/private-profiles'+query,
    {headers:{'X-Booking-View':'sigil','sec-fetch-site':'same-origin'}}),
  {QA_ENABLED:'true', access, ...overrides}, async()=>({privateAllowed}));

test('list exposes only 13 baked previews with 10 VIP and 3 PN', async()=>{
  const response = await call();
  assert.equal(response.status,200);
  assert.match(response.headers.get('cache-control'),/no-store/);
  const rows = await response.json();
  assert.equal(new Set(rows.map(x=>x.id)).size,13);
  assert.equal(rows.length,13);
  assert.equal(rows.filter(x=>x.group==='VIP').length,10);
  assert.equal(rows.filter(x=>x.group==='PN').length,3);
  for(const row of rows){
    assert.deepEqual(Object.keys(row).sort(),['group','id','thumb','tier']);
    assert.match(row.thumb,/^data:image\/jpeg;base64,/);
    assert.ok(row.thumb.length<8000);
  }
});

test('list and photo both require Premium AND booking access',async()=>{
  for(const query of ['', '?model=B-01&photo=0']){
    for(const change of [{standard:true},{subject:'other'},{privateMember:false},{status:401}]){
      assert.equal((await call(query,{access:{...access,...change}})).status,404);
    }
    assert.equal((await call(query,{},false)).status,404);
    assert.equal((await call(query,{QA_ENABLED:'false'})).status,404);
  }
});

test('only approved photos reach storage, wrong bytes are never served',async()=>{
  let reads=0;
  const env={QA_CURATED_FLUSH_MEDIA:{get:async()=>{reads++;return new Blob(['wrong'])}}};
  for(const query of ['?model=B-06&photo=0','?model=B-01&photo=1','?model=B-01&photo=0&extra=1']){
    assert.equal((await call(query,env)).status,404);
  }
  assert.equal(reads,0);
  assert.equal((await call('?model=B-01&photo=0',env)).status,404);
  assert.equal(reads,1);
});

test('service choices follow the model and preserve a valid manual choice',async()=>{
  const res=await picker(new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/booking-test/private-picker.js'),{QA_ENABLED:'true'});
  const script=await res.text();
  const sync=script.slice(script.indexOf('function syncService'),script.indexOf('function mount()'));
  for(const [group,initial,expected] of [['VIP','PN','PN'],['VIP','VIP','VIP'],['PN','VIP','PN']]){
    const options=['PN','VIP','Private Review'].map(value=>({value,remove(){options.splice(options.indexOf(this),1)}}));
    const select={dataset:{},options,addEventListener(){},form:{addEventListener(){}}};
    const booking={rank1:'test',activity:initial};
    runInNewContext(sync+';syncService()', {world:'sigil',state:{mode:'pick',booking},items:[{id:'test',group}],chosen:'test',document:{querySelector:()=>select}});
    assert.equal(booking.activity,expected);
    assert.equal(select.value,expected);
    assert.deepEqual(options.map(x=>x.value),group==='VIP'?['PN','VIP']:['PN']);
  }
});

async function schedule(search = '?server=1&demo=1&world=sigil') {
  const response = await picker(new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/booking-test/private-picker.js'), {QA_ENABLED:'true'});
  const booking = {date:'2026-12-15'};
  let mount, input, now = '2026-12-31T16:59:59Z';
  runInNewContext(await response.text(), {
    URLSearchParams, location:{search}, world:new URLSearchParams(search).get('world'), state:{booking},
    Date:class extends Date { constructor(){super(now)} },
    MutationObserver:class { constructor(callback){mount=callback} observe(){} },
    document:{querySelector:selector=>selector==='#schedule-form input[name="date"]' ? input : null}
  });
  return {booking, render(instant) {
    if (instant) now=instant;
    input=Object.assign(new EventTarget(), {dataset:{}, value:booking.date});
    mount?.();
    return input;
  }};
}

test('schedule uses Bangkok midnight for both the default and the minimum date', async()=>{
  const page=await schedule();
  for (const [instant,day] of [['2026-12-31T16:59:59Z','2026-12-31'],['2026-12-31T17:00:00Z','2027-01-01']]) {
    const field=page.render(instant);
    assert.equal(field.value,day);
    assert.equal(field.min,day);
    assert.equal(page.booking.date,day);
  }
});

test('returning to the schedule preserves an explicitly chosen date', async()=>{
  for (const event of ['input','change']) {
    const page=await schedule();
    const field=page.render();
    field.value='2027-01-04';
    field.dispatchEvent(new Event(event));
    assert.equal(page.booking.date,field.value);
    assert.equal(page.render('2026-12-31T17:00:00Z').value,field.value);
  }
});

test('Curated and non-demo bookings retain their own defaults', async()=>{
  for (const query of ['?server=1&demo=1&world=curated','?server=1&world=sigil']) {
    const page=await schedule(query);
    const field=page.render();
    assert.equal(field.value,'2026-12-15');
    assert.equal(field.min,undefined);
  }
});

test('saved model IDs are scoped to the verified viewer and filtered by visible rows', async()=>{
  const key=async subject=>(await call('',{access:{...access,subject,premiumSubject:subject}})).headers.get('X-Picker-Scope');
  const a=await key('first'), b=await key('second');
  assert.match(a,/^[a-f0-9]{64}$/);
  assert.notEqual(a,b);
  const js=await (await picker(new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/booking-test/private-picker.js'),{QA_ENABLED:'true'})).text();
  const values=new Map();
  const ctx={sessionStorage:{getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)}};
  runInNewContext(js.slice(js.indexOf('let scope='),js.indexOf('let group='))+
    'Object.assign(this,{fav,cart,savedActions,toggleSaved})',ctx);
  const rows=[{id:'B-01'},{id:'B-02'}];
  ctx.savedActions(a,rows);
  ctx.toggleSaved('fav',ctx.fav,'B-01');
  ctx.toggleSaved('cart',ctx.cart,'B-02');
  ctx.savedActions(b,rows);
  assert.equal(ctx.fav.size+ctx.cart.size,0);
  ctx.savedActions(a,rows);
  assert.deepEqual([...ctx.cart],['B-02']);
  assert.deepEqual([...ctx.fav],['B-01']);
  ctx.toggleSaved('cart',ctx.cart,'B-02');
  ctx.savedActions(a,rows.slice(1));
  assert.equal(ctx.fav.size+ctx.cart.size,0);
});
