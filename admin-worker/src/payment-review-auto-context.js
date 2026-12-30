import {packageForAmount,readPromotions} from "../../shared/membership-promotions.mjs";
import {readVerifiedPaymentBalance} from './verified-payment-balance.js';
const API="https://api.airtable.com/v0";
const PROOFS="tblfJfM4Sqag9zrLi", MEMBERS="tblgWc5VRon5o8Mhk", SESSIONS="Sessions", INBOX="MMD — Console Inbox", MATRIX="tblS6iRgPjYLBqZJh";
const ALLOWED=new Set(["mmd_member","elite","red_card","standard","premium"]);
const SERVICE=new Set(["deposit","final","full","tips"]);
const SF={id:"fldLTq2kZbyRv22IA",amount:"fldhwC79ndbnEXSZz",due:"fldvJowquu8RrsOMc",payStatus:"fldTY5lE6m0kQf72n",client:"fldMvnQ0BzDfHUYjT",model:"flddVz6eoWRHrzIQr",note:"fldEcDkF7CH9VixWM",notes:"fldwl9Gs5tYlXG5ls"};

export async function resolveAutomaticPaymentContext(env={},evidence={}){
  const ref=text(evidence.payment_ref,180), amount=money(evidence.amount_thb); if(!ref||amount==null)return null;
  const proof=await proofByMoney(env,ref,amount); if(!proof)throw err(409,"operator_context_auto_match_not_resolved");
  const note=jsonObj(proof.fields?.note), lineId=line(note?.pending_identity?.line_user_id||note?.line_user_id); if(!lineId)throw err(409,"operator_context_auto_match_not_resolved");
  const [texts,matrix,member]=await Promise.all([recentTexts(env,lineId,proof).catch(()=>[]),matrixFor(env,lineId).catch(()=>({})),memberByLine(env,lineId).catch(e=>{if(e.status===409)throw e;return null;})]);
  // An unreadable price list only means no guess from an amount the owner set; the reviewer still decides.
  const prices=env.LINE_SLIP_EVIDENCE?.get?await readPromotions(env.LINE_SLIP_EVIDENCE).then(({doc})=>doc.prices,()=>[]):[];
  const hint=inferPaymentContextFromConversation({texts,matrix,amount_thb:amount,prices});
  const email=member?mail(member.fields?.["Contact Email"]||member.fields?.email||member.fields?.member_email):"";
  const memberPkg=member?pkg(member.fields?.["Membership Tier"]||member.fields?.membership_tier||member.fields?.package_code):"";
  const amountPkg=packageForAmount(prices,amount);
  if((hint.payment_stage==="membership"||hint.package_code)&&email){
    const p=hint.package_code||(amountPkg===memberPkg?amountPkg:"")||(hint.renewal_like?memberPkg:"");
    if(ALLOWED.has(p))return membershipResult(ref,amount,email,p,member.id,hint.summary);
  }
  if(SERVICE.has(hint.payment_stage)){
    const c=await sessionCandidates(env,{amount,stage:hint.payment_stage,texts,proofAt:proof.createdTime||proof.fields?.created_at});
    if(c[0]&&c[0].score>=7){if(c[1]&&c[1].score===c[0].score)throw err(409,"operator_context_auto_match_ambiguous");return serviceResult(ref,amount,hint.payment_stage,c[0],hint.summary);}
  }
  throw err(409,"operator_context_auto_match_not_resolved");
}

export function inferPaymentContextFromConversation({texts=[],matrix={},amount_thb=null,prices=[]}={}){
  const xs=(Array.isArray(texts)?texts:[texts]).map(clean).filter(Boolean).slice(0,12); let stage="",renewal=false;
  for(const x of xs){const t=norm(x);if(/ต่ออายุ|renewal|renew|สมาชิก|membership|สมัครสมาชิก/.test(t)){stage="membership";renewal=/ต่ออายุ|renewal|renew/.test(t);break}if(/ยอดคงเหลือ|ส่วนที่เหลือ|ค่าจบ|จบงาน|final|balance|remaining|remainder/.test(t)){stage="final";break}if(/จ่ายเต็ม|ชำระเต็ม|เต็มจำนวน|full payment|pay in full/.test(t)){stage="full";break}if(/\btip\b|tips|ทิป/.test(t)){stage="tips";break}if(/มัดจำ|ค่าจอง|booking deposit|deposit|จอง.*(?:โอน|จ่าย|ชำระ)/.test(t)){stage="deposit";break}}
  const mi=norm(matrix.last_customer_intent||matrix.topic||matrix.subtopic); if(!stage){if(/membership|renewal|member/.test(mi))stage="membership";else if(/deposit|booking/.test(mi))stage="deposit";else if(/final|balance/.test(mi))stage="final"} if(/renewal/.test(mi))renewal=true;
  let p="";for(const x of xs){p=packageFromText(x);if(p)break}if(!p&&stage==="membership")p=packageForAmount(prices,money(amount_thb));
  return{payment_stage:stage,package_code:p,renewal_like:renewal,summary:xs.slice(0,4).join(" → ").slice(0,800)};
}

function membershipResult(ref,amount,email,p,id,summary){return{context_source:"line_context_auto_match",operator_context:{payment_stage:"membership",member_email:email,package_code:p,member_record_id:id,inference_source:"line_ofc+matrix+canonical_member",line_context_summary:summary,customer_model_labels_authoritative:false},payment_fields:{payment_ref:ref,amount_thb:amount,payment_stage:"membership",payment_type:"membership",member_email:email,package_code:p,payment_method:"promptpay"}}}
function serviceResult(ref,amount,stage,c,summary){return{context_source:"line_context_auto_match",operator_context:{payment_stage:stage,session_id:c.session_id,customer_name:c.client_name||null,model_name:c.model_name||null,session_record_id:c.id,inference_source:"line_ofc+matrix+canonical_session",line_context_summary:summary,customer_model_labels_authoritative:false},payment_fields:{payment_ref:ref,amount_thb:amount,payment_stage:stage,payment_type:stage,session_id:c.session_id,payment_method:"promptpay"}}}

async function proofByMoney(env,ref,amount){const rs=await list(env,env.AIRTABLE_TABLE_PAYMENT_PROOFS||env.AIRTABLE_TABLE_PAYMENT_PROOFS_ID||PROOFS,{filter:`{payment_ref}='${fv(ref)}'`,max:3});const m=rs.filter(r=>{const a=money(r.fields?.amount_thb??r.fields?.amount??r.fields?.total_thb);return a!=null&&Math.abs(a-amount)<.009});if(m.length>1)throw err(409,"operator_context_auto_match_ambiguous");return m[0]||null}
async function recentTexts(env,lineId,proof){const rs=await list(env,env.AIRTABLE_SYNC_TABLE||INBOX,{filter:`{line_user_id}='${fv(lineId)}'`,max:30});const at=Date.parse(proof.createdTime||proof.fields?.created_at||"");const lo=Number.isFinite(at)?at-86400000:0,hi=Number.isFinite(at)?at+600000:Number.MAX_SAFE_INTEGER;return rs.map(r=>{let p={};try{p=JSON.parse(r.fields?.payload_json||"{}")}catch{}const t=Date.parse(p.received_at||r.fields?.received_at||r.createdTime||"");return{t,v:[p.raw_text,r.fields?.raw_text,r.fields?.admin_note].map(clean).filter(Boolean)}}).filter(x=>!Number.isFinite(x.t)||(x.t>=lo&&x.t<=hi)).sort((a,b)=>(b.t||0)-(a.t||0)).flatMap(x=>x.v).slice(0,16)}
async function matrixFor(env,lineId){const h=await sha(`line_ofc:${lineId}`),rs=await list(env,env.AIRTABLE_TABLE_KENJI_CONVERSATION_MATRIX_ID||MATRIX,{filter:`{conversation_id_hash}='${fv(h)}'`,max:2});if(rs.length>1)throw err(409,"operator_context_auto_match_ambiguous");return rs[0]?.fields||{}}
async function memberByLine(env,lineId){const ids=new Map();for(const f of ["line_id","line_user_id","LINE User ID"]){try{for(const r of await list(env,env.AIRTABLE_TABLE_MEMBERS_ID||env.AIRTABLE_TABLE_MEMBERS||MEMBERS,{filter:`{${f}}='${fv(lineId)}'`,max:2}))if(r.id)ids.set(r.id,r);if(ids.size>1)throw err(409,"operator_context_auto_match_ambiguous")}catch(e){if(e.status===409)throw e;if(e.status!==422)throw e}}return ids.size===1?[...ids.values()][0]:null}
async function sessionCandidates(env,{amount,stage,texts,proofAt}){
  const cutoff=new Date((Date.parse(proofAt)||Date.now())-120*86400000).toISOString();
  const rs=await list(env,env.AIRTABLE_TABLE_SESSIONS_ID||env.AIRTABLE_TABLE_SESSIONS||SESSIONS,{filter:`IS_AFTER(CREATED_TIME(),'${cutoff}')`,max:100,ids:true}),ctx=norm((texts||[]).join(" "));
  const candidates=rs.filter(r=>[r.fields?.[SF.client],r.fields?.[SF.model]].some(v=>text(v,180)&&ctx.includes(norm(text(v,180)))));
  if(candidates.length>12)throw err(409,'operator_context_auto_match_ambiguous');
  const result=[];
  for(const r of candidates){
    const f=r.fields||{},sid=text(f[SF.id],180);if(!sid)continue;
    const client=text(f[SF.client],180),model=text(f[SF.model],180),vals=await serviceStageAmounts(env,stage,f),exact=vals.some(v=>v!=null&&Math.abs(v-amount)<.009);
    let score=exact?5:0;if(client&&ctx.includes(norm(client)))score+=2;if(model&&ctx.includes(norm(model)))score+=2;if(stage)score++;if(/paid|verified|completed/.test(norm(f[SF.payStatus]))&&stage!=="tips")score-=3;
    result.push({id:r.id,session_id:sid,client_name:client,model_name:model,score});
  }
  return result.sort((a,b)=>b.score-a.score);
}
export async function serviceStageAmounts(env,stage,fields){
  if(stage==='final'||stage==='full'){
    const balance=await readVerifiedPaymentBalance(env,fields[SF.id]);
    if(balance.total_amount_thb!==money(fields[SF.amount]))throw err(409,'job_balance_changed');
    return balance.remaining_amount_thb>0?[balance.remaining_amount_thb]:[];
  }
  if(stage==='deposit')return [money(marked(fields[SF.note]||fields[SF.notes]).deposit_due_thb),money(fields[SF.amount])].filter(v=>v!==null);
  return []; // Tips need explicit context, never a job's cached balance.
}
function marked(v){const s=clean(v),i=s.indexOf("SIGIL Pricing v1");if(i<0)return{};const x=s.slice(i),a=x.indexOf("{"),b=x.lastIndexOf("}");if(a<0||b<=a)return{};try{return JSON.parse(x.slice(a,b+1))}catch{return{}}}

function packageFromText(v){const t=norm(v);if(/red\s*card|redcard|เรด\s*การ์ด/.test(t))return"red_card";if(/premium|พรีเมียม/.test(t))return"premium";if(/standard|สแตนดาร์ด/.test(t))return"standard";if(/elite|อีลิท|อีลีท/.test(t))return"elite";if(/mmd\s*member|public\s*member|สมาชิก\s*mmd/.test(t))return"mmd_member";return""}
function pkg(v){const r=code(v).replace(/-/g,"_");if(["mmd_member","member_690","membership","public_member"].includes(r))return"mmd_member";if(["elite","elite_membership"].includes(r))return"elite";if(r==="red_card"||r==="redcard"||r.includes("red_card"))return"red_card";if(r.includes("premium"))return"premium";if(r.includes("standard")||r.includes("lite"))return"standard";if(r.includes("blackcard")||r.includes("black_card"))return"blackcard";return""}
async function list(env,table,{filter,max=2,ids=false}={}){if(!clean(env.AIRTABLE_BASE_ID)||!clean(env.AIRTABLE_API_KEY))throw err(503,"airtable_not_ready");const u=new URL(`${API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${encodeURIComponent(table)}`);if(filter)u.searchParams.set("filterByFormula",filter);u.searchParams.set("maxRecords",String(max));if(ids)u.searchParams.set("returnFieldsByFieldId","true");const q=new Request(u,{headers:{Authorization:`Bearer ${clean(env.AIRTABLE_API_KEY)}`}}),r=env.AIRTABLE_HTTP?.fetch?await env.AIRTABLE_HTTP.fetch(q):await fetch(q),p=await r.json().catch(()=>({}));if(!r.ok)throw err(r.status||502,`airtable_${r.status||"malformed"}`);return Array.isArray(p.records)?p.records:[]}
async function sha(v){const d=await crypto.subtle.digest("SHA-256",new TextEncoder().encode(v));return[...new Uint8Array(d)].map(b=>b.toString(16).padStart(2,"0")).join("")}
function jsonObj(v){try{const x=JSON.parse(clean(v)||"{}");return x&&typeof x==="object"&&!Array.isArray(x)?x:{}}catch{return{}}}
function line(v){const x=text(v,100);return/^U[A-Za-z0-9_-]{20,80}$/.test(x)?x:""}function mail(v){const x=clean(v).toLowerCase();return/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)?x:""}function money(v){if(v==null||clean(v)==="")return null;const n=Number(clean(v).replace(/,/g,""));return Number.isFinite(n)&&n>0&&n<=1e7?Math.round(n*100)/100:null}function fv(v){return String(v||"").replace(/\\/g,"\\\\").replace(/'/g,"\\'")}function norm(v){return clean(v).normalize("NFC").toLowerCase().replace(/\s+/g," ")}function code(v){return clean(v).toLowerCase().replace(/[^a-z0-9_:\-.]+/g,"_").replace(/^_+|_+$/g,"").slice(0,160)}function text(v,n=500){return clean(v).replace(/[\u0000-\u001f\u007f]/g," ").slice(0,n)}function clean(v){return String(v??"").trim()}function err(status,msg){const e=new Error(msg);e.status=status;return e}
