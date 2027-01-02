const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const browser='__Host-mmdQaBrowser',primary='__Host-mmd-qa',sigil='__Host-sigil_qa_liff';
const film='__Host-mmd-tmib-qa';
const names=[primary,sigil,'__Host-mmd_liff_session',film];
const hex=a=>Array.from(a,x=>x.toString(16).padStart(2,'0')).join('');
const hash=async s=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))));
const fresh=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const deny=status=>new Response(null,{status,headers:{'cache-control':'private, no-store'}});
const attrs='; Secure; HttpOnly; Path=/; SameSite=Lax';
const erase=n=>n+'='+attrs+'; Max-Age=0';
const key=id=>'qa-tmib-handoff/v2/current/'+id;
async function read(env,k){
 const obj=await env.QA_STORAGE.get(k);
 return obj?.etag?{etag:obj.etag,row:await obj.json()}:null;
}
export function sessionBoundary(verifiedHomeAccount){
 async function isCurrent(env,source,subject){
  if(env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||!/^U[a-f0-9]{32}$/i.test(subject)||
     !/^[a-f0-9]{64}$/.test(source?.browserHash)||!/^[a-f0-9]{64}$/.test(source?.epochRef))return false;
  const digest=await hash(subject);
  const row=(await read(env,key(source.browserHash)))?.row;
  if(row?.name===film && (digest!==env.QA_TMIB_SECONDARY_SUBJECT_SHA256 || subject===env.QA_LINE_SUBJECT || await env.QA_STANDARD_READER.verifyTmibSecondary(subject)!==true))return false;
  return !!((row?.name===primary||row?.name===film)&&row.epochRef===source.epochRef&&row.expiresAt>Date.now()&&
   row.subjectHash===digest&&row.accountKey&&row.accountKey===source.accountKey&&row.fixtureId&&row.fixtureId===source.fixtureId);
 }
 async function guard(req,env,next){
  const u=new URL(req.url);
  if(u.origin!==origin||env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true')return deny(404);
  try{
   const raw=(req.headers.get('cookie')||'').split(';').map(x=>x.trim());
   const get=n=>raw.filter(x=>x.startsWith(n+'=')).map(x=>x.slice(n.length+1));
   if([browser,...names].some(n=>get(n).length>1))return deny(400);
   const id=get(browser)[0],present=names.filter(n=>get(n).length);
   const entry=req.method==='GET'&&['/member/liff','/member/liff/','/my-mmd/entry','/my-mmd/','/my-mmd'].includes(u.pathname);
   function restart(){
    if(!entry)return deny(401);
    const out=deny(303);
    out.headers.set('location',u.href);
    for(const n of names)out.headers.append('set-cookie',erase(n));
    if(!id)out.headers.append('set-cookie',browser+'='+fresh()+attrs+'; Max-Age=2592000');
    return out;
   }
   if(!id){
    if(entry||present.length)return restart();
    if(req.method==='POST'&&['/member/api/liff/start','/qa/session','/qa/sigil-member/session','/member/kenji','/qa/tmib/handoff/verify'].includes(u.pathname))return deny(401);
    const out=await next(async()=>null);
    const lines=out.headers.getSetCookie?.()??out.headers.getAll('set-cookie');
    if(lines.some(s=>names.includes(s.split('=')[0].trim())))return deny(401);
    if(req.method==='GET'&&out.headers.get('content-type')?.includes('text/html')){
     const h=new Headers(out.headers);h.append('set-cookie',browser+'='+fresh()+attrs+'; Max-Age=2592000');
     h.set('cache-control','private, no-store');
     return new Response(out.body,{status:out.status,headers:h});
    }
    return out;
   }
   if(!/^[a-f0-9]{64}$/.test(id))return deny(400);
   const browserHash=await hash(id),k=key(browserHash),before=await read(env,k),row=before?.row;
   const login=req.method==='POST'&&((u.pathname==='/member/kenji'&&u.search==='?modeling-login=1')||['/member/api/liff/start','/qa/session','/qa/sigil-member/session'].includes(u.pathname));
   if(present.length&&(present.length!==1||row?.name!==present[0]||row.sidHash!==await hash(get(present[0])[0])||!(row.expiresAt>Date.now())))return restart();
   const snapshot=async subject=>{
    if(present[0]===film){
     if(row.subjectHash!==env.QA_TMIB_SECONDARY_SUBJECT_SHA256||!row.subjectHash)return null;
     const source={browserHash,epochRef:row.epochRef,accountKey:row.accountKey,fixtureId:row.fixtureId};
     if(!subject)return {source};
     return await isCurrent(env,source,subject)?{source,subject}:null;
    }
    if(present[0]!==primary)return null;
    const a=await verifiedHomeAccount(req,env);
    const source={browserHash,epochRef:row.epochRef,accountKey:a?.accountKey,fixtureId:a?.fixtureId};
    return a&&await isCurrent(env,source,a.subject)?{source,subject:a.subject}:null;
   };
   // Invalidate before logout reaches the old store so a failed second write cannot orphan grants.
   const ending=req.method==='POST'&&req.headers.get('origin')===origin&&u.pathname==='/qa/logout'&&[primary,film].includes(present[0]);
   if(ending){
    const closed=await env.QA_STORAGE.put(k,JSON.stringify({epochRef:fresh()}),{onlyIf:{etagMatches:before.etag}});
    if(!closed)return deny(409);
    before.etag=closed.etag;
   }
   const response=await next(snapshot);
   const cookies=response.headers.getSetCookie?.()??response.headers.getAll('set-cookie');
   const edits=cookies.filter(s=>names.includes(s.split('=')[0].trim()));
   const logout=u.pathname==='/qa/logout'&&req.method==='POST'&&response.ok;
   if(!edits.length&&!logout){
    if(present.length&&(await read(env,k))?.etag!==before.etag)return deny(409);
    return response;
   }
   const changed=edits.map(s=>({name:s.split('=')[0].trim(),value:s.split(';')[0].slice(s.indexOf('=')+1),line:s}));
   const live=changed.filter(x=>x.value&&!/;\s*max-age\s*=\s*0(?:;|$)/i.test(x.line));
   const item=live[0];
   const refresh=req.method==='GET'&&['/qa/sigil-member/membership','/qa/sigil-member/renewal-offer'].includes(u.pathname)&&
     present[0]===sigil&&item?.name===sigil;
   let state={epochRef:fresh()},reject=false;
   if(item){
    if(logout||live.length!==1||changed.some(x=>x!==item&&x.name===item.name)||!response.ok||(!login&&!refresh)||
      !/;\s*Secure(?:;|$)/i.test(item.line)||!/;\s*HttpOnly(?:;|$)/i.test(item.line)||/;\s*Domain=/i.test(item.line)||
      !/;\s*Path=\/(?:;|$)/i.test(item.line))reject=true;
    else{
     const age=Number(item.line.match(/;\s*Max-Age=(\d+)/i)?.[1]??3600);
     state.name=item.name;state.sidHash=await hash(item.value);state.expiresAt=Date.now()+Math.min(age,86400)*1000;
     if(item.name===film){
      const pin=env.QA_TMIB_SECONDARY_SUBJECT_SHA256;
      if(!login||u.pathname!=='/member/api/liff/start'||req.headers.get('X-MMD-Film')!=='hiei-035'||req.headers.get('origin')!==origin||
       present.some(n=>n!==film)||!/^([0-9a-f]{64})$/.test(pin||'')||!/^([0-9a-f-]{36})$/.test(item.value)||age!==1800)return deny(403);
      Object.assign(state,{accountKey:await hash('tmib-only:'+pin),fixtureId:'tmib-hiei-035',subjectHash:pin});
     }
     if(item.name===primary){
      if(!/^[a-f0-9-]{36}$/.test(item.value))reject=true;
      else{
       const issued=new Request(origin+'/',{headers:{cookie:primary+'='+item.value}});
       const account=await verifiedHomeAccount(issued,env);
       const exp=Number(await (await env.QA_STORAGE.get('session/'+item.value))?.text());
       if(!(exp>Date.now()))reject=true;
       else state.expiresAt=Math.min(exp,state.expiresAt);
       if(account?.subject&&account.accountKey&&account.fixtureId)
        Object.assign(state,{accountKey:account.accountKey,fixtureId:account.fixtureId,subjectHash:await hash(account.subject)});
      }
     }
    }
   }
   const onlyIf=before?{etagMatches:before.etag}:{etagDoesNotMatch:'*'};
   const saved=await env.QA_STORAGE.put(k,JSON.stringify(reject?{epochRef:fresh()}:state),{onlyIf});
   if(!saved||(await read(env,k))?.etag!==saved.etag)return deny(409);
   if(reject)return deny(403);
   const h=new Headers(response.headers);
   for(const n of names)if(!changed.some(x=>x.name===n))h.append('set-cookie',erase(n));
   h.set('cache-control','private, no-store');
   return new Response(response.body,{status:response.status,headers:h});
  }catch{return deny(503)}
 }
 return {guard,isCurrent};
}
