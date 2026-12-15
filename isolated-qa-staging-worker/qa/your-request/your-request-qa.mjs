// Isolated QA only. Actual LINE-login session; no LINE OA webhook, push,
// production Inbox, billing, membership mutation, or external photo fetch.
import {qaCustomerLinks,subjectDigest} from './private-handoff/customer-identity.mjs';

export const path = '/qa/kenji-cta/resume/member/your-request';
const origin = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const prefix = 'kenji-your-request/v1/';
const limit = 3*1024*1024;
const common = {'cache-control':'private, no-store','x-content-type-options':'nosniff','referrer-policy':'no-referrer','x-robots-tag':'noindex, nofollow'};
const json = (value,status=200)=>Response.json(value,{status,headers:common});
const invalid = (code,status=400)=>json({ok:false,error:code,send_locked:true},status);
const safe = x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const encode = new TextEncoder();
const decoder = new TextDecoder('utf-8',{fatal:true});
const reqKey = slot => prefix+slot+'/request.json';
const answerKey = slot => prefix+slot+'/answer.bin';
const now = ()=>Date.now();
const sha = async bytes=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');

async function owners(env) {
  const links=qaCustomerLinks(env);
  if(env.QA_ENABLED!=='true'||env.QA_LIFF_ID!=='2012247942-w3oDpgpB'||
    !env.QA_STORAGE?.get||!env.QA_STORAGE?.put||links.length!==2||
    links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||
    links[0][0].toLowerCase()===links[1][0].toLowerCase())return [];
  return Promise.all(links.map(async ([subject,fixtureId],i)=>({
    slot:i===0?'C':'A',subject,fixtureId,ownerKey:await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject))
  })));
}
function expectedId(slot){return 'req_kenji_qa_'+slot+'_followup001';}
function originalReason(slot){return 'คำขอทดสอบ QA-'+slot+' · ขอค้นหาคนที่สนใจเพิ่มเติม';}
function validPrompt(p,owner) {
  return p?.qa_only===true && p.schema==='mmd_customer_request_v1' && p.request_type==='your_request' &&
    p.request_id===expectedId(owner.slot) && p.slot===owner.slot && p.owner_key===owner.ownerKey &&
    p.fixture_id===owner.fixtureId && p.status==='needs_more_info' && p.model?.reason===originalReason(owner.slot) &&
    p.kenji_followup?.state==='awaiting_answer' && /^qa_followup_[a-f0-9-]{36}$/.test(p.kenji_followup.followup_id||'') &&
    Number.isFinite(Date.parse(p.kenji_followup.expires_at));
}
function mimeOf(bytes) {
  if(bytes.length<12)return '';
  if(bytes[0]===0xff&&bytes[1]===0xd8&&bytes[2]===0xff&&bytes.at(-2)===0xff&&bytes.at(-1)===0xd9)return 'image/jpeg';
  if([137,80,78,71,13,10,26,10].every((v,i)=>bytes[i]===v)&&bytes[12]===73&&bytes[13]===72&&bytes[14]===68&&bytes[15]===82)return 'image/png';
  if(String.fromCharCode(...bytes.slice(0,4))==='RIFF'&&String.fromCharCode(...bytes.slice(8,12))==='WEBP'&&new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength).getUint32(4,true)===bytes.length-8)return 'image/webp';
  return '';
}
async function getRecord(env,owner) {
  const p=await (await env.QA_STORAGE.get(reqKey(owner.slot)))?.json();
  if(!p)return null;
  if(!validPrompt(p,owner))throw Error('request_owner_mismatch');
  return p;
}
async function readSaved(env,owner,prompt) {
  const obj=await env.QA_STORAGE.get(answerKey(owner.slot));
  if(!obj)return null;
  const buf=new Uint8Array(await obj.arrayBuffer());
  if(buf.length>limit+12000||buf.length<5)throw Error('invalid_answer');
  const size=new DataView(buf.buffer).getUint32(0);
  if(size<2||size>12000||4+size>=buf.length)throw Error('invalid_answer');
  const row=JSON.parse(decoder.decode(buf.slice(4,4+size))),image=buf.slice(4+size);
  const answer=row?.kenji_followup?.answer;
  const sameOriginal=JSON.stringify(row.model)===JSON.stringify(prompt.model)&&JSON.stringify(row.customer)===JSON.stringify(prompt.customer)&&JSON.stringify(row.evidence_ids)===JSON.stringify(prompt.evidence_ids);
  if(!validPrompt({...row,kenji_followup:{...row.kenji_followup,state:'awaiting_answer'}},owner)||!sameOriginal||
    row.kenji_followup.followup_id!==prompt.kenji_followup.followup_id||row.kenji_followup.state!=='answered'||
    !answer||typeof answer.text!=='string'||!answer.text.trim()||answer.text.length>1000||
    answer.image?.type!==mimeOf(image)||answer.image?.size!==image.length||
    answer.image?.sha256!==await sha(image)||!Number.isFinite(Date.parse(answer.received_at)))throw Error('invalid_answer');
  return {row,image};
}
async function boundedForm(request) {
  if(!/^multipart\/form-data;\s*boundary=/i.test(request.headers.get('content-type')||'')||
     Number(request.headers.get('content-length')||0)>limit+24000||!request.body)return null;
  const reader=request.body.getReader(),chunks=[];let length=0;
  try{
    for(;;){const {value,done}=await reader.read();if(done)break;length+=value.byteLength;
      if(length>limit+24000){await reader.cancel();return null;}chunks.push(value);}
    const buffer=new Uint8Array(length);let offset=0;for(const b of chunks){buffer.set(b,offset);offset+=b.length;}
    return await new Response(buffer,{headers:{'content-type':request.headers.get('content-type')}}).formData();
  }catch{return null;}finally{reader.releaseLock();}
}
function page(owner,prompt,answer) {
  const form=answer?'<p role="status">บันทึกคำตอบและรูปภาพแล้ว · ตรวจกลับใน By Your Request ได้</p><p>'+safe(answer.row.kenji_followup.answer.text)+'</p>':
    prompt?'<p>'+safe(prompt.kenji_followup.question)+'</p><form method="post" enctype="multipart/form-data"><input type="hidden" name="action" value="answer"><input type="hidden" name="request_id" value="'+safe(prompt.request_id)+'"><input type="hidden" name="followup_id" value="'+safe(prompt.kenji_followup.followup_id)+'"><label>คำตอบ<textarea required maxlength="1000" rows="4" name="answer" placeholder="วัน เวลา พื้นที่ งบประมาณ"></textarea></label><label>รูปอ้างอิง (JPG, PNG, WebP ไม่เกิน 3 MB)<input required type="file" name="photo" accept="image/jpeg,image/png,image/webp"></label><button>ส่งคำตอบและรูปทดสอบ</button></form>':
    '<form method="post" enctype="multipart/form-data"><input type="hidden" name="action" value="begin"><button>เปิดคำขอทดสอบเดิม</button></form>';
  return new Response('<!doctype html><html lang="th" data-mmd-app="2027"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Kenji · By Your Request QA</title><style>body{margin:0;background:#141211;color:#f6f0e5;font:16px/1.6 system-ui}main{max-width:480px;margin:auto;padding:24px}h1{font-size:24px}small{color:#d7b78a}label{display:block;margin:16px 0}textarea,input{box-sizing:border-box;display:block;width:100%;font:inherit;background:#231f1a;color:inherit;border:1px solid #8c795d;padding:12px;border-radius:8px}button{width:100%;padding:14px;background:#d7b78a;color:#20160d;font:600 16px system-ui;border:0;border-radius:8px}a{color:#d7b78a}</style><main><small>Kenji · LINE QA เท่านั้น · QA-'+owner.slot+'</small><h1>By Your Request</h1><p>'+safe(originalReason(owner.slot))+'</p><p>ยืนยันบัญชี LINE แล้ว · ไม่มีการส่งข้อความหรือข้อมูลไปยังลูกค้าจริง</p>'+form+'<p><a href="/my-mmd/home">กลับหน้า Home</a></p></main></html>',{headers:{...common,'content-type':'text/html; charset=utf-8','content-security-policy':"default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'"}});
}

// A real LIFF session is resolved by the existing verifiedHomeAccount helper.
// The test runner injects a mock ONLY in the offline contract tests.
export async function handleYourRequestQa(request,env,verifiedHomeAccount) {
  const url=new URL(request.url);
  if(url.pathname!==path)return null;
  if(url.origin!==origin||url.search||!['GET','POST'].includes(request.method))return invalid('QA_ROUTE_DENIED',404);
  try{
    const permitted=await owners(env);
    if(permitted.length!==2)return invalid('QA_TWO_ACCOUNTS_REQUIRED',503);
    const account=await verifiedHomeAccount(request,env);
    const owner=permitted.find(x=>x.subject===account?.subject&&x.fixtureId===account?.fixtureId&&x.ownerKey===account?.accountKey);
    if(!owner)return invalid('VERIFIED_LINE_QA_SESSION_REQUIRED',401);
    let prompt=await getRecord(env,owner);
    let saved=prompt?await readSaved(env,owner,prompt):null;
    if(request.method==='GET')return page(owner,prompt,saved);
    if(request.headers.get('origin')!==origin)return invalid('ORIGIN_REQUIRED',403);
    const form=await boundedForm(request);
    if(!form||form.getAll('action').length!==1)return invalid('INVALID_FORM');
    if(form.get('action')==='begin'){
      if([...form.keys()].some(k=>k!=='action'))return invalid('INVALID_FORM');
      if(!prompt){
        const date=new Date(now());
        const data={schema:'mmd_customer_request_v1',qa_only:true,request_type:'your_request',request_id:expectedId(owner.slot),slot:owner.slot,owner_key:owner.ownerKey,fixture_id:owner.fixtureId,visibility:'internal_qa_only',status:'needs_more_info',created_at:date.toISOString(),customer:{},model:{display_name:'QA reference',reason:originalReason(owner.slot),audience:'public'},evidence_ids:[],kenji_followup:{mode:'line_liff_qa',state:'awaiting_answer',followup_id:'qa_followup_'+crypto.randomUUID(),question:'ขอวัน เวลา พื้นที่ งบประมาณ และรูปอ้างอิงเพิ่มเติมครับ',created_at:date.toISOString(),expires_at:new Date(date.getTime()+86400000).toISOString()}};
        await env.QA_STORAGE.put(reqKey(owner.slot),JSON.stringify(data),{onlyIf:{etagDoesNotMatch:'*'}});
        prompt=await getRecord(env,owner);
        if(!prompt)return invalid('REQUEST_READBACK_REQUIRED',503);
      }
      return new Response(null,{status:303,headers:{...common,location:path}});
    }
    if(form.get('action')!=='answer'||!prompt)return invalid('REQUEST_NOT_BOUND',409);
    if([...form.keys()].some(k=>!['action','request_id','followup_id','answer','photo'].includes(k))||
      ['request_id','followup_id','answer','photo'].some(k=>form.getAll(k).length!==1)||
      form.get('request_id')!==prompt.request_id||form.get('followup_id')!==prompt.kenji_followup.followup_id)return invalid('REQUEST_NOT_BOUND',409);
    if(saved)return invalid('ANSWER_ALREADY_RECORDED',409);
    if(Date.parse(prompt.kenji_followup.expires_at)<=now())return invalid('PROMPT_EXPIRED',409);
    const text=form.get('answer'),file=form.get('photo');
    if(typeof text!=='string'||!text.trim()||text.length>1000||typeof file?.arrayBuffer!=='function'||!file.size||file.size>limit)return invalid('ANSWER_OR_PHOTO_INVALID');
    const bytes=new Uint8Array(await file.arrayBuffer()),mime=mimeOf(bytes);
    if(!mime||mime!==file.type)return invalid('PHOTO_TYPE_INVALID');
    const date=new Date(now()).toISOString();
    const answer={...prompt,kenji_followup:{...prompt.kenji_followup,state:'answered',answer:{text:text.trim(),received_at:date,image:{type:mime,size:bytes.length,sha256:await sha(bytes)}}}};
    const header=encode.encode(JSON.stringify(answer));if(header.length>12000)return invalid('ANSWER_TOO_LARGE');
    const packed=new Uint8Array(4+header.length+bytes.length);
    new DataView(packed.buffer).setUint32(0,header.length);
    packed.set(header,4);packed.set(bytes,4+header.length);
    // One atomic object contains the immutable prompt, text, and actual image.
    // A failed acknowledgement is not retried or overwritten.
    const write=await env.QA_STORAGE.put(answerKey(owner.slot),packed,{onlyIf:{etagDoesNotMatch:'*'}});
    if(!write)return invalid('ANSWER_ALREADY_RECORDED',409);
    saved=await readSaved(env,owner,prompt);
    if(!saved)return invalid('ANSWER_READBACK_REQUIRED',503);
    return new Response(null,{status:303,headers:{...common,location:path}});
  }catch{return invalid('QA_READBACK_UNAVAILABLE',503);}
}

// Private existing Owner service binding. Safe projection never exposes LINE
// subject, account hashes, session tokens, original customer records or URLs.
export async function readYourRequests(env) {
  const permitted=await owners(env);
  if(permitted.length!==2)return {ok:false,error:'QA_TWO_ACCOUNTS_REQUIRED'};
  try{
    const items=await Promise.all(permitted.map(async owner=>{
      const prompt=await getRecord(env,owner);
      const saved=prompt&&await readSaved(env,owner,prompt);
      const answer=saved?.row.kenji_followup.answer;
      return {slot:owner.slot,request_id:expectedId(owner.slot),original_reason:originalReason(owner.slot),
        recipient_verified:!!prompt,answer_recorded:!!answer,photo_verified:!!answer,
        answer:answer?.text??null,received_at:answer?.received_at??null,mode:'line_liff_qa'};
    }));
    return {ok:true,qa_only:true,send_locked:true,items};
  }catch{return {ok:false,error:'QA_READBACK_UNAVAILABLE'};}
}
export async function readYourRequestPhoto(env,slot) {
  if(!['A','C'].includes(slot))return null;
  const owner=(await owners(env)).find(x=>x.slot===slot);
  if(!owner)return null;
  const prompt=await getRecord(env,owner),saved=prompt&&await readSaved(env,owner,prompt);
  if(!saved)return null;
  return {mime:saved.row.kenji_followup.answer.image.type,bytes:saved.image.buffer};
}
