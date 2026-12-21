import worker from './q/entry3250.mjs';
import {checkIndex} from './index-binding.test.mjs';
import {html,tokens} from './fixtures.mjs';
export default {async test(){
  await checkIndex(html);
  const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
  const path='/qa/owner/static/index-sha256';
  let reads=0, count=0;
  const ok=(v,name)=>{if(!v)throw Error(name)};
  async function run(label,o={},status=404){
    const before=reads;
    const env={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',
      QA_PRIVATE_STANDARD_ACCESS_AUD:'qa-test',QA_PRIVATE_STANDARD_OWNER_EMAIL:'owner@example.invalid',
      QA_LIFF_PAYMENT_UI:{async fetch(req){
        reads++;
        ok(req.url===origin+'/liff-payment/index.html'&&req.method==='GET'&&req.redirect==='manual'&&![...req.headers].length,'asset request');
        if(o.failure)throw Error('binding unavailable');
        return new Response(o.body??html,{status:o.code??200,headers:{'Content-Type':o.type??'text/html'}});
      }},...o.env};
    const headers={'Cf-Access-Jwt-Assertion':tokens[o.token??'owner'],...o.headers};
    if(o.noJwt)delete headers['Cf-Access-Jwt-Assertion'];
    const req=new Request((o.origin??origin)+path+(o.query??''),{method:o.method??'GET',headers});
    const res=await worker.fetch(req,env,{});
    ok(res.status===status&&reads-before===(o.read??(status===404?0:1)),label+': '+res.status);
    ok(res.headers.get('cache-control').includes('no-store')&&!res.headers.has('set-cookie')&&!res.headers.has('location'),label);
    if(status===404)ok(!await res.text(),label);
    else {
      const receipt=await res.json();
      ok(Object.keys(receipt).every(k=>['result','sha256','size'].includes(k)),label);
      ok(receipt.result===({200:'STATIC_MATCH',409:'STATIC_MISMATCH',503:'NOT_PROVEN'})[status],label);
      if(status===200)ok(receipt.size===2031&&receipt.sha256==='65dc4a3fb9778e819061d2ada93eca04f99563a925870ad14b954e62ee3a45a7',label);
    }
    count++;
  }
  await run('owner',{},200);
  await run('missing',{noJwt:true});
  await run('email alone',{noJwt:true,headers:{'Cf-Access-Authenticated-User-Email':'owner@example.invalid'}});
  for(const token of ['other','expired','future','wrongAud','wrongIssuer','invalidSignature'])await run(token,{token});
  for(const method of ['HEAD','POST','PUT','PATCH','DELETE','OPTIONS'])await run(method,{method});
  for(const key of ['QA_ENABLED','MY_MMD_QA_MEMBER_SESSION','QA_PRIVATE_STANDARD_ACCESS_AUD','QA_PRIVATE_STANDARD_OWNER_EMAIL'])await run(key,{env:{[key]:undefined}});
  await run('other host',{origin:'https://other.invalid'});
  await run('query',{query:'?path=/member'});
  await run('cross-site',{headers:{'Sec-Fetch-Site':'cross-site'}});
  await run('missing binding',{env:{QA_LIFF_PAYMENT_UI:null},read:0},503);
  await run('different bytes',{body:html+' '},409);
  await run('redirect',{code:302},503);
  await run('exception',{failure:true},503);
  await run('mime',{type:'application/json'},503);
  await run('denied',{code:403},503);
  console.log('owner checks',count);
}}
