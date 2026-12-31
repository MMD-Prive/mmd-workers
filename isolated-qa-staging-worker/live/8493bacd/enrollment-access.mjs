const issuer='https://malemodel-bkk.cloudflareaccess.com';
function decode(value) {
  return Uint8Array.from(atob(value.replace(/-/g,'+').replace(/_/g,'/')),c=>c.charCodeAt(0));
}
export async function authorizeEnrollmentOwner(request,env,transport=fetch,report=()=>{}) {
  const deny=reason=>{report(reason);return false;};
  const assertion=request.headers.get('Cf-Access-Jwt-Assertion') ||
    request.headers.get('Cookie')?.match(/(?:^|;\s*)CF_Authorization=([^;]+)/)?.[1];
  const audience=env.QA_PRIVATE_STANDARD_ACCESS_AUD;
  const owner=env.QA_PRIVATE_STANDARD_OWNER_EMAIL;
  if(!audience || !owner) return deny('owner_config_missing');
  if(!assertion) return deny('access_assertion_missing');
  let exceptionStep='access_jwt_decode_exception';
  try {
    const pieces=assertion.split('.');
    if(pieces.length!==3) return deny('access_assertion_malformed');
    const [header,payload,signature]=pieces;
    const read=value=>JSON.parse(new TextDecoder().decode(decode(value)));
    const {alg,kid}=read(header);
    const claims=read(payload), now=Date.now()/1000;
    exceptionStep='access_jwt_claims_exception';
    if(alg!=='RS256' || !kid) return deny('access_jwt_header_invalid');
    if(claims.iss!==issuer) return deny('access_issuer_mismatch');
    if(!Array.isArray(claims.aud) || !claims.aud.includes(audience)) return deny('access_audience_mismatch');
    if(!Number.isFinite(claims.exp) || claims.exp<=now) return deny('access_expired');
    if(claims.nbf!=null && (!Number.isFinite(claims.nbf)||claims.nbf>now)) return deny('access_not_yet_valid');
    if(claims.email?.toLowerCase()!==owner.toLowerCase()) return deny('access_owner_mismatch');
    exceptionStep='access_keys_fetch_exception';
    const signal=AbortSignal.timeout(5000);
    let response;
    try {
      response=await transport(issuer+'/cdn-cgi/access/certs',{redirect:'manual',signal});
    } catch(error) {
      if (signal.aborted || error?.name==='TimeoutError') return deny('access_keys_timeout');
      return deny('access_keys_fetch_exception');
    }
    if(response.status>=300 && response.status<400) return deny('access_keys_redirect_rejected');
    if(!response.ok) return deny('access_keys_http_error');
    exceptionStep='access_keys_read_exception';
    const {keys}=await response.json();
    const jwk=keys?.find(key=>key.kid===kid && key.kty==='RSA');
    if(!jwk) return deny('access_signing_key_missing');
    const algorithm={name:'RSASSA-PKCS1-v1_5',hash:'SHA-256'};
    exceptionStep='access_key_import_exception';
    const key=await crypto.subtle.importKey('jwk',jwk,algorithm,false,['verify']);
    exceptionStep='access_signature_verify_exception';
    const valid=await crypto.subtle.verify(algorithm,key,decode(signature),new TextEncoder().encode(header+'.'+payload));
    return valid || deny('access_signature_invalid');
  } catch { return deny(exceptionStep); }
}
