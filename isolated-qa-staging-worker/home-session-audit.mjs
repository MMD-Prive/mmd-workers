export async function homeSessionRef(request){
 const session=(request.headers.get('Cookie')||'').match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
 if(!session)return null;
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('qa-home-audit-v1:'+session));
 return Array.from(new Uint8Array(digest)).map(b=>b.toString(16).padStart(2,'0')).join('').slice(0,32);
}
export async function auditHomeRead(request,response,store){
 const run=request.headers.get('X-QA-Home-Run'),phase=request.headers.get('X-QA-Home-Phase');
 if(!/^[a-zA-Z0-9_-]{1,64}$/.test(run||'')||!['before','after'].includes(phase))return response;
 const sessionRef=await homeSessionRef(request);
 let data;try{data=await response.clone().json();}catch{}
 const event={version:1,build:'QA-HOME-AUDIT-03',eventId:crypto.randomUUID(),at:new Date().toISOString(),run,phase,status:response.status,sessionRef,verifiedFixture:response.ok&&data?.fixture===true&&data?.member==='MMD-STAGING-CURRENT-01'};
 const headers=new Headers(response.headers);
 try{await store.put('home-session-audit/v1/'+run+'/'+event.eventId,JSON.stringify(event),{httpMetadata:{contentType:'application/json'}});headers.set('X-QA-Home-Audit',event.eventId);}catch{headers.set('X-QA-Home-Audit','unavailable');}
 return new Response(response.body,{status:response.status,headers});
}
export async function auditHomeOpen(request,store){
 const u=new URL(request.url),run=u.searchParams.get('qa_run');
 if(request.method!=='GET'||!['/qa/private-home','/qa/private-home-v2'].includes(u.pathname)||!/^[a-zA-Z0-9_-]{1,64}$/.test(run||''))return null;
 const event={version:1,build:'QA-HOME-AUDIT-03',eventId:crypto.randomUUID(),at:new Date().toISOString(),run,phase:u.searchParams.get('phase')==='after'?'after':'before',stage:'home_page_open'};
 try{await store.put('home-page-audit/v1/'+run+'/'+event.eventId,JSON.stringify(event),{httpMetadata:{contentType:'application/json'}});return event.eventId;}catch{return 'unavailable';}
}
