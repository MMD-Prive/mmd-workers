import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchOwnedJobReceipts} from '../src/my-mmd-owned-job-dispatch.mjs';

const release='d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const req=(path,extra={})=>new Request('https://www.mmdbkk.com'+path,extra);
test('only the pinned enabled V Final may dispatch the receipt reader',async()=>{
 let calls=0;
 const env={MY_MMD_VFINAL_PREVIEW_RELEASE:release,MEMBER_PAGES_WORKER:{fetch:async()=>{
  calls++;return Response.json({ok:true,items:[]});
 }}};
 assert.equal(dispatchOwnedJobReceipts(req('/member/payments'),env,true),null);
 assert.equal(dispatchOwnedJobReceipts(req('/api/member/app/coupons'),env,true),null);
 const request=req('/api/member/app/owned-job-receipts',{headers:{cookie:'session=fixture','x-mmd-owner-binding':'a'.repeat(64)}});
 assert.equal((await dispatchOwnedJobReceipts(request,env,false)).status,404);
 assert.equal((await dispatchOwnedJobReceipts(request,{...env,MY_MMD_VFINAL_PREVIEW_RELEASE:'other'},true)).status,404);
 assert.equal(calls,0);
 assert.equal((await dispatchOwnedJobReceipts(request,env,true)).status,200);
 assert.equal(calls,1);
});
