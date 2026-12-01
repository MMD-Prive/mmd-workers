import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {pins,applyExact,build,paths,transport,releaseBlocker} from './kenji-3322-upload.mjs';
const sha=x=>createHash('sha256').update(x).digest('hex');
test('candidate exact anchors and reverse work on UTF-16 fixture',()=>{
 const base=pins.patches.map(h=>h.before).join('\n// 🔎\n');
 let code=base;
 const patches=pins.patches.map(h=>{const offset=code.indexOf(h.before);code=code.replace(h.before,()=>h.after);return {...h,offset};});
 const p={...pins,patches,baseline_sha256:sha(base),candidate_sha256:sha(code)};
 assert.equal(applyExact(Buffer.from(base),p).toString(),code);
 assert.throws(()=>applyExact(Buffer.from(base+'!'),p),/baseline entry drift/);
 assert.throws(()=>build({versionId:pins.baseline_version,modules:new Map()}),/module set drift/);
});
test('scoped LINE parity is pinned and no default authority to upload',()=>{
 assert.match(pins.line_parity.scope,/^LINE approved_qa_promo/);
 assert.equal(pins.line_parity.baseline_entry_sha256,pins.baseline_sha256);
 assert.equal(pins.line_parity.candidate_entry_sha256,pins.candidate_sha256);
 assert.equal(pins.line_parity.unchanged_companion_count,19);
 assert.equal(pins.release_ready,false);
 assert.equal(releaseBlocker(),'blocked-live-owner-readback');
 assert.equal(releaseBlocker(async()=>({verified:true,enabled:false,version:5})),'blocked-source-map-alignment');
});
test('transport denies all writes by default, and never allows traffic writes',async()=>{
 let calls=0;
 const fetcher=async(url,o)=>{calls++;assert.equal(o.redirect,'error');return Response.json({success:true,result:{}});};
 const call=transport('fixture',fetcher), writer=transport('fixture',fetcher,true);
 await assert.rejects(call(paths.upload,'POST',new FormData()),/outside upload-only scope/);
 await assert.rejects(writer(paths.deployment,'POST',new FormData()),/outside upload-only scope/);
 await assert.rejects(writer(paths.settings,'PATCH',new FormData()),/outside upload-only scope/);
 assert.equal(calls,0);
 await call(paths.deployment);await writer(paths.upload,'POST',new FormData());
 assert.equal(calls,2);
});
test('only dispatch on reviewed main with existing Owner gates reaches credential job',()=>{
 const y=readFileSync(new URL('../.github/workflows/kenji-3322-upload-only.yml',import.meta.url),'utf8');
 assert.ok(!/^  push:/m.test(y));
 assert.equal(y.match(/github.event_name == 'workflow_dispatch' && github.ref == 'refs\/heads\/main' && github.actor == 'mmdprive' && github.run_attempt == 1/g)?.length,2);
 assert.match(y,/uses: \.\/\.github\/workflows\/admin-production-approval\.yml/);
 assert.match(y,/needs: \[contracts, production-approval\]/);
 assert.match(y,/environment: mmd-production-mutation/);
 assert.doesNotMatch(y.split('  production-approval:')[0],/secrets\./);
});
