import {seed} from './seed.mjs';
import {sampleThumbnail,thumbBytes} from '../profile/thumbnails.mjs';
import {localRedirect} from './mock-redirect.mjs';
// Browser connections are intercepted in-process. No HTTP listener or real login.
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {lab} from '../flush/lab.mjs';
import {connect} from './join.mjs';
import {root} from '../worker/r5-ui.mjs';
import {path} from '../profile/mock.mjs';
const {chromium}=createRequire(import.meta.url)(process.env.TART_PLAYWRIGHT_MODULE||'playwright');
const preview=process.argv.includes('--preview');
const browser=await chromium.launch({channel:'chrome',headless:!preview,args:['--disable-background-networking']});
const origin='http://127.0.0.1:9743';
const locks=JSON.parse(readFileSync('r5-lock.json'));
const results=[];
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const viewport={width:390,height:844};
const logoNames=['SIGIL-2027-App-Logo.png','MMD-2027-Wine-Red.svg'];
async function exercise(side,lang){
 const a=await lab(side);seed(a);const join=connect(a);
 const ctx=await browser.newContext({viewport,deviceScaleFactor:1,serviceWorkers:'block',acceptDownloads:false});
 const [owner,customer]=await Promise.all([ctx.newPage(),ctx.newPage()]);
 const errors=[],images=[],thumbnails=[];
 for(const p of [owner,customer]){
   p.setDefaultTimeout(5500);
   p.on('pageerror',e=>errors.push(e.message.slice(0,110)));
 }
 await ctx.route('**/*',async route=>{
   const req=route.request(),u=new URL(req.url()),page=req.frame().page();
   const post=req.method()==='POST' && page===owner && u.pathname===path && req.headers().origin===origin;
   if(u.origin!==origin || (req.method()!=='GET'&&!post)){errors.push('blocked');return route.abort()}
   try{
    let res;
    if(page===owner){
      res=await a.f.call(u.pathname+u.search,post?{method:'POST',headers:{'Content-Type':req.headers()['content-type']},body:req.postData()}:{});
    }else if(page===customer && logoNames.some(k=>u.pathname==='/brand/'+k)){
      res=await a.f.call('/sigil/model/dashboard-assets/'+u.pathname.slice(7));
    }else if(page===customer){
      res=await join.serve(new Request(u.href));
    }else return route.abort();
    if(post && res.status===303)res=localRedirect(res,path,origin);
    const body=Buffer.from(await res.arrayBuffer());

    if(u.searchParams.has('new_model_photo')){
      if(u.searchParams.has('variant'))thumbnails.push([u.searchParams.get('new_model_photo'),res.status,hash(body)]);
      else images.push([res.status,hash(body)]);
    }
    if(![200,303].includes(res.status))errors.push('HTTP '+res.status+' '+u.pathname);
    return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body});
   }catch(e){errors.push(e.message.slice(0,120));await route.abort()}
 });
 const capture=async(page,name)=>{
   await page.evaluate(async()=>{
     await document.fonts.ready;
     await Promise.all([...document.images].filter(i=>i.hasAttribute('src')).map(i=>i.decode()));
   });
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
   if(!preview)await page.screenshot({path:'verified/'+side+'-'+lang+'-'+name+'.png',animations:'disabled'});
 };
 const discovery=origin+'/my-mmd/home?view=discovery&lang='+lang;
 const tile=customer.locator('[data-curated-flush-photo="'+a.id+'"]');
 const pic=customer.locator('article .thumbnail img');
 const dialog=customer.locator('dialog');
 const full=customer.locator('dialog img');
 async function checkThumb(button,digest,requested){
   const img=button.locator('img');
   await img.evaluate(el=>el.decode());
   const meta=await img.evaluate(el=>[el.naturalWidth,el.naturalHeight,getComputedStyle(el).filter,el.src]);
   if(side==='public'){
     assert(meta[0]>=360 && meta[1]>=360);
     assert.equal(meta[2],'none');
     assert.equal(await img.evaluate(e=>getComputedStyle(e).objectFit),'contain');
   }else assert(meta[0]<=96 && meta[1]<=96 && meta[2].startsWith('blur('));
   assert.equal(new URL(meta[3]).searchParams.get('variant'),'thumbnail');
   assert.deepEqual(thumbnails.filter(t=>t[0]===a.id).at(-1),[a.id,200,hash(thumbBytes(digest,side))]);
   assert.equal(images.length,requested);
   assert.equal(await full.count(),0);
 }
 async function openPhoto(button,digest){
   const requested=images.length;
   await button.click();
   await full.waitFor();
   assert.deepEqual(images.at(-1),[200,digest]);
   assert.equal(images.length,requested+1);
   assert.equal(await dialog.locator('header,footer,a,nav,[data-profile],[src^="/brand/"]').count(),0);
   const meta=await full.evaluate(img=>{
     const rect=el=>{const {x,y,width,height}=el.getBoundingClientRect();return [x,y,width,height]};
     const css=getComputedStyle(img);
     return {photo:rect(img),dialog:rect(img.parentNode),fit:css.objectFit,radius:css.borderRadius,
       border:css.borderTopWidth,background:css.backgroundColor,scheme:img.src.split(':')[0],
       closeButtons:img.parentNode.querySelectorAll('button').length};
   });
   assert.deepEqual(meta,{photo:[0,0,390,844],dialog:[0,0,390,844],fit:'contain',radius:'0px',
     border:'0px',background:'rgb(0, 0, 0)',scheme:'blob',closeButtons:1});
 }
 async function closed(){
   await dialog.waitFor({state:'hidden'});
   await customer.waitForFunction(()=>!history.state?.flushViewer);
   assert.equal(await full.count(),0);
   assert.equal(await customer.locator('img[src^="blob:"]').count(),0);
 }
 const other=a.slots.get(side==='public'?'extreme':'standard');
 const otherKey=other.model_id;
 try{
   assert.equal(await a.release(a.owner),409);
   assert.equal(a.approve(a.owner),200);
   assert.equal(a.approve(a.owner,other),200);
   assert.equal(await a.release(a.owner,other),200);
   await customer.goto(discovery);
   assert.equal(await tile.count(),0);
   assert.equal(await a.release(a.owner),200);
   const initial=await a.receipt();
   const source=JSON.parse(a.rows.get('new-model-production/v1/runs/'+initial.run_id+'.json').text);
   const folderName=source.main_photo_folder_names[a.record.fields.drive_folder_id];
   assert.ok(folderName);
   await customer.reload();
   assert.equal(await tile.count(),1);
   assert.equal(await customer.locator('[data-curated-flush-photo="'+otherKey+'"]').count(),0);
   const original=locks.r5['tart-dash-'+side+'-r5.png'];
   await checkThumb(tile,original,0);
   await openPhoto(tile,original);
   await customer.locator('dialog button').click();
   await closed();
   await checkThumb(tile,original,1);
   assert(await tile.evaluate(e=>e.classList.contains('is-viewed')));
   await owner.goto(origin+root+'?lang='+lang);
   await owner.locator('dialog button').click();
   await owner.locator('.r5-dock a').last().click();
   assert.equal(await owner.locator('[name=main]:checked').getAttribute('value'),'demo_dash');
   await owner.locator('[value=demo_opening]').check();
   await owner.locator('[value=vip]').check();
   await owner.locator('button[type=submit]').click();
   await owner.locator('[name=revision][value="1"]').waitFor({state:'attached'});
   await owner.reload();
   assert.equal(await owner.locator('[name=main]:checked').getAttribute('value'),'demo_opening');
   assert.equal(await owner.locator('[name=group]:checked').count(),2);
   assert.equal((await a.receipt()).first_visible_at,initial.first_visible_at);
   assert.equal(await owner.locator('[data-customer-card] img').count(),1);
   assert.ok((await owner.locator('[data-customer-card] img').getAttribute('src'))===sampleThumbnail('opening',side));
   await capture(owner,'model');
   await customer.reload();
   const expected=locks.r5['tart-opening-'+side+'-r5.png'];
   assert.equal(await owner.locator('[data-model-id]').textContent(),folderName);
   assert.equal(await tile.locator('..').locator('[data-model-id]').textContent(),folderName);
   await checkThumb(tile,expected,1);
   await capture(customer,'discovery');
   await openPhoto(tile,expected);
   await customer.goBack();
   await closed();
   await tile.locator('..').locator('[data-profile]').click();
   await pic.waitFor();
   assert.equal(await pic.count(),1);
   await checkThumb(tile,expected,2);
   await customer.reload();
   await checkThumb(tile,expected,2);
   assert.equal(await customer.locator('h1[data-model-id]').textContent(),folderName);
   await capture(customer,'member');
   const profileLink=customer.url();
   const thumbnailLink=await pic.getAttribute('src');
   const originalURL=new URL(thumbnailLink,origin);
   originalURL.searchParams.delete('variant');
   assert.equal(new URL(profileLink).searchParams.get('lang'),lang);
   await openPhoto(tile,expected);
   await capture(customer,'photo');
   await customer.keyboard.press('Escape');
   await closed();
   await checkThumb(tile,expected,3);
   await openPhoto(tile,expected);
   await full.click();await closed();
   await checkThumb(tile,expected,4);
   // Hide while the thumbnail remains in the DOM. A tap must re-authorize.
   a.member.hiddenModels=[a.id];
   await tile.click();
   await customer.waitForFunction(()=>{const s=document.querySelector('dialog [role=status]');return s.textContent===s.dataset.unavailable});
   assert.equal(await full.count(),0);
   assert.deepEqual(images.at(-1),[404,hash(Buffer.alloc(0))]);
   await customer.locator('dialog button').click();
   await closed();
   await customer.locator('article a.back-link').click();
   await owner.reload();
   assert.equal(await owner.locator('[data-customer-card]').count(),0);
   await owner.locator('[data-customer-unavailable]').waitFor();
   await customer.reload();
   assert.equal(await tile.count(),0);
   const revoked=await customer.evaluate(async urls=>Promise.all(urls.map(async u=>(await fetch(u,{cache:'no-store'})).status)),[profileLink,thumbnailLink,originalURL.href]);
   assert.deepEqual(revoked,[404,404,404]);
   assert.deepEqual(errors.sort(),['HTTP 404 /my-mmd/',...Array(3).fill('HTTP 404 /my-mmd/home')]);
   await capture(customer,'hidden');
   a.member.hiddenModels=[];
   await owner.reload();
   assert.equal(await owner.locator('[data-customer-card]').count(),1);
   await customer.reload();
   assert.equal(await tile.count(),1);
   results.push({side,lang,viewport,ownerRelease:true,originalMatches:true,replacementMatches:true,
     editorMatchesRestrictedViewer:true,firstVisiblePreserved:true,oneMainAfterReload:true,thumbnail:side==='public'?'clear':'blurred',fullSizeBeforeTap:false,modelIdMatchesFolder:true,fullViewport:[390,844],fit:"contain",brandInViewer:false,closeButtonEscapeBackTap:true,
     deniedWhenHiddenWhileOpen:true,revokedProfileThumbAndImage:revoked,hiddenFromGrid:true});
   console.log('PASS',side,lang,side==='public'?'clear':'blurred','Model ID matched > full screen > profile > full screen > revoked 404/404/404');
 }catch(e){console.log('failed',side,lang,errors);throw e}
 finally{if(!preview)await ctx.close()}
}
try{
 if(preview){
   await exercise('public','th');await exercise('sigil','th');
   console.log('Preview only. Save in the model tab and refresh the member tab. The mock viewer is Premium with 50 lifetime points.');
   await new Promise(done=>{browser.once('disconnected',done);for(const c of browser.contexts())for(const p of c.pages())p.once('close',()=>{if(browser.contexts().every(c=>!c.pages().length))done()})});
 }else{
   for(const lang of ['th','en','zh'])for(const side of ['public','sigil'])await exercise(side,lang);
   writeFileSync('verified/flow-browser.json',JSON.stringify(results,null,2)+'\n');
 }
}finally{await browser.close()}
