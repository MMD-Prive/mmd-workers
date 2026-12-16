import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, rm, writeFile} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {execFileSync} from 'node:child_process';
import vm from 'node:vm';
import {handleKenjiSignupQa} from './signup-handoff.mjs';
import {script} from './signup-screens22.mjs';
import {composeHeroDelta,buildHeroBundle} from './compose-hero-assets.mjs';
import assets from './assets22.mjs';

const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const root = '/qa/kenji-membership/signup';
const env = {QA_ENABLED:'true', MY_MMD_QA_MEMBER_SESSION:'true',
  QA_LIFF_ID:'2012247942-w3oDpgpB', QA_LINE_CHANNEL_ID:'2012247942'};
const response = await handleKenjiSignupQa(new Request(origin+root+'/client.js'),env,{});
assert.equal(response.status,200);
const client = await response.text();

function render(source,world) {
  const node = () => ({append(child){child.parent=this},setAttribute(){},replaceChildren(){},dataset:{world,mode:'signup'}});
  const photos = [];
  const document = {querySelector:node,createElement(tag){
    const element=node();
    if(tag==='img')photos.push(element);
    return element;
  }};
  const context = vm.createContext({URL,document,location:new URL(origin+root)});
  vm.runInContext(source,context);
  return i => {context.page(i,''); return photos.at(-1)};
}

test('QA overlay rejects an unexpected source before fetching',async()=>{
  await assert.rejects(composeHeroDelta({'signup-screens22.mjs':'modified'}),/renderer drift/);
});

test('original signup art stays isolated with no bundle',()=>{
  assert.match(render(script(client),'public')(4).src,/public-lounge\.webp$/);
  assert.match(render(script(client),'private')(4).src,/private-verify\.webp$/);
});

test('offline QA composer and emitted client across both worlds', async t=>{
  try {execFileSync('magick',['-version'])} catch {return t.skip('requires ImageMagick 7')}
  const name = 'signup-screens22.mjs';
  const png = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABAQMAAAAl21bKAAAAA1BMVEUAAP+KeNJXAAAACklEQVQI12NgAAAAAgAB4iG8MwAAAABJRU5ErkJggg==';
  const webp = assets['assets/hero/care-back.webp'];
  const requested = [];
  t.mock.method(globalThis,'fetch',async (url,opts)=>{
    assert.equal(opts.redirect,'error');
    assert.equal(url.origin,'https://cdn.prod.website-files.com');
    requested.push(url.href);
    const isPNG = url.pathname.endsWith('.png');
    return new Response(Buffer.from(isPNG?png:webp,'base64'),{headers:{'content-type':isPNG?'image/png':'image/webp'}});
  });
  const {delta,pending,audit} = await buildHeroBundle();
  assert.deepEqual(Object.keys(delta),[name]);
  assert.deepEqual(pending,['01','16','17','18','19']);
  assert.equal(new Set(requested).size,5);
  assert.ok(requested.some(url=>url.endsWith('/6b2237e416319844ae248e56_exec-1a1f0968-96b5-4330-b314-3584c18f1e52.webp')));
  assert.ok(requested.some(url=>url.endsWith('/6abd6e9ff9c55894ff3cc3ed_Tell%20Boss.webp')));
  assert.ok(requested.some(url=>url.endsWith('/6b1d410ee14c51c002a8bc72_bc-first-look-hiro-261212-v2.webp')));
  assert.equal(audit.length,5);
  const dir = await mkdtemp(join(tmpdir(),'kenji-qa-'));
  t.after(()=>rm(dir,{recursive:true,force:true}));
  await writeFile(join(dir,name),delta[name]);
  await writeFile(join(dir,'assets22.mjs'),'export default {};');
  const built = await import(pathToFileURL(join(dir,name)));
  const selected = {public:[2,4,8],private:[3,7,8]};
  for (const world of ['public','private']) {
    const before=render(script(client),world), after=render(built.script(client),world);
    for(let i=1;i<=22;i++){
      const original=before(i).src, img=after(i);
      if(selected[world].includes(i)){
        assert.notEqual(img.src,original);
        assert.ok(img.src.startsWith(root+'/review/assets/hero/'));
        const asset = built.art(img.src.slice((root+'/review/').length));
        assert.equal(asset.status,200);
        assert.equal(asset.headers.get('Content-Type'),i===2?'image/png':'image/webp');
        assert.equal(Buffer.from(await asset.arrayBuffer()).toString('base64'),i===2?png:webp);
        assert.equal(img.parent.className.includes(' wide'), i===4 || i===8);
        img.onerror();
        assert.ok(!img.parent.className.includes(' wide'));
        assert.equal(img.onerror,null);
      }
      assert.equal(img.src,original,world+' '+i);
    }
  }
  assert.equal(built.art('assets/hero/missing.png').status,404);
});
