const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
import assert from 'node:assert/strict';
const origin = 'http://127.0.0.1:' + (process.env.MMD_PREVIEW_PORT || 8874);
const browser=await chromium.launch({channel:'chrome'});
try{
const context=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
const page = await context.newPage();
const pageErrors = [];
page.on('pageerror', error => pageErrors.push(error.message));
for(const [world,name] of [['curated','HITO'],['sigil','HIRO']]){
 await page.goto(origin+'/start?world='+world,{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'ปิดโฆษณา'}).click();
 await page.locator('.next-home-hero').waitFor({timeout:10000});
 await page.waitForFunction(() => [...document.querySelectorAll('.next-home-hero img')].some(image => image.complete && image.naturalWidth > 0));
 const intro=page.locator('.next-intro-skip');if(await intro.isVisible().catch(()=>false))await intro.click();
 await page.locator('.next-intro').waitFor({state:'hidden',timeout:8000});
 const menu=page.locator('details.next-fold').first();await menu.locator('summary').click();assert.equal(await menu.getAttribute('open'),'');await menu.locator('summary').click();assert.equal(await menu.getAttribute('open'),null);
 assert.equal(await page.evaluate(() => innerWidth), 390);
 await page.screenshot({path:'screenshots/'+world+'-home.png',fullPage:true,animations:'disabled'});
 await page.locator('.next-cast button').filter({hasText:name}).click();
 await page.locator('[data-companion='+name+']').click();
 await page.getByRole('button',{name:'เลือกเป็นผู้ช่วยหลัก',exact:true}).click();
 await page.getByRole('heading',{name:'มีคนอยู่ข้างคุณแล้ว'}).waitFor();
 console.log(world,'AD closed, fold works, saved',name);
}
for(const [world,name] of [['sigil','HIRO'],['curated','HITO']]){
 await page.goto(origin+'/start?world='+world,{waitUntil:'domcontentloaded'});
 await page.getByRole('button',{name:'ปิดโฆษณา'}).click();await page.locator('.next-home-hero').waitFor();await page.reload({waitUntil:'domcontentloaded'});await page.locator('.next-home-hero').waitFor();
 const intro=page.locator('.next-intro-skip');if(await intro.isVisible().catch(()=>false))await intro.click();await page.locator('.next-intro').waitFor({state:'hidden',timeout:8000});
 await page.locator('.next-cast button').filter({hasText:name}).click();
 assert.equal(await page.locator('[data-companion='+name+']').getAttribute('aria-pressed'),'true');
 assert.equal(await page.evaluate(() => innerWidth), 390);
 await page.screenshot({path:'screenshots/'+world+'-companion.png',fullPage:true,animations:'disabled'});
 console.log(world,'reload retained',name);
}
assert.deepEqual(pageErrors, []);
}finally{await browser.close()}
