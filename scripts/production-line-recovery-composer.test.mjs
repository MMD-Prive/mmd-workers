import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFile} from "node:fs/promises";
import {createHash,webcrypto} from "node:crypto";
import {join} from "node:path";
import {compose,pins,rewritePages,rewriteHome,rewriteVerifierSource} from "./production-line-recovery-composer.mjs";
const fixture=JSON.parse(await readFile(new URL("./fixtures/production-line-recovery/v622-v868.json",import.meta.url),"utf8"));
const maintainedVerifier=await readFile(new URL("../member-pages-worker/src/line-id-token-verification.js",import.meta.url),"utf8");
const liveDir=process.env.MMD_LINE_RECOVERY_LIVE_DIR;
function sha(value) { return createHash("sha256").update(value).digest("hex"); }

function cut(source, start, end) {
  const from=source.indexOf(start), to=source.indexOf(end,from+start.length);
  assert.ok(from>=0 && to>from, "Expected source excerpt: "+start);
  return source.slice(from,to);
}

function fixturePages() {
  return fixture.verifier+'  __name(verifyLineIdToken3, "verifyLineIdToken");\nfunction renderShell(config, nonce) {\n'+Object.values(fixture.signupBlocks).join("\n")+'\n}\n__name(renderShell, "renderShell");\n';
}

function verifierFrom(source, maintained=false) {
  const context={URLSearchParams,Request,Response,AbortController,setTimeout,clearTimeout,Date,
    approvedLineChannelIds3:env=>env.channels||[],approvedLineChannelIds:env=>env.channels||[],
    LINE_VERIFY_URL3:"https://api.line.me/oauth2/v2.1/verify",LINE_VERIFY_URL:"https://api.line.me/oauth2/v2.1/verify",
    VERIFY_TIMEOUT_MS3:5000,VERIFY_TIMEOUT_MS:5000,
    fetch:()=>{throw Error("Unexpected network");}};
  vm.createContext(context);
  const code=maintained?source.replace(/^import .*\n/,"").replace("export async function","async function"):source;
  vm.runInContext(code+"\nglobalThis.verify="+(maintained?"verifyLineIdToken":"verifyLineIdToken3")+";",context);
  return context.verify;
}

function memoryStorage() {
  const values=new Map();
  return {values,getItem:key=>values.get(key)||null,setItem:(key,value)=>values.set(key,String(value)),removeItem:key=>values.delete(key)};
}

function browserHarness(code,{home=false,href="https://mmdbkk.com/member/liff?intent=signup&world=private&view=signup&ref=saved-ref",storage=memoryStorage(),inClient=false,logged=true,token="opaque-old",response=()=>Response.json({ok:false,error:{code:"LINE_ID_TOKEN_EXPIRED"}},{status:401}),existing=false}={}) {
  const events={requests:[],login:[],logout:0,open:[],replace:[],assign:[],messages:[],profile:0,catalog:0,plans:0,render:[],history:[]};
  class Element {
    constructor(){this.children=[];this.dataset={};this.hidden=false;this.disabled=false;this.textContent="";this.listeners={};this.classList={add(){},remove(){}};}
    replaceChildren(...items){this.children=[...items];}
    append(...items){this.children.push(...items);}
    addEventListener(name,handler){this.listeners[name]=handler;}
    querySelectorAll(){return this.children.filter(x=>x instanceof Element);}
    async click(){if(!this.disabled)await this.listeners.click?.();}
  }
  const ids=new Map();const node=id=>{if(!ids.has(id))ids.set(id,new Element());return ids.get(id);};
  const document={getElementById:node,createElement:()=>new Element(),querySelectorAll:()=>[]};
  let current=new URL(href);const location={get href(){return current.href;},get origin(){return current.origin;},get search(){return current.search;},get hash(){return current.hash;},replace:url=>events.replace.push(String(url)),assign:url=>events.assign.push(String(url)),reload:()=>{events.replace.push("reload");}};
  const liff={init:async()=>{},isLoggedIn:()=>logged,isInClient:()=>inClient,getIDToken:()=>token,
    logout:()=>{events.logout++;logged=false;},login:async value=>{events.login.push(value);},openWindow:value=>{events.open.push(value);}};
  const fetch=async(path,init={})=>{events.requests.push({path,method:init.method||"GET",body:init.body?JSON.parse(init.body):undefined});return response(path,init);};
  const window={location,liff,history:{replaceState:(_a,_b,url)=>{current=new URL(url,current);events.history.push(current.href);}},addEventListener:()=>{}};
  const context={console,URL,URLSearchParams,Date,AbortController,setTimeout,clearTimeout,Promise,document,window,location,sessionStorage:storage,fetch,
    CONFIG:{intent:"signup",view:"signup",liffId:"2010862595-yT4DCEMc",startEndpoint:"/member/api/liff/start",stagingScenario:"",promoCode:"",campaign:""},
    config:{liffId:"2010862595-yT4DCEMc",entryPath:"/my-mmd/entry",switchAccount:false,startDeadline:30000,profileDeadline:10000},
    actions:node("actions"),signupPackages:node("signup-packages"),signupLineEntry:node("signup-line-entry"),
    appEntered:false,welcomeContextPromise:Promise.resolve(false),existingProfilePromise:Promise.resolve(null),
    customerLoading:{waitFor:async fn=>fn()},memberApiFetch:fetch,
    readProfile:async()=>{events.profile++;return existing?{member_resolved:true}:null;},
    resolveInitialWelcomeContext:async()=>false,hydrateMemberHome:()=>{},
    readSignupCatalog:()=>{events.catalog++;},renderPrivateSignupPackages:()=>{events.plans++;},
    show:message=>events.messages.push(message),showTemporaryError:message=>events.messages.push(message),
    safeDiagnosticCode:value=>value,render:value=>events.render.push(value),setBusy:value=>{context.busy=value;},
    canonicalSigilPaymentUrl:()=>"",verifiedCheckoutUrl:()=>""};
  vm.createContext(context);
  const exports=home?"{verify,beginLineRecovery,lineRecoveryState}":"{boot,call,enterSignupDirect,purchasePrivateMembership,purchasePublicMembership,lineRecoveryState,lineRecoveryEntry}";
  vm.runInContext(code+"\nglobalThis.client="+exports+";",context);
  return {context,events,storage,ids,node,client:context.client,async settle(){for(let n=0;n<8;n++)await new Promise(resolve=>setImmediate(resolve));}};
}

function signupCode(source) {
  const body=cut(source,"function renderShell(config, nonce) {",'\n__name(renderShell, "renderShell");');
  return body.slice(body.indexOf("{")+1,body.lastIndexOf("}"));
}

function homeCode(source) {
  return cut(source,"const client = String.raw`","`;\n").slice("const client = String.raw`".length);
}
const patchedPages=rewritePages(fixturePages());
const patchedHome=rewriteHome(fixture.homeClient);

function runTests() {
  test("bounded source excerpts retain exact active module provenance and reject baseline drift",()=>{
    assert.equal(fixture.pagesHash,pins.pages.before);assert.equal(fixture.homeHash,pins.dashboard.before);
    for(const [key,value] of Object.entries({verifier:fixture.verifier,start:fixture.start,...fixture.signupBlocks,homeClient:fixture.homeClient}))assert.equal(sha(value),fixture.excerpts[key]);
    assert.throws(()=>compose("pages",pins.pages.version,fixturePages()),/baseline changed/);
    assert.throws(()=>compose("dashboard","another-version",fixture.homeClient),/baseline changed/);
    assert.throws(()=>rewriteHome(fixture.homeClient+fixture.homeClient),/anchor/);
    assert.throws(()=>rewritePages(fixturePages().replace("async function verifyLineIdToken3","async function wrongVerifier")),/region/);
  });

  test("active and maintained verifiers classify only server-established expiration; every rejection stays unauthenticated",async()=>{
    const liveVerifier=cut(patchedPages,"  async function verifyLineIdToken3","  __name(verifyLineIdToken3");
    assert.equal(maintainedVerifier,rewriteVerifierSource(fixture.maintainedVerifier),"maintained source matches the reviewed classifier");
    for(const verify of [verifierFrom(liveVerifier),verifierFrom(maintainedVerifier,true)]){
      const invoke=async(factory,channels=["2010862595"])=>verify("opaque-untrusted",{channels,LINE_ID_TOKEN_VERIFIER:{fetch:async request=>{
        assert.equal(new URL(request.url).href,"https://api.line.me/oauth2/v2.1/verify");
        const body=new URLSearchParams(await request.text());assert.equal(body.get("id_token"),"opaque-untrusted");assert.ok(channels.includes(body.get("client_id")));
        return factory(body.get("client_id"));
      }}});
      for(const description of ["Invalid IdToken.","Invalid IdToken Issuer.","Invalid IdToken Audience.","Invalid IdToken Subject Identifier."]){
        const result=await invoke(()=>Response.json({error:"invalid_request",error_description:description},{status:400}));
        assert.equal(result.ok,false);assert.equal(result.code,"LINE_ID_TOKEN_INVALID");assert.equal(result.sub,undefined);
      }
      for(const factory of [
        ()=>Response.json({error:"invalid_request",error_description:"IdToken expired."},{status:400}),
        ()=>Response.json({sub:"verified-sub",aud:"2010862595",exp:Math.floor(Date.now()/1000)-30})
      ]){const result=await invoke(factory);assert.equal(result.code,"LINE_ID_TOKEN_EXPIRED");assert.equal(result.status,401);assert.equal(result.ok,false);assert.equal(result.sub,undefined);}
      for(const payload of [{sub:"other",aud:"unapproved",exp:1},{sub:"",aud:"2010862595",exp:1},{sub:"other",aud:"2010862595",exp:0}]){
        assert.equal((await invoke(()=>Response.json(payload))).code,"LINE_ID_TOKEN_INVALID");
      }
      assert.equal((await invoke(()=>Response.json({error:"invalid_request",error_description:"IdToken expired."},{status:503}))).code,"LINE_ID_TOKEN_INVALID");
      assert.equal((await invoke(()=>{throw Error("network");})).code,"LINE_VERIFY_FAILED");
      assert.equal((await invoke(()=>{const e=Error("abort");e.name="AbortError";throw e;})).code,"LINE_VERIFY_TIMEOUT");
      assert.equal((await invoke(()=>{throw Error("must not call");},[])).code,"LINE_CHANNEL_NOT_CONFIGURED");
      const success=await invoke(channel=>channel==="2010862595"?Response.json({error:"invalid_request",error_description:"IdToken expired."},{status:400}):Response.json({sub:"verified-backup",aud:channel,exp:Math.floor(Date.now()/1000)+900}),["2010862595","2011691294"]);
      assert.equal(success.ok,true);assert.equal(success.sub,"verified-backup");
    }
  });

  test("active start function returns expiry before identity, session, gateway or payment writes",async()=>{
    let forbidden=0;
    const stop=()=>{forbidden++;throw Error("Forbidden post-verification work");};
    const context={Request,Response,Date,verifyLineIdToken3:async()=>({ok:false,status:401,code:"LINE_ID_TOKEN_EXPIRED",message:"expired"}),
      requireSameOrigin5:()=>null,hasFoundationBindings3:()=>true,getLiffGatewayStore3:()=>({}),readJson9:async r=>({ok:true,body:await r.json()}),
      hasUnexpectedKeys11:()=>false,hasBrowserIdentityClaims9:()=>false,START_BODY_KEYS3:new Set(),singleIdToken3:body=>body.id_token,
      json54:(body,status)=>Response.json(body,{status}),keyedDigest15:stop,resolveMemberIdentity3:stop,getOrCreatePendingIdentity3:stop,issueSession3:stop,persistGatewayStart3:stop,saveSession3:stop};
    vm.createContext(context);vm.runInContext(fixture.start+"\nglobalThis.start=handleStart3;",context);
    const response=await context.start(new Request("https://mmdbkk.com/member/api/liff/start",{method:"POST",body:JSON.stringify({id_token:"opaque",liff_intent:"signup"})}),{});
    assert.equal(response.status,401);assert.equal((await response.json()).error.code,"LINE_ID_TOKEN_EXPIRED");assert.equal(forbidden,0);
  });

  test("signup expired token waits for one click, preserves original context, and fresh return creates no payment",async()=>{
    const first=browserHarness(signupCode(patchedPages),{href:"https://www.mmdbkk.com/member/liff?intent=signup&view=signup&world=private&ref=old-ref&return_to=%2Fmy-mmd%2Fpayments&code=oauth-code&state=oauth-state"});
    await first.client.boot({existingProfileChecked:true});
    assert.equal(first.events.requests.length,1);assert.equal(first.events.login.length,0);assert.equal(first.events.logout,0);
    assert.equal(first.node("actions").children.length,1);
    await first.client.purchasePrivateMembership("standard");
    assert.equal(first.events.requests.length,1,"payment blocked during identity recovery");
    await first.node("actions").children[0].click();
    assert.equal(first.events.logout,1);assert.equal(first.events.replace.length,1);
    const entry=new URL(first.events.replace[0]);assert.equal(entry.origin,"https://www.mmdbkk.com");assert.equal(entry.pathname,"/member/liff");
    assert.equal(entry.searchParams.get("intent"),"signup");assert.equal(entry.searchParams.get("ref"),"old-ref");assert.equal(entry.searchParams.get("return_to"),"/my-mmd/payments");assert.equal(entry.searchParams.has("code"),false);assert.equal(entry.searchParams.has("state"),false);
    const next=browserHarness(signupCode(patchedPages),{href:entry.href,storage:first.storage,logged:false});
    await next.client.boot({existingProfileChecked:true});assert.equal(next.events.login.length,1);assert.equal(next.events.requests.length,0);
    await next.client.boot({existingProfileChecked:true});assert.equal(next.events.login.length,1,"no repeated OAuth redirect after attempted marker");
    const returned=browserHarness(signupCode(patchedPages),{href:entry.href,storage:first.storage,token:"opaque-fresh",response:()=>Response.json({ok:true,data:{member_resolved:false}})});
    await returned.client.boot({existingProfileChecked:true});
    assert.equal(returned.events.requests.length,1);assert.equal(returned.events.requests[0].body.id_token,"opaque-fresh");
    assert.equal(returned.events.plans,1);assert.equal(returned.client.lineRecoveryState(),null);
    assert.ok(returned.events.requests.every(item=>item.path==="/member/api/liff/start"));
  });

  test("signup in LINE crosses into an independent browser and consumes its marker before old-profile reuse",async()=>{
    const first=browserHarness(signupCode(patchedPages),{inClient:true});
    await first.client.boot({existingProfileChecked:true});await first.node("actions").children[0].click();
    assert.equal(first.events.open.length,1);assert.equal(first.events.logout,0);assert.equal(first.events.login.length,0);
    assert.equal(new URL(first.events.open[0].url).hash,"#mmd-line-recovery");
    const external=browserHarness(signupCode(patchedPages),{href:first.events.open[0].url,logged:true,token:"cached-other",existing:true});
    external.client.enterSignupDirect();await external.settle();
    assert.equal(external.events.profile,0);assert.equal(external.events.login.length,1);assert.equal(external.events.logout,1);assert.equal(external.events.requests.length,0);
    assert.equal(new URL(external.events.login[0].redirectUri).hash,"");assert.equal(external.events.history.length,1);
    assert.equal(new URL(external.events.login[0].redirectUri).searchParams.get("ref"),"saved-ref");
  });

  test("signup cancellation, invalid identities and payment errors do not trigger automatic retries",async()=>{
    const storage=memoryStorage();storage.setItem("mmd-production-signup-line-recovery",JSON.stringify({stage:"attempted",at:Date.now()}));
    const cancelled=browserHarness(signupCode(patchedPages),{storage,href:"https://mmdbkk.com/member/liff?intent=signup&ref=old-ref&error=access_denied&state=one",logged:false});
    await cancelled.client.boot({existingProfileChecked:true});assert.equal(cancelled.events.login.length,0);assert.equal(cancelled.events.requests.length,0);
    const invalid=browserHarness(signupCode(patchedPages),{response:()=>Response.json({ok:false,error:{code:"LINE_ID_TOKEN_INVALID"}},{status:401})});
    await invalid.client.boot({existingProfileChecked:true});assert.equal(invalid.node("actions").children.length,0);assert.equal(invalid.events.login.length,0);
    const payment=browserHarness(signupCode(patchedPages));
    await payment.client.call("/member/api/liff/payment-intent",{package_code:"standard",payment_stage:"membership"});
    assert.equal(payment.node("actions").children.length,0);assert.equal(payment.events.login.length,0);assert.equal(payment.events.requests.length,1);
  });

  test("signup nested LIFF return parameters survive recovery without carrying OAuth transport",()=>{
    const h=browserHarness(signupCode(patchedPages),{href:"https://mmdbkk.com/member/liff?liff.state="+encodeURIComponent("?intent=signup&view=signup&world=private&ref=legacy-ref&return_to=%2Fmy-mmd%2Fpayments")+"&code=oauth&state=callback"});
    const entry=new URL(h.client.lineRecoveryEntry());
    assert.equal(entry.searchParams.get("ref"),"legacy-ref");assert.equal(entry.searchParams.get("return_to"),"/my-mmd/payments");assert.equal(entry.searchParams.get("view"),"signup");
    for(const key of ["liff.state","code","state"])assert.equal(entry.searchParams.has(key),false);
    const nestedReturn="/my-mmd/payments/receipts?ref=fixture&view=receipt";
    const nested=new URLSearchParams({intent:"signup",view:"signup",return_to:nestedReturn,ref:"original-ref"});
    const encoded=browserHarness(signupCode(patchedPages),{href:"https://mmdbkk.com/member/liff?"+new URLSearchParams({"liff.state":"?"+nested})});
    const preserved=new URL(encoded.client.lineRecoveryEntry());
    assert.equal(preserved.searchParams.get("return_to"),nestedReturn);
    assert.equal(preserved.searchParams.get("view"),"signup");assert.equal(preserved.searchParams.get("ref"),"original-ref");
  });

  test("existing Home shell offers manual expiry recovery, fresh login and exact approved Home return",async()=>{
    const first=browserHarness(homeCode(patchedHome),{home:true,href:"https://mmdbkk.com/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry"});
    await first.client.verify();assert.equal(first.events.login.length,0);assert.equal(first.node("mmd-home-line-retry").hidden,false);
    await first.client.verify({retryRequested:true});assert.equal(first.events.logout,1);assert.equal(first.events.replace.length,1);
    const next=browserHarness(homeCode(patchedHome),{home:true,href:first.events.replace[0],storage:first.storage,logged:false});
    await next.client.verify();assert.equal(next.events.login.length,1);assert.equal(next.events.requests.length,0);
    await next.client.verify();assert.equal(next.events.login.length,1);
    const returned=browserHarness(homeCode(patchedHome),{home:true,href:first.events.replace[0],storage:first.storage,token:"fresh",response:()=>Response.json({ok:true})});
    await returned.client.verify();assert.equal(returned.events.replace[0],"/my-mmd/entry");assert.equal(returned.client.lineRecoveryState(),null);
    assert.ok(returned.events.requests.every(item=>item.path==="/member/api/liff/start"));
  });

  test("Home in-LINE handoff logs in once in the independent external browser; cancellation and unrelated failures stay manual",async()=>{
    const first=browserHarness(homeCode(patchedHome),{home:true,href:"https://mmdbkk.com/member/liff?intent=status",inClient:true});
    await first.client.verify();await first.client.verify({retryRequested:true});
    assert.equal(first.events.open.length,1);assert.equal(first.events.logout,0);
    const external=browserHarness(homeCode(patchedHome),{home:true,href:first.events.open[0].url,logged:true,token:"cached-other"});
    await external.client.verify();assert.equal(external.events.login.length,1);assert.equal(external.events.logout,1);assert.equal(external.events.requests.length,0);assert.equal(new URL(external.events.login[0].redirectUri).hash,"");
    const cancelled=browserHarness(homeCode(patchedHome),{home:true,storage:external.storage,href:"https://mmdbkk.com/member/liff?intent=status&state=callback&error=access_denied",logged:false});
    await cancelled.client.verify();assert.equal(cancelled.events.login.length,0);assert.equal(cancelled.events.requests.length,0);
    const invalid=browserHarness(homeCode(patchedHome),{home:true,response:()=>Response.json({ok:false,error:{code:"LINE_ID_TOKEN_INVALID"}},{status:401})});
    await invalid.client.verify();await invalid.client.verify({retryRequested:true});assert.equal(invalid.events.logout,0);assert.equal(invalid.events.login.length,0);
  });

  test("local exact live modules: full delta stays scoped and ordinary public start reaches the patched IdentityPatch", {skip:!liveDir}, async()=>{
    const pages=await readFile(join(liveDir,"member-pages-worker/model-console-live-entrypoint.js"),"utf8");
    const home=await readFile(join(liveDir,"member-dashboard-chat-worker/liff-home-return-shell.mjs"),"utf8");
    assert.equal(sha(pages),pins.pages.before);assert.equal(sha(home),pins.dashboard.before);
    for(const value of [fixture.verifier,fixture.start,...Object.values(fixture.signupBlocks)])assert.ok(pages.includes(value));
    assert.ok(home.includes(fixture.homeClient));
    const changed=compose("pages",pins.pages.version,pages),changedHome=compose("dashboard",pins.dashboard.version,home);
    const originalUnused=cut(pages,"async function verifyLineIdToken2(","// src/liff-identity-foundation.js");
    assert.ok(changed.includes(originalUnused),"unused verifier copy unchanged");
    assert.ok(changed.includes(cut(pages,"function renderShell2(","__name(renderShell2,")),"unused shell unchanged");
    for(const name of ["handlePaymentIntent","handlePackage","historicalRecord","currentRecord"]){
      const start="function "+name+"(";if(pages.includes(start))assert.ok(changed.includes(cut(pages,start,"\n__name("+name+",")));
    }
    const vmCode=changed.replace(/^import \{ (?:WorkerEntrypoint|DurableObject) \} from "cloudflare:workers";\n/gm,"").replace(/\nexport \{[\s\S]*?\n\};\n\/\/# sourceMappingURL=model-console-live-entrypoint\.js\.map/,"\n");
    const ctx={WorkerEntrypoint:class{},DurableObject:class{},Request,Response,Headers,URL,URLSearchParams,TextEncoder,TextDecoder,AbortController,AbortSignal,setTimeout,clearTimeout,crypto:webcrypto,console:{log(){},info(){},warn(){},error(){}},fetch:()=>{throw Error("Unexpected network");}};
    vm.createContext(ctx);
    vm.runInContext(vmCode+"\nglobalThis.probe={app:model_console_live_entrypoint_default,start:handleStart,identityStart:IdentityPatch.handleStart,render:handleLiffMemberShell};",ctx);
    assert.equal(ctx.probe.start,ctx.probe.identityStart);
    let verified=0,resolved=0,writes=0;const diagnosticKeys=[];
    const env={LINE_LOGIN_CHANNEL_ID:"2010862595",LINE_LIFF_ID:"2010862595-yT4DCEMc",LIFF_SESSION_SECRET:"synthetic-session-secret-at-least-32",MEMBER_STATUS_RESOLVER_SECRET:"synthetic-resolver-secret-at-least-32",
      LIFF_IDENTITY_KV:{get:async()=>null,put:async key=>{diagnosticKeys.push(key);},delete:async key=>{diagnosticKeys.push(key);}},
      MEMBER_STATUS_RESOLVER:{fetch:async()=>{resolved++;throw Error("Unexpected resolver");}},
      LINE_ID_TOKEN_VERIFIER:{fetch:async()=>{verified++;return Response.json({error:"invalid_request",error_description:"IdToken expired."},{status:400});}},
      LIFF_GATEWAY_STORE:{upsertSession:async()=>{writes++;},recordDecision:async()=>{writes++;},loadScreen:async()=>null,resolvePackage:async()=>null,hasHallAudienceInventory:async()=>false}};
    const response=await ctx.probe.app.fetch(new Request("https://mmdbkk.com/member/api/liff/start",{method:"POST",headers:{origin:"https://mmdbkk.com","content-type":"application/json"},body:JSON.stringify({id_token:"synthetic-opaque-token",liff_intent:"signup"})}),env,{waitUntil(){}});
    assert.equal(response.status,401);assert.equal((await response.json()).error.code,"LINE_ID_TOKEN_EXPIRED");assert.equal(verified,1);assert.equal(resolved,0);assert.equal(writes,0);
    assert.ok(diagnosticKeys.every(key=>!/^liff:(?:session|pending|remember)/.test(key)),"only existing diagnostics may be written before successful identity verification");
    const served=await readFile(join(liveDir,"public-pages/signup.html"),"utf8");
    assert.ok(served.includes('async function purchasePrivateMembership(packageCode)'));
    const rendered=await ctx.probe.render(new Request("https://mmdbkk.com/member/liff?intent=signup&view=signup&world=private"),env).text();
    assert.ok(rendered.includes('lineRecoveryKey = "mmd-production-signup-line-recovery"'));
    assert.equal(homeCode(changedHome),homeCode(rewriteHome(home)));
  });
}
runTests();

