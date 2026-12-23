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
