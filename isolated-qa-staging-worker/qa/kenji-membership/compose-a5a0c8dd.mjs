// Run against a fresh export of the exact deployed QA baseline; never rebuild from the older repo snapshot.
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
export const BASE_VERSION="a5a0c8dd-42e1-4a4b-b8ed-5bbe68bf8183";
export const PINS=Object.freeze({
  "entry3250.mjs":"063d327b37388d58dbcfcea6a77a66d91e2cd64eede0d604599404b4db044730",
  "kenji-cta-qa.mjs":"e877e873e3b49a1b133d7e75fa088d3aea88f4f62f98a9a2d227ef9ef59b6b2d"
});
const sha=s=>createHash("sha256").update(s).digest("hex");
const replaceOnce=(s,old,value)=>{
  if(s.split(old).length!==2)throw Error("unexpected patch anchor: "+old);
  return s.replace(old,value);
};
export function patchEntry(s){
  s=replaceOnce(s,"import {readCouponCheckout} from './kenji-cta-qa.mjs';",
    "import {readCouponCheckout,kenjiSignupCheckoutQa} from './kenji-cta-qa.mjs';\nimport {handleKenjiSignupQa} from './kenji-membership-signup.mjs';");
  return replaceOnce(s,"const auto = await autoRenewal(r,e,{verifyLineToken,stageAccess,readSmallBody,skin});",
    "const signup = await handleKenjiSignupQa(r,e,{verifyLineToken,verifiedHomeAccount,readSmallBody,checkout:kenjiSignupCheckoutQa});\n    if (signup) return signup;\n    const auto = await autoRenewal(r,e,{verifyLineToken,stageAccess,readSmallBody,skin});");
}
export function patchCheckout(s){
  for(const name of ["receiptStoreForAccount","readReceipt","currentSignupOffer","privateCheckoutResponse"]){
    if(!new RegExp("(?:function|const|let)\\s+"+name+"\\b").test(s))throw Error("missing checkout dependency "+name);
  }
  if(!s.includes('import { premiumCheckoutSandbox, checkoutPremiumOffer, temporaryCheckout } from "./premium-official-verify-sandbox.mjs";'))throw Error("missing temporary receipt guard import");
  if(s.includes("kenjiSignupCheckoutQa"))throw Error("already patched");
  return s+"\nimport {makeKenjiSignupCheckout} from './kenji-membership-signup.mjs';\nexport const kenjiSignupCheckoutQa=makeKenjiSignupCheckout({receiptStoreForAccount,readReceipt,currentSignupOffer,temporaryCheckout,privateCheckoutResponse});\n";
}
export async function compose(input,output){
  const manifest={baseVersion:BASE_VERSION,worker:"mmd-isolated-qa-staging",modules:{}};
  const changes={};
  for(const [name,pin] of Object.entries(PINS)){
    const raw=await readFile(join(input,name));
    if(sha(raw)!==pin)throw Error("baseline mismatch: "+name);
    changes[name]=name==="entry3250.mjs"?patchEntry(raw.toString("utf8")):patchCheckout(raw.toString("utf8"));
  }
  changes["kenji-membership-signup.mjs"]=await readFile(new URL("./signup-handoff.mjs",import.meta.url),"utf8");
  await mkdir(output,{recursive:false});
  for(const [name,body] of Object.entries(changes)){
    await writeFile(join(output,name),body,{flag:"wx"});
    manifest.modules[name]={before:PINS[name]??null,after:sha(body),bytes:Buffer.byteLength(body)};
  }
  await writeFile(join(output,"delta.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx"});
  return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const [, ,input,output]=process.argv;
  if(!input||!output)throw Error("usage: node compose-a5a0c8dd.mjs <export-directory> <new-delta-directory>");
  console.log(JSON.stringify(await compose(resolve(input),resolve(output)),null,2));
}
