// All sessions, members, objects and approvals are synthetic. An optional
// local SQLite registry shares approval, release and selection across handles.
import {commitSelection,exactAssetLinks,projectSelection,selectionAssetPin} from './main-asset.mjs';
import {makeProfiles} from '../vfinal/bridge.mjs';
import {examples} from '../vfinal/examples.mjs';
import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fixture} from '../fixture.mjs';
import {makePreview,path} from '../profile/mock.mjs';
import {matches,photoSnapshot,readCheckedPhoto,samePhoto} from './selection.mjs';
import {applyPreview,customerGroup} from '../profile/policy.mjs';
import {privateFlushQaTier} from './private-flush-staging/private-flush-qa-tier.mjs';
import {isApprovedFlushModel,releaseApprovedFlushMainPhoto,loadFlushMainPhoto,readFlushRelease} from './curated-hosted-staging-overlay/flush-main-photo-release.mjs';
import {listCuratedFlush,curatedProfile,readCuratedFlushPhoto} from './curated-hosted-staging-overlay/curated-flush-gallery.mjs';
import {listPrivateFlush,privateProfile,readPrivateFlushPhoto} from './private-flush-staging/private-flush-gallery.mjs';
const files=new Map();
const local=name=>readFileSync(new URL(name,import.meta.url));
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function portrait(side,role) {
  const key=side+'-'+role;
  if(!files.has(key)){
    const bytes=local('../worker/assets/tart-'+role+'-'+side+'-r5.png');
    files.set(key,{bytes,sha256:digest(bytes)});
  }
  return files.get(key);
}
const releasePrefix='new-model-production/v1/main-photo-releases/';
const sourcePrefix='new-model-production/v1/';
const demoPolicy=()=>JSON.stringify({schema_version:'model_customer_discovery_v1',require_verified_customer:true,blocked_member_refs:[]});
const sourceData={};
for(const dir of ['curated-phase1-fixture','private-flush-staging']){
  sourceData[dir]={tables:JSON.parse(local(dir+'/registry.json')),objects:JSON.parse(local(dir+'/objects.json'))};
}
export function sampleViewer(side,tier='premium',earnedTotal=50) {
  const oldTier={member:'standard',premium:'premium',vip:'vip_black_card',blackcard:'vip_black_card'}[tier];
  return {side,verifiedMember:true,active:true,memberRef:'a'.repeat(64),tier,tiers:[oldTier],earnedTotal,
    completedServices:1,hiddenModels:[],exclusive:tier==='blackcard',eligibleModels:[],
    capability:side==='sigil'?'private_premium':'curated',contactRefs:{email:[],phone:[]}};
}

export async function lab(side='public',{modelTier='premium',approveAccount=true,ownerPhoto='dash',selectionStore}={}) {
  if(!['public','sigil'].includes(side))throw Error('invalid mock side');
  if(!['dash','opening','ask'].includes(ownerPhoto))throw Error('unknown mock photo');
  const priv=side==='sigil';
  const {objects,tables}=structuredClone(sourceData[priv?'private-flush-staging':'curated-phase1-fixture']);
  const rows=new Map(objects.map(r=>[r.key,r]));
  const slots=new Map(),profiles=new Map(),catalogue=new Map(),members=new Map();
  // Do not preload the release objects. Exercise the Owner release code for every model.
  for(const {key,text} of objects.filter(row=>row.key.startsWith(releasePrefix))){
    const r=JSON.parse(text);
    slots.set(r.tier,r);
    rows.delete(key);
  }
  const current=slots.get(priv?'premium':'travel'),id=current.model_id;
  const record=tables.Models[id];
  const scope=modelId=>side+':'+modelId;
  const stateFor=modelId=>selectionStore.read(scope(modelId));
  const digestJson=value=>digest(JSON.stringify(value));
  function releaseRow(modelId){
    return selectionStore?stateFor(modelId).release:rows.get(releasePrefix+modelId);
  }
  const mockRead=(key,body)=>{
    const row=selectionStore&&key.startsWith(releasePrefix)?releaseRow(key.slice(releasePrefix.length)):rows.get(key);
    if(!row)return null;
    const bytes=row.bytes||Buffer.from(row.text);
    const result={key,etag:row.etag,size:bytes.length,customMetadata:row.customMetadata,
      httpMetadata:row.httpMetadata,json:async()=>JSON.parse(row.text)};
    if(body && row.bytes)result.body=new Response(bytes).body;
    return result;
  };
  const bucket={
    get:key=>mockRead(key,true),head:key=>mockRead(key,false),
    list({prefix}){
      const available=[...rows.values()];
      if(selectionStore)for(const modelId of catalogue.keys()){
        const row=releaseRow(modelId);
        if(row)available.push(row);
      }
      return {objects:available.filter(r=>r.key.startsWith(prefix)).map(({key,customMetadata})=>({key,customMetadata}))};
    },
    put(key,text,opts,expectedApproval) {
      if(!key.startsWith(releasePrefix))throw Error('unexpected write');
      const modelId=key.slice(releasePrefix.length);
      const old=releaseRow(modelId);
      if(old?opts.onlyIf.etagMatches!==old.etag:opts.onlyIf.etagDoesNotMatch!=='*')return null;
      const row={key,text,etag:digest(text),customMetadata:opts.customMetadata,httpMetadata:opts.httpMetadata};
      if(selectionStore){
        const item=catalogue.get(modelId),state=stateFor(modelId);
        const receipt=JSON.parse(text);
        const saved=selectionStore.replace(scope(modelId),state.version,current=>{
          if(current.release?.etag!==old?.etag ||
             !approvedOrigin(item,current) || current.approval.generation!==expectedApproval ||
             !releaseMatchesSlot(receipt,item.slot) ||
             (old && JSON.parse(old.text).first_visible_at!==receipt.first_visible_at))return null;
          return {...current,release:row,releaseApproval:current.approval.generation};
        });
        return saved?.release??null;
      }
      rows.set(key,row);
      return row;
    }
  };
  const registry={fetch:async request=>{
    if(request.method!=='GET')throw Error('read-only registry');
    const url=new URL(request.url);
    const [,,,table,key]=decodeURIComponent(url.pathname).split('/');
    if(selectionStore&&table==='tblrpQXhHnbTU9RhW'){
      const item=[...catalogue.values()].find(({slot})=>slot.asset_record_id===key);
      if(item)syncApproval(item,stateFor(item.slot.model_id));
    }
    if(table==='Models'&&!key){
      const keys=new Set((url.searchParams.get('filterByFormula')||'').match(/rec[A-Za-z0-9]{14,24}/g)||[]);
      return Response.json({records:Object.values(tables.Models).filter(row=>keys.has(row.id))});
    }
    return tables[table]?.[key]? Response.json(tables[table][key]):new Response(null,{status:404});
  }};
  // Synchronous final snapshot in this in-memory harness only. The live store
  // must supply its own version/transaction guarantees.
  function stillCurrent(photo,observed){
    const item=catalogue.get(photo.modelId);
    const current=rows.get(photo.object.key);
    const proof=releaseRow(photo.modelId);
    if(!item || !current?.bytes || !proof || item.asset.review_status!=='approved' ||
       JSON.stringify(item.model)!==JSON.stringify(observed))return false;
    const published=JSON.parse(proof.text);
    return published.model_id===photo.modelId && published.first_visible_at===photo.firstVisibleAt &&
      published.asset_record_id===item.slot.asset_record_id && published.run_id===item.slot.run_id &&
      published.tier===item.slot.tier && matches(mockRead(photo.object.key,false),photo) &&
      digest(current.bytes)===photo.object.sha256 &&
      (!selectionStore||durablePhotoMatches(item,photo,stateFor(photo.modelId)));
  }
  const env={QA_CURATED_FLUSH_MEDIA:bucket,QA_CURATED_FLUSH_REGISTRY:registry,
    R5_LOCAL_REGISTRY:profiles,R5_LOCAL_CURRENT:stillCurrent};
  const source={PRIVATE_MODEL_MEDIA:bucket,AIRTABLE_HTTP:registry,AIRTABLE_BASE_ID:'curated-flush-qa',AIRTABLE_API_KEY:'fixture'};
  // Substitute only the synthetic picture and matching mock receipts in memory.
  // The actual approval join, folder, model, version and bytes checks still run.
  for (const slot of slots.values()){
    const model=tables.Models[slot.model_id];
    const asset=tables.tblrpQXhHnbTU9RhW[slot.asset_record_id].fields;
    const stored=rows.get(asset.private_original_key);
    const picture=portrait(side,slot===current?ownerPhoto:'ask');
    stored.bytes=picture.bytes;stored.customMetadata.sha256=picture.sha256;
    asset.file_size_bytes=picture.bytes.length;
    const reviewId=asset['MMD — Model Review Requests'][0];
    const review=tables['MMD — Model Review Requests'][reviewId].fields;
    const payload=JSON.parse(review.payload_json);
    const receipt=rows.get(sourcePrefix+'receipts/'+payload.intake_id+'.json');
    receipt.text=JSON.stringify({...JSON.parse(receipt.text),sha256:picture.sha256});
    review.payload_json=JSON.stringify({...payload,sha256:picture.sha256});
    const tier=slot===current?modelTier:'standard';
    model.fields.model_tier=tier;
    model.fields.customer_discovery_policy_json=demoPolicy();
    if(selectionStore){
      const row=rows.get(sourcePrefix+'runs/'+slot.run_id+'.json');
      const run=JSON.parse(row.text),folderId=model.fields.drive_folder_id;
      model.fields.folder_name=examples.get(slot.model_id).folder;
      run.main_photo_folder_names[folderId]=model.fields.folder_name;
      row.text=JSON.stringify(run);
    }
    catalogue.set(slot.model_id,{asset,model,slot,picture});
    asset.review_status='pending_review';
  }
  function bind(slot,entry){
    const {asset,picture}=catalogue.get(slot.model_id);
    const approvals=new Map(),assets=[];
    for(const p of entry.media){
      const file=p.media_id===entry.main?picture:portrait(side,p.role);
      const key=p.media_id===entry.main?asset.private_original_key:'mock-approved/'+slot.model_id+'/'+p.media_id;
      const object={key,sha256:file.sha256,size:file.bytes.length,contentType:'image/png'};
      if(p.media_id!==entry.main)rows.set(key,{key,bytes:file.bytes,httpMetadata:{contentType:object.contentType},
        customMetadata:{sha256:file.sha256,model_record_id:slot.model_id,media_id:p.media_id}});
      const original=p.media_id===entry.main;
      const rowId=original?slot.asset_record_id:'recM'+String(assets.length).padStart(13,'0');
      const requestId=original?asset['MMD — Model Review Requests'][0]:'recR'+String(assets.length).padStart(13,'0');
      const fields=original?asset:{
        Model:[slot.model_id],media_id:p.media_id,asset_role:'gallery_candidate',review_status:'approved',
        media_type:priv?'private_gallery':p.media_type,media_visibility:priv?'private_candidate':'public_candidate',
        private_safe:priv,public_safe:!priv,private_original_key:key,file_type:object.contentType,
        file_size_bytes:object.size,'MMD — Model Review Requests':[requestId]};
      if(original)fields.asset_role='profile_main';
      assets.push({id:rowId,fields});
      approvals.set(p.media_id,{rowId,requestId,object,role:p.role,mediaId:p.media_id,modelId:slot.model_id,side,
        customerApproved:true,sha256:file.sha256});
    }
    const model=tables.Models[slot.model_id];
    if(selectionStore)model.fields['MMD — Model Media Assets']=assets.map(row=>row.id);
    profiles.set(slot.model_id,{entry,record:model,recordId:slot.model_id,modelId:entry.id,original:entry.main,
       originMedia:asset.media_id,originHash:picture.sha256,assets,approvals});
  }
  for(const slot of slots.values())if(slot!==current){
    const p=makePreview({model:'second',account:'mock-second',side},'standard');
    p.entry.media=p.entry.media.filter(item=>item.role==='ask');
    p.entry.main='demo_ask';bind(slot,p.entry);
  }
  function originPin({asset,model,slot,picture}){
    const reviewId=asset['MMD — Model Review Requests']?.[0];
    const review=tables['MMD — Model Review Requests'][reviewId];
    const run=rows.get(sourcePrefix+'runs/'+slot.run_id+'.json')?.text;
    const folderName=run&&JSON.parse(run).main_photo_folder_names?.[model.fields.drive_folder_id];
    const intake=review&&JSON.parse(review.fields.payload_json).intake_id;
    const receipt=rows.get(sourcePrefix+'receipts/'+intake+'.json')?.text;
    const row=rows.get(asset.private_original_key);
    const object={key:asset.private_original_key,sha256:picture.sha256,size:asset.file_size_bytes,contentType:asset.file_type};
    const {asset_role:role,review_status:status,...fields}=asset;
    if(!isApprovedFlushModel(model) || model.id!==slot.model_id ||
       model.fields.sales_layer!==(priv?'private':'public') || (priv&&model.fields.access_folder!==slot.tier) ||
       typeof folderName!=='string'||!folderName.trim()||model.fields.folder_name!==folderName||
       !exactAssetLinks(profiles.get(model.id)) ||
       !model.fields['MMD — Model Media Assets'].includes(slot.asset_record_id) ||
       asset.Model?.length!==1||asset.Model[0]!==model.id||
       asset['MMD — Model Review Requests']?.length!==1||!review||!receipt||
       !matches(mockRead(object.key,false),{object,modelId:model.id,mediaId:asset.media_id})||
       !row?.bytes||digest(row.bytes)!==picture.sha256)return null;
    return digestJson({modelId:model.id,folderName,slot,fields,review,run,receipt,object});
  }
  function syncApproval(item,state){
    const version=state.approval?.generation??0;
    if(item.approvalVersion===version)return;
    item.approvalVersion=version;
    item.asset.review_status=state.approval?'approved':'pending_review';
  }
  function approvedOrigin(item,state){
    syncApproval(item,state);
    return item.asset.review_status==='approved' && !!state.approval && state.approval.pin===originPin(item);
  }
  function releaseMatchesSlot(receipt,slot){
    return receipt?.model_id===slot.model_id && receipt.asset_record_id===slot.asset_record_id &&
      receipt.run_id===slot.run_id && receipt.tier===slot.tier && Number.isFinite(Date.parse(receipt.first_visible_at));
  }
  function releasePin(item,state){
    if(!approvedOrigin(item,state)||!state.release||state.releaseApproval!==state.approval.generation)return null;
    const receipt=JSON.parse(state.release.text);
    if(!releaseMatchesSlot(receipt,item.slot))return null;
    return {receipt,approvalGeneration:state.approval.generation};
  }
  function selectionPin(item,state,main){
    const release=releasePin(item,state);
    if(!release||state.revoked?.includes(main))return null;
    const b=profiles.get(item.model.id),asset=selectionAssetPin(b,main);
    if(!asset || b.entry.tier!==item.model.fields.model_tier || b.entry.side!==side)return null;
    const {object}=asset.proof;
    const mediaId=asset.fields.media_id,modelId=b.recordId;
    const objectRow=rows.get(object.key);
    if(!matches(mockRead(object.key,false),{mediaId,modelId,object}) ||
       !objectRow?.bytes || digest(objectRow.bytes)!==object.sha256)return null;
    return {release,asset:digestJson(asset),folderName:item.model.fields.folder_name,tier:b.entry.tier};
  }
  function durablePhotoMatches(item,photo,state){
    const b=profiles.get(item.model.id),saved=state.selection;
    const pin=selectionPin(item,state,photo.main);
    return !!pin && photo.folderName===pin.folderName &&
      photo.firstVisibleAt===pin.release.receipt.first_visible_at &&
      (saved ? saved.main===photo.main && saved.revision===photo.revision &&
        digestJson(saved.groups)===digestJson(b.entry.groups) && digestJson(saved.pin)===digestJson(pin)
        : b.original===photo.main && photo.revision===0);
  }
  function refreshSelection(modelId=id){
    if(!selectionStore)return true;
    try{
      const item=catalogue.get(modelId),b=profiles.get(modelId);
      if(!item || !b)return false;
      const state=stateFor(modelId),saved=state.selection;
      for(const choice of state.revoked??[]){
        const proof=b.approvals.get(choice);
        if(!proof)continue;
        proof.customerApproved=false;
        const row=b.assets.find(asset=>asset.id===proof.rowId);
        if(row)row.fields.review_status='revoked';
      }
      const pin=selectionPin(item,state,saved?.main??b.original);
      if(!pin)return false;
      if(!saved)return b.entry.revision===0&&b.entry.main===b.original;
      if(digestJson(saved.pin)!==digestJson(pin))return false;
      return projectSelection(b,saved)===200;
    }catch{return false}
  }
  const owner={role:'owner',environment:'developing'};
  const isOwner=a=>a===owner && a.role==='owner' && a.environment==='developing';
  function approve(actor,slot=current){
    if(!isOwner(actor))return 403;
    if(slots.get(slot.tier)!==slot)return 409;
    const item=catalogue.get(slot.model_id);
    if(selectionStore){
      try{
        const modelId=slot.model_id,state=stateFor(modelId),pin=originPin(item);
        if(!pin)return 409;
        if(state.approval?.pin===pin && approvedOrigin(item,state))return 200;
        const saved=selectionStore.replace(scope(modelId),state.version,current=>{
          if(originPin(item)!==pin)return null;
          return {...current,approval:{pin,generation:current.version+1}};
        });
        if(!saved)return 409;
        syncApproval(item,saved);
        return 200;
      }catch{return 409}
    }
    item.asset.review_status='approved';
    return 200;
  }
  async function release(actor,slot=current){
    if(!isOwner(actor))return 403;
    if(slots.get(slot.tier)!==slot)return 409;
    const model=tables.Models[slot.model_id];
    if(!model || (priv && model.fields.access_folder!==slot.tier))return 409;
    try{
      const modelId=slot.model_id,item=catalogue.get(modelId);
      const start=selectionStore&&stateFor(modelId);
      if(selectionStore&&!approvedOrigin(item,start))return 409;
      const releaseSource=selectionStore?{...source,PRIVATE_MODEL_MEDIA:{...bucket,
        put:(key,text,opts)=>bucket.put(key,text,opts,start.approval.generation)}}:source;
      if(!await releaseApprovedFlushMainPhoto(releaseSource,{model,...slot}))return 409;
      if(!selectionStore)return 200;
      const saved=stateFor(modelId),verified=releasePin(item,saved);
      return verified?.approvalGeneration===start.approval.generation?200:409;
    }catch{return 409}
  }
  function revoke(actor,choice){
    if(!isOwner(actor))return 403;
    if(!selectionStore)return 409;
    const b=profiles.get(id),state=stateFor(id);
    if(choice!==undefined&&!b.approvals.has(choice))return 422;
    const saved=selectionStore.replace(scope(id),state.version,current=>{
      if(choice===undefined||choice===b.original)return {...current,approval:null};
      return {...current,revoked:[...new Set([...(current.revoked??[]),choice])]};
    });
    if(!saved)return 409;
    syncApproval(catalogue.get(id),saved);
    return 200;
  }
  const readOrigin=async()=>{
    const state=selectionStore&&stateFor(id);
    const item=catalogue.get(id),pin=selectionStore&&releasePin(item,state);
    if(selectionStore&&!pin)return null;
    const origin=await loadFlushMainPhoto(source,record,current.tier,{kind:'my_model',modelId:id});
    if(selectionStore&&(origin?.folderName!==record.fields.folder_name ||
       digestJson(pin)!==digestJson(releasePin(item,stateFor(id)))))return null;
    return origin;
  };
  const f=await fixture(side,{approve:approveAccount,approvedRecordId:id,previewFactory:ctx=>{
    const editor=makePreview(ctx,modelTier,{
      async save(form,session){
        if(selectionStore&&!refreshSelection())return 409;
        const state=selectionStore&&stateFor(id),b=profiles.get(id);
        const candidate={...editor.entry};
        const status=applyPreview(candidate,form);
        if(status!==200)return status;
        try{
          const item=catalogue.get(id);
          const pin=selectionStore&&selectionPin(item,state,candidate.main);
          if(selectionStore&&!pin)return 422;
          const initial=await readOrigin();
          if(!initial)return 409;
          const proposed=photoSnapshot(b,initial,record,candidate.main);
          if(!proposed || !await readCheckedPhoto(bucket,proposed))return 422;
          const latest=await readOrigin();
          if(!latest || profiles.get(id)!==b || b.entry!==editor.entry ||
             f.identity.modelRecordId!==id || session.modelId!==b.modelId ||
             session.accountRef!==ctx.account || b.entry.revision!==candidate.revision-1)return 409;
          if(!samePhoto(proposed,photoSnapshot(b,latest,record,candidate.main)))return 422;
          if(!selectionStore)return stillCurrent(proposed,record)?commitSelection(b,candidate):422;
          const saved=selectionStore.replace(scope(id),state.version,current=>{
            const previous=photoSnapshot(b,latest,record);
            if(!validSession(session) || b.entry.revision!==candidate.revision-1 ||
               !previous || !durablePhotoMatches(item,previous,current) ||
               digestJson(selectionPin(item,current,candidate.main))!==digestJson(pin))return null;
            return {...current,selection:{main:candidate.main,groups:candidate.groups,revision:candidate.revision,pin}};
          });
          return saved&&refreshSelection()?200:409;
        }catch{return 422}
      },
      async preview(){
        const revision=editor.entry.revision;
        const viewer=members.get('reader');
        const response=await image('reader');
        await response.body?.cancel();
        if(response.status!==200 || editor.entry.revision!==revision || members.get('reader')!==viewer)return {};
        return {card:{photo:editor.entry.main},group:customerGroup(viewer)};
      }
    });
    // A new model starts with the Owner-approved Flush selection.
    editor.entry.main='demo_'+ownerPhoto;
    if(modelTier!=='standard')editor.entry.groups=['premium'];
    bind(current,editor.entry);
    const base=editor.handle;
    function validSession(session){
      const b=profiles.get(id);
      return b?.entry===editor.entry && b.modelId===session.modelId && session.accountRef===ctx.account &&
        f.identity.accountRef===ctx.account && f.identity.modelId===session.modelId &&
        f.identity.modelRecordId===id && f.identity.environment==='developing' &&
        b.entry.tier===record.fields.model_tier && b.entry.active===true;
    }
    editor.handle=async(req,session)=>{
      if(!validSession(session))return new Response(null,{status:403});
      if(req.method==='POST')return base(req,session);
      if(selectionStore&&!refreshSelection())return new Response(null,{status:409});
      const origin=await readOrigin().catch(()=>null);
      if(!origin||!validSession(session))return new Response(null,{status:409});
      const response=await base(req,session,origin.folderName);
      if(selectionStore&&(!validSession(session)||!refreshSelection()))return new Response(null,{status:409});
      return response;
    };
    return editor;
  }});
  function addMember(key,viewer){
    const eligibleModels=Array.isArray(viewer?.eligibleModels)?[...viewer.eligibleModels]:[];
    members.set(key,{...viewer,eligibleModels});
    return members.get(key);
  }
  const member=addMember('reader',{...sampleViewer(side),clientId:'client-'+side,eligibleModels:Object.keys(tables.Models)});
  function access(key){
    const v=members.get(key);
    if(!v || v.active!==true || v.verifiedMember!==true || v.side!==side)return {status:403};
    const capability=priv?privateFlushQaTier({home:'Private',client:key,tiers:{[key]:v.capability}}):v.capability;
    if(!capability || (!priv && capability!=='curated'))return {status:403};
    return {status:200,privateMember:priv,side,capability,viewer:v,refresh:()=>access(key)};
  }
  async function list(key='reader'){
    if(selectionStore)for(const modelId of profiles.keys())refreshSelection(modelId);
    try {return await (priv?listPrivateFlush(env,access(key)):listCuratedFlush(env,access(key)));}
    catch{return []}
  }
  async function profile(key='reader',target=id){
    if(selectionStore&&!refreshSelection(target))return null;
    try{return await (priv?privateProfile(env,access(key),target):curatedProfile(env,access(key),target))}
    catch{return null}
  }
  function image(key='reader',target=id,variant='full'){
    if(selectionStore)refreshSelection(target);
    return priv?readPrivateFlushPhoto(env,access(key),target,variant):readCuratedFlushPhoto(env,target,access(key),variant);
  }
  function save(main,groups,revision=f.preview.entry.revision){
    const form=new URLSearchParams({main,revision:String(revision)});
    for(const group of groups)form.append('group',group);
    return f.call(path,{method:'POST',body:form.toString(),headers:{'Content-Type':'application/x-www-form-urlencoded'}});
  }
  const book=makeProfiles({side,id,profiles,members,profile,env});
  if(selectionStore)for(const modelId of profiles.keys())refreshSelection(modelId);
  return {book,side,id,current,record,asset:catalogue.get(id).asset,entry:f.preview.entry,f,member,owner,
    approve,release,revoke,refreshSelection,addMember,list,profile,image,save,slots,env,profiles,rows,readOrigin,
    receipt:()=>readFlushRelease(source,id)};
}
