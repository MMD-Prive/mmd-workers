// Supply a trusted JWT signature verifier that uses ONLY the GitHub Actions
// issuer's JWKS and RS256. Never use decoded but unverified token claims.
export const audience='urn:mmd:kenji:3318:owner-evidence:read';
const repo='MMD-Prive/mmd-workers';
const workflow=repo+'/.github/workflows/kenji-3318-release-preflight.yml@refs/heads/main';
export function workflowReader({verifyGitHubJWT,repositoryId,ownerId,approvedWorkflowSha,now=Date.now}) {
  return async req=>{
    try{
      if(!/^[1-9]\d*$/.test(repositoryId)||!/^[1-9]\d*$/.test(ownerId)||!/^[a-f0-9]{40}$/.test(approvedWorkflowSha))return false;
      const m=/^Bearer ([A-Za-z0-9_.-]{1,16384})$/.exec(req.headers.get('authorization')||'');
      if(!m||req.headers.has('cookie'))return false;
      const c=await verifyGitHubJWT(m[1],{issuer:'https://token.actions.githubusercontent.com',audience,algorithms:['RS256']});
      const q=new URL(req.url).searchParams, t=Math.floor(now()/1000);
      return c.iss==='https://token.actions.githubusercontent.com'&&c.aud===audience&&
        c.repository===repo&&c.repository_id===repositoryId&&c.repository_owner_id===ownerId&&
        c.sub==='repo:'+repo+':environment:mmd-production-mutation'&&c.environment==='mmd-production-mutation'&&
        c.event_name==='workflow_dispatch'&&c.actor==='mmdprive'&&c.ref==='refs/heads/main'&&
        c.workflow_ref===workflow&&c.workflow_sha===approvedWorkflowSha&&c.sha===approvedWorkflowSha&&
        q.get('workflow_sha')===approvedWorkflowSha&&c.run_id===q.get('run_id')&&c.run_attempt==='1'&&
        Number.isSafeInteger(c.iat)&&Number.isSafeInteger(c.exp)&&c.iat<=t&&c.exp>t;
    }catch{return false}
  };
}
