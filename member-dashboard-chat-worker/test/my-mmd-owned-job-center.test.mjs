import test from 'node:test';
import assert from 'node:assert/strict';
import {ownedJobAsset,attachOwnedJobLink,attachOwnedJobPanel} from '../src/my-mmd-owned-job-center.mjs';
import {ownedJobViewScript,paymentLv3Script,paymentLv3Css} from '../src/my-mmd-owned-job-assets.mjs';
import {readFile} from 'node:fs/promises';
const release='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const env={MY_MMD_VFINAL_PREVIEW_RELEASE:release};
const req=p=>new Request('https://www.mmdbkk.com'+p);
test('center loader is gated to approved V Final and leaves other responses unchanged',async()=>{
 const html='<!doctype html><body><main>existing payment center</main></body>';
 const response=()=>new Response(html,{headers:{'content-type':'text/html','etag':'old'}});
 let out=await attachOwnedJobPanel(response(),req('/my-mmd/payments'),env,true);
 assert.match(await out.text(),/existing payment center.*mmd-owned-job-panel-loader/);assert.equal(out.headers.get('etag'),null);
 out=await attachOwnedJobPanel(response(),req('/my-mmd/payments'),env,false);assert.equal(await out.text(),html);
 out=await attachOwnedJobPanel(response(),req('/my-mmd/coupons'),env,true);assert.equal(await out.text(),html);
 assert.equal(ownedJobAsset(req('/my-mmd/_owned-job-panel.js'),env,false).status,404);
 assert.equal(ownedJobAsset(req('/my-mmd/_owned-job-panel.js?x=1'),env,true).status,404);
 assert.match(await ownedJobAsset(req('/my-mmd/_owned-job-panel.js'),env,true).text(),/owned-job-receipts/);
 assert.match(attachOwnedJobLink('<body></body>'),/mmd-owned-job-link/);
});
test('served V Final scripts and stylesheet exactly match reviewed source',async()=>{
 for(const [name,bytes] of [['my-mmd-owned-job-view.js',ownedJobViewScript],['my-mmd-payment-lv3.js',paymentLv3Script],['my-mmd-payment-lv3.css',paymentLv3Css]])
  assert.equal(bytes,await readFile(new URL('../src/'+name,import.meta.url),'utf8'));
 assert.match(attachOwnedJobLink('<body></body>'),/mmd-owned-job-view/);
 assert.match(ownedJobAsset(req('/my-mmd/_owned-job-lv3.css'),env,true).headers.get('content-type'),/text\/css/);
});
test('V Final gateway preserves its hash gate before attaching the new link',async()=>{
 let code=await (await import('node:fs/promises')).readFile(new URL('../src/my-mmd-production-next-lv.js',import.meta.url),'utf8');
 code=code.replace(/^import .*;\n/gm,'').replace(/^export (function|const) /gm,'$1 ')+'\nreturn {routeProductionNextLv};';
 const {routeProductionNextLv}=new Function('memberFlushReturnTarget','routeMemberFlushProfiles','attachOwnedJobLink',code)(()=>'',()=>null,attachOwnedJobLink);
 const make=(html)=>({MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'true',MY_MMD_VFINAL_PREVIEW_RELEASE:release,MY_MMD_VFINAL_PREVIEW_ORIGIN:{fetch:async()=>new Response(html,{headers:{'content-type':'text/html','x-mmd-next-lv-release':release}})}});
 const r=new Request('https://www.mmdbkk.com/my-mmd/_vfinal/'+release+'/_home',{headers:{cookie:'__Host-mmd_liff_session=fixture'}});
 let out=await routeProductionNextLv(r,make('<body>safe</body>'),()=>{},()=>{});assert.equal(out.status,200);assert.match(await out.text(),/mmd-owned-job-link/);
 out=await routeProductionNextLv(r,make('<body>lv15-hero</body>'),()=>{},()=>{});assert.equal(out.status,503);
});
