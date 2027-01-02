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
const rev="tart-"+sha(hero+app+journey+JSON.stringify(art)).slice(0,10);
const base="/qa-4049/"+rev+"/";
const from=worker.indexOf("const pages4049="),split=worker.indexOf(",web4049=",from),end=worker.indexOf(",ack4049=",split);
assert.ok(from>0 && split>from && end>split);
const pages=JSON.parse(worker.slice(from+"const pages4049=".length,split));
for (const lane of ["public","private"]) {
  const anchor='<script src="/qa-4049/app.js"></script>';
  assert.ok(pages[lane].includes(anchor));
  const preload=base+(lane==="public"?"CURATED":"SIGIL")+"/01-confirm.webp";
  pages[lane]=pages[lane].replace(anchor,'<script data-art-root="'+base+'" src="'+base+'hero.js"></script>'+anchor)
    .replace('</head>','<link rel="preload" as="image" href="'+preload+'"></head>');
}
worker=worker.slice(0,from)+"const pages4049="+JSON.stringify(pages)+",web4049="+JSON.stringify(app)+worker.slice(end);
swap("4049-hero-cf63d567",rev);
// Keep both labels on the same QA job when the language changes in place.
swap('for(let re of["job_type","client_name",',
  'for(let re of["job_type","job_type_th","job_type_en","location_name_th","location_name_en","client_name",');
swap(`job.job_type=state.lang==='en'?(lane==='public_model'?'Event':'Private dinner'):(lane==='public_model'?'อีเวนต์':'ร่วมรับประทานอาหาร');
  job.location_name=state.lang==='en'?'Sathon, Bangkok':'สาทร กรุงเทพฯ';`,
  `job.job_type_th=lane==='public_model'?'อีเวนต์':'ร่วมรับประทานอาหาร';
  job.job_type_en=lane==='public_model'?'Event':'Private dinner';
  job.location_name_th='สาทร กรุงเทพฯ';
  job.location_name_en='Sathon, Bangkok';
  job.job_type=state.lang==='en'?job.job_type_en:job.job_type_th;
  job.location_name=state.lang==='en'?job.location_name_en:job.location_name_th;`);
swap("async function qa4049(req,env,u){",`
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
       result.journey.minutes=state.tartMinutes;
       response=JSON.stringify(result);
     } else if(op==="web" && input.op==="send_eta"){
       state.tartMinutes=JSON.parse(response).eta?.eta_minutes;
     }
     state.fields=fx.fields;`);
swap("   const response=await res.text();\n   return new Response(response,{status:res.status});","   return new Response(response,{status:res.status});");
fs.writeFileSync("worker4049.mjs",worker);
fs.writeFileSync("rev.txt",rev);
console.log(rev,sha(worker),gzipSync(worker).length);
