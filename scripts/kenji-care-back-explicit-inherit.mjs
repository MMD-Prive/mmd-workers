// Local-only request builder and validator for explicit version inheritance.
// Nothing here performs network I/O. The schema of the Workers Versions (beta)
// upload body is not verified against a live response, so this module only
// builds and checks the intended request; it must not be sent without review.
import assert from 'node:assert/strict';
import {NEXT_LV_FLAG} from './kenji-care-back-decision-a.mjs';

export const ACCOUNT_ID='b176eda1172b741fd2e58904cc9d77c5';
export const WORKER_ID='0879743e79f14eb1999a93cabe328397';
const uuid=/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

export function explicitUploadTarget(){
  return `/accounts/${ACCOUNT_ID}/workers/workers/${WORKER_ID}/versions?deploy=false`;
}

// bindings: the 113 active-version rows (name, type, plus non-secret value fields).
// Every row becomes an inherit binding pinned to baselineVersionId. No 'latest'.
export function buildExplicitInheritRequest({baselineVersionId, activeBindings, candidateMainModule, deploy=false}){
  assert.match(baselineVersionId,uuid,'baseline must be a concrete version UUID');
  assert.equal(deploy,false,'deploy must be false for upload-only');
  assert.ok(!activeBindings.some(b=>b.name===NEXT_LV_FLAG),'Next LV flag must not be part of the candidate');
  const bindings=activeBindings.map(b=>({name:b.name,type:'inherit',version_id:baselineVersionId}));
  return {target:explicitUploadTarget(),query:{deploy:'false'},
    metadata:{main_module:candidateMainModule,bindings,annotations:{'workers/triggered_by':'explicit_version_inherit'}}};
}

// Fail-closed validation of a built request against the expected baseline and binding set.
export function validateExplicitInheritRequest(req,{baselineVersionId,activeBindings,candidateMainModule}){
  assert.equal(req.target,explicitUploadTarget(),'wrong target');
  assert.equal(req.query.deploy,'false','deploy=true is not allowed');
  assert.equal(req.metadata.main_module,candidateMainModule,'wrong main module');
  const b=req.metadata.bindings;
  assert.equal(b.length,activeBindings.length,'binding count drift');
  const want=new Map(activeBindings.map(x=>[x.name,x]));
  const seen=new Set();
  for(const row of b){
    assert.equal(row.type,'inherit',`non-inherit binding ${row.name}`);
    assert.notEqual(row.version_id,'latest','fallback to latest is forbidden');
    assert.equal(row.version_id,baselineVersionId,`wrong source version for ${row.name}`);
    assert.ok(want.has(row.name),`unexpected binding ${row.name}`);
    assert.ok(!seen.has(row.name),`duplicate binding ${row.name}`);
    seen.add(row.name);
    assert.ok(!('text' in row)&&!('value' in row),`embedded value for ${row.name}`);
  }
  for(const name of want.keys()) assert.ok(seen.has(name),`missing binding ${name}`);
  assert.ok(!seen.has(NEXT_LV_FLAG),'Next LV flag present');
  return true;
}
