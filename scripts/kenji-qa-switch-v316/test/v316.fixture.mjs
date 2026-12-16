// Focused QA-only extracts from staging d3c5b4c7-90c8-4574-9bb4-f36417f9ccd1.
// Absent edges (LINE verification, storage, UI assets, payments) are simulated in tests.
// kenji-cta-qa.mjs
var lineSubject = /^U[a-f0-9]{32}$/i;
var validId = (value) => typeof value === "string" && /^[A-Za-z0-9_-]{1,100}$/.test(value);
function qaCustomerLinks(env) {
  if (env.QA_ENABLED !== "true" || env.PRIVATE_HANDOFF_QA !== "true") return [];
  const primary = env.QA_LINE_SUBJECT;
  if (!lineSubject.test(primary ?? "")) return [];
  const configured = env.PRIVATE_QA_CLIENT_BY_SUBJECT ?? {};
  if (!configured || typeof configured !== "object" || Array.isArray(configured)) return [];
  const entries = Object.entries(configured);
  if (entries.length > 2 || entries.some(([subject, id]) => !lineSubject.test(subject) || !validId(id))) return [];
  const primaryId = Object.hasOwn(configured, primary) ? configured[primary] : env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT;
  if (!validId(primaryId)) return [];
  const links = [[primary, primaryId], ...entries.filter(([subject]) => subject !== primary)];
  if (links.length > 2 || new Set(links.map(([, id]) => id)).size !== links.length) return [];
  return links;
}
async function subjectDigest(subject) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(subject));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function linkedCustomerId(env, session) {
  for (const [subject, id] of qaCustomerLinks(env)) {
    if (session?.id === id && session.subjectDigest === await subjectDigest(subject)) return id;
  }
  return null;
}
export async function verifiedHomeAccount(request, env) {
  const session = request.headers.get("cookie")?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!session) return null;
  const storage = env.QA_STORAGE;
  if (!storage) throw Error("QA storage unavailable");
  const [active, identity] = await Promise.all([
    storage.get("session/" + session),
    storage.get("private-qa/v1/customer-session/" + session)
  ]);
  const expiresAt = Number(await active?.text());
  const link = await identity?.json();
  if (!(expiresAt > Date.now()) || link?.expiresAt !== expiresAt || !await linkedCustomerId(env, link)) return null;
  const accountKey = await subjectDigest("kenji-cta/checkout/v2:" + link.subjectDigest);
  const subject = qaCustomerLinks(env).find(([, clientId]) => clientId === link.id)?.[0];
  return { storage, accountKey, subject, fixtureId: link.id };
}
const root='/qa/kenji-cta', paymentHistory=root+'/resume/member/payments', assetPath=x=>'/assets/'+x;
function lv15Page(title, body, headers, { active, status = 200, verified = true, allowPaymentForm = false } = {}) {
  const navLink = (key, href, label) => `<a href="${href}"${active === key ? ' aria-current="page"' : ""}><i class="icon icon-${key}" aria-hidden="true"></i>${label}</a>`;
  return new Response(`<!doctype html>
<html lang="th"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover"><meta name="color-scheme" content="dark"><title>${title} \xB7 Kenji</title><link rel="stylesheet" href="${assetPath("skin.css")}"></head>
<body>
<header class="masthead"><div class="masthead-inner"><a class="brand" href="${root}" aria-label="\u0E01\u0E25\u0E31\u0E1A\u0E2B\u0E19\u0E49\u0E32 Kenji"><img src="${assetPath("sigil.svg")}" alt="S\u012AGIL" width="91" height="30"><span>MY MMD</span></a><span class="preview">${verified ? "LINE QA session \xB7 HTTP 200" : "LINE QA"}</span></div></header>
<main>${body}</main>
${verified ? `<nav class="navigation" aria-label="\u0E40\u0E21\u0E19\u0E39 Kenji">${navLink("home", (active === "kenji" || active === "history") ? "/my-mmd/home" : root, "\u0E2B\u0E19\u0E49\u0E32\u0E2B\u0E25\u0E31\u0E01")}${navLink("card", root + "/packages", "\u0E2A\u0E21\u0E32\u0E0A\u0E34\u0E01")}${navLink("history", paymentHistory, "\u0E1B\u0E23\u0E30\u0E27\u0E31\u0E15\u0E34")}</nav>` : ""}
</body></html>`, {
    status,
    headers: {
      ...headers,
      "content-type": "text/html; charset=utf-8",
      "content-security-policy": `default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; form-action ${allowPaymentForm ? "'self'" : "'none'"}; base-uri 'none'; frame-ancestors 'none'`
    }
  });
}
export {lv15Page};
// qa-job-ledger.mjs
export function trialOwner(env,subject){
  const links=qaCustomerLinks(env);
  if(links.length!==2 || env.QA_LIFF_ID!=='2012247942-w3oDpgpB' ||
     env.QA_JOB_REVIEW_ENABLED!=='true'||env.QA_JOB_FIXTURE_LEDGER_V1?.version!=='modeling-v1'||
     links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||
     links[0][1]!==env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT)return null;
  if(subject===links[0][0])return {id:'QA-C',account:'primary',fixture:links[0][1],client:'recQATrialM000001',prefix:'QA-M-C'};
  if(subject===links[1][0])return {id:'QA-A',account:'secondary',fixture:links[1][1],client:'recQATrialH000001',prefix:'QA-H-A'};
  return null;
}
// private-handoff/served-adapter.mjs
const sessionKey = sessionId => 'private-qa/v1/customer-session/' + sessionId;
export async function linkVerifiedQaSession(env, sessionId, expiresAt, verifiedSubject = env.QA_LINE_SUBJECT) {
  const link = qaCustomerLinks(env).find(([subject]) => subject === verifiedSubject);
  if (link) {
    await env.QA_STORAGE.put(sessionKey(sessionId), JSON.stringify({
      id:link[1], subjectDigest:await subjectDigest(verifiedSubject), expiresAt,
    }));
  }
}
// gateway.mjs: only session expiration and logout.
export const origin = "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev";
const cookieName = "__Host-mmd-qa";
const headers = {
  "Cache-Control": "no-store",
  "X-Robots-Tag": "noindex, nofollow",
  "X-Content-Type-Options": "nosniff",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; script-src 'self' https://static.line-scdn.net; connect-src 'self' https://api.line.me https://liff.line.me https://access.line.me https://liffsdk.line-scdn.net; style-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
};

function json(status, body, extra = {}) {
  return Response.json(body, { status, headers: { ...headers, ...extra } });
}

function sessionCookie(id, age) {
  return `${cookieName}=${id}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
}
export async function logout(request,env){
let memberStage;
const store=env.QA_STORAGE,method=request.method,pathname=new URL(request.url).pathname;
        if (method === "POST" && request.headers.get("Origin") !== origin) return json(403, { error: "qa_origin_required" });
        const id = (request.headers.get("Cookie") ?? "").match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
        if (method === "GET" && pathname === "/qa/member") memberStage = "session_get";
        const session = id ? await store.get("session/" + id) : null;
        if (session && memberStage) memberStage = "session_text";
        if (!session || !(Number(await session.text()) > Date.now())) return json(401, { error: "qa_session_required" });
        if (method === "GET" && pathname === "/member/api/liff/profile") return json(200, { ok: true });
        if (method === "POST" && pathname === "/qa/logout") {
          await store.delete("session/" + id);
          return json(200, { ok: true }, { "Set-Cookie": sessionCookie("", 0) });
        }
throw Error('unexpected route');
}
// qa-job-slip-trial.mjs (no POST implementation)
const history='/qa/kenji-cta/resume/member/payments';
const path=history+'/job-trial/';
const specs={
  'QA-A': {stage:'final',label:'ชำระส่วนที่เหลือ',amount:830000,total:1230000,deposit:400000,paid:400000},
  'QA-C': {stage:'deposit',label:'ชำระมัดจำ',amount:600000,total:2000000,deposit:600000,paid:0}
};
const insist=value=>{if(!value)throw Error('qa_trial_unavailable')};
const reply=(status,code='')=>new Response('ไม่สามารถดำเนินการจำลองได้ กรุณาตรวจรายการเดิม'+(code?' · '+code:''),{status,headers:{'content-type':'text/plain;charset=utf-8','cache-control':'no-store'}});
const stamp=t=>typeof t==='string'&&new Date(t).toISOString()===t;
const bkk=t=>new Date(Date.parse(t)+7*3600000).toISOString().slice(0,10);
const amount=n=>(n/100).toLocaleString('th-TH',{minimumFractionDigits:2,maximumFractionDigits:2})+' บาท';
const readCode=()=> 'mock_error';
export const observations=[];
async function recordJobTrialEvidence(_,event){ observations.push(event.slip.job) }
export async function jobTrialPage(request,env,account,load,page){
  const u=new URL(request.url),id=u.pathname.slice(path.length);
  if(u.origin!==origin||u.pathname!==path+id||u.search||!Object.hasOwn(specs,id)||
     !env.QA_JOB_FIXTURE_LEDGER_V1||env.QA_JOB_REVIEW_ENABLED!=='true'||env.QA_ENABLED!=='true')return reply(404);
  const who=trialOwner(env,account?.subject);
  if(!who||who.id!==id||account.fixtureId!==who.fixture)return reply(403);
  if(!['GET','POST'].includes(request.method))return reply(405);
  try{
    const trial=await load(id,account.subject);
    insist(trial&&trial.slip.job===id);
    if(request.method==='POST')return await advance(request,env,trial);
    const {view,row,slip,encoded,spec}=trial;
    const done=row?.state==='confirmed',review=row?.state==='review';
    const status=done?'ระบบจำลองเดิมยืนยันมัดจำแล้ว · Payments QA รอตรวจสอบ · ห้ามโอนซ้ำ':'ส่งสลิปแล้ว · รอตรวจสอบ';
    const rows=[['ราคางานใน Payments QA',view.total],['มัดจำที่ยืนยันแล้ว',view.received],['ชำระแล้วรวมมัดจำ',view.paid],['คงเหลือ',view.left]];
    const body='<section class="flow content"><p><strong>STAGING · ข้อมูลจำลองเท่านั้น</strong></p>'+
      '<h2>'+id+' · '+spec.label+'</h2><h2>'+amount(spec.amount)+'</h2><p><strong>'+status+'</strong></p>'+
      '<p>สลิปทดสอบ '+slip.slipId+'</p>'+
      (done?'<p>ใบรับจำลอง <strong>'+row.receipt+'</strong></p>':'')+
      rows.map(([k,v])=>'<p>'+k+' <strong>'+amount(v)+'</strong></p>').join('')+
      '<p>'+(review?'ยังไม่นับยอดนี้ · ไม่ต้องโอนซ้ำ':'ไม่ต้องโอนเงินจริง')+'</p>'+
      (trial.table.saved?'<p>Payments QA · บันทึกสลิปแล้ว · รอตรวจสอบ</p>':'<form method="post" action="'+path+id+'"><input type="hidden" name="fixture" value="'+encoded+'">'+
        '<button type="submit" class="primary" name="action" value="'+(trial.archive?'link_existing_qa':'save_qa')+'">'+(trial.archive?'เชื่อมรหัสสลิปเดิมใน Payments QA':'บันทึกสลิปเดิมใน Payments QA')+'</button></form>')+
      '<a class="promotion-link" href="'+history+'">กลับไปดูยอดงานจอง</a></section>';
    const response=page(id+' · จำลองชำระเงิน',body,{active:'history',allowPaymentForm:!trial.table.saved});
    if(response.ok&&!trial.archive) await recordJobTrialEvidence(env,trial);
    // trialFor verified pending_review. The archived receipt is not a Payments confirmation.
    if(response.ok&&trial.archive&&id==='QA-C'&&trial.table.saved===true&&trial.table.receipt===slip.slipId){
      await recordJobTrialEvidence(env,{account:trial.account,slip,row:{state:'review'}});
    }
    return response;
  }catch(e){return reply(503,readCode(e))}
}
