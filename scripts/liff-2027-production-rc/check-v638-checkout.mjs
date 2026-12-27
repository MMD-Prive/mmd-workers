import {JSDOM} from 'jsdom';
import {strict as assert} from 'node:assert';
import fs from 'node:fs';
import {composeCheckout22} from './compose-checkout22.mjs';
import {createHash} from 'node:crypto';
// Usage: node check-v638-checkout.mjs /path/to/v638/model-console-live-entrypoint.js
const entry=fs.readFileSync(process.argv[2],'utf8');
const digest=s=>createHash('sha256').update(s).digest('hex');
assert.equal(digest(entry),'fb5e532fae6859fbcfcbb1852e052a50ad95064c15d03545dbb20e5d83e28248');
const patched=composeCheckout22(entry);
assert.equal(digest(patched),'55fffd0449f4b4459593cd8c9dbea0bb4d8076c22b3a1debe61b08f1789ea0ae');
const client=JSON.parse(patched.split('var LIFF_SIGNUP22_CLIENT = ')[1].split('\n')[0].slice(0,-1));
const src=client.replace('window.location.assign(url.href)','window.destination = url.href');
let count=0;
async function run(mode,tier,scenario='ok'){
 const dom=new JSDOM('<main><div id="art"></div><h1 id="heading"></h1><div id="signup-status"></div><div id="signup-plans"></div></main>',{url:'https://mmdbkk.com/member/liff',runScripts:'outside-only'});
 const w=dom.window, posts=[], priv=mode==='signup'&&tier!=='mmd_member';
 const pkg=package_code=>({package_code,duration_days:365,amount_thb:500});
 w.__SIGNUP22__={mode,liffId:'mock',scenes:Array(22).fill(['a','b','label','title','heading']),startEndpoint:'start',catalogEndpoint:'public',privateCatalogEndpoint:'private',renewalOfferEndpoint:'offer'};
 w.liff={init:async()=>{},isLoggedIn:()=>true,getIDToken:()=> 'test'};
 if(mode==='signup')w.sessionStorage.setItem('mmd-signup22-selection',tier);
 w.fetch=async(url,opts)=>{
 let body={ok:true};
 if(url==='start')body.data={member_resolved:scenario==='member',next_screen_key:'signup_package',...(scenario==='recovery'?{recovery_binding:'test'}:{})};
 else if(url==='offer')Object.assign(body,pkg(tier),{payment_available:scenario!=='disabled',status:'ready',official_verification_required:true,entitlement_granted:false});
 else if(url==='public'||url==='private')body.packages=scenario==='empty'?[]:['standard','premium','mmd_member'].map(pkg);
 else{
 posts.push([url,JSON.parse(opts.body)]);
 const customer_payment_url=(scenario==='bad-url'?'https://example.org':'https://mmdbkk.com')+(priv?'/sigil/pay':'/pay/checkout')+'?t=fixture';
 const quote={...pkg(tier),amount_thb:scenario==='changed'?1:500};
 if(url.endsWith('/package'))body.data={member_resolved:false,next_screen_key:'payment_start'};
 else if(priv)body.data={payment_binding_status:'canonical_pending',grants:{membership:false},payment_summary:{...quote,payment_status:'pending',verification_status:'pending',payment_stage:'membership'},customer_payment_url};
 else Object.assign(body,{package:quote,customer_payment_url,official_verification_required:true,evidence_only_until_verified:true,entitlement_granted:scenario==='grant'});
 if(scenario==='failed')body.ok=false;
 }
 return {ok:body.ok,status:body.ok?200:409,json:async()=>body}
 };
 w.eval(src);const flush=()=>new Promise(r=>setImmediate(r));await flush();
 const pay=[...w.document.querySelectorAll('button')].find(b=>b.textContent.startsWith('ไปชำระเงิน'));
 const block=['member','recovery','empty','disabled','public-renew'].includes(scenario);
 assert.equal(!!pay,!block,scenario+w.document.body.textContent);
 assert.equal(posts.length,0);
 if(pay){pay.click();pay.click();await flush();
 assert.equal(posts.length,priv&&scenario!=='failed'?2:1);
 assert.deepEqual(posts[0],['/member/api/liff/'+(priv?'package':mode==='signup'?'public-membership/purchase':'renewal/purchase'),priv?{requested_package_code:tier}:{package_code:tier}]);
 if(posts.length===2)assert.deepEqual(posts[1],['/member/api/liff/payment-intent',{package_code:tier,payment_stage:'membership'}]);
 assert.equal(Boolean(w.destination),scenario==='ok',scenario+w.document.body.textContent);
 }
 dom.window.close(); count++;
}
for(const t of ['mmd_member','standard','premium']){
 for(const scenario of ['ok','member','recovery','empty','changed','failed','bad-url'])await run('signup',t,scenario);
 if(t!=='mmd_member')for(const scenario of ['ok','disabled','changed','grant','failed','bad-url'])await run('renew',t,scenario);
}
await run('renew','mmd_member','public-renew');console.log(count,'passed');