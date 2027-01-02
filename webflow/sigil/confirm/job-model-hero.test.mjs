import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source=fs.readFileSync(new URL("./job-model-web-v2.js",import.meta.url),"utf8");
const script=source.slice(source.indexOf("const journey = (() =>"),source.indexOf("  let panel;",source.indexOf("const journey = (() =>")));
for (const theme of ["curated","private"]) test(theme+" renders the signed current response without QA metadata",async()=>{
  const hero={dataset:{},offsetWidth:390,style:{setProperty(_,bg){hero.bg=bg;}},querySelector:()=>({})};
  const root={dataset:{etaSession:"job-a",confirmSurface:theme},querySelector:()=>hero};
  const document={currentScript:{src:"https://example.org/assets/job-model-web-v2.js",dataset:{}},
    getElementById:id=>id==="mmd-model-confirm-v15"?root:null,documentElement:{lang:"en"}};
  const journey=vm.runInNewContext(script+"\njourney",{document,URL,Image:class{async decode(){}},ResizeObserver:class{observe(){}}});
  const check=async n=>{
    await new Promise(resolve=>setImmediate(resolve));
    assert.equal(hero.dataset.tartStep,String(n));
    assert.ok(hero.bg.includes("assets/qa4049/art/"+(theme==="private"?"SIGIL":"CURATED")+"/0"+n+"-"));
  };
  await check(1);
  const ui={box:hero,status:{}};
  const current=(state,status)=>({session:{session_id:"job-a",normalized_state:state},eta:{status}});
  for (const [state,status,n] of [["confirmed",null,2],["en_route","missing",3],["nearby","active",4],
    ["arrived",null,5],["final_payment_pending",null,5],["work_started",null,6],["work_finished",null,7],["separated",null,7]]) {
    journey.display(current(state,status),ui);
    await check(n);
  }
  assert.throws(()=>journey.display({session:{session_id:"other",normalized_state:"confirmed"}},ui));
  await check(7);
});
