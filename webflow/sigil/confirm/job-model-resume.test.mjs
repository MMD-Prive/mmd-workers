import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {runInNewContext} from "node:vm";

const entry=readFileSync(new URL("./job-model-web-v2.js",import.meta.url),"utf8").split("/* script:")[0];
const path="https://example.test/sigil/confirm/job-model";
for(const lang of ["th","en"]) for(const cause of ["missing","expired"]){
  test(lang+" "+cause+" requires one gesture and restores the same job once",async()=>{
    const store=new Map(),ops=[],redirects=[];
    let button;
    function load(url){
      const context={
        URL,AbortSignal,location:new URL(url),
        history:{replaceState:(_,__,next)=>context.location=new URL(next)},
        sessionStorage:{getItem:k=>store.get(k),setItem:(k,v)=>store.set(k,v),removeItem:k=>store.delete(k)},
        document:{head:{append(){}},body:{append(){}},documentElement:{lang},querySelector:()=>null,
          createElement:tag=>tag==="button"?(button={style:{}}):{style:{},dataset:{},append(){}}},
        window:{liff:{init:async()=>{},getIDToken:()=>cause==="missing"?null:"expired",login:x=>redirects.push(x.redirectUri)},dispatchEvent(){}},
        CustomEvent:class{},fetch:async(_,options)=>{
          const {op}=JSON.parse(options.body);
          ops.push(op);
          return op==="config"?Response.json({ok:true,liffId:"fixture"}):Response.json({ok:false},{status:401});
        }
      };
      runInNewContext(entry+"globalThis.web=web;})();",context);
      return context;
    }
    const page=load(path+"?t=job-"+lang);
    await assert.rejects(page.web("confirm","job-"+lang),{status:401});
    assert.equal(redirects.length,0);
    for(let i=0;i<2;i++)button.onclick({currentTarget:button});
    assert.deepEqual(redirects,[path]);
    const callback=path+"?code=example&state=example";
    const restored=load(callback).location.searchParams;
    assert.equal(restored.get("t"),"job-"+lang);
    assert.equal(restored.get("lang"),lang);
    assert.equal(load(callback).location.searchParams.has("t"),false);
    assert.deepEqual(ops,cause==="missing"?["config"]:["config","confirm"]);
  });
}
