import {sampleRows} from './pr3550/qa.mjs';
import {canReviewJobs} from './pr3550/member-dashboard-chat-worker/src/owned-job-history.mjs';
import {privateBookingQa} from './private-handoff/worker.mjs';
import {qaCustomerLinks,subjectDigest} from './private-handoff/customer-identity.mjs';

export const reviewUrl='https://line-status-qa.internal/create-job-review';
const result=(status,count,show)=>Response.json(status===200?{ok:true,count,...(show?{paymentReview:true}:{})}:{ok:false},
  {status,headers:{'cache-control':'private, no-store'}});

// Only the signed LINE QA path calls this service. Never take a client or job id from chat.
export async function reviewJobs(request,env,resolve) {
  if (request.url!==reviewUrl || request.method!=='POST' || env.QA_ENABLED!=='true' ||
      env.QA_LIFF_ID!=='2012247942-w3oDpgpB' || env.PRIVATE_HANDOFF_QA!=='true' ||
      !env.QA_AUTH_RESOLVER_SECRET || !env.QA_STORAGE) return result(403);
  try {
    const body=await request.json();
    const subject=body?.line_user_id;
    if (!/^U[a-f0-9]{32}$/i.test(subject) || subject!==env.QA_LINE_SUBJECT ||
        Object.keys(body).length!==1 || await subjectDigest(subject)!==env.QA_MODELING_SUBJECT_SHA256)
      return result(403);
    const resolved=await resolve(new Request('https://line-status-qa.internal/resolve',{
      method:'POST',body:JSON.stringify({line_user_id:subject})}));
    const account=resolved.ok && await resolved.json();
    if (account?.ok!==true || account.scenario!=='active') return result(403);
    const jobs=await ownedJobs(env,subject,request.signal);
    if(!jobs.length||!env.QA_JOB_FIXTURE_LEDGER_V1||env.QA_JOB_REVIEW_ENABLED!=='true')return result(403);
    let count=0;
    const allowed=await canReviewJobs({MEMBER_PAGES_WORKER:{fetch:async r=>{
      if(r.url!=='https://member-pages-worker.internal/__internal/kenji/owned-jobs'||r.method!=='POST'||(await r.clone().json()).line_user_id!==subject)return result(403);
      const answer=await sampleRows(env,subject,r);count=3;return answer;
    }}},subject);
    return allowed&&count===3?result(200,count,true):result(503);
  } catch(error) {return result(error.message==="private_access_required"||error.message==="qa_link_required"?403:503)}
}

// The caller verifies either a LINE webhook or the existing LIFF session.
export async function ownedJobs(env,subject,signal) {
    if (env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||!env.QA_AUTH_RESOLVER_SECRET||
        env.QA_LIFF_ID!=='2012247942-w3oDpgpB'||!subject||subject!==env.QA_LINE_SUBJECT||
        await subjectDigest(subject)!==env.QA_MODELING_SUBJECT_SHA256) throw Error('qa_identity_required');
    const client=qaCustomerLinks(env).find(([s])=>s===subject)?.[1];
    if (!client) throw Error("qa_link_required");
    const policy=await env.QA_AUTH.fetch('https://qa-auth.invalid/__internal/qa/private-booking',{
      headers:{'x-mmd-member-resolver-secret':env.QA_AUTH_RESOLVER_SECRET},redirect:'manual',
      signal:AbortSignal.timeout(2200)});
    const privateAllowed=policy.ok && (await policy.json()).current==='allow';
    if (!privateAllowed) throw Error("private_access_required");
    const read=privateBookingQa({store:env.QA_STORAGE,historySignal:signal,
      authorize:()=>({id:client,role:'customer',privateAllowed})});
    const response=await read(new Request('https://qa.internal/qa/private-booking/my-jobs'));
    const jobs=response.ok && (await response.json()).jobs;
    if (!Array.isArray(jobs) || jobs.some(j=>!/^privateqa_[0-9a-f]{64}$/.test(j?.booking_ref) ||
        j.session_id!=='job_'+j.booking_ref || !['offered','confirmed'].includes(j.status)) ||
        new Set(jobs.map(j=>j.session_id)).size!==jobs.length) throw Error("inconsistent_create_job");
    return jobs;
}
