// Existing Flush gallery presentation only. Authorization and media approval stay with the caller.
const recordId = /^rec[A-Za-z0-9]{14,24}$/;
const escape = value => value.replace(/[<>&"']/g, char => '&#' + char.charCodeAt(0) + ';');
const hasLiveUrls = item => Object.hasOwn(item, 'image_url') || Object.hasOwn(item, 'profile_url');

// Only paired same-model, same-scope member routes may opt into live presentation.
export function memberFlushItemUrls(item) {
  if (!recordId.test(item?.id || '') || typeof item.image_url !== 'string' || typeof item.profile_url !== 'string') return null;
  const photo = /^\/member\/api\/liff\/flush-profiles\/(rec[A-Za-z0-9]{14,24})\/photo\?scope=(public|private)$/.exec(item.image_url);
  const profile = /^\/my-mmd\/profiles\/(rec[A-Za-z0-9]{14,24})\?scope=(public|private)$/.exec(item.profile_url);
  if (!photo || !profile || photo[1] !== item.id || profile[1] !== item.id || photo[2] !== profile[2]) return null;
  return {image_url:item.image_url, profile_url:item.profile_url, scope:photo[2]};
}

export function photoButton(item,label) {
  if(!recordId.test(item?.id)||typeof item.name!=='string')return '';
  const urls=hasLiveUrls(item)?memberFlushItemUrls(item):null;
  if(hasLiveUrls(item) && !urls)return '';
  const src=urls?escape(urls.image_url):'/my-mmd/home?view=discovery&amp;new_model_photo='+item.id+'&amp;variant=thumbnail';
  return '<button type="button" class="thumbnail" data-curated-flush-photo="'+item.id+
    '"'+(urls?' data-curated-flush-url="'+escape(urls.image_url)+'"':'')+' aria-haspopup="dialog" aria-label="'+escape(label+' · '+item.name)+'">'+
    '<img alt="" draggable="false" src="'+src+'">'+
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg></button>';
}
export function renderCuratedFlushGrid(items,lang,openLabel,profileLabel) {
  const language=['th','en','zh'].includes(lang)?lang:'th';
  const tiles=items.filter(item=>recordId.test(item?.id) && typeof item.name==='string' && item.name.trim() &&
    (!hasLiveUrls(item) || memberFlushItemUrls(item)))
    .slice(0,9).map(item=>{
      const urls=hasLiveUrls(item)?memberFlushItemUrls(item):null;
      const href=urls?escape(urls.profile_url)+'&amp;lang='+language:'/my-mmd/?model_profile='+item.id+'&amp;lang='+language;
      return '<li>'+photoButton(item,openLabel)+
      '<a data-profile href="'+href+'"><small>MODEL ID</small><strong data-model-id dir="auto">'+
      escape(item.name)+'</strong><span>'+escape(profileLabel)+'&nbsp; →</span></a></li>';
    }).join('');
  return tiles ? '<ul class="curated-flush-grid">'+tiles+'</ul>' : '';
}

// The full-resolution image exists only inside the modal top layer. No logo, brand chrome
// or navigation controls from the underlying page are copied into this viewer.
export function curatedFlushGalleryScript() {
  const dialog=document.querySelector('[data-curated-flush-dialog]');
  if(!dialog)return;
  const status=dialog.querySelector('[role="status"]');
  const close=dialog.querySelector('button');
  let active;
  function dismiss(){
    if(!active)return;
    const {controller,url,button}=active;
    active=null;
    controller.abort();
    dialog.querySelector('img')?.remove();
    if(url)URL.revokeObjectURL(url);
    status.textContent='';
    dialog.close();
    window.removeEventListener('popstate',dismiss);
    button.focus({preventScroll:true});
  }
  function back(){
    if(!active)return;
    const ours=history.state?.flushViewer===true;
    dismiss();
    if(ours)history.back();
  }
  dialog.addEventListener('click',back);
  dialog.addEventListener('cancel',e=>{e.preventDefault();back()});
  window.addEventListener('pagehide',dismiss);
  window.addEventListener('pageshow',()=>{
    if(!active && history.state?.flushViewer)history.replaceState(null,'');
  });
  for(const button of document.querySelectorAll('[data-curated-flush-photo]')){
    button.addEventListener('click',async()=>{
      if(active || dialog.open)return;
      const open={button,controller:new AbortController()};
      active=open;
      status.textContent=status.dataset.loading;
      history.pushState({flushViewer:true},'');
      window.addEventListener('popstate',dismiss,{once:true});
      dialog.showModal();
      close.focus({preventScroll:true});
      try{
        const id=button.dataset.curatedFlushPhoto;
        if(!/^rec[A-Za-z0-9]{14,24}$/.test(id||''))throw Error();
        const supplied=button.getAttribute('data-curated-flush-url');
        let url;
        if(supplied!==null){
          const match=/^\/member\/api\/liff\/flush-profiles\/(rec[A-Za-z0-9]{14,24})\/photo\?scope=(public|private)$/.exec(supplied);
          if(!match || match[1]!==id)throw Error();
          url=new URL(supplied,location.origin);
          if(url.origin!==location.origin)throw Error();
        }else{
          url=new URL('/my-mmd/home',location.origin);
          url.searchParams.set('view','discovery');
          url.searchParams.set('new_model_photo',id);
        }
        const response=await fetch(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:open.controller.signal});
        if(!response.ok || !['image/jpeg','image/png','image/webp'].includes((response.headers.get('content-type')||'').split(';')[0].trim().toLowerCase()))throw Error();
        const blob=await response.blob();
        if(active!==open || !dialog.open)return;
        open.url=URL.createObjectURL(blob);
        const img=new Image();
        img.alt=button.getAttribute('aria-label');
        img.draggable=false;
        img.src=open.url;
        await img.decode();
        if(active!==open || !dialog.open)return;
        status.textContent='';
        dialog.prepend(img);
        button.classList.add('is-viewed');
      }catch{
        if(active===open)status.textContent=status.dataset.unavailable;
      }
    });
  }
}

export const words={
 th:['นายแบบใหม่','แตะรูปเพื่อดูเต็มจอ หรือแตะชื่อเพื่อดูโปรไฟล์','ยังไม่มีรายการที่แสดงได้','ดูโปรไฟล์','กลับไปที่นายแบบใหม่','ปิดรูป','กำลังเปิดรูป…','ไม่สามารถเปิดรูปนี้ได้','โปรไฟล์','พรีวิวลูกค้า · ข้อมูลจำลอง','ดูรูปเต็มจอ','แตะรูปเพื่อดูเต็มจอ','รูปหลัก'],
 en:['New models','Tap a photo for full screen or a name for the profile.','No models to show','View profile','Back to new models','Close photo','Opening photo…','Photo unavailable','Profile','Member preview · Mock data','View full screen','Tap the photo for full screen','Main photo'],
 zh:['新模特','轻触图片全屏查看，轻触名字查看资料。','暂无可见模特','查看资料','返回新模特','关闭图片','加载中…','照片不可用','模特资料','会员预览 · 模拟数据','全屏查看','轻触图片全屏查看','主图']
};
export const style=`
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
