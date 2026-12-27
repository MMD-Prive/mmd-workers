import assert from 'node:assert/strict';
import test from 'node:test';
import {routeCareBack,release} from './care-back-gateway.mjs';
import {composeDashboard,composeMemberPages} from './compose.mjs';

const host='https://mmdbkk.com';
const home='/my-mmd/_vfinal/'+release+'/_home';
const path='/api/member/app/coupons';
const cookie='__Host-mmd_liff_session=fixture';
const ref='cb90-'+'a'.repeat(64);
const env={
  MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'true',MY_MMD_CARE_BACK_LIFF_ENABLED:'true',
  MY_MMD_CARE_BACK_ORIGIN:{fetch(){throw Error('expected pinned proxy')}},
  MEMBER_PAGES_WORKER:{fetch:r=>r}
};
function route(url,{headers={cookie},method='GET',settings={},proxy}={}) {
  return routeCareBack(new Request(new URL(url,host),{method,headers}),{...env,...settings},proxy);
}

test('off by default and no takeover of other LIFF, home, wish, booking or payment routes',()=>{
  for (const settings of [{MY_MMD_CARE_BACK_LIFF_ENABLED:undefined},{MY_MMD_PRODUCTION_NEXT_LV_ENABLED:'false'},
      {MY_MMD_CARE_BACK_ORIGIN:undefined},{QA_ENABLED:'true'}]) {
    assert.equal(route('/my-mmd/coupons',{settings}),null);
  }
  for (const p of ['/my-mmd/','/member/liff?intent=renew','/my-mmd/entry?view=membership',
      '/my-mmd/home?view=coupon&session_id=booking','/sigil/pay','/v1/member/payments/care-back-renewal',
      '/my-mmd/_vfinal/'+'0'.repeat(64)+'/_home','https://example.invalid/my-mmd/coupons'])
    assert.equal(route(p),null);
  assert.equal(route('/my-mmd/coupons',{headers:{cookie:'mmd_care_back_wish_link=fixture'}}),null);
});

test('anonymous users return through verify, references are constrained and never forwarded to login',()=>{
  const p='/my-mmd/home?view=coupon&ref='+ref;
  const login=route(p,{headers:{}});
  assert.equal(login.status,303);
  assert.equal(login.headers.get('location'),'/member/liff?intent=status&view=coupons');
  for (const url of ['/my-mmd/coupons','/my-mmd/entry?view=coupon','/my-mmd/?view=coupons&world=sigil'])
    assert.equal(route(url).headers.get('location'),home+'?view=coupon');
  assert.equal(route(p).headers.get('location'),home+'?view=coupon&ref='+ref);
  for (const bad of ['&ref=bad','&memberId=other','&view=coupon','&return_to=https://example.invalid'])
    assert.equal(route(p+bad).status,400);
  assert.equal(route(p,{method:'POST'}).status,405);
  assert.equal(route(home+'?view=membership&ref='+ref).headers.get('location'),'/my-mmd/?view=membership');
  assert.equal(route(home+'?view=coupon&lang=en&lang=th').status,400);
});

test('only static paths are passed to the existing release-checked proxy',async()=>{
  const proxy=(request,bindings,file,page,pin)=>{
    assert.deepEqual(Object.keys(bindings),['MY_MMD_VFINAL_PREVIEW_ORIGIN']);
    assert.equal(bindings.MY_MMD_VFINAL_PREVIEW_ORIGIN,env.MY_MMD_CARE_BACK_ORIGIN);
    assert.equal(pin,release);
    return new Response(page?'html':file);
  };
  const res=await route(home+'?view=coupon&ref='+ref,{proxy});
  assert.equal(res.headers.get('referrer-policy'),'same-origin');
  assert.equal(await res.text(),'html');
  const assets=home.replace('_home','assets/bridge.js');
  assert.equal(await (await route(assets+'?v=1',{proxy})).text(),'/assets/bridge.js');
  assert.equal(route(assets+'?token=bad',{proxy}).status,404);
  assert.equal(route(assets+'%2fetc',{proxy}).status,404);
});

test('receipt and new wallet use the session reader, legacy wallet remains unchanged',()=>{
  assert.equal(route(path),null);
  assert.equal(route(path,{headers:{cookie,referer:'https://example.invalid'+home}}),null);
  const request=route(path,{headers:{cookie,referer:host+home+'?view=coupon'}});
  assert.equal(request.headers.get('x-mmd-coupon-view'),'care-back-v1');
  assert.equal(request.headers.get('cookie'),cookie);
  assert.ok(!request.headers.has('referer'));
  assert.equal(route(path+'?status='+ref).url,host+path+'?status='+ref);
  assert.equal(route(path+'?status='+ref,{method:'POST'}).status,405);
});

test('composition refuses missing or changed production modules',()=>{
  assert.throws(()=>composeDashboard({'my-mmd-production-next-lv.js':'unexpected'}),/Baseline changed/);
  assert.throws(()=>composeMemberPages({}),/Baseline changed/);
});
