import {chosenRow} from './main-asset.mjs';
// Neither membership nor model eligibility comes from the browser.
// v1 is a restriction on top of the release, never a fallback for the r5 gate.
import {customerDiscoveryAllowed} from './sigil-booking-worker/src/customer-discovery-policy.js';
import {customerCard,photosFor} from '../profile/policy.mjs';

const ref=/^[a-f0-9]{64}$/;
export function memberFor(access,side) {
  const v=access?.viewer;
  if(access?.status!==200 || access.side!==side || access.privateMember!==(side==='sigil') ||
     v?.verifiedMember!==true || v.active!==true || !ref.test(v.memberRef||'') ||
     !Array.isArray(v.tiers) || v.tiers.length===0 || !v.tiers.every(t=>typeof t==='string' && t) ||
     ![v.hiddenModels,v.eligibleModels].every(a=>Array.isArray(a) && Array.from(a).every(id=>typeof id==='string' && /^rec[A-Za-z0-9]{14,24}$/.test(id)))) return null;
  return v;
}

function legacyAllows(fields,v) {
  const raw=fields.customer_discovery_policy_json;
  if(raw!=null && raw!=='') {
    // An unknown policy must not silently drop a restriction.
    if(typeof raw!=='string'||raw.length>64000)return false;
    const allowed=['schema_version','require_verified_customer','blocked_member_refs','customer_tiers','minimum_earned_points','blocked_contacts'];
    try {
      if(!Object.keys(JSON.parse(raw)).every(k=>allowed.includes(k)))return false;
    } catch {return false}
  }
  return customerDiscoveryAllowed(fields,{memberRef:v.memberRef,tiers:v.tiers,earnedPoints:v.earnedTotal,contactRefs:v.contactRefs});
}

// The model and the approved photo must refer to the same release. There is
// no fallback to another photo when the chosen replacement has been withdrawn.
export function selectedObject(binding,releasePhoto,record,main=binding?.entry?.main) {
  const entry={...binding?.entry,main};
  if(!releasePhoto || !entry || !chosenRow(binding,entry.main) || entry.active!==true || entry.id!==binding.modelId ||
     binding.recordId!==record?.id || entry.tier!==record.fields.model_tier ||
     record.fields.sales_layer!==(entry.side==='public'?'public':'private') ||
     releasePhoto.mediaId!==binding.originMedia || binding.originHash!==releasePhoto.object?.sha256) return null;
  const photo=photosFor(entry).find(p=>p.media_id===entry.main);
  const proof=photo && binding.approvals.get(photo.media_id);
  if(!proof || proof.modelId!==record.id || proof.mediaId!==photo.media_id ||
     proof.side!==entry.side || proof.role!==photo.role || proof.customerApproved!==true ||
     !proof.object || proof.sha256!==proof.object.sha256 || proof.object.contentType!=='image/png')return null;
  if(entry.main===binding.original){
    return proof.sha256===releasePhoto.object.sha256 ? releasePhoto.object : null;
  }
  return proof.object;
}

// Copy identifiers and digest, never retain a mutable approval as evidence.
export function photoSnapshot(binding,release,record,main=binding.entry.main){
  if(!chosenRow(binding,binding.entry.main))return null;
  const entry={...binding.entry,main};
  const object=selectedObject(binding,release,record,main);
  if(!object || !object.key || !ref.test(object.sha256) || !Number.isSafeInteger(object.size) || object.size<1)return null;
  return {object:{...object},side:entry.side,modelId:record.id,mediaId:main===binding.original?binding.originMedia:main,
    main,revision:entry.revision,firstVisibleAt:release.firstVisibleAt,folderName:release.folderName};
}
export function samePhoto(a,b){
  return !!a && !!b && ['modelId','mediaId','main','side','revision','firstVisibleAt','folderName'].every(k=>a[k]===b[k]) &&
    ['key','sha256','size','contentType'].every(k=>a.object[k]===b.object[k]);
}
export function matches(stored,photo){
  return !!stored && stored.key===photo.object.key &&
    stored.customMetadata?.model_record_id===photo.modelId && stored.customMetadata.media_id===photo.mediaId &&
    stored.customMetadata.sha256===photo.object.sha256 && stored.size===photo.object.size &&
    stored.httpMetadata?.contentType===photo.object.contentType;
}

// Local r5 PNGs are small. Never forward an unchecked object stream to a member.
export async function readCheckedPhoto(bucket,photo){
  const stored=await bucket.get(photo.object.key);
  if(!stored?.body || !matches(stored,photo)){
    await stored?.body?.cancel?.();
    return null;
  }
  const bytes=await new Response(stored.body).arrayBuffer();
  if(bytes.byteLength!==photo.object.size)return null;
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  const hex=Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
  return hex===photo.object.sha256 ? bytes:null;
}

function permitted(access,side,record,binding){
  const member=memberFor(access,side),f=record?.fields;
  if(!member || !f || f.requires_per_approval===true ||
    String(f.catalog_visibility||'').trim().toLowerCase()==='hidden' ||
    !member.eligibleModels.includes(record.id) || member.hiddenModels.includes(record.id) ||
    !legacyAllows(f,member) || !binding || binding.entry?.side!==side || binding.recordId!==record.id)return null;
  return customerCard(binding.entry,{...member,modelId:binding.modelId,hidden:false,baseAccess:true});
}

export async function resolveSelection(env,access,record,side,readRelease) {
  const binding=env.R5_LOCAL_REGISTRY?.get(record?.id);
  const selected=permitted(access,side,record,binding);
  if(!selected || typeof access.refresh!=='function')return null;
  const revision=binding.entry.revision,memberRef=access.viewer.memberRef;
  const released=await readRelease();
  const photo=photoSnapshot(binding,released,record);
  if(!photo || photo.main!==selected.photo || photo.revision!==revision)return null;
  const stored=await env.QA_CURATED_FLUSH_MEDIA.head(photo.object.key);
  const current=()=>{
    const fresh=access.refresh();
    return fresh?.capability===access.capability && fresh?.viewer===access.viewer &&
      fresh.viewer.memberRef===memberRef && env.R5_LOCAL_CURRENT(photo,record) &&
      env.R5_LOCAL_REGISTRY.get(record.id)===binding &&
      permitted(fresh,side,record,binding)?.photo===selected.photo &&
      samePhoto(photo,photoSnapshot(binding,released,record));
  };
  return matches(stored,photo) && current() ? {...photo,current} : null;
}
