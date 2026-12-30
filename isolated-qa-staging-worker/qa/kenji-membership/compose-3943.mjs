// Refresh only the existing isolated signup diagnostic. No route or live payment changes.
import {createHash} from 'node:crypto';
import {readFile,writeFile,mkdir,realpath} from 'node:fs/promises';
import {join,resolve,dirname} from 'node:path';
import {fileURLToPath} from 'node:url';
export const BASE_VERSION='f8b23b2f-09b0-48ec-96f8-c30676d0225b';
export const SOURCE_SHA='f8e030f0b678d7035221797232658002b1dfbc17';
export const TARGET='mmd-isolated-qa-staging';
export const BASE_PIN='1d3ad5fc3b368bc16c763b2ba10a5817c4578faf1eaee011c8f521b909d98822';
export const SOURCE_PINS=Object.freeze({
  "payments-worker/reviewed-membership-write-through.js": "39540ea088318da5e8eb104b6c68c259e974f4cf",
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
  "payments-worker/membership-line-binding.js": "1f7f3c2b80ccdb6336a63eb944123d0ac493ec0a",
  "shared/liff-signup-package.mjs": "c5d9d117e17f9c5696e528bdf61cb40e1975115a",
  "payments-worker/lib/membership-airtable.js": "3ce17cde2c9fdba990bc81bd803b8a565d444122",
  "shared/care-back-one-plus-one.mjs": "6d5937ce99b3c5bf063472308c7c16ed881710db"
});
export const PREVIOUS=Object.freeze({
  "pr3943/shared/public-renewal.mjs": "6bf128272d66ded06865629f11ff740ccee702b9d1929bc44b2eec9ccb1a0834",
  "pr3943/shared/hype-protected-room-change.mjs": "441d43342ccfbb32c401bf74540a9de31a6311afc9774166d8c42d93d5e9a8ef",
  "pr3943/shared/membership-promotion-policy.mjs": "8625bf2778bd4231d0ea7846fafed5f335c3b11327ebd622afc6559492a2ca25",
  "pr3943/payments-worker/membership-line-binding.js": "92080a36593ddd1290c8c201e1b942bb527d2646e924c08b113427100cf2c2b8",
  "pr3943/isolated-qa-staging-worker/qa/kenji-membership/post-payment-projection-3943.mjs": "b73659393211d8d15982545c4cb34e1c9ed4714402f4b6c47f2fbb76397b4c55",
  "pr3943/auth-worker/src/member-entitlement-resolver.js": "bc96e87a4b3fcda12233bd8d9de90d77e6619f28d078cec1491eb8583270f52b",
  "pr3943/payments-worker/lib/payment-primitives.js": "4e62b2e5fe945ea425fb8aa3961b42bdd427e3b99069e31ca566b6aed45a9d9d",
  "pr3943/shared/payment-intelligence.mjs": "ac2a5372b93aa3da02d50395e218d95c9f4184e405dedb3b677c7ed90f41f8da",
  "pr3943/payments-worker/liff-proof-projection.mjs": "dc02cc12e8bb321e630f51d6ccceaa87c4d9cc666883fcda8c3116e3f2bd3d55",
  "pr3943/payments-worker/membership-promotions-read.js": "0e335e5cb0211c329771aed28099d1dcd8679a28f510687ba6893618c86d28db",
  "pr3943/shared/liff-signup-package.mjs": "2d6e2e81635cc6863ffcc74eff490eaafc8d20019da51db45648b8ddccf59799",
  "pr3943/shared/membership-promotions.mjs": "5774c49c0aa0400820f80ce174cd3fc66d7a63b5e0532281cda03580b1bbc649",
  "pr3943/payments-worker/reviewed-membership-write-through.js": "659ee1c8188b8f4aff87e9c2fbbf418aa069fcc2d6a4861f8096b9406deb173f",
  "pr3943/shared/owner-renewal-approval.mjs": "94df38eccdbc90c0552c7030e99aa8e388be078533d64da48bb532d055d092e7"
});
const SOURCE_DIR='isolated-qa-staging-worker/qa/kenji-membership';
export const sha256=content=>createHash('sha256').update(content).digest('hex');
function gitSha(body){const b=Buffer.from(body);return createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');}
export function patchHandoff(source){
  if(sha256(source)!==BASE_PIN || !source.includes("ROOT+'/post-payment-check'"))throw Error('Kenji QA v444 baseline mismatch');
  return source;
}
export const MENU_PIN='a15ccd1748b15f58959313463bb6aeb751ab786e3dbd7c3e42d126fb6063e37f';
export function patchMenu(source,route){
  if(sha256(source)!==MENU_PIN)throw Error('QA menu drift');
  if(route!=='https://liff.line.me/2012247942-w3oDpgpB/?intent=status&view=home&section=updates')throw Error('Wrong Next LV route');
  const anchor="<h1>Rich Menu</h1><nav>";
  if(source.split(anchor).length!==2)throw Error('Ambiguous menu');
  return source.replace(anchor,anchor+'<a href="'+route.replaceAll('&','&amp;')+'"><small>Private</small> PRIVÉ UPDATE ↗</a>').replace('ทั้ง 7 ปุ่ม','Rich Menu');
}
export async function compose(input,output,repoRoot,version){
  if(version!==BASE_VERSION)throw Error('Active QA version mismatch');
  patchHandoff(await readFile(join(input,'kenji-membership-signup.mjs'),'utf8'));
  const changes={};
  for(const [path,pin] of Object.entries(SOURCE_PINS)){
    const src=await readFile(join(repoRoot,path),'utf8');
    if(gitSha(src)!==pin)throw Error('Candidate blob mismatch: '+path);
    changes['pr3943/'+path]=src;
  }
  const adapterPath=SOURCE_DIR+'/post-payment-projection-3943.mjs';
  const adapter=await readFile(join(repoRoot,adapterPath),'utf8');
  if(!adapter.includes("export const CANDIDATE_SHA = '"+SOURCE_SHA+"'"))throw Error('Diagnostic source mismatch');
  changes['pr3943/'+adapterPath]=adapter;
  const manifest={worker:TARGET,base_version:BASE_VERSION,candidate_sha:SOURCE_SHA,modules:{}};
  for(const [name,body] of Object.entries(changes)){
    const before=await readFile(join(input,name)).then(sha256,e=>{if(e.code==='ENOENT')return null;throw e;});
    if(before!==(PREVIOUS[name]??null))throw Error('QA module drift: '+name);
    const after=sha256(body);
    if(before!==after)manifest.modules[name]={before,after,bytes:Buffer.byteLength(body)};
  }
  // Generate the link from the same trusted request path as the QA navigation test.
  const {resolveRichMenuNavigation}=await import('../../../member-dashboard-chat-worker/src/rich-menu-navigation-reply.mjs');
  const event={type:'postback',postback:{data:'mmd_action=rich_menu&menu=private&button=4'}};
  const qaRequest=new Request('https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev/qa/line-menu');
  const reply=await resolveRichMenuNavigation(event,{qaRequest});
  const menu='qa-menu-links.mjs';
  changes[menu]=patchMenu(await readFile(join(input,menu),'utf8'),reply.cta_route);
  manifest.modules[menu]={before:MENU_PIN,after:sha256(changes[menu]),bytes:Buffer.byteLength(changes[menu])};
  await mkdir(output,{recursive:false});
  for(const name of Object.keys(manifest.modules)){
    const p=join(output,name);await mkdir(dirname(p),{recursive:true});await writeFile(p,changes[name],{flag:'wx'});
  }
  await writeFile(join(output,'delta.json'),JSON.stringify(manifest,null,2)+'\n',{flag:'wx'});
  return manifest;
}
if(process.argv[1]&&await realpath(resolve(process.argv[1])).catch(()=>null)===fileURLToPath(import.meta.url)){
  const [,,input,output,repoRoot,version]=process.argv;
  if(!input||!output||!repoRoot||!version)throw Error('usage: node compose-3943.mjs <v444-export> <new-delta-directory> <candidate-repo-root> <active-version-id>');
  console.log(JSON.stringify(await compose(resolve(input),resolve(output),resolve(repoRoot),version),null,2));
}
