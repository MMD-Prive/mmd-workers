// Run with Node 22+, Playwright and Chrome. All browser requests are intercepted.
// No real LINE login, Cloudflare, media or Airtable access.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire, register } from 'node:module';

register('data:text/javascript,' + encodeURIComponent(`
  export async function resolve(id, context, next) {
    if (id === 'cloudflare:workers') return {url:'data:text/javascript,export class WorkerEntrypoint {};export class DurableObject {}',shortCircuit:true};
    return next(id,context);
  }`));
const {default:worker} = await import('../../member-pages-worker/src/model-console-live-entrypoint.js');
globalThis.fetch = async () => { throw Error('External requests disabled'); };

const { chromium } = createRequire(import.meta.url)('playwright');
const origin = 'https://mmdbkk.com';
const publicPage = 'https://www.mmdbkk.com/profiles';
const prefix = '/member/api/liff/profiles';
const embed = readFileSync(new URL('./member-profiles-v1.html', import.meta.url), 'utf8');
const kv = new Map();
const member = 'U' + '1'.repeat(32);
const denied = 'U' + '2'.repeat(32);
let subject = member;
const env = {
  // The Worker resolves membership from the LINE ID in its own session.
  AIRTABLE_BASE_ID:'fixture', AIRTABLE_API_KEY:'test-only', AIRTABLE_TABLE_MEMBER_ENTITLEMENTS:'grants',
  AIRTABLE_HTTP:{async fetch(request) {
    const url = new URL(request.url);
    const table = url.pathname.split('/').pop();
    const rows = fields => Response.json({records:[{fields}]});
    if (table === 'grants' && url.searchParams.get('filterByFormula')?.includes(member))
      return rows({capability:'public_member',member_status:'active',line_user_id:member});
    if (table === 'tblwUa8ySWln8OfaJ') return rows({
      fld3KMefCywUTNIoQ:'public_model',fldInXMklAz53CiCq:'accepted',fldHk2h9Rf6g5UlZw:'approved',
      fldUIqNSM6Z9dK8Tj:'Fixture A',fldE5jq01JlYtvSP7:'pma_Test',fldBPLNmVfbfjsNeN:['recModel001'],
      fldJ9ldETtMF2Qbqf:{consent:true,upload_session_id:'pmu_Test',uploads:[{kind:'photo',upload_ref:'pmu_ref_Fixture'}],
        mmd_member_profile:{approved:true,approved_by:'per',approved_at:'2026-10-04T17:00:00Z',
          audience:'mmd_members',canonical_model_id:'recModel001',asset_id:'pmua_Fixture'}},
    });
    if (table === 'tblEhg3dsFzPERpNQ') return rows({
      fldSKeoWClypsbPNF:'pmua_Fixture',fldPCr17XtTGH52BZ:'pma_Test',fldGmoadvfKK2NHJn:'photo',
      fldOy0nJXvYH1zzrL:'mmd-private-public-model-uploads',fldDhx8xsUUFB8D8N:'attached',
      fldGTJmeQkiSD4NEP:'public-model/v1/2026/10/03/pmu_Test/pmu_ref_Fixture.png',
      fldJIwNkFsNKuhgp1:'approved',fldE0qlrPfZXzTjnp:'image/png',
    });
    return Response.json({records:[]});
  }},
  PUBLIC_MODEL_UPLOADS_R2:{get:async()=>({body:png})},
  LINE_LOGIN_CHANNEL_ID: '2000000000',
  LINE_ID_TOKEN_VERIFIER:{fetch:async()=>Response.json({
    aud:env.LINE_LOGIN_CHANNEL_ID,sub:subject,exp:Math.floor(Date.now()/1000)+600,
  })},
  LIFF_SESSION_SECRET: 'test-only-'.repeat(5),
  MEMBER_STATUS_RESOLVER_SECRET: 'test-only-'.repeat(5),
  LIFF_IDENTITY_KV: {
    get: async k => JSON.parse(kv.get(k) || 'null'),
    put: async (k,v) => kv.set(k,v),
    delete: async k => kv.delete(k),
  },
  LIFF_GATEWAY_STORE: {
    upsertSession: async () => ({record_id:'recFixture'}),
    recordDecision(){}, loadScreen(){}, resolvePackage(){}, hasHallAudienceInventory(){},
  },
  MEMBER_STATUS_RESOLVER: {fetch: async () => Response.json({ok:true, data:{
    member_exists:true, member_id:subject === member ? 'fixture-a' : 'fixture-b', profile:{tier:'Standard'},
  }})},
};
const browser = await chromium.launch({channel:'chrome', headless:true});
const context = await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'block',offline:true});
const page = await context.newPage();
page.setDefaultTimeout(5000);
const errors = [];
page.on('pageerror', e => errors.push(e.message));
const count = {lists:0, photos:0};
let delayPhoto, photoReady, expireBeforePhoto = false;
const photoPath = prefix+'/fixture-a/photo';
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');

async function handle(route) {
  const r = route.request();
  const url = new URL(r.url());
  const headers = await r.allHeaders();
  if (url.href === publicPage) {
    assert.ok(!headers.cookie?.includes('__Host-mmd_liff_session='));
    return route.fulfill({contentType:'text/html; charset=utf-8',body:'<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><div id="mp8-directory">Public</div>'+embed});
  }
  if (url.pathname === '/favicon.ico') return route.fulfill({status:204});
  assert.equal(url.origin,origin);
  if (url.href === origin+'/member/liff?world=public')
    return route.fulfill({contentType:'text/html',body:'<!doctype html><title>Mock LINE</title>'});
  assert.ok(url.pathname.startsWith(prefix));
  const photo = url.pathname === photoPath;
  const panel = url.pathname === prefix+'/panel';
  assert.ok(photo || panel || url.pathname === prefix);
  if (!panel) count[photo?'photos':'lists']++;
  if (photo && expireBeforePhoto) kv.clear();
  const res = await worker.fetch(new Request(url,{headers}),env,{});
  assert.ok([200,401,403].includes(res.status),url.pathname+' returned '+res.status);
  if (photo && delayPhoto) {
    assert.equal(res.status,200);
    photoReady();
    await delayPhoto;
  }
  return route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),
    body:Buffer.from(await res.arrayBuffer())});
}

// Transfer only cookies emitted by the real login/logout code to this isolated browser.
async function login(as) {
  subject = as;
  const res = await worker.fetch(new Request(origin+'/member/api/liff/'+(as?'start':'logout'),{
    method:'POST',headers:{origin,'content-type':'application/json'},body:JSON.stringify(as?{id_token:'fixture'}:{}),
  }),env,{});
  assert.equal(res.status,200);
  // Reproduce only the two root-path host cookies. Discovery scopes its own cookie to /sigil/api/.
  const cookies = res.headers.getSetCookie().filter(raw =>
    raw.startsWith('__Host-mmd_liff_session=') || raw.startsWith('__Host-mmd-account-epoch=')
  ).map(raw=>{
    assert.match(raw,/; Secure/);
    assert.doesNotMatch(raw,/; Domain=/i);
    const [name,value] = raw.split(';')[0].split('=');
    return {name,value,url:origin+'/',httpOnly:raw.includes('; HttpOnly'),secure:true,sameSite:'Strict',
      ...(raw.includes('Max-Age=0')?{expires:1}:{})};
  });
  assert.equal(cookies.length,2);
  assert.ok(cookies.some(c=>c.name==='__Host-mmd_liff_session' && c.httpOnly));
  assert.ok(cookies.some(c=>c.name==='__Host-mmd-account-epoch' && !c.httpOnly));
  await context.addCookies(cookies);
}
try {
  await context.route('**/*', async route=>{
    try { await handle(route); } catch (e) { errors.push(e.message); await route.abort(); }
  });
  if (process.argv.includes('--legacy')) {
    await page.addInitScript(()=>Object.defineProperty(window,'cookieStore',{value:undefined}));
  }
  await page.clock.install();
  await page.goto(publicPage);
  const frame=page.frameLocator('iframe');
  const name=frame.getByText('Fixture A',{exact:true});
  const guest=frame.locator('#login');
  const check=frame.locator('#retry');
  const limited=frame.getByText('บัญชีนี้ยังไม่มีสิทธิ์ดูโปรไฟล์สมาชิก',{exact:true});
  const idle=async()=>{
    const baseline={...count};
    await page.clock.fastForward(180000);
    await page.waitForTimeout(100);
    assert.deepEqual(count,baseline);
  };
  await guest.waitFor();
  assert.equal(await guest.evaluate(el=>el.href),origin+'/member/liff?world=public');
  assert.equal(await guest.getAttribute('target'),'_top');
  await idle();
  assert.equal(count.lists,0);
  await Promise.all([page.waitForURL(origin+'/member/liff?world=public'),guest.click()]);
  await login(member);
  await page.goBack();
  assert.equal(page.url(),publicPage);
  await name.waitFor();
  await page.reload();
  await name.waitFor();
  assert.equal(await page.locator('#mp8-directory').innerText(),'Public');
  assert.equal(await page.evaluate(()=>document.querySelector('iframe').contentDocument),null);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),390);
  console.log('PASS guest idle, apex login, isolated member frame, 390px');
  await login(denied);
  await limited.waitFor();
  assert.equal(await name.count(),0);
  await idle();
  let release;
  delayPhoto=new Promise(resolve=>{release=resolve;});
  const inFlight=new Promise(resolve=>{photoReady=resolve;});
  await login(member);
  await Promise.race([
    inFlight, new Promise((_,reject)=>setTimeout(()=>reject(Error('No delayed photo')),5000).unref()),
  ]);
  await login(denied);
  await limited.waitFor();
  release();
  delayPhoto=null;
  await idle();
  assert.equal(await name.count(),0);
  console.log('PASS account switch at rest and during photo load, no 403 polling');
  await login(member);
  await name.waitFor();
  kv.clear();
  await page.clock.fastForward(61000);
  await guest.waitFor();
  assert.equal(await name.count(),0);
  await idle();
  expireBeforePhoto=true;
  const photoDenied=page.waitForResponse(r=>r.url()===origin+photoPath&&r.status()===401);
  await login(member);
  await photoDenied;
  await guest.waitFor();
  await idle();
  expireBeforePhoto=false;
  const retryList=page.waitForResponse(r=>r.url()===origin+prefix&&r.status()===401);
  await check.click();
  await retryList;
  await guest.waitFor();
  await idle();
  await login(member);
  await name.waitFor();
  await login(null);
  await guest.waitFor();
  assert.equal(await name.count(),0);
  await idle();
  assert.deepEqual(errors,[]);
  console.log('PASS list/photo 401 stop, explicit retry and logout');
} finally {
  await browser.close();
}
