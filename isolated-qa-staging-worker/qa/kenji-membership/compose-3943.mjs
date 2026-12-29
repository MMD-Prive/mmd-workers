// Existing QA overlay pattern: pin the exact deployed v435 and only add the
// #3943 post-payment diagnostic. Never rebuild over the older Git QA snapshot.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
export const BASE_VERSION='e73ae30e-4cef-4b0d-80c8-63bb72ed6950';
export const SOURCE_SHA='5a74921258869efa2d5f96b54f476e0fd7bbc3e3';
export const TARGET='mmd-isolated-qa-staging';
export const BASE_PIN='f6a307111dfd5b5b1724223830840ae44340547e5074742803c3a68abbd2e336';
export const SOURCE_PINS=Object.freeze({
  "payments-worker/reviewed-membership-write-through.js": "fb0443c635593b3c9afa0f29fbbe071235e6f611",
  "payments-worker/liff-proof-projection.mjs": "fd9df1c3b8a4dde3808da1d5727b2d68fcb096ab",
  "auth-worker/src/member-entitlement-resolver.js": "c82eb0ab9e10caa1c9dbd4b6a64b82d49be25f42",
  "shared/hype-protected-room-change.mjs": "a8dbd3627737820bda4e82c0e6e85bf27a97a203",
  "shared/membership-promotions.mjs": "b9472c45ca634ad4503ee49e7f8137a02eae5055",
  "payments-worker/membership-promotions-read.js": "9dfc88502107eafdab4227e2b538fd1d81de8975",
  "shared/owner-renewal-approval.mjs": "00a05f21a6687c518bfd9c3a7efead59b4973b56",
  "shared/public-renewal.mjs": "07b43410b09199e4b8c782df07ae7da2dddc1be5",
  "shared/payment-intelligence.mjs": "27bdc52efec4912d7d7f0d311aa54d67b6bdbf2f",
  "shared/membership-promotion-policy.mjs": "cd3dcedf7767f44b5869a1a844476b7f2535ba4e",
  "payments-worker/lib/payment-primitives.js": "849909c289145914cfc67a6eb6703cc9a4412175",
  "payments-worker/membership-line-binding.js": "acd085927b2c15064ef97910ce93a6557dc97c8f",
  "shared/liff-signup-package.mjs": "c5d9d117e17f9c5696e528bdf61cb40e1975115a"
});
const SOURCE_DIR='isolated-qa-staging-worker/qa/kenji-membership';
const IMPORT_ANCHOR="import {qaGrant} from './signup-confirm.mjs';";
const ADD_IMPORT="import {runSignup22PostPaymentCheck} from './pr3943/"+SOURCE_DIR+"/post-payment-projection-3943.mjs';";
const HANDLER_ANCHOR="  if(url.origin!==ORIGIN)return null;\n  const rc22=handleRc22Qa(request,env);if(rc22)return rc22;";
const HANDLER_INSERT=[
  "  if(url.pathname===ROOT+'/post-payment-check'){",
  "    if(!enabled(env))return fail(503,'QA_DISABLED');",
  "    if(request.method!=='GET')return fail(405,'QA_METHOD');",
  "    if(url.search!=='?candidate=3943')return fail(400,'QA_INPUT');",
  "    const result=await runSignup22PostPaymentCheck();",
  "    return json({...result,worker_version_id:env.QA_PAYMENT_EVIDENCE_VERSION?.id??null},result.ok?200:500);",
  "  }"
].join('\n');
export const sha256=content=>createHash('sha256').update(content).digest('hex');
function gitSha(body){const b=Buffer.from(body);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
function replaceOnce(source,anchor,replacement){if(source.split(anchor).length!==2)throw Error('Unexpected QA patch anchor');return source.replace(anchor,replacement);}
export function patchHandoff(source){
  if(sha256(source)!==BASE_PIN)throw Error('Kenji QA v435 baseline mismatch');
  return replaceOnce(replaceOnce(source,IMPORT_ANCHOR,IMPORT_ANCHOR+'\n'+ADD_IMPORT),HANDLER_ANCHOR,
    '  if(url.origin!==ORIGIN)return null;\n'+HANDLER_INSERT+'\n  const rc22=handleRc22Qa(request,env);if(rc22)return rc22;');
}
export async function compose(input,output,repoRoot){
  const changes={'kenji-membership-signup.mjs':patchHandoff(await readFile(join(input,'kenji-membership-signup.mjs'),'utf8'))};
  for(const [path,pin] of Object.entries(SOURCE_PINS)){
    const src=await readFile(join(repoRoot,path),'utf8');
    if(gitSha(src)!==pin)throw Error('Candidate blob mismatch: '+path);
    changes['pr3943/'+path]=src;
  }
  const adapterPath=SOURCE_DIR+'/post-payment-projection-3943.mjs';
  changes['pr3943/'+adapterPath]=await readFile(join(repoRoot,adapterPath),'utf8');
  const manifest={worker:TARGET,base_version:BASE_VERSION,candidate_sha:SOURCE_SHA,modules:{}};
  await mkdir(output,{recursive:false});
  for(const [name,body] of Object.entries(changes)){
    const p=join(output,name);await mkdir(dirname(p),{recursive:true});await writeFile(p,body,{flag:'wx'});
    manifest.modules[name]={before:name==='kenji-membership-signup.mjs'?BASE_PIN:null,after:sha256(body),bytes:Buffer.byteLength(body)};
  }
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
if(process.argv[1]&&await realpath(resolve(process.argv[1])).catch(()=>null)===fileURLToPath(import.meta.url)){
  const [,,input,output,repoRoot]=process.argv;
  if(!input||!output||!repoRoot)throw Error('usage: node compose-3943.mjs <v435-export-directory> <new-delta-directory> <candidate-repo-root>');
  console.log(JSON.stringify(await compose(resolve(input),resolve(output),resolve(repoRoot)),null,2));
}
