import assert from 'node:assert/strict';
import { JSDOM, VirtualConsole } from 'jsdom';

// Run the rendered payload in a browser scope with no Worker naming helpers.
// All reads below are local fixtures; writes and other routes fail closed.
export async function verifyByYourRequestBrowser(html, { url, expectedRecordId, expectedSourceJobId, expectedQuery = '', expectedJobBoardOnly = false }) {
  assert.ok(expectedRecordId && expectedSourceJobId);
  const calls = [], errors = [], origin = new URL(url).origin;
  const virtualConsole = new VirtualConsole();
  virtualConsole.on('jsdomError', error => errors.push(error.message));
  const dom = new JSDOM(html, { url, runScripts: 'outside-only', virtualConsole });
  const { window } = dom, document = window.document;
  try {
    window.addEventListener('error', event => errors.push(event.error?.message || event.message));
    window.fetch = async (input, init = {}) => {
      const target = new URL(input.url || input, origin), method = init.method || input.method || 'GET';
      calls.push({ path: target.pathname, query: target.search, method });
      assert.equal(target.origin, origin, 'browser proof cannot contact another origin');
      assert.equal(method, 'GET', 'browser proof cannot mutate requests or presentations');
      if (target.pathname === '/v1/admin/jobs/broadcast') {
        return Response.json({ ok: true, next_cursor: null, jobs: ['JOB-OTHER-FIXTURE', expectedSourceJobId].map(id => ({
          id, status: 'published', public: { world: 'public', listing_kind: 'job', title: id },
        })) });
      }
      assert.equal(target.pathname, '/v1/admin/my-mmd/your-request');
      assert.equal(target.searchParams.get('match_record'), expectedRecordId);
      assert.equal(target.searchParams.get('job'), expectedSourceJobId);
      return Response.json({ ok: true, next_cursor: null, matches: [] });
    };
    assert.ok(document.querySelector('[data-initial-request]'), 'fixture must include the server-rendered request');
    assert.equal(Object.hasOwn(window, '__name'), false);
    const scripts = [...document.scripts].filter(script => !script.type || script.type === 'text/javascript');
    assert.equal(scripts.length, 1, 'execute the complete shared page and matching payload');
    window.eval(scripts[0].textContent);
    assert.equal(document.getElementById('error').textContent, '');
    assert.equal(document.querySelector('[data-initial-request]'), null, 'client must hydrate the initial card');
    assert.equal(document.getElementById('q').value, expectedQuery);
    const matching = document.querySelector('[data-matching]'), curated = document.querySelector('[data-curated-manage]');
    if(expectedJobBoardOnly){
      assert.equal(matching,null,'Job Board matching must not remain in the request queue');
      assert.equal(curated,null,'Job Board Presentation must not remain in the request queue');
      const destination='/internal/admin/jobs/job-board?job_id='+encodeURIComponent(expectedSourceJobId);
      assert.ok([...document.querySelectorAll('a')].some(link=>link.getAttribute('href')===destination),'exact Job Board link must appear');
      assert.deepEqual(calls,[]);assert.deepEqual(errors,[]);assert.equal(Object.hasOwn(window,'__name'),false);
      return {hydrated:true,matching:false,presentation:false,job_board_link:true,read_calls:0,write_calls:0,browser_errors:0};
    }
    assert.ok(matching && curated, 'matching and presentation controls must both appear');
    for (const section of [matching, curated]) {
      assert.equal(section.dataset.record, expectedRecordId);
      assert.equal(section.dataset.sourceJob, expectedSourceJobId);
    }
    assert.ok(curated.querySelector('[data-presentation-manage]'));
    assert.deepEqual(calls, [], 'hydration must not submit, generate, inspect or auto-match');
    const button = matching.querySelector('[data-start]');
    assert.ok(button && !button.disabled);
    button.click();
    const deadline = performance.now() + 5000;
    while (button.disabled && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 10));
    assert.equal(button.disabled, false, 'matching read did not settle');
    assert.equal(calls.length, 2, 'delegated matching must read the job list and only the bound job');
    assert.equal(calls[0].path, '/v1/admin/jobs/broadcast');
    assert.match(matching.querySelector('[data-panel]').textContent, /ตรวจแล้ว 1 ประกาศ/);
    assert.deepEqual(errors, []);
    assert.equal(Object.hasOwn(window, '__name'), false, 'naming helper must remain inside the browser closure');
    return { hydrated: true, matching: true, presentation: true, read_calls: calls.length, write_calls: 0, browser_errors: 0 };
  } finally { window.close(); }
}
