// Offline only. Takes the original curated-flush-gallery.mjs from e1bbcf34 on stdin.
// Reuse the same QA registry and bucket. No direct Airtable or public fallback.
import {readFileSync} from "node:fs";
import {createHash} from "node:crypto";
const source = readFileSync(0,"utf8");
if (createHash("sha256").update(source).digest("hex") !== "af46fb310443854fbaf26358458cdb311ae75a1363a4b9195912e386b850eb3e")
  throw Error("Expected e1bbcf34 Gallery");
const read = path=>readFileSync(new URL("../../"+path,import.meta.url),"utf8");
const policy = read("shared/curated-travel-publication.mjs")+"\n"+
  read("shared/shortlist-publication.mjs").replace(/^export /gm,"");
const reader = read("member-pages-worker/src/member-profiles.js");
const api = reader.slice(reader.indexOf("const APPLICATIONS"),reader.indexOf("export function isMemberProfilesRequest"))
  + reader.slice(reader.indexOf("async function list("));
const gallery = source.slice(source.indexOf("import {customerDiscoveryAllowed}"),source.indexOf("export async function listCuratedFlush"))
  .replace(/^import .*CURATED_FLUSH_CATEGORIES.*$/m,"").replace("['standard',...CURATED_FLUSH_CATEGORIES]","['standard']")
  + source.slice(source.indexOf("async function listFrom"),source.indexOf("export async function readCuratedFlushPhoto"))
  + source.slice(source.indexOf("export function renderCuratedFlushGrid"));
process.stdout.write(gallery + "\n" + policy.replaceAll("export function ","function ") + "\n" + api + `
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
  const job=id=>jobBoardGallery({...source,JOB_BOARD_COMPCARDS:source.PRIVATE_MODEL_MEDIA,PUBLIC_MODEL_UPLOADS_R2:source.PRIVATE_MODEL_MEDIA},async (key,category)=>{
    const model=await lookup(key);
    if (!model) return false;
    if (!category) return true;
    const fields=model.fields;
    const registered=String(fields['MMD Public Category']||'').trim().toLowerCase();
    return (!registered || registered===category) &&
      ['active','approved','live','available'].includes(String(fields.status||'').trim().toLowerCase()) &&
      fields.client_visibility_status==='approved' && ['standard','featured'].includes(fields.approved_client_visibility) &&
      (!fields.visibility_review_status || fields.visibility_review_status==='approved');
  },id);
  return {source,lookup,job};
}
export async function listCuratedFlush(env,viewer){
  const ctx=access(env,viewer);
  if(!ctx)return [];
  const standard=await listFrom(ctx.source,['standard'],viewer);
  const jobs=await ctx.job(null).catch(()=>[]);
  return [...standard,...jobs.filter(j=>!standard.some(s=>s.id===j.id))].slice(0,9);
}
export async function readCuratedFlushPhoto(env,id,viewer){
  try {
    const ctx=access(env,viewer);
    if(!ctx || !recordId.test(id))return error("PROFILE_UNAVAILABLE",404);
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
`);
