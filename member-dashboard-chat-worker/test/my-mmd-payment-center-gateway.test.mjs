import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {attachOwnedJobPanel} from '../src/my-mmd-owned-job-center.mjs';
test('the existing payment center receives the panel without replacing payment behavior',async()=>{
 let source=await readFile(new URL('../src/my-mmd-lovable-app-front-gate.js',import.meta.url),'utf8');
 source=source.replace(/^import .*;\n/gm,'').replace(/^export \{.*\} from .*;\n/gm,'')
  .replace(/^export (async function|function|const) /gm,'$1 ').replace('export default {','return {');
 const noop=()=>false,worker={fetch:async()=>new Response(null,{status:204})};
 const upstream={fetch:async()=>new Response('<html><head></head><body><main>existing payment center</main></body></html>',{headers:{'content-type':'text/html'}})};
 const app=new Function('jobPanel','continueJob','attachOwnedJobPanel','isProductionNextLvEnabled',
  'isGwsAlbumsPage','gwsAlbumsPage','myMmdWebflowPage','isEmsAlbumsPage','emsAlbumsPage','myMmdMembershipWorlds',
  'currentWorker','isMyMmdOrdersPage','proxyMyMmdOrdersPage','isMyMmdPrivateTeaserViewerPath','myMmdPrivateTeaserViewerPage',
  'MY_MMD_BANGKOK_BOARD_URL','MY_MMD_BRAND_LOGO_URL','myMmdSessionPanel','isMyMmdBlackCardPayment','myMmdBlackCardPaymentPage','globalThis',source)(
  async()=>'',()=>{},attachOwnedJobPanel,()=>true,noop,()=>{},()=>{},noop,()=>{},()=>'',worker,noop,()=>{},noop,()=>{},
  '/board.webp','/logo.webp',()=>'',noop,()=>{},upstream);
 const env={MY_MMD_VFINAL_PREVIEW_RELEASE:'d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45'};
 const out=await app.fetch(new Request('https://www.mmdbkk.com/my-mmd/payments'),env,{});
 const html=await out.text();assert.equal(out.status,200);assert.match(html,/existing payment center/);assert.match(html,/mmd-owned-job-panel-loader/);
 const old=await app.fetch(new Request('https://www.mmdbkk.com/my-mmd/payments?view=job_history'),env,{});
 assert.doesNotMatch(await old.text(),/mmd-owned-job-panel-loader/);
});
