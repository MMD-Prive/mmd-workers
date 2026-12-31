import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';
import { profileSocial } from '../src/my-mmd-social-club.mjs';
import { routeMemberFlushProfiles } from '../src/member-flush-profiles.js';

test('serialized Next LV social script: public, unique, consent and scope guards',async () => {
  const dom = new JSDOM('<html data-mmd-app="2027" data-mmd-world="public"><body><div class="next-lv" id="app" data-view="home"><main><a data-member-flush-nav></a><div class="member-card"></div><div data-signup-success></div></main></div></body></html>',{
    url:'https://mmdbkk.com/my-mmd/_vfinal/'+'a'.repeat(64)+'/_home',runScripts:'outside-only'});
  const w = dom.window, d = w.document;
  w.RT = {isCustomerApp:true,rt:{session:'ok',brand:'curated'}};
  w.render = () => 42;
  const response = await routeMemberFlushProfiles(new Request('https://mmdbkk.com/my-mmd/profiles/social.js'), {}, {enabled:true});
  assert.equal(response.status,200);
  const script = await response.text();
  w.eval(script); w.eval(script);
  assert.equal(w.render(),42);
  const section = () => d.querySelector('[data-social-club]')?.shadowRoot;
  assert.equal(d.querySelectorAll('[data-social-club]').length,1);
  assert.equal(section().querySelectorAll('.story').length,3);
  for(const link of section().querySelectorAll('a')) {
    assert.equal(link.referrerPolicy,'no-referrer');
    assert.equal(link.search,'');
  }
  let click;
  w.addEventListener('mmd:social-click',e => { click = {...e.detail}; });
  const story = section().querySelector('a');
  story.addEventListener('click', e => e.preventDefault());
  story.click();
  assert.deepEqual(click,{placement:'home',content:'HIMA'});
  const root = d.getElementById('app');
  root.dataset.view='membership'; w.render();
  assert.equal(section().querySelectorAll('a').length,2);
  root.dataset.view='signup-success'; w.render(); assert.ok(!section());
  w.RT.rt.membership={data:{access:'granted'}}; w.render();
  assert.match(section().querySelector('a').textContent,/Preview/);
  for(const key of ['checkout','pending','receipt','sigil-home']) {
    root.dataset.view=key; w.render(); assert.ok(!section());
  }
  root.dataset.view='home';
  w.RT.rt.brand='sigil'; w.render(); assert.ok(!section());
  w.RT.rt.brand='curated'; w.RT.rt.session='pending'; w.render(); assert.ok(!section());
  assert.equal(profileSocial('original','unknown','th'),'original');
  dom.window.close();
});
