import test from 'node:test';
import assert from 'node:assert/strict';
import {buildExplicitInheritRequest,validateExplicitInheritRequest,explicitUploadTarget} from './kenji-care-back-explicit-inherit.mjs';

const BASE='b4ea9d5a-dfc4-4769-951f-bc1ca3f0c20c';
const MAIN='guide-notification-entry.js';
const active=[
  {name:'AIRTABLE_TABLE_CLIENTS_ID',type:'plain_text',text:'tblVv58TCbwh5j1fS'},
  {name:'LINE_CHANNEL_ACCESS_TOKEN',type:'secret_text'},
  {name:'KENJI_MODEL_DEDUPE',type:'durable_object_namespace'},
];
const ctx={baselineVersionId:BASE,activeBindings:active,candidateMainModule:MAIN};
const good=()=>buildExplicitInheritRequest({baselineVersionId:BASE,activeBindings:active,candidateMainModule:MAIN});

test('builds inherit-only bindings pinned to the baseline version', () => {
  const r=good();
  assert.equal(r.target,explicitUploadTarget());
  assert.ok(r.metadata.bindings.every(b=>b.type==='inherit'&&b.version_id===BASE));
  assert.equal(r.metadata.bindings.length,3);
  assert.equal(validateExplicitInheritRequest(r,ctx),true);
});

test('refuses deploy=true at build time', () => {
  assert.throws(()=>buildExplicitInheritRequest({baselineVersionId:BASE,activeBindings:active,candidateMainModule:MAIN,deploy:true}));
});

test('refuses a non-UUID baseline (no latest fallback)', () => {
  assert.throws(()=>buildExplicitInheritRequest({baselineVersionId:'latest',activeBindings:active,candidateMainModule:MAIN}));
});

test('refuses if the Next LV flag is among the candidate bindings', () => {
  assert.throws(()=>buildExplicitInheritRequest({baselineVersionId:BASE,activeBindings:[...active,{name:'MY_MMD_PRODUCTION_NEXT_LV_ENABLED',type:'plain_text'}],candidateMainModule:MAIN}));
});

test('validator rejects wrong source version', () => {
  const r=good();r.metadata.bindings[0].version_id='417e0c78-11f1-4d13-95ea-93a727537dea';
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects latest fallback', () => {
  const r=good();r.metadata.bindings[1].version_id='latest';
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects a missing binding', () => {
  const r=good();r.metadata.bindings.pop();
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects an unexpected binding', () => {
  const r=good();r.metadata.bindings.push({name:'EXTRA',type:'inherit',version_id:BASE});
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects deploy=true in the request', () => {
  const r=good();r.query.deploy='true';
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects an embedded secret or plain value', () => {
  const r=good();r.metadata.bindings[1].text='s3cr3t';
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects a non-inherit type for a secret', () => {
  const r=good();r.metadata.bindings[1].type='secret_text';
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});

test('validator rejects a wrong main module', () => {
  const r=good();r.metadata.main_module='other.js';
  assert.throws(()=>validateExplicitInheritRequest(r,ctx));
});
