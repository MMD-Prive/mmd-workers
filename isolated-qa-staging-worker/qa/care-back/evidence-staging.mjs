// Internal QA service only. Keep the Modeling switcher's existing allowlist.
// evidence-core.mjs is the existing read-only evidence aggregator from git.
import core from './evidence-core.mjs';
const reply=(status,data={})=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});

// Only the two existing QA receipt owners (qa-linked-receipt.mjs).
// The original Modeling-only fixtures remain separately addressable.
const receiptOwners = new Set([
  '688b712069f8b5406c4ba5a207d62c6bf8532eb1e81033c438276d388414f336',
  '69eaccfa5fb90f284ef0f4321814435de4dc271b31ed18a14b5cd0eed2b28804',
]);
async function approved(member) {
  if (/^CB_QA_(eligible|applied|review)$/.test(member)) return true;
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(member || '')) return false;
  const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(member));
  return receiptOwners.has(Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join(''));
}

export default {
  async fetch(request,env) {
    const url=new URL(request.url);
    const member=url.searchParams.get('memberId');
    const binding=request.headers.get('x-mmd-account-binding');
    if (url.origin!=='https://care-back-evidence.internal' || url.pathname!=='/v1/member/evidence' ||
        url.searchParams.size!==1 || !await approved(member) ||
        !/^[a-f0-9]{64}$/.test(binding)) return reply(404);
    if (request.method!=='GET') return reply(405);

    // Bind to the same response bytes consumed by the core. Never look up
    // a second member or use a separate, potentially stale expiry read.
    const source={};
    const missing=new Set();
    function capture(name) {
      return {async fetch(r) {
        const res=await env[name].fetch(r);
        if (res.status===404) missing.add(name);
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
    // Only the two approved QA receipt owners have a separate, synthetic
    // 1+1 history at the gateway. Never substitute it for partial or denied data.
    if (missing.size===3 && !member.startsWith('CB_QA_'))
      return reply(404,{code:'qa_owner_sources_absent'});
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
