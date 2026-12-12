// Local MY MMD surface. Authentication is injected by the mock host, never by the URL.
import {renderCuratedFlushGrid,curatedFlushGalleryScript} from './curated-hosted-staging-overlay/curated-flush-gallery.mjs';
import {vFinal} from '../vfinal/page.mjs';
const words={
 th:['นายแบบใหม่','แตะรูปเพื่อดูเต็มจอ หรือแตะชื่อเพื่อดูโปรไฟล์','ยังไม่มีรายการที่แสดงได้','ดูโปรไฟล์','กลับไปที่นายแบบใหม่','ปิดรูป','กำลังเปิดรูป…','ไม่สามารถเปิดรูปนี้ได้','โปรไฟล์','พรีวิวลูกค้า · ข้อมูลจำลอง','ดูรูปเต็มจอ','แตะรูปเพื่อดูเต็มจอ','รูปหลัก'],
 en:['New models','Tap a photo for full screen or a name for the profile.','No models to show','View profile','Back to new models','Close photo','Opening photo…','Photo unavailable','Profile','Member preview · Mock data','View full screen','Tap the photo for full screen','Main photo'],
 zh:['新模特','轻触图片全屏查看，轻触名字查看资料。','暂无可见模特','查看资料','返回新模特','关闭图片','加载中…','照片不可用','模特资料','会员预览 · 模拟数据','全屏查看','轻触图片全屏查看','主图']
};
const style=`
*{box-sizing:border-box}
body{margin:0;font:15px/1.5 system-ui,sans-serif;background:#f8f5f1;color:#291e22;--accent:#8e1830;--edge:#ded6ce;--muted:#726763}
body.private{background:#100f0e;color:#f9f4eb;--accent:#e5c486;--edge:#3a352e;--muted:#bcb4a8}
main{width:min(100%,430px);margin:auto;padding:20px 22px}
header,footer{display:flex;justify-content:space-between;align-items:center}
header{border-bottom:1px solid var(--edge);padding-bottom:18px;margin-bottom:38px}
header img{width:auto;height:39px;max-width:96px;object-fit:contain}
b{color:var(--accent);font-size:11px;letter-spacing:.18em;font-weight:650}
h1{font-size:29px;line-height:1.3;margin:7px 0 12px;letter-spacing:-.035em;overflow-wrap:anywhere}
p,footer{font-size:14px;color:var(--muted);margin:0}
a{color:var(--accent);text-decoration:none}
button{font:inherit;cursor:pointer;padding:0;border:none;appearance:none;background:none}
a:focus-visible,button:focus-visible{outline:2px solid currentColor;outline-offset:5px}
.curated-flush-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:22px 12px;list-style:none;margin:27px 0 0;padding:0}
.curated-flush-grid a{display:grid;gap:2px;padding:11px 0;font-size:13px}
.curated-flush-grid strong{color:#291e22;font-size:14px;overflow-wrap:anywhere;letter-spacing:-.015em}
.private .curated-flush-grid strong{color:#f9f4eb}
.thumbnail{display:grid;place-items:center;position:relative;overflow:hidden;width:100%;aspect-ratio:4/5;color:white;background:#35302e}
.thumbnail img{position:absolute;inset:0;width:100%;height:100%;object-fit:cover}
.private .thumbnail img{filter:blur(4px);transform:scale(1.12)}
.curated .thumbnail{aspect-ratio:auto;background:none}
.curated .thumbnail img{position:static;display:block;height:auto;object-fit:contain}
.curated .thumbnail svg{position:absolute;right:7px;bottom:7px;width:16px;height:16px;padding:8px}
.curated-flush-grid li{min-width:0}
[data-model-id]{white-space:pre-wrap;overflow-wrap:anywhere}
.curated-flush-grid small{font-size:10px;letter-spacing:.14em;color:var(--muted)}

.thumbnail svg{box-sizing:content-box;position:relative;width:22px;height:22px;stroke:currentColor;stroke-width:1.6;fill:none;stroke-linecap:round;padding:12px;border-radius:50%;background:#0b09086b}
.curated-flush-grid .thumbnail:not(.is-viewed){outline:1px solid var(--accent);outline-offset:2px}
footer{margin-top:32px;font-size:12px;border-top:1px solid var(--edge);padding-top:16px}
html:has(dialog[open]){overflow:hidden;overscroll-behavior:none}
dialog::backdrop{background:#000}
dialog{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:0;border:0;border-radius:0;overflow:hidden;background:#000;color:#fff}
dialog[open]{display:grid;place-items:center}
dialog img{position:absolute;inset:0;display:block;width:100%;height:100%;max-width:none;max-height:none;object-fit:contain;object-position:center;background:#000;border:0;border-radius:0;cursor:zoom-out}
dialog button{position:absolute;z-index:1;top:calc(env(safe-area-inset-top,0px) + 12px);right:calc(env(safe-area-inset-right,0px) + 12px);height:48px;width:48px;display:grid;place-items:center;color:white;border-radius:50%;background:#0006}
dialog button svg{width:26px;height:26px;stroke:currentColor;stroke-width:1.7;stroke-linecap:round}
`;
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
