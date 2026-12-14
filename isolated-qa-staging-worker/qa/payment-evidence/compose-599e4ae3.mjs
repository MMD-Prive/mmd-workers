// Apply only to the exact live v286 QA export. Never rebuild from the older repository snapshot.
import {readFile,writeFile,mkdir} from "node:fs/promises";
import {createHash} from "node:crypto";
import {resolve,join} from "node:path";
import {fileURLToPath} from "node:url";
export const BASE_VERSION="599e4ae3-0a01-4b65-a037-1761e07b34ea";
export const PINS=Object.freeze({
 "entry3250.mjs":"8e9ba2532409fc9a28dd7bbfe7760b728e0a8decfd26d000935a468ae49aaeef",
 "qa-job-slip-trial.mjs":"07c6e18f6ff4930f57696b27b17f781f1e61e787f5e4c77d34608a7615d7f920",
 "blackcard-page.mjs":"890c06af2a55f2ee1a8631d61f578885d1ae64c26d9087217a23b786c4124c3e",
 "kenji-cta-qa.mjs":"c8c37997af3a31ca7b5e3d275c96b88811243bb3182c08d363bfa97187ee2cc2"
});
const replaceOnce=(s,old,value)=>{
 if(s.split(old).length!==2)throw Error("unexpected QA patch anchor");
 return s.replace(old,()=>value);
};
export function patchModule(name,s){
 if(name==="entry3250.mjs"){
  s=replaceOnce(s,"export default {\n  async scheduled","const evidenceBase = {\n  async scheduled");
  return "import {withPaymentEvidence} from './payment-evidence.mjs';\n"+s+
   "\nexport {KenjiPaymentQaEvidence} from './payment-evidence-reader.mjs';\nexport default withPaymentEvidence(evidenceBase,verifiedHomeAccount);\n";
 }
 if(name==="qa-job-slip-trial.mjs"){
  s=replaceOnce(s,"return page(id+' · จำลองชำระเงิน',body,{active:'history',allowPaymentForm:!done});",
   "const response=page(id+' · จำลองชำระเงิน',body,{active:'history',allowPaymentForm:!done});\n    if(response.ok) await recordJobTrialEvidence(env,trial);\n    return response;");
  return "import {recordJobTrialEvidence} from './payment-evidence.mjs';\n"+s;
 }
 if(name==="blackcard-page.mjs"){
  s=replaceOnce(s,"blackCardPage(req,service,owner)","blackCardPage(req,service,owner,env)");
  s=replaceOnce(s,"if(current.active)return render(current);","if(env)await recordBlackCardEvidence(env,current);\n   if(current.active)return render(current);");
  s=replaceOnce(s,"if(saved.status!==200)return new Response(null,{status:saved.status,headers});","if(saved.status!==200)return new Response(null,{status:saved.status,headers});\n if(env)await recordBlackCardEvidence(env,{...saved,active:true},true);");
  return "import {recordBlackCardEvidence} from './payment-evidence.mjs';\n"+s;
 }
 if(name==="kenji-cta-qa.mjs")return replaceOnce(s,"blackCardPage(request,env.BLACKCARD_QA,account.accountKey)","blackCardPage(request,env.BLACKCARD_QA,account.accountKey,env)");
 throw Error("unsupported module");
}
const sha=b=>createHash("sha256").update(b).digest("hex");
export async function compose(input,output){
 const changed={};
 for(const [name,pin] of Object.entries(PINS)){
  const raw=await readFile(join(input,name));
  if(sha(raw)!==pin)throw Error("baseline mismatch: "+name);
  changed[name]=patchModule(name,raw.toString("utf8"));
 }
 changed["payment-evidence.mjs"]=await readFile(new URL("./evidence.mjs",import.meta.url),"utf8");
 changed["payment-evidence-reader.mjs"]=await readFile(new URL("./reader.mjs",import.meta.url),"utf8");
 await mkdir(output,{recursive:false});
 const modules={};
 for(const [name,body] of Object.entries(changed)){
  await writeFile(join(output,name),body,{flag:"wx"});
  modules[name]={before:PINS[name]??null,after:sha(body),bytes:Buffer.byteLength(body)};
 }
 const manifest={worker:"mmd-isolated-qa-staging",baseVersion:BASE_VERSION,modules,requiresBindings:["QA_PAYMENT_EVIDENCE_ENABLED","QA_PAYMENT_EVIDENCE_VERSION"]};
 await writeFile(join(output,"delta.json"),JSON.stringify(manifest,null,2)+"\n",{flag:"wx"});
 return manifest;
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url)){
 const [, ,input,output]=process.argv;
 if(!input||!output)throw Error("usage: node compose-599e4ae3.mjs <exact-v286-export> <new-delta-dir>");
 console.log(JSON.stringify(await compose(resolve(input),resolve(output)),null,2));
}
