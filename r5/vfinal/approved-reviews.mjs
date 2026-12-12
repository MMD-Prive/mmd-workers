// Local, read-only projection. Owner releases are synthetic. Model visibility alone
// does not grant permission to publish a review to customers.
import {createHash} from 'node:crypto';
import {currentSummary,releaseFields} from './review-release.mjs';
import {readCustomerCompletion} from '../../shared/session-completion.mjs';
const sha=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const one=a=>Array.isArray(a)&&a.length===1&&typeof a[0]==='string'&&a[0].trim()?a[0]:null;
const id=x=>typeof x==='string' && x.trim().length>0;
const ratingEvidence=row=>['client_review','service_feedback'].includes(row?.fields?.evidence_type);
// The separate receipt lives in server-owned completion evidence. It cannot
// come from review text, a request parameter or the Owner's release decision.
function consentForRating(completion,s,model,decision){
 const r=completion.review,c=completion.evidence?.customer_rating_consent;
 if(r?.private_feedback_only!==false||r.privateFeedbackOnly===true||
    c?.scope!=='customer_profile_aggregate_rating_v1'||c.status!=='granted'||c.by!=='customer'||
    !id(c.receipt_id)||c.revoked_at!=null||!id(r.idempotency_key)||c.review_id!==r.idempotency_key||
    c.session_id!==s.session_id||c.client_id!==one(s.Client)||c.model_id!==model||
    c.lane!==s.model_work_lane||typeof c.decided_at!=='string')return false;
 const when=Date.parse(c.decided_at);
 return when>=Date.parse(r.ts)&&when<=decision.decidedAt;
}
const duplicates=(rows,get)=>{
  const seen=new Set(),bad=new Set();
  for(const row of rows){const key=get(row);if(seen.has(key))bad.add(key);seen.add(key)}
  return bad;
};
function collect(data,model,side){
 const {sessions,evidence,permissions}=data;
 const accepted=[];
 if(![sessions,evidence,permissions].every(Array.isArray)||!id(model)||!['public','sigil'].includes(side))return accepted;
 const bySession=x=>one(x?.fields?.['Related Session']);
 const duplicateSession=duplicates(sessions,x=>x?.id),duplicateJob=duplicates(sessions,x=>x?.fields?.session_id);
 // Check for duplicate reviews before filtering on status or approval. A
 // preference note attached to the same session is not a second review.
 const ratings=evidence.filter(ratingEvidence);
 const conflicts=duplicates(ratings,bySession),duplicateEvidence=duplicates(evidence,x=>x?.id);
 // A row with multiple session links cannot supply a rating. It also makes
 // every linked session ambiguous, even if another row has a single link.
 for(const row of ratings){
   const links=row.fields['Related Session'];
   if(Array.isArray(links)&&links.length>1){
     for(const ref of links)if(id(ref))conflicts.add(ref);
   }
 }
 const lane=side==='public'?'public_model':'private_model';
 for(const row of ratings){
   const ref=bySession(row),f=row?.fields;
   if(!ref||!id(row.id)||duplicateEvidence.has(row.id)||conflicts.has(ref)||duplicateSession.has(ref))continue;
   const s=sessions.find(x=>x?.id===ref)?.fields;
   if(!id(s?.session_id)||duplicateJob.has(s.session_id)||s.model_work_lane!==lane||
     s.model_session_state!=='closed'||!['clear','resolved'].includes(s.completion_review_status)||
     f.privacy_level!=='normal'||f.review_status!=='materialized'||f.review_privacy_redaction_status==='blocked'||
     one(s['Canonical Model'])!==model||one(f['Mentioned Model'])!==model||
     !one(s.Client)||one(s.Client)!==one(f.Client)||f.review_rating_verified!==true)continue;
   const completion=readCustomerCompletion(s),{approved,review:r}=completion;
   if(!approved||r?.by!=='customer'||r.schema!=='customer_aftercare_v2'||r.event!=='aftercare_submitted'||
     r.source!=='mmd_aftercare_v2'||!(Date.parse(r.ts)>=Date.parse(s.customer_completed_at))||
     ![5,10].includes(r.rating_scale)||!Number.isInteger(r.rating)||r.rating<1||r.rating>r.rating_scale)continue;
   const score=r.rating*5/r.rating_scale;
   if(f.review_rating_raw_value!==r.rating||f.review_rating_raw_scale!==r.rating_scale||
      f.review_rating_normalized_5!==score)continue;
   const grants=permissions.filter(g=>g?.evidenceId===row.id);
   const grant=grants[0],decision=releaseFields(f);
   if(grants.length!==1||!decision?.ownerApproved||decision.digest!==grant.digest||grant.audience!=='customers'||grant.ownerApproved!==true||
      grant.decidedAt!==decision.decidedAt||!consentForRating(completion,s,model,decision)||
      grant.digest!==reviewPin(model,side,row,s))continue;
   accepted.push({hash:grant.digest,score});
 }
 return accepted.sort((a,b)=>a.hash.localeCompare(b.hash));
}
export function reviewPin(model,side,row,s){
 const {review:r,evidence}=readCustomerCompletion(s),c=evidence?.customer_rating_consent;
 return sha(['customer-rating-v2',model,side,row.id,one(row.fields['Related Session']),s.session_id,one(s.Client),
  s.customer_completed_at,r?.ts,r?.rating,r?.rating_scale,r?.idempotency_key,r?.private_feedback_only,
  c?.scope,c?.receipt_id,c?.status,c?.decided_at]);
}
export function summaryPin(data,model,side,text){
 return sha(['customer-summary-v1',model,side,collect(data,model,side),...['th','en','zh'].map(l=>text?.[l])]);
}
export function customerReviews(data,model,side){
 if(!data)return null;
 const accepted=collect(data,model,side),count=accepted.length;
 if(!count)return null;
 const average=Math.round(10*accepted.reduce((n,v)=>n+v.score,0)/count)/10;
 const g=currentSummary(data,model,side),summary={};
 if(g&&summaryPin(data,model,side,g.text)===g.digest){
   for(const l of ['th','en','zh']){
     const v=g.text?.[l];
     if(typeof v==='string'&&v.trim()&&v.length<=180)summary[l]=v.trim();
   }
 }
 return {average,count,summary};
}
