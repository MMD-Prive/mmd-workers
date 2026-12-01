import test from 'node:test';
import {generateKeyPairSync,sign} from 'node:crypto';
import {readOwnerState} from './owner-readback.mjs';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {build, companions, configDigest, paths, pins, preflight, sha, transport, validateBundle, validatePins} from './preflight.mjs';

test('exact #3318 pins include immutable live companions and source map', () => {
  validatePins();
  assert.equal(pins.pull_request,3318);
  assert.equal(Object.keys(companions).length,12);
  assert.match(companions['member-home.mjs'],/^eb922379/);
  assert.ok(companions['guide-notification-entry.js.map']);
  assert.throws(()=>build(Buffer.from('different baseline')));
});
test('bundle must belong to the pinned version and include the whole module set', () => {
  const m=Object.keys(companions).map(name=>({name,content_base64:'YQ=='}));
  assert.throws(()=>validateBundle({id:'unapproved',main_module:pins.candidate.entry,modules:m}));
  assert.throws(()=>validateBundle({id:pins.baseline.version_id,main_module:pins.candidate.entry,modules:m}),/module or source map drift/);
  assert.throws(()=>validateBundle({id:pins.baseline.version_id,main_module:pins.candidate.entry,modules:[...m,{name:pins.candidate.entry,content_base64:'YQ=='}]}),/module byte drift/);
});
test('Cloudflare credential can only reach four exact GET paths and never follows redirects', async () => {
  let calls=0;
  const call=transport('fixture',async (url,opt)=>{
    ++calls;
    assert.equal(opt.method,'GET');
    assert.equal(opt.redirect,'error');
    assert.ok(url.startsWith('https://api.cloudflare.com/client/v4/accounts/'));
    return Response.json({success:true,result:{}});
  });
  for(const path of Object.values(paths)) await call(path);
  for(const path of [paths.deployments+'/write',paths.settings+'?write=true','/accounts/other/workers']) await assert.rejects(call(path),/outside pinned/);
  assert.equal(calls,4);
});
test('config fingerprint preserves scope and does not include secret values', () => {
  const s={bindings:[{name:'SECRET',type:'secret_text',text:'fixture'},{name:'MODEL',type:'plain_text',text:'false'}]};
  assert.equal(configDigest(s),configDigest({bindings:[{...s.bindings[1]},{...s.bindings[0],text:'different fixture'}]}));
  assert.notEqual(configDigest(s),configDigest({bindings:[s.bindings[0],{...s.bindings[1],text:'true'}]}));
});
test('traffic drift fails closed and still leaves a non-release receipt', async () => {
  const receipts=[];
  await assert.rejects(preflight({
    call:async p=>{assert.equal(p,paths.deployments);return {deployments:[{id:'different',versions:[]}]};},
    save:r=>receipts.push(r),syntax:()=>assert.fail('must not build on drift')
  }),/deployment drift/);
  assert.equal(receipts.at(-1).phase,'verify-baseline-and-config');
  assert.equal(receipts.at(-1).release_ready,false);
});
test('Owner approval is dispatch-only and the workflow contains no release writer', () => {
  const y=readFileSync(new URL('../../.github/workflows/kenji-3318-release-preflight.yml',import.meta.url),'utf8');
  const s=readFileSync(new URL('./preflight.mjs',import.meta.url),'utf8');
  assert.match(y,/uses: \.\/\.github\/workflows\/admin-production-approval\.yml/);
  assert.match(y,/needs: \[production-approval\]\n    environment: mmd-production-mutation/);
  assert.equal((y.match(/github\.event_name == 'workflow_dispatch' && github\.ref == 'refs\/heads\/main' && github\.actor == 'mmdprive' && github\.run_attempt == 1/g)||[]).length,2);
  assert.equal((y.match(/CLOUDFLARE_API_TOKEN:/g)||[]).length,1);
  assert.doesNotMatch(y,/wrangler deploy|versions upload|node .*upload\.mjs/);
  assert.doesNotMatch(s,/method:\s*['"](?:POST|PATCH|PUT|DELETE)['"]/);
  assert.match(s,/stage\('blocked-owner-runtime-readback'\)/);
});
if(process.env.KENJI_3318_BASELINE_ENTRY) test('verified baseline builds exact candidate and reverses losslessly',()=>{
  assert.equal(sha(build(readFileSync(process.env.KENJI_3318_BASELINE_ENTRY))),pins.candidate.entry_sha256);
});

test('no reviewed issuer means no fetch and no release',async()=>{
  let calls=0;
  const r=await readOwnerState({context:{},request:()=>{calls++;}});
  assert.equal(calls,0);
  assert.deepEqual(r,{verified:false,reason:'owner_readback_contract_not_provisioned'});
});
test('only fresh, signed, same-run observations matching both controls pass',async()=>{
  const {privateKey,publicKey}=generateKeyPairSync('ed25519');
  const policy={url:'https://mmdbkk.com/internal/fixture-only',issuer_public_key:publicKey.export({format:'pem',type:'spki'}),
    overlay_sha256:'a'.repeat(64),kill_enabled:false,kill_version:7};
  const context={worker:pins.worker,repository:'MMD-Prive/mmd-workers',run_id:'123',workflow_sha:'b'.repeat(40),
    source_merge_sha:pins.source_merge_sha,candidate_sha256:pins.candidate.entry_sha256,baseline_version:pins.baseline.version_id};
  for(const mode of ['valid','wrong-run','wrong-baseline','wrong-nonce','unsigned','stale','overlay-drift','kill-drift','denied']){
    const r=await readOwnerState({policy,context,clock:()=>200000,request:async(url,opt)=>{
      assert.equal(opt.method,'GET');assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');
      assert.deepEqual(opt.headers,{accept:'application/json'});
      if(mode==='denied') return new Response(null,{status:403});
      const p={schema:'kenji-owner-runtime-readback-v1',...context,nonce:url.searchParams.get('nonce'),observed_at_ms:199999,
        overlay_sha256:policy.overlay_sha256,model_keyword_auto_reply:{enabled:false,version:7}};
      if(mode==='wrong-run')p.run_id='124';if(mode==='wrong-baseline')p.baseline_version='other';
      if(mode==='wrong-nonce')p.nonce='old';if(mode==='stale')p.observed_at_ms=100000;
      if(mode==='overlay-drift')p.overlay_sha256='c'.repeat(64);if(mode==='kill-drift')p.model_keyword_auto_reply.version++;
      const payload=JSON.stringify(p);
      return Response.json({payload,signature:mode==='unsigned'?'':sign(null,Buffer.from(payload),privateKey).toString('base64url')});
    }});
    assert.equal(r.verified,mode==='valid',mode);
  }
});
