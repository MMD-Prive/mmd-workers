// Offline only. node compose-v275.mjs <V275 module export> <new delta directory>
// The git artifact predates the hosted Kenji patch. Never rebuild from it or
// copy V274's entry point. A delta is not evidence that the services are bound.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const coupon = 'vfinal-coupons.mjs';
const sha = bytes => createHash('sha256').update(bytes).digest('hex');
const manifest = hashes => sha(JSON.stringify(Object.keys(hashes).sort().map(k => [k,hashes[k]])));
const pinned = JSON.parse(readFileSync(new URL('./v275.modules.json',import.meta.url)));
const baseHash = '5b9f2f1536ef98e49c1deeab8768749910480ffa3108760bfea78ed4c83f8a75';
const resultHash = 'def9a48f3dab4f52521101e6b7be302de5d58c2b19682d85c4c8583076dfc1df';
const couponHash = '1ee8c86657ba1b3319df4d997a63b0991a8a8fbb27117d5629f998960dbb86b5';

export function planV275({worker,versionId,release,hashes}, bytes) {
  if (worker !== 'mmd-isolated-qa-staging' || versionId !== 'abdda15d-7073-4d4f-b95e-45e990efc8a8' ||
      release !== '1c35f9f9e4643ea71d18303e940460eaae40a8973775893cdfeb2c5b4f501331' ||
      Object.keys(hashes).length !== 93 || manifest(hashes) !== baseHash) throw Error('Expected staging V275');
  if (sha(bytes) !== couponHash) throw Error('Unexpected V274 coupon reader');
  const next = {...hashes,[coupon]:couponHash};
  if (manifest(next) !== resultHash) throw Error('Unexpected candidate manifest');
  return {
    worker, versionId, release, baseHash, resultHash, hashes:next,
    replace:[coupon], gatewayVarsDelta:{QA_CARE_BACK_SOURCE:'verified'},
    memberPagesPrerequisites:{
      service:'member-pages-line-qa', mode:{QA_VERIFIED_RECEIPT_MODE:'issued-only'},
      readers:['QA_VERIFIED_MEMBER_HISTORY','QA_VERIFIED_CAMPAIGN_GRANTS','QA_VERIFIED_PREMIUM_EVIDENCE'],
    },
  };
}

function collect(root, dir='', hashes=Object.create(null)) {
  for (const entry of readdirSync(join(root,dir),{withFileTypes:true})) {
    const name = dir + entry.name;
    if (entry.isDirectory()) collect(root,name+'/',hashes);
    else if (entry.isFile() && Object.hasOwn(pinned.hashes,name))
      hashes[name] = sha(readFileSync(join(root,name)));
    else throw Error('Unexpected file in module export');
  }
  return hashes;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , root, dest] = process.argv;
  if (!root || !dest) throw Error('Expected V275 module directory and new delta directory');
  const bytes = readFileSync(new URL('./'+coupon,import.meta.url));
  const delta = planV275({...pinned,hashes:collect(root)},bytes);
  mkdirSync(dest,{mode:0o700});
  writeFileSync(join(dest,coupon),bytes,{flag:'wx'});
  writeFileSync(join(dest,'delta.json'),JSON.stringify(delta,null,2)+'\n',{flag:'wx'});
}
