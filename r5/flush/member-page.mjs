// Local MY MMD surface. Authentication is injected by the mock host, never by the URL.
import {renderCuratedFlushGrid,curatedFlushGalleryScript} from './curated-hosted-staging-overlay/curated-flush-gallery.mjs';
import {vFinal} from '../vfinal/page.mjs';
import {words,style} from '../../shared/member-flush-gallery.mjs';
const headers={'Cache-Control':'private, no-store','Vary':'Cookie','Referrer-Policy':'no-referrer','Content-Type':'text/html; charset=utf-8',
  'Content-Security-Policy':"default-src 'none'; img-src 'self' blob:; style-src 'unsafe-inline'; script-src 'self'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'; base-uri 'none'"};
const absent=()=>new Response(null,{status:404,headers});
export async function memberPage(app,client,request){

 const {pathname,searchParams:q}=new URL(request.url);
 const lang=['th','en','zh'].includes(q.get('lang'))?q.get('lang'):'th';
 if(pathname==='/my-mmd/'||pathname.startsWith('/my-mmd/profiles/'))return vFinal(app,client,request,lang);
 if(request.method!=='GET')return new Response(null,{status:405,headers});
 if(pathname==='/my-mmd/gallery.js')return new Response('('+curatedFlushGalleryScript.toString()+')();',{headers:{...headers,'Content-Type':'text/javascript'}});
 if(pathname!=='/my-mmd/home' || ['model','new_model_photo','view','variant'].some(k=>q.getAll(k).length>1))return absent();
 const view=q.get('view');
 if(q.has('new_model_photo')){
   if(q.has('model')||view!=='discovery'||(q.has('variant')&&q.get('variant')!=='thumbnail'))return absent();
   return app.image(client,q.get('new_model_photo'),q.has('variant')?'thumbnail':'full');
 }
 if(q.has('variant'))return absent();
 const w=words[lang],privateSide=app.side==='sigil';
 const logo=privateSide?'SIGIL-2027-App-Logo.png':'MMD-2027-Wine-Red.svg';
 const viewer='<dialog data-curated-flush-dialog aria-label="'+w[10]+'"><button type="button" aria-label="'+w[5]+'">'+
   '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg></button>'+
   '<span role="status" data-loading="'+w[6]+'" data-unavailable="'+w[7]+'"></span></dialog><script src="/my-mmd/gallery.js"></script>';
 const shell=(label,html,canOpen=true)=>new Response('<!DOCTYPE html><html lang="'+lang+'"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">'+
  '<title>'+label+'</title><style>'+style+'</style></head><body class="'+(privateSide?'private':'curated')+'"><main><header><img src="/brand/'+logo+'" alt="'+(privateSide?'SĪGIL':'MMD')+'"><b>'+
  (privateSide?'SĪGIL PRIVATE':'CURATED')+'</b></header>'+'<h1>'+label+'</h1>'+html+'<footer>'+w[9]+'</footer></main>'+(canOpen?viewer:'')+'</body></html>',{headers});
 if(view==='profile')return vFinal(app,client,request,lang);
 if(view!=='discovery'||q.has('model'))return absent();
 const grid=renderCuratedFlushGrid(await app.list(client),lang,w[10],w[3]);
 return shell(w[0],grid?'<p>'+w[1]+'</p>'+grid:'<p role="status">'+w[2]+'</p>',!!grid);
}
