// A separate owner decision. Never modify the presentation or its hiring outcome.
const root = 'partner-shortlists/v1/curated/';
export const decisionPrefix = 'my-mmd/shortlist-decisions/v1/';
export const recordsPrefix = root+'records/';
const token = /^[a-f0-9]{32}$/;
const ref = /^[A-Za-z0-9][A-Za-z0-9_-]{2,99}$/;
const digest = /^[a-f0-9]{64}$/;
export const decisionKey = (id, candidate) => decisionPrefix+id+'/'+candidate+'.json';

export async function presentation(bucket, id) {
  if (!token.test(id)) return null;
  const value = await (await bucket.get(recordsPrefix+id+'.json'))?.json();
  // expiresAt limits client invitations. This owner workflow never uses an invitation.
  return value?.schema==='mmd_curated_presentation_v2' && value.id===id && value.state==='active' &&
    Array.isArray(value.models) && Number.isSafeInteger(value.revision) ? value : null;
}

export async function candidateSource(env, item, candidate) {
  if (!item || !token.test(candidate)) return null;
  const matches=item.models.filter(m=>m.id===candidate);
  const m=matches[0];
  if (matches.length!==1 || !ref.test(m.jobId) || !ref.test(m.applicationRef) ||
      !Number.isFinite(Date.parse(m.reviewedAt)) || m.jobId!==item.sourceJobId || m.guestShare!==true || !Array.isArray(m.photos)) return null;
  const row=await (await env.JOB_BOARD_COMPCARDS.get('public-job-board/v2/applications/'+m.jobId+'/'+m.applicationRef+'.json'))?.json();
  if (row?.schema!=='mmd_public_job_board_v2.application' || row.job_id!==m.jobId ||
      row.application_ref!==m.applicationRef || row.application_kind==='direct_contact' ||
      row.submission_status!=='submitted' || row.applicant?.share_profile_consent!==true ||
      ['owner_rejected','identity_review_required'].includes(row.workflow_status)) return null;
  const identity=row.identity;
  const verified=/^rec[A-Za-z0-9]{14}$/.test(identity?.verified_model_record_id) &&
    (['VERIFIED_LINE_MODEL','APPROVED_LINKED_MODEL'].includes(identity.identity_class) ||
     (identity.binding_source==='owner_decision' && row.owner_decision?.decision==='bind_to_existing_model'));
  const photos=m.photos.filter(p=>token.test(p.id) && m.photos.filter(other=>other.id===p.id).length===1 &&
    Number.isInteger(p.slot) && p.slot>=1 && p.slot<=8 && digest.test(p.sourceHash) &&
    digest.test(p.preview?.sha256) && p.preview.contentType==='image/webp' &&
    row.uploads?.some(u=>u.slot===p.slot && u.sha256===p.sourceHash && u.content_type===p.sourceType));
  const model=verified?identity.verified_model_record_id:null;
  const snapshot=JSON.stringify([item.id,item.revision,candidate,m.jobId,m.applicationRef,model,
    photos.map(p=>[p.id,p.sourceHash,p.preview.sha256])]);
  const fingerprint=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(snapshot))),
    b=>b.toString(16).padStart(2,'0')).join('');
  return {photos,model,fingerprint,name:String(m.name||'').trim()};
}

export async function checkedPreview(bucket,id,photo) {
  const file=await bucket.get(root+'previews/'+id+'/'+photo.id);
  if (!file?.size || file.size>10*1024*1024 || file.size!==photo.preview.bytes) return null;
  const bytes=await file.arrayBuffer();
  const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  return hash===photo.preview.sha256 ? bytes : null;
}

export function matchesDecision(d,item,source) {
  return d?.state==='approved' && d.by==='per' && d.audience==='mmd_members' &&
    typeof d.permission==='string' && !!d.permission.trim() && ['travel','extreme'].includes(d.category) &&
    item?.id===d.presentation && source?.fingerprint===d.fingerprint && item.revision===d.revision && !!source?.model && source.model===d.model &&
    source.photos.some(p=>p.id===d.photo && p.sourceHash===d.sourceHash && p.preview.sha256===d.previewHash);
}

export async function shortlistGallery(env, allowed, id=null) {
  const bucket=env.PRIVATE_MODEL_MEDIA;
  const decisions=env.JOB_BOARD_COMPCARDS;
  if (!bucket?.get || !decisions?.list || !decisions.get) return [];
  const rows=[], cache=new Map();
  let cursor;
  do {
    const page=await decisions.list({prefix:decisionPrefix,cursor,limit:100});
    for (const {key} of page.objects) {
      const file=await decisions.get(key);
      const d=await file?.json();
      if (d?.state!=='approved' || !d.model || (id!==null && id!==d.model) ||
          key!==decisionKey(d.presentation,d.candidate)) continue;
      if (!cache.has(d.presentation)) cache.set(d.presentation,await presentation(bucket,d.presentation));
      const item=cache.get(d.presentation);
      const source=await candidateSource(env,item,d.candidate);
      if (!matchesDecision(d,item,source) || !source.name || !await allowed(d.model,d.category)) continue;
      rows.push({id:d.model,name:source.name,category:d.category,at:d.at,key,version:d.version,photo:source.photos.find(p=>p.id===d.photo),presentation:item.id});
    }
    cursor=page.truncated?page.cursor:null;
  } while(cursor);
  return rows;
}
