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
async function fixture({ listing = job, context, lookup, create, candidatePages, curatedItem, matches = [], markup = jobBoardCandidateReview() } = {}) {
  const calls = [], errors = [], console = new VirtualConsole(); console.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(markup, { url: ORIGIN + '/internal/admin/jobs/job-board?job_id=' + listing.id, runScripts: 'dangerously', virtualConsole: console,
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
    assert.equal(f.q('[name=spec]').value, 'พิธีกร'); assert.equal(f.q('[name=area]').value, 'สาทร');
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
