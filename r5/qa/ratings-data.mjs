import {readReviewRegistry} from '../vfinal/review-release.mjs';
const approval=digest=>({customer_review_status:'approved',customer_review_sha256:digest,
 customer_review_decided_by:'mock-owner',customer_review_decided_at:'2026-12-01T04:00:00Z'});
import {reviewPin,summaryPin} from '../vfinal/approved-reviews.mjs';
import {examples} from '../vfinal/examples.mjs';
import {COMPLETION_SCHEMA} from '../../shared/session-completion.mjs';
export function demoReviews(model,side){
 const data={sessions:[],evidence:[],permissions:[],summaries:[]};
 const scores=side==='public'?[5,4,5,5,5,5,5,5,4,5,5,5]:[4,4,5,5,5,4,5,5];
 for(const [i,score] of scores.entries()){
   const ref='mock-session-'+side+i,job='mock-job-'+i,client='mock-customer-'+i;
   const completed='2026-12-01T02:00:00Z',scale=i%2?10:5;
   const review={schema:'customer_aftercare_v2',source:'mmd_aftercare_v2',by:'customer',event:'aftercare_submitted',
    idempotency_key:'mock-review-'+side+i,private_feedback_only:false,
    ts:'2026-12-01T02:05:00Z',rating:score*scale/5,rating_scale:scale,
    private_mmd_message:'PRIVATE_MMD_NOTE',private_model_message:'PRIVATE_MODEL_NOTE'};
   const lane=side==='public'?'public_model':'private_model';
   // Synthetic receipt only. No real aftercare client can mint a grant.
   const consent={scope:'customer_profile_aggregate_rating_v1',status:'granted',by:'customer',
    receipt_id:'mock-consent-'+side+i,decided_at:'2026-12-01T02:06:00Z',review_id:review.idempotency_key,
    client_id:client,session_id:job,model_id:model,lane};
   const s={session_id:job,Client:[client],'Canonical Model':[model],model_work_lane:lane,
    model_session_state:'closed',completion_review_status:i%2?'resolved':'clear',customer_completed_at:completed,
    customer_aftercare_json:JSON.stringify({schema:COMPLETION_SCHEMA,session_id:job,approved_at:completed,review,
     customer_rating_consent:consent})};
   const row={id:'mock-evidence-'+i,fields:{Client:[client],'Mentioned Model':[model],'Related Session':[ref],
    evidence_type:'client_review',privacy_level:'normal',review_status:'materialized',review_rating_verified:true,review_rating_raw_value:review.rating,review_rating_raw_scale:scale,
    review_rating_normalized_5:score,review_model_visible:true,raw_note:'PRIVATE_TEXT'}};
   data.sessions.push({id:ref,fields:s});data.evidence.push(row);
   Object.assign(row.fields,approval(reviewPin(model,side,row,s)));
 }
 const text={...examples.get(model).reviews.summary};
 const snapshot={fields:{Model:[model],snapshot_scope:'customer_profile',
   customer_review_lane:side==='public'?'public_model':'private_model',
   customer_review_summary_th:text.th,customer_review_summary_en:text.en,customer_review_summary_zh:text.zh,
   ...approval(summaryPin(readReviewRegistry(data.sessions,data.evidence,[]),model,side,text))}};
 return readReviewRegistry(data.sessions,data.evidence,[snapshot]);
}
