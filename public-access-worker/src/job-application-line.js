import { buildModelJobBoardMiniAppLink } from "../../shared/model-job-board-links.mjs";
import { handleJobBoardTelegramContact } from "./job-board-telegram-contact.js";

const LINE_CHANNEL = "2010864854";
const PREFIX = "/public/api/jobs/";
const UID = /^U[0-9a-f]{32}$/i;
const cookieName = "mmd_application_line";
const eligible = job => job?.application_line === "invite_v1" && job.status === "published" &&
  job.public.world === "public" && job.public.listing_kind === "job" && /^JOB-\d{8}-[A-F0-9]{12}$/.test(job.id);

// This credential only permits the single job notification. It never grants a Model session.
export async function receiveApplicationLine(request, env, job, api) {
  const path = PREFIX + job.id;
  const origin = request.headers.get("origin");
  if (!eligible(job) || request.method !== "POST" || new URL(request.url).origin !== "https://sigil.mmdbkk.com" ||
      !["https://mmdbkk.com","https://www.mmdbkk.com"].includes(origin) ||
      request.headers.get("content-type")?.split(";")[0] !== "application/x-www-form-urlencoded")
    return new Response(null,{status:403});
  const headers = new Headers({"cache-control":"no-store","referrer-policy":"no-referrer"});
  const finish = (value, ttl) => {
    headers.append("set-cookie", cookieName+"="+value+"; Path="+path+"; Max-Age="+ttl+"; HttpOnly; Secure; SameSite=Lax");
    headers.set("location",path+(ttl?"":"?line=retry")+"#job-interest");
    return new Response(null,{status:303,headers});
  };
  try {
    const raw = await request.text();
    if (raw.length > 8192) return finish("",0);
    const token = new URLSearchParams(raw).get("id_token");
    if (!token || token.length > 6000) return finish("",0);
    const verified = await fetch("https://api.line.me/oauth2/v2.1/verify",{
      method:"POST",body:new URLSearchParams({id_token:token,client_id:LINE_CHANNEL}),
      signal:AbortSignal.timeout(6000),redirect:"error"
    });
    if (!verified.ok) return finish("",0);
    const identity = await verified.json(), now = Math.floor(Date.now()/1000);
    if (identity.iss !== "https://access.line.me" || identity.aud !== LINE_CHANNEL ||
        !Number.isInteger(identity.exp) || identity.exp<=now || typeof identity.sub !== "string" || !UID.test(identity.sub))
      return finish("",0);
    const anon = await api.ensureAnonymousSession(request,env);
    await api.enforceViewerAccess(env,anon.token,job);
    const ttl = Math.min(3600,identity.exp-now);
    const ticket = await api.signToken(env,{typ:"application_line",job:job.id,actor:anon.token,
      uid:identity.sub,exp:now+ttl});
    if (anon.setCookie) headers.append("set-cookie",anon.setCookie);
    return finish(ticket,ttl);
  } catch { return finish("",0); }
}

async function recipient(request,env,job,actor,api) {
  if (!eligible(job)) return null;
  const gate = await api.modelBoardGateFromCookie(request,env);
  const raw = api.cookieValue(request.headers.get("cookie")||"",cookieName);
  if (raw) {
    try {
      const proof = await api.verifyToken(env,raw,"application_line");
      if (proof.job===job.id && proof.actor===actor && UID.test(proof.uid))
        return {line_user_id:proof.uid,...(gate?{model_record_id:gate.model_record_id}:{})};
    } catch { return null; }
    return null;
  }
  return gate ? {model_record_id:gate.model_record_id} : null;
}

const recipientKey = (api,job,actor,target) => api.sha256(JSON.stringify([job.id,actor,target]));
export async function applicationLineMarkup(request,env,job,actor,api,esc) {
  if (!eligible(job)) return "";
  const target = await recipient(request,env,job,actor,api);
  if (target) return '<label class="jd-inline-consent"><input type="checkbox" name="line_invite" value="'+await recipientKey(api,job,actor,target)+'" checked> ยืนยัน LINE แล้ว · รับลิงก์เชื่อม Telegram ทาง LINE หลังส่งใบสมัคร</label>';
  const url = buildModelJobBoardMiniAppLink({source:"job_application_line",job_id:job.id});
  const retry = new URL(request.url).searchParams.get("line")==="retry";
  return (retry?'<p role="status">ยังยืนยัน LINE ไม่สำเร็จ ลองอีกครั้งหรือสมัครต่อได้ครับ</p>':"")+
    '<a class="primary" data-application-line href="'+esc(url)+'">เข้าสู่ระบบด้วย LINE</a>'+
    '<p>ยืนยันก่อนกรอกข้อมูลเพื่อรับลิงก์เชื่อม Telegram หลังสมัคร กรุณาเพิ่มเพื่อน LINE ของโมเดลไว้ด้วยครับ หรือกรอกต่อโดยไม่เข้าสู่ระบบได้</p>';
}

export async function inviteAfterSubmission(request,env,job,actor,row,api,expected) {
  if (!eligible(job) || row.submission_status!=="submitted" || row.job_id!==job.id ||
      row.form_version!=="job-interest-short-v1" || row.application_kind==="direct_contact") return "skipped";
  try {
    const target = await recipient(request,env,job,actor,api);
    if (!target || await recipientKey(api,job,actor,target)!==expected || (target.model_record_id||null)!==(row.identity?.verified_model_record_id||null)) return "manual";
    const ref = row.application_ref;
    const key = "public-job-board/v2/line-invites/"+job.id+"/"+ref+".json";
    // Atomic claim before creating a challenge. A retry can never trigger a second push.
    await api.putJson(env,key,{state:"attempted",at:new Date().toISOString()},{onlyIfMissing:true});
    const response = await handleJobBoardTelegramContact(new Request("https://sigil.mmdbkk.com"+PREFIX+job.id+"/telegram/start",{method:"POST"}),
      env,{jobId:job.id,anonymousId:actor,applicationRef:ref,modelRecordId:target.model_record_id});
    const contact=await response.json();
    let state="manual";
    if (response.ok && contact.telegram_verified===true) state="verified";
    else if (response.ok && contact.connect_url) {
      const sent=await env.MODEL_AUTH.fetch(new Request("https://admin-worker.internal/__internal/telegram-identity-bind",{
        method:"POST",headers:{"content-type":"application/json","x-mmd-service-binding":"public-access-worker"},
        body:JSON.stringify({operation:"job_application_line",job_id:job.id,application_ref:ref,...target,connect_url:contact.connect_url}),
        signal:AbortSignal.timeout(14000)}));
      if (sent.ok && (await sent.json()).ok===true) state="accepted";
    }
    await api.putJson(env,key,{state,at:new Date().toISOString()});
    return state;
  } catch { return "manual"; }
}
