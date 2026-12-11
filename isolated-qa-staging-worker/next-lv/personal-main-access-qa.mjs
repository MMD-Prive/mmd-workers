import {personalMainDenial} from '../../shared/personal-main-access.mjs';
import {serializeCustomer360Profile} from '../../member-pages-worker/src/customer-360-serializer.js';

const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
function reply(status, data) {
  return Response.json(data, {status, headers:{'Cache-Control':'private, no-store', 'Referrer-Policy':'no-referrer', 'Vary':'Cookie'}});
}

// Input identity comes only from the existing server-verified LINE QA session.
export async function personalMainAccess(request, env, readAccount) {
  const url = new URL(request.url);
  if (url.origin !== origin || env.QA_ENABLED !== 'true') return reply(404, {error:'not_found'});
  if (request.method !== 'GET') return reply(405, {error:'get_only'});
  if (url.search) return reply(400, {error:'query_not_supported'});
  try {
    const account = await readAccount(request, env);
    if (!/^U[a-f0-9]{32}$/i.test(account?.subject || '')) return reply(401, {error:'line_qa_required'});
    const secret = env.QA_AUTH_RESOLVER_SECRET;
    if (!env.QA_AUTH?.fetch || typeof secret !== 'string' || secret.length < 32) return reply(503, {error:'qa_resolver_unavailable'});
    // The optional QA-only binding identifies the account verified against the
    // current member fixture. Home/Owner access alone does not establish this link.
    const linkedToCurrent = account.subject === env.QA_PERSONAL_MAIN_CURRENT_SUBJECT;
    const lookupSubject = linkedToCurrent ? 'U00000000000000000000000000000001' : account.subject;
    const upstream = await env.QA_AUTH.fetch('https://qa-auth.invalid/__internal/member-profile/read', {
      method:'POST', redirect:'manual', signal:AbortSignal.timeout(5000),
      headers:{'content-type':'application/json','x-mmd-member-resolver-secret':secret},
      body:JSON.stringify({line_user_id:lookupSubject, purpose:'liff_member_profile_read'}),
    });
    if (!upstream.ok) return reply(503, {error:'qa_profile_unavailable'});
    const payload = await upstream.json();
    const data = payload?.data;
    if (payload.ok !== true || typeof data?.member_exists !== 'boolean' ||
        (data.member_exists && (!data.profile || typeof data.profile !== 'object' || Array.isArray(data.profile)))) {
      return reply(503, {error:'qa_profile_unavailable'});
    }
    if (linkedToCurrent && data.member_exists && data.member_id !== 'MMD-STAGING-CURRENT-01') {
      return reply(503, {error:'qa_profile_unavailable'});
    }
    const reason = personalMainDenial({memberExists:data.member_exists, memberId:String(data.member_id || '').trim().slice(0,160),
      lineUserId:account.subject, memberProfile:serializeCustomer360Profile(data.profile)});
    return reason ? reply(401,{allowed:false,reason}) : reply(200,{allowed:true});
  } catch {
    return reply(503,{error:'qa_read_unavailable'});
  }
}
