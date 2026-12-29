import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {ownedJobPanelScript} from '../src/payment-center-panel.mjs';
import {ownedJobLinkScript} from '../src/payment-center-link.mjs';
const flush=()=>new Promise(resolve=>setImmediate(resolve));

test('center clears stale data on switch and checks owner before showing receipts',async()=>{
 const events={},win={},requests=[];let focused=true;
 class El{constructor(tag){this.tag=tag;this.children=[];this.style={};this.isConnected=false}setAttribute(){} append(...xs){for(const x of xs){x.isConnected=true;this.children.push(x)}} replaceChildren(...xs){this.children=[];this.append(...xs)}}
 const main=new El('main');main.isConnected=true;
 const document={cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),visibilityState:'visible',hasFocus:()=>focused,readyState:'complete',body:new El('body'),querySelector:s=>s==='main'?main:null,createElement:t=>new El(t),addEventListener:(n,f)=>events[n]=f};
 const ctx={document,location:{pathname:'/my-mmd/payments'},AbortController,window:{addEventListener:(n,f)=>win[n]=f},MutationObserver:class{observe(){}},fetch:(path,opts)=>new Promise(resolve=>requests.push({path,opts,resolve}))};
 vm.runInNewContext(ownedJobPanelScript,ctx);const panel=main.children[0];assert.equal(requests[0].path,'/api/member/app/receipt-owner');
 focused=false;win.blur();assert.equal(panel.children.length,0);
 requests[0].resolve({ok:true,json:async()=>({ok:true,binding:'a'.repeat(64)})});await flush();assert.equal(panel.children.length,0);
 focused=true;win.focus();requests[1].resolve({ok:true,json:async()=>({ok:true,binding:'a'.repeat(64)})});await flush();
 assert.equal(requests[2].path,'/api/member/app/owned-job-receipts');assert.equal(requests[2].opts.headers['x-mmd-owner-binding'],'a'.repeat(64));
 requests[2].resolve({ok:true,json:async()=>({ok:true,items:[{date:'2026-01-02',total:100,received:0,paid:0,credit:0,left:100}]})});await flush();
 assert.equal(requests[3].path,'/api/member/app/receipt-owner');
 requests[3].resolve({ok:false});await flush();assert.equal(panel.children[1].textContent,'ยังอ่านรายการไม่ได้ กรุณาลองอีกครั้ง');
 for(const clear of [win.storage,win.popstate,win.hashchange,events['mmd:liff:session-changing']]){clear();assert.equal(panel.children.length,0)}
});
test('existing payment menu opens V Final for a verified session',()=>{
 let click,destination='',prevented=false,stopped=false;
 const document={addEventListener:(event,fn)=>{if(event==='click')click=fn}};
 vm.runInNewContext(ownedJobLinkScript,{document,RT:{rt:{session:'ok'},PAGES:{'owned-job-receipts':()=>{}}},world:'sigil',go:(id,world)=>destination=id+':'+world});
 const anchor={closest:s=>s==='[data-fold="work"]'?{}:null};
 click({target:{closest:()=>anchor},preventDefault(){prevented=true},stopImmediatePropagation(){stopped=true}});
 assert.equal(destination,'owned-job-receipts:sigil');assert.equal(prevented,true);assert.equal(stopped,true);
});

test('payment panel clears if marker changes during final ownership check',async()=>{
 const requests=[];
 class El{constructor(){this.children=[];this.style={};this.isConnected=false}setAttribute(){} append(...xs){for(const x of xs){x.isConnected=true;this.children.push(x)}} replaceChildren(...xs){this.children=[];this.append(...xs)}}
 const main=new El();main.isConnected=true;
 const document={cookie:'__Host-mmd-account-epoch='+'a'.repeat(32),visibilityState:'visible',hasFocus:()=>true,readyState:'complete',body:new El(),querySelector:s=>s==='main'?main:null,createElement:()=>new El(),addEventListener(){}};
 const ctx={document,location:{pathname:'/my-mmd/payments'},AbortController,window:{addEventListener(){}},MutationObserver:class{observe(){}},fetch:(path,opts)=>new Promise(resolve=>requests.push({path,opts,resolve}))};
 vm.runInNewContext(ownedJobPanelScript,ctx);
 requests[0].resolve({ok:true,json:async()=>({ok:true,binding:'a'.repeat(64)})});await flush();
 requests[1].resolve({ok:true,json:async()=>({ok:true,items:[{date:'2026-01-02',total:100,received:0,paid:0,credit:0,left:100}]})});await flush();
 document.cookie='__Host-mmd-account-epoch='+'b'.repeat(32);
 requests[2].resolve({ok:true,json:async()=>({ok:true,binding:'a'.repeat(64)})});await flush();
 assert.equal(main.children[0].children.length,0);
});
