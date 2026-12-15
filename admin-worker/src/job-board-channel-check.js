import { sendJobBoardLineTest } from "./job-board-line-test.js";

const reply = (state, status=200) => Response.json({ok:status===200,state}, {status,headers:{"cache-control":"no-store, private"}});
const clean = value => String(value ?? "").trim();

// One intentionally selected recipient per check, separate from customer decisions.
export async function runChannelCheck(request,env,actor) {
  if (!actor?.id || actor.role !== "owner" || request.method !== "POST" ||
      request.headers.get("origin") !== new URL(request.url).origin ||
      request.headers.get("content-type")?.split(";")[0] !== "application/json") return reply("owner_required",403);
  const body=await request.json().catch(()=>null);
  if (!body || typeof body.model_record_id!=="string" || !/^rec[A-Za-z0-9]{14,24}$/.test(body.model_record_id) ||
      !["line","telegram"].includes(body.channel) || typeof body.name!=="string" || !body.name.trim() ||
      typeof body.operation_id!=="string" || !/^[a-f0-9-]{36}$/i.test(body.operation_id) ||
      Object.keys(body).some(k=>!["model_record_id","channel","operation_id","name"].includes(k))) return reply("invalid",400);
  const {model_record_id:id,channel,operation_id:operation}=body;
  if (!env.AIRTABLE_API_KEY || !env.JOB_BOARD_COMPCARDS?.put) return reply("unavailable",503);
  try {
    const base=env.AIRTABLE_BASE_ID||"appsV1ILPRfIjkaYg", table=env.AIRTABLE_TABLE_MODELS_ID||env.AIRTABLE_TABLE_MODELS||"Models";
    const r=await (env.AIRTABLE_FETCH||fetch)("https://api.airtable.com/v0/"+encodeURIComponent(base)+"/"+encodeURIComponent(table)+"/"+id,{
      headers:{authorization:"Bearer "+env.AIRTABLE_API_KEY},redirect:"error",signal:AbortSignal.timeout(6000)});
    if(!r.ok) return reply("lookup_failed",409);
    const record=await r.json(), f=record.fields||{};
    if(record.id!==id || clean(f.working_name)!==body.name.trim() || clean(f.status||f.Status).toLowerCase()!=="active")return reply("mismatch",409);
    const to=clean(f.telegram_user_id);
    if(channel==="telegram"){
      if (!/^[1-9][0-9]{4,19}$/.test(to) || clean(f.telegram_verification_status).toLowerCase()!=="verified" ||
          !Number.isFinite(Date.parse(f.telegram_verified_at)))return reply("contact_unverified",409);
      if (!env.TELEGRAM_ROUTER?.fetch || !env.AUTH_SERVICE_ADMIN_TO_TELEGRAM)return reply("unavailable",503);
    } else if(!/^U[0-9a-f]{32}$/i.test(clean(f[env.AT_MODELS__LINE_USER_ID||"line_user_id"])))return reply("contact_unverified",409);
    // An interrupted request may already have been accepted. Never implicitly resend.
    const key="job-board-channel-check/v1/"+id+"/"+channel+"/"+operation+".json";
    const store=env.JOB_BOARD_COMPCARDS;
    if(!await store.put(key,JSON.stringify({state:"attempted",at:new Date().toISOString()}),{onlyIf:{etagDoesNotMatch:"*"}}))return reply("already_attempted",409);
    let accepted;
    if(channel==="line"){
      const sent=await sendJobBoardLineTest(env,{model_record_id:id,operation_id:operation});
      accepted=sent.ok===true&&sent.status==="sent";
    }else{
      const response=await env.TELEGRAM_ROUTER.fetch(new Request("https://telegram-worker/telegram/internal/send",{
        method:"POST",headers:{"content-type":"application/json","x-internal-token":env.AUTH_SERVICE_ADMIN_TO_TELEGRAM},
        body:JSON.stringify({chat_id:to,text:"MMD · ทดสอบช่องทาง Telegram\nรบกวนตอบ «ได้รับ Telegram» เพื่อยืนยันครับ ข้อความนี้เป็นการทดสอบ ไม่มีการเสนองานหรือเปลี่ยนคิวครับ",disable_web_page_preview:true}),
        signal:AbortSignal.timeout(10000)}));
      const result=await response.json();
      accepted=response.ok&&result.ok===true&&result.telegram?.ok===true;
    }
    const state=accepted?"accepted":"unconfirmed";
    await store.put(key,JSON.stringify({state,at:new Date().toISOString()}));
    return reply(state,accepted?200:502);
  }catch{return reply("unconfirmed",503);}
}
