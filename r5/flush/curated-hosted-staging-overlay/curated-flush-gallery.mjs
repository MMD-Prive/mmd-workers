import {resolveSelection,memberFor} from '../selection.mjs';
import {CURATED_FLUSH_CATEGORIES} from './flush-main-photo-approved.mjs';
import {isPublicFlushModel,listFlushReleaseIds,loadFlushMainPhoto,serveFlushMainPhoto} from './flush-main-photo-release.mjs';
import {mediaRequest} from './private-media.mjs';

const recordId = /^rec[A-Za-z0-9]{14,24}$/;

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

export {photoButton,renderCuratedFlushGrid,curatedFlushGalleryScript} from '../../../shared/member-flush-gallery.mjs';
