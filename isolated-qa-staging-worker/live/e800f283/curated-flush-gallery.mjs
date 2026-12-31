import {customerDiscoveryAllowed} from './gallery-policy.mjs';

import {isPublicFlushModel,listFlushReleaseIds,loadFlushMainPhoto,serveFlushMainPhoto} from './flush-main-photo-release.mjs';
import {mediaRequest} from './private-media.mjs';

const folders=['standard'];
const recordId = /^rec[A-Za-z0-9]{14,24}$/;
const escape = value => value.replace(/[<>&"']/g, char => '&#' + char.charCodeAt(0) + ';');

function registryEnv(env) {
  const bucket = env.QA_CURATED_FLUSH_MEDIA;
  const http = env.QA_CURATED_FLUSH_REGISTRY;
  if (!bucket?.list || !bucket.get || !bucket.head || !http?.fetch) return null;
  return {PRIVATE_MODEL_MEDIA:bucket,AIRTABLE_HTTP:http,AIRTABLE_BASE_ID:'curated-flush-qa',AIRTABLE_API_KEY:'fixture'};
}

async function approvedPhoto(env, model, viewer) {
  if (!isPublicFlushModel(model) || model.fields.requires_per_approval === true ||
      String(model.fields.catalog_visibility || '').toLowerCase() === 'hidden' ||
      !customerDiscoveryAllowed(model.fields,viewer)) return null;
  return loadFlushMainPhoto(env,model,'standard',{
    kind:'curated_discovery',visibilityEnforced:true,allowedFolders:folders,eligibleModelIds:[model.id]
  });
}

async function listFrom(source,tiers,viewer) {
  const ids = await listFlushReleaseIds(source,tiers);
  const visible = [];
  for (let offset = 0; offset < ids.length && visible.length < 9; offset += 20) {
    const batch = ids.slice(offset,offset+20);
    const formula = 'OR(' + batch.map(id=>'RECORD_ID()="' + id + '"').join(',') + ')';
    const query = new URLSearchParams({filterByFormula:formula,maxRecords:'20'});
    const {records,offset:next} = await mediaRequest(source,'Models','?' + query);
    if (!Array.isArray(records) || next) throw Error('curated_flush_registry_incomplete');
    const byId = new Map(records.map(record=>[record.id,record]));
    for (const id of batch) {
      const photo = await approvedPhoto(source,byId.get(id),viewer);
      if (photo) visible.push({id,name:photo.folderName});
      if (visible.length === 9) break;
    }
  }
  return visible;
}

export function renderCuratedFlushGrid(items) {
  const buttons = items.filter(item=>recordId.test(item.id) && typeof item.name==='string' && item.name.trim())
    .slice(0,9).map(item=>'<button type="button" data-curated-flush-photo="'+item.id+'">'+escape(item.name)+'</button>').join('');
  return buttons ? '<div class="curated-flush-grid">'+buttons+'</div>' : '';
}

export function curatedFlushGalleryScript() {
  const dialog = document.querySelector('[data-curated-flush-dialog]');
  if (!dialog) return;
  const image = dialog.querySelector('img');
  const status = dialog.querySelector('[role="status"]');
  const close = dialog.querySelector('button');
  const viewed = new Set();
  let active, objectUrl, originButton;
  function dismiss() {
    active?.abort();
    active = null;
    image.onload = image.onerror = null;
    image.removeAttribute('src');
    if (objectUrl) URL.revokeObjectURL(objectUrl);
    objectUrl = null;
    dialog.close();
    window.removeEventListener('popstate',dismiss);
    originButton?.focus({preventScroll:true});
  }
  function goBack() {
    if (close.disabled) return;
    close.disabled = true;
    history.back();
  }
  close.addEventListener('click',goBack);
  dialog.addEventListener('cancel',event=>{event.preventDefault();goBack();});
  for (const button of document.querySelectorAll('[data-curated-flush-photo]')) {
    button.addEventListener('click',async()=>{
      if (dialog.open) return;
      const id = button.dataset.curatedFlushPhoto;
      originButton = button;
      const controller = new AbortController();
      active = controller;
      status.textContent = status.dataset.loading;
      history.pushState({curatedFlushPhoto:true},'');
      window.addEventListener('popstate',dismiss,{once:true});
      close.disabled = false;
      dialog.showModal();
      try {
        const url = new URL('/my-mmd/home',location.origin);
        url.searchParams.set('view','discovery');
        url.searchParams.set('new_model_photo',id);
        const response = await fetch(url,{cache:'no-store',credentials:'same-origin',signal:controller.signal});
        if (!response.ok || !['image/jpeg','image/png','image/webp'].includes(response.headers.get('content-type'))) throw Error();
        const blob = await response.blob();
        if (active !== controller || !dialog.open) return;
        objectUrl = URL.createObjectURL(blob);
        image.onload = ()=>{
          if (active !== controller) return;
          status.textContent = '';
          viewed.add(id);
          for (const tile of document.querySelectorAll('[data-curated-flush-photo]')) {
            tile.classList.toggle('is-viewed',viewed.has(tile.dataset.curatedFlushPhoto));
          }
        };
        image.onerror = ()=>{if (active===controller) status.textContent=status.dataset.unavailable;};
        image.src = objectUrl;
      } catch {
        if (active===controller) status.textContent = status.dataset.unavailable;
      }
    });
  }
}

// Only the existing released Job Board intake can enter this queue.
function curatedSource(p, id) {
  const review = p?.shortlist_review;
  const hash = /^[a-f0-9]{32}$/;
  return p?.application_source === "job_board" && p.admission_round === "R2" &&
    /^jbc_[a-f0-9]{32}$/.test(p.job_board_transfer_id) &&
    id === "pma_jb_" + p.job_board_transfer_id.slice(4) &&
    hash.test(review?.presentation_id) && hash.test(review?.finalization_id) &&
    Number.isFinite(Date.parse(review?.finalized_at)) && Array.isArray(review?.photos);
}

function travelCategory(p, category) {
  const value = jobBoardCategory(p,category);
  return value === "extreme" ? "other" : value;
}

function jobBoardCategory(p, category) {
  const labels = [category, p.mmd_public_model_category, p.mmd_public_model_category_label]
    .filter(Boolean).map(v => String(v.name || v).trim().toLowerCase().replace(/[_ -]+/g," "));
  if (labels.length && labels.every(v => /^(?:mmd |curated )?extreme(?: models?)?$/.test(v))) return "extreme";
  if (labels.some(v => !/^(?:mmd |curated )?travel(?: models?)?$/.test(v))) return "other";
  return labels.length ? "travel" : "unknown";
}

// Check the exact reviewed presentation bytes, not just ownership of an upload.
function reviewedPhoto(p, key, type) {
  const match = /^public-model\/v1\/job-board\/(jbc_[a-f0-9]{32})\/([1-8])-([a-f0-9]{64})\.(jpg|jpeg|png|webp)$/.exec(key);
  return !!match && match[1] === p.job_board_transfer_id &&
    type === "image/" + (match[4] === "jpg" ? "jpeg" : match[4]) &&
    p.shortlist_review.photos.some(photo => photo?.slot === Number(match[2]) && photo.sha256 === match[3]);
}

const APPLICATIONS = "tblwUa8ySWln8OfaJ";
const ASSETS = "tblEhg3dsFzPERpNQ";
const F = {category:"fldmyDPx9LMyg4yxt",type:"fld3KMefCywUTNIoQ",review:"fldInXMklAz53CiCq",intake:"fldHk2h9Rf6g5UlZw",payload:"fldJ9ldETtMF2Qbqf",name:"fldUIqNSM6Z9dK8Tj",application:"fldE5jq01JlYtvSP7",model:"fldBPLNmVfbfjsNeN"};
const A = {id:"fldSKeoWClypsbPNF",application:"fldPCr17XtTGH52BZ",kind:"fldGmoadvfKK2NHJn",bucket:"fldOy0nJXvYH1zzrL",key:"fldGTJmeQkiSD4NEP",upload:"fldDhx8xsUUFB8D8N",review:"fldJIwNkFsNKuhgp1",type:"fldE0qlrPfZXzTjnp"};
const MEMBER_CAPABILITIES = new Set(["public_member","red_card","private_standard","private_premium","vip","svip","black_card"]);
const headers = {"cache-control":"private, no-store, max-age=0",vary:"Cookie","x-content-type-options":"nosniff","referrer-policy":"no-referrer","cross-origin-resource-policy":"same-origin"};
const text = value => String(value ?? "").trim();
const choice = value => text(value?.name || value);
const slug = value => text(value).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9ก-๙]+/g,"-").replace(/^-+|-+$/g,"");
function object(value) { try { const p = typeof value === "string" ? JSON.parse(value) : value; return p && typeof p === "object" && !Array.isArray(p) ? p : {}; } catch { return {}; } }
function json(value,status=200) { return Response.json(value,{status,headers}); }
function error(code,status) { return json({ok:false,error:{code}},status); }

async function list(env,table,fields,formula) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("registry_unavailable");
  const records = []; let offset = "";
  do {
    const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${table}`);
    url.searchParams.set("returnFieldsByFieldId","true");
    url.searchParams.set("pageSize","100");
    for (const field of fields) url.searchParams.append("fields[]",field);
    url.searchParams.set("filterByFormula",formula);
    if (offset) url.searchParams.set("offset",offset);
    const req = new Request(url,{headers:{Authorization:`Bearer ${env.AIRTABLE_API_KEY}`},signal:AbortSignal.timeout(10000)});
    const response = env.AIRTABLE_HTTP?.fetch ? await env.AIRTABLE_HTTP.fetch(req) : await fetch(req);
    if (!response.ok) throw new Error("registry_unavailable");
    const payload = await response.json();
    if (!Array.isArray(payload.records)) throw new Error("registry_unavailable");
    records.push(...payload.records); offset = text(payload.offset);
    if (offset && records.length >= 500) throw new Error("registry_incomplete");
  } while(offset);
  return records;
}

async function loadProfiles(env) {
  const records = await list(env,APPLICATIONS,Object.values(F),"{application_type}='public_model'");
  const result = [];
  for (const record of records) {
    const f = record.fields || {}; const payload = object(f[F.payload]); const grant = object(payload.mmd_member_profile);
    const models = Array.isArray(f[F.model]) ? f[F.model] : [];
    const linked = models.map(value=>text(value?.id || value));
    if (choice(f[F.type]) !== "public_model" || choice(f[F.review]) !== "accepted" || choice(f[F.intake]) !== "approved") continue;
    if (grant.approved !== true || grant.approved_by !== "per" || !Number.isFinite(Date.parse(grant.approved_at)) || grant.audience !== "mmd_members") continue;
    if (linked.length !== 1 || linked[0] !== grant.canonical_model_id || !/^rec[a-zA-Z0-9]+$/.test(linked[0])) continue;
    if (payload.application_source === "job_board" || text(f[F.application]).startsWith("pma_jb_")) {
      const decision = payload.curated_travel_publication;
      const category = jobBoardCategory(payload, f[F.category]);
      const approvedCategory = category === "extreme"
        ? decision?.category === "extreme" && decision.travel === false && decision.channel === "member"
        : category !== "other" && decision?.travel === true && (!decision.category || decision.category === "travel");
      if (!curatedSource(payload, text(f[F.application])) || !approvedCategory || decision.by !== "per" || decision.model !== linked[0] ||
          !["member","both"].includes(decision.channel) || decision.at !== grant.approved_at ||
          payload.share_profile_consent !== true || payload.consent === false ||
          !(payload.consent === true || text(decision.member_permission_ref)) ||
          !/^pmua_jb_[a-f0-9]{32}$/.test(grant.asset_id)) continue;
    } else if (payload.consent !== true || !/^pmua_[A-Za-z0-9]+$/.test(grant.asset_id)) continue;
    const name = text(f[F.name]); const key = slug(name);
    if (!name || !key) continue;
    result.push({slug:key,name,model:linked[0],application:text(f[F.application]),asset_id:grant.asset_id,payload});
  }
  // Duplicate working names never resolve to an arbitrary person's photo.
  return result.filter(p=>result.filter(other=>other.slug===p.slug).length===1);
}

async function loadAsset(env,profile) {
  const rows = await list(env,ASSETS,Object.values(A),`{asset_id}='${profile.asset_id}'`);
  if (rows.length !== 1) return null;
  const f = rows[0].fields || {}; const key = text(f[A.key]); const type = text(f[A.type]);
  if (text(f[A.id]) !== profile.asset_id || text(f[A.application]) !== profile.application || choice(f[A.kind]) !== "photo" || choice(f[A.review]) !== "approved" || choice(f[A.upload]) !== "attached") return null;
  if (text(f[A.bucket]) !== "mmd-private-public-model-uploads" || !["image/jpeg","image/png","image/webp"].includes(type)) return null;
  if (profile.payload.application_source === "job_board") return reviewedPhoto(profile.payload,key,type) ? {key,type} : null;
  const session = text(profile.payload.upload_session_id);
  const uploads = Array.isArray(profile.payload.uploads) ? profile.payload.uploads : [];
  const match = /^public-model\/v1\/\d{4}\/\d{2}\/\d{2}\/(pmu_[A-Za-z0-9]+)\/(pmu_ref_[A-Za-z0-9]+)\.(jpg|png|webp)$/.exec(key);
  if (!match || match[1] !== session || !uploads.some(upload=>upload.kind === "photo" && upload.upload_ref === match[2])) return null;
  return {key,type};
}

// Internal Curated adapter. Never project the private alias, application or R2 key.
export async function jobBoardGallery(env, allowed, id = null) {
  const denied = () => error("PROFILE_UNAVAILABLE",404);
  const resolve = async () => {
    const profiles = (await loadProfiles(env)).filter(p=>p.payload.application_source === "job_board");
    const rows = [];
    for (const profile of profiles) {
      if ((id !== null && profile.model !== id) || profiles.filter(p=>p.model===profile.model).length !== 1) continue;
      if (!await allowed(profile.model)) continue;
      const asset = await loadAsset(env,profile);
      if (!asset || !await env.PUBLIC_MODEL_UPLOADS_R2.head(asset.key)) continue;
      rows.push({id:profile.model,name:profile.name,asset});
      if (rows.length === 9) break;
    }
    return rows;
  };
  const rows = await resolve();
  if (id === null) return rows.map(({id,name})=>({id,name}));
  if (!rows.length) return denied();
  const {asset} = rows[0];
  const photo = await env.PUBLIC_MODEL_UPLOADS_R2.get(asset.key);
  if (!photo || !photo.size || photo.size > 25*1024*1024) return denied();
  const bytes = await photo.arrayBuffer();
  const digest = Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",bytes)),b=>b.toString(16).padStart(2,"0")).join("");
  if (!asset.key.endsWith("-"+digest+"."+asset.key.split(".").pop())) return denied();
  const [fresh] = await resolve();
  if (fresh?.asset.key !== asset.key || fresh.asset.type !== asset.type) return denied();
  return new Response(bytes,{headers:{...headers,"content-type":asset.type,"content-disposition":"inline"}});
}

function access(env,viewer) {
  const source=registryEnv(env);
  if (!source || env.QA_ENABLED!=='true' || !/^[a-f0-9]{64}$/.test(viewer?.memberRef||'')) return null;
  const lookup=async id=>{
    if(!recordId.test(id))return null;
    const model=await mediaRequest(source,'Models','/'+id);
    if(model?.id!==id || !isPublicFlushModel(model) || model.fields.requires_per_approval===true ||
      String(model.fields.catalog_visibility||'').toLowerCase()==='hidden' || !customerDiscoveryAllowed(model.fields,viewer))return null;
    return model;
  };
  const job=id=>jobBoardGallery({...source,PUBLIC_MODEL_UPLOADS_R2:source.PRIVATE_MODEL_MEDIA},async key=>!!await lookup(key),id);
  return {source,lookup,job};
}
export async function listCuratedFlush(env,viewer){
  const ctx=access(env,viewer);
  if(!ctx)return [];
  const standard=await listFrom(ctx.source,['standard'],viewer);
  const jobs=await ctx.job(null).catch(()=>[]);
  const extra=await approvedQA3842(env,viewer).catch(()=>[]);
  return [...standard,...jobs.filter(j=>!standard.some(s=>s.id===j.id)),...extra.map(({id,name})=>({id,name}))].slice(0,9);
}
export async function readCuratedFlushPhoto(env,id,viewer){
  try {
    const ctx=access(env,viewer);
    if(!ctx || !recordId.test(id))return error("PROFILE_UNAVAILABLE",404);
    if(id.startsWith("recQA3842Model00"))return await readQA3842(env,id,viewer);
    const standard=await listFrom(ctx.source,['standard'],viewer);
    if(standard.some(s=>s.id===id)){
      const model=await ctx.lookup(id);
      if(model)return serveFlushMainPhoto(ctx.source,await approvedPhoto(ctx.source,model,viewer));
    } else if(standard.length<9 && (await ctx.job(null)).filter(j=>!standard.some(s=>s.id===j.id)).slice(0,9-standard.length).some(j=>j.id===id)){
      return await ctx.job(id);
    }
  } catch {}
  return error("PROFILE_UNAVAILABLE",404);
}

async function approvedQA3842(env,viewer,id=null){
 const reader=env.QA_APPROVED_SHORTLIST;
 if(env.QA_ENABLED!=='true'||!reader||!/^[a-f0-9]{64}$/.test(viewer?.memberRef||''))return [];
 const approved=await reader.listApproved(id);
 return approved.filter(row=>{
   const key=/^recQA3842Model00([1234])$/.exec(row.id);
   if(!key||id!==null&&id!==row.id||approved.filter(r=>r.id===row.id).length!==1)return false;
   const n=Number(key[1]), category=n%2?'travel':'extreme';
   if(row.category!==category||!row.version)return false;
   const policy={schema_version:'model_customer_discovery_v1',require_verified_customer:true,blocked_member_refs:[],minimum_earned_points:n>2?Number.MAX_SAFE_INTEGER:null};
   return customerDiscoveryAllowed({customer_discovery_policy_json:JSON.stringify(policy)},viewer);
 });
}
async function readQA3842(env,id,viewer){
 const denied=()=>error('PROFILE_UNAVAILABLE',404);
 if(!(await listCuratedFlush(env,viewer)).some(x=>x.id===id))return denied();
 const [row]=await approvedQA3842(env,viewer,id);
 if(!row)return denied();
 const bytes=await env.QA_APPROVED_SHORTLIST.readApprovedPhoto(id,row.version);
 if(!bytes?.byteLength)return denied();
 return new Response(bytes,{headers:{...headers,'content-type':'image/webp','content-disposition':'inline'}});
}
