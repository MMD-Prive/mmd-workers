import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';
import { jobBoardCandidateReview } from '../src/job-board-candidate-review.js';

const ORIGIN = 'https://mmdbkk.com', JOB = 'JOB-20261214-4B0C9E512589', CLIENT = 'recBBBBBBBBBBBBBB';
const selected = { client_id: CLIENT, per_rename: 'ลูกค้า <img src=x onerror="alert(1)">', canonical_name: 'Client <script>unsafe()</script>',
  line_user_id: 'U' + 'a'.repeat(32), per_rename_authoritative: true, identity_status: 'canonical_client_linked', manual_public_only: false };
const binding = { record_id: 'recAAAAAAAAAAAAAA', request_id: 'req_owner_job_0123456789abcdef', canonical_client_id: CLIENT,
  per_rename: selected.per_rename, source_job_id: JOB, status: 'received', curated_source: {spec:'พิธีกร',budget:20000,start:'2030-12-15T18:00+07:00',area:'สาทร'}, url: '/internal/admin/my-mmd/your-request?q=req_owner_job_0123456789abcdef' };
const job = { id: JOB, updated_at: '2026-12-14T12:00:00.000Z', status: 'published', public: { world: 'public', listing_kind: 'job',
  title: 'งาน EN', compensation: '8,000 บาทถึงตัว', date: '15 ธันวาคม', time: '18:00', area: 'สาทร', required_appearance_profile: 'พิธีกร' } };
async function until(check) {
  for (let n = 0; n < 100; n++) { if (check()) return; await new Promise(resolve => setImmediate(resolve)); }
  assert.ok(check(), 'DOM state did not settle');
}
async function fixture({ focus, listing = job, context, lookup, create, candidatePages, curatedItem, matches = [], markup = jobBoardCandidateReview() } = {}) {
  const calls = [], errors = [], console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(markup, { url: ORIGIN + '/internal/admin/jobs/job-board?job_id=' + listing.id + (focus ? '&application_ref='+encodeURIComponent(focus) : ''), runScripts: 'dangerously', virtualConsole: console,
    beforeParse(window) { window.fetch = async (url, options = {}) => {
      assert.equal(options.credentials, 'same-origin'); const u = new URL(url, ORIGIN), body = options.body ? JSON.parse(options.body) : null;
      calls.push({ url: u.href, method: options.method || 'GET', body, serialized: options.body });
      if (u.pathname === '/v1/admin/jobs/broadcast/' + listing.id + '/candidates') { assert.equal(u.searchParams.get('page'),'1'); return Response.json({ ok: true, job: listing, ...(candidatePages?candidatePages(u.searchParams.get('cursor')):{candidates:[],next_cursor:null}) }); }
      if(u.pathname==='/v1/admin/jobs/broadcast' && u.searchParams.has('limit'))return Response.json({ok:true,jobs:[{...listing},{...listing,id:'JOB-OTHER'}],next_cursor:null});
      if(u.pathname==='/v1/admin/my-mmd/your-request' && u.searchParams.has('match_record')){
        assert.equal(u.searchParams.get('match_record'),binding.record_id);assert.equal(u.searchParams.get('job'),listing.id);
        return Response.json({ok:true,matches,next_cursor:null});
      }
      if(u.pathname==='/v1/admin/model-selections/curated'&&options.method==='GET'){
        assert.equal(u.searchParams.get('record_id'),binding.record_id);return Response.json({ok:true,item:curatedItem??null});
      }
      if (u.pathname === '/v1/admin/my-mmd/your-request' && options.method !== 'POST') {
        assert.equal(u.searchParams.get('owner_job'), listing.id);
        return context ? context({ calls, job: listing }) : Response.json({ ok: true, job: { ...listing, eligible: true }, binding: null,
          defaults: { spec: 'พิธีกร', area: 'สาทร', starts_at: null, budget_thb: null } });
      }
      assert.equal(options.method, 'POST'); assert.equal(options.redirect, 'error'); assert.equal(options.cache, 'no-store');
      if (u.pathname === '/v1/admin/clients/lineage-lookup') {
        assert.equal(body.canonical_only, true); assert.equal(body.allow_manual_fallback, false);
        return lookup ? lookup({ body, calls }) : Response.json({ ok: true, records: [selected], manual_fallback: false });
      }
      assert.equal(u.pathname, '/v1/admin/my-mmd/your-request');
      assert.equal(body.action, 'create_owner_job_request');
      return create ? create({ body, calls }) : Response.json({ ok: true, binding, idempotent: false }, { status: 201 });
    }; } });
  const q = selector => dom.window.document.querySelector(selector);
  await until(() => !q('#jb-entry-settings').hidden);
  const input = (selector, value) => { const el = q('#jb-owner-request ' + selector); el.value = value; el.dispatchEvent(new dom.window.Event('input', { bubbles: true })); };
  const submit = selector => q(selector).onsubmit(new dom.window.Event('submit', { cancelable: true }));
  const open = async () => { q('#jb-owner-request').open = true; q('#jb-owner-request').dispatchEvent(new dom.window.Event('toggle')); await until(() => !q('[data-owner-status]').textContent.startsWith('กำลังตรวจ')); };
  const search = async () => { input('[name=client_query]', 'ลูกค้า'); await submit('[data-client-search]'); };
  const fill = async () => {
    await search(); q('[name=jb-owner-client]').click(); input('[name=budget_thb]', '20000'); input('[name=starts_at]', '2030-12-15T18:00');
    q('[data-owner-confirmed]').click();
  };
  const creations = () => calls.filter(call => call.body?.action === 'create_owner_job_request');
  return { dom, q, calls, errors, input, submit, open, search, fill, creations };
}

test('owner binding stays collapsed and read-only until opened; customer money and time never come from applicant compensation', async () => {
  const f = await fixture(); try {
    assert.equal(f.q('#jb-owner-request').hidden, false); assert.equal(f.q('#jb-owner-request').open, false);
    assert.equal(f.calls.length, 1); assert.match(f.calls[0].url, /\/candidates\?page=1&owner_review=1$/);
    await f.open(); assert.equal(f.calls.length, 2);
    assert.equal(f.q('[name=spec]').value, 'พิธีกร'); assert.equal(f.q('#jb-owner-request [name=area]').value, 'สาทร');
    assert.equal(f.q('[name=budget_thb]').value, ''); assert.equal(f.q('[name=starts_at]').value, '');
    assert.equal(f.q('[data-owner-confirmed]').checked, false); assert.equal(f.q('[data-owner-save]').disabled, true);
    assert.equal(f.creations().length, 0); assert.deepEqual(f.errors, []);
    f.q('#jb-owner-request').open = false; f.q('#jb-owner-request').open = true;
    f.q('#jb-owner-request').dispatchEvent(new f.dom.window.Event('toggle'));
    assert.equal(f.calls.length, 2, 'reopening the same job reuses its context without any mutation');
  } finally { f.dom.window.close(); }
});

test('canonical search renders literal Per Rename and Client names, excludes unverified rows and never selects automatically', async () => {
  const rows = [selected, { ...selected, client_id: 'manual' }, { ...selected, per_rename_authoritative: false },
    { ...selected, identity_status: 'review' }, { ...selected, line_user_id: '' }, { ...selected, manual_public_only: true }];
  const f = await fixture({ lookup: () => Response.json({ ok: true, records: rows, manual_fallback: false }) }); try {
    await f.open(); await f.search();
    assert.equal(f.q('[data-client-results]').querySelectorAll('input').length, 1);
    assert.equal(f.q('[data-client-results] strong').textContent, selected.per_rename);
    assert.equal(f.q('[data-client-results]').querySelectorAll('img,script').length, 0);
    assert.equal(f.q('[name=jb-owner-client]').checked, false); assert.equal(f.q('[data-owner-save]').disabled, true);
    f.q('[name=jb-owner-client]').click(); assert.match(f.q('[data-selected-client]').textContent, /<img/);
    f.q('[data-owner-confirmed]').click(); assert.equal(f.q('[data-owner-save]').disabled, true, 'missing customer terms cannot be submitted');
    await f.submit('[data-owner-form]'); assert.equal(f.creations().length, 0);
    f.input('[name=client_query]', 'ชื่ออื่น'); assert.equal(f.q('[data-selected-client]').textContent, '');
    assert.equal(f.q('[data-owner-confirmed]').checked, false); assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test('explicit review saves the selected canonical identity and Bangkok terms, then shows only the existing owner review link', async () => {
  const f = await fixture(); try {
    await f.open(); await f.fill(); assert.equal(f.q('[data-owner-save]').disabled, false);
    f.input('[name=area]', 'สีลม'); assert.equal(f.q('[data-owner-confirmed]').checked, false);
    await f.submit('[data-owner-form]'); assert.equal(f.creations().length, 0, 'an edit invalidates the prior confirmation');
    f.q('[data-owner-confirmed]').click(); await f.submit('[data-owner-form]');
    assert.equal(f.creations().length, 1);
    assert.deepEqual(f.creations()[0].body, { action: 'create_owner_job_request', job_id: JOB, expected_job_updated_at: job.updated_at,
      canonical_client_id: CLIENT, per_rename: selected.per_rename, line_user_id: selected.line_user_id, confirmed: true,
      brief: { spec: 'พิธีกร', budget_thb: 20000, starts_at: '2030-12-15T18:00+07:00', area: 'สีลม' } });
    assert.equal(f.q('[data-bound]').hidden, false); assert.equal(f.q('[data-create]').hidden, true);
    assert.equal(f.q('[data-bound-link]').disabled, false); assert.equal(f.q('[data-bound-link]').hasAttribute('href'), false);
    assert.equal(f.q('[data-bound-name]').textContent, 'ผูกไว้กับ ' + selected.per_rename);
    assert.equal(f.q('[data-bound]').querySelectorAll('img,script').length, 0);
    assert.equal(f.dom.window.location.pathname, '/internal/admin/jobs/job-board', 'saving does not navigate or send a customer link');
    assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test('ambiguous saves block double submits, preserve the exact reviewed body and retry idempotently without new client edits', async () => {
  let release, count = 0;
  const f = await fixture({ create: () => ++count === 1 ? new Promise(resolve => { release = () => resolve(Response.json({ ok: false, error: 'OWNER_JOB_REQUEST_UNCERTAIN', retryable: true }, { status: 503 })); })
    : Response.json({ ok: true, binding, idempotent: true }) }); try {
    await f.open(); await f.fill(); const pending = f.submit('[data-owner-form]');
    assert.equal(f.q('[data-owner-save]').disabled, true); await f.submit('[data-owner-form]'); assert.equal(f.creations().length, 1);
    release(); await pending;
    assert.equal(f.q('[data-request-controls]').disabled, true); assert.equal(f.q('[data-search-controls]').disabled, true);
    assert.equal(f.q('[data-owner-save]').disabled, false); assert.match(f.q('[data-owner-save]').textContent, /อีกครั้ง/);
    f.input('[name=budget_thb]', '1'); await f.submit('[data-owner-form]');
    assert.equal(f.creations().length, 2); assert.equal(f.creations()[0].serialized, f.creations()[1].serialized);
    assert.equal(f.creations()[1].body.brief.budget_thb, 20000);
    assert.equal(f.q('[data-bound-link]').disabled, false); assert.equal(f.q('[data-bound-link]').hasAttribute('href'), false); assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test('a pending save cannot reopen a cleared job and its result is reused when that job is selected again', async () => {
  let release;
  const f = await fixture({ create: () => new Promise(resolve => { release = () => resolve(Response.json({ ok: true, binding })); }) }); try {
    await f.open(); await f.fill(); const pending = f.submit('[data-owner-form]');
    f.q('#jb-select').value = ''; f.q('#jb-select').onchange();
    assert.equal(f.q('#jb-owner-request').hidden, true);
    release(); await pending; assert.equal(f.q('#jb-owner-request').hidden, true); assert.equal(f.creations().length, 1);
    f.q('#jb-id').value = JOB; f.q('#jb-search').onsubmit({ preventDefault() {} });
    await until(() => !f.q('#jb-owner-request').hidden);
    assert.equal(f.q('[data-bound]').hidden, false); assert.equal(f.q('[data-bound-link]').disabled, false); assert.equal(f.q('[data-bound-link]').hasAttribute('href'), false);
    assert.equal(f.creations().length, 1); assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test('an existing request is reused on a reload and a conflicting client requires an explicit context refresh', async () => {
  let saved = false;
  const existing = { ...binding, canonical_client_id: 'recCCCCCCCCCCCCCC', per_rename: 'ลูกค้าเดิม' };
  const f = await fixture({ context: () => Response.json({ ok: true, job: { ...job, eligible: true }, binding: saved ? existing : null,
    defaults: { spec: 'พิธีกร', area: 'สาทร' } }), create: () => { saved = true; return Response.json({ ok: false, error: 'OWNER_JOB_CLIENT_CONFLICT' }, { status: 409 }); } }); try {
    await f.open(); await f.fill(); await f.submit('[data-owner-form]');
    assert.equal(f.q('[data-owner-confirmed]').checked, false); assert.match(f.q('[data-owner-status]').textContent, /อีกคนแล้ว/);
    await f.q('[data-context-retry]').onclick(); assert.equal(f.creations().length, 1);
    assert.equal(f.q('[data-create]').hidden, true); assert.equal(f.q('[data-bound-name]').textContent, 'ผูกไว้กับ ลูกค้าเดิม');
    assert.equal(f.q('[data-bound-link]').disabled, false); assert.equal(f.q('[data-bound-link]').hasAttribute('href'), false); assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
  const reloaded = await fixture({ context: () => Response.json({ ok: true, job: { ...job, eligible: false }, binding: existing }) }); try {
    await reloaded.open(); assert.equal(reloaded.q('[data-create]').hidden, true); assert.equal(reloaded.q('[data-bound]').hidden, false);
    assert.equal(reloaded.calls.filter(call => call.method === 'POST').length, 0);
  } finally { reloaded.dom.window.close(); }
});

test('Private or unsupported jobs do not expose the creator, and a malformed returned link is never actionable', async () => {
  for (const publicFields of [{ world: 'private', listing_kind: 'job' }, { world: 'public', listing_kind: 'unknown' }]) {
    const f = await fixture({ listing: { ...job, public: { ...job.public, ...publicFields } } }); try {
      assert.equal(f.q('#jb-owner-request').hidden, true); f.q('#jb-owner-request').open = true;
      f.q('#jb-owner-request').dispatchEvent(new f.dom.window.Event('toggle')); assert.equal(f.calls.length, 1);
    } finally { f.dom.window.close(); }
  }
  const f = await fixture({ context: () => Response.json({ ok: true, job: { ...job, eligible: true }, binding: { ...binding, url: 'https://outside.example/' } }) }); try {
    await f.open(); assert.equal(f.q('[data-bound-link]').disabled,true); assert.equal(f.q('[data-bound-link]').hasAttribute('href'), false); assert.equal(f.q('[data-create]').hidden, true);
    assert.equal(f.q('[data-context-retry]').hidden, false); assert.equal(f.creations().length, 0); assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test('the actual bundled Internal Job Board runs the isolated panel without bundler helper dependencies', async () => {
  const { build } = await import('esbuild'), { fileURLToPath } = await import('node:url');
  const built = await build({ entryPoints: [fileURLToPath(new URL('../../immigrate-worker/src/internal-pages.ts', import.meta.url))],
    bundle: true, format: 'esm', platform: 'browser', target: 'es2022', keepNames: true, write: false });
  const compiled = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
  const f = await fixture({ markup: await compiled.renderJobBoardPage().text() }); try {
    await f.open(); await f.fill(); await f.submit('[data-owner-form]');
    assert.equal(f.creations().length, 1); assert.equal(f.q('[data-bound-link]').disabled, false); assert.equal(f.q('[data-bound-link]').hasAttribute('href'), false);
    assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});


test('Job Board scans all pages, distinguishes unsubmitted drafts and lets owner select exactly one candidate at a time',async()=>{
  const photo={slot:1,kind:'photo',content_type:'image/webp',sha256:'a'.repeat(64)};
  const row=(ref,status='submitted',kind='ordinary')=>({application_ref:ref,job_id:JOB,submission_status:status,application_kind:kind,workflow_status:'candidate_pending_owner',applicant:{nickname:ref,share_profile_consent:true},uploads:[photo]});
  const f=await fixture({candidatePages:cursor=>cursor?{candidates:[row('APP-SECOND'),row('APP-DRAFT','draft')],next_cursor:null}:{candidates:[row('APP-FIRST'),row('APP-20261214-B45593E69F93'),row('APP-CONTACT-TEST','submitted','direct_contact')],next_cursor:'page-2'}});
  try{
    assert.match(f.q('#jb-status').textContent,/2 ใบสมัคร · ติดต่อ 1 · ร่าง 1 · QA 1 · ตรวจครบทุกหน้า/);
    assert.equal(f.calls.filter(c=>c.url.includes('/candidates')).length,2);
    assert.equal(f.q('[data-jb-shortlist="APP-20261214-B45593E69F93"]'),null);
    assert.equal(f.q('[data-jb-shortlist="APP-CONTACT-TEST"]'),null);
    assert.equal(f.q('[data-jb-shortlist="APP-DRAFT"]'),null);
    assert.equal(f.q('#jb-shortlist-next').disabled,true);
    f.q('[data-jb-shortlist="APP-FIRST"]').click();f.q('[data-jb-shortlist="APP-SECOND"]').click();
    assert.match(f.q('#jb-shortlist-count').textContent,/2 \/ 12/);
    f.q('[data-jb-shortlist="APP-FIRST"]').click();assert.match(f.q('#jb-shortlist-count').textContent,/1 \/ 12/);
    assert.equal(f.q('[data-jb-shortlist="APP-SECOND"]').getAttribute('aria-pressed'),'true');
    assert.equal(f.q('#jb-shortlist-next').disabled,false);
    f.q('#jb-shortlist-next').click();assert.equal(f.q('#jb-owner-request').open,true);
    assert.equal(f.calls.some(c=>c.method==='POST'),false);assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close();}
});

test('Job Board opens the original Presentation for the bound job, even with zero shortlist, without sending or rotating links',async()=>{
  const expires_at='2030-12-18T20:00:00Z';
  const item={state:'active',expires_at,request_active:true,can_prepare_candidates:true,selectionVersion:1,
    models:[{id:'model-1',name:'BOY',job_id:JOB,application_ref:'APP-FIRST',slots:[1]}],
    participants:[{id:'p-1',label:'คุณโอม',role:'primary',status:'pending'},...Array.from({length:3},(_,i)=>({id:'p-'+(i+2),label:'เพื่อน '+(i+1),role:'participant',status:'pending'}))],
    brief:{title:'งาน EN เดิม',details:'โจทย์เดิม'},summary:{total:4,submitted:0}};
  const listing={...job,public:{...job.public,customer_gender:'female',customer_count:3}};
  const f=await fixture({listing,context:()=>Response.json({ok:true,job:{...listing,eligible:true},binding}),curatedItem:item});
  try{
    await f.q('#jb-presentation-open').onclick();
    await until(()=>f.q('#jb-curated-list [data-curated-models]'));
    assert.equal(f.q('[data-jb-customer-group]').textContent,'เพศลูกค้าตามบรีฟงาน · หญิง');
    assert.equal(f.q('#jb-curated-list [name=customer_gender]'),null);
    assert.match(f.q('#jb-curated-list').textContent,/งาน EN เดิม/);
    assert.match(f.q('#jb-curated-list').textContent,/BOY/);
    assert.match(f.q('#jb-curated-list').textContent,/เพื่อน 3/);
    assert.equal(f.calls.filter(c=>c.url.includes('/model-selections/curated')).length,1);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
    assert.equal(f.dom.window.location.pathname,'/internal/admin/jobs/job-board');
    f.q('#jb-select').value='';f.q('#jb-select').onchange();
    assert.equal(f.q('#jb-curated-list').hidden,true);
    assert.equal(f.q('#jb-curated-list').childElementCount,0);
    assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close()}
});

test('Job Board prepares only explicitly shortlisted applicants in-place with the bound record and original brief',async()=>{
  const photo={slot:1,kind:'photo',content_type:'image/webp',sha256:'a'.repeat(64)};
  const applicant=ref=>({application_ref:ref,job_id:JOB,submission_status:'submitted',workflow_status:'candidate_pending_owner',applicant:{nickname:ref,share_profile_consent:true},uploads:[photo]});
  const match=ref=>({application_ref:ref,nickname:ref,rank:1,media_slots:[1],presentation_photo_slots:[1]});
  const f=await fixture({context:()=>Response.json({ok:true,job:{...job,eligible:true},binding}),candidatePages:()=>({candidates:[applicant('APP-FIRST'),applicant('APP-SECOND')],next_cursor:null}),matches:[match('APP-FIRST'),match('APP-SECOND')]});
  try{
    f.q('[data-jb-shortlist="APP-SECOND"]').click();await f.q('#jb-shortlist-next').onclick();
    await until(()=>f.q('#jb-curated-list [data-curated-candidate]')&&f.q('#jb-curated-list .curated-owner'));
    const root=f.q('#jb-curated-list'),section=root.firstElementChild;
    assert.equal(section.dataset.record,binding.record_id);assert.equal(section.dataset.sourceJob,JOB);
    assert.equal(root.querySelector('[data-jb-customer-group]'),null);
    assert.equal(root.querySelectorAll('[data-curated-candidate]').length,1);
    assert.equal(root.querySelector('[data-curated-candidate]').dataset.application,'APP-SECOND');
    assert.equal(root.querySelector('[data-curated-slot]').checked,true);
    assert.equal(root.querySelector('[data-curated-reviewed]').checked,false);
    assert.match(root.querySelector('.curated-owner textarea').value,/20,000/);
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
    assert.equal(f.dom.window.location.pathname,'/internal/admin/jobs/job-board');
    assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close()}
});

test('owner reads group labels only from the selected brief, never from names, notes or a participant',async()=>{
  for(const [gender,label] of [['male','ชาย'],['couple','คู่'],['mixed','หลายเพศ'],['unspecified',null],['unknown',null],['<img src=x>',null]]){
    const listing={...job,public:{...job.public,title:'กลุ่มลูกค้าหญิง',customer_gender:gender}};
    const f=await fixture({listing,context:()=>Response.json({ok:true,job:{...listing,eligible:true},binding})});
    try{
      await f.q('#jb-presentation-open').onclick();
      const line=f.q('#jb-curated-list [data-jb-customer-group]');
      assert.equal(line?.textContent??null,label?'เพศลูกค้าตามบรีฟงาน · '+label:null);
      assert.equal(f.calls.some(c=>c.method==='POST'||c.url.includes('customer_gender')),false);
      assert.deepEqual(f.errors,[]);
    }finally{f.dom.window.close()}
  }
});

test('owner reuses explicit Thai time and the approved brief without inferring the quote from applicant pay or customer count', async () => {
  const listing = { ...job, public: { ...job.public, date: 'ศุกร์ 18 ธค 69', time: '20.00', customer_count: 3 },
    protected: { owner_note: 'internal notes', source_brief: 'private contact' } };
  const f = await fixture({ listing, context: () => Response.json({ ok: true,
    job: { id: JOB, updated_at: job.updated_at, eligible: true }, defaults: { spec: 'พิธีกร', area: 'สาทร' } }) });
  try {
    await f.open(); await f.search(); f.q('[name=jb-owner-client]').click();
    assert.equal(f.q('[name=starts_at]').value, '2026-12-18T20:00');
    assert.equal(f.q('[data-terms]').open, false);
    assert.equal(f.q('[name=budget_thb]').value, '');
    assert.doesNotMatch(f.q('[data-owner-summary]').textContent, /internal notes|private contact|8,000|บาทถึงตัว/);
    f.input('[name=budget_thb]', '15000');
    assert.match(f.q('[data-owner-summary]').textContent, /15,000 บาท/);
    f.q('[data-owner-confirmed]').click(); await f.submit('[data-owner-form]');
    assert.deepEqual(f.creations()[0].body.brief,
      { spec:'พิธีกร', area:'สาทร', starts_at:'2026-12-18T20:00+07:00', budget_thb:15000 });
    assert.deepEqual(f.errors, []);
  } finally { f.dom.window.close(); }
});

test('date and time require unambiguous explicit values for this revision',async()=>{
  for (const [date,time,expected] of [
    ['๑๘ ธ.ค. ๒๕๖๙','๒๐:๐๐ น.','2026-12-18T20:00'],['2026-12-18','09:05','2026-12-18T09:05'],
    ['2026-02-30','19:00',''], ['18 ธ.ค.','19:00',''],['อังคาร 18 ธ.ค. 69','20:00',''],['18 ธ.ค. 2569','19:00 ถึง 20:00','']
  ]) {
    const f=await fixture({listing:{...job,public:{...job.public,date,time}}});
    try {
      await f.open();
      assert.equal(f.q('[name=starts_at]').value,expected,date+' '+time);
      assert.equal(f.q('[data-terms]').open,!expected);
      assert.deepEqual(f.errors,[]);
    } finally { f.dom.window.close(); }
  }
  const f=await fixture({listing:{...job,public:{...job.public,date:'2026-12-18'}},
    context:()=>Response.json({ok:true,job:{id:JOB,eligible:true,updated_at:'2026-12-15T12:00:00Z',title:'ชื่อปัจจุบัน'},defaults:{area:'ย่านใหม่'}})});
  try {
    await f.open();
    assert.equal(f.q('[name=starts_at]').value,'');
    assert.equal(f.q('[name=spec]').value,'ชื่อปัจจุบัน');
    assert.equal(f.q('#jb-owner-request [name=area]').value,'ย่านใหม่');
  } finally { f.dom.window.close(); }
});

test('draft chips remove individual choices and resume the selected draft only after binding, with no automatic customer link', async()=>{
  const photo = { slot:1, kind:'photo', content_type:'image/webp', sha256:'a'.repeat(64) };
  const candidates=['APP-FIRST','APP-SECOND'].map(ref=>({application_ref:ref,job_id:JOB,submission_status:'submitted',
    workflow_status:'candidate_pending_owner',applicant:{nickname:'<img src=x> '+ref,share_profile_consent:true},uploads:[photo]}));
  const matches=candidates.map(a=>({application_ref:a.application_ref,nickname:a.applicant.nickname,rank:1,media_slots:[1],presentation_photo_slots:[1]}));
  const defaults={spec:'พิธีกร',area:'สาทร',budget_thb:20000,model_count:4,rate_thb:5000,starts_at:'2030-12-15T18:00+07:00'};
  const f=await fixture({candidatePages:()=>({candidates,next_cursor:null}),matches,
    context:()=>Response.json({ok:true,job:{...job,eligible:true},defaults})});
  try {
    f.q('[data-jb-shortlist="APP-FIRST"]').click();
    f.q('[data-jb-shortlist="APP-SECOND"]').click();
    const chips=f.q('#jb-shortlist-chips');
    assert.equal(chips.querySelectorAll('img').length,0);
    assert.equal(chips.querySelectorAll('button').length,2);
    chips.querySelector('button').click();
    assert.equal(f.q('[data-jb-shortlist="APP-FIRST"]').getAttribute('aria-pressed'),'false');
    assert.match(f.q('#jb-shortlist-hint').textContent,/เฉพาะแท็บนี้/);
    await f.q('#jb-shortlist-next').onclick();
    assert.equal(f.q('#jb-curated-list').hidden,true);
    await f.search();f.q('[name=jb-owner-client]').click();
    assert.match(f.q('[data-owner-summary]').textContent,/5,000 × 4 คน = 20,000 บาท/);
    assert.equal(f.q('[data-owner-save]').disabled,true);
    f.q('[data-owner-confirmed]').click();await f.submit('[data-owner-form]');
    await until(()=>f.q('#jb-curated-list [data-curated-candidate]'));
    const section=f.q('#jb-curated-list [data-matching]');
    assert.deepEqual(JSON.parse(section.dataset.jbRefs),['APP-SECOND']);
    assert.deepEqual(JSON.parse(section.dataset.curatedSource),{...binding.curated_source,model_count:4,rate_thb:5000});
    assert.equal(f.q('[data-curated-reviewed]').checked,false);
    assert.equal(f.calls.filter(c=>c.url.includes('/model-selections/')&&c.method==='POST').length,0);
    assert.deepEqual(f.errors,[]);
  } finally { f.dom.window.close(); }
});

test('reserve names are private to one tab and job, never selected, sent, or included in the draft', async()=>{
  const f=await fixture();
  try {
    const note=async name=>{f.q('[data-reserve-name]').value=name;await f.submit('#jb-reserves form');};
    for (const invalid of ['user@example.com','@somebody','099-000-0000','<img src=x>'])await note(invalid);
    assert.equal(f.q('[data-reserve-list]').childElementCount,0);
    await note('Model A');await note('model a');
    assert.equal(f.q('[data-reserve-list]').childElementCount,1);
    assert.equal(f.q('#jb-shortlist-next').disabled,true);
    assert.equal(f.q('#jb-shortlist-chips').childElementCount,0);
    assert.equal(f.dom.window.localStorage.length,0);
    assert.equal(f.dom.window.sessionStorage.getItem('mmd-owner-job-shortlist:'+JOB),'[]');
    assert.equal(f.dom.window.sessionStorage.getItem('mmd-owner-job-reserves:'+JOB),'["Model A"]');
    const open=listing=>{
      const emit=(name,detail)=>f.q('#jb-review').dispatchEvent(new f.dom.window.CustomEvent(name,{detail}));
      emit('mmd-job-board-selected',{job:listing});
      emit('mmd-job-board-candidates-ready',{job:listing,cards:[]});
    };
    open({...job,id:'JOB-OTHER'});
    assert.equal(f.q('[data-reserve-list]').childElementCount,0);
    open(job);
    assert.match(f.q('[data-reserve-list]').textContent,/Model A/);
    f.q('[data-reserve-list] button').click();
    assert.equal(f.q('[data-reserve-list]').childElementCount,0);
    assert.equal(f.calls.length,1);assert.deepEqual(f.errors,[]);
  } finally { f.dom.window.close(); }
});

function reviewRow(n, consent=true) {
  return {application_ref:'APP-ROW-'+n,job_id:JOB,submission_status:'submitted',application_kind:'ordinary',
    workflow_status:'candidate_pending_owner',applicant:{nickname:'Model '+n,share_profile_consent:consent,height_cm:178},
    uploads:[{slot:1,kind:'photo',content_type:'image/webp',sha256:'a'.repeat(64)}]};
}

test('review one person, ADD to the existing tab draft and go back without changing customer data', async()=>{
  const f=await fixture({candidatePages:()=>({candidates:[reviewRow(1),reviewRow(2)],next_cursor:null})});
  const {q,dom}=f;
  try {
    const shown=()=>q('#jb-results article:not([hidden]) h3').textContent;
    assert.equal(shown(),'Model 1');
    assert.equal(dom.window.document.querySelectorAll('#jb-results article:not([hidden])').length,1);
    assert.match(q('.jb-facts').textContent,/178/);
    assert.equal(q('.jb-person-info').open,false);
    assert.equal(q('#jb-person-add').hidden,false);
    q('#jb-person-add').click();
    assert.equal(shown(),'Model 2');
    assert.equal(q('#jb-person-draft').textContent,'ชุดร่าง 1/12');
    assert.deepEqual(JSON.parse(dom.window.sessionStorage.getItem('mmd-owner-job-shortlist:'+JOB)),['APP-ROW-1']);
    q('#jb-person-prev').click();
    assert.equal(q('#jb-person-add').getAttribute('aria-pressed'),'true');
    q('#jb-person-add').click();
    assert.equal(shown(),'Model 1');
    assert.equal(q('#jb-shortlist-next').disabled,true);
    q('#jb-person-next').click();
    q('#jb-person-add').click();
    assert.equal(shown(),'Model 2');
    assert.equal(q('#jb-person-next').disabled,true);
    q('#jb-shortlist-chips button').click();
    assert.equal(q('#jb-person-add').getAttribute('aria-pressed'),'false');
    assert.ok(f.calls.every(c=>c.method==='GET'));
    assert.deepEqual(f.errors,[]);
  } finally {dom.window.close()}
});

test('deep link, contact, consent, QA and all-person mode cannot use the wrong ADD control',async()=>{
  const candidates=[reviewRow(1),reviewRow(2,false),{...reviewRow(3),application_kind:'direct_contact'},
    {...reviewRow(4),application_ref:'APP-20261214-B45593E69F93'}];
  const {q,dom,errors}=await fixture({focus:'APP-ROW-2',candidatePages:()=>({candidates,next_cursor:null})});
  try {
    assert.equal(q('#jb-person-select').value,'1');
    for(const label of ['ยินยอม','ติดต่อ','ทดสอบ']){
      assert.equal(q('#jb-person-add').hidden,true);
      assert.ok(q('#jb-person-note').textContent.includes(label));
      q('#jb-person-next').click();
    }
    q('#jb-person-select').value='-1';
    q('#jb-person-select').dispatchEvent(new dom.window.Event('change'));
    assert.equal(q('#jb-person-add').hidden,true);
    assert.equal(dom.window.document.querySelectorAll('#jb-results article:not([hidden])').length,4);
    q('[data-jb-shortlist]').click();
    assert.match(q('#jb-person-draft').textContent,/1\/12/);
    assert.deepEqual(errors,[]);
  } finally {dom.window.close()}
});

test('full draft stops at 12, removal restores ADD without moving the displayed candidate',async()=>{
  const candidates=Array.from({length:13},(_,i)=>reviewRow(i));
  const {q,dom,errors}=await fixture({candidatePages:()=>({candidates,next_cursor:null})});
  try {
    for(let i=0;i<12;i++)q('#jb-person-add').click();
    assert.equal(q('#jb-person-select').value,'12');
    assert.equal(q('#jb-person-add').disabled,true);
    assert.equal(q('#jb-shortlist-chips').childElementCount,12);
    q('#jb-shortlist-chips button').click();
    assert.equal(q('#jb-person-add').disabled,false);
    q('#jb-person-add').click();
    assert.equal(q('#jb-person-select').value,'12');
    assert.equal(q('#jb-shortlist-chips').childElementCount,12);
    assert.deepEqual(errors,[]);
  } finally {dom.window.close()}
});

test('existing Presentation starts explicit Vol. 2 review without replacing Vol. 1, and keeps review separate from settings',async()=>{
  const photo={slot:1,kind:'photo',content_type:'image/webp',sha256:'a'.repeat(64)};
  const row=(ref,name)=>({application_ref:ref,job_id:JOB,submission_status:'submitted',workflow_status:'candidate_pending_owner',applicant:{nickname:name,share_profile_consent:true},uploads:[photo]});
  const rows=[row('APP-FIRST','คนเดิม'),row('APP-SECOND','คนใหม่สอง'),row('APP-THIRD','คนใหม่สาม')];
  const item={source_job_id:JOB,state:'active',expires_at:'2030-12-18T20:00:00Z',request_active:true,can_append_volume:true,can_prepare_candidates:true,selectionVersion:1,models:[{id:'model-1',name:'คนเดิม',job_id:JOB,application_ref:'APP-FIRST',slots:[1]}],participants:[{id:'p-1',label:'ลูกค้าหลัก',role:'primary',status:'pending'}],brief:{title:'งานเดิม',details:'บรีฟเดิม'},summary:{total:1,submitted:0}};
  item.participants[0].starredModelIds=['model-1','unknown'];
  item.participants.push({id:'p-2',label:'เพื่อน',role:'friend',status:'submitted',response:{modelIds:['model-1']}});
  item.summary={total:2,submitted:1};
  const f=await fixture({context:()=>Response.json({ok:true,job:{...job,eligible:true},binding}),candidatePages:()=>({candidates:rows,next_cursor:null}),curatedItem:item,matches:rows.map(r=>({application_ref:r.application_ref,nickname:r.applicant.nickname,rank:1,media_slots:[1],presentation_photo_slots:[1]}))});
  try{
    const {q}=f;
    assert.equal(q('#jb-review').dataset.flow,'review');
    assert.equal(q('#jb-review').dataset.personMode,'grid');
    assert.equal(q('#jb-results article:not([hidden]) img').loading,'lazy');
    q('[data-jb-shortlist="APP-FIRST"]').click();
    await q('#jb-presentation-open').onclick();
    await until(()=>[...q('#jb-curated-list').querySelectorAll('button')].some(b=>b.textContent==='+ ADD คนใหม่เข้า Vol. 2'));
    assert.equal(q('#jb-review').dataset.flow,'presentation');
    [...q('#jb-curated-list').querySelectorAll('button')].find(b=>b.textContent==='+ ADD คนใหม่เข้า Vol. 2').click();
    assert.equal(q('#jb-review').dataset.flow,'review');
    assert.equal(q('#jb-revise').hidden,false);
    assert.match(q('#jb-revise').textContent,/Revise 2 · เก็บ 1 คนเดิมไว้/);
    assert.match(q('#jb-revise').textContent,/★ ลูกค้าสนใจ · คนเดิม/);
    assert.match(q('#jb-revise').textContent,/เพื่อนเลือกแล้ว · คนเดิม/);
    assert.doesNotMatch(q('#jb-revise').textContent,/ลูกค้าเลือกแล้ว|unknown/);
    assert.equal(q('#jb-person-filter').value,'new');
    assert.equal(q('#jb-person-select').value,'1');
    assert.equal(q('[data-jb-shortlist="APP-FIRST"]').getAttribute('aria-pressed'),'false');
    q('#jb-person-query').value='สาม';q('#jb-person-query').dispatchEvent(new f.dom.window.Event('input'));
    assert.equal(q('#jb-person-select').value,'2');
    assert.equal(q('#jb-thumbnail-grid').childElementCount,1);
    q('#jb-thumbnail-grid button').click();
    assert.equal(q('#jb-review').dataset.personMode,'detail');
    assert.equal(q('#jb-results article:not([hidden]) img').loading,'eager');
    q('#jb-person-add').click();
    assert.equal(q('#jb-shortlist-next').textContent,'ตรวจรูป / เตรียม Presentation Vol. 2');
    await q('#jb-shortlist-next').onclick();
    await until(()=>q('[data-curated-volume] [data-curated-candidate]'));
    assert.equal(q('#jb-curated-list').firstElementChild.dataset.jbIntent,'volume');
    assert.equal(q('[data-curated-volume] [data-curated-candidate]').dataset.application,'APP-THIRD');
    assert.equal(q('[data-curated-volume] [data-curated-reviewed]').checked,false);
    assert.equal(q('[data-curated-volume] [data-curated-guest]').checked,false);
    assert.equal(q('[data-curated-volume] [data-curated-slot]').checked,true);
    assert.equal(q('[data-curated-preparation]'),null);
    assert.equal(q('[data-curated-remove]'),null);
    assert.equal(q('.jb-revise-card details p')?.textContent,'คนเดิม');
    const focus=q('[data-jb-picker-focus]'),volume=q('[data-curated-volume]'),secondary=q('.jb-picker-secondary');
    assert.ok(focus);assert.equal(focus.querySelector('h3').textContent,'Present Picker · Revise 2');
    assert.equal(volume.previousElementSibling.dataset.jbVolumeIntro,'true');
    assert.equal(secondary.open,false);assert.ok(secondary.querySelector('[data-curated-models]'));
    assert.ok(volume.querySelector('.jb-picker-photos [data-curated-slot]'));
    assert.match(volume.querySelector('.jb-match-nav').textContent,/เลือก 1\/4 รูป · ตรวจครบ 0\/1 คน/);
    volume.querySelector('[data-curated-reviewed]').click();volume.querySelector('[data-curated-guest]').click();
    const proof=volume.querySelector('[data-curated-guest-ref]');assert.equal(proof.hidden,false);proof.value='fixture-only';proof.dispatchEvent(new f.dom.window.Event('input',{bubbles:true}));
    assert.match(volume.querySelector('.jb-match-nav').textContent,/ตรวจครบ 1\/1 คน/);
    const recap=q('[data-curated-volume] .jb-revise-card');
    await until(()=>recap.textContent.includes('เดิม 1 + เพิ่ม 1 = 2'));
    q('[data-curated-volume] [data-curated-slot]').click();
    assert.match(recap.textContent,/เดิม 1 \+ เพิ่ม 0 = 1/);
    assert.equal(q('#jb-person-draft').textContent,'Revise 2 · เพิ่ม 1/12');
    q('#jb-review').dispatchEvent(new f.dom.window.CustomEvent('mmd-job-board-presentation-state',{detail:{job:JOB,refs:['APP-FIRST','APP-THIRD'],context:null}}));
    assert.equal(q('#jb-revise').hidden,true);
    assert.equal(q('#jb-person-draft').textContent,'ชุดร่าง 0/12');
    assert.equal(f.calls.filter(c=>c.method==='POST').length,0);
    assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close()}
});

test('mobile layout keeps the existing three stages and overrides shared workspace gallery and button sizing', () => {
  const html = jobBoardCandidateReview();
  const mobile = html.slice(html.indexOf('/* Mobile sizing'), html.indexOf('@media(max-height:480px)', html.indexOf('/* Mobile sizing')));
  assert.match(mobile, /@media\(max-width:600px\)/);
  assert.match(mobile, /#jb-results\[data-single\] \.jb-media\{display:grid!important;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)!important/);
  assert.match(mobile, /\.jb-media>figure:has\(video\).*grid-column:1\/-1/);
  assert.match(mobile, /\.jb-media img\{[^}]*max-height:220px!important;object-fit:contain/);
  assert.match(mobile, /#jb-flow button\{[^}]*min-height:46px!important/);
  assert.match(mobile, /#jb-person-actions\{grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\) minmax\(0,1.7fr\) minmax\(0,1fr\)/);
  assert.match(html, /reviewObserver\.observe\(q\('#jb-flow'\)\)/);
  assert.match(html, /data-jb-flow="presentation"[^>]*aria-label="Presentation \/ ผลการเลือก"/);
  assert.match(html, /#jb-review\[data-flow\]:not\(\[data-flow="settings"\]\) #jb-detail-top #jb-owner-review\{display:none!important\}/);
});

test('HEIC owner preview and retry preserve the original media link',async()=>{
  const row=reviewRow(1);
  row.uploads=[{slot:1,kind:'photo',content_type:'image/heic',sha256:'a'.repeat(64)},
    {slot:2,kind:'photo',content_type:'image/jpeg',sha256:'b'.repeat(64)},
    {slot:10,kind:'compcard',content_type:'image/heif',sha256:'c'.repeat(64)}];
  const f=await fixture({candidatePages:()=>({candidates:[row],next_cursor:null})});
  try{
    const {q,dom}=f,figures=q('#jb-results article:not([hidden]) .jb-media').querySelectorAll('figure');
    const raw='/v1/admin/jobs/broadcast/'+JOB+'/candidates/'+row.application_ref+'/media/';
    const preview='/v1/admin/model-selections/curated/job-board-preview/'+JOB+'/'+row.application_ref+'/';
    assert.equal(figures[0].querySelector('img').getAttribute('src'),preview+'1');
    assert.equal(figures[0].querySelector('a').getAttribute('href'),raw+'1');
    assert.equal(figures[1].querySelector('img').getAttribute('src'),raw+'2');
    assert.equal(figures[2].querySelector('img').getAttribute('src'),preview+'10');
    assert.equal(figures[2].querySelector('a').getAttribute('href'),raw+'10');
    const img=figures[0].querySelector('img'),retry=figures[0].querySelector('button');
    img.dispatchEvent(new dom.window.Event('error'));
    assert.equal(retry.hidden,false);
    retry.click();
    assert.equal(img.getAttribute('src'),preview+'1');
    assert.ok(f.calls.every(c=>c.method==='GET'));
    assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close()}
});

test('HEIC-only and HEIF-only candidates can be added to the draft with consent and a source digest',async()=>{
  const rows=['image/heic','image/heif','image/heic','image/heif'].map((content_type,i)=>{
    const row=reviewRow(i+1,i!==2);
    row.uploads[0].content_type=content_type;
    if(i===3)delete row.uploads[0].sha256;
    return row;
  });
  const f=await fixture({candidatePages:()=>({candidates:rows,next_cursor:null})});
  try{
    const {q,dom}=f;
    for(const index of [0,1]){
      assert.equal(q('#jb-person-select').value,String(index));
      assert.equal(q('#jb-person-add').hidden,false);
      q('#jb-person-add').click();
    }
    assert.deepEqual(JSON.parse(dom.window.sessionStorage.getItem('mmd-owner-job-shortlist:'+JOB)),['APP-ROW-1','APP-ROW-2']);
    assert.equal(q('#jb-person-add').hidden,true);
    q('#jb-person-next').click();
    assert.equal(q('#jb-person-select').value,'3');
    assert.equal(q('#jb-person-add').hidden,true);
    assert.ok(f.calls.every(c=>c.method==='GET'));
    assert.deepEqual(f.errors,[]);
  }finally{f.dom.window.close()}
});

test('compact thumbnails paginate, open one applicant, retain ADD status and never preview contact attachments',async()=>{
  const candidates=Array.from({length:25},(_,i)=>reviewRow(i+1));
  candidates[13].uploads[0].content_type='image/heic';
  candidates.push({...reviewRow(26),application_kind:'direct_contact',uploads:[{slot:1,kind:'attachment',content_type:'image/jpeg'}]});
  const {q,dom,errors,calls}=await fixture({candidatePages:()=>({candidates,next_cursor:null})});
  try{
    const grid=q('#jb-thumbnail-grid'),mode=()=>q('#jb-review').dataset.personMode;
    assert.equal(mode(),'grid');
    assert.equal(grid.childElementCount,12);
    assert.equal(q('#jb-thumb-count').textContent,'1–12 / 26');
    assert.equal(grid.querySelectorAll('img').length,12);
    assert.equal(grid.querySelector('img').loading,'lazy');
    q('#jb-thumb-next').click();
    assert.equal(q('#jb-thumb-count').textContent,'13–24 / 26');
    assert.match(grid.querySelector('[data-person-index="13"] img').getAttribute('src'),/job-board-preview/);
    grid.querySelector('[data-person-index="13"]').click();
    assert.equal(mode(),'detail');
    assert.equal(q('#jb-results article:not([hidden]) h3').textContent,'Model 14');
    q('#jb-person-add').click();
    assert.equal(q('#jb-results article:not([hidden]) h3').textContent,'Model 15');
    q('#jb-person-grid-back').click();
    assert.equal(mode(),'grid');
    assert.equal(q('#jb-thumb-count').textContent,'13–24 / 26');
    assert.match(grid.querySelector('[data-person-index="13"]').textContent,/✓ ในชุดร่าง/);
    q('#jb-thumb-next').click();
    assert.equal(grid.childElementCount,2);
    assert.equal(grid.querySelector('[data-person-index="25"] img'),null);
    q('#jb-person-filter').value='draft';
    q('#jb-person-filter').dispatchEvent(new dom.window.Event('change'));
    assert.equal(grid.childElementCount,1);
    assert.match(grid.textContent,/Model 14/);
    assert.ok(calls.every(c=>c.method==='GET'));
    assert.deepEqual(errors,[]);
  }finally{dom.window.close()}
});
