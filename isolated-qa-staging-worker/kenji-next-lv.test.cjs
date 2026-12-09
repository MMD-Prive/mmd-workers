const assert = require('node:assert/strict');
const {localFiles} = require('./next-lv/next-lv-assets.mjs');
const {JSDOM, ResourceLoader, VirtualConsole} = require('jsdom');
// Paths the hardlock-home skin serves as the verified MY MMD entry (anything else on /my-mmd/ is qa_route_not_found).
const servedPaths = JSON.parse(require('node:fs').readFileSync(require('node:path').join(__dirname,'next-lv','hardlock-home.mjs'),'utf8')
  .match(/const verifiedEntry=(\[[^\]]+\])/)[1].replace(/'/g,'"'));
const qaOrigin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const productionLineUrl = 'https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status';
const cases = ['home','sigil-home','news','article','story','services','menu','membership','red','points','wallet','history','profile','care','coupon','coupon-terms','access','access-pending','about','hiei-y4','network-error','session-expired','booking-denied','booking-error','concierge'];
function fixture(world) {
  return 'window.MMDBridge = ' + `{
    LIFF_SESSION_URL: ${JSON.stringify(productionLineUrl)},
    provider: {
      getDashboard: async () => ({}),
      getMembership: async () => ({brandAudience: ${JSON.stringify(world)}, access: 'granted'}),
      getProfile: async () => ({}),
      getPoints: async () => ({}),
      getCredits: async () => ({}),
      getCoupons: async () => ({items:[]}),
      getHistory: async () => ({items:[]})
    },
    isMembershipResolved: () => true,
    isSessionRequiredError: () => false,
    isPointsResolved: () => false,
    fetchCredits: async () => ({}),
    selectWallet: () => ({resolved:false}),
    isHistoryResolved: () => false,
    isCouponsResolved: () => false,
    pointsBalanceForDisplay: () => null,
    memberFailureKind: () => 'fixture',
    formatMemberDate: value => value ? String(value).slice(0,10) : null
  }`;
}
class Source extends ResourceLoader {
  constructor(world){super();this.world=world}
  fetch(url) {
    const name = new URL(url).pathname.replace('/my-mmd-next-lv/','');
    if (name === 'bridge.js') return Promise.resolve(Buffer.from(fixture(this.world)));
    if (name.endsWith('.js') || name.endsWith('.css')) return Promise.resolve(Buffer.from(localFiles[name]));
    return null;
  }
}
const premiumBody = {member:{tier:'Premium',state:'active',expiresAt:'2027-01-31'},offer:{amount:2500,expiresAt:'2029-01-31'}};
let membershipBody = premiumBody;
async function load(world, view, lang = 'th', origin = qaOrigin, membershipStatus = 200) {
  const errors=[];
  const console = new VirtualConsole();
  console.on('jsdomError', error => { if(!error.message.includes('Could not parse CSS')) errors.push(error); });
  const dom = new JSDOM(localFiles['index.live.html'], {
    url: origin+'/my-mmd/home?view='+view+'&world='+world+'&lang='+lang,
    pretendToBeVisual:true, runScripts:'dangerously', resources:new Source(world), virtualConsole:console,
    beforeParse(window){window.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});window.scrollTo=()=>{};window.fetch=async(url)=>url==='/qa/next-lv/home-access'?({ok:true,status:200,json:async()=>({audience:world})}):url==='/qa/next-lv/membership'?({ok:membershipStatus===200,status:membershipStatus,json:async()=>membershipBody}):({ok:false,status:404,json:async()=>({})});}
  });
  await new Promise(resolve => dom.window.addEventListener('load',resolve,{once:true}));
  await new Promise(resolve => setImmediate(resolve));
  const doc = dom.window.document;
  assert.equal(doc.documentElement.dataset.mmdApp,'2027',view);
  assert.ok(doc.querySelector('#app main')?.textContent.trim(),view);
  assert.deepEqual(errors.map(e=>e.message),[],view);
  return dom;
}
(async()=>{
  let checked=0;
  for(const world of ['public','sigil']){
    for(const view of cases.filter(v=>v!==(world==='sigil'?'home':'sigil-home'))){
      const dom=await load(world,view);
      await new Promise(resolve => setImmediate(resolve)); dom.window.close();checked++;
    }
    for(const lang of ['th','en','zh']){
      const dom=await load(world,'concierge',lang);
      const doc=dom.window.document;
      assert.match(doc.querySelector('#kenji-title')?.textContent || doc.querySelector('main').textContent.slice(0,300),/วันนี้|How can|今天/);
      assert.equal(doc.documentElement.lang,lang==='zh'?'zh-CN':lang);
      assert.deepEqual([...doc.querySelectorAll('.kenji-actions > button')].map(x=>x.dataset.go),['booking','history','membership','care']);
      const bookingUrl=dom.window.eval('RT.bookingUrl(world)');
      // Both worlds use the one booking surface isolated QA serves; the server chooses Curated or SĪGIL PRIVATE.
      const destination = new URL(bookingUrl, dom.window.location.href);
      assert.equal(destination.origin, dom.window.location.origin);
      assert.equal(destination.pathname, world === 'sigil' ? '/sigil/booking' : '/booking');
      assert.equal(destination.search, '');
      const portrait=doc.querySelector('.kenji-portrait img').getAttribute('src');
      assert.equal(portrait,world==='sigil'?'kenji-booking/private-concierge.webp':'assets/kenji-mmd-prive-suit-v2.webp');
      for(const view of ['history','membership','care']){
        doc.querySelector('.kenji-actions [data-go="'+view+'"]').click();
        assert.equal(new URL(dom.window.location.href).searchParams.get('view'),view);
        dom.window.eval("go('concierge', world)");
      }
      await new Promise(resolve => setImmediate(resolve)); dom.window.close();checked++;
    }
  }
  for (const [audience, home, first, second] of [
    ['public','home','HITO','HIMA'], ['sigil','sigil-home','HIRO','HIEI'],
  ]) {
    const dom = await load(audience,home);
    const doc = dom.window.document;
    const choose = name => {
      doc.querySelector('.companion-card [data-go="companions"]').click();
      doc.querySelector('[data-companion="'+name+'"]').click();
      doc.querySelector('[data-ui="save-companion"]').click();
    };
    choose(first);
    assert.equal(new URL(dom.window.location.href).searchParams.get('view'),'companion-saved');
    dom.window.eval("go(uiHome(),world)");
    assert.equal(doc.querySelector('.companion-card strong').textContent,first);
    dom.window.Storage.prototype.setItem = () => { throw new Error('Cannot persist'); };
    choose(second);
    assert.equal(new URL(dom.window.location.href).searchParams.get('view'),'companions');
    assert.match(doc.querySelector('#toast').textContent,/เก็บการเลือกไว้หลังรีเฟรชไม่ได้/);
    dom.window.eval("go(uiHome(),world)");
    assert.equal(doc.querySelector('.companion-card strong').textContent,first);
    dom.window.close();
    checked++;
  }
  for (const origin of ['https://mmdbkk.com', 'https://www.mmdbkk.com']) {
    for (const world of ['public', 'sigil']) {
      for (const lang of ['th', 'en', 'zh']) {
        const dom = await load(world, 'concierge', lang, origin);
        const doc = dom.window.document;
        assert.equal(dom.window.eval('RT.bookingUrl(world)'), world === 'sigil' ? '/sigil/booking' : '/booking');
        const chat = doc.querySelector('main a[href="/member/kenji"]');
        assert.equal(chat?.textContent, {th: 'พิมพ์ถาม Kenji', en: 'Ask Kenji', zh: '询问 Kenji'}[lang]);
        assert.equal(doc.querySelector('[data-kenji-sample]'), null);
        dom.window.eval("go('menu', world)");
        assert.equal(doc.querySelector('main a[href="/member/payments"]')?.href, origin + '/member/payments');
        assert.equal(doc.querySelector('[data-go="qa-payments"]'), null);
        dom.window.close();
        checked++;
      }
    }
  }
  for (const status of [200, 401, 403, 503]) {
    const dom = await load('sigil','membership','th',qaOrigin,status);
    const main = dom.window.document.querySelector('main');
    if (status === 200) {
      for (const value of ['Premium','สมาชิกปัจจุบัน','31 ม.ค. 2570','2,500 บาท','31 ม.ค. 2572']) assert.ok(main.textContent.includes(value), value);
      // Premium has retouched card art; no test-package flag without simulated.
      assert.equal(main.querySelector('figure.member-card-art img')?.getAttribute('src'),'member-card/premium.webp');
      assert.equal(main.querySelector('.member-card-flag'),null);
      assert.doesNotMatch(main.textContent,/แพ็กเกจทดสอบ/);
    } else {
      assert.doesNotMatch(main.textContent,/2,500|Premium/);
      if (status === 401) assert.match(main.innerHTML,/2012247942-w3oDpgpB/);
      else assert.ok(main.querySelector('[data-rt="reload"]'));
    }
    dom.window.close();
    checked++;
  }
  membershipBody = {...premiumBody, simulated:true};
  {
    const dom = await load('sigil','membership');
    const main = dom.window.document.querySelector('main');
    // The flag sits on the card art, so it is seen on the first screen.
    const card = main.querySelector('figure.member-card-art');
    assert.equal(card.querySelector('img').getAttribute('src'),'member-card/premium.webp');
    assert.equal(card.querySelector('.member-card-flag').textContent,'แพ็กเกจทดสอบ');
    assert.equal(card.querySelector('figcaption strong').textContent,'Premium');
    assert.equal(main.textContent.split('แพ็กเกจทดสอบ').length,2);
    dom.window.close();
    checked++;
  }
  // Each SĪGIL tier picks its own card; a Curated tier never gets SĪGIL art, and a tier without art keeps the plain card.
  for (const [world, tier, art] of [['sigil','Standard','standard'],['sigil','VIP','vip'],['sigil','Black Card','black-card'],['sigil','Red Card',null],['sigil','Guest Pass',null]]) {
    membershipBody = {member:{tier,state:'active',expiresAt:'2027-01-31'},offer:null,simulated:true};
    const dom = await load(world,'membership');
    const main = dom.window.document.querySelector('main');
    const img = main.querySelector('figure.member-card-art img');
    assert.equal(img?.getAttribute('src') ?? null, art ? `member-card/${art}.webp` : null, tier);
    if (!art) assert.match(main.querySelector('.member-card > small').textContent,/SĪGIL SYSTEM · แพ็กเกจทดสอบ/);
    dom.window.close();
    checked++;
  }
  {
    const {memberCardAssets} = require('./next-lv/next-lv-assets.mjs');
    assert.deepEqual(Object.keys(memberCardAssets).sort(), ['black-card','elite','member','premium','red-card','standard','svip','vip'].map(n => n + '.webp').sort());
    for (const [name, data] of Object.entries(memberCardAssets)) assert.match(Buffer.from(data, 'base64').subarray(0, 12).toString('latin1'), /^RIFF....WEBP$/s, name);
  }
  // Opening /my-mmd/home with no world in the URL: until home-access answers, the wait screen belongs to
  // neither world (no MMD / SĪGIL mark, no CURATED / PRIVATE label), then the resolved world takes over.
  for (const [audience, home] of [['sigil','sigil-home'], ['public','home']]) {
    let answer;
    const gate = new Promise(resolve => { answer = resolve; });
    const errors = [];
    const quiet = new VirtualConsole();
    quiet.on('jsdomError', error => { if (!error.message.includes('Could not parse CSS')) errors.push(error.message); });
    const dom = new JSDOM(localFiles['index.live.html'], {
      url: qaOrigin + '/my-mmd/home', pretendToBeVisual:true, runScripts:'dangerously', resources:new Source(audience), virtualConsole:quiet,
      beforeParse(window){window.matchMedia=()=>({matches:true,addEventListener(){},removeEventListener(){}});window.scrollTo=()=>{};window.fetch=async(url)=>{if(url==='/qa/next-lv/home-access'){await gate;return {ok:true,status:200,json:async()=>({audience})}}return {ok:true,status:200,json:async()=>membershipBody}};}
    });
    await new Promise(resolve => dom.window.addEventListener('load',resolve,{once:true}));
    await new Promise(resolve => setImmediate(resolve));
    const doc = dom.window.document;
    const app = doc.querySelector('#app');
    assert.equal(app.className, 'world-pending', audience);
    assert.equal(doc.body.dataset.world, 'pending');
    assert.match(app.textContent, /กำลังเตรียมพื้นที่ของคุณ/);
    assert.doesNotMatch(app.textContent, /MMD|SĪGIL|SIGIL|CURATED|PRIVATE|Kenji/i);
    assert.equal(app.querySelector('img, header, nav'), null);
    answer();
    for (let i = 0; i < 20 && app.className === 'world-pending'; i++) await new Promise(resolve => setTimeout(resolve, 5));
    assert.equal(new URL(dom.window.location.href).searchParams.get('view'), home);
    assert.equal(app.classList.contains('world-pending'), false);
    assert.equal(app.classList.contains('dark'), audience === 'sigil', audience);
    assert.notEqual(doc.body.dataset.world, 'pending');
    assert.deepEqual(errors, []);
    dom.window.close();
    checked++;
  }
  // A world already in the URL (or an opening page) keeps its own branded screen.
  {
    const dom = await load('sigil','membership');
    assert.notEqual(dom.window.document.querySelector('#app').className, 'world-pending');
    dom.window.close();
    checked++;
  }
  // The QA reader confirmed the account but it has no SĪGIL package: say so, with no retry button.
  membershipBody = {member:{state:'none',tier:null,expiresAt:null},offer:null};
  {
    const dom = await load('sigil','membership');
    const main = dom.window.document.querySelector('main');
    assert.match(main.textContent,/ยังไม่มีแพ็กเกจ SĪGIL/);
    assert.doesNotMatch(main.textContent,/ยังอ่านข้อมูลสมาชิกไม่ได้|Premium/);
    assert.equal(main.querySelector('[data-rt="reload"]'), null);
    dom.window.close();
    checked++;
  }
  membershipBody = premiumBody;
  for (const [origin, expected] of [
    [qaOrigin, 'https://liff.line.me/2012247942-w3oDpgpB?intent=status'],
    ['https://mmdbkk.com', productionLineUrl],
  ]) {
    for (const world of ['public', 'sigil']) {
      for (const screen of ['session-expired', 'network-error']) {
        const dom = await load(world, screen, 'th', origin);
        const {document} = dom.window;
        const link = [...document.querySelectorAll('main a')].find(el => el.textContent.includes('ยืนยันผ่าน LINE'));
        assert.equal(link?.href, expected, origin + ' ' + world + ' ' + screen);
        dom.window.close();
        checked++;
      }
    }
  }
  console.log(checked+' view and locale cases passed with local member fixtures');
})().catch(err=>{console.error(err);process.exitCode=1});
