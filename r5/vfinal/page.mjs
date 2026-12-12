// Adapted from MY MMD V Final review b61b85fd / model-profile.html.
// Use the verified local reader rather than the V Final public-only API.
import {readFileSync} from 'node:fs';
import {esc} from '../worker/r5-ui.mjs';
import {photoButton} from '../flush/curated-hosted-staging-overlay/curated-flush-gallery.mjs';
const copy={
 th:{
 home:'นายแบบใหม่',cart:'ตะกร้า',demo:'ข้อมูลจำลอง',private:'มีสื่อ Private',only:'PN เท่านั้น',
 fields:['สายงาน','ส่วนสูง','น้ำหนัก','รูปร่าง','สีผิว','สัญชาติ','จังหวัด'],cm:'ซม.',kg:'กก.',
 athletic:'สมส่วน',slim:'เพรียว',warm:'ผิวสองสี',tan:'ผิวแทน',thai:'ไทย',bangkok:'กรุงเทพมหานคร',chiangmai:'เชียงใหม่',
 members:'รูปและคลิป · สมาชิกดูได้',restricted:'รูปและคลิป Private',terms:'ขึ้นอยู่กับเงื่อนไขของโมเดลแต่ละคน',locked:'เปิดได้เมื่อยืนยันการมัดจำของคุณกับโมเดลคนนี้แล้ว',
 ratings:'รีวิวและคะแนน',empty:'ยังไม่มีรีวิวจากลูกค้าที่เผยแพร่ได้',ask:'สอบถาม Kenji',help:'บอกวัน เวลา และพื้นที่ที่ต้องการได้ครับ ผมจะช่วยเช็กข้อมูลให้',preview:'ตัวอย่างเท่านั้น ยังไม่ได้ส่งข้อความ',
 fullscreen:'ดูรูปเต็มจอ',photo:'รูป',clip:'คลิป',time:'ดูรูป 3 วินาที',once:'ดูคลิปได้ครั้งเดียว',used:'ดูคลิปแล้ว',close:'ปิด',prev:'ก่อนหน้า',next:'ถัดไป',add:'เพิ่มลงตะกร้า',view:'ดูตะกร้า',remove:'เอาออก',emptyCart:'ยังไม่มีโมเดลในตะกร้า',error:'เปิดไม่ได้ กรุณาตรวจสิทธิ์อีกครั้ง',loading:'กำลังเปิด…'
 },
 en:{
 home:'New models',cart:'Cart',demo:'Mock data',private:'Private media',only:'PN only',
 fields:['Clientele','Height','Weight','Build','Skin tone','Nationality','Province'],cm:'cm',kg:'kg',
 athletic:'Athletic',slim:'Slim',warm:'Medium',tan:'Tan',thai:'Thai',bangkok:'Bangkok',chiangmai:'Chiang Mai',
 members:'Members · Photos & clips',restricted:'Private photos & clips',terms:'Each model sets their own access rules',locked:'Requires a verified deposit on your booking with this model.',
 ratings:'Ratings & reviews',empty:'No published reviews yet',ask:'Ask Kenji',help:'Tell me the date, time and area, and I’ll help check availability.',preview:'Preview only. No messages sent.',
 fullscreen:'View full screen',photo:'Photo',clip:'Clip',time:'View photo for 3 seconds',once:'Play clip once',used:'Already played',close:'Close',prev:'Previous',next:'Next',add:'Add to cart',view:'View cart',remove:'Remove',emptyCart:'Your cart is empty',error:'Unavailable. Check your access again.',loading:'Opening…'
 },
 zh:{
 home:'新模特',cart:'购物车',demo:'模拟数据',private:'有私密内容',only:'仅 PN',
 fields:['服务对象','身高','体重','体型','肤色','国籍','所在府'],cm:'厘米',kg:'公斤',
 athletic:'匀称',slim:'苗条',warm:'自然肤色',tan:'小麦色',thai:'泰国',bangkok:'曼谷',chiangmai:'清迈',
 members:'会员可见的照片和视频',restricted:'私密照片和视频',terms:'查看条件由每位模特设定',locked:'需确认您已为这位模特的预约支付定金。',
 ratings:'评分和评价',empty:'暂无已发布的评价',ask:'咨询 Kenji',help:'请告诉我日期、时间和地点，我会帮您确认。',preview:'仅供预览，尚未发送消息。',
 fullscreen:'全屏查看',photo:'照片',clip:'视频',time:'查看照片 3 秒',once:'视频仅可播放一次',used:'已播放',close:'关闭',prev:'上一张',next:'下一张',add:'加入购物车',view:'查看购物车',remove:'移除',emptyCart:'购物车为空',error:'无法打开，请重新确认权限',loading:'加载中…'
 }
};
const lock='<svg class="lock-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="5" y="10" width="14" height="11" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3m-4 4v3"/></svg>';
const bag='<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true"><path d="M5 8h14l1 13H4zM9 10V6a3 3 0 0 1 6 0v4"/></svg>';
const close='<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 5l14 14M19 5L5 19"/></svg>';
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
function reviewSummary(reviews,lang){
 const t=copy[lang];
 const label=({th:'รีวิวจำลอง',en:'Sample reviews',zh:'模拟评价'})[lang];
 if(!reviews)return '<section class="reviews" aria-label="'+t.ratings+'"><p>'+t.empty+'</p></section>';
 const {average,count,summary}=reviews;
 const n=({th:count+' รีวิว',en:count+(count===1?' review':' reviews'),zh:count+' 条评价'})[lang];
 const stars=Array.from({length:5},(_,i)=>'<path transform="translate('+i*20+' 0)" d="M10 1 12.8 6.5 19 7.5 14.5 12 15.5 18.3 10 15.4 4.5 18.3 5.5 12 1 7.5 7.2 6.5Z"/>').join('');
 return `<section class="reviews" aria-label="${t.ratings}">
   <div class="rating-line">
     <svg class="stars" aria-hidden="true" viewBox="0 0 100 20" width="95" height="19">
       <defs><linearGradient id="score"><stop offset="${average*20}%" stop-color="currentColor"/><stop offset="${average*20}%" stop-color="currentColor" stop-opacity=".18"/></linearGradient></defs>
       <clipPath id="star-shapes">${stars}</clipPath><rect width="100" height="20" fill="url(#score)" clip-path="url(#star-shapes)"/>
     </svg>
     <strong>${average.toFixed(1)}<small> / 5</small></strong><span class="review-count">${n}</span>
     <small class="mock-label">${label}</small>
   </div>
   ${summary[lang]?'<p>'+esc(summary[lang])+'</p>':''}
 </section>`;
}
function render(c,lang,side){
 const t=copy[lang],sigil=side==='sigil',f=c.public_profile;
 const label=k=>Object.hasOwn(t,k)?t[k]:'—';
 const facts=[({straight:'Straight',gay:'Gay',both:'Straight / Gay'})[f.customer_lane],
    Number.isFinite(c.height_cm)?c.height_cm+' '+t.cm:'—',Number.isFinite(c.weight_kg)?c.weight_kg+' '+t.kg:'—',
    label(c.body_type),label(c.skin_tone),label(f.nationality),label(f.province)];
 const pn=f.work_capabilities.includes('pn')?(f.work_capabilities.includes('vip')?'PN + VIP':t.only):'';
 const attrs=['close','prev','next','used','add','view','remove','emptyCart','loading','error','photo'];
 const langs=['th','en','zh'].map(l=>'<a lang="'+l+'" '+(lang===l?'aria-current="page" ':'')+'href="/my-mmd/?model_profile='+c.id+'&amp;lang='+l+'">'+({th:'TH',en:'EN',zh:'中文'})[l]+'</a>').join('');
 const tile=(m,i)=>'<button type="button" data-item="'+m.k+'" data-kind="'+m.kind+'" aria-label="'+(m.kind==='clip'?t.clip:t.photo)+' '+(i+1)+'">'+(m.kind==='clip'?'<span class="play">▶</span>':'')+'</button>';
 return `<!doctype html><html lang="${lang}" data-mmd-app="2027" class="${sigil?'private':'curated'}"><head>
 <meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
 <title>${esc(c.name)} · Profile</title><link rel="stylesheet" href="${base}model-profile.css"><link rel="stylesheet" href="${base}layout.css">
 <script src="/my-mmd/gallery.js" defer></script><script src="${base}model-profile.js" defer></script></head>
 <body data-key="${c.id}" ${attrs.map(k=>'data-'+k.toLowerCase()+'="'+esc(t[k]||k)+'"').join(' ')}>
 <main class="shell"><article id="profile-view" class="profile">
 <header class="bar"><a class="plain back-link" href="/my-mmd/home?view=discovery&amp;lang=${lang}">‹&ensp;${t.home}</a><nav>${langs}</nav>
 <button class="cart-link" data-open-cart>${bag}${t.cart} <span data-cart-count>${c.cartCount||''}</span></button></header>
 <div class="hero">${photoButton(c,t.fullscreen)}<span class="hero-label">${t.fullscreen} ↗</span></div>
 <div class="profile-name"><h1 data-model-id dir="auto" id="model-name">${esc(c.name)}</h1>
 ${c.hasPrivate?'<span class="private-mark" id="private-badge">'+lock+t.private+'</span>':''}</div>
 <div class="tier-service" id="service"><span>${esc(c.tier)}</span>${pn?'<span>'+pn+'</span>':''}
 <small>${sigil?'SĪGIL PRIVATE':'CURATED'}</small></div>
 <dl class="profile-facts" id="facts">${facts.map((v,i)=>!v||v==='—'?'':'<div><dt>'+t.fields[i]+'</dt><dd>'+esc(v)+'</dd></div>').join('')}<div class="nickname"><dt>${({th:'ชื่อเล่น',en:'Nickname',zh:'昵称'})[lang]}</dt><dd>${esc(c.nickname)}</dd></div></dl>
 ${reviewSummary(c.reviews,lang)}
 ${c.media.length?'<section class="members"><h2 class="media-title">'+t.members+'</h2><div class="thumbs" id="public-media">'+c.media.map(tile).join('')+'</div></section>':''}
 ${c.hasPrivate?'<details class="private-panel fold" id="private-panel"><summary>'+lock+'<span>'+t.restricted+'<small>'+t.terms+'</small></span></summary>'+
 (c.paidHere?'<div class="private-thumbs">'+c.privateMedia.map(m=>'<button type="button" data-protected="'+m.k+'" '+(m.used?'disabled':'')+'>'+(m.kind==='photo'?t.time:m.used?t.used:t.once)+'</button>').join('')+'</div>':'<p>'+t.locked+'</p>')+'</details>':''}
 <details class="fold kenji"><summary>${t.ask}</summary><p>${t.help}<br>${t.preview}</p></details>
 <div class="demo">${t.demo} · LOCAL PREVIEW</div>
 <footer class="action-bar"><button class="fav" id="fav" aria-pressed="${c.fav}">${c.fav?'♥':'♡'} Fav</button>
 <button class="primary" id="add-cart">${c.inCart?t.view:t.add}</button></footer>
 </article></main>
 <dialog class="viewer" data-curated-flush-dialog aria-label="${t.fullscreen}"><button type="button" aria-label="${t.close}">${close}</button>
 <span role="status" data-loading="${t.loading}" data-unavailable="${t.error}"></span></dialog>
 <template id="basket"><section class="cart-sheet"><header class="cart-head"><h2>${t.cart}</h2><button class="plain" data-close>${t.close}</button></header><div data-rows></div></section></template>
 <p role="status" id="message" hidden></p></body></html>`;
}
