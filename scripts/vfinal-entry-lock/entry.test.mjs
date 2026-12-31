import {buildOrigin} from '../../my-mmd-vfinal-origin/build.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {withVFinalEntry as sourceFront} from '../../member-dashboard-chat-worker/src/vfinal-front.mjs';
import {withAccountEpoch} from '../../member-dashboard-chat-worker/src/my-mmd-session-epoch.mjs';
import {compose,version} from './compose.mjs';
import {mkdtempSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {RELEASE} from '../../member-dashboard-chat-worker/src/vfinal-entry-lock.mjs';
import {routeProductionNextLv as sourceRouter} from '../../member-dashboard-chat-worker/src/my-mmd-production-next-lv.js';
import standby from '../../my-mmd-standby-worker/src/index.js';

const approvedBuild = buildOrigin();
assert.equal(approvedBuild.release, RELEASE);
const approvedHome = approvedBuild.files.get('index.html').toString();
const read = path => readFileSync(new URL(path,import.meta.url),'utf8');
const hash = text => createHash('sha256').update(text).digest('hex');
const lines = read('urls.txt');
const urls = lines.trim().split('\n');
const root='https://mmdbkk.com';
const mount='/my-mmd/_vfinal/'+RELEASE+'/';
const cookie='__Host-mmd_liff_session=synthetic';
const bindings = {
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'true',
  MY_MMD_VFINAL_PREVIEW_RELEASE:RELEASE,
  MY_MMD_CANONICAL_ENTRY:root,
  MEMBER_PAGES_WORKER:{async fetch(request) {
    assert.equal(new URL(request.url).searchParams.get('scope'),'public');
    assert.equal(request.headers.get('cookie'),cookie);
    return Response.json({ok:true,scope:'public',items:[]});
  }},
  MY_MMD_VFINAL_PREVIEW_ORIGIN:{async fetch(req) {
    assert.equal(req.headers.has('cookie'),false);
    const file=new URL(req.url).pathname;
    const js=file==='/next-lv.js';
    assert.ok(js || file==='/' || file==='/membership');
    return new Response(js?'/* asset fixture */':approvedHome,
      {headers:{'content-type':js?'application/javascript':'text/html','x-mmd-next-lv-release':RELEASE}});
  }}
};
let withVFinalEntry=sourceFront, routeProductionNextLv=sourceRouter;
// Optional offline rehearsal using only the six hash-verified presentation modules.
if (process.env.MMD_ENTRY_SNAPSHOT) {
  const modules=JSON.parse(readFileSync(process.env.MMD_ENTRY_SNAPSHOT,'utf8'));
  const patch=compose(version,modules);
  const dir=mkdtempSync(join(tmpdir(),'vf-'));
  for(const name of ['my-mmd-home-return.mjs','my-mmd-production-next-lv.js','member-flush-presentation.mjs',
    'liff-home-return-shell.mjs','member-locale.mjs','vfinal-entry-lock.mjs'])
    writeFileSync(join(dir,name),patch[name] ?? modules[name]);
  writeFileSync(join(dir,'package.json'),'{"type":"module"}');
  const load=name=>import(pathToFileURL(join(dir,name)));
  const {lockedEntry}=await load('vfinal-entry-lock.mjs');
  const {isMyMmdHomeLiffRequest}=await load('my-mmd-home-return.mjs');
  const {renderLiffHomeReturnShell}=await load('liff-home-return-shell.mjs');
  ({routeProductionNextLv}=await load('my-mmd-production-next-lv.js'));
  withVFinalEntry=app=>({async fetch(req,env) {
    return await lockedEntry(req,env,isMyMmdHomeLiffRequest,renderLiffHomeReturnShell) ?? app.fetch(req,env);
  }});
}
let app=withAccountEpoch(withVFinalEntry({fetch(req,env) {
  return routeProductionNextLv(req,env) ?? new Response(null,{status:418});
}}));
if (process.env.MMD_GATEWAY_BUNDLE) {
  const {Miniflare}=await import('../../admin-worker/test/runtime/node_modules/miniflare/dist/src/index.js');
  const mf=new Miniflare({
    modules:true,script:readFileSync(process.env.MMD_GATEWAY_BUNDLE,'utf8'),compatibilityDate:'2026-07-02',
    bindings:{MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'true',MY_MMD_VFINAL_PREVIEW_RELEASE:RELEASE},
    serviceBindings:{
      MY_MMD_VFINAL_PREVIEW_ORIGIN:request=>bindings.MY_MMD_VFINAL_PREVIEW_ORIGIN.fetch(request),
      MEMBER_PAGES_WORKER:request=>bindings.MEMBER_PAGES_WORKER.fetch(request)
    },
    outboundService:()=>new Response(null,{status:502})
  });
  test.after(()=>mf.dispose());
  const unit=app;
  app={fetch(request,env){
    if(env!==bindings || native.includes(new URL(request.url).pathname) ||
       new URL(request.url).pathname.startsWith('/member/api/') ||
       /session_id=|continue_payment/.test(request.url)) return unit.fetch(request,env);
    return mf.dispatchFetch(request.url,{headers:request.headers,redirect:'manual'});
  }};
}
const req=(url,session=false)=>new Request(new URL(url,root),{headers:session?{cookie}:{}});
const native=['/my-mmd/payments','/my-mmd/ems','/my-mmd/gws','/my-mmd/orders'];
function expected(u) {
  const path=u.pathname.replace(/\/$/,'');
  if (native.includes(path)) return path;
  if (path==='/member/payments'||u.searchParams.get('view')==='payments') return native[0];
  if (path==='/my-mmd/albums') return native[1];
  if (path.endsWith('/profiles')||u.searchParams.get('view')==='discovery') return 'profiles';
  if (path.endsWith('/_membership')||path.endsWith('/membership')||u.searchParams.get('view')==='membership') return '_membership';
  if (path.endsWith('/next-lv.js')) return 'next-lv.js';
  if (path==='/my-mmd-backup') return 'profile';
  if (path.endsWith('/points')) return 'points';
  const view=u.searchParams.get('view');
  return view==='coupons'?'coupon':['profile','booking'].includes(view)?view:'_home';
}
test('approved origin, route ownership proposal and immutable input set',()=>{
  assert.equal(RELEASE,'d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45');
  assert.equal(hash(lines),'3d6c84a85e263c8d3525609e4cabf182ab31522fa601c3001f20d40a00397636');
  assert.equal(new Set(urls).size,113);
  assert.equal(hash(read('../../isolated-qa-staging-worker/member-locale.mjs')),'ab8eb6b2dfcb127cef353f1aa57cd3195f4491c14e0d98c5d409d94e2ba67a8b');
  const cfg=read('../../member-dashboard-chat-worker/wrangler.toml');
  assert.ok(cfg.includes('MY_MMD_VFINAL_PREVIEW_RELEASE = "'+RELEASE+'"'));
  assert.ok(cfg.includes('binding = "MY_MMD_VFINAL_PREVIEW_ORIGIN"\nservice = "my-mmd-vfinal-preview-'+RELEASE.slice(0,16)+'"'));
  const entry=read('../../member-dashboard-chat-worker/src/guide-notification-entry.mjs');
  assert.match(entry,/import\s*\{\s*withVFinalEntry\s*\}\s*from\s*['"]\.\/vfinal-front\.mjs['"]/);
  assert.match(entry,/import\s*\{\s*withAccountEpoch\s*\}\s*from\s*['"]\.\/my-mmd-session-epoch\.mjs['"]/);
  assert.match(entry,/export\s+default\s+withAccountEpoch\(withVFinalEntry\(app\)\)/);
  for (const host of ['mmdbkk.com','www.mmdbkk.com','sigil.mmdbkk.com'])
    for (const path of ['/member/dashboard',host.startsWith('sigil.')?'/my-mmd':'/member/payments'])
      for(const suffix of ['','/']) assert.ok(cfg.includes('pattern = "'+host+path+suffix+'"'));
});

test('account signal preserves the V Final gate and marks session changes',async()=>{
  const session='__Host-mmd_liff_session=fixture; Path=/; Secure; HttpOnly';
  let calls=0;
  const composed=withAccountEpoch(withVFinalEntry({async fetch(){
    calls++;
    const response=new Response('authenticated',{headers:{'set-cookie':session}});
    if(typeof response.headers.getSetCookie!=='function' && typeof response.headers.getAll!=='function')
      Object.defineProperty(response.headers,'getSetCookie',{value:()=>[session]});
    return response;
  }}));
  const login=await composed.fetch(req('/member/api/liff/start'),bindings);
  assert.equal(login.status,200);assert.equal(await login.text(),'authenticated');
  assert.match(login.headers.get('set-cookie'),/__Host-mmd-account-epoch=[a-f0-9]{32}/);
  assert.match(login.headers.get('set-cookie'),/__Host-mmd_liff_session=fixture/);
  assert.equal(calls,1);
  const blocked=await composed.fetch(req('/my-mmd',true),{...bindings,MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'false'});
  assert.equal(blocked.status,503);assert.equal(calls,1,'disabled V Final must not fall through');
});

async function trace(input, signed) {
  const original=new URL(input);
  const external=original.hostname.endsWith('line.me');
  // The five LINE URLs are outside our Worker. Replay the observed LINE landing handoff only.
  if (external) assert.match(original.pathname,/2010862595-yT4DCEMc\/?$/);
  let u=external ? new URL('/member/liff?liff.source=lp_qr&liff.via=lp_qr',root) : original;
  const seen=new Set();
  for(let i=0;i<12;i++){
    const key=signed+' '+u.href;
    assert.ok(!seen.has(key),'loop at '+key);
    seen.add(key);
    assert.ok(['mmdbkk.com','www.mmdbkk.com','sigil.mmdbkk.com'].includes(u.hostname));
    const backup=['/my-mmd-backup','/member/liff-backup'].includes(u.pathname);
    const response=await (backup?standby:app).fetch(req(u,signed),bindings);
    if ([302,303].includes(response.status)){
      u=new URL(response.headers.get('location'),u);
      continue;
    }
    if(response.status===418 && native.includes(u.pathname)) return u.pathname;
    assert.equal(response.status,200,key);
    const html=await response.text();
    const target=response.headers.get('x-mmd-liff-return-target');
    if (target) {
      assert.match(html,/data-mmd-app="2027"/);
      assert.doesNotMatch(html,/LV15|lv15-hero/);
      assert.ok(html.includes('"entryPath":'+JSON.stringify(target)));
      // Simulate completed identity verification; never manufacture a live session.
      signed=true;
      u=new URL(target,root);
      continue;
    }
    if(u.pathname==='/my-mmd/profiles'){
      assert.ok(html.includes('/my-mmd/profiles?scope=public&amp;lang=th'));
      return 'profiles';
    }
    assert.equal(response.headers.get('x-mmd-next-lv-release'),RELEASE);
    assert.ok(u.pathname.startsWith(mount));
    const file=u.pathname.slice(mount.length);
    return file==='_home' ? u.searchParams.get('view') || file : file;
  }
  assert.fail('redirect budget exceeded');
}
for(const url of urls) test(url,async()=>{
  for(const signed of [false,true]) assert.equal(await trace(url,signed),expected(new URL(url)));
});
test('never downgrade if the flag, binding, pin or upstream release is wrong',async()=>{
  for(const override of [{MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'false'},{MY_MMD_VFINAL_PREVIEW_ORIGIN:undefined},
    {MY_MMD_VFINAL_PREVIEW_RELEASE:'a'.repeat(64)}])
    for (const path of ['/my-mmd','/member/liff','/my-mmd/home','/member/dashboard',mount+'_home'])
      assert.equal((await app.fetch(req(path,true),{...bindings,...override})).status,503);
  const other={async fetch(){return new Response('LV15',{headers:{'x-mmd-next-lv-release':'old'}})}};
  assert.equal((await app.fetch(req(mount+'_home',true),{...bindings,MY_MMD_VFINAL_PREVIEW_ORIGIN:other})).status,503);
});
test('QR whitelist and intent isolation',async()=>{
  for(const q of ['liff.source=x','liff.via=lp_qr&liff.via=lp_qr','liff.source=lp_qr&return_to=https://example.org'])
    assert.equal((await app.fetch(req('/member/liff?'+q),bindings)).status,400);
  for(const path of ['/member/liff?intent=continue_payment&view=job_history','/my-mmd?session_id=example','/member/api/liff/profile'])
    assert.equal((await app.fetch(req(path),bindings)).status,418);
  assert.equal(await trace(root+'/member/liff?liff.state='+encodeURIComponent('/?view=profile&liff.source=lp_qr'),false),'profile');
});

test('reject LV15 HTML even with a matching header, but allow historical image paths',async()=>{
  for (const [body,status] of [[approvedHome,200],[approvedHome+' ',503],['<div class="lv15-hero">old</div>',503],
    ['/* MY MMD LV15 / Worker presentation bridge */',503],
    ['<html><body><img src="lv15/sigil/kenji.webp"></body></html>',200]]) {
    const origin={fetch:async()=>new Response(body,{headers:{'content-type':'text/html','x-mmd-next-lv-release':RELEASE}})};
    for(const page of ['_home','_membership'])
      assert.equal((await app.fetch(req(mount+page,true),{...bindings,MY_MMD_VFINAL_PREVIEW_ORIGIN:origin})).status,status);
  }
});
test('QR after CARE BACK and login recovery preserve the intended screen',async()=>{
  const qr=new Request(root+'/member/liff?liff.source=lp_qr',{headers:{cookie:'mmd_care_back_wish_link=stale'}});
  assert.equal((await app.fetch(qr,bindings)).headers.get('x-mmd-liff-return-target'),'/my-mmd/entry');
  const login=root+'/member/liff?intent=status&return_to='+encodeURIComponent('/my-mmd/entry?view=profile');
  assert.equal(await trace(login+'&code=fixture&state=example&liffRedirectUri='+encodeURIComponent(login),false),'profile');
  assert.equal(await trace(root+'/my-mmd/home/?utm_source=old',false),'_home');
});

// Include staging-only first-entry regressions in the existing V Final CI gate.
import './curated-qa.test.mjs';
