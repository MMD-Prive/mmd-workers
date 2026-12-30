(async function checks(){
const vm=require('vm'),assert=require('assert/strict');
const src=(await import('./compose.mjs')).home().get('next-runtime.js').toString().split('// ---------- hooks into the skin renderer ----------')[0];
let count=0;
for(const brand of ['public','sigil'])for(const mode of ['ok','dash','profile','idle','unbound','missing','denied','expired','initial-switch','wrong-response','offline','logout']){
let h='a'.repeat(64),active=h,release,tick,delayed=new Promise(r=>release=r);
const membership={resolution:'resolved',brandAudience:brand,status:'active',levelVerified:true,access:'granted',tag:h};
if(mode==='missing')membership.brandAudience='unresolved';
if(mode==='unbound')delete membership.tag;
if(mode==='denied')membership.access='checking';
if(mode==='expired')membership.status='revoked';
if(mode==='initial-switch')active='b'.repeat(64);
const B={proofOf:v=>v.tag,isSessionRequiredError:()=>false,isMembershipResolved:()=>true,provider:{getDashboard:()=>delayed,getMembership:async()=>membership}};
const ctx={URL,URLSearchParams,AbortController,setTimeout,clearTimeout,requestAnimationFrame:f=>{tick=f},cancelAnimationFrame(){},document:{cookie:'__Host-mmdHomeEpoch='+h,addEventListener(){}},window:{MMDBridge:B,addEventListener(){}},location:new URL('https://home.invalid/my-mmd/'),history:{replaceState(){}},world:'curated',current:'loading',state:{access:'unchecked'},render(){},fetch:async()=>{if(!active)throw Error();return new Response(null,{status:204,headers:{'X-MMD-Session-Proof':active}})}};
vm.runInNewContext(src+'\nthis.T=RT;',ctx);
const {rt,boot,load}=ctx.T;
await boot();
if(['unbound','missing','expired','initial-switch'].includes(mode)||mode==='denied'&&brand==='sigil'){assert.notEqual(rt.session,'ok');assert.equal(ctx.state.access,'unchecked');count++;continue}
assert.equal(rt.session,'ok');assert.equal(ctx.state.access,brand==='sigil'?'active':'unchecked');
if(mode==='profile'){let finish;const p=load('profile',()=>new Promise(r=>finish=r));active='b'.repeat(64);finish({tag:h,displayName:'STALE'});await p}
if(mode==='idle'){active='b'.repeat(64);ctx.document.cookie='__Host-mmdHomeEpoch='+active;await tick()}
if(mode==='dash')active='b'.repeat(64);
if(mode==='offline')active=null;
if(mode==='logout')active='';
release({tag:mode==='wrong-response'?'c'.repeat(64):h,greetingName:'A'});
await new Promise(r=>setImmediate(r));
if(['ok','denied'].includes(mode))assert.equal(rt.dash.data.greetingName,'A');
else{assert.equal(rt.session,'error');assert.equal(ctx.state.access,'unchecked');for(const k of ['membership','dash','profile'])assert.equal(rt[k],null)}
count++;
}
console.log(count,'checks passed')
})()
