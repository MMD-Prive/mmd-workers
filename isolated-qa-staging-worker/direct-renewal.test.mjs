import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readFile} from "node:fs/promises";
import {handleSigilMemberEntry, QA_MEMBER_ORIGIN as origin} from "./sigil-member-entry.mjs";

const route = "/member/liff?intent=renew&view=package&world=private";
const env = {
  QA_ENABLED:"true", MY_MMD_QA_MEMBER_SESSION:"true", QA_LIFF_ID:"2012247942-w3oDpgpB",
  QA_LINE_CHANNEL_ID:"2012247942", QA_MEMBER_PAGES:{fetch(){throw Error("unexpected call")}},
  QA_LIFF_PAYMENT_UI:{async fetch(){
    return new Response(await readFile(new URL("./payment-ui/liff-payment/index.html", import.meta.url)), {headers:{"Content-Type":"text/html"}});
  }}
};
const get = (path, options, config=env) => handleSigilMemberEntry(new Request(origin+path,options),config,{});

test("private renewal keeps the fixed destination through LINE callback", async () => {
  for (const path of [route, "/member/liff?liff.state="+encodeURIComponent(route.slice(12))]) {
    const html = await (await get(path)).text();
    assert.match(html,/liff\.js\?renew=1/);
    assert.doesNotMatch(html,/hype|my-mmd\/home/i);
  }
  const script = await (await get("/qa/sigil-member/liff.js?renew=1")).text();
  for (const state of ["login","denied","verified"]) {
    let next;
    await runInNewContext(script,{
      document:{querySelector:()=>({})}, location:{origin,replace:url=>next=url},
      liff:{init:async()=>{},isLoggedIn:()=>state!=="login",login:({redirectUri})=>next=redirectUri,getIDToken:()=>"mock"},
      fetch:async path=>({ok:path==="/qa/sigil-member/session" && state==="verified",status:403})
    });
    assert.equal(next,state==="login"?origin+route:state==="verified"?"/liff-payment/index.html?renew=1":undefined);
  }
});

test("no private fallback for public, unchanged status, no unauthenticated quote",async()=>{
  assert.equal(await get(route.replace("private","public")),null);
  assert.equal(await get("/member/liff?intent=renew"),null);
  assert.equal((await get(route,{}, {...env,QA_ENABLED:"false"})).status,503);
  assert.equal((await get(route,{method:"POST"})).status,405);
  assert.equal((await get("/qa/sigil-member/renewal-offer")).status,401);
  assert.equal((await get("/liff-payment/index.html?renew=1")).status,401);
  assert.doesNotMatch(await (await get("/member/liff?intent=status&world=private")).text(),/renew=1/);
  const html=await (await get("/liff-payment/index.html?renew=1",{headers:{Cookie:"__Host-sigil_qa_liff=mock"}})).text();
  assert.match(html,/<h1>ต่ออายุสมาชิก<\/h1>/);
  assert.match(html,/intent=renew&amp;view=package&amp;world=private/);
  assert.match(html,/id="payment-preview" hidden/);
  assert.match(html,/data-renewal-entry="1"/);
});

test("Renewal uses the 2027 skin and rejects conflicting destinations",async()=>{
  for(const extra of ["&world=public","&intent=signup","&t=signed","&view=checkout","&liff.state=%3Fworld%3Dpublic"])
    assert.equal(await get(route+extra),null);
  const response=await get("/liff-payment/index.html?renew=1",{headers:{Cookie:"__Host-sigil_qa_liff=mock"}});
  const html=await response.text();
  assert.ok(html.includes('data-mmd-app="2027"') && html.includes('alt="SĪGIL SYSTEM"'));
  const nonce=html.match(/<style nonce="([^"]+)"/)[1];
  assert.ok(response.headers.get("content-security-policy").includes("'nonce-"+nonce+"'"));
  assert.ok(!html.includes("/pay/checkout"));
});
