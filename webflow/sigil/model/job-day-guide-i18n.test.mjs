import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";
import {JSDOM} from "jsdom";
const ack=readFileSync(new URL("./job-day-direct-first-gate-v1.js",import.meta.url),"utf8");
const guide=readFileSync(new URL("./job-day-guide-webflow-20270102.fixture.html",import.meta.url),"utf8");
const gate=readFileSync(new URL("../confirm/model-direct-first-job-gate-v1.js",import.meta.url),"utf8");
const runtime=readFileSync(new URL("../confirm/job-model-runtime-v1.js",import.meta.url),"utf8");

function render(lang, direct=true){
  const dom=new JSDOM('<!doctype html><html lang="th"><body>'+guide+'</body></html>',{url:"https://www.mmdbkk.com/rules/model/private/job-day?"+(direct?"source=direct_first_job&t=synthetic-job-token&":"")+"lang="+lang,runScripts:"outside-only",pretendToBeVisual:true});
  const {window:w}=dom, calls=[];
  w.fetch=async (...args)=>{calls.push(args);return {status:500,ok:false,json:async()=>({error:"mock_failure"})};};
  w.eval(ack);
  return {dom,w,root:w.document.getElementById("mmd-jobday-v2"),calls};
}
test("actual approved guide body has English text across all visible guide and care sections",()=>{
 const {dom,w,root,calls}=render("en");
 try {
   assert.equal(w.document.documentElement.lang,"en");
   assert.match(root.querySelector(".mjd2-intro h2").textContent,/four moments/);
   for(const node of [root,w.document.getElementById("mmdNext")]){
    const walker=w.document.createTreeWalker(node,4);let n;
    while((n=walker.nextNode())) {
      if(n.parentElement?.closest("script,style,[data-mmd-guide-language]"))continue;
      assert.doesNotMatch(n.nodeValue,/\p{Script=Thai}/u,"untranslated text: "+n.nodeValue);
    }
   }
   assert.match(w.document.getElementById("mmdNext").textContent,/call 191 first/);
   assert.equal(calls.length,0);
 }finally{dom.window.close();}
});
test("direct English guide stays on the exact job; only final acknowledgement posts",async()=>{
 const {dom,root,calls,w}=render("en");
 try{
   assert.equal(root.querySelector(".mjd2-hero .mjd2-btn-primary").getAttribute("href"),"#job-flow");
   assert.equal(root.querySelector(".mjd2-sticky a:first-child").getAttribute("href"),"#job-flow");
   assert.equal(root.querySelector(".mjd2-sticky a:last-child").getAttribute("href"),"#first-job-guide-ack");
   assert.equal(root.querySelector(".mjd2-hub .mjd2-btn-primary").getAttribute("href"),"#first-job-guide-ack");
   const button=root.querySelector(".mjd2-final .mjd2-btn-primary");
   assert.equal(button.textContent,"I’ve read and understood the guide");
   assert.equal(calls.length,0);
   button.dispatchEvent(new w.Event("click",{bubbles:true,cancelable:true}));
   await new Promise(resolve=>setImmediate(resolve));
   assert.equal(calls.length,1);
   assert.equal(calls[0][0],"https://mmdbkk.com/v1/model/direct-job-gate/ack");
   assert.deepEqual(JSON.parse(calls[0][1].body),{t:"synthetic-job-token",completed:true,rules_version:"job-day-v2"});
   assert.match(root.querySelector("[data-direct-first-job-ack-state]").textContent,/try again/i);
 }finally{dom.window.close();}
});
test("Thai and Chinese-job English fallback preserve the chosen guide experience",()=>{
 const t=render("th"),z=render("zh");
 try {
  assert.match(t.root.querySelector(".mjd2-intro h2").textContent,/4 จังหวะ/);
  assert.equal(t.root.querySelector(".mjd2-final .mjd2-btn-primary").textContent,"ฉันอ่านและเข้าใจแล้ว");
  assert.equal(z.root.querySelector(".mjd2-final .mjd2-btn-primary").textContent,"I’ve read and understood the guide");
  assert.match(z.root.querySelector("[data-mmd-guide-language]").textContent,/return to Chinese/);
  assert.equal(t.calls.length+z.calls.length,0);
 }finally{t.dom.window.close();z.dom.window.close();}
});
test("normal visits do not issue a direct-job ACK and MY MODEL links use model mini-app",()=>{
 const {dom,root,calls}=render("en",false);
 try{
  assert.equal(root.querySelector("[data-direct-first-job-ack]"),null);
  assert.match(root.querySelector(".mjd2-hero .mjd2-btn-primary").href,/2010864854-N34SgCqq\/\?lang=en/);
  assert.equal(calls.length,0);
 }finally{dom.window.close();}
});
test("gate propagates language on guide URL, never inside the strict signed return_to",()=>{
 const src=gate.match(/function gateUrl\(body, token, guideLang = lang\(\)\) \{[\s\S]*?\n  \}/)[0];
 const f=runInNewContext(src+";gateUrl",{URL,lang:()=>"en",modelReturnTo:t=>"/sigil/confirm/job-model?t="+encodeURIComponent(t)});
 const u=new URL(f({rules_url:"/rules/model/private/job-day",rules_version:"job-day-v2"},"synthetic-job-token"),"https://mmdbkk.com");
 assert.equal(u.searchParams.get("lang"),"en");
 const back=new URL(u.searchParams.get("return_to"),"https://mmdbkk.com");
 assert.deepEqual([...back.searchParams.keys()],["t"]);assert.equal(back.searchParams.get("t"),"synthetic-job-token");
 assert.match(runtime,/t\.searchParams\.set\("lang",\["th","en","zh"\]\.includes\(L\)\?L:"th"\)/);
 assert.match(runtime,/Read first-job guide/);
});
