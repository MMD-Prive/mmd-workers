import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {QA,STATIC,RELEASE} from './shared.mjs';
import {setup,synthetic} from './fixture.mjs';
assert(process.env.MMD_QA_LOCAL_MEDIA && process.env.MMD_VFINAL_ARTIFACT);
const browser=await chromium.launch({executablePath:process.env.MMD_CHROME,headless:true,args:['--host-resolver-rules=MAP * ~NOTFOUND','--disable-background-networking']});
const failures=[];
const timer=setTimeout(()=>{console.log('time limit');browser.close().finally(()=>process.exit(1))},180000);
timer.unref();
fs.mkdirSync('shots',{recursive:true});
async function run(lane){
 const context=await browser.newContext({viewport:{width:390,height:844},deviceScaleFactor:1,isMobile:true,hasTouch:true,reducedMotion:'reduce',serviceWorkers:'block'});
 const page=await context.newPage();
 const qa=setup(lane,lane==='curated'?'private_pic':'private_clip');
 const hosted=process.env.MMD_QA_HOSTED_FIXTURES==='1';
 if(hosted)Object.assign(qa.env,(await import('./mock-services.mjs')).service());
 const requests=[];
 page.setDefaultTimeout(14000);page.setDefaultNavigationTimeout(25000);
 page.on('pageerror',e=>{failures.push(e.message.slice(0,110))});
 await page.route('**/*',async r=>{
  const req=r.request(),u=new URL(req.url()),p=u.pathname;
  requests.push(p);
  if(u.origin!==QA||!(req.method()==='GET'||req.method()==='POST'&&['/api/member/app/private-preview/consume','/api/member/app/private-teaser/grant'].includes(p))){failures.push('unexpected '+req.method()+' '+p);return r.abort()}
  try{
   if(['/api/member/app/points','/api/member/app/attention','/api/member/app/session/current'].includes(p))return r.fulfill({status:200,json:{ok:true,data:{}}});
   const res=await qa.route(new Request(u,{method:req.method(),headers:{...req.headers(),cookie:synthetic},body:req.postDataBuffer()||undefined}));
   if(res.status===303){
    // Intercept each local redirect hop. Chromium otherwise follows 303 outside route interception.
    const dest=res.headers.get('location');
    assert.ok(dest==='/my-mmd/'||dest==='/my-mmd/_vfinal/'+RELEASE+'/_home');
    return r.fulfill({contentType:'text/html',body:'<meta http-equiv="refresh" content="0;url='+dest+'">'});
   }
   if(res.status>=400) failures.push([p,res.status]);
   return await r.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
  }catch(e){failures.push(e.message.slice(0,130));return r.abort()}
 });
 const l=s=>page.locator(s);
 const shot=async label=>{
  await page.evaluate(()=>document.fonts.ready);
  await page.waitForFunction(()=>Array.from(document.images).filter(x=>x.offsetWidth&&x.getBoundingClientRect().top<innerHeight).every(x=>x.complete&&x.naturalWidth));await page.waitForTimeout(300);
  const width=await page.evaluate(()=>document.documentElement.scrollWidth);
  console.log(lane,label,width);await page.screenshot({path:'shots/'+lane+'-'+label+'.png'});
  assert.equal(width,390);
 };
 const home=async()=>{await page.waitForFunction(lane=>document.body.dataset.world===lane && document.body.innerText.toUpperCase().includes(lane==='sigil'?'PRIVATE':'CURATED'),lane);};
 const start=async()=>{await page.goto(QA+'/my-mmd/home');await home();};
 try{
  await start();await shot('home');assert.equal(await l('#app').getAttribute('data-view'),lane==='sigil'?'sigil-home':'home');
  const cta=lane==='sigil'?l('.vf-book a.primary'):l('button[data-go="booking"]:visible, a[data-go="booking"]:visible, [data-next="booking"]:visible').first();
  await cta.click();await l('#choose-form').waitFor();
  await shot('models');await l('.qa-model').first().evaluate(x=>x.scrollIntoView({block:'center',behavior:'instant'}));await shot('pick');
  await l('.qa-model a').first().click();
  await l('#profile-view').waitFor();
  assert.match(await l('#facts').innerText(),lane==='sigil'?/Gay/:/Straight/);
  await page.waitForFunction(()=>document.querySelector('.hero img')?.naturalWidth>0);
  await shot('profile');
  await l('#fav').click();assert.equal(await l('#fav').getAttribute('aria-pressed'),'true');
  await l('#add-cart').click();await l('#cart-row').waitFor();await shot('cart');await l('#close-cart').click();
  await page.reload();await l('#profile-view').waitFor();assert.equal(await l('#fav').getAttribute('aria-pressed'),'true');
  await l('[data-open-cart]').click();await l('#cart-row').waitFor();await l('#remove-cart').click();await l('#close-cart').click();
  await l('#fav').click();assert.equal(await l('#fav').getAttribute('aria-pressed'),'false');
  await page.goBack();await l('#choose-form').waitFor();
  await l('[data-model]').first().click();await l('#choose-form button[type="submit"], #choose-form .primary').last().click();
  await l('#schedule-form').waitFor();assert.equal(await l('#app').getAttribute('data-view'),'schedule');await fillSchedule(page,lane);await page.evaluate(()=>window.scrollTo(0,0));await shot('date');
  await l('#schedule-form .booking-actions .primary').click();await l('.qa-end').filter({hasText:'สิ้นสุดการทดสอบ'}).waitFor();
  assert.equal(await l('#app').getAttribute('data-view'),'review');
  assert.equal(await l('#send-request').count(),0);
  await page.evaluate(()=>window.scrollTo(0,0));await shot('review');
  assert.match(await l('main').innerText(),/NOVA PV/);
  await l('[data-return]').click();await home();
  assert.equal(await l('#app').getAttribute('data-view'),lane==='sigil'?'sigil-home':'home');
  await shot('returned');
  assert.equal(requests.filter(p=>p==='/my-mmd/home').length,2);
  console.log(lane,'Booking returned, Fav, cart passed');
  const kinds=hosted?[true,false]:[lane==='curated'];
  for(const photo of kinds){
   await privateCheck(page,lane,photo);
   await page.reload();await l('#message').waitFor({state:'attached',timeout:1500}).catch(()=>{});
   assert.equal(await l('#stage video,#stage img').count(),0);
  }
  if(hosted)assert.equal(requests.filter(p=>p==='/api/member/app/private-preview/consume').length,2);
  else assert.equal(qa.issued(),1);
 }catch(e){console.log('failure',lane,e.name,e.message.split('\n')[0].split('?')[0].slice(0,105));process.exitCode=1}
 finally{await context.close()}
}
async function fillSchedule(page,lane){
 const fields={date:new Date(Date.now()+7*86400000).toISOString().slice(0,10),time:'19:00',place:'QA Studio',area:'สาทร',guestCount:'2',durationHours:'2',budget:'9000'};
 if(lane==='curated'){
   delete fields.place;
   await page.locator('select[name=venueStatus]').selectOption('unknown');
   await page.locator('select[name=khet]').selectOption({index:1});
 }
 for(const [key,val] of Object.entries(fields)){
   const f=page.locator('#schedule-form [name="'+key+'"]:visible');
   if(await f.count())await f.first().fill(val);
 }
 if(lane==='curated')await page.locator('#booking-hour').selectOption({label:'19'});
 if(lane==='curated'){
   await page.locator('#booking-minute').selectOption({label:'00'});
 }
 const invalid=await page.locator('#schedule-form :invalid').evaluateAll(ns=>ns.map(x=>x.name));
 if(invalid.length)console.log('required',invalid);
}
async function privateCheck(page,lane,photo){
 await page.goto(QA+STATIC+'model-profile.html?model=nova-pv&booking=booking-1');
 await page.locator('#private-panel summary').click();
 await page.getByRole('button',{name:photo?/ดูรูป Private/:/ดูคลิป Private/}).waitFor();
 if(photo||process.env.MMD_QA_HOSTED_FIXTURES!=='1')await page.screenshot({path:'shots/'+lane+'-access.png'});
 await page.getByRole('button',{name:photo?/ดูรูป Private/:/ดูคลิป Private/}).click();
 await page.getByRole('button',{name:photo?'เปิดดู 3 วินาที':'เริ่มเล่นครั้งเดียว'}).click();
 const elem=page.locator(photo?'#stage img':'#stage video');
 await elem.waitFor();
 const until=Date.now();
 if(photo){
  await page.waitForFunction(()=>document.querySelector('#stage img')?.naturalWidth>0);
  await elem.waitFor({state:'detached',timeout:4800});
  const ms=Date.now()-until;console.log('photo concealed after',ms);
  assert(ms>2600&&ms<4100);
 } else{
  await page.waitForFunction(()=>document.querySelector('#stage video')?.currentTime>0);
  await elem.waitFor({state:'detached',timeout:18000});
  console.log('clip played once and concealed');
 }
}
try{for(const lane of ['curated','sigil'])await run(lane);console.log('unexpected',failures);if(failures.length)process.exitCode=1}finally{await browser.close()}
