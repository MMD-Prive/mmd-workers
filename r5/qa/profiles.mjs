import {createRequire} from 'node:module';
import {writeFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {lab} from '../flush/lab.mjs';
import {connect} from './join.mjs';
import {seed,deposit} from './seed.mjs';
import {path} from '../profile/mock.mjs';
import {localRedirect} from './mock-redirect.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TART_PLAYWRIGHT_MODULE||'playwright');
const preview=process.argv.includes('--preview');
const browser=await chromium.launch({channel:'chrome',headless:!preview,args:['--disable-background-networking']});
const origin='http://127.0.0.1:9743',results=[],tabs=[],viewport={width:390,height:844};
async function open(side,lang){
 const a=await lab(side);seed(a);const join=connect(a);
 for(const s of a.slots.values()){
   assert.equal(a.approve(a.owner,s),200);assert.equal(await a.release(a.owner,s),200);
 }
 assert.equal((await a.save('demo_opening',['premium','vip'])).status,303);
 const ctx=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:'block',acceptDownloads:false,hasTouch:true});
 const p=await ctx.newPage(),editor=preview&&process.argv.includes('--editor')?await ctx.newPage():null;
 p.setDefaultTimeout(5500);
 const errors=[],reads=[];
 p.on('pageerror',e=>errors.push(e.message));
 await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),page=req.frame().page();
   const isPost=req.method()==='POST';
   if(u.origin!==origin || ![p,editor].includes(page) || !['GET','POST'].includes(req.method()) ||
      (isPost && (req.headers().origin!==origin || u.pathname!==(page===p?'/my-mmd/profiles/action':path)))){
     errors.push('unexpected request');return route.abort();
   }
   try{
     let response;
     if(page===editor){
       const opts=isPost?{method:'POST',headers:{'Content-Type':req.headers()['content-type']},body:req.postData()}:{};
       response=localRedirect(await a.f.call(u.pathname+u.search,opts),path,origin);
     }else if(['/brand/SIGIL-2027-App-Logo.png','/brand/MMD-2027-Wine-Red.svg'].includes(u.pathname)){
       response=await a.f.call('/sigil/model/dashboard-assets/'+u.pathname.slice(7));
     }else{
       if(u.searchParams.has('new_model_photo')&&!u.searchParams.has('variant'))reads.push('main');
       if(u.searchParams.get('mode')==='media')reads.push('slide');
       response=await join.serve(new Request(u,{method:req.method(),headers:req.headers()}));
     }
     if(response.status!==200)errors.push([response.status,u.pathname]);
     return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),body:Buffer.from(await response.arrayBuffer())});
   }catch(e){errors.push(e.message);return route.abort()}
 });
 const shot=async name=>p.screenshot({path:'verified/'+side+'-'+lang+'-'+name+'.png',animations:'disabled'});
 const tap=sel=>p.locator(sel).tap();
 const closeGallery=async()=>{
   await p.locator('dialog[open] .close').tap();
   await p.waitForFunction(()=>!history.state?.profileViewer&&!document.querySelector('dialog[open]'));
 };
 try{
   if(editor)await editor.goto(origin+path+'?lang='+lang);
   if(preview&&process.argv.includes('--paid'))deposit(a);
   await p.goto(origin+'/my-mmd/home?view=discovery&lang='+lang);
   await tap('[data-curated-flush-photo="'+a.id+'"] + [data-profile]');
   await p.locator('#profile-view').waitFor();
   assert.equal(new URL(p.url()).searchParams.get('model_profile'),a.id);
   await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))});
   if(preview){tabs.push(p);return}
   const metrics=await p.evaluate(()=>({
      w:document.documentElement.scrollWidth,h:document.documentElement.scrollHeight,
      last:document.querySelector('.kenji').getBoundingClientRect().bottom,
      footer:document.querySelector('footer').getBoundingClientRect().top,
      summary:[...document.querySelectorAll('dd')].map(n=>n.textContent),
      images:[...document.images].map(i=>[i.naturalWidth,getComputedStyle(i).filter]),
      lang:document.documentElement.lang
   }));
   assert.equal(metrics.w,390);assert.equal(metrics.h,844);assert.ok(metrics.last<=metrics.footer);
   assert.equal(metrics.lang,lang);assert.equal(metrics.summary.length,8);
   assert(metrics.summary.every(v=>!!v&&v!=='—'));
   assert.equal(metrics.summary[0],side==='public'?'Straight':'Gay');
   assert.equal(metrics.images.length,3);
   assert.ok(metrics.images.every(([w,f])=>side==='public'?w===360&&f==='none':w<=96&&f.startsWith('blur(')));
   assert.deepEqual(reads,[]);
   const reviews=p.locator('section.reviews');
   assert.equal(await reviews.locator('.stars path').count(),5);
   const score=side==='public'?'4.8':'4.6',count=side==='public'?12:8;
   assert.equal(await reviews.locator('strong').textContent(),score+' / 5');
   assert.equal(parseInt(await reviews.locator('.review-count').textContent()),count);
   assert.equal(await reviews.locator('stop').first().getAttribute('offset'),String(Number(score)*20)+'%');
   assert.ok(await reviews.locator('p').isVisible());
   const summary=await reviews.locator('p').textContent();
   assert.equal(summary,a.book.details.get(a.id).reviews.summary[lang]);
   assert.ok((await reviews.boundingBox()).y+(await reviews.boundingBox()).height<metrics.footer);
   assert.ok(await reviews.locator('.mock-label').isVisible());
   metrics.reviews={score,count,summary};
   await shot('member');
   // Simulate the model register without optional display fields. Keep the
   // same session, approved main, protected media and lane checks.
   const fields=join.x.inventory.record.fields;
   const optional=['public_province','public_nationality','customer_lane'];
   const backup=Object.fromEntries(optional.map(k=>[k,fields[k]]));
   for(const k of optional)delete fields[k];
   const pageUrl=p.url();
   const reload=async()=>{
     const res=await p.reload();assert.equal(res.status(),200);assert.equal(p.url(),pageUrl);
     await p.evaluate(async()=>{await document.fonts.ready;await Promise.all([...document.images].map(i=>i.decode()))});
     assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),390);
     assert.equal(await p.locator('.hero img').count(),1);
     assert.equal(await p.locator('.hero img').evaluate(i=>getComputedStyle(i).filter.startsWith('blur(')),side==='sigil');
   };
   await reload();
   const facts=await p.locator('#facts dd').allTextContents();
   assert.deepEqual(facts,[...metrics.summary.slice(1,5),metrics.summary[7]]);
   assert.equal(await reviews.locator('strong').textContent(),score+' / 5');
   assert.equal(await reviews.locator('p').textContent(),summary);
   await shot('partial');
   // Withdrawal of a summary must leave independently authorized stars intact.
   const registry=join.ratings,approved=registry.snapshots[0];
   const revoked={...approved.fields,customer_review_status:'revoked',
     customer_review_decided_at:'2026-12-02T02:00:00Z'};
   const missingLane={...revoked};
   delete missingLane.customer_review_lane;
   for(const [name,decision] of [
     ['revoked',revoked],['revoked-no-lane',missingLane],
     ['revoked-multi-model',{...revoked,Model:['mock-other',...revoked.Model]}]
   ]){
     registry.snapshots.push({fields:decision});
     await reload();
     assert.equal(await reviews.locator('strong').textContent(),score+' / 5');
     assert.equal(parseInt(await reviews.locator('.review-count').textContent()),count);
     assert.equal(await reviews.locator('p').count(),0);
     assert.ok(!(await p.locator('body').textContent()).includes(summary));
     if(name!=='revoked')await shot(name);
     registry.snapshots.pop();
   }
   metrics.ambiguousRevocationHidden=true;
   const links=registry.sessions.slice(0,2).map(s=>s.id);
   const extra={id:'mock-extra',fields:{evidence_type:'service_feedback','Related Session':links}};
   registry.evidence.push(extra);
   await reload();
   const reduced=side==='public'?'4.9':'4.8';
   assert.equal(await reviews.locator('strong').textContent(),reduced+' / 5');
   const heldCount=parseInt(await reviews.locator('.review-count').textContent());
   assert.equal(heldCount,count-2);
   assert.equal(await reviews.locator('p').count(),0);
   await shot('held-sessions');
   metrics.multiSession={count:heldCount,score:reduced};
   extra.fields.evidence_type='client_spec';
   await reload();
   assert.equal(await reviews.locator('p').textContent(),summary);
   assert.equal(await reviews.locator('strong').textContent(),score+' / 5');
   assert.equal(parseInt(await reviews.locator('.review-count').textContent()),count);
   registry.evidence.pop();
   metrics.unrelatedNotePreserved=true;
   // Withdrawing the customers' permissions also invalidates the old summary.
   const originals=registry.sessions.map(({fields:f})=>f.customer_aftercare_json);
   for(const {fields:f} of registry.sessions){
     const v=JSON.parse(f.customer_aftercare_json);
     v.customer_rating_consent.status='revoked';
     f.customer_aftercare_json=JSON.stringify(v);
   }
   await reload();
   assert.equal(await reviews.locator('.stars, strong, .review-count').count(),0);
   assert.ok(!(await p.locator('body').textContent()).includes(summary));
   registry.sessions.forEach(({fields:f},i)=>{f.customer_aftercare_json=originals[i]});
   metrics.summaryRevoked=true;metrics.consentWithdrawn=true;
   const grants=join.ratings.permissions.splice(0);
   await reload();
   assert.equal(await reviews.locator('.stars, strong, .review-count').count(),0);
   assert.ok(!(await p.locator('body').textContent()).includes(summary));
   assert.ok(await reviews.locator('p').isVisible());
   await shot('unreleased');
   join.ratings.permissions.push(...grants);Object.assign(fields,backup);
   const rows=a.profiles.get(a.id).assets;
   const spare=rows.find(r=>r.fields.asset_role!=='profile_main').fields;
   const role=spare.asset_role;spare.asset_role='profile_main';
   const start=errors.length;
   const denied=await p.evaluate(async()=>Promise.all([location.href,document.querySelector('.hero img').src]
      .map(async u=>(await fetch(u,{cache:'no-store'})).status)));
   assert.deepEqual(denied,[404,404]);
   assert.deepEqual(errors.splice(start).map(e=>e[0]),denied);
   spare.asset_role=role;
   await reload();
   assert.equal(await reviews.locator('strong').textContent(),score+' / 5');
   assert.deepEqual(reads,[]);
   metrics.optionalMissing={http:200,visible:facts.length};
   metrics.unreleasedHidden=true;metrics.duplicatePrimary=denied;

   await tap('.kenji summary');assert(await p.locator('.kenji p').isVisible());await tap('.kenji summary');
   await tap('#private-panel summary');assert.equal(await p.locator('[data-protected]').count(),0);
   await tap('#private-panel summary');
   await tap('#fav');await p.locator('#fav[aria-pressed=true]').waitFor();
   await tap('#add-cart');await p.locator('.cart-sheet[open] .cart-row').waitFor();
   assert.equal(await p.locator('.cart-row strong').textContent(),await p.locator('h1').textContent());
   await tap('button[data-close]');await p.reload();
   assert.equal(await p.locator('#fav').getAttribute('aria-pressed'),'true');
   assert.equal(await p.locator('[data-cart-count]').textContent(),'1');
   await tap('[data-open-cart]');await tap('.cart-row button');await p.waitForFunction(()=>document.querySelector('.cart-sheet[open]')&&!document.querySelector('.cart-row'));
   await tap('button[data-close]');
   await tap('#public-media button:first-child');await p.locator('dialog[open] img').waitFor();
   assert.equal(await p.locator('.counter').textContent(),'1 / 3');
   await tap('dialog[open] .next');await p.locator('dialog[open] img').waitFor();
   assert.equal(await p.locator('.counter').textContent(),'2 / 3');
   if(lang==='th')await shot('gallery');
   await tap('dialog[open] .next');await p.waitForFunction(()=>document.querySelector('video')?.currentTime>0);
   assert.equal(await p.locator('.counter').textContent(),'3 / 3');await closeGallery();
   assert.deepEqual(reads,['slide','slide','slide']);
   await tap('nav a[lang="'+(lang==='en'?'zh':'en')+'"]');await p.waitForURL('**&lang='+(lang==='en'?'zh':'en'));
   assert.equal(await p.locator('#fav').getAttribute('aria-pressed'),'true');
   await tap('nav a[lang="'+lang+'"]');await p.waitForURL('**&lang='+lang);
   { // Exercise the same protected photo and single-use clip in every locale.
     deposit(a);await p.reload();await tap('#private-panel summary');
     await p.locator('[data-protected=portrait]').scrollIntoViewIfNeeded();
     await tap('[data-protected=portrait]');await p.locator('dialog[open] img').waitFor();
     const start=Date.now();await p.locator('dialog[open]').waitFor({state:'hidden'});
     const elapsed=Date.now()-start;
     assert(elapsed>2650&&elapsed<4000);
     await tap('[data-protected=film]');await p.waitForFunction(()=>document.querySelector('video')?.currentTime>0);
     assert.equal(await p.locator('video').evaluate(el=>el.controls),false);
     await p.locator('dialog[open]').waitFor({state:'hidden'});
     await p.reload();await tap('#private-panel summary');assert(await p.locator('[data-protected=film]').isDisabled());
     metrics.privatePhotoMs=elapsed;metrics.privateClipPlayedOnce=true;
   }
   assert.ok(join.x.inventory.controls.actions.length>0);assert.equal(join.x.inventory.controls.denied,0);assert.deepEqual(errors,[]);
   results.push({side,lang,viewport,metrics,memberGallery:'2 photos and clip',favAndCart:true,lockedBeforeDeposit:true,live:false});
   console.log('PASS',side,lang,metrics.w,metrics.h,metrics.privatePhotoMs||'', 'profile, gallery, fav, cart, private');
 }catch(e){console.error(side,lang,errors,await p.locator('#message').isVisible());throw e}
 finally{if(!preview)await ctx.close()}
}
try{
 if(preview){
   for(const side of ['public','sigil'])await open(side,'th');
   await tabs[0].bringToFront();
   console.log('OPEN · 390 × 844 · Curated and SĪGIL · mock only, no external requests');
   await new Promise(resolve=>{browser.once('disconnected',resolve);for(const c of browser.contexts())for(const tab of c.pages())tab.on('close',()=>{if(browser.contexts().every(x=>!x.pages().length))resolve()})});
 }else{
   for(const lang of ['en','zh','th'])await Promise.all(['public','sigil'].map(side=>open(side,lang)));
   writeFileSync('verified/profiles.json',JSON.stringify(results,null,2)+'\n');
 }
}finally{await browser.close()}
