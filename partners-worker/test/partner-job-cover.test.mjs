import fs from 'node:fs';
import vm from 'node:vm';
import test from 'node:test';
import assert from 'node:assert/strict';

const source = fs.readFileSync(new URL('../src/partner-lvmax.ts', import.meta.url), 'utf8');
const operations = fs.readFileSync(new URL('../src/partner-operations.ts', import.meta.url), 'utf8');
const script = source.slice(source.indexOf('`')+1, source.indexOf('`;'));
const esc = v => String(v ?? '').replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
const timeZone = 'Asia/Bangkok';
const now = Date.parse('2026-12-19T18:00:00Z');
const JobDate = class extends Date {
  constructor(...args) { super(...(args.length ? args : [now])); }
  static now() { return now; }
};
function render(roster, covers={}) {
  const target={innerHTML:''};
  const context=vm.createContext({
    Date:JobDate, state:{data:{models:roster},modelCoverUrls:covers}, root:{},
    '$': () => target, esc, label: s => s, conflictFor: () => [],
    detailedJobCard: row => '<div data-row="'+esc(row.session_record_id)+'"></div>',
    dayKey: d => new Intl.DateTimeFormat('en-CA',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(d),
  });
  vm.runInContext(script,context);
  return {target,context};
}
const modelId = 'recFixtureModel01';
const common = {model_record_id:modelId,model_name:'Fixture Model',status:'pending',lifecycle_status:'pending'};
const later = {...common,session_record_id:'job-later',start_at:'2026-12-21T08:00:00Z',end_at:'2026-12-21T10:00:00Z'};
const first = {...common,session_record_id:'job-first',start_at:'2026-12-20T12:30:00Z',end_at:'2026-12-20T14:30:00Z'};

test('same model renders two independent chronological job cards, with roster cover and Bangkok time range',()=>{
  const {context,target}=render([{model_record_id:modelId,image_url:'https://example.test/scoped.jpg'}]);
  context.renderMissionJobs([later,first]);
  assert.equal((target.innerHTML.match(/data-job-cover=/g)||[]).length,2);
  assert.equal((target.innerHTML.match(/scoped\.jpg/g)||[]).length,2);
  assert.ok(target.innerHTML.indexOf('job-first')<target.innerHTML.indexOf('job-later'));
  assert.match(target.innerHTML,/19:30[\s\S]*ถึง 21:30[\s\S]*15:00[\s\S]*ถึง 17:00/);
});

test('does not apply a photo by display-name match or show unscoped cover; use exact roster id',()=>{
  const {context}=render([{model_record_id:'recDifferentModel',display_name:common.model_name,image_url:'https://example.test/unrelated.jpg'}],{[modelId]:'blob:unscoped'});
  const output=context.jobCard(first);
  assert.doesNotMatch(output,/data-job-cover|unrelated|unscoped/);
});

test('approved cover wins, and date-only start does not invent a time',()=>{
  const {context}=render([{model_record_id:modelId,image_url:'https://example.test/scoped.jpg'}],{[modelId]:'blob:approved'});
  const output=context.jobCard({...first,start_at:'2026-12-20'});
  assert.match(output,/blob:approved/);
  assert.doesNotMatch(output,/scoped\.jpg|lv-job-end/);
  assert.match(output,/รอยืนยันเวลา/);
});

test('approved cover hydration also targets each matching job thumbnail by exact model id',()=>{
  assert.match(operations,/dataset\.jobCover===a\.model_record_id/);
  assert.match(operations,/a\.approved_cover&&a\.preview_available/);
});
