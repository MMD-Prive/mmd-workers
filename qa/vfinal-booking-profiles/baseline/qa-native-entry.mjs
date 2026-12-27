import { WorkerEntrypoint } from 'cloudflare:workers';
import native from './model-console-live-entrypoint.js';
import {createVFinalLineQaEntry} from './vfinal-line-qa-entry.mjs';
export * from './model-console-live-entrypoint.js';
const handle = createVFinalLineQaEntry(native);
export class VFinalNativeQa extends WorkerEntrypoint {
  fetch(request) {
    const env = this.env;
    return handle(request, {
      VFINAL_QA_TRUST_FIXTURE: {async fetch(req) {
 const url=new URL(req.url);
 const id=url.searchParams.get('filterByFormula')?.match(/=(?:'|")(U[a-f0-9]{32})(?:'|")$/i)?.[1];
 if(!id||req.method!=='GET'||url.pathname!=='/v0/qa_local_only/QA_MARKERS'||await env.VFINAL_QA_AUTHORITY.allowsCuratedSubject(id)!==true) return new Response(null,{status:403});
 // Returning QA fixture has no protected name marker.
 return Response.json({records:[]});
 }},
 VFINAL_QA_AUTHORITY: env.VFINAL_QA_AUTHORITY,
      VFINAL_QA_SESSIONS: env.VFINAL_QA_SESSIONS,
      VFINAL_QA_MEMBER_RESOLVER: curatedReader(env,"__CURATED_SUBJECT__"),
      VFINAL_QA_RESOLVER_SECRET: env.MEMBER_STATUS_RESOLVER_SECRET,
      VFINAL_QA_LINE_SESSION_SECRET: env.VFINAL_QA_LINE_SESSION_SECRET,
    }, this.ctx);
  }
}
export default native;
function curatedReader(env, fixture) {
  const routes = new Map([
    ['https://mmd-auth-worker.internal/__internal/member-status/resolve','liff_identity_resolution'],
    ['https://mmd-auth-worker.internal/__internal/member-profile/read','liff_member_profile_read']
  ]);
  return { async fetch(req) {
    const deny = () => new Response(null,{status:403});
    if (req.method !== 'POST' || !routes.has(req.url)) return deny();
    const data = await req.json().catch(()=>null);
    if (data?.purpose !== routes.get(req.url) || !/^U[a-f0-9]{32}$/i.test(data.line_user_id) ||
        await env.VFINAL_QA_AUTHORITY.allowsCuratedSubject(data.line_user_id) !== true) return deny();
    const headers = new Headers(req.headers);
    headers.delete('content-length');
    return env.MEMBER_STATUS_RESOLVER.fetch(new Request(req.url,{
      method:'POST', redirect:'manual', headers,
      body:JSON.stringify({line_user_id:fixture,purpose:data.purpose})
    }));
  }};
}
