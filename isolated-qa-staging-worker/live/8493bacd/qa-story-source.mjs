import {sessionBoundary} from './qa-session-boundary.mjs';
import {createQaTmibProofStore} from './qa-tmib-proof-store.mjs';
import {createQaTmibTokenCheck} from './qa-tmib-token-check.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';
import {verifyLineToken} from './identity-verification.mjs';
import {renderLiffHomeReturnShell} from './liff-home-return-shell.mjs';
const boundary=sessionBoundary(verifiedHomeAccount);
export const store=createQaTmibProofStore(boundary);
const verify=createQaTmibTokenCheck({verifiedHomeAccount,verifyLineToken});
const deny=()=>new Response(null,{status:401,headers:{'cache-control':'private, no-store'}});
export function wrapSource(worker){
 return {...worker,fetch(req,env,ctx){
  return boundary.guard(req,env,async snapshot=>{
   const u=new URL(req.url);
   if(req.method==='GET' && u.pathname==='/member/liff' && u.searchParams.get('tmib')==='hiei-035'){
    if(!u.searchParams.has('code') && !u.searchParams.has('error') && await snapshot())
      return new Response(null,{status:303,headers:{location:'/trustme?tmib=hiei-035','cache-control':'private, no-store'}});
    return renderLiffHomeReturnShell(req,{LINE_LIFF_ID:env.QA_LIFF_ID},null,false,true);
   }
   if(u.pathname==='/trustme'){
    if(req.method!=='GET'||!await snapshot())return deny();
    return renderLiffHomeReturnShell(req,{LINE_LIFF_ID:env.QA_LIFF_ID},null,false,true);
   }
   if(u.pathname==='/qa/tmib/handoff/verify'){
    let matched;
    const checked=await verify(req,env,async subject=>{
     const a=await snapshot(subject);
     if(!a || a.subject!==subject)return false;
     matched=a;return true;
    });
    if(!checked.ok)return checked;
    const a=matched?await snapshot(matched.subject):await snapshot();
    const proof=a&&await store.issue(env,a.source,a.subject);
    return proof?Response.json({proof},{headers:{'cache-control':'private, no-store','referrer-policy':'no-referrer'}}):deny();
   }
   return worker.fetch(req,env,ctx);
  });
 }};
}
