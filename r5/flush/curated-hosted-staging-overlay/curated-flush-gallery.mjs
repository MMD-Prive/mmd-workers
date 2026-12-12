import {resolveSelection,memberFor} from '../selection.mjs';
import {CURATED_FLUSH_CATEGORIES} from './flush-main-photo-approved.mjs';
import {isPublicFlushModel,listFlushReleaseIds,loadFlushMainPhoto,serveFlushMainPhoto} from './flush-main-photo-release.mjs';
import {mediaRequest} from './private-media.mjs';

const recordId = /^rec[A-Za-z0-9]{14,24}$/;
const escape = value => value.replace(/[<>&"']/g, char => '&#' + char.charCodeAt(0) + ';');

function registryEnv(env) {
  const bucket = env.QA_CURATED_FLUSH_MEDIA;
  const http = env.QA_CURATED_FLUSH_REGISTRY;
  if (!bucket?.list || !bucket.get || !bucket.head || !http?.fetch) return null;
  return {PRIVATE_MODEL_MEDIA:bucket,AIRTABLE_HTTP:http,AIRTABLE_BASE_ID:'curated-flush-qa',AIRTABLE_API_KEY:'fixture'};
}

async function approvedPhoto(env,source,model,access) {
  if (!isPublicFlushModel(model) || model.fields.sales_layer!=='public')return null;
  return resolveSelection(env,access,model,'public',()=>loadFlushMainPhoto(source,model,'',{
    kind:'curated_discovery',visibilityEnforced:true,allowedFolders:CURATED_FLUSH_CATEGORIES,eligibleModelIds:[model.id]
  }));
}

export async function listCuratedFlush(env,access) {
  const source = registryEnv(env);
  if (!source || !memberFor(access,'public')) return [];
  const ids = [...new Set(await listFlushReleaseIds(source,CURATED_FLUSH_CATEGORIES))];
  const visible = [];
  for (let offset = 0; offset < ids.length && visible.length < 9; offset += 20) {
    const batch = ids.slice(offset,offset+20);
    const formula = 'OR(' + batch.map(id=>'RECORD_ID()="' + id + '"').join(',') + ')';
    const query = new URLSearchParams({filterByFormula:formula,maxRecords:'20'});
    const {records,offset:next} = await mediaRequest(source,'Models','?' + query);
    if (!Array.isArray(records) || next) throw Error('curated_flush_registry_incomplete');
    const byId = new Map(records.map(record=>[record.id,record]));
    if (byId.size!==records.length) return [];
    for (const id of batch) {
      const photo = await approvedPhoto(env,source,byId.get(id),access);
      if (photo) visible.push({id,name:photo.folderName});
      if (visible.length === 9) break;
    }
  }
  return visible;
}

async function resolveOne(env,access,id) {
  const source=registryEnv(env);
  if(!source || !memberFor(access,'public') || !recordId.test(id||''))return null;
  const model=await mediaRequest(source,'Models','/'+id);
  return model?.id===id ? approvedPhoto(env,source,model,access) : null;
}
export async function curatedProfile(env,access,id) {
  const photo=await resolveOne(env,access,id);
  return photo ? {id,name:photo.folderName}:null;
}
export async function readCuratedFlushPhoto(env,id,access,variant) {
  try { return await serveFlushMainPhoto(registryEnv(env),await resolveOne(env,access,id),
    ()=>resolveOne(env,access.refresh(),id),variant); }
  catch {return serveFlushMainPhoto({},null)}
}

export function photoButton(item,label) {
  if(!recordId.test(item.id)||typeof item.name!=='string')return '';
  return '<button type="button" class="thumbnail" data-curated-flush-photo="'+item.id+
    '" aria-haspopup="dialog" aria-label="'+escape(label+' · '+item.name)+'">'+
    '<img alt="" draggable="false" src="/my-mmd/home?view=discovery&amp;new_model_photo='+item.id+'&amp;variant=thumbnail">'+
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4H4v5m11-5h5v5M4 15v5h5m11-5v5h-5"/></svg></button>';
}
export function renderCuratedFlushGrid(items,lang,openLabel,profileLabel) {
  const tiles=items.filter(item=>recordId.test(item.id) && typeof item.name==='string' && item.name.trim())
    .slice(0,9).map(item=>'<li>'+photoButton(item,openLabel)+
      '<a data-profile href="/my-mmd/?model_profile='+item.id+'&amp;lang='+lang+'"><small>MODEL ID</small><strong data-model-id dir="auto">'+
      escape(item.name)+'</strong><span>'+escape(profileLabel)+'&nbsp; →</span></a></li>').join('');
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
        const url=new URL('/my-mmd/home',location.origin);
        url.searchParams.set('view','discovery');
        url.searchParams.set('new_model_photo',button.dataset.curatedFlushPhoto);
        const response=await fetch(url,{credentials:'same-origin',redirect:'error',cache:'no-store',signal:open.controller.signal});
        if(!response.ok || response.headers.get('content-type')!=='image/png')throw Error();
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
