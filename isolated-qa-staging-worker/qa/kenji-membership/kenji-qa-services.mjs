// Owner diagnostic only. No user-supplied URLs, recipients, permissions or outbound messages.
const root = "1kUIClLTvn07t9U3mg7nbSSRbzSnfg033";
const folders = {"Standard":"1U7pgSoAi3N09KGgJSp8vr2Rj9CBSV1Kn","Premium":"1WbN8VvgWKAAVxSEJecZaTPP1gWWVkS3w"};
const rooms = {Standard:-5512288859, Premium:-5357205266};

async function read(url, token) {
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(),6500);
  try {
    const r = await fetch(url,{method:"GET",redirect:"manual",signal:controller.signal,
    headers:token ? {Authorization:"Bearer "+token} : {}});
  if (!r.ok) throw new ServiceStatus(r.status);
    return await r.json();
  } finally {clearTimeout(timer);}
}
class ServiceStatus extends Error {
  constructor(status){super("service_error");this.status=status;}
}
async function probe(secret,check) {
  if (!secret) return "not_configured";
  let stage="input";
  try {
    const value=secret.trim().replace(/^Bearer +/i,"");
    if (!value || /[\r\n]/.test(value))return "invalid_input";
    return await check(value,s=>{stage=s;}) ? "matched" : "mismatch";
  } catch(e) {
    const reason=e instanceof ServiceStatus?"http_"+e.status:
      ["TimeoutError","AbortError"].includes(e?.name)?"timeout":e?.name==="SyntaxError"?"non_json":
      /subrequest/i.test(e?.message)?"subrequest_limit":/blocked|not allowed|forbidden/i.test(e?.message)?"blocked":
      /network|connection|dns/i.test(e?.message)?"network":/header/i.test(e?.message)?"header":
      ["TypeError","ReferenceError","Error","RangeError"].includes(e?.name)?e.name:"request_failed";
    return stage+"_"+reason;
  }
}

export async function inspectQaServices(env,links) {
  if(env.QA_ENABLED!=="true" || env.QA_LINE_CHANNEL_ID!=="2012247942" ||
    env.QA_LIFF_ID!=="2012247942-w3oDpgpB" || links.length!==2 ||
    links[0][1]!=="qa-private-line-fixture" || links[0][0]!==env.QA_LINE_SUBJECT ||
    links[1][1]!=="qa-private-line-second-fixture" || links[0][0]===links[1][0] ||
    !/^U[a-f0-9]{32}$/i.test(links[1][0]))return {ok:false,reason:"identity"};
  const id=links[1][0];
  const reader=env.QA_STANDARD_READER;
  const account=await reader.isolatedStatus(id,id,"premium-display").catch(()=>null)
    ?? await reader.isolatedStatus(id,id,"premium").catch(()=>null);
  if(account?.state!=="active" || account.tier!=="Premium" || account.payment_enabled!==false)
    return {ok:false,reason:"registry"};
  const line=await probe(env.QA_KENJI_LINE_ACCESS_TOKEN,async (token,at)=>{
    at("line_info");
    const info=await read("https://api.line.me/v2/bot/info",token);
    if(info.basicId!=="@009aubub" || info.displayName!=="KenjiQA")return false;
    at("hiright_profile");
    return (await read("https://api.line.me/v2/bot/profile/"+id,token)).userId===id;
  });
  const drive=await probe(env.QA_KENJI_DRIVE_READ_TOKEN,async (token,at)=>{
    for (const [name,key] of Object.entries({root,...folders})){
      at("drive_"+name);
      const f=await read("https://www.googleapis.com/drive/v3/files/"+key+"?fields=id,name,parents,mimeType,shared,trashed,permissions(type,role)",token);
      if(f.id!==key||f.mimeType!=="application/vnd.google-apps.folder"||f.shared!==false||f.trashed!==false||
          f.permissions?.length!==1||f.permissions[0].type!=="user"||f.permissions[0].role!=="owner"||
          (key!==root && (f.name!==name||f.parents?.length!==1||f.parents[0]!==root)))return false;
    }
    return true;
  });
  const telegram=await probe(env.QA_KENJI_TELEGRAM_TOKEN,async (token,at)=>{
    const bot=async method=>(await read("https://api.telegram.org/bot"+token+"/"+method)).result;
    if(!/^\d+:[\w-]+$/.test(token))return false;
    at("bot_info");
    const me=await bot("getMe");
    if(me?.username!=="mmd_kenji_staging_bot"||me.id!==9093618323)return false;
    for(const [tier,room] of Object.entries(rooms)){
      at("room_"+tier);
      const chat=await bot("getChat?chat_id="+room);
      if(chat?.id!==room||chat.title!=="KenjiQA · "+tier||chat.username||chat.type!=="group")return false;
      at("admins_"+tier);
      const admins=await bot("getChatAdministrators?chat_id="+room);
      if(!admins.some(a=>a.status==="creator"&&a.user.username==="mmdprive"))return false;
      at("count_"+tier);
      if(await bot("getChatMemberCount?chat_id="+room)!==2)return false;
    }
    return true;
  });
  return {ok:[line,drive,telegram].every(s=>s==="matched"),line,drive,telegram,readOnly:true};
}

export function composeQaProbe(source) {
  const anchor="  if(!check)return u.searchParams.get('kenji_check')==='status'?renderStatus(id):render(id);";
  if(source.split(anchor).length!==2||!source.includes("if(!await authorizeEnrollmentOwner(r,e))return reply(404);"))throw Error("gateway changed");
  return "import {inspectQaServices} from './kenji-qa-services.mjs';\n"+source.replace(anchor,
    "  if(!check && u.search==='?kenji_check=status&services=4035')return reply(200,await inspectQaServices(e,qaCustomerLinks(e)));\n"+anchor);
}
