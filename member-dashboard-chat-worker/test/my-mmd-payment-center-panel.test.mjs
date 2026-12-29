import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {ownedJobPanelScript} from '../src/payment-center-panel.mjs';
import {ownedJobLinkScript} from '../src/payment-center-link.mjs';

test('center clears a previous account and ignores a late receipt on window switch',async()=>{
 const events={},win={},requests=[];let focused=true;
 class El{constructor(tag){this.tag=tag;this.children=[];this.style={};this.isConnected=false}
  setAttribute(){} append(...xs){for(const x of xs){x.isConnected=true;this.children.push(x)}}
  replaceChildren(...xs){this.children=[];this.append(...xs)}}
 const main=new El('main');main.isConnected=true;
 const doc={visibilityState:'visible',hasFocus:()=>focused,readyState:'complete',body:new El('body'),
  querySelector:s=>s==='main'?main:null,createElement:t=>new El(t),addEventListener:(n,f)=>events[n]=f};
 const ctx={document:doc,location:{pathname:'/my-mmd/payments'},AbortController,
  window:{addEventListener:(n,f)=>win[n]=f},MutationObserver:class{constructor(f){this.f=f}observe(){}},
  fetch:()=>new Promise(resolve=>requests.push(resolve))};
 vm.runInNewContext(ownedJobPanelScript,ctx);assert.equal(requests.length,1);
 const panel=main.children[0];assert.equal(panel.children[1].textContent,'กำลังตรวจสอบรายการ');
 focused=false;win.blur();assert.equal(panel.children.length,0);
 requests[0]({ok:true,json:async()=>({ok:true,items:[{date:'2026-01-01'}]})});
 await new Promise(resolve=>setImmediate(resolve));assert.equal(panel.children.length,0);
 focused=true;win.focus();assert.equal(requests.length,2);
 const row={date:'2026-01-02',total:100,received:0,paid:0,credit:0,left:100};
 requests[1]({ok:true,json:async()=>({ok:true,items:[row]})});
 await new Promise(resolve=>setImmediate(resolve));
 assert.match(panel.children[1].children[0].textContent,/2026-01-02/);
 for (const clearEvent of [win.storage,win.popstate,win.hashchange,events['mmd:liff:session-changing']]) {
  clearEvent();assert.equal(panel.children.length,0);
  win.focus();const next=requests.at(-1);
  next({ok:true,json:async()=>({ok:true,items:[row]})});
  await new Promise(resolve=>setImmediate(resolve));
  assert.match(panel.children[1].children[0].textContent,/2026-01-02/);
 }
 doc.visibilityState='hidden';events.visibilitychange();assert.equal(panel.children.length,0);
 doc.visibilityState='visible';events.visibilitychange();assert.equal(requests.length,7);
 requests[6]({ok:false,status:401});await new Promise(resolve=>setImmediate(resolve));
 assert.equal(panel.children[1].textContent,'ยังอ่านรายการไม่ได้ กรุณาลองอีกครั้ง');
});
test('V Final payment entry opens the existing canonical center',()=>{
 let click,redirect='',prevented=false;
 const doc={addEventListener:(event,fn)=>{if(event==='click')click=fn}};
 vm.runInNewContext(ownedJobLinkScript,{document:doc,location:{assign:p=>redirect=p}});
 const anchor={closest:s=>s==='[data-fold="work"]'?{}:null};
 click({target:{closest:()=>anchor},preventDefault(){prevented=true}});
 assert.equal(redirect,'/my-mmd/payments');assert.equal(prevented,true);
});
