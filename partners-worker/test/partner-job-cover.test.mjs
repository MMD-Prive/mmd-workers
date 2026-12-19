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

test('same model retains two separate Bangkok job time ranges with no portrait on Partner job cards',()=>{
  const {context,target}=render([{model_record_id:modelId,image_url:'https://example.test/scoped.jpg'}],{[modelId]:'blob:approved'});
  context.renderMissionJobs([later,first]);
  assert.doesNotMatch(target.innerHTML,/data-job-cover|scoped\.jpg|blob:approved|<img/);
  assert.ok(target.innerHTML.indexOf('job-first')<target.innerHTML.indexOf('job-later'));
  assert.match(target.innerHTML,/19:30[\s\S]*ถึง 21:30[\s\S]*15:00[\s\S]*ถึง 17:00/);
  assert.doesNotMatch(operations,/data-job-cover/);
});
