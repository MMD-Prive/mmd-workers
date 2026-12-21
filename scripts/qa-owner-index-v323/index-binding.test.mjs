import {inspectIndex,expected} from './index-binding.mjs';
export async function checkIndex(html){
 let count=0;
 const guard=(condition)=>{if(!condition)throw Error('index assertion '+count);count++};
 const opts={QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true'};
 const respond=(body=html,status=200,headers={})=>new Response(body,{status,headers:{'content-type':'text/html; charset=utf-8',...headers}});
 let calls=0;
 const run=(fn,extra={})=>inspectIndex({...opts,QA_LIFF_PAYMENT_UI:{fetch(req){
   calls++;
   if(req.url!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/liff-payment/index.html'||req.method!=='GET'||req.redirect!=='manual'||[...req.headers].length)throw Error('unsafe request');
   return fn();
 }},...extra});
 const match=await run(()=>respond());
 guard(match.result==='STATIC_MATCH'&&match.sha256===expected&&match.size===2031&&calls===1);
 guard((await run(()=>respond(html+' '))).result==='STATIC_MISMATCH');
 for(const status of [301,302,307,308,401,403,404,500,206])guard((await run(()=>respond(html,status))).result==='NOT_PROVEN');
 for(const fn of [()=>respond(''),()=>respond(html,200,{'content-type':'text/plain'}),()=>respond(html,200,{location:'/login'}),()=>{throw Error('unavailable')},()=>({status:200,redirected:true})]){
   guard(JSON.stringify(await run(fn))==='{"result":"NOT_PROVEN"}');
 }
 const before=calls;
 for(const key of Object.keys(opts))guard((await run(()=>respond(),{[key]:'false'})).result==='NOT_PROVEN'&&calls===before);
 guard((await inspectIndex(opts)).result==='NOT_PROVEN');
 console.log('index checks',count);
}
