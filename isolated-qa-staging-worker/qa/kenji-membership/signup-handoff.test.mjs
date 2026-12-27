import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {handleKenjiSignupQa,makeKenjiSignupCheckout,signupEntry} from "./signup-handoff.mjs";
import {runSignupContracts} from "./signup-contracts.mjs";
test("Kenji QA membership signup contracts",async()=>{const result=await runSignupContracts({handleKenjiSignupQa,makeKenjiSignupCheckout,signupEntry});assert.equal(result.passed,39);});

const ORIGIN="https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const ROOT="/qa/kenji-membership/signup";
const ENTRY=ORIGIN+"/member/liff?intent=signup&view=signup&world=private";
const KEY="mmd-qa-signup-line-recovery";
const ENV={QA_ENABLED:"true",MY_MMD_QA_MEMBER_SESSION:"true",QA_LIFF_ID:"2012247942-w3oDpgpB",QA_LINE_CHANNEL_ID:"2012247942"};
const refFor=n=>"QA-00000000-0000-4000-8000-"+String(n).padStart(12,"0");
const view=(tier,ref)=>"/qa/kenji-cta/private-new/checkout/"+tier+"?ref="+ref+"&view=receipt";
const plan=tier=>({package_code:tier,amount_thb:tier==="standard"?1199:2999,total_years:tier==="standard"?1:2,bonus_days:tier==="standard"?180:0,ref:null,review_required:false,existing_receipt:null});
function oldPlan(tier){
  const p=plan(tier),ref=refFor(tier==="standard"?101:102);
  return {...p,ref,review_required:true,existing_receipt:{ref,amount_thb:p.amount_thb,total:tier==="standard"?"รวม1ปีครึ่ง":"รวม2ปี",bonus:tier==="standard"?"เพิ่ม180วัน":"เพิ่ม1ปี",view_url:view(tier,ref)}};
}
const quote=plans=>Response.json({ok:true,simulation:true,production_write:false,plans});
const verified=()=>Response.json({ok:true});
const client=await (await handleKenjiSignupQa(new Request(ORIGIN+ROOT+"/client.js"),ENV,{})).text();

// A small DOM/SDK double executes the served client. It never contacts LINE or a payment service.
class Element {
  constructor(tag,events){this.tag=tag;this.events=events;this.children=[];this.textContent="";this.hidden=false;this.disabled=false;this.onclick=null;}
  append(n){this.children.push(n);}
  replaceChildren(...nodes){this.children=nodes;}
  querySelectorAll(tag){return this.children.flatMap(n=>[...(n.tag===tag?[n]:[]),...n.querySelectorAll(tag)]);}
  async click(){if(this.disabled)return;let cancelled=false;const result=await this.onclick?.({preventDefault(){cancelled=true;}});if(this.tag==="a"&&this.href&&result!==false&&!cancelled)this.events.push({kind:"navigate",method:"GET",url:this.href});}
  text(){return [this.textContent,...this.children.map(n=>n.text())].join("\n");}
}
async function clientPage({storage=new Map(),logged=true,href=ENTRY,reply,script=client,inClient=false,dataset={}}={}){
  const events=[],calls=[];
  const els={main:{dataset},"#art":new Element("div",events),"#heading":new Element("h2",events),"#signup-status":new Element("p",events),"#signup-plans":new Element("div",events),"#signup-result":new Element("div",events)};
  const context=vm.createContext({URL,Intl,
    document:{querySelector:q=>els[q],createElement:tag=>new Element(tag,events)},
    sessionStorage:{getItem:k=>storage.get(k)??null,setItem:(k,v)=>storage.set(k,String(v)),removeItem:k=>storage.delete(k)},
    location:{origin:ORIGIN,href,replace:url=>events.push({kind:"replace",url})},
    liff:{init:async()=>{},isLoggedIn:()=>logged,isInClient:()=>inClient,getIDToken:()=>logged?"fixture-token":null,
      logout:()=>{logged=false;events.push({kind:"logout"});},login:opts=>events.push({kind:"login",url:opts.redirectUri})},
    fetch:async(path,init)=>{calls.push({path,method:init.method,body:JSON.parse(init.body)});if(!reply)throw Error("unexpected mock request");return reply(path,init,calls.length);}
  });
  await vm.runInContext(script,context);
  return {context,storage,events,calls,status:els["#signup-status"],plans:els["#signup-plans"],result:els["#signup-result"]};
}

test("existing receipt cards preserve terms and navigate by GET without calling signup start",async()=>{
  const rows=[oldPlan("standard"),oldPlan("premium")],snapshot=JSON.stringify(rows);
  const page=await clientPage({reply:path=>{if(path==="/member/api/liff/start")return verified();assert.equal(path,ROOT+"/quote");return quote(rows);}});
  assert.equal(page.plans.querySelectorAll("button").length,0);
  const links=page.plans.querySelectorAll("a");
  assert.equal(links.length,2);
  assert.match(page.plans.text(),/ข้อเสนอปัจจุบัน · 1,199 บาท \/ 1 ปี \+ 180 วัน/);
  assert.match(page.plans.text(),/ข้อเสนอปัจจุบัน · 2,999 บาท \/ 2 ปี/);
  assert.match(page.plans.text(),/ตามรายการเดิม · 1,199 บาท · รวม1ปีครึ่ง · เพิ่ม180วัน/);
  assert.match(page.plans.text(),/ตามรายการเดิม · 2,999 บาท · รวม2ปี · เพิ่ม1ปี/);
  for(let i=0;i<links.length;i++){assert.equal(links[i].href,rows[i].existing_receipt.view_url);await links[i].click();}
  assert.deepEqual(page.events,rows.map(p=>({kind:"navigate",method:"GET",url:p.existing_receipt.view_url})));
  assert.deepEqual(page.calls.map(c=>c.path),["/member/api/liff/start",ROOT+"/quote"]);
  assert.equal(JSON.stringify(rows),snapshot);
});

test("existing receipt links reject external URLs, wrong package paths and altered refs",async()=>{
  const base=oldPlan("standard");
  for(const invalid of [
    {...base,existing_receipt:{...base.existing_receipt,view_url:"https://example.invalid/"}},
    {...base,existing_receipt:{...base.existing_receipt,view_url:view("premium",base.ref)}},
    {...base,existing_receipt:{...base.existing_receipt,ref:refFor(999)}},
    {...base,ref:"QA-bad",existing_receipt:{...base.existing_receipt,ref:"QA-bad",view_url:view("standard","QA-bad")}},
  ]){
    const page=await clientPage({reply:path=>path==="/member/api/liff/start"?verified():quote([invalid])});
    assert.equal(page.plans.querySelectorAll("a").length,0);
    assert.equal(page.plans.querySelectorAll("button").length,0);
    assert.deepEqual(page.events,[]);
    assert.equal(page.calls.some(c=>c.path===ROOT+"/start"),false);
  }
});

test("a new plan is created only by a click and refresh replaces its button with the saved GET link",async()=>{
  let created=false;
  const saved={...plan("standard"),ref:refFor(201),existing_receipt:{ref:refFor(201),amount_thb:1199,total:"1 ปี",bonus:"เพิ่ม 180 วัน",view_url:view("standard",refFor(201))}};
  const page=await clientPage({reply:path=>{
    if(path==="/member/api/liff/start")return verified();
    if(path===ROOT+"/quote")return quote([created?saved:plan("standard"),plan("premium")]);
    assert.equal(path,ROOT+"/start");created=true;return Response.json({ok:true,simulation:true,production_write:false,receipt:saved});
  }});
  assert.equal(created,false);assert.equal(page.plans.querySelectorAll("button").length,2);
  await page.plans.querySelectorAll("button")[0].click();
  assert.equal(page.calls.filter(c=>c.path===ROOT+"/start").length,1);
  assert.equal(page.plans.querySelectorAll("button").length,1);
  assert.equal(page.plans.querySelectorAll("a").length,1);
  await page.plans.querySelectorAll("a")[0].click();
  assert.equal(page.calls.filter(c=>c.path===ROOT+"/start").length,1);
  assert.deepEqual(page.events,[{kind:"navigate",method:"GET",url:saved.existing_receipt.view_url}]);
});

test("expired LINE recovery still makes one fresh login and resumes signup quote without a payment retry",async()=>{
  const failed=await clientPage({reply:()=>Response.json({ok:false,reason:"token_expired"},{status:403})});
  assert.match(failed.status.textContent,/เซสชัน LINE หมดอายุ/);assert.deepEqual(failed.events,[]);
  await failed.plans.querySelectorAll("button")[0].click();
  assert.equal(failed.storage.get(KEY),"pending");
  assert.deepEqual(failed.events,[{kind:"logout"},{kind:"replace",url:ENTRY}]);
  const clean=await clientPage({storage:failed.storage,logged:false});
  assert.equal(clean.storage.get(KEY),"attempted");assert.deepEqual(clean.events,[{kind:"login",url:ENTRY}]);
  const callback=await clientPage({storage:failed.storage,href:ENTRY+"&code=fixture&state=fixture",reply:path=>path==="/member/api/liff/start"?verified():quote([oldPlan("standard"),oldPlan("premium")])});
  assert.equal(callback.storage.has(KEY),false);assert.equal(callback.status.textContent,"ยืนยันบัญชีทดสอบแล้วครับ");
  assert.equal(callback.plans.querySelectorAll("a").length,2);assert.equal(callback.plans.querySelectorAll("button").length,0);
  assert.deepEqual(callback.calls.map(c=>c.path),["/member/api/liff/start",ROOT+"/quote"]);
  const cancelled=await clientPage({storage:new Map([[KEY,"attempted"]]),logged:false,href:ENTRY+"&error=access_denied&state=fixture"});
  assert.match(cancelled.status.textContent,/การยืนยัน LINE ยังไม่สำเร็จ/);assert.deepEqual(cancelled.events,[]);assert.equal(cancelled.calls.length,0);
});

const screens=await (await handleKenjiSignupQa(new Request(ORIGIN+ROOT+"/client.js?v=22"),ENV,{})).text();
for(const mode of ["signup","status"])for(const world of ["public","private"]){
  test("in-LINE expiry preserves "+mode+" "+world+" on tap without replaying payment",async()=>{
    const query="?intent="+mode+"&view="+(mode==="status"?"overview":"signup")+"&world="+world;
    const tier=world==="public"?"mmd_member":"premium";
    const storage=new Map([["kenji-line-"+world+"-tier",tier]]);
    const page=await clientPage({script:screens,inClient:true,storage,dataset:{mode,world},
      href:ORIGIN+"/member/liff"+query+"&code=fixture&state=fixture",
      reply:()=>Response.json({ok:false,reason:"token_expired"},{status:403})});
    await new Promise(resolve=>setImmediate(resolve));
    assert.deepEqual(page.events,[]);
    const links=page.plans.querySelectorAll("a");
    assert.equal(links.length,1);
    await links[0].click();
    const url="https://liff.line.me/2012247942-w3oDpgpB/"+query;
    assert.deepEqual(page.events,[{kind:"navigate",method:"GET",url}]);
    assert.equal(signupEntry(new URL(ORIGIN+"/member/liff?liff.state="+encodeURIComponent("/"+query)),mode==="status"),
      mode==="signup"&&world==="private"?"signup":world);
    assert.equal(storage.get("kenji-line-"+world+"-tier"),tier);
    assert.deepEqual(page.calls.map(c=>c.path),["/member/api/liff/start"]);
  });
}
