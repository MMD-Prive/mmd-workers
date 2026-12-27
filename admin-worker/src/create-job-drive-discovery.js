import { readCredentialBoundAdminActor } from './credential-bound-admin-session.js';
import { searchApprovedDriveModelCandidates, materializeApprovedDriveModel } from './unified-model-drive-link.js';

const SEARCH = '/v1/admin/models/search';
const SELECT = '/v1/admin/models/drive-select';
const SOURCES = '/v1/admin/models/sources';
const CREATE_JOB_MODEL_SOURCES = '/internal/admin/jobs/create-job/model-sources';
const PARTNERS = '/v1/admin/partners/lookup';
const clean = (value,max=240) => String(value ?? '').trim().slice(0,max);
const rec = value => /^rec[A-Za-z0-9]{14,24}$/.test(value || '');
const DRIVE_REAUTHORIZE_REASONS = new Set(['invalid_grant', 'access_denied', 'invalid_scope']);
const DRIVE_CONFIGURATION_REASONS = new Set(['invalid_client', 'unauthorized_client']);
export function driveSearchErrorCode(result) {
  if (DRIVE_REAUTHORIZE_REASONS.has(result?.reason_code)) return 'drive_model_authorization_required';
  if (DRIVE_CONFIGURATION_REASONS.has(result?.reason_code)) return 'drive_model_configuration_required';
  return 'drive_model_search_unavailable';
}
function modelPhotos(fields={}) {
  const items = [...(Array.isArray(fields.profile_photo) ? fields.profile_photo : []), fields["Public Image URL"]];
  return [...new Set(items.map(item => clean(item?.url || item?.thumbnails?.large?.url || item,3000))
    .filter(url => /^https:\/\//i.test(url)))].slice(0,6);
}
const json = (body,status=200) => Response.json(body,{status,headers:{'cache-control':'private, no-store','referrer-policy':'no-referrer'}});
export function isCreateJobDriveDiscoveryRequest(request) {
  const url = new URL(request.url), path = url.pathname.replace(/\/+$/,'');
  return path === SELECT || path === SOURCES || path === CREATE_JOB_MODEL_SOURCES || path === PARTNERS || path === SEARCH && url.searchParams.get('discovery') === 'drive';
}
export async function handleCreateJobDriveDiscovery(request,env) {
  const actor = await readCredentialBoundAdminActor(request,env);
  if (!actor) return json({ok:false,error:'owner_admin_session_required'},401);
  if (!['admin','owner'].includes(actor.role)) return json({ok:false,error:'owner_admin_required'},403);
  const url = new URL(request.url),path = url.pathname.replace(/\/+$/,'');
  if (path === SELECT) {
    if (request.method !== 'POST') return json({ok:false,error:'method_not_allowed'},405);
    if (request.headers.get('origin') !== url.origin) return json({ok:false,error:'same_origin_required'},403);
    const body = await request.json().catch(()=>null);
    const result = await materializeApprovedDriveModel(env,body?.drive_folder_id,actor);
    if (!result.ok) return json({ok:false,error:result.error},result.status || 503);
    const f = result.record.fields || {};
    const photos = modelPhotos(f);
    return json({ok:true,item:{profile_photos:photos,profile_image_url:photos[0] || '',model_id:result.record.id,model_name:clean(f.working_name || f.nickname || result.folder.folder_name),model_lookup_key:clean(f.unique_key),drive_folder_id:result.folder.drive_folder_id,drive_folder_url:result.folder.drive_folder_url,source:'drive',source_kind:null,partner_name:null,partner_record_id:null,status:clean(f.status),materialized:true},materialized:result.materialized});
  }
  if (request.method !== 'GET') return json({ok:false,error:'method_not_allowed'},405);
  if (path === SEARCH) {
    // No Airtable lookup, attribution lookup, writes or capability filters here.
    const q = clean(url.searchParams.get('q') || url.searchParams.get('search'),120);
    if (!q) return json({ok:true,items:[],source:'drive',airtable_deferred:true});
    let result;
    try { result = await searchApprovedDriveModelCandidates(env,q,'all'); }
    catch { return json({ok:false,error:'drive_model_search_unavailable'},503); }
    if (!result.ok) return json({ok:false,error:driveSearchErrorCode(result)},503);
    return json({ok:true,source:'drive',airtable_deferred:true,items:result.items.map(item=>({model_id:'',model_name:item.working_name,model_lookup_key:item.model_lookup_key,drive_folder_id:item.drive_folder_id,drive_folder_url:item.drive_folder_url,folder_path:item.folder_path,folder_name:item.folder_name,source:'drive',source_kind:null,partner_name:null,partner_record_id:null,materialized:false,status:'Drive',orientation:item.lane}))});
  }
  if (path === SOURCES || path === CREATE_JOB_MODEL_SOURCES) {
    if (actor.role !== 'owner') return json({ok:false,error:'owner_required'},403);
    const modelId = url.searchParams.get('model_record_id');
    if (!rec(modelId)) return json({ok:false,error:'canonical_model_record_invalid'},400);
    try { return json({ok:true,...await readModelSources(env, modelId)}); }
    catch { return json({ok:false,status:'unavailable',error:'model_sources_unavailable'},503); }
  }
  if (path === PARTNERS) {
    try { return json({ok:true,available:true,items:await listWorkingPartners(env,clean(url.searchParams.get('q'),120))}); }
    catch { return json({ok:false,error:'partner_lookup_unavailable'},503); }
  }
  return json({ok:false,error:'not_found'},404);
}
const P = {id:'fldXb55aiAjNPOUWc',name:'fldpJWfASq7PfkMgC',status:'fldajmg66pf2ifGPu',approval:'fldwRzdtIoPbHKr7n'};
async function airtable(env,path,params,{fieldIds=true}={}) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw Error('not_configured');
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${path}`);
  if (fieldIds) url.searchParams.set('returnFieldsByFieldId','true');
  for (const [key,value] of params || []) url.searchParams.append(key,value);
  const response = await fetch(url,{headers:{Authorization:`Bearer ${env.AIRTABLE_API_KEY}`},signal:AbortSignal.timeout(10000)});
  if (!response.ok) throw Error('partner_lookup_failed');
  return response.json();
}
const partnerTable = env => encodeURIComponent(env.AIRTABLE_TABLE_MODEL_PARTNERS || 'tbl1ksDlsTiiGEHWe');
function partnerOption(record) {
  const f=record.fields || {};
  if (!rec(record.id) || clean(f[P.status]).toLowerCase() !== 'active' || clean(f[P.approval]).toLowerCase() !== 'recognized' || !clean(f[P.id]) || !clean(f[P.name])) return null;
  return {partner_record_id:record.id,partner_id:clean(f[P.id]),partner_name:clean(f[P.name]),partner_type:null};
}
export async function listWorkingPartners(env,q='') {
  const items=[];let offset='';
  for (let page=0;page<10;page++) {
    const params=[['pageSize','100'],...Object.values(P).map(id=>['fields[]',id])];
    if (offset) params.push(['offset',offset]);
    const data=await airtable(env,partnerTable(env),params);
    for (const row of data.records || []) { const item=partnerOption(row);if(item && item.partner_name.toLowerCase().includes(q.toLowerCase())) items.push(item); }
    offset=data.offset || '';if(!offset) return items.sort((a,b)=>a.partner_name.localeCompare(b.partner_name));
  }
  throw Error('partner_directory_incomplete');
}
export async function readModelSources(env, modelId) {
  const table = encodeURIComponent(env.AIRTABLE_TABLE_MODEL_REFERRALS || 'tblrmSsCZxJSCQR9n');
  const linkedIds = value => Array.isArray(value)
    ? value.map(link => typeof link === 'string' ? link : link?.id)
    : [];
  const partnerIds = new Set();
  const evidence = [];
  const ended = new Set(['inactive', 'revoked', 'transferred', 'archived']);
  let uncertain = false;
  let offset = '';
  for (let page = 0; page < 10; page++) {
    const data = await airtable(env, table, offset ? [['offset', offset]] : [], {fieldIds:false});
    if (!Array.isArray(data.records)) throw Error('model_sources_unavailable');
    for (const row of data.records) {
      const fields = row.fields || {};
      if (!linkedIds(fields.Model).includes(modelId)) continue;
      evidence.push({id:row.id,fields});
      const status = clean(fields['Ownership Status']).toLowerCase();
      if (ended.has(status)) continue;
      const ids = linkedIds(fields.Partner);
      const approvedActive = status === 'active' &&
        Number.isFinite(Date.parse(clean(fields['Approved At']))) && Boolean(clean(fields['Approved By']));
      if ((status !== 'verified' && !approvedActive) || ids.length !== 1 || !rec(ids[0])) {
        uncertain = true;
        continue;
      }
      partnerIds.add(ids[0]);
    }
    offset = data.offset || '';
    if (offset) continue;
    if (uncertain || partnerIds.size > 1) return {status:'review_required',items:[]};
    if (!partnerIds.size) return {status:'unknown',items:[]};
    const [id] = partnerIds;
    const row = await airtable(env, `${partnerTable(env)}/${encodeURIComponent(id)}`);
    const partner = partnerOption(row);
    if (!partner || row.id !== id) return {status:'review_required',items:[]};
    const bytes=new TextEncoder().encode(JSON.stringify({modelId,evidence,partner:row}));
    const revision=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
    return {status:'verified',items:[{...partner,relationship_status:'verified',source_revision:revision}]};
  }
  throw Error('model_sources_unavailable');
}

export async function resolveChosenJobPartner(env,body) {
  const choice=body.model_source_choice;
  if (choice !== 'direct' && choice !== 'partner') return null; // legacy creates unchanged
  if (choice === 'direct') {
    if (body.partner_attribution) throw Object.assign(Error('direct_job_has_partner'),{status:400});
    return {source_kind:'direct'};
  }
  const id=clean(body.partner_attribution?.partner_record_id);
  if (!rec(id)) throw Object.assign(Error('partner_record_required'),{status:400});
  const modelId=clean(body.model?.model_id || body.model_record_id);
  if (!rec(modelId)) throw Object.assign(Error('canonical_model_record_required'),{status:400});
  const sources=await readModelSources(env,modelId);
  if (sources.status !== 'verified' || !sources.items.some(item=>item.partner_record_id===id)) {
    throw Object.assign(Error('model_partner_relationship_not_verified'),{status:409});
  }
  const option=sources.items.find(item=>item.partner_record_id===id);
  if (!body.partner_attribution?.source_revision || body.partner_attribution.source_revision!==option.source_revision) throw Object.assign(Error('model_partner_source_changed'),{status:409});
  return {source_kind:'partner',...option,model_record_id:modelId};
}
