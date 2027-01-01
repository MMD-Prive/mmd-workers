import assert from 'node:assert/strict';
import test from 'node:test';
import { Script } from 'node:vm';
import { renderPrivateReviewPage } from './src/private-model-application-handoff.js';
import { handlePublicModelApplicationReviewRequest } from './src/public-model-application-review.js';
import { applicationGallery } from './src/application-gallery.js';

test('both admin queue scripts compile and retain the public owner / trash guard', async () => {
  const request = new Request('https://mmdbkk.com/internal/admin/model-applications');
  const owner = {id:'per',role:'owner',auth_method:'credential'};
  const curated = await (await handlePublicModelApplicationReviewRequest(request, {}, owner)).text();
  const privatePage = renderPrivateReviewPage();
  for (const html of [curated,privatePage]) {
    new Script(html.split('<script>')[1].split('</script>')[0]);
    assert.match(html,/aria-label="ขยายรูปผู้สมัคร"/);
  }
  assert.match(curated,/if\(canManageApplications && !deletedView\)mountApplications/);
  assert.match(privatePage,/mountApplications\(list,items,fetchJson,true\)/);
});

test('preview accepts only reviewable photos belonging to this application in upload order', async () => {
  const id = 'pma_review00001';
  const prefix = '/v1/admin/model-applications/'+id;
  const photo = n => ({asset_id:'pmua_fixture00'+n,kind:'photo',content_type:'image/jpeg',
    upload_status:'attached',url:prefix+'/assets/pmua_fixture00'+n});
  const assets = [
    {...photo(1),kind:'document'}, {...photo(2),reviewable:false},
    {...photo(3),upload_status:'pending'}, {...photo(4),url:'https://example.org/private'},
    {...photo(5),url:photo(5).url.replace(id,'pma_review00002')},photo(6),photo(7)
  ];
  const nav = {firstElementChild:{},lastElementChild:{}}, count = {};
  let current;
  class Image {
    isConnected = true;
    replaceWith(image){current=image}
    set src(value){this.url=value;this.onload()}
  }
  const shot = {querySelector:()=>count,get firstElementChild(){return current}};
  current = new Image();
  const make = () => ({classList:{add(){},remove(){}},append(){},dataset:{},
    querySelector:selector=>({'.ap-shot':shot,'.ap-count':count,'.ap-nav':nav}[selector]||make())});
  let observed;
  class IntersectionObserver {
    constructor(fn){observed=fn}
    observe(){}
    unobserve(){}
  }
  const mount = new Script(applicationGallery+';mountApplications').runInNewContext({
    Image,IntersectionObserver,document:{createElement:make}
  });
  const card = {...make(),isConnected:true,prepend(){}};
  mount({querySelectorAll:()=>[card]},[{application_id:id}],async path=>{
    assert.equal(path,prefix);
    return {application:{assets}};
  },false);
  observed([{target:card,isIntersecting:true}]);
  await new Promise(resolve=>setImmediate(resolve));
  assert.equal(current.url,photo(6).url);
  assert.equal(count.textContent,'1 / 2');
  nav.lastElementChild.onclick();
  assert.equal(current.url,photo(7).url);
  nav.firstElementChild.onclick();
  assert.equal(current.url,photo(6).url);
});

test('Drive picker is limited to eligible private reviews and the credential owner', () => {
  const visible = (owner,a) => {
    const html = renderPrivateReviewPage(owner);
    const start = html.indexOf('const ready=a.review_status');
    const end = html.indexOf('var model=a.canonical_model',start);
    assert.ok(start>0 && end>start);
    return Boolean(new Script(html.slice(start,end)+';picker').runInNewContext({a}));
  };
  const ready = {review_status:'accepted',handoff_status:'ready',canonical_model:{line_linked:false}};
  assert.ok(visible(true,ready));
  assert.ok(!visible(false,ready));
  assert.ok(!visible(true,{...ready,canonical_model:null}));
  assert.ok(!visible(true,{...ready,canonical_model:{line_linked:true}}));
  assert.ok(!visible(true,{...ready,handoff_status:'linked'}));
  assert.ok(visible(true,{review_status:'pending_review',handoff_status:'not_started'}));
});

test('Curated review and removal use distinct colors, leaving the private palette intact', () => {
  const html = renderPrivateReviewPage();
  assert.match(html,/\.ap-entry\.ap-light\{[^}]*--ap-btn:#155363/);
  assert.match(html,/\.ap-entry\.ap-light \.queue-controls \.btn\.reject\{background:#f7e9e6!important;color:#812e39/);
  assert.match(html,/\.ap-entry\{[^}]*--ap-btn:#c5b18b/);
});
