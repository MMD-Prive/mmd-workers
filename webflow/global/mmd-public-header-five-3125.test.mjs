import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const file=readFileSync(new URL('./mmd-public-header-five-3125.js',import.meta.url),'utf8');
const base=readFileSync(new URL('./mmd-member-header-compact-v1.js',import.meta.url),'utf8');
test('PR #3125 is the shared compact header baseline and adapter parses',()=>{
 assert.match(base,/mmd-member-header-compact-v1/);
 assert.match(base,/mmdh-header/);
 assert.match(base,/mmdg-nav/);
 assert.doesNotThrow(()=>new Function(file));
});
test('only five public routes can install the adapter',()=>{
 const m=file.match(/const map=(\{[^\n]+\});/);
 assert.ok(m,'literal route whitelist must remain auditable');
 assert.deepEqual(Object.keys(JSON.parse(m[1])).sort(),['/','/profiles','/booking','/pay/membership','/hall'].sort());
 for(const path of ['/sigil/booking','/member/kenji','/internal/admin/kenji','/partner','/male-massage/home']){
  const doc={querySelector(){throw Error('cross-world selector reached')}};
  assert.doesNotThrow(()=>runInNewContext(file,{location:{pathname:path},document:doc,window:{}}),path);
 }
});
test('presentation never owns identity/payment or global Head',()=>{
 assert.doesNotMatch(file,/fetch\s*\(|XMLHttpRequest|document\.cookie|localStorage|sessionStorage|payment-intent|set_site_freeform_code/);
 assert.match(file,/mmd-public-header-five-3125/);
 assert.match(file,/dataset\.mmdPublicFive/);
 assert.match(file,/\/booking\?from=profiles/);
 assert.match(file,/#mmd-request/);
 assert.match(file,/mmd-2027-champagne-gold\.svg/);
 assert.match(file,/\.pmx-langs,\.bk-lang/);
});
