import {createPublicKey, randomBytes, verify} from 'node:crypto';

// Deliberately unprovisioned. Only pin an Owner-approved, server-issued
// readback contract here, never a workflow input, screenshot or Owner cookie.
export const reviewedPolicy = null;
const fail = reason => ({verified:false, reason});
export async function readOwnerState({policy=reviewedPolicy, context, request=fetch, clock=Date.now, getReadToken}) {
  if (!policy) return fail('owner_readback_contract_not_provisioned');
  try {
    const url = new URL(policy.url);
    if (url.origin !== 'https://mmdbkk.com' || url.username || url.password || url.search || url.hash ||
        !url.pathname.startsWith('/internal/') || !/^[0-9a-f]{64}$/.test(policy.overlay_sha256) ||
        typeof policy.kill_enabled !== 'boolean' || !Number.isSafeInteger(policy.kill_version) || policy.kill_version < 0)
      return fail('invalid_owner_policy');
    const key=createPublicKey(policy.issuer_public_key);
    if(key.asymmetricKeyType!=='ed25519') return fail('invalid_owner_policy');
    for(const [field,value] of Object.entries(context)){
      if(typeof value!=='string'||!value) return fail('missing_run_context');
      url.searchParams.set(field,value);
    }
    const nonce=randomBytes(32).toString('hex');
    url.searchParams.set('nonce',nonce);
    const headers={accept:'application/json'};
    if(getReadToken){
      if(url.pathname!=='/internal/ceo/kenji-control/readback/3318') return fail('invalid_owner_policy');
      const token=await getReadToken('urn:mmd:kenji:3318:owner-evidence:read');
      if(typeof token!=='string'||!/^[A-Za-z0-9_.-]{1,16384}$/.test(token)) return fail('owner_read_token_unavailable');
      headers.authorization='Bearer '+token;
    }
    const res=await request(url,{method:'GET',redirect:'error',credentials:'omit',cache:'no-store',
      headers,signal:AbortSignal.timeout(10000)});
    if(res.status!==200) return fail('owner_readback_denied_or_unavailable');
    const envelope=await res.json();
    if (typeof envelope.payload!=='string'||envelope.payload.length>8192||
        typeof envelope.signature!=='string'|| !/^[A-Za-z0-9_-]{86}$/.test(envelope.signature) ||
        !verify(null,Buffer.from(envelope.payload),key,Buffer.from(envelope.signature,'base64url')))
      return fail('invalid_owner_signature');
    const p=JSON.parse(envelope.payload);
    if(p.schema!=='kenji-owner-runtime-readback-v1'||p.nonce!==nonce||
      Object.entries(context).some(([k,v])=>p[k]!==v)) return fail('wrong_owner_readback_context');
    const now=clock();
    if(!Number.isSafeInteger(p.observed_at_ms)||p.observed_at_ms>now||now-p.observed_at_ms>60000)
      return fail('stale_owner_readback');
    if(p.overlay_sha256!==policy.overlay_sha256 || p.model_keyword_auto_reply?.enabled!==policy.kill_enabled ||
       p.model_keyword_auto_reply?.version!==policy.kill_version) return fail('owner_runtime_drift');
    return {verified:true,overlay_sha256:p.overlay_sha256,kill_enabled:policy.kill_enabled,
      kill_version:policy.kill_version,observed_at_ms:p.observed_at_ms};
  } catch { return fail('owner_readback_invalid_or_unavailable'); }
}
