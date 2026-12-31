import {readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {compose} from './compose-qa-status.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
const folder=process.argv[2];
const files=['qa-approved-3513.mjs','liff2027-rc22-qa.mjs','staging-access.mjs','payment-evidence.mjs','isolated-qa-staging-worker/renewal-auto.mjs'];
const modules=Object.fromEntries(files.map(k=>[k,readFileSync(folder+'/'+k.split('/').pop(),'utf8')]));
const out=compose(compose(modules,'gateway'),'reader');
for(const [k,s] of Object.entries(out)){
  console.log('DIGEST',k,createHash('sha256').update(s).digest('hex'));
}
const [reader,liff,dir,ev,gw]=files.map(k=>out[k]);
const extract=(s,a,b)=>{assert.ok(s.includes(a)&&s.indexOf(b,s.indexOf(a))>0);return s.slice(s.indexOf(a),s.indexOf(b,s.indexOf(a)))};
const qaRead=dir.slice(dir.lastIndexOf('async function qaRead('));
const read=Function(qaRead+';return qaRead')();
for (const code of [401,403,404,422,429,302])test('No retry on '+code,async()=>{
 let count=0;assert.equal((await read(async()=>{count++;return new Response(null,{status:code})},100)).status,code);assert.equal(count,1)
});
const slow=signal=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(Error('timeout')),{once:true}));
test('first timeout recovers and repeated 503 stops',async()=>{
 let n=0; const r=await read(signal=>++n===1?slow(signal):Response.json({ok:true}),15);
 assert.equal(n,2);assert.deepEqual(await r.json(),{ok:true});n=0;
 const x=await read(()=>{n++;return new Response(null,{status:503})},100);assert.equal(n,2);assert.equal(x.status,503)
});
test('parent deadline always stops the read',async()=>{
 let n=0;await assert.rejects(read(s=>{n++;return slow(s)},1000,AbortSignal.timeout(15)));assert.equal(n,1)
});
const primary='U'+'a'.repeat(32),secondary='U'+'b'.repeat(32);
const client='qa-private-line-second-fixture';
const mockDirectory=fetch=>Function('qaCustomerLinks','fetch',dir.slice(dir.indexOf('export async function readQaDirectory')).replace('export async','async')+';return readQaDirectory')(()=>[[primary,'qa-private-line-fixture'],[secondary,client]],fetch);
const existing={id:'recSynthetic',fields:{'QA Client':client,Active:true,Home:'Private'}};
const lookup=run=>run({QA_LINE_SUBJECT:primary,AIRTABLE_API_KEY:'synthetic'},{subject:secondary,accountKey:'fixture'},true,null,null,false,true);
test('secondary directory GET recovers on 502',async()=>{
 let n=0;const run=mockDirectory(async (url,opt)=>{assert.equal(opt.redirect,'manual');assert.equal(opt.method??'GET','GET');return ++n===1?new Response(null,{status:502}):Response.json({records:[existing]})});
 assert.equal((await lookup(run)).status,200);assert.equal(n,2)
});
test('denied, malformed and duplicate records never grant',async()=>{
 for (const rows of [[],[existing,existing],[{...existing,fields:{...existing.fields,Active:false}}],[{...existing,fields:{...existing.fields,Home:'Curated'}}]]) {
   let n=0;const r=await lookup(mockDirectory(()=>{n++;return Response.json({records:rows})}));assert.equal(r.status,403);assert.equal(n,1)
 }
});
const iso=extract(reader,'export async function isolatedStatus(','import { isProtectedPrivateMembership }').replace('export async','async');
test('pinned reader, retry on transient provider, no unrelated identity',async()=>{
 let n=0;
 const env={QA_CARE_BACK_EVIDENCE_BASE_ID:'appWMYQHD183dn2wi',QA_SIGIL_PACKAGE_READ_ENABLED:'true',QA_STATUS_SCOPE:JSON.stringify({premium:'hash',svip:'other'}),QA_REAL_MEMBER_LINK:JSON.stringify({qaSubject:secondary,recordSubject:secondary}),QA_CARE_BACK_AIRTABLE_READ_TOKEN:'fixture',AIRTABLE_HTTP:{fetch:async r=>{assert.equal(r.method,'GET');assert.equal(r.redirect,'manual');return ++n===1?new Response(null,{status:503}):Response.json({records:[]})}}};
 const isolated=Function('qaHash','isCanonicalLineUserId','readQaStatus',qaRead+'\n'+iso+';return isolatedStatus')(async()=> 'hash',()=>true,async scoped=>{
   assert.equal(scoped.QA_DISPLAY_ONLY,true);
   const res=await scoped.AIRTABLE_HTTP.fetch(new Request('https://api.airtable.com/v0/appWMYQHD183dn2wi/tblgWc5VRon5o8Mhk'));
   assert.equal(res.status,200);return {tier:'Premium',state:'active',expiresAt:'2028-10-22'}
 });
 assert.equal(await isolated(env,primary,secondary,'premium-display'),null);assert.equal(n,0);
 assert.equal((await isolated(env,secondary,secondary,'premium-display')).payment_enabled,false);assert.equal(n,2)
});
const run=Function(gw.replace(/^import .*;\r?\n/gm,'').replace('export async function autoRenewal','async function autoRenewal')+'\nreturn autoRenewal;')();
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
async function probe(mode,access={},readerFail=false){
 const r=new Request(origin+'/qa/renewal/current',{method:'POST',headers:{Origin:origin,'Content-Type':'application/json','X-Kenji-View':mode},body:JSON.stringify({id_token:'fixture'})});
 const response=await run(r,{QA_ENABLED:'true',MY_MMD_QA_MEMBER_SESSION:'true',QA_LIFF_ID:'2012247942-w3oDpgpB',QA_LINE_CHANNEL_ID:'2012247942',QA_STANDARD_READER:{async isolatedStatus(a,b,c){
   assert.equal(a,secondary);assert.equal(b,secondary);assert.equal(c,'premium-display');
   if(readerFail)throw Error('offline');return {tier:'Premium',state:'active',expiresAt:'2028-10-22',payment_enabled:false};
 }}},{verifyLineToken:async()=>({subject:secondary}),stageAccess:async(...args)=>{assert.equal(args[6].rc22Read,true);return {status:200,privateMember:true,subject:secondary,premiumSubject:secondary,accountKey:'fixture',qaDirectoryRecord:'recSynthetic',...access}},readSmallBody:r=>r.text()});
 return [response.status,await response.json()]
}
for(const mode of ['rc22','rc22-renew'])test(mode+' errors separated and payments remain off',async()=>{
 const [status,m]=await probe(mode);assert.equal(status,200);assert.equal(m.offer,null);assert.equal(m.payment_available,false);
 assert.deepEqual(await probe(mode,{status:503,step:'member-read'}),[503,{ok:false,step:'qa_directory'}]);
 assert.deepEqual(await probe(mode,{},true),[503,{ok:false,step:'qa_reader'}]);assert.equal((await probe(mode,{status:403}))[0],403)
});
test('503 reasons are allowlisted',()=>{
 const result=Function(extract(ev,'function resultFor(','const jsonChecks')+';return resultFor')();
 for(const step of ['qa_reader','qa_directory','invalid'])assert.equal(result('renewal-read',503,{ok:false,step},'secondary',false).reason,step==='invalid'?'http_error':step);
});
const moduleOf=s=>import('data:text/javascript;base64,'+Buffer.from(s).toString('base64'));
async function html(s,mode){
 const r=(await moduleOf(s)).handleRc22Qa(new Request(origin+'/member/liff?intent='+mode+'&view='+mode+'22'),{QA_ENABLED:'true',QA_LIFF_ID:'2012247942-w3oDpgpB'});
 return (await r.text()).replace(/nonce="[0-9a-f]+"/g,'')
}
test('signup HTML and all paths to existing payment remain unchanged',async()=>{
 assert.equal(await html(liff,'signup'),await html(modules[files[1]],'signup'))
});
for(const mode of ['renew','status'])test(mode+' identity and read errors show correct UI',async()=>{
 const page=await html(liff,mode);const client=page.split('<script >').at(-1).split('</script>')[0];new vm.Script(client);
 const f=extract(client,'function failed(','async function verify()');
 const nodes={},buttons=[];
 const failed=Function('MODE','page','action','verify','home','document',f+';return failed')(mode,(_,msg)=>nodes.message=msg,label=>buttons.push(label),()=>{},()=>{},{querySelector:k=>nodes[k]??={}});
 for(const started of [false,true]){
    buttons.length=0;failed(Error('START_HTTP_503'),'public',started);
    assert.deepEqual(buttons,['ลองอีกครั้ง','กลับหน้าหลัก']);assert.doesNotMatch(JSON.stringify(nodes),/Payment/);
    assert.equal(nodes['#art h3'].textContent,started?(mode==='renew'?'Membership Renewal':'MY STATUS'):'Verify your account')
 }
 if(mode==='renew'){assert.ok(page.includes('6.95cqw')&&page.includes('Hito-SIGIL-Smile.webp'));assert.equal(client.split('function previewButton')[1].split('async function myStatus')[0],JSON.parse(modules[files[1]].split('const CARE_CLIENT = ')[1].split(';\n')[0]).split('function previewButton')[1].split('async function myStatus')[0])}
});
test('display read skips bonus history after validating the registry',async()=>{
 const readSource=extract(reader,'export async function readQaStatus(', '\nfunction registryOnly(').replace('export async function','async function');
 const snippet=extract(readSource,"    if(chosen.capability!=='private_'+tier.toLowerCase())","  }catch(error)");
 let count=0;
 const project=Function('kenjiCareBackDryRun','env',`return (async function(){
 const chosen={capability:'private_premium',lifecycle:'active',expire_at:'2028-10-22'},tier='Premium',includeAccess=false,historyOnly=false,forRenewal=false,key='mock',KENJI_QA_EVIDENCE_CLIENTS={mock:true},excluded=false,observe=null,line='',bangkokDay=x=>x,finish=(_,v)=>v;
 ${snippet}
 })()`);
 for(const flag of [true,false]){
   const view=await project(async()=>{count++},{QA_DISPLAY_ONLY:flag});assert.equal(view.expiresAt,'2028-10-22');assert.equal(count,flag?0:1);
 }
});
test('body stall retries once and then stops',async()=>{
 let count=0;
 const keep=setTimeout(()=>{},1200);
 try{await assert.rejects(read(signal=>{count++;return new Response(new ReadableStream({start(ctrl){signal.addEventListener('abort',()=>ctrl.error(Error('late body')))}}))},12));assert.equal(count,2)}finally{clearTimeout(keep)}
});
test('wrong input SHA rejected',()=>assert.throws(()=>compose({...modules,'qa-approved-3513.mjs':reader},'reader'),/drift/));
