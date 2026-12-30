const epoch='__Host-mmdHomeEpoch', primary='__Host-mmd_liff_session';
const qaNames=['__Host-mmd-qa','__Host-sigil_qa_liff'];
function lines(h){
 if(h.getSetCookie)return h.getSetCookie();
 if(h.getAll)return h.getAll('Set-Cookie');
 return (h.get('set-cookie')||'').split(/,(?=\s*[^=;,\s]+=)/);
}
const hex=bytes=>Array.from(bytes,v=>v.toString(16).padStart(2,'0')).join('');
const fresh=()=>hex(crypto.getRandomValues(new Uint8Array(32)));
const keyOf=line=>line.split('=',1)[0].trim();
export async function finish(response,{qa=false,forward=false,rotateOnClear=false,sessionEpoch}={}){
 const cookies=lines(response.headers);
 const names=qa?[primary,...qaNames]:[primary];
 const edits=cookies.filter(c=>names.includes(keyOf(c)));
 const markers=cookies.filter(c=>keyOf(c)===epoch);
 if(!edits.length&&!markers.length)return response;
 const keep=cookies.filter(c=>keyOf(c)!==epoch);
 const headers=new Headers(response.headers);
 headers.delete('set-cookie');
 for(const c of keep)headers.append('set-cookie',c);
 if(edits.length){
   const last=edits.at(-1);
   const token=last.split(';')[0].slice(last.indexOf('=')+1).trim();
   const clear=!token||/;\s*max-age\s*=\s*0(?:;|$)/i.test(last);
   let id=clear && qa && rotateOnClear ? fresh() : '';
   if(!clear){
     if(forward&&edits.length===1&&markers.length===1)id=markers[0].split(';')[0].split('=')[1];
     else if(!qa&&sessionEpoch&&edits.length===1)id=await sessionEpoch(token).catch(()=>null);
     if(!/^[a-f0-9]{64}$/.test(id))id=fresh();
   }
   const age=last.match(/;\s*max-age=(\d+)(?:;|$)/i)?.[1];
   headers.append('set-cookie',epoch+'='+id+'; Secure; Path=/; SameSite=Strict'+(clear?(id?'':'; Max-Age=0'):age?'; Max-Age='+age:''));
   headers.set('cache-control','private, no-store');
 }
 return new Response(response.body,{status:response.status,statusText:response.statusText,headers});
}
export function wrap(worker,options){
 return {...worker,async fetch(request,env,ctx){
   return finish(await worker.fetch(request,env,ctx),options);
 }};
}
