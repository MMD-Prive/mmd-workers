import test from 'node:test';
import assert from 'node:assert/strict';
import {runInNewContext} from 'node:vm';
import {guardBooking, notifySwitch, protectPage} from './private-boundary.mjs';
import {composePrivate,version} from './compose-private.mjs';
import {release} from './curated-qa.mjs';

const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const env={QA_ENABLED:'true',MY_MMD_VFINAL_STAGING_RELEASE:release};
const shell='/booking-test/server-index.html?server=1&demo=1&world=';
const home={status:200,privateMember:false};
const premium={status:200,privateMember:true,subject:'B',premiumSubject:'B'};
const standard={...premium,standard:true,subject:'A'};
const run=(path,member,allowed=true,options=env)=>guardBooking(new Request(origin+path),options,
  async (_,__,membership)=>member===standard&&!membership?home:member,async()=>({privateAllowed:allowed}));

test('Standard display alias never grants a Private page or session check',async()=>{
  for(const path of ['/sigil/booking','/sigil/booking/','/sigil/profile','/my-mmd/home?view=private-profile',
    '/booking-test/private-entry/index.html','/booking-test/private-handoff',shell+'sigil','/booking-test/api/private-access']){
    for(const member of [home,standard,null,{...premium,status:401},{...premium,subject:'A'}]){
      const r=await run(path,member);
      assert.equal(r.status,403,path);
      assert.equal(await r.text(),'');
      assert.match(r.headers.get('Cache-Control'),/no-store/);
    }
  }
});
test('only the authorized world reaches the booking skin',async()=>{
  assert.equal(await run(shell+'curated',standard),null);
  assert.equal((await run(shell+'curated',premium)).status,403);
  assert.equal(await run(shell+'sigil',premium),null);
  assert.equal((await run('/booking-test/api/private-access',premium)).status,204);
  for(const path of [shell+'sigil&world=curated',shell+'curated&world=sigil',shell+'sigil&server=0',shell,'/booking-test/server-index.html'])
    assert.equal((await run(path,premium)).status,403);
  assert.equal((await run(shell+'sigil',premium,false)).status,403);
  assert.equal((await run(shell+'sigil',premium,true,{})).status,403);
});
test('switch clears only picker state and invalidates old tabs without a subject',()=>{
  const signals=[];
  const sessionStorage={'sigil-picker:abc:fav':'x','sigil-picker:abc:cart':'y',locale:'th',removeItem(k){delete this[k]}};
  runInNewContext('('+notifySwitch.toString()+')()', {sessionStorage,localStorage:{setItem:(...args)=>signals.push(args)}});
  assert.deepEqual(Object.keys(sessionStorage),['locale','removeItem']);
  assert.match(signals[0][1],/^changed:[0-9.:]+$/);
});
test('restored tab stays covered until fresh access; denial clears the DOM',async()=>{
  const events={},log=[];
  const root={hidden:false};
  const bind=(name,fn)=>events[name]=fn;
  const ctx={window:{addEventListener:bind,dispatchEvent:e=>log.push(e.type)},Event,AbortSignal,
    document:{currentScript:{dataset:{page:'booking'}},documentElement:root,addEventListener:bind,body:{replaceChildren:()=>log.push('clear')}},
    location:{replace:url=>log.push(url)},fetch:async()=>({status:403})};
  runInNewContext('('+protectPage.toString()+')()',ctx);
  events.pagehide();assert.equal(root.hidden,true);
  await events.pageshow({persisted:true});
  assert.equal(root.hidden,true);
  assert.deepEqual(log,['qa:clear-private','clear','/my-mmd/home']);
});
test('offline composition rejects other versions, releases and changed modules',()=>{
  const input={worker:'mmd-isolated-qa-staging',versionId:version,releaseId:release,modules:{}};
  for(const override of [{worker:'other'},{versionId:'other'},{releaseId:'wrong'}])
    assert.throws(()=>composePrivate({...input,...override}),/baseline/);
  assert.throws(()=>composePrivate(input),/source mismatch/);
});

test('Curated keeps ordinary booking while filtering private links on each menu render',()=>{
  const removed=[];
  let refresh;
  const links=['/booking','/sigil/booking','/booking-test/server-index.html?world=sigil','/my-mmd/home?view=private-profile'];
  const ctx={URL,window:{addEventListener(){}},MutationObserver:class{constructor(fn){refresh=fn}observe(){}},
    document:{currentScript:{dataset:{page:'curated'}},addEventListener(){},
      querySelectorAll:()=>links.map(path=>({href:origin+path,matches:s=>s==='a[href]',remove:()=>removed.push(path)}))}};
  runInNewContext('('+protectPage.toString()+')()',ctx);
  assert.deepEqual(removed,links.slice(1));
  removed.length=0;
  links.push('/sigil/profile');
  refresh();
  assert.deepEqual(removed,links.slice(1));
});
