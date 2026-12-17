// Exercises the injected read-only private catalog route through the real RC bundle (Miniflare,
// local KV, seeded test sessions, Airtable stubbed). Usage: MODULES=<export>/modules RC=<rc-entry.js> node verify-private-catalog.mjs (miniflare installed)
import { Miniflare } from "miniflare"; import fs from "node:fs"; import path from "node:path"; import crypto from "node:crypto";
const dir=process.env.MODULES, entry=path.join(dir,"model-console-live-entrypoint.js");
const files=[]; (function w(d){for(const f of fs.readdirSync(d,{withFileTypes:true})){const p=path.join(d,f.name); if(f.isDirectory())w(p); else if(/\.m?js$/.test(f.name))files.push(p)}})(dir);
const modules=[{type:"ESModule",path:entry,contents:fs.readFileSync(process.env.RC,"utf8")},...files.filter(f=>f!==entry).map(p=>({type:"ESModule",path:p,contents:fs.readFileSync(p,"utf8")}))];
const secret="test-session-secret";
const airtable=[];
const mf=new Miniflare({modules,modulesRoot:dir,compatibilityDate:"2025-09-01",compatibilityFlags:["nodejs_compat"],kvNamespaces:["LIFF_IDENTITY_KV"],
  bindings:{LIFF_ID:"1234567890-TESTLIFF",LIFF_SESSION_SECRET:secret,AIRTABLE_API_KEY:"test",AIRTABLE_BASE_ID:"appTEST"},
  outboundService:(req)=>{const u=new URL(req.url); if(u.host==="api.airtable.com"){airtable.push(req.method+" "+u.pathname); return Response.json({records:[{fields:{code:"standard",price:1199,duration_days:365,tier:"standard",is_active:true}},{fields:{code:"premium",price:2999,duration_days:730,tier:"premium",is_active:true}}]})} return new Response("blocked",{status:599})}});
const kv=await mf.getKVNamespace("LIFF_IDENTITY_KV");
const hmac=t=>crypto.createHmac("sha256",secret).update("session:"+t).digest("hex");
async function seed(token, session){await kv.put("liff:session:"+hmac(token), JSON.stringify({expires_at:Date.now()+600000,...session}))}
await seed("tok-private",{liff_intent:"signup",member_exists:false,hall_audience_context:"unknown",rotation:3});
await seed("tok-member",{liff_intent:"signup",member_exists:true,hall_audience_context:"unknown"});
await seed("tok-renew",{liff_intent:"renew",member_exists:false,hall_audience_context:"unknown"});
const out=[];
for (const [name,cookie] of [["no cookie",""],["private signup","tok-private"],["existing member","tok-member"],["renew intent","tok-renew"],["unknown token","tok-x"]]) {
  const r=await mf.dispatchFetch("https://mmdbkk.com/member/api/liff/private-membership/catalog",{headers:cookie?{cookie:"__Host-mmd_liff_session="+cookie}:{}});
  out.push({case:name,status:r.status,setCookie:r.headers.get("set-cookie"),body:await r.text()});
}
const after=JSON.parse(await kv.get("liff:session:"+hmac("tok-private")));
console.log(JSON.stringify({results:out,airtable_reads:airtable,session_rotation_after:after.rotation,session_unchanged:after.rotation===3},null,1));
await mf.dispose();
