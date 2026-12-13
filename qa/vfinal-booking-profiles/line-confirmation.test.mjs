import './qa-loader.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {adapt} from './prepare.mjs';
import {confirmLineFirst} from './line-confirmation.mjs';

const read = f => readFileSync(new URL(f, import.meta.url), 'utf8');
const moduleUrl = src => 'data:text/javascript;base64,' + Buffer.from(src).toString('base64');
const baseline = ['qa-native-entry.mjs','vfinal-qa-authority.mjs','vfinal-line-qa-entry.mjs'];
const inputs = Object.fromEntries(baseline.map(f => [f,read('baseline/'+f)]));
inputs['front-gate-index.js'] = read('baseline/front-gate-index.slice');
const prepared = adapt(inputs);
const line = 'vfinal-line-qa-entry.mjs', auth = 'vfinal-qa-authority.mjs';
const allowedOrigin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const target = 'https://member-dashboard-chat-worker-staging.malemodel-bkk.workers.dev/member/api/liff/start';
const curated = 'U'+'a'.repeat(32), sigil = 'U'+'b'.repeat(32);
const claims = {sub:curated, aud:'2012247942', exp:Math.ceil(Date.now()/1000)+300};

export async function verifyEntry(modules, shared, store, label) {
  const {VFinalCuratedQaAuthority} = await import(moduleUrl(modules[auth].replace(
    './private-handoff/customer-identity.mjs',new URL('../../isolated-qa-staging-worker/private-handoff/customer-identity.mjs',import.meta.url).href)));
  const {createVFinalLineQaEntry} = await import(moduleUrl(modules[line]
    .replace('./qa-session-store.mjs',moduleUrl(store)).replace('./shared.mjs',moduleUrl(shared))));
  const check = (name,fn) => test(label+' / '+name,fn);
  async function start(options={}) {
    const events=[];
    const authority = new VFinalCuratedQaAuthority();
    authority.env = {
      QA_ENABLED:'true', PRIVATE_HANDOFF_QA:'true', QA_LINE_SUBJECT:curated,
      PRIVATE_QA_VERIFIED_FIXTURE_CLIENT:'sample-public', PRIVATE_QA_CLIENT_BY_SUBJECT:{[sigil]:'sample-private'},
      QA_LINE_PROFILE:{async readHomeAudience(subject) {
        events.push('profile');
        if (options.offline) throw Error('offline');
        assert.equal(subject, options.claims?.sub ?? curated);
        return 'home' in options ? options.home : 'public';
      }},
      ...options.config
    };
    const approve = authority.isApprovedLineSubject.bind(authority);
    authority.isApprovedLineSubject = async subject => {
      events.push('allowlist');
      if (options.unavailable) throw Error('unavailable');
      return approve(subject);
    };
    const handler = createVFinalLineQaEntry({async fetch(request,env) {
      events.push('member');
      assert.equal(request.headers.get('cookie'),null);
      const verified=await env.LINE_ID_TOKEN_VERIFIER.fetch(new Request('https://test.invalid',{
        method:'POST',body:new URLSearchParams({id_token:'local-only',client_id:claims.aud})
      }));
      assert.equal((await verified.json()).sub,options.claims?.sub ?? curated);
      return Response.json({ok:true,data:{member_resolved:!options.unresolved}},
        {headers:{'set-cookie':'sample=offline; HttpOnly'}});
    }}, async (url,init) => {
      events.push('line');
      assert.equal(url,'https://api.line.me/oauth2/v2.1/verify');
      assert.equal(init.body.get('client_id'),claims.aud);
      assert.equal(init.body.get('id_token'),'local-only');
      return Response.json(options.claims ?? claims,{status:options.status ?? 200});
    });
    const res = await handler(new Request(target,{
      method:'POST',headers:{origin:options.origin ?? allowedOrigin,accept:options.accept ?? 'application/json',cookie:'old=ignored'},
      body:new URLSearchParams({id_token:'local-only',...options.extra})
    }),{VFINAL_QA_AUTHORITY:authority,VFINAL_QA_SESSIONS:{get:assert.fail,put:assert.fail},
      VFINAL_QA_MEMBER_RESOLVER:{fetch:assert.fail},VFINAL_QA_RESOLVER_SECRET:'x'.repeat(32),
      VFINAL_QA_LINE_SESSION_SECRET:'z'.repeat(32)});
    const body = await res.text();
    if(!res.ok) {
      assert.equal(res.headers.has('set-cookie'),false);
      assert.equal(res.headers.has('location'),false);
      assert.match(res.headers.get('cache-control'),/no-store/);
    }
    assert.doesNotMatch(body,/local-only|U[a-f0-9]{32}|old=ignored|sample-public|sample-private/);
    return {res,body,events};
  }

  for(const [name,opts] of [['Curated',{}],['SĪGIL',{claims:{...claims,sub:sigil},home:'sigil'}]]) {
    check(name+' verifies LINE, then QA list, then profile, then Member Pages',async()=>{
      const {res,events}=await start(opts);
      assert.equal(res.status,200);
      assert.deepEqual(events,['line','allowlist','profile','member']);
    });
  }
  for(const [name,opts,status,code,events] of [
    ['wrong origin',{origin:'https://other.invalid'},403,'QA_ORIGIN_NOT_ALLOWED',[]],
    ['forged lane',{extra:{world:'sigil'}},400,'QA_START_BODY_INVALID',[]],
    ['LINE rejects token',{status:400},401,'QA_LINE_TOKEN_INVALID',['line']],
    ['LINE unavailable',{status:503},502,'QA_LINE_VERIFICATION_UNAVAILABLE',['line']],
    ['wrong channel',{claims:{...claims,aud:'other'}},401,'QA_LINE_TOKEN_INVALID',['line']],
    ['expired',{claims:{...claims,exp:1}},401,'QA_LINE_TOKEN_INVALID',['line']],
    ['malformed subject',{claims:{...claims,sub:[curated]}},401,'QA_LINE_TOKEN_INVALID',['line']],
    ['unknown account',{claims:{...claims,sub:'U'+'d'.repeat(32)}},401,'QA_LINE_ACCOUNT_NOT_VERIFIED',['line','allowlist']],
    ['QA disabled',{config:{QA_ENABLED:'false'}},401,'QA_LINE_ACCOUNT_NOT_VERIFIED',['line','allowlist']],
    ['invalid mapping',{config:{PRIVATE_QA_CLIENT_BY_SUBJECT:{[sigil]:'sample-public'}}},401,'QA_LINE_ACCOUNT_NOT_VERIFIED',['line','allowlist']],
    ['authority unavailable',{unavailable:true},503,'QA_LINE_AUTHORITY_UNAVAILABLE',['line','allowlist']],
    ['no evidence',{home:null},409,'QA_HOME_AUDIENCE_UNCONFIRMED',['line','allowlist','profile']],
    ['wrong Home',{home:'sigil'},409,'QA_HOME_AUDIENCE_UNCONFIRMED',['line','allowlist','profile']],
    ['reader offline',{offline:true},503,'QA_HOME_AUDIENCE_UNAVAILABLE',['line','allowlist','profile']],
    ['no member resolution',{unresolved:true},409,'QA_MEMBER_UNRESOLVED',['line','allowlist','profile','member']]
  ]) check(name,async()=>{
    const r=await start(opts);
    assert.equal(r.res.status,status);
    assert.equal(JSON.parse(r.body).error.code,code);
    assert.deepEqual(r.events,events);
  });
  check('browser can choose a new account only by explicit action',async()=>{
    const r=await start({accept:'text/html',claims:{...claims,sub:'U'+'c'.repeat(32)}});
    assert.equal(r.res.status,401);
    assert.match(r.body,/เลือกบัญชี LINE QA/);
    assert.match(r.body,/vfinal_parity=1&amp;return_to=%2Fmy-mmd%2Fentry/);
    assert.doesNotMatch(r.body,/<script|refresh|id_token|<form/i);
  });
  check('member check failure acknowledges LINE QA without forcing a switch',async()=>{
    const r=await start({accept:'text/html',home:null});
    assert.equal(r.res.status,409);
    assert.match(r.body,/ยืนยันบัญชี LINE QA แล้ว/);
    assert.doesNotMatch(r.body,/return_to|<script|refresh|id_token|<form/i);
  });
}

test('adapter refuses an unexpected source',()=>assert.throws(()=>confirmLineFirst(prepared),/Unexpected LINE QA/));
await verifyEntry(prepared,read('shared.mjs'),read('baseline/qa-session-store.mjs'),'pinned QA');
