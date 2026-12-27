import {resolveSelection,memberFor} from '../selection.mjs';
import {listFlushReleaseIds,readFlushRelease,loadFlushMainPhoto,serveFlushMainPhoto} from '../curated-hosted-staging-overlay/flush-main-photo-release.mjs';
import {mediaRequest} from '../curated-hosted-staging-overlay/private-media.mjs';

const recordId = /^rec[A-Za-z0-9]{14,24}$/;
const foldersByCapability = new Map([
  ['private_standard',['standard']],
  ['private_premium',['standard','premium']]
]);

function context(env,access) {
  const bucket=env.QA_CURATED_FLUSH_MEDIA;
  const registry=env.QA_CURATED_FLUSH_REGISTRY;
  const folders=foldersByCapability.get(access?.capability);
  if(!memberFor(access,'sigil') || !folders ||
     !bucket?.list || !bucket.get || !bucket.head || !registry?.fetch) return null;
  return {env,access,folders,source:{PRIVATE_MODEL_MEDIA:bucket,AIRTABLE_HTTP:registry,AIRTABLE_BASE_ID:'curated-flush-qa',AIRTABLE_API_KEY:'fixture'}};
}

async function approvedPhoto({source,folders,env,access},id) {
  const release=await readFlushRelease(source,id);
  if(!release || !folders.includes(release.tier)) return null;
  const model=await mediaRequest(source,'Models','/'+id);
  const fields=model?.fields;
  if(model?.id!==id || fields?.sales_layer!=='private' || fields.access_folder!==release.tier)return null;
  return resolveSelection(env,access,model,'sigil',()=>loadFlushMainPhoto(source,model,release.tier,{
    kind:'booking',visibilityEnforced:true,allowedFolders:folders,eligibleModelIds:[id]
  }));
}
export async function privateProfile(env,access,id) {
  const ctx=context(env,access);
  if(!ctx || !recordId.test(id||''))return null;
  const photo=await approvedPhoto(ctx,id);
  return photo ? {id,name:photo.folderName}:null;
}

export async function listPrivateFlush(env,access) {
  const ctx=context(env,access);
  if(!ctx) return [];
  const cards=[];
  for(const id of new Set(await listFlushReleaseIds(ctx.source,ctx.folders))) {
    const photo=await approvedPhoto(ctx,id);
    if(photo) cards.push({id,name:photo.folderName});
    if(cards.length===9) break;
  }
  return cards;
}

export async function readPrivateFlushPhoto(env,access,id,variant) {
  const ctx=context(env,access);
  if(!ctx || !recordId.test(id||'')) return serveFlushMainPhoto({},null);
  try { return await serveFlushMainPhoto(ctx.source,await approvedPhoto(ctx,id),()=>{
    const fresh=context(env,access.refresh());
    return fresh && approvedPhoto(fresh,id);
  },variant); }
  catch { return serveFlushMainPhoto({},null); }
}
