// Rebuild just the QA4049 slice of the approved staging artifact. Do not
// recompile or deploy the unrelated previews and workers in the repository.
import fs from "node:fs";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {gzipSync} from "node:zlib";
const read = path => fs.readFileSync(path,"utf8");
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const local = file => fileURLToPath(new URL(file,import.meta.url));
let worker=read(process.argv[2]);
assert.equal(sha(worker),"eae6b7e11eace61d1411edd0d0ecbb82e235abc06d2ccd521145e64edd4f07ed");
const swap = (anchor,replacement) => {
  assert.equal(worker.split(anchor).length,2,anchor.slice(0,36));
  worker=worker.replace(anchor,()=>replacement);
};
const art={}, files=["01-confirm","02-depart","03-enter-eta","04-eta-sent","05-arrive","06-working","07-finished"];
for (const theme of ["CURATED","SIGIL"]) for (const stem of files) {
  const key=theme+"/"+stem+".webp";
  const image=fs.readFileSync(local("art/"+key));
  assert.equal(image.toString("ascii",8,12),"WEBP");
  art[key]=image.toString("base64");
}
assert.equal(new Set(Object.values(art)).size,14);
const hero=read(local("hero.js")),journey=read(local("journey.mjs")).replace("export function advanceTarT","function advanceTarT");
const app=read(local("../job-model-web-v2.js"))
  .replaceAll("https://mmdbkk.com/v1/model/direct-job-gate/","/qa-4049/")
  .replaceAll('new URL("https://miniapp.line.me/2010864854-N34SgCqq/")','new URL("/qa-4049/login",location.origin)')
  .replaceAll('const LIFF = "https://miniapp.line.me/2010864854-N34SgCqq/";','const LIFF = location.origin+"/qa-4049/login";');
const labels=read(local("../../../../shared/model-job-labels.mjs")).replace("export function modelJobLabels","function modelJobLabels");
const rev="tart-"+sha(labels+hero+app+journey+JSON.stringify(art)).slice(0,10);
const base="/qa-4049/"+rev+"/";
const from=worker.indexOf("const pages4049="),split=worker.indexOf(",web4049=",from),end=worker.indexOf(",ack4049=",split);
assert.ok(from>0 && split>from && end>split);
const pages=JSON.parse(worker.slice(from+"const pages4049=".length,split));
for (const lane of ["public","private"]) {
  const anchor='<script src="/qa-4049/app.js"></script>';
  assert.ok(pages[lane].includes(anchor));
  const preload=base+(lane==="public"?"CURATED":"SIGIL")+"/01-confirm.webp";
  pages[lane]=pages[lane].replace(anchor,'<script data-art-root="'+base+'" src="'+base+'hero.js"></script><script data-art-root="'+base+'" src="/qa-4049/app.js"></script>')
    .replace('</head>','<link rel="preload" as="image" href="'+preload+'"></head>');
}
worker=worker.slice(0,from)+"const pages4049="+JSON.stringify(pages)+",web4049="+JSON.stringify(app)+worker.slice(end);
swap("let{status:c,arrival_at:l}=await Ao(t,n.session);return N({ok:!0,session:a,eta:{status:c,arrival_at:l}})",
  "let{status:c,arrival_at:l,updated_at:u}=await Ao(t,n.session);const minutes=(Date.parse(l)-Date.parse(u))/60000;return N({ok:!0,session:a,eta:{status:c,arrival_at:l,eta_minutes:Number.isInteger(minutes)&&minutes>=1&&minutes<=240?minutes:undefined}})");
swap("4049-hero-cf63d567",rev);
// Reuse the same model-safe projection as Payments and Admin on the isolated fixture.
swap('de[re]=d[re];return r(de)}if(o.op==="confirm")',
  'de[re]=d[re];Object.assign(de,modelJobLabels(d));return r(de)}if(o.op==="confirm")');
swap("  const env = {ALLOWED_ORIGINS:'https://qa.invalid',\n    MODEL_JOB_WEB_LIFF_ID:",
  "  Object.assign(job,modelJobLabels(job));\n  const env = {ALLOWED_ORIGINS:'https://qa.invalid',\n    MODEL_JOB_WEB_LIFF_ID:");
swap("async function qa4049(req,env,u){",`
${labels}
const art4049=${JSON.stringify(art)};
async function qa4049(req,env,u){
  if (req.method==="GET" && u.pathname.startsWith("${base}")) {
    const key = u.pathname.slice("${base}".length);
    if (key==="hero.js") return new Response(${JSON.stringify(hero)},{headers:{...qa4049Headers,"Content-Type":"application/javascript;charset=utf-8"}});
    if (!Object.hasOwn(art4049,key)) return halt4049();
    return new Response(Uint8Array.from(atob(art4049[key]),c=>c.charCodeAt(0)),{
      headers:{...qa4049Headers,"Cache-Control":"private,max-age=86400,immutable","Content-Type":"image/webp"}
    });
  }`);
swap("async function exercise4049(db,req){",journey+"\nasync function exercise4049(db,req){");
swap("   const res=await fx.handle(new Request(",`
   // Authorize against the existing job, role, revision and private guide first.
   const change=op==="web" && typeof data.op==="string" && data.op.startsWith("qa_");
   const input=change ? {...data,op:"current"} : data;
   const res=await fx.handle(new Request(`);
swap("body:JSON.stringify(data)}));\n   if(fx.qa.unexpected", "body:JSON.stringify(input)}));\n   if(fx.qa.unexpected");
swap("   if(res.ok){\n     state.fields=fx.fields;",`
   let response=await res.text();
   if(res.ok){
     if(op==="web" && input.op==="current"){
       const result=advanceTarT(state,fx,JSON.parse(response),data.op);
       if (!result) return Response.json({ok:false,error:"qa_transition_unavailable"},{status:409});
       response=JSON.stringify(result);
     }
     state.fields=fx.fields;`);
swap("   const response=await res.text();\n   return new Response(response,{status:res.status});","   return new Response(response,{status:res.status});");
fs.writeFileSync("worker4049.mjs",worker);
fs.writeFileSync("rev.txt",rev);
console.log(rev,sha(worker),gzipSync(worker).length);
