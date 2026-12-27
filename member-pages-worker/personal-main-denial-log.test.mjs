import assert from 'node:assert/strict';
import test from 'node:test';
import {handlePersonalMain} from './src/member-personal-main.js';
import {PERSONAL_MAINS, personalMain} from '../shared/personal-main-catalog.mjs';

const origin = 'https://mmdbkk.com';
const url = origin + '/api/member/app/personal-main';
const session = {
  memberExists:true, memberId:'test-member', lineUserId:'test-line',
  memberProfile:{member_id:'test-member', membership_status:'active'},
};
const failure = error => ({ok:false, error});
const success = selected => ({ok:true, selected, choices:PERSONAL_MAINS, authority:'member-pages-worker'});
const required = failure('member_session_required');
const cases = [
  ['missing session', {identity:null}, 401, required, 'session_missing'],
  ['unlinked', {identity:{...session, memberExists:false}}, 401, required, 'membership_not_linked'],
  ['invalid ID', {identity:{...session, memberId:'?'}}, 401, required, 'invalid_member_id'],
  ['missing LINE identity', {identity:{...session, lineUserId:''}}, 401, required, 'line_identity_missing'],
  ['profile mismatch', {identity:{...session, memberProfile:{member_id:'other'}}}, 401, required, 'profile_member_mismatch'],
  ['unsupported status', {identity:{...session, memberProfile:{membership_status:'checking'}}}, 401, required, 'membership_status'],
  ['multiple failures log only the first', {identity:{}}, 401, required, 'membership_not_linked'],
  ['active with no selection', {}, 200, success(null)],
  ['saved selection', {stored:{schema:1,id:'hiro'}}, 200, success(personalMain('hiro'))],
  ...['grace','expired'].map(status => [status,{identity:{...session,memberProfile:{membership_status:status}}},200,success(null)]),
  ['query rejected', {query:'?account=example'}, 400, failure('browser_identity_rejected')],
  ['session reader fails', {readerFails:true}, 503, failure('preference_unavailable')],
  ['preference store unavailable', {store:null}, 503, failure('preference_unavailable')],
  ['unsupported method', {method:'POST'}, 405, failure('method_not_allowed')],
  ['PUT denied', {method:'PUT',identity:null}, 401, required],
  ['PUT superseded', {method:'PUT',identity:{...session,readGraceOnly:true}}, 401, failure('member_session_superseded')],
  ['PUT wrong origin', {method:'PUT',origin:'https://example.invalid'}, 403, failure('origin_not_allowed')],
  ['PUT wrong content type', {method:'PUT',type:'text/plain'}, 415, failure('json_required')],
  ['PUT empty body', {method:'PUT'}, 400, failure('invalid_preference')],
  ['PUT malformed JSON', {method:'PUT',body:'{'}, 400, failure('invalid_preference')],
  ['PUT unknown selection', {method:'PUT',body:'{"id":"other"}'}, 400, failure('invalid_preference')],
  ['PUT oversized', {method:'PUT',body:'x'.repeat(129)}, 400, failure('invalid_preference')],
  ['PUT saved', {method:'PUT',body:'{"id":"hiro"}'}, 200, {ok:true,selected:personalMain('hiro'),authority:'member-pages-worker'}],
];
for (const [label, options, status, body, reason] of cases) {
  test(label, async t => {
    const warn = t.mock.method(console, 'warn', () => {});
    const {identity=session, method='GET', query='', store={get:async()=>options.stored,put:async()=>{}}} = options;
    const request = new Request(url+query,{method,body:options.body,
      headers:{origin:options.origin??origin,'content-type':options.type??'application/json',cookie:'fictional-test-cookie'}});
    const response = await handlePersonalMain(request,{LIFF_IDENTITY_KV:store},async()=>{
      if(options.readerFails) throw Error('test-only reader exception');
      return identity;
    });
    assert.equal(response.status,status);
    assert.equal(await response.text(),JSON.stringify(body));
    assert.deepEqual(Object.fromEntries(response.headers),{
      'cache-control':'private, no-store','content-type':'application/json','vary':'Cookie','x-content-type-options':'nosniff',
    });
    assert.deepEqual(warn.mock.calls.map(call=>call.arguments),reason ? [[reason]] : []);
  });
}
