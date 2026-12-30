import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {ANCHOR,buildCandidate,injectGuard} from './member-pages-drive-guard-3864-release.mjs';
const source=readFileSync(new URL('../member-pages-worker/src/drive-access-reconcile.js',import.meta.url),'utf8');
test('pinned overlay refuses unknown production source and ambiguous anchor',()=>{
 assert.throws(()=>buildCandidate(Buffer.from('unknown')), /active module changed/);
 assert.throws(()=>injectGuard(ANCHOR+'\n'+ANCHOR,source),/entrypoint anchor drift/);
});
test('injected entrypoint dispatches only exact internal POST; all other routes use untouched handler',async(t)=>{
 const existing='const member_flush_live_entrypoint={fetch:()=>new Response("baseline")};const scheduledPromotions={withMembershipOffers:(_r,_e,fn)=>fn()};\n'+ANCHOR+'\n}\n};\nexport default membership_offers_entrypoint;';
 const code=injectGuard(existing,source);
 const worker=(await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'))).default;
 t.mock.method(globalThis,'fetch',async()=>{throw Error('no provider calls allowed');});
 const req=(url,body={},key='qa')=>new Request(url,{method:'POST',headers:{'content-type':'application/json','x-mmd-auth-reconcile-secret':key},body:JSON.stringify(body)});
 const env={AUTH_SERVICE_AUTH_TO_MEMBER_PAGES:'qa'};
 const url='https://member-pages-worker.internal/__internal/member-drive/reconcile';
 assert.equal((await worker.fetch(req(url,{},'bad'),env)).status,401);
 const denial=await worker.fetch(req(url,{member_email:'qa@example.com',actions:{grant:['premium'],revoke:['standard']}}),env);
 assert.equal(denial.status,409);assert.equal((await denial.json()).error,'drive_revoke_requires_guarded_lifecycle_review');
 assert.equal(await (await worker.fetch(req('https://www.mmdbkk.com/member/liff'),env)).text(),'baseline');
 assert.equal(await (await worker.fetch(new Request(url),env)).text(),'baseline');
});
test('maintained source routes before frozen baseline',()=>{
 const s=readFileSync(new URL('../member-pages-worker/src/model-console-live-entrypoint.js',import.meta.url),'utf8');
 assert.match(s,/import \{isDriveReconcileRequest,handleDriveReconcile\} from '\.\/drive-access-reconcile\.js'/);
 assert.ok(s.indexOf('if(isDriveReconcileRequest(request))')<s.indexOf('return withReferenceWorker'));
});

test('Drive conflicts require exact provider readback without replay or bypassing review',async t=>{
  const {handleDriveReconcile}=await import('../member-pages-worker/src/drive-access-reconcile.js');
  const email='fixture@example.invalid',reader={id:'qa',type:'user',role:'reader',emailAddress:email,permissionDetails:[{inherited:false}]};
  const env={AUTH_SERVICE_AUTH_TO_MEMBER_PAGES:'qa',GOOGLE_DRIVE_CLIENT_ID:'qa',GOOGLE_DRIVE_CLIENT_SECRET:'qa',GOOGLE_DRIVE_REFRESH_TOKEN:'qa',DRIVE_STANDARD_PACKAGE_FOLDER_ID:'qa',DRIVE_PREMIUM_PACKAGE_FOLDER_ID:'other'};
  let reads,writes,action,after,reason;
  t.mock.method(globalThis,'fetch',async(url,opts={})=>{
    if(String(url).includes('oauth2.googleapis.com'))return Response.json({access_token:'qa'});
    if(opts.method==='POST'||opts.method==='DELETE'){
      writes++;return Response.json({error:{errors:[{reason}]}},{status:409});
    }
    const permissions=++reads===1?(action==='grant'?[]:[reader]):after;
    return Response.json({permissions});
  });
  for(const [op,expected,code,ok] of [['grant',[reader],'conflict',true],['grant',[],'conflict',false],
    ['grant',[{...reader,permissionDetails:[]}],'conflict',false],['grant',[reader,reader],'duplicate',false],['grant',[reader],'cannotInviteNonGoogleUser',false],
    ['revoke',[],'conflict',true],['revoke',[reader],'conflict',false],['revoke',[],'cannotDeletePermission',false]]){
    reads=writes=0;action=op;after=expected;reason=code;
    const req=new Request('https://qa.invalid/__internal/member-drive/reconcile',{method:'POST',headers:{'x-mmd-auth-reconcile-secret':'qa'},body:JSON.stringify({member_email:email,lifecycle_guard:true,actions:{[op]:['standard']}})});
    const response=await handleDriveReconcile(req,env);
    assert.equal(response.status,ok?200:409);assert.equal(writes,1);
    assert.equal(reads,code.startsWith('cannot')?1:2);
    const data=await response.json();
    if(ok)assert.equal(data.results[0].conflict_verified,true);else assert.ok(data.error);
  }
});
