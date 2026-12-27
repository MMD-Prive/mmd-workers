import test from 'node:test';
import assert from 'node:assert/strict';
import {configDecisionA, fingerprintOf, NEXT_LV_FLAG} from './kenji-care-back-decision-a.mjs';

const base=[
  {name:'AIRTABLE_TABLE_CLIENTS_ID',type:'plain_text',text:'tblVv58TCbwh5j1fS'},
  {name:'KENJI_LINE_REPLY_CATEGORY_MODE',type:'plain_text',text:'approved_qa_promo'},
  {name:'LINE_AUTO_REPLY_ENABLED',type:'plain_text',text:'true'},
  {name:'ADMIN_TEST_KEY',type:'secret_text'},
  {name:'KENJI_MODEL_DEDUPE',type:'durable_object_namespace',class_name:'KenjiModelIdempotency',namespace_id:'5587cbe8f6e148d5969678c5ff1045db'},
];
const runtime={compatibility_date:'2026-07-02',compatibility_flags:[],usage_model:'standard'};
const flag={name:NEXT_LV_FLAG,type:'plain_text',text:'true'};
const clone=x=>JSON.parse(JSON.stringify(x));
function fixture({extraSettings=[],versionBindings=base,settingsBindings}={}) {
  const settings={...runtime,placement:{},observability:{enabled:true},logpush:false,tail_consumers:[],
    bindings:settingsBindings??[...clone(versionBindings),...extraSettings]};
  const version={resources:{bindings:clone(versionBindings),script_runtime:clone(runtime)}};
  const live=fingerprintOf(settings);
  const candidate=fingerprintOf({...settings,bindings:clone(versionBindings)});
  return {settings,version,pins:{live_settings_projection_sha256:live,candidate_settings_projection_sha256:candidate,expected_flags:{}}};
}

test('accepts settings = active version + Next LV flag (Decision A)', () => {
  const f=fixture({extraSettings:[flag]});
  assert.doesNotThrow(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('rejects when the Next LV flag is present in the candidate version', () => {
  const f=fixture({extraSettings:[flag]});
  f.version.resources.bindings.push(clone(flag));
  assert.throws(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('rejects when settings lack the Next LV flag entirely', () => {
  const f=fixture({});
  assert.throws(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('rejects plain-text value drift between settings and active version', () => {
  const f=fixture({extraSettings:[flag]});
  f.version.resources.bindings[1].text='approved_qa_only';
  assert.throws(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('rejects an unexpected extra binding beyond the Next LV flag', () => {
  const f=fixture({extraSettings:[flag,{name:'UNEXPECTED_FLAG',type:'plain_text',text:'true'}]});
  assert.throws(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('rejects when the live settings pin does not match', () => {
  const f=fixture({extraSettings:[flag]});
  f.pins.live_settings_projection_sha256='0'.repeat(64);
  assert.throws(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('rejects when the candidate pin does not match', () => {
  const f=fixture({extraSettings:[flag]});
  f.pins.candidate_settings_projection_sha256='0'.repeat(64);
  assert.throws(()=>configDecisionA(f.settings,f.version,f.pins));
});

test('fails closed when the manifest has no Decision A pins yet', () => {
  const f=fixture({extraSettings:[flag]});
  assert.throws(()=>configDecisionA(f.settings,f.version,{expected_flags:{}}));
});
