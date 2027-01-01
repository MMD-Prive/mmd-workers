// Run from repository root with Playwright and Chromium installed. All requests are intercepted.
module.exports=async(page)=>{
const fs=require('fs'),assert=require("node:assert/strict");
const base="https://www.mmdbkk.com",path="/sigil/confirm/job-model",endpoint='https://mmdbkk.com/v1/model/direct-job-gate/web';
const ctx=await page.context().browser().newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,serviceWorkers:"block",offline:true});
const fixture="<!doctype html><html lang=\"th\"><meta name=\"viewport\" content=\"width=device-width\"><body><main id=\"mmd-model-confirm-v15\" data-mmd-theme=\"dark\">\n<div class=\"mm15__wrap\">\n<header class=\"mm15__header\"><div class=\"mm15__brand\">MMD PRIVÉ</div><span class=\"mm15__pill\" data-m-pill>กำลังโหลดรายละเอียด</span></header>\n<section class=\"mm15__intro\"><h1>ยืนยันรับงาน</h1><p>เช็กเวลา สถานที่ รายละเอียดงาน และยอดเงินถึงตัวให้เรียบร้อยก่อนออกเดินทาง</p></section>\n<section class=\"mm15__card\"><h2>รายละเอียดงาน</h2>\n<div class=\"mm15__rows\">\n<div><span>ลูกค้า</span><strong data-m-client>—</strong></div>\n<div><span>งาน</span><strong data-m-type>—</strong></div>\n<div><span>วัน</span><strong data-m-date>—</strong></div>\n<div><span>เวลา</span><strong data-m-time>—</strong></div>\n<div><span>สถานที่</span><strong data-m-location>—</strong></div>\n<div data-m-vip-row hidden><span>VIP</span><strong data-m-vip>—</strong></div>\n</div>\n<a data-m-map hidden target=\"_blank\" rel=\"noopener noreferrer\">เปิด Google Maps ↗</a>\n<div class=\"mm15__payout\" data-m-payout-card><span>ยอดเงินถึงตัว</span><strong data-m-payout>—</strong></div>\n<p data-m-paywarn role=\"alert\" hidden></p>\n</section>\n<section class=\"mm15__confirm\">\n<p data-m-status role=\"status\" aria-live=\"polite\">กำลังโหลดรายละเอียดงาน…</p>\n<button type=\"button\" data-m-retry hidden>ลองใหม่</button>\n<label class=\"mm15__check\"><input type=\"checkbox\" data-m-check disabled><span>ผมตรวจสอบรายละเอียดและพร้อมรับงานนี้</span></label>\n<button type=\"button\" class=\"mm15__primary\" data-m-confirm disabled>ยืนยันรับงาน</button>\n<div class=\"mm15__success\" data-m-success role=\"status\" hidden><strong>ยืนยันเรียบร้อยแล้ว</strong><span>งานนี้อยู่ใน Model Dashboard แล้ว เช็กเวลาและสถานที่อีกครั้งก่อนออกเดินทางครับ</span><a href=\"/sigil/model/dashboard\">ไปที่ Model Dashboard</a></div>\n</section>\n<noscript><p>กรุณาเปิด JavaScript แล้วเปิดลิงก์นี้อีกครั้งเพื่อดูรายละเอียดงาน</p></noscript>\n</div></main><script src=\"/job-web.js\"></script></body></html>";
const rows=[];
for(const brand of ["Curated","SIGIL"]){
 const p=await ctx.newPage(),errors=[],ops=[];
 p.setDefaultTimeout(3000);
 p.on("pageerror",e=>errors.push(e.message.slice(0,110)));
 const lane=brand==="Curated"?"public_model":"private_model",sid="sess_390",owner="rec12345678901234",sub="U"+"1".repeat(32);
 const t=Buffer.from(JSON.stringify({session_id:sid,role:"model",kind:"model_confirm"})).toString('base64url')+".local";
 const job={ok:true,session_id:sid,role:"model",schema:"confirmation_details_v1",model_work_lane:lane,session_status:"confirmed",job_date:"2027-02-10",start_time:"18:00",end_time:"21:00",job_type:"ร่วมรับประทานอาหาร",client_name:"ลูกค้าทดสอบ",location_name:"สาทร กรุงเทพฯ",model_payout_thb:3500,confirmation_revision:"v1",already_confirmed:false};
 let linked=sub,rules=true,acks=0,travel=false,failed=false;
 const json=Response.json.bind(Response);
 const env={MODEL_JOB_WEB_LIFF_ID:"123-demo",AIRTABLE_BASE_ID:"fixture",AIRTABLE_API_KEY:"fixture",
 AIRTABLE_HTTP:{fetch:async r=>{
 const u=new URL(r.url);
 if(u.pathname.endsWith(owner))return json({id:owner,fields:{"LINE User ID":linked,status:"active"}});
 if(u.pathname.includes('tblC98'))return json({records:[{id:"recSession",fields:{fldLTq2kZbyRv22IA:sid,fldHw5HdDDdkHXMhG:"JOB-390",fldzYGziqLqTQaoaK:lane,fldrXQAyOMPCvbOaY:[owner]}}]});
 return json({records:rules?[{fields:{acknowledged_at:"2027-01-02"}}]:[]})}},
 PAYMENTS_WORKER:{fetch:async r=>{
 const b=await r.json(); if(b.t!==t||b.expected_role!=="model")return json({ok:false},{status:403});
 if(r.url.endsWith("/details"))return json(job);
 if(failed)return json({ok:false},{status:409});
 assert.equal(b.confirmation_revision,job.confirmation_revision);acks++;job.already_confirmed=true;job.model_acknowledged_at="2027-01-02";
 return json({ok:true,role:"model",session_id:sid,acknowledged_at:job.model_acknowledged_at})}}};
 const line=async (url,o)=>{assert.equal(url,"https://api.line.me/oauth2/v2.1/verify");return json({iss:"https://access.line.me",sub,aud:"123",exp:o.body.get("id_token")==="fixture"?Date.now()/1000+300:1})};
 const current=async(r,e,b)=>{assert.equal(b.t,t);return json({ok:true,session:{session_id:sid,normalized_state:travel?"en_route":"confirmed",allowed_actions:[travel?"send_eta":"start_travel"]}})};
 const action=async r=>{const b=await r.json();assert.equal(b.session_id,sid);assert.equal(b.t,t);travel=true;return json({ok:true,session:{session_id:sid}})};
 const code=fs.readFileSync("admin-worker/src/model-direct-first-job-gate.js","utf8").replace(/  const .*?=await import\(".\/index.js"\);/,"").replace(/^export /gm,"");
 const handle=new Function("fetch","handleModelSessionCurrent","handleModelSessionAction",code+"\nreturn handleModelDirectFirstJobGate")(line,current,action);
 const call=b=>handle(new Request(endpoint,{method:"POST",headers:{origin:base,"content-type":"application/json"},body:JSON.stringify({id_token:"fixture",t,...b})}),env);
 const scope={session_id:sid,job_id:"JOB-390",confirmation_revision:"v1",model_work_lane:lane};
 const confirm={op:"confirm",scope,accepted:true};
 for(const b of [{op:"open",t:"wrong"},{op:"open",id_token:"expired"},{...confirm,scope:{...scope,job_id:"wrong"}},{...confirm,scope:{...scope,session_id:"wrong"}},{...confirm,scope:{...scope,confirmation_revision:"v0"}},{op:"current",scope}]){
 assert.ok(!(await call(b)).ok)}
 linked="other";assert.equal((await call(confirm)).status,403);linked=sub;
 rules=false;if(brand==="SIGIL")assert.equal((await call(confirm)).status,403);rules=true;
 failed=true;assert.equal((await call(confirm)).status,409);failed=false;assert.equal(acks,0);
 await p.addInitScript(()=>window.liff={init:async()=>{},getIDToken:()=>sessionStorage.qa?"fixture":null,login:({redirectUri})=>{sessionStorage.qa="1";location.assign(redirectUri+"?code=demo&state=demo")}});
 await p.route("**/*",async route=>{
 const r=route.request(),url=r.url();
 if(url===endpoint){
 const b=r.postDataJSON()||{};ops.push(b.op);
 const res=await handle(new Request(endpoint,{method:r.method(),headers:{origin:base,"content-type":"application/json"},body:r.postData()||undefined}),env);
 return route.fulfill({status:res.status,body:await res.text(),headers:Object.fromEntries(res.headers)})}
 if(url.split("?")[0]===base+path)return route.fulfill({body:fixture,contentType:"text/html; charset=utf-8"});
 if(url===base+"/job-web.js")return route.fulfill({path:__dirname+"/job-model-web-v2.js",contentType:"text/javascript"});
 return route.abort();
 });
 await p.goto(base+path+"?t="+t);
 try{
 await p.getByText("ยืนยันผ่าน LINE",{exact:true}).click();
 await p.waitForSelector('[data-m-check]:enabled');
 const snap=async name=>{assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);if(process.env.JOB_SCREENSHOTS)await p.screenshot({path:brand+"-"+name+".png",scale:"css"})};
 await snap("job");
 await p.locator("[data-m-check]").check({force:true});await p.locator("[data-m-confirm]").click();
 await p.waitForSelector('[data-web-console] .mm15__eta button');
 await snap("console");

 assert.equal(await p.locator('.mm15__intro h1').innerText(),"MODEL CONSOLE");
 assert.equal(acks,1);assert.ok(p.url().startsWith(base+path));
 await p.locator(".mm15__eta button").first().click();await p.waitForSelector('.mm15__eta input');
 await p.reload();await p.waitForSelector('[data-web-console] .mm15__eta input');assert.equal(acks,1);
 linked="other";await p.reload();await p.waitForFunction(()=>document.querySelector('#mmd-model-confirm-v15')?.dataset.mmdState==='bad_link'||document.querySelector('#mmd-model-confirm-v15')?.dataset.mmdState==='detail_error');
 assert.ok(!(await p.locator("body").innerText()).includes("3,500"));assert.equal(acks,1);
 assert.deepEqual(errors,[]);rows.push({brand,ops,acks,travel,errors});
 }catch(e){console.log({brand,ops,errors,body:(await p.locator("body").innerText()).slice(0,420)});throw e}
 await p.close()
}
await ctx.close();return rows}

if(require.main===module)(async()=>{const browser=await require("playwright").chromium.launch();try{console.log(await module.exports(await browser.newPage()))}finally{await browser.close()}})().catch(err=>{console.error(err);process.exitCode=1});
