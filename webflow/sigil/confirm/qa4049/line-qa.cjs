module.exports=(g,a)=>{
const id="2012582675-HmA6UBXw";
const landing=`<!doctype html><html lang="th"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Job Model QA · Per</title><style>body{background:#fffaf1;color:#143e3b;margin:12vh 7%;font:17px system-ui}button{display:block;background:#a2dfdb;color:#15332d;font:inherit;font-weight:650;padding:17px;border:0;border-radius:16px;width:100%;margin-top:18px}button:last-child{color:#ffe3ad;background:#211c16}</style><b>STAGING · Per — TEST ONLY</b><h1>Job Model</h1><p id="msg">กำลังตรวจบัญชี LINE…</p><main hidden><button data-lane="public">Curated · TH</button><button data-lane="private">SĪGIL · EN</button></main><script src="https://static.line-scdn.net/liff/edge/2/sdk.js"></script><script>
(async()=>{
const msg=document.querySelector('#msg'),main=document.querySelector('main'),back=location.origin+'/qa-4049/';
try{
 await window.liff.init({liffId:'${id}'});
 if(!liff.isLoggedIn()||!liff.getIDToken()){
 if(sessionStorage.getItem('login57'))throw Error();
 sessionStorage.setItem('login57','1');liff.login({redirectUri:back});return;
 }
 sessionStorage.removeItem('login57');const raw=sessionStorage.getItem('job-web-return');
 if(raw){
   sessionStorage.removeItem('job-web-return');
   const saved=JSON.parse(raw);
   if(saved.path!=='/qa-4049/job'||!Number.isFinite(saved.until)||saved.until<=Date.now()||!saved.t||typeof saved.t!=='string')throw Error();
   const job=new URL(saved.path,location.origin);
   job.searchParams.set('t',saved.t);job.searchParams.set('lang',saved.lang==='en'?'en':'th');
   location.replace(job.href);return;
 }
 msg.textContent='เลือกงานจำลอง · ไม่มีการรับเงินหรือส่งข้อความจริง';
 main.hidden=false;
 main.onclick=async e=>{
 const lane=e.target.dataset.lane;if(!lane||main.hidden)return;
 main.hidden=true;msg.textContent='กำลังเปิดงาน…';
 try{
 const r=await fetch(back+lane+'?lang='+(lane==='public'?'th':'en'),{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id_token:liff.getIDToken()})});
 if(!r.ok)throw Error();
 const {target}=await r.json(); if(!target.startsWith('/qa-4049/job?t='))throw Error();location.replace(target)
 }catch{msg.textContent='ยืนยันบัญชีทดสอบไม่ได้ กรุณาเปิดจาก LINE อีกครั้ง'}
 }
}catch(e){msg.textContent='LINE Login ไม่สำเร็จ · '+(e.code||'ตรวจสิทธิ์บัญชีทดสอบ')}
})();</script></html>`;
const verify=`async function lineIdentity(jwt,seed){
 if(typeof jwt!=='string'||jwt.length<64||jwt.length>8000)return null;
 const response=await globalThis.fetch("https://api.line.me/oauth2/v2.1/verify",{method:"POST",redirect:"manual",body:new URLSearchParams({id_token:jwt,client_id:"2012582675"})});
 if(!response.ok)return null;
 const v=await response.json();
 if(v.iss!=="https://access.line.me"||v.aud!=="2012582675"||!(v.exp>Date.now()/1000)||!/^U[0-9a-f]{32}$/i.test(v.sub))return null;
 const digest=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(seed+":"+v.sub));
 return {v,hash:btoa(String.fromCharCode(...new Uint8Array(digest)))}
}\n`;
a=verify+a.replace('const calls=[];',`const who=op==='web'?await lineIdentity(input.id_token,state.id):null;
 if(!state.identity || (op==='web'&&who?.hash!==state.identity))return Response.json({service:'admin-dff4afa',calls:[],status:401,response:'{"ok":false}'});
 const calls=[];`)
.replace('sub = "U"+"1".repeat(32)','sub = who?.v.sub||"U"+"1".repeat(32)')
.replace('"123-demo"',JSON.stringify(id))
.replace(/return json\(\{iss:"https:\/\/access.line.me",sub,[^]*?\}\);/,'return who && init.body.get("id_token")===input.id_token ? json(who.v) : new Response(null,{status:401});');
g=verify+g
.replace(/<script>window\.liff=\{init:async.*?<\/script>/g,'')
.replaceAll("'123-demo'","'"+id+"'")
.replace("script-src 'self' 'unsafe-inline'","script-src 'self' 'unsafe-inline' https://static.line-scdn.net")
.replace("connect-src 'self'; frame-ancestors","connect-src 'self' https://api.line.me https://access.line.me https://liff.line.me https://static.line-scdn.net; frame-ancestors")

.replace(" const gate=/^\\/qa-4049",` if(p==='/qa-4049/'&&req.method==='GET')return html4049(${JSON.stringify(landing)});
 if(entry&&req.method==='GET')return go4049('/qa-4049/');
 const gate=/^\\/qa-4049`)
.replace("if(!gate&&req.method!=='GET'&&!(p==='/qa-4049/login'&&submit))","if(!gate&&!(entry&&submit)&&req.method!=='GET')")
.replace("const cookie='qa4049_'+lane+'='+id;","const cookie='qa57_'+lane+'='+id;")
.replace("if(!entry&&gate?.[1]!=='web'&&","if(!entry&&")
.replace(/   const result=await \(await act\('init'\)\).json\(\);[^]*?Max-Age=2700'\);/,`   const who=await lineIdentity((await req.json()).id_token,id);
   if(!who)return halt4049();
   const result=await (await act('init',{identity:who.hash})).json();
   return Response.json({target:qa4049Root+'?'+new URLSearchParams({t:result.t,lang})},{headers:{...qa4049Headers,'Set-Cookie':cookie+'; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2700'}});`)
.replace('login:false,history:[]','login:true,identity:data.identity,history:[]')
.replace("if(op==='web'&&data.id_token!=='fixture')","if(!state.identity||op==='login'||(op==='web'&&typeof data.id_token!=='string'))")
.replace(/ if\(p==='\/qa-4049\/login'&&lane[^]*? if\(p===qa4049Guide/," if(p===qa4049Guide")
;
const ix=g.indexOf("const pages4049=");
g=g.slice(0,ix)+g.slice(ix).replaceAll('/sigil/confirm/job-model','/qa-4049/job');
if(g.includes('123-demo')||g.includes('window.liff={init:')||a.includes('id_token")==="fixture"')||!g.includes('return html4049("<!doctype html>')||!g.includes("identity:data.identity"))throw Error("build mismatch");
const start=g.indexOf("async function send(body)",ix);
const credentials='credentials:'+JSON.stringify('"omit"').slice(1,-1);
const at=g.indexOf(credentials,start);
if(start<0||at<0||!g.includes("window.liff.login({redirectUri:location.origin+location.pathname})"))throw Error("missing QA login adapter");
g=g.slice(0,at)+credentials.replace("omit","same-origin")+g.slice(at+credentials.length);
g=g.replace("window.liff.login({redirectUri:location.origin+location.pathname})","window.liff.login({redirectUri:location.origin+'/qa-4049/'})")
 .replaceAll("flow57-r1","flow57-r2");
return {g,a};
};
