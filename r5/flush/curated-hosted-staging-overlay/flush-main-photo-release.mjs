import {thumbBytes} from '../../profile/thumbnails.mjs';
import {readCheckedPhoto,samePhoto} from '../selection.mjs';
import {assertPrivateObject, mediaRequest, privateBucket, readMediaByRecord} from "./private-media.mjs";
import {CURATED_FLUSH_CATEGORIES, FLUSH_MAIN_PHOTO_CATEGORIES, resolveApprovedFlushMainPhoto} from "./flush-main-photo-approved.mjs";

const prefix = "new-model-production/v1/";
const releasePrefix = prefix + "main-photo-releases/";
const recordId = /^rec[A-Za-z0-9]{14,24}$/;
const runId = /^[a-f0-9-]{36}$/;
const normal = value => String(value ?? "").trim().toLowerCase();
const jsonObject = async (bucket,key) => (await bucket.get(key))?.json();
const reviewTable = env => env.AIRTABLE_TABLE_MODEL_REVIEW_REQUESTS || "MMD — Model Review Requests";

export function isApprovedFlushModel(model) {
  const fields = model?.fields;
  return recordId.test(model?.id || "") && ["active","approved","live","available"].includes(normal(fields?.status)) &&
    normal(fields?.client_visibility_status) === "approved" &&
    (!fields?.visibility_review_status || normal(fields.visibility_review_status) === "approved") &&
    ["standard","featured"].includes(normal(fields?.approved_client_visibility));
}

export function isPublicFlushModel(model) {
  const f = model?.fields;
  return isApprovedFlushModel(model) &&
    (f.can_work_public === true || f["Public Search Enabled"] === true ||
      normal(f.sales_layer) === "public" || normal(f.visibility) === "public");
}

export async function readFlushRelease(env, modelId) {
  if (!recordId.test(modelId || "")) return null;
  const release = await jsonObject(privateBucket(env),releasePrefix+modelId);
  if (release?.model_id !== modelId || !runId.test(release.run_id || "") ||
      !recordId.test(release.asset_record_id || "") || !FLUSH_MAIN_PHOTO_CATEGORIES.includes(release.tier) ||
      !Number.isFinite(Date.parse(release.first_visible_at))) return null;
  return release;
}

export async function listFlushReleaseIds(env, allowedFolders) {
  const bucket=privateBucket(env);
  const entries=[];
  let cursor;
  const seen=new Set();
  do {
    const page=await bucket.list({prefix:releasePrefix,limit:1000,include:["customMetadata"],...(cursor?{cursor}:{})});
    for(const entry of page.objects) {
      const id=entry.key.slice(releasePrefix.length);
      const timestamp=entry.customMetadata?.first_visible_at;
      if(recordId.test(id) && allowedFolders.includes(entry.customMetadata?.tier) &&
         Number.isFinite(Date.parse(timestamp))) entries.push({id,timestamp});
    }
    if(page.truncated&&(!page.cursor||seen.has(page.cursor))) throw Error("flush_release_listing_incomplete");
    if(page.cursor)seen.add(page.cursor);
    cursor=page.truncated?page.cursor:null;
    if(seen.size>2 && cursor)throw Error("flush_release_listing_incomplete");
  } while(cursor);
  return entries.sort((a,b)=>b.timestamp.localeCompare(a.timestamp)||a.id.localeCompare(b.id)).map(entry=>entry.id);
}

async function readEvidence(env, release, model, verifiedAccess, run) {
  const bucket=privateBucket(env);
  run ??= await jsonObject(bucket,prefix+"runs/"+release.run_id+".json");
  if(!run || !Array.isArray(run.candidates) || !Array.isArray(run.main_photos) ||
     run.scan_index!==1 || run.scan_state || run.next_index!==run.candidates.length ||
     !Array.isArray(run.failures) || run.failures.length) return null;
  if (CURATED_FLUSH_CATEGORIES.includes(release.tier) &&
      (run.main_photo_tier !== release.tier || !isPublicFlushModel(model))) return null;
  const folder=model.fields?.drive_folder_id;
  const source=run.main_photos.find(choice=>choice.folder_id===folder);
  const candidate=run.candidates.find(row=>row.ancestry?.[1]===folder &&
    row.file_id===source?.file_id && row.version===source?.version && row.category===release.tier);
  if(!candidate) return null;
  const bytes=new TextEncoder().encode(JSON.stringify([candidate.root_id,candidate.file_id,candidate.version,candidate.visibility]));
  const digest=await crypto.subtle.digest("SHA-256",bytes);
  const intake=Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,"0")).join("");
  const receipt=await jsonObject(bucket,prefix+"receipts/"+intake+".json");
  if(!recordId.test(receipt?.review_record_id || "")) return null;
  const approval=await mediaRequest(env,reviewTable(env),"/"+receipt.review_record_id);
  let sourcePayload;
  try { sourcePayload=JSON.parse(approval?.fields?.payload_json); } catch { return null; }
  const origin=sourcePayload?.source;
  if (sourcePayload?.schema!=="mmd.new_model_production.v1" || sourcePayload.sha256!==receipt.sha256 ||
      origin?.root_id!==candidate.root_id || origin?.ancestry?.[1]!==folder ||
      origin?.file_id!==candidate.file_id || origin?.version!==candidate.version ||
      origin?.visibility!=="review" || sourcePayload.intake_id!==(receipt.canonical_intake_id || receipt.id)) return null;
  const names=run.main_photo_folder_names;
  if(!names || typeof names!=='object' || Array.isArray(names) ||
     typeof folder!=='string' || !folder.trim() || !Object.hasOwn(names,folder))return null;
  // The approved run's Drive folder name is the display ID. Never derive it from
  // working_name, a category, filenames or a client-supplied identifier.
  const name=names[folder];
  const approvedAssets=[await readMediaByRecord(env,release.asset_record_id)];
  if(approval?.id!==receipt.review_record_id || approvedAssets[0]?.id!==release.asset_record_id ||
     typeof name!=="string" || !name.trim()) return null;
  let object;
  const resolved=await resolveApprovedFlushMainPhoto({
    model:{...model,accessFolder:release.tier},run,receipt,approvedAssets,verifiedAccess,
    readApprovedObject:async asset=>{
      object=await assertPrivateObject(env,asset,true,"private_pic");
      return object;
    }
  });
  return resolved ? {mediaId:resolved.mediaId,folderName:name,object} : null;
}

export async function loadFlushMainPhoto(env, model, tier, verifiedAccess) {
  if(!isApprovedFlushModel(model)) return null;
  const release=await readFlushRelease(env,model.id);
  if (!release) return null;
  if (CURATED_FLUSH_CATEGORIES.includes(release.tier)) {
    if (!isPublicFlushModel(model)) return null;
  } else if (tier !== release.tier) return null;
  const evidence=await readEvidence(env,release,model,verifiedAccess);
  return evidence ? {...evidence,firstVisibleAt:release.first_visible_at} : null;
}

// Called only through the same-origin Owner gate after the original media approval.
export async function releaseApprovedFlushMainPhoto(env,{model,run_id,asset_record_id,tier}) {
  if (!isApprovedFlushModel(model) || !runId.test(run_id || "") ||
      !recordId.test(asset_record_id || "")) return false;
  const run = await jsonObject(privateBucket(env), prefix + "runs/" + run_id + ".json");
  if (CURATED_FLUSH_CATEGORIES.includes(run?.main_photo_tier)) tier = run.main_photo_tier;
  if (!run || !FLUSH_MAIN_PHOTO_CATEGORIES.includes(tier)) return false;
  const release={model_id:model.id,run_id,asset_record_id,tier};
  if(!await readEvidence(env,release,model,{kind:"my_model",modelId:model.id},run)) return false;
  const bucket=privateBucket(env),key=releasePrefix+model.id;
  const previous=await bucket.get(key);
  const saved=previous ? await previous.json() : null;
  if(previous && (saved?.model_id!==model.id || !Number.isFinite(Date.parse(saved.first_visible_at)))) return false;
  release.first_visible_at=saved?.first_visible_at || new Date().toISOString();
  return Boolean(await bucket.put(key,JSON.stringify(release),{
    onlyIf:previous?{etagMatches:previous.etag}:{etagDoesNotMatch:"*"},
    customMetadata:{first_visible_at:release.first_visible_at,tier:release.tier},
    httpMetadata:{contentType:"application/json",cacheControl:"private, no-store"},
  }));
}

export async function serveFlushMainPhoto(env, photo, reauthorize, variant='full') {
  const headers={"cache-control":"private, no-store",vary:"Cookie","referrer-policy":"no-referrer",
    "x-content-type-options":"nosniff","cross-origin-resource-policy":"same-site"};
  if(photo && typeof reauthorize==='function') {
    const bytes=await readCheckedPhoto(privateBucket(env),photo);
    const latest=bytes && await reauthorize();
    // No await between the last policy check and construction of the response.
    if(samePhoto(photo,latest) && photo.current() && latest.current()) {
      const body=variant==='thumbnail'?thumbBytes(photo.object.sha256,photo.side):variant==='full'?bytes:null;
      if(body)return new Response(body,{headers:{...headers,"content-type":photo.object.contentType}});
    }
  }
  return new Response(null,{status:404,headers});
}
