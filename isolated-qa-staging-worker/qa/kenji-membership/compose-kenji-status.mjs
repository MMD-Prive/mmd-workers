// Apply only to the isolated QA export. The git baseline predates the live Points and Wallet adapter.
export function composeKenjiStatus(source){
  function replaceBlock(start,end,value){
    const a=source.indexOf(start),b=source.indexOf(end,a+start.length);
    if(a<0||b<0||a!==source.lastIndexOf(start))throw Error('Unexpected Kenji QA module: '+start);
    source=source.slice(0,a)+value+source.slice(b);
  }
  if(!source.includes('const persistable =')||!source.includes('const {reply, model_calls,package:tier,expireAt}')||
    !source.includes('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'))throw Error('Expected QA chat with Points');
  replaceBlock('import {skin as membershipSkin}', 'import {localeCss', 
    "import {verifiedGrants,confirmedStatusText} from './home-grants.mjs';\nimport {verifiedHomeAccount,kenjiSignupCheckoutQa} from './kenji-cta-qa.mjs';\n");
  source=source.replace('const view = world === "private" ? html.replace(', 'const view = ["private","public"].includes(world) ? html.replace(');
  replaceBlock('  async function showMembership(', '  async function send(', '');
  replaceBlock('    const preview = new AbortController();','    button.disabled = true;', '');
  source=source.replaceAll('      clearTimeout(timer);\n      preview.abort();\n','');
  replaceBlock('        // Use the same isolated membership handler', '        const unavailable =', '');
  replaceBlock('          const result = await env.KENJI_QA_BFF?', '        } catch {',`
          const quote=await verifiedGrants(request,env,{verifiedHomeAccount,checkout:kenjiSignupCheckoutQa},world);
          if(!quote.ok)return unavailable();
          const grants=await quote.json();
          let summary='';
          try {
            const result=await env.KENJI_QA_BFF?.fetch(new Request('https://kenji-qa-bff.internal/__internal/kenji/my-status',{
              method:'POST',headers:{'content-type':'application/json',cookie:'__Host-mmd-qa='+id},
              body:JSON.stringify({command:'MY STATUS'}),redirect:'manual',signal:AbortSignal.timeout(5000)
            }));
            if(result?.ok&&result.headers.get('x-mmd-qa-environment')==='isolated-synthetic'){
              const data=await result.json();
              if(data.model_calls===0&&typeof data.reply==='string')summary=data.reply;
            }
          } catch { /* The verified receipts can still be shown without a balance. */ }
          const reply=confirmedStatusText(grants,world,summary);
          return response(200,{thread,reply,receipt:crypto.randomUUID(),previous:null,reset:false,
            review_required:false,model_calls:0,canCompare:reply.includes('Points ใช้ได้ ')&&reply.includes('Wallet ')});
`);
  replaceBlock(' + (data.parity3534 === true', '        const compare=document',`;
      if(shortcut && data.canCompare){
`);
  replaceBlock('            const [p,w,m]=','            compare.textContent=',`
            const [p,w]=await Promise.all(['/api/member/app/points','/api/member/app/credits'].map(async path=>{
              const r=await fetch(path,{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(8000)});
              if(!r.ok)throw Error();
              return r.json();
            }));
            const values=[p.summary?.confirmedBalance,p.summary?.pendingBalance,p.summary?.expiredBalance,w.balance?.available];
            if(!values.every(x=>Number.isFinite(x)&&x>=0))throw Error();
            const same=data.reply.split('\\n').includes('Points ใช้ได้ '+values[0]+' · รอยืนยัน '+values[1]+' · หมดอายุ '+values[2]) &&
              data.reply.split('\\n').includes('Wallet '+values[3]+' บาท');
`);
  if(/preview\.abort|showMembership\(|clearTimeout\(timer\)|membershipSkin\(|compare3534\(/.test(source))throw Error('Stale status path');
  return source;
}

// Overlay only the reviewed QA modules onto an exported staging build.
// Never replace the deployed Points/Wallet adapter with the older git baseline.
export async function composeStatusDelta(modules) {
  const {readFile}=await import('node:fs/promises');
  const source=name=>readFile(new URL(name,import.meta.url),'utf8');
  if(!modules['kenji-cta-qa.mjs']?.includes('kenjiSignupCheckoutQa')||
     !modules['hardlock-home.mjs']?.includes('homeView(source)')||
     !modules['entry3250.mjs']?.includes('handleKenjiSignupQa')||
     !modules['kenji-membership-signup.mjs']?.includes('homeGrants(request')||
     !modules['signup-screens22.mjs']?.includes('kenji-qa-return-world'))throw Error('Expect isolated signup and Home adapters');
  const brand=await source('../../entry-brand.mjs');
  if(!modules['entry-brand.mjs']?.includes('renderCareBackAd') || !brand.includes('ad-until'))throw Error('Missing campaign');
  return {
    'kenji41-entry.mjs':composeKenjiStatus(modules['kenji41-entry.mjs']),
    'home-grants.mjs':await source('./home-grants.mjs'),
    'entry-brand.mjs':brand
  };
}
