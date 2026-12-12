import assert from 'node:assert/strict';
import {mkdir,writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
import {lab} from '../flush/lab.mjs';
import {openSelectionStore} from '../flush/selection-store.mjs';
import {connect} from './join.mjs';
import {deposit,seed} from './seed.mjs';

const {chromium}=createRequire(import.meta.url)(process.env.TART_PLAYWRIGHT_MODULE||'playwright');
const output=new URL('../phase123-results/chrome/',import.meta.url);
const origin='http://127.0.0.1:9743';
const viewport={width:390,height:844};
const frame={x:0,y:0,...viewport};
const result={mode:'local synthetic QA',selectionStore:'in-memory SQLite',viewport,browser:null,cases:[]};
const browser=await chromium.launch({channel:'chrome',headless:true,args:[
  '--disable-background-networking','--host-resolver-rules=MAP * ~NOTFOUND'
]});
result.browser=browser.version();
await mkdir(output,{recursive:true});

async function thumbnail(image,side) {
  const metrics=await image.evaluate(async img=>{
    await img.decode();
    return {width:img.naturalWidth,filter:getComputedStyle(img).filter,
      variant:new URL(img.src).searchParams.get('variant')};
  });
  assert.equal(metrics.variant,'thumbnail');
  assert.ok(side==='public'
    ?metrics.width===360&&metrics.filter==='none'
    :metrics.width<=96&&metrics.filter.startsWith('blur('),JSON.stringify(metrics));
  return {width:metrics.width,filter:metrics.filter};
}

async function run(side,lang,selectionStore) {
  const a=await lab(side,{selectionStore});
  seed(a);
  const {serve,x,key}=connect(a);
  assert.equal(a.approve(a.owner),200);
  assert.equal(await a.release(a.owner),200);
  assert.equal((await a.save('demo_opening',['premium','vip'])).status,303);

  // Track the identity actually resolved by the mock service without saving tokens or IDs.
  const sessionStore=x.env.VFINAL_QA_SESSIONS;
  const getSession=sessionStore.get.bind(sessionStore),sessions=[];
  sessionStore.get=async key=>{
    const session=await getSession(key);
    if(session)sessions.push({key,session});
    return session;
  };
  const context=await browser.newContext({viewport,deviceScaleFactor:1,hasTouch:true,
    serviceWorkers:'block',acceptDownloads:false});
  const page=await context.newPage();
  page.setDefaultTimeout(7000);
  const faults=[],full=[];
  page.on('pageerror',error=>faults.push(error.message));
  await context.routeWebSocket('**/*',socket=>{faults.push('unexpected WebSocket');socket.close()});
  await context.route('**/*',async route=>{
    const request=route.request();
    const url=new URL(request.url());
    const method=request.method();
    if(url.origin!==origin||!['GET','POST'].includes(method)){
      faults.push('unexpected request');return route.abort();
    }
    try{
      // The pinned V Final static app is external to this offline fixture. Supply
      // its render surface only. The real QA booking.js must build the CTA itself.
      if(url.pathname.startsWith('/my-mmd/_vfinal/')){
        const file=url.pathname.split('/').pop();
        if(['skin.css','skin-refresh.css','skin-v1.css'].includes(file))
          return route.fulfill({contentType:'text/css',body:''});
        if(['thai-districts.js','asset-map.js','app.js'].includes(file))
          return route.fulfill({contentType:'application/javascript',body:file==='app.js'?
            `var app=document.getElementById('app'),state={},demoModels=[],world,current;
              function render(){
                app.replaceChildren(...demoModels.map(row=>{
                  const button=document.createElement('button');
                  button.dataset.model=row.name;button.textContent=row.name;return button;
                }));
              }`:''});
        faults.push('unexpected static asset');return route.abort();
      }
      const response=url.pathname.startsWith('/brand/')
        ?await a.f.call('/sigil/model/dashboard-assets/'+url.pathname.slice(7))
        :await serve(new Request(url,{method,headers:request.headers(),body:request.postData()??undefined}));
      if(url.searchParams.has('new_model_photo')&&!url.searchParams.has('variant'))full.push(response.status);
      return route.fulfill({status:response.status,headers:Object.fromEntries(response.headers),
        body:Buffer.from(await response.arrayBuffer())});
    }catch(error){faults.push(error.message);return route.abort()}
  });
  const home='/my-mmd/home?view=discovery&lang='+lang;
  const modelApi='/api/member/app/model-profile?model='+key;
  const booking=side==='public'?'/my-mmd/booking':'/my-mmd/sigil/booking';
  const otherBooking=side==='public'?'/my-mmd/sigil/booking':'/my-mmd/booking';
  const bookedProfile='/my-mmd/qa-preview/model-profile.html?model='+key;
  const fullPath='/my-mmd/home?view=discovery&new_model_photo='+a.id;
  const profilePath='/my-mmd/?model_profile='+a.id+'&lang='+lang;
  const photo='[data-curated-flush-photo="'+a.id+'"]';
  const dialog=page.locator('dialog[data-curated-flush-dialog]');
  const shot=name=>page.screenshot({path:fileURLToPath(new URL(side+'-'+lang+'-'+name+'.png',output)),
    animations:'disabled'});
  const statuses=paths=>page.evaluate(list=>Promise.all(list.map(async path=>
    (await fetch(path,{cache:'no-store'})).status)),paths);
  const postPortrait=()=>page.evaluate(async id=>(await fetch('/my-mmd/profiles/action?id='+id+'&op=portrait',
    {method:'POST',headers:{'x-profile-preview':'1'}})).status,a.id);
  async function openFull(button) {
    await button.tap();
    const picture=dialog.locator('img');
    await picture.waitFor();
    const metrics=await picture.evaluate(img=>{
      const image=getComputedStyle(img),dialog=getComputedStyle(img.parentElement);
      return {width:img.naturalWidth,fit:image.objectFit,filter:image.filter,
        border:image.borderTopWidth,radius:image.borderTopLeftRadius,dialogBorder:dialog.borderTopWidth,
        dialogRadius:dialog.borderTopLeftRadius};
    });
    assert.deepEqual(await dialog.boundingBox(),frame);
    assert.deepEqual(await picture.boundingBox(),frame);
    assert.equal(await dialog.locator(':scope > button').count(),1);
    assert.equal(await dialog.locator('header, nav, footer, iframe, .hero-label').count(),0);
    assert.ok(metrics.width>360);
    assert.deepEqual(metrics,{width:metrics.width,fit:'contain',filter:'none',border:'0px',
      radius:'0px',dialogBorder:'0px',dialogRadius:'0px'});
    return metrics.width;
  }
  async function closeFull() {
    await dialog.locator(':scope > button').tap();
    await page.waitForFunction(()=>!history.state?.flushViewer&&!document.querySelector('dialog[open]'));
    assert.equal(await dialog.locator('img').count(),0);
  }
  try{
    assert.equal((await page.goto(origin+home)).status(),200);
    assert.equal(await page.locator('html').getAttribute('lang'),lang);
    const homeThumb=await thumbnail(page.locator(photo+' img'),side);
    assert.deepEqual(full,[]);
    const homeFullWidth=await openFull(page.locator(photo));
    assert.deepEqual(full,[200]);
    await closeFull();

    await page.locator(photo+' + [data-profile]').tap();
    await page.waitForURL(origin+profilePath);
    assert.equal(await page.locator('html').getAttribute('lang'),lang);
    const modelName=await page.locator('#model-name').textContent();
    assert.equal(modelName,(await a.profile()).name);
    const profileThumb=await thumbnail(page.locator('.hero img'),side);
    assert.deepEqual(full,[200]);
    if(lang==='th')await shot('profile');
    const fullWidth=await openFull(page.locator('.hero '+photo));
    assert.equal(fullWidth,homeFullWidth);
    assert.deepEqual(full,[200,200]);
    if(lang==='th')await shot('fullscreen');
    await closeFull();

    assert.ok(sessions.length>0);
    const beforeRefresh=sessions.length;
    assert.equal((await page.reload()).status(),200);
    assert.equal(page.url(),origin+profilePath);
    assert.deepEqual(await thumbnail(page.locator('.hero img'),side),profileThumb);
    assert.ok(sessions.length>beforeRefresh);
    assert.ok(sessions.every(({key,session})=>key===sessions[0].key&&session===sessions[0].session));
    assert.deepEqual(full,[200,200]);

    const api=await page.evaluate(async path=>{
      const response=await fetch(path,{cache:'no-store'});
      const data=await response.json();
      return {status:response.status,items:data.items};
    },modelApi);
    assert.equal(api.status,200);
    assert.equal(api.items.length,1);
    assert.equal(api.items[0].scope,side==='public'?'public':'private');
    assert.equal(api.items[0].main_photo.thumbnail,fullPath+'&variant=thumbnail');
    const bookingPage=await page.evaluate(async path=>{
      const response=await fetch(path,{cache:'no-store'});
      const doc=new DOMParser().parseFromString(await response.text(),'text/html');
      return {status:response.status,lane:doc.body.dataset.lane,
        models:JSON.parse(decodeURIComponent(doc.body.dataset.catalog))};
    },booking);
    assert.equal(bookingPage.status,200);
    assert.equal(bookingPage.lane,side==='public'?'curated':'sigil');
    assert.equal(bookingPage.models.length,1);
    assert.equal(bookingPage.models[0].key,key);
    assert.equal(bookingPage.models[0].name,modelName);
    const bookingStatuses=await statuses([bookedProfile,otherBooking]);
    assert.deepEqual(bookingStatuses,[200,403]);
    const intoBooking=await page.goto(origin+booking+'?lang='+lang);
    assert.equal(intoBooking.status(),200);
    const link=page.locator('.qa-model a');
    assert.equal(await link.count(),1);
    assert.equal(await link.textContent(),({th:'ดูโปรไฟล์',en:'View profile',zh:'查看资料'})[lang]);
    await link.tap();
    await page.locator('#profile-view').waitFor();
    assert.equal(await page.locator('html').getAttribute('lang'),lang);
    assert.equal(await page.locator('#model-name').textContent(),modelName);
    assert.equal(await postPortrait(),404);
    deposit(a);
    assert.equal(await postPortrait(),200);

    a.member.hiddenModels=[a.id];
    const directPaths=[profilePath,modelApi,bookedProfile,fullPath,fullPath+'&variant=thumbnail'];
    const hiddenStatuses=await statuses(directPaths);
    assert.deepEqual(hiddenStatuses,[404,404,404,404,404]);
    assert.equal(await postPortrait(),404);
    assert.equal((await page.goto(origin+home)).status(),200);
    assert.equal(await page.locator(photo).count(),0);
    a.member.hiddenModels=[];
    x.identity.member_profile.membership_status='revoked';
    const revokedStatuses=await statuses(directPaths);
    assert.deepEqual(revokedStatuses,[403,403,403,403,403]);
    x.identity.member_profile.membership_status='active';
    x.identity.expires_at=0;
    const expiredSessionStatuses=await statuses(directPaths);
    assert.deepEqual(expiredSessionStatuses,[401,401,401,401,401]);
    assert.deepEqual(faults,[]);
    return {side,lang,homeThumb,profileThumb,fullWidth,fullFrame:frame,
      sameSessionAfterRefresh:true,fullRequestedOnlyOnTap:true,
      booking:{renderer:'mock V Final shell + QA booking.js',ctaTap:true,locale:lang,catalog:200,profileDestination:bookingStatuses[0],otherLane:bookingStatuses[1]},
      protectedMediaStatuses:[404,200,404],hiddenStatuses,revokedStatuses,expiredSessionStatuses,
      unexpectedRequests:0};
  }finally{
    if(faults.length)console.error(side,lang,faults);
    await context.close();
  }
}

try{
  for(const side of ['public','sigil']){
    for(const lang of ['th','en','zh']){
      const selectionStore=openSelectionStore(':memory:');
      try{result.cases.push(await run(side,lang,selectionStore))}
      finally{selectionStore.close()}
      console.log('PASS',side,lang);
    }
  }
  await writeFile(new URL('results.json',output),JSON.stringify(result,null,2)+'\n');
}finally{
  await browser.close();
}
