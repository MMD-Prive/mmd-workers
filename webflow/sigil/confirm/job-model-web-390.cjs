// Run from repository root with Playwright and Chromium installed. All requests are intercepted.
module.exports=async(page)=>{
const assert=require("node:assert/strict");
const {base,path,gate,webFixture}=await import("../../../admin-worker/job-model-web.fixture.mjs");
await import("../../../admin-worker/src/index.js");
const browser=page.context().browser();
const fixture="<!doctype html><html lang=\"th\"><meta name=\"viewport\" content=\"width=device-width\"><body><main id=\"mmd-model-confirm-v15\" data-mmd-theme=\"dark\">\n<div class=\"mm15__wrap\">\n<header class=\"mm15__header\"><div class=\"mm15__brand\">MMD PRIVÉ</div><span class=\"mm15__pill\" data-m-pill>กำลังโหลดรายละเอียด</span></header>\n<section class=\"mm15__intro\"><h1>ยืนยันรับงาน</h1><p>เช็กเวลา สถานที่ รายละเอียดงาน และยอดเงินถึงตัวให้เรียบร้อยก่อนออกเดินทาง</p></section>\n<section class=\"mm15__card\"><h2>รายละเอียดงาน</h2>\n<div class=\"mm15__rows\">\n<div><span>ลูกค้า</span><strong data-m-client>—</strong></div>\n<div><span>งาน</span><strong data-m-type>—</strong></div>\n<div><span>วัน</span><strong data-m-date>—</strong></div>\n<div><span>เวลา</span><strong data-m-time>—</strong></div>\n<div><span>สถานที่</span><strong data-m-location>—</strong></div>\n<div data-m-vip-row hidden><span>VIP</span><strong data-m-vip>—</strong></div>\n</div>\n<a data-m-map hidden target=\"_blank\" rel=\"noopener noreferrer\">เปิด Google Maps ↗</a>\n<div class=\"mm15__payout\" data-m-payout-card><span>ยอดเงินถึงตัว</span><strong data-m-payout>—</strong></div>\n<p data-m-paywarn role=\"alert\" hidden></p>\n</section>\n<section class=\"mm15__confirm\">\n<p data-m-status role=\"status\" aria-live=\"polite\">กำลังโหลดรายละเอียดงาน…</p>\n<button type=\"button\" data-m-retry hidden>ลองใหม่</button>\n<label class=\"mm15__check\"><input type=\"checkbox\" data-m-check disabled><span>ผมตรวจสอบรายละเอียดและพร้อมรับงานนี้</span></label>\n<button type=\"button\" class=\"mm15__primary\" data-m-confirm disabled>ยืนยันรับงาน</button>\n<div class=\"mm15__success\" data-m-success role=\"status\" hidden><strong>ยืนยันเรียบร้อยแล้ว</strong><span>งานนี้อยู่ใน Model Dashboard แล้ว เช็กเวลาและสถานที่อีกครั้งก่อนออกเดินทางครับ</span><a href=\"/sigil/model/dashboard\">ไปที่ Model Dashboard</a></div>\n</section>\n<noscript><p>กรุณาเปิด JavaScript แล้วเปิดลิงก์นี้อีกครั้งเพื่อดูรายละเอียดงาน</p></noscript>\n</div></main><script src=\"/job-web.js\"></script></body></html>";
const rows=[];
for(const brand of ["Curated","SIGIL"])for(const lang of ["th","en"]){
 const ctx=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:"block",offline:true});
 const p=await ctx.newPage(),errors=[],ops=[];
 const {t,cookie,offline,qa,handle,scope}=webFixture(brand);
 const originalFetch=globalThis.fetch;
 globalThis.fetch=offline;
 try{
 p.setDefaultTimeout(12000);
 p.on("pageerror",e=>errors.push(e.message.slice(0,110)));
 await p.addInitScript(()=>window.liff={init:async()=>{},getIDToken:()=>sessionStorage.qa?"fixture":null,
   login:({redirectUri})=>{sessionStorage.qa="1";location.assign(redirectUri+"?code=demo&state=demo")}});
 await p.route("**/*",async route=>{
   const r=route.request(),url=new URL(r.url()),endpoint=url.href;
   if([gate+"web",gate+"status",gate+"ack"].includes(endpoint)){
     if(r.method()==="POST")ops.push(r.postDataJSON()?.op||url.pathname.split("/").pop());
     const res=await handle(new Request(endpoint,{method:r.method(),headers:await r.allHeaders(),body:r.postData()||undefined}));
     if(!res.ok)ops.push([res.status,(await res.clone().json()).error]);
     return route.fulfill({status:res.status,body:await res.text(),headers:Object.fromEntries(res.headers)});
   }
   if(url.origin===base&&url.pathname===path)return route.fulfill({body:fixture,contentType:"text/html; charset=utf-8"});
   if(endpoint===base+"/job-web.js")return route.fulfill({path:__dirname+"/job-model-web-v2.js",contentType:"text/javascript"});
   if(url.origin===base&&url.pathname==="/rules/model/private/job-day"){
     return route.fulfill({contentType:"text/html; charset=utf-8",body:'<meta name="viewport" content="width=device-width"><div id="mmd-jobday-v2"><div class="mjd2-final"><a class="mjd2-btn-primary"></a></div></div><script src="/guide.js"></script>'});
   }
   if(endpoint===base+"/guide.js")return route.fulfill({path:__dirname+"/../model/job-day-direct-first-gate-v1.js",contentType:"text/javascript"});
   if(url.origin==="https://miniapp.line.me")return route.fulfill({body:"Offline LINE handoff",contentType:"text/html"});
   return route.abort();
 });
 const snap=async name=>{
   assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
   if(process.env.JOB_SCREENSHOTS)await p.screenshot({path:brand+"-"+lang+"-"+name+".png",scale:"css"});
 };
 await p.goto(base+path+"?t="+encodeURIComponent(t)+"&lang="+lang);
 await p.getByText(lang==="en"?"Verify with LINE":"ยืนยันผ่าน LINE",{exact:true}).click();
 if(brand==="SIGIL"){
   const guide=p.getByRole("button",{name:lang==="en"?"Read the guide":"อ่านกติกา"});
   await guide.waitFor();
   assert.equal(await p.locator("[data-m-confirm]").isEnabled(),false);
   await snap("guide-required");
   await guide.click();
   await p.waitForURL("https://miniapp.line.me/**");
   const login=new URL(p.url()).searchParams,back=path+"?t="+encodeURIComponent(t);
   assert.equal(login.get("return_to"),back);
   assert.equal(login.get("handoff"),"job-confirmed");
   assert.equal(login.get("lang"),lang);
   assert.equal(qa.rules.length,0);
   // Simulate only the external app's successful authentication and redirect.
   await ctx.addCookies([{url:"https://mmdbkk.com",name:cookie.split("=")[0],value:cookie.split("=")[1],secure:true,httpOnly:true}]);
   await p.goto(base+login.get("return_to"));
   await guide.click();
   await p.waitForSelector("[data-direct-first-job-ack]");
   const params=new URL(p.url()).searchParams;
   assert.equal(params.get("source"),"direct_first_job");
   assert.equal(params.get("rules_version"),"job-day-v2");
   assert.equal(params.get("job_id"),scope.job_id);
   assert.equal(params.get("return_to"),back);
   assert.equal(params.get("t"),t);
   assert.equal(params.has("id_token"),false);
   assert.equal(qa.rules.length,0);
   await p.locator("[data-direct-first-job-ack]").click();
   await p.waitForURL(base+back);
   assert.equal(qa.rules.length,1);
   assert.equal(qa.rules[0].fields.session_id,scope.session_id);
   assert.equal(qa.acks,0);
 }
 await p.waitForSelector('[data-m-check]:enabled');
 assert.equal(await p.locator("html").getAttribute("lang"),lang);
 await snap("job");
 await p.locator("[data-m-check]").check({force:true});
 await p.locator("[data-m-confirm]").click();
 const panel=p.locator("[data-web-console] .mm15__eta");
 await panel.getByRole("button",{name:lang==="en"?"Start travelling":"เริ่มเดินทาง"}).waitFor();
 assert.equal(await p.locator('.mm15__intro h1').innerText(),"MODEL CONSOLE");
 assert.equal(await p.locator("[data-web-console]").getAttribute("data-eta-session"),scope.session_id);
 await snap("console");
 await panel.locator("button").first().click();
 await panel.locator("input").waitFor();
 await p.reload();
 await panel.locator("input").waitFor();
 await panel.getByRole("button",{name:/^15 /}).click();
 await panel.getByRole("button",{name:lang==="en"?"Send ETA":"ส่ง ETA"}).click();
 await panel.getByText(/\(ICT\)/).waitFor();
 await snap("eta");
 await p.reload();
 await panel.getByText(/\(ICT\)/).waitFor();
 assert.equal(await panel.locator("input").count(),0);
 assert.equal(qa.acks,1);
 assert.equal(qa.submissions.length,1);
 assert.equal(qa.submissions[0].session_id,scope.session_id);
 assert.equal(qa.writes.length,2);
 assert.equal(qa.writes[1].model_eta_minutes,15);
 assert.equal(qa.rules.length,brand==="SIGIL"?1:0);
 await snap("reopened");
 qa.linked="other";
 await p.reload();
 await p.waitForFunction(()=>["bad_link","detail_error"].includes(document.querySelector("#mmd-model-confirm-v15")?.dataset.mmdState));
 assert.ok(!(await p.locator("body").innerText()).includes("3,500"));
 assert.equal(await panel.count(),0);
 assert.deepEqual(qa.unexpected,[]);
 assert.deepEqual(errors,[]);
 rows.push({brand,lang,ops,acks:qa.acks,eta:qa.writes[1].model_eta_minutes});
 }catch(e){console.log({brand,lang,ops,errors,body:(await p.locator("body").innerText()).slice(0,380)});throw e}
 finally{globalThis.fetch=originalFetch;await ctx.close()}
}
return rows}

if(require.main===module)(async()=>{const browser=await require("playwright").chromium.launch();try{console.log(await module.exports(await browser.newPage()))}finally{await browser.close()}})().catch(err=>{console.error(err);process.exitCode=1});
