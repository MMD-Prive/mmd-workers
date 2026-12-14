// Adapted from MY MMD V Final review b61b85fd / model-profile.html.
// Use the verified local reader rather than the V Final public-only API.
import {readFileSync} from 'node:fs';
import {renderModelProfile as render} from './presentation.mjs';
const base='/my-mmd/profiles/';
const files=new Map(['model-profile.css','layout.css','model-profile.js','assets/manrope-latin.woff2','assets/noto-thai-thai.woff2'].map(name=>[base+name,
 {data:readFileSync(new URL(name,import.meta.url)),type:name.endsWith('.js')?'text/javascript; charset=UTF-8':name.endsWith('.css')?'text/css':'font/woff2'}]));
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','Referrer-Policy':'no-referrer','X-Content-Type-Options':'nosniff',
 'Content-Security-Policy':"default-src 'none'; img-src 'self' blob:; media-src blob:; font-src 'self'; style-src 'self'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"};
const denied=()=>new Response(null,{status:404,headers});
export async function vFinal(app,client,request,lang){
 const {pathname,searchParams:q}=new URL(request.url);
 const file=files.get(pathname);
 if(file && request.method==='GET')return new Response(file.data,{headers:{...headers,'Content-Type':file.type}});
 if(!app.book || [...q.keys()].some(k=>q.getAll(k).length!==1))return denied();
 try{
   if(pathname===base+'action'){
     if(request.method!=='POST' || request.headers.get('x-profile-preview')!=='1' || [...q.keys()].some(k=>!['id','op'].includes(k)))return denied();
     const id=q.get('id'),op=q.get('op');
     return await (['film','portrait'].includes(op)?app.book.media(client,id,op,'private'):app.book.action(client,id,op));
   }
   if(request.method!=='GET')return denied();
   if(pathname===base+'media'){
     if([...q.keys()].some(k=>!['id','item','mode'].includes(k)) || !['thumbnail','media'].includes(q.get('mode')))return denied();
     return await app.book.media(client,q.get('id'),q.get('item'),q.get('mode'));
   }
   const launch=pathname==='/my-mmd/';
   if(launch && [...q.keys()].some(k=>!['model_profile','lang'].includes(k)))return denied();
   if(!launch && (pathname!=='/my-mmd/home' || q.get('view')!=='profile'))return denied();
   const card=await app.book.read(client,q.get(launch?'model_profile':'model'));
   if(!card)return denied();
   return new Response(render(card,lang,app.side),{headers:{...headers,'Content-Type':'text/html; charset=UTF-8'}});
 }catch{return denied()}
}
