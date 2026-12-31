// QA-only proof store. It is deliberately unusable without an authoritative
// server-side account-epoch reader; a browser cookie alone is not an epoch.
const prefix='qa-tmib-handoff/v1/';
const hex=bytes=>Array.from(bytes,b=>b.toString(16).padStart(2,'0')).join('');
const digest=async value=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))));
const subjectOk=value=>typeof value==='string' && /^U[0-9a-f]{32}$/i.test(value);
const sourceOk=value=>value && typeof value.accountKey==='string' && value.accountKey.length>0 &&
  typeof value.fixtureId==='string' && value.fixtureId.length>0 &&
  typeof value.epochRef==='string' && /^[a-f0-9]{64}$/.test(value.epochRef);
const enabled=env=>env?.QA_ENABLED==='true' && env?.PRIVATE_HANDOFF_QA==='true' && !!env.QA_STORAGE;
const ticketKey=hash=>prefix+'proof/'+hash;
const bindingKey=hash=>prefix+'binding/'+hash;
const cookieValue=input=>{
  const line=typeof input==='string'?input:input?.headers?.get('cookie')||'';
  const matches=[...line.matchAll(/(?:^|;\s*)__Host-mmd_liff_session=([a-f0-9]{64})(?=;|$)/g)];
  return matches.length===1?matches[0][1]:null;
};

export function createQaTmibProofStore({isCurrent, now=Date.now}) {
  if(typeof isCurrent!=='function') throw Error('authoritative QA account epoch reader required');
  async function read(env,key) {
    const obj=await env.QA_STORAGE.get(key);
    if(!obj?.etag) return null;
    const row=await obj.json();
    return row && typeof row==='object'?{row,etag:obj.etag}:null;
  }
  async function valid(env,row,subject) {
    return !!row && subjectOk(subject) && sourceOk(row.source) &&
      Number.isFinite(row.expiresAt) && row.expiresAt>now() &&
      row.subjectHash===await digest(subject) && await isCurrent(env,row.source,subject)===true;
  }
  async function issue(env,source,subject) {
    if(!enabled(env) || !sourceOk(source) || !subjectOk(subject) ||
       await isCurrent(env,source,subject)!==true) return null;
    const token=hex(crypto.getRandomValues(new Uint8Array(32)));
    const key=ticketKey(await digest(token));
    const row={phase:'issued',source:{browserHash:source.browserHash,accountKey:source.accountKey,fixtureId:source.fixtureId,epochRef:source.epochRef},
      subjectHash:await digest(subject),expiresAt:now()+60000};
    const stored=await env.QA_STORAGE.put(key,JSON.stringify(row),{onlyIf:{etagDoesNotMatch:'*'}});
    if(!stored || await isCurrent(env,row.source,subject)!==true) return null;
    return token;
  }
  async function consume(env,token,subject) {
    if(!enabled(env) || !/^[a-f0-9]{64}$/.test(token||'')) return null;
    const key=ticketKey(await digest(token)), item=await read(env,key);
    if(!item || item.row.phase!=='issued' || !await valid(env,item.row,subject)) return null;
    const row={...item.row,phase:'consumed'};
    const won=await env.QA_STORAGE.put(key,JSON.stringify(row),{onlyIf:{etagMatches:item.etag}});
    if(!won || !await valid(env,row,subject)) return null;
    return {subject,key};
  }
  async function bindTarget(env,proof,cookie,subject) {
    if(!enabled(env) || !proof || proof.subject!==subject ||
       typeof proof.key!=='string' || !proof.key.startsWith(prefix+'proof/')) return null;
    const value=cookieValue(cookie), item=await read(env,proof.key);
    if(!/^[a-f0-9]{64}$/.test(cookie?.targetHash) || !item || item.row.phase!=='consumed' || !await valid(env,item.row,subject)) return null;
    const targetHash=cookie.targetHash, row={...item.row,phase:'bound',targetHash,expiresAt:now()+600000};
    const bound=await env.QA_STORAGE.put(proof.key,JSON.stringify(row),{onlyIf:{etagMatches:item.etag}});
    if(!bound) return null;
    const index=await env.QA_STORAGE.put(bindingKey(targetHash),JSON.stringify({proofKey:proof.key}),
      {onlyIf:{etagDoesNotMatch:'*'}});
    if(!index || !await valid(env,row,subject)) return null;
    return {targetHash};
  }
  async function verifyBoundSession(env,input,subject) {
    if(!enabled(env) || !subjectOk(subject)) return false;
    const raw=cookieValue(input);
    const targetHash=raw?await digest(raw):input?.targetHash;
    if(!/^[a-f0-9]{64}$/.test(targetHash||'')) return false;
    const index=await read(env,bindingKey(targetHash));
    const proofKey=index?.row?.proofKey;
    if(typeof proofKey!=='string' || !proofKey.startsWith(prefix+'proof/')) return false;
    const item=await read(env,proofKey);
    return !!item && item.row.phase==='bound' && item.row.targetHash===targetHash && await valid(env,item.row,subject);
  }
  return {issue,consume,bindTarget,verifyBoundSession};
}
