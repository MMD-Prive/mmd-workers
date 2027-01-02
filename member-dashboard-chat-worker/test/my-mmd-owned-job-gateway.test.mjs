import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {dispatchOwnedJobReceipts} from '../src/my-mmd-owned-job-dispatch.mjs';
import {ownedJobAsset} from '../src/my-mmd-owned-job-center.mjs';

test('actual gateway dispatches owner-scoped receipt path and leaves CARE BACK on its existing route', async()=>{
 let source=await readFile(new URL('../src/mms-line-front-gate.js',import.meta.url),'utf8');
 source=source.replace(/^import .*;\n/gm,'').replace(/^export \* .*;\n/gm,'')
   .replace(/^export (function|const) /gm,'$1 ').replace('export default {','return {');
 let fallback=0, reads=0;
 const worker={fetch:async()=>{fallback++;return new Response(null,{status:204})}};
 const gate=new Function('canonicalMemberWorker','runtimeWorker','proxyLovablePage','proxyLovableAsset',
   'attachProductionNextLvReturn','nextLvLiffTarget','pinnedNextLvFetch','routeProductionNextLv',
   'isProductionNextLvEnabled','dispatchOwnedJobReceipts','ownedJobAsset','applyMyMmdRenewalPageResponse',source)(
   worker,worker,()=>{},()=>{},()=>{},()=>{},()=>{},()=>null,()=>true,dispatchOwnedJobReceipts,ownedJobAsset,()=>{});
 const env={MY_MMD_VFINAL_PREVIEW_RELEASE:'d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45',
   MEMBER_PAGES_WORKER:{fetch:async()=>{reads++;return Response.json({ok:true,items:[]})}}};
 const good=new Request('https://www.mmdbkk.com/api/member/app/owned-job-receipts',{headers:{cookie:'fixture=1','x-mmd-owner-binding':'a'.repeat(64)}});
 assert.equal((await gate.fetch(good,env,{})).status,200);assert.equal(reads,1);assert.equal(fallback,0);
 const asset=new Request('https://www.mmdbkk.com/my-mmd/_owned-job-panel.js');
 assert.equal((await gate.fetch(asset,env,{})).status,200);assert.equal(fallback,0);
 const other=new Request('https://www.mmdbkk.com/member/api/care-back/public-wish');
 assert.equal((await gate.fetch(other,env,{})).status,204);assert.equal(reads,1);assert.equal(fallback,1);
});

