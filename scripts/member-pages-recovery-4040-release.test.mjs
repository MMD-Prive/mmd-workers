import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {patchPairs,patchModule,release4040,buildCandidate} from './member-pages-recovery-4040-release.mjs';
const targets=['model-console-live-entrypoint.js','member-reads-3522.mjs'];
test('patches only exact counts in both reviewed modules; rejects drift',()=>{
  for(const name of targets){
    const pairs=patchPairs(name);
    const before=Buffer.from(pairs.flatMap(([old,,count])=>Array(count).fill(old)).join('\n'));
    const after=Buffer.from(pairs.flatMap(([,next,count])=>Array(count).fill(next)).join('\n'));
    assert.deepEqual(patchModule(name,before),after);
    assert.throws(()=>patchModule(name,Buffer.concat([before,Buffer.from('\n'+pairs[0][0])])),/occurrence drift/);
    assert.throws(()=>patchModule(name,Buffer.from('unrelated')),/occurrence drift/);
  }
  assert.throws(()=>patchModule('unrelated.js',Buffer.from('source')),/unexpected patch module/);
  assert.throws(()=>buildCandidate([]));
});
test('no production read/write before owner approval',async()=>{
  const env={EXPECTED_VERSION:'8ab294d4-6860-4885-bacc-be19486266eb',EXPECTED_DEPLOYMENT:'141fe125-fc09-4b7e-a584-ee48b4a7c257'};
  let touched=0;
  const deny=async()=>{throw Error('approval not verified')};
  const forbidden=async()=>{touched++;throw Error('unexpected API access')};
  await assert.rejects(release4040({env,approve:deny,read:forbidden,write:forbidden,save:()=>{}}),/approval not verified/);
  assert.equal(touched,0);
  await assert.rejects(release4040({env:{...env,EXPECTED_VERSION:'wrong'},approve:deny,read:forbidden,write:forbidden,save:()=>{}}));
  assert.equal(touched,0);
});
test('protected manual release mode has pinned base, reviewed job and no push trigger',()=>{
  const wf=readFileSync(new URL('../.github/workflows/deploy-member-pages-worker-code-only.yml',import.meta.url),'utf8');
  assert.match(wf,/recovery-4040-release:[\s\S]*?needs: \[production-approval\]\s+environment: member-pages-code-only-owner/);
  const job=wf.slice(wf.indexOf('  recovery-4040-release:'));
  for(const term of ['workflow_dispatch',"github.ref == 'refs/heads/main'","github.run_attempt == 1",'inputs.production_approved == true','inputs.approved_sha == github.sha','8ab294d4-6860-4885-bacc-be19486266eb','141fe125-fc09-4b7e-a584-ee48b4a7c257','node scripts/member-pages-recovery-4040-release.mjs --execute-approved'])assert.ok(job.includes(term),term);
});
