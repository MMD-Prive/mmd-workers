import {presentation, recordsPrefix, candidateSource, decisionKey, checkedPreview, matchesDecision} from '../../shared/shortlist-publication.mjs';

const headers={'cache-control':'private, no-store','x-content-type-options':'nosniff','cross-origin-resource-policy':'same-origin'};
const reply=(body,status=200)=>Response.json(body,{status,headers});
const fail=(status=409)=>reply({ok:false},status);

// Resolve only an identity already verified by Job Board. No name or client ID fallback.
async function registryMatch(source, readModel) {
  if (!source.model) return false;
  try {
    const record=await readModel(source.model);
    return record?.id===source.model && ['active','approved','live','available'].includes(
      String(record.fields?.status||'').trim().toLowerCase());
  } catch { return false; }
}

export async function shortlistReview(request,env,readModel) {
  const bucket=env.PRIVATE_MODEL_MEDIA, decisions=env.JOB_BOARD_COMPCARDS;
  if (!bucket?.list || !env.JOB_BOARD_COMPCARDS?.get) return fail(503);
  const params=new URL(request.url).searchParams;
  if(request.method==='GET' && !params.has('photo')){
    const items=[];
    const page=await bucket.list({prefix:recordsPrefix,limit:5,cursor:params.get('cursor')||undefined});
    for(const {key} of page.objects){
      const id=key.slice(recordsPrefix.length,-5);
      if(key!==recordsPrefix+id+'.json') continue;
      const item=await presentation(bucket,id);
      if(!item) continue;
      for(const m of item.models){
        const source=await candidateSource(env,item,m.id);
        if(!source) continue;
        const saved=await (await decisions.get(decisionKey(id,m.id)))?.json();
        const verified=await registryMatch(source,readModel);
        items.push({presentation:id,revision:item.revision,candidate:m.id,name:source.name,
          fingerprint:source.fingerprint,linked:!!source.model,verified,photos:source.photos.map(p=>p.id),version:saved?.version||'',
          category:saved?.category,photo:saved?.photo,state:verified&&matchesDecision(saved,item,source)?'approved':
            saved?.state==='withdrawn'?'withdrawn':saved?'pending':'new'});
      }
    }
    return reply({ok:true,items,next:page.truncated?page.cursor:null});
  }
  const body=request.method==='GET'?Object.fromEntries(params):await request.json().catch(()=>null);
  if(!body || ![body.presentation,body.candidate].every(v=>typeof v==='string'&&/^[a-f0-9]{32}$/.test(v)))return fail(400);
  const {presentation:id,candidate}=body;
  const key=decisionKey(id,candidate);
  const previous=await decisions.get(key);
  const saved=await previous?.json();
  const item=await presentation(bucket,id);
  const source=await candidateSource(env,item,candidate);
  if(!source) return fail(404);
  const photo=source.photos.find(p=>p.id===body.photo);
  if(request.method==='GET'){
    const bytes=photo && await checkedPreview(bucket,id,photo);
    return bytes?new Response(bytes,{headers:{...headers,'content-type':'image/webp'}}):fail(404);
  }
  if(body.revision!==item.revision || body.version!==(saved?.version||'')) return fail();
  const decision={presentation:id,candidate,revision:item.revision,by:'per',at:new Date().toISOString(),version:crypto.randomUUID()};
  if(body.action==='withdraw' && previous) decision.state='withdrawn';
  else {
    const verified=await registryMatch(source,readModel);
    if(source.model && !verified) return fail();
    if(body.action!=='approve' || !['travel','extreme'].includes(body.category) ||
       typeof body.permission!=='string' || !body.permission.trim() || body.permission.length>160 ||
       body.fingerprint!==source.fingerprint || body.verified!==verified || !photo || !await checkedPreview(bucket,id,photo)) return fail();
    Object.assign(decision,{state:source.model?'approved':'pending',model:source.model,
      fingerprint:source.fingerprint,audience:'mmd_members',category:body.category,permission:body.permission.trim(),
      photo:photo.id,sourceHash:photo.sourceHash,previewHash:photo.preview.sha256});
  }
  const written=await decisions.put(key,JSON.stringify(decision),{
    onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:'*'},
    httpMetadata:{contentType:'application/json',cacheControl:'private, no-store'}});
  if(!written || (await (await decisions.get(key))?.json())?.version!==decision.version) return fail();
  return reply({ok:true,version:decision.version,state:decision.state});
}
