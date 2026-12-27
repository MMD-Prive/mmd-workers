// Decision A (owner, 2026-12-09): candidate = active version bindings (113).
// Live settings carry one extra binding (MY_MMD_PRODUCTION_NEXT_LV_ENABLED) that the
// active version does not have. Next LV stays OFF because the candidate must not
// carry that binding. Two fingerprints are pinned separately and never conflated.
// Standalone module: does not modify kenji-care-back-upload.mjs.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';

export const NEXT_LV_FLAG='MY_MMD_PRODUCTION_NEXT_LV_ENABLED';
const sha=x=>createHash('sha256').update(x).digest('hex');
const stable=x=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?
  Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
const canon=x=>JSON.stringify(stable(x));
const project=b=>b.map(x=>['secret_text','secret_key'].includes(x.type)?{type:x.type,name:x.name}:x).sort((a,b)=>a.name.localeCompare(b.name));
export const fingerprintOf=projection=>sha(canon({bindings:project(projection.bindings),
  compatibility_date:projection.compatibility_date,compatibility_flags:projection.compatibility_flags??[],
  usage_model:projection.usage_model,placement:projection.placement??null,observability:projection.observability??null,
  logpush:projection.logpush??null,tail_consumers:projection.tail_consumers??[]}));

export function configDecisionA(s,v,p) {
  assert.ok(p&&p.live_settings_projection_sha256&&p.candidate_settings_projection_sha256,'Decision A pins missing (fail-closed)');
  const flagRows=s.bindings.filter(b=>b.name===NEXT_LV_FLAG);
  assert.equal(flagRows.length,1,'live settings must contain exactly one Next LV binding');
  assert.equal(flagRows[0].type,'plain_text');
  const liveWithout=s.bindings.filter(b=>b.name!==NEXT_LV_FLAG);
  assert.equal(canon(project(liveWithout)),canon(project(v.resources.bindings)),'active version bindings drift from settings (excluding Next LV flag)');
  assert.ok(!v.resources.bindings.some(b=>b.name===NEXT_LV_FLAG),'Next LV flag must be absent from the candidate (Next LV OFF)');
  for(const k of ['compatibility_date','compatibility_flags','usage_model'])
    assert.equal(canon(s[k]??[]),canon(v.resources.script_runtime[k]??[]));
  assert.equal(fingerprintOf(s),p.live_settings_projection_sha256,'live settings fingerprint drift');
  assert.equal(fingerprintOf({...s,bindings:liveWithout}),p.candidate_settings_projection_sha256,'candidate projection fingerprint drift');
  for(const [k,value] of Object.entries(p.expected_flags??{})){
    const matches=v.resources.bindings.filter(b=>b.name===k);
    assert.equal(matches.length,1);assert.equal(matches[0].type,'plain_text');assert.equal(matches[0].text,value);
  }
  return true;
}
