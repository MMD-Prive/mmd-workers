// Local adapter only. Mount only behind the existing verified Owner guard.
// Dependencies are server-side closures, never request data. No default signer,
// route registration, credential, or fallback from display-state projections.
const path = '/internal/ceo/kenji-control/readback/3318';
const fixed = {
  worker:'member-dashboard-chat-worker', repository:'MMD-Prive/mmd-workers',
  baseline_version:'f2564c73-1ab2-44db-ad00-1be2631d3773',
  source_merge_sha:'97c9fa8909418fcb60420a8cf268c72ae1652961',
  candidate_sha256:'7c8cb9af6da14c4888017ac79bb720b4d6c29ede1e57612ab97472362713cbb4'
};
export const issuerURL = 'https://mmdbkk.com'+path;
const reply=(status,data)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store'}});
export async function issueOwnerEvidence(req, deps) {
  const url=new URL(req.url);
  if(url.origin+url.pathname!==issuerURL) return reply(404,{error:'not_found'});
  if(req.method!=='GET') return reply(405,{error:'get_only'});
  try {
    // Machine access is a separate, scope-only authorization. Never impersonate
    // an Owner or fall back to an Owner session for a rejected bearer.
    const machine=req.headers.has('authorization');
    if(machine ? req.headers.has('cookie') || await deps.authorizeWorkflowRead?.(req)!==true :
      (await deps.authenticateOwner?.(req))?.role!=='owner') return reply(403,{error:'read_authorization_required'});
    const q=url.searchParams;
    const fields=[...Object.keys(fixed),'workflow_sha','run_id','nonce'];
    if(q.size!==fields.length || fields.some(k=>q.getAll(k).length!==1) ||
       Object.entries(fixed).some(([k,v])=>q.get(k)!==v) ||
       !/^[a-f0-9]{40}$/.test(q.get('workflow_sha')) || !/^[1-9][0-9]{0,19}$/.test(q.get('run_id')) ||
       !/^[a-f0-9]{64}$/.test(q.get('nonce'))) return reply(400,{error:'invalid_context'});
    // Timestamp precedes both uncached reads, not the later signing operation.
    const observed_at_ms=Date.now();
    const [row,overlay]=await Promise.all([
      deps.readLatestRawControl('model_keyword_auto_reply'),
      deps.readEffectiveOverlayBytes(fixed.worker)
    ]);
    if(row?.scope!=='model_keyword_auto_reply' || !['enabled','disabled'].includes(row.enabled_state) ||
       !Number.isSafeInteger(row.version) || row.version<1 ||
       !(overlay instanceof Uint8Array) || !overlay.length) throw Error();
    const digest=new Uint8Array(await crypto.subtle.digest('SHA-256',overlay));
    const overlay_sha256=Array.from(digest,x=>x.toString(16).padStart(2,'0')).join('');
    const payload=JSON.stringify({schema:'kenji-owner-runtime-readback-v1',...fixed,
      nonce:q.get('nonce'), workflow_sha:q.get('workflow_sha'),run_id:q.get('run_id'),observed_at_ms,overlay_sha256,
      model_keyword_auto_reply:{enabled:row.enabled_state==='enabled',version:row.version}});
    const sig=await deps.signEd25519(new TextEncoder().encode(payload));
    if(!(sig instanceof Uint8Array) || sig.length!==64) throw Error();
    return reply(200,{payload,signature:btoa(String.fromCharCode(...sig)).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'')});
  } catch { return reply(503,{error:'owner_evidence_unavailable'}); }
}
