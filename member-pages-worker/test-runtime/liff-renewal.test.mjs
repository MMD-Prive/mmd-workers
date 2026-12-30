import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import worker from '../src/runtime-index.js';
import { withSpend } from '../test/fixtures/renewal-spend.mjs';

beforeEach(()=>{vi.useFakeTimers({toFake:['Date']});vi.setSystemTime(new Date('2026-10-31T05:00:00.000Z'));vi.stubGlobal('fetch',async()=>{throw Error('External network forbidden in Renewal fixture');});});
afterEach(()=>{vi.unstubAllGlobals();vi.useRealTimers();});

async function fixture(days=-30,tier='standard') {
  const secret='renewal-runtime-test-secret-1234567890'; const token='fixture-cookie';
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const bytes=new Uint8Array(await crypto.subtle.sign('HMAC',key,new TextEncoder().encode('session:'+token)));
  const sessionKey='liff:session:'+Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
  const state={line_user_id:'U'+'a'.repeat(32),member_id:'fixture-member',member_exists:true,expires_at:Date.now()+600000,
    member_profile:{tier,membership_status:days<0?'active':'expired',membership_expires_at:new Date(Date.now()-days*86400000).toISOString()}};
  const values=new Map([[sessionKey,JSON.stringify(state)]]); const payments=[];
  const env={LIFF_SESSION_SECRET:secret,LIFF_RENEWAL_CARD_ENABLED:'true',LIFF_PROMOTION_PURCHASE_ENABLED:'false',
    LIFF_IDENTITY_KV:{async get(k,t){const value=values.get(k);return value==null?null:t==='json'?JSON.parse(value):value},async put(k,v){values.set(k,String(v))}},
    LIFF_GATEWAY_STORE:{async upsertSession(){},async recordDecision(){},async loadScreen(){},async resolvePackage(){},async hasHallAudienceInventory(){},async ensureRenewalPaymentSession(){return {record_id:'recFixture'}}},
    PAYMENTS_WORKER:{async fetch(request){if(request.method==="GET")return new Response("",{status:404});const body=await request.json();payments.push(body);return Response.json({ok:true,payment_ref:'fixture-ref',session_id:body.session_id,customer_payment_url:'https://mmdbkk.com/pay/checkout?t=fixture',unified_payment_flow:'v1'})}}};
  const request=(path,body)=>new Request('https://mmdbkk.com/member/api/liff/renewal/'+path,{method:body?'POST':'GET',headers:{origin:'https://mmdbkk.com',cookie:'__Host-mmd_liff_session='+token,'content-type':'application/json'},...(body?{body:JSON.stringify(body)}:{})});
  withSpend(env,{},{[state.line_user_id]:state.member_id});
  // The Premium offer reads join date and prior awards after 3 Dec.
  env.AIRTABLE_HTTP={async fetch(req){
    const url=new URL(req.url);
    if(url.origin!=='https://api.airtable.com'||req.method!=='GET') throw Error('Unexpected fixture request');
    if(url.pathname==='/v0/appTest/tblgWc5VRon5o8Mhk') return Response.json({records:[{fields:{member_id:state.member_id,'Date Joined':'2026-09-01'}}]});
    if(url.pathname==='/v0/appTest/tblNImdF9PKAxhXGi') return Response.json({records:[]});
    throw Error('Unexpected table');
  }};
  return {env,request,payments,values,sessionKey,state};
}
describe('actual Worker runtime Renewal Standard/Premium activation readiness',()=>{
  for(const tier of ['standard','premium']) it(`${tier}: reconfirmed paid-time bonus is served by the actual shell runtime`,async()=>{
    vi.setSystemTime(new Date('2026-11-04T09:00:00.000Z'));
    const fx=await fixture(-30,tier);
    const offer=await(await worker.fetch(fx.request('offer'),fx.env)).json();
    expect(offer.status).toBe('ready');
    expect(offer.membership_years).toBe(1);
    expect(offer[tier==='premium'?'bonus_years':'bonus_days']).toBe(tier==='premium'?1:180);
    expect(offer.bonus_months).toBe(0);
    expect(offer.entitlement_granted).toBe(false);
    expect(offer.promotion_ends_before).toBeNull();
  });
  for(const tier of ['standard','premium']) {
    for(const [at,publicEnd] of [
      ['2026-11-24T23:59:59.999+07:00',null],
      ['2026-11-25T00:00:00+07:00','2026-12-01T00:00:00+07:00'],
      ['2026-11-30T23:59:59.999+07:00','2026-12-01T00:00:00+07:00'],
      ['2026-12-01T00:00:00+07:00',null],
      ['2026-12-31T23:59:59.999+07:00',null],
    ]) it(`${tier}: separates public announcement from paid-time bonus at ${at}`,async()=>{
      vi.setSystemTime(new Date(at));
      const fx=await fixture(-30,tier);
      const response=await worker.fetch(fx.request('offer'),fx.env);
      expect(response.status).toBe(200);
      const offer=await response.json();
      expect(offer.status).toBe('ready');
      expect(offer.promotion_ends_before).toBe(publicEnd);
      expect(offer.bonus_days).toBe(tier==='standard'?180:0);
      expect(offer.bonus_years).toBe(tier==='premium'?1:0);
      expect(offer.renewal_starts_at).toBe(fx.state.member_profile.membership_expires_at);
      expect(offer.entitlement_granted).toBe(false);
      expect(offer.official_verification_required).toBe(true);
      expect(offer).not.toHaveProperty('honored_before');
      expect(fx.payments).toHaveLength(0);
    });
  }
  for(const [tier,amount] of [['standard',1000],['premium',2500]]) {
    for(const days of [-30,0,89,90]) it(`${tier} day ${days}: canonical offer and signed checkout while Promotion flag stays off`,async()=>{
      const fx=await fixture(days,tier);
      const response=await worker.fetch(fx.request('offer'),fx.env);
      expect(response.status).toBe(200);const offer=await response.json();
      expect(offer.status).toBe('ready');expect(offer.amount_thb).toBe(amount);
      expect(offer.package_code).toBe(tier);expect(offer.pricing_policy).toBe('renewal_90_days_20261027');
      expect(offer.entitlement_granted).toBe(false);
      const purchase=await worker.fetch(fx.request('purchase',{package_code:tier}),fx.env);
      expect(purchase.status).toBe(200);const payload=await purchase.json();
      expect(payload.entitlement_granted).toBe(false);expect(payload.official_verification_required).toBe(true);
      expect(payload.redirect_to).toBe('https://mmdbkk.com/pay/checkout?t=fixture');
      expect(fx.payments).toHaveLength(1);expect(fx.payments[0].amount).toBe(amount);
      expect(fx.payments[0].session_id).toMatch(new RegExp('^liffrenew_'+tier+'_'));
      expect(fx.env.LIFF_PROMOTION_PURCHASE_ENABLED).toBe('false');
    });
    for(const days of [90+1/86400000,91]) it(`${tier} day ${days}: no payment after exact 90-day boundary`,async()=>{
      const fx=await fixture(days,tier);
      expect((await worker.fetch(fx.request('purchase',{package_code:tier}),fx.env)).status).toBe(409);
      expect(fx.payments).toHaveLength(0);
    });
    it(`${tier}: tampered price, package switch and cross-site requests cannot create payments`,async()=>{
      const fx=await fixture(-30,tier);
      expect((await worker.fetch(fx.request('purchase',{package_code:tier,amount:1}),fx.env)).status).toBe(400);
      expect((await worker.fetch(fx.request('purchase',{package_code:tier==='standard'?'premium':'standard'}),fx.env)).status).toBe(409);
      const req=fx.request('purchase',{package_code:tier});req.headers.set('origin','https://untrusted.invalid');
      expect((await worker.fetch(req,fx.env)).status).toBe(403);expect(fx.payments).toHaveLength(0);
    });
    it(`${tier}: stale LINE session and flag off are closed before payment creation`,async()=>{
      const fx=await fixture(-30,tier);fx.env.LIFF_RENEWAL_CARD_ENABLED='false';
      expect((await worker.fetch(fx.request('offer'),fx.env)).status).toBe(404);
      fx.env.LIFF_RENEWAL_CARD_ENABLED='true';fx.state.expires_at=Date.now()-1;
      fx.values.set(fx.sessionKey,JSON.stringify(fx.state));
      expect((await worker.fetch(fx.request('purchase',{package_code:tier}),fx.env)).status).toBe(401);
      expect(fx.payments).toHaveLength(0);
    });
  }
  for(const tier of ['vip','svip','blackcard']) it(`${tier}: protected tier has no ordinary Renewal payment`,async()=>{
    const fx=await fixture(-30,tier);
    expect((await worker.fetch(fx.request('purchase',{package_code:'standard'}),fx.env)).status).toBe(409);
    expect(fx.payments).toHaveLength(0);
  });
});
