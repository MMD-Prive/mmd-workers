// Internal QA service only. Keep the Modeling switcher's existing allowlist.
// evidence-core.mjs is the existing read-only evidence aggregator from git.
import core from './evidence-core.mjs';
const reply=(status,data={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const member=url.searchParams.get('memberId');
    const binding=request.headers.get('x-mmd-account-binding');
    if (url.origin!=='https://care-back-evidence.internal' || url.pathname!=='/v1/member/evidence' ||
        url.searchParams.size!==1 || !/^CB_QA_(eligible|applied|review)$/.test(member) ||
        !/^[a-f0-9]{64}$/.test(binding)) return reply(404);
    if (request.method!=='GET') return reply(405);

    // Bind to the same response bytes consumed by the core. Never look up
    // a second member or use a separate, potentially stale expiry read.
    const source={};
    function capture(name) {
      return {async fetch(r) {
        const res=await env[name].fetch(r);
        if (res.ok) {
          const data=await res.clone().json();
          if (data?.memberId===member) source[name]=data;
        }
        return res;
      }};
    }
    const res=await core.fetch(request,{
      MEMBER_HISTORY:capture('MEMBER_HISTORY'),
      CAMPAIGN_GRANTS:capture('CAMPAIGN_GRANTS'),
      VERIFIED_PREMIUM_EVIDENCE:capture('VERIFIED_PREMIUM_EVIDENCE'),
    });
    const history=source.MEMBER_HISTORY;
    if (history?.complete!==true || history.binding!==binding) return reply(403);
    if (!res.ok || !source.CAMPAIGN_GRANTS || !source.VERIFIED_PREMIUM_EVIDENCE) return reply(503);
    const data=await res.json();
    const p=data.premium90;
    const grants=source.CAMPAIGN_GRANTS;
    const receipt=grants.premium90?.receipt;
    if ([grants.onePlusOne,grants.premium90].some(g=>g?.memberId!==undefined && g.memberId!==member) ||
        (receipt && (p.grantState!=='applied' || receipt.memberId!==member)) ||
        (p.entitlement && p.entitlement.memberId!==member) ||
        (p.evidence && (!Array.isArray(p.evidence) || p.evidence.some(row=>row?.memberId!==member))))
      return reply(403);
    if (receipt) {
      const {memberId,campaign,paymentRef,entitlementId,revision,before,after}=receipt;
      p.receipt={memberId,campaign,paymentRef,entitlementId,revision,before,after};
    }
    p.evidenceSourcesReady=true;
    return reply(200,{...data,accountChecked:true,accountExpiry:history.expiry});
  }
};
