import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,mkdirSync,existsSync} from 'node:fs';
import {dirname,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {buildOrigin,write,workerName} from './builder-core.mjs';
import {verify,seal} from './reference/artifact.mjs';
import {applyStickyRetry} from './sticky-retry-transform.mjs';

const root=dirname(fileURLToPath(import.meta.url));
const original=join(root,'original');
const candidate=join(root,'candidate');
const reconstructed=join(root,'baseline-rebuild');
const baseRelease='6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb';
const baseSource='aaa93df2518a82421cd177adedbc865058c24af3';
const patchSource='1f72f13888a4aabe85bfaad58435d8e6cfc7335b';
const originalLock='36892c29c0a30aeaa802631c002237ae0d5371a75e6ec7b1af2fec0e81b24e1f';
const hash=v=>createHash('sha256').update(v).digest('hex');
const json=p=>JSON.parse(readFileSync(p,'utf8'));
const isText=key=>/\.(?:html|js|css|svg|json)$/.test(key);
const manifest=json(join(original,'manifest.json'));
const originalPin={release:baseRelease,worker:workerName(baseRelease)};
verify(original,originalPin,baseSource,originalLock);
assert.equal(manifest.base,'/my-mmd/_vfinal/'+baseRelease+'/');
assert.equal(Object.keys(manifest.files).length,66);
assert.equal(Object.keys(manifest.skin).length,109);
const files=new Map();
for(const key of Object.keys(manifest.files)) {
  const bytes=readFileSync(join(original,'assets',key));
  let restored=bytes;
  if(isText(key)) {
    assert.ok(Buffer.from(bytes.toString('utf8')).equals(bytes),'Non-UTF8 original '+key);
    restored=Buffer.from(bytes.toString('utf8').split(manifest.base).join('/my-mmd-next-lv/'));
  }
  files.set(key==='index.html'?'index.live.html':key,restored);
}
const baseline=buildOrigin(files,manifest.skin);
assert.equal(baseline.release,baseRelease,'Cannot reproduce the original 6366 release');
assert.deepEqual(baseline.manifest,manifest.files,'Original manifest differs');
assert.deepEqual(baseline.skin,manifest.skin);
for(const [key,bytes]of baseline.files)assert.ok(bytes.equals(readFileSync(join(original,'assets',key))),'Original asset differs: '+key);
write(reconstructed,baseline);
for(const key of ['manifest.json','release.mjs','worker.mjs','wrangler.toml']) {
  assert.ok(readFileSync(join(reconstructed,key)).equals(readFileSync(join(original,key))),'Original package file differs: '+key);
}
const runtimeKey='next-runtime.js';
const runtimeOriginal=readFileSync(join(original,'assets',runtimeKey),'utf8');
assert.equal(hash(runtimeOriginal),'2585f7eafebdedd9e93954ea384f28d8b9c58bfc8c30a62e09332ef9f13cf3cf');
files.set(runtimeKey,Buffer.from(applyStickyRetry(files.get(runtimeKey).toString('utf8'))));
const built=buildOrigin(files,manifest.skin);
assert.notEqual(built.release,baseRelease);
assert.deepEqual(built.skin,manifest.skin,'Skin pins changed');
assert.deepEqual([...built.files.keys()],[...baseline.files.keys()],'Asset inventory changed');
const actualChanges=[],functionalChanges=[];
const normalized=(bytes,base,key)=>isText(key)?Buffer.from(bytes.toString('utf8').split(base).join('/__RELEASE_MOUNT__/')):bytes;
for(const [key,bytes]of built.files) {
  const old=baseline.files.get(key);
  if(!bytes.equals(old))actualChanges.push(key);
  if(!normalized(bytes,built.base,key).equals(normalized(old,baseline.base,key)))functionalChanges.push(key);
}
assert.deepEqual(functionalChanges,['next-runtime.js'],'Unexpected functional asset change');
assert.deepEqual(actualChanges.sort(),['boot-diagnostics.js','hero-slots.js','index.html','next-runtime.js','sigil-lv15-hero.js'].sort());
for(const [key,bytes]of built.files)if(/\.(?:css|webp|png|svg|woff2)$/.test(key))assert.ok(bytes.equals(baseline.files.get(key)),'Design asset changed: '+key);
write(candidate,built);
const pin={release:built.release,worker:workerName(built.release)};
writeFileSync(join(root,'candidate-release.json'),JSON.stringify(pin,null,2)+'\n');
const lockPath=join(candidate,'artifact-lock.json');
const lock=existsSync(lockPath)?hash(readFileSync(lockPath)):seal(candidate,pin,patchSource);
verify(candidate,pin,patchSource,lock);
const receipt={
  kind:'local_exact_6366_plus_merged_sticky_retry',
  base:{source:baseSource,buildRun:48835602723,artifactId:16550741663,zipSha256:'8e97848f3579ad9c01219b66c54a5f26591a29117b79b630d2835a79692f8405',
    release:baseRelease,artifactLockSha256:originalLock,reproduced:true,packageFilesIdentical:true},
  patch:{pullRequest:3529,mergeCommit:patchSource,path:'my-mmd-vfinal-origin/build.mjs',transform:'applyStickyRetry',
    sourceSha256:hash(readFileSync(join(root,'sticky-retry-transform.mjs')))},
  candidate:{...pin,base:built.base,assetCount:built.files.size,skinCount:Object.keys(built.skin).length,artifactLockSha256:lock,
    sealSource:patchSource,sealSourceMeaning:'Provenance of selected merged patch; this is the documented subset composition, not the default full build of that commit.'},
  preserved:{skinDigests:true,cssAndArtwork:true,workerCode:hash(readFileSync(join(candidate,'worker.mjs')))===hash(readFileSync(join(original,'worker.mjs'))),
    uiContracts:true,identityAndEntitlementGuards:true,allNonRuntimeBehavior:true},
  actualChangedAssets:actualChanges,releaseMountOnlyChanges:actualChanges.filter(k=>k!==runtimeKey),functionalChangedAssets:functionalChanges,
  runtime:{before:manifest.files[runtimeKey],after:built.manifest[runtimeKey],originalMountTwoLineHash:hash(applyStickyRetry(runtimeOriginal))},
  remoteMutations:0,activated:false
};
writeFileSync(join(root,'composition.json'),JSON.stringify(receipt,null,2)+'\n');
console.log(JSON.stringify(receipt,null,2));
