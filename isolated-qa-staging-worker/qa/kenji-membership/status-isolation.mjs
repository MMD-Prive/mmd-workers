// Apply only to the existing isolated Kenji Reader v33 and Gateway v423 module maps.
// No deploy, credentials or customer data in this transform. Require exact input anchors.
function replace(s,a,b) {
  if(!a || s.split(a).length!==2) throw Error('Unexpected QA source');
  return s.replace(a,()=>b);
}
export function patchReader(modules){
  const key='qa-approved-3513.mjs';
  let src=modules[key], entry=modules['index.mjs'];
  const marker='// Owner-reviewed Joeka QA identity bridge.';
  if(src.split(marker).length!==2)throw Error('Unexpected reader');
  const scoped=src.slice(src.indexOf('const scoped={...env',src.indexOf(marker)),src.indexOf("    const signal=",src.indexOf(marker)));
  if(!scoped.includes('AIRTABLE_BASE_ID:env.QA_CARE_BACK_EVIDENCE_BASE_ID'))throw Error('QA base required');
  src=src.slice(0,src.indexOf(marker));
  src=replace(src,'historyOnly=false,kenjiView=null)', 'historyOnly=false,kenjiView=null,observe=null)');
  const run='await kenjiCareBackDryRun(env,line,key,view);';
  if(src.split(run).length!==3)throw Error('Unexpected resolver');
  src=src.replaceAll(run,'{const outcome=await kenjiCareBackDryRun(env,line,key,view); if(observe) observe(outcome);}');
  src+=`
async function qaHash(value){
 const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
 return Array.from(new Uint8Array(digest),b=>b.toString(16).padStart(2,'0')).join('');
}
// Called only via internal RPC after gateway Access authentication. No HTTP route.
export async function isolatedStatus(env,line,premium,mode){
 const guard=JSON.parse(env.QA_STATUS_SCOPE),link=JSON.parse(env.QA_REAL_MEMBER_LINK);
 if(env.QA_CARE_BACK_EVIDENCE_BASE_ID!=='appWMYQHD183dn2wi'||env.QA_SIGIL_PACKAGE_READ_ENABLED!=='true'||
    !isCanonicalLineUserId(line)||!isCanonicalLineUserId(premium)||link.qaSubject!==premium||
    link.recordSubject!==premium||await qaHash(premium)!==guard.premium||guard.premium===guard.svip)return null;
 const svip=line!==premium;
 if(svip?(await qaHash(line)!==guard.svip||!['target','verified'].includes(mode)):mode!=='premium')return null;
 // Separate base-restricted, read-only token. Never fall back to the shared key.
 if(!env.QA_CARE_BACK_AIRTABLE_READ_TOKEN)throw Error('Isolated QA reader not configured');
 const allowed=['tblgWc5VRon5o8Mhk','tblVv58TCbwh5j1fS','tblNImdF9PKAxhXGi','tblNV1b5sMC2fQPxt','tblTH1LGJikBI0rly','tblc2iGQJs2b9XpgA'];
 ${scoped.replace('AIRTABLE_API_KEY:env.AIRTABLE_API_KEY','AIRTABLE_API_KEY:env.QA_CARE_BACK_AIRTABLE_READ_TOKEN')}
 scoped.AIRTABLE_HTTP={async fetch(request){
   const url=new URL(request.url);
   if(request.method!=='GET'||url.origin!=='https://api.airtable.com'||
     !allowed.some(table=>url.pathname==='/v0/'+scoped.AIRTABLE_BASE_ID+'/'+table))throw Error('Outside QA');
   await new Promise(resolve=>setTimeout(resolve,220));
   // The pinned Worker runtime supports manual redirects. Never forward a bearer header.
   const read=new Request(request.url,{method:'GET',headers:request.headers,signal:request.signal,redirect:'manual'});
   const response=await (env.AIRTABLE_HTTP?env.AIRTABLE_HTTP.fetch(read):fetch(read));
   if(response.status>=300&&response.status<400)throw Error('Unexpected QA provider redirect');
   if(!response.ok)console.info('QA_STATUS_READ_V1 provider_'+response.status);
   return response;
 }};
 let contact;
 if(svip){
   const opts={maxRecords:2,signal:AbortSignal.timeout(5500),requireComplete:true,requireRecordsArray:true,classifyResolverFailures:true};
   const members=await findMemberRecordsByLineUserId(scoped,line,opts);
   const m=members[0]?.fields,email=normalizeEmail(m?.['Contact Email']);
   const clientId=KENJI_QA_EVIDENCE_CLIENTS[m?.member_id];
   if(members.length!==1||m?.line_id!==line||m.member_id!=='mmd_rec_'+members[0].id||
      !isRecord(clientId)||m.Clients?.length!==1||m.Clients[0]!==clientId||
      token(m['Verification Status'])!=='verified'||token(m['Membership Status'])!=='active'||token(m.status)!=='active'||
      restricted(m)||fake(members[0])||!email||await qaHash(email)!==guard.mail)return null;
   const clients=await airtableList(scoped,'tblVv58TCbwh5j1fS',{...opts,filterByFormula:'{line_user_id}='+formulaString(line)});
   const c=clients[0]?.fields;
   if(clients.length!==1||clients[0].id!==clientId||c?.line_user_id!==line||normalizeEmail(c['Contact Email'])!==email||
     token(c['Verification Status'])!=='verified'||token(c.Status)!=='active')return null;
   const unique=await airtableList(scoped,scoped.AIRTABLE_TABLE_MEMBERS,{...opts,filterByFormula:'LOWER(TRIM({Contact Email}&""))='+formulaString(email)});
   if(unique.length!==1||unique[0].id!==members[0].id)return null;
   contact={email,member:members[0].id,client:clientId};
   if(mode==='target')return contact;
 }
 let care=null;
 const status=await readQaStatus(scoped,line,premium,false,false,false,false,false,svip?'svip-status':null,result=>{care=result;});
 if(status?.state!=='active'||status.tier!==(svip?'SVIP':'Premium')||!status.expiresAt)return null;
 return {tier:status.tier,state:status.state,expiresAt:status.expiresAt,care,payment_enabled:false};
}
`;
  entry=replace(entry,'readQaStatus,readOwnerReviewedKenjiSvip','readQaStatus,isolatedStatus');
  const old=entry.slice(entry.indexOf("    if(view==='svip-status'"),entry.indexOf("    if(view!=='history')"));
  if(!old.includes('readOwnerReviewedKenjiSvip'))throw Error('Unexpected RPC');
  entry=replace(entry,old,'');
  const rpc='export class StandardQaReader extends WorkerEntrypoint {';
  entry=replace(entry,rpc,rpc+'\n  async isolatedStatus(line,premium,mode){return isolatedStatus(this.env,line,premium,mode); }');
  src=replace(src,'const result=await resolveCanonicalRenewalOffer({...isolated,',`const result=env.QA_ISOLATED_STATUS===true&&tier==='SVIP'&&isProtectedPrivateMembership(tier)
    ? svipStatusReview(p)
    : await resolveCanonicalRenewalOffer({...isolated,`);
  src=replace(src,'payment_enabled:false,bonus_status:\'review_required\'};',`payment_enabled:false,bonus_grant_enabled:false,...(env.QA_ISOLATED_STATUS===true?
    await readCareBackBonus(isolated,key).catch(()=>({bonus_status:'review_required',extension_days_requested:null})):
    {bonus_status:'review_required'})};`);
  src=replace(src,'const scoped={...env,AIRTABLE_API_KEY:env.QA_CARE_BACK_AIRTABLE_READ_TOKEN','const scoped={...env,QA_ISOLATED_STATUS:true,AIRTABLE_API_KEY:env.QA_CARE_BACK_AIRTABLE_READ_TOKEN');
  src+="\nimport { isProtectedPrivateMembership } from './shared/membership-promotion-policy.mjs';\n"+"\nasync function readCareBackBonus(env,key) {\n const review={bonus_status:'review_required',extension_days_requested:null};\n const client=KENJI_QA_EVIDENCE_CLIENTS[key];\n if(!client||env.AIRTABLE_BASE_ID!=='appWMYQHD183dn2wi'||!env.AIRTABLE_HTTP)return review;\n const opts={maxRecords:2,requireComplete:true,requireRecordsArray:true,signal:AbortSignal.timeout(7000)};\n const list=(table,filterByFormula)=>airtableList(env,table,{...opts,filterByFormula});\n const rows=await list('tblTH1LGJikBI0rly','AND({campaign_id}=\"6-years-care-back\",OR({matched_member_id}='+formulaString(key)+',{matched_client_id}='+formulaString(client)+'))');\n if(rows.length===0)return {...review,bonus_status:'no_matching_claim'};\n if(rows.length!==1)return review;\n const claim=rows[0], f=claim.fields, apps=f['MMD — Campaign Benefit Applications'];\n if(!isRecord(claim.id)||!f.claim_id||f.campaign_id!=='6-years-care-back'||f.matched_member_id!==key||\n    (f.matched_client_id&&f.matched_client_id!==client)||f.match_status!=='matched')return review;\n if(f.applied_at||f.new_membership_end_at)return {...review,bonus_status:'application_evidence_review'};\n if(!Array.isArray(apps)||apps.length!==1||!isRecord(apps[0]))return review;\n const records=await list('tblc2iGQJs2b9XpgA','AND({campaign_id}=\"6-years-care-back\",{benefit_type}=\"membership_extension\",{claim_id}='+formulaString(f.claim_id)+')');\n if(records.length!==1||records[0].id!==apps[0])return review;\n const a=records[0].fields,refs=a['Campaign Claim'];\n if(!Array.isArray(refs)||refs.length!==1||refs[0]!==claim.id||a.claim_id!==f.claim_id||a.campaign_id!==f.campaign_id||\n   a.benefit_type!=='membership_extension'||a.reversed_at)return review;\n const req=JSON.parse(a.before_json||'{}');\n if(req.policy!=='MY_MMD_EXISTING_MEMBER_VERIFY_1Y'||req.requested_extension_days!==365)return review;\n if(a.applied_at||a.status==='applied'||a.after_json)return {...review,bonus_status:'application_evidence_review'};\n if(f.claim_status==='benefit_approved'&&a.status==='pending'&&!a['MMD — Member Entitlements']?.length)\n   return {bonus_status:'approved_pending_application',extension_days_requested:365};\n return review;\n}\n\n// Protected tiers are never sold or converted to Premium. No threshold or price is assigned.\nfunction svipStatusReview(p){\n const verified=Number.isFinite(p?.eligible_service_spend_365d_thb)&&p.eligible_service_spend_365d_thb>=0&&\n   p.history_backfill_status==='reconciled'&&Number.isSafeInteger(p.completed_service_count)&&p.completed_service_count>0&&\n   ['unresolved_history_reviews','unqueued_legacy_history_count','private_history_candidate_count','amount_anomaly_count','missing_or_unverified_amount_count'].every(k=>p[k]===0);\n return {status:'review_required',reason:'svip_owner_review',service_spend_365_thb:verified?p.eligible_service_spend_365d_thb:null};\n}\n";
  modules[key]=patchAppliedReader(src);modules['index.mjs']=entry;
}
export function patchGateway(modules,otp,state){
 let entry=modules['entry3250.mjs'],check=modules['kenji-check.mjs'];
 const page=check.slice(check.indexOf('function render(id)'));
 const js="const btn=document.querySelector('button'),out=document.querySelector('output'),otp=document.querySelector('input'),other=document.querySelector('#premium'),result=document.querySelector('#result');\nlet step='inspect';\nasync function run(op){\n const admin=op==='premium',el=admin?result:out;\n btn.disabled=other.disabled=true;el.textContent='กำลังตรวจสอบ…';\n try{\n  const data={op};\n  if(!admin){\n   data.id_token=liff.getIDToken();\n   if(!data.id_token){step='login';btn.textContent='ยืนยัน LINE ใหม่';el.textContent='กรุณาเข้าสู่ LINE อีกครั้ง';return;}\n   if(op==='verify'){data.code=otp.value;otp.value='';}\n  }\n  const res=await fetch('/qa/kenji/compare-line',{method:'POST',cache:'no-store',redirect:'error',headers:{'Content-Type':'application/json','X-Kenji-Check':'status'},body:JSON.stringify(data),signal:AbortSignal.timeout(30000)});\n  const d=await res.json();\n  if(!res.ok){\n    if(res.status===401){step='login';btn.textContent='ยืนยัน LINE ใหม่';}\n    if(res.status===429){step='send';otp.hidden=true;btn.textContent='ขอรหัสใหม่';}\n    el.textContent=({identity:'LINE ไม่ตรงกับทะเบียน Joeka หรือข้อมูลยืนยันไม่ครบ',registry:'ยังยืนยันทะเบียน QA ไม่ได้',access:'กรุณาเข้าสู่ QA อีกครั้ง',line:'กรุณายืนยัน LINE ใหม่'})[d.step]||\n      (res.status===400?'กรุณาตรวจรหัสอีกครั้ง':res.status===429?'รหัสหมดอายุหรือเกินจำนวนครั้ง กรุณารอก่อนขอใหม่':'ตรวจสอบไม่สำเร็จ ('+res.status+')');\n    return;\n  }\n  if(d.state==='email_otp'){step='send';btn.textContent='ส่ง OTP ไปยังอีเมลในทะเบียน';el.textContent='LINE ตรงกับทะเบียน Joeka';return;}\n  if(d.state==='code_sent'){step='verify';btn.textContent='ยืนยันและตรวจสิทธิ์';otp.hidden=false;el.textContent='กรอกรหัสจากอีเมลภายใน 5 นาที';otp.focus();return;}\n  if(!d.tier||d.payment_enabled!==false)throw Error();\n  const care=d.care;\n  el.textContent='MY STATUS · '+d.tier+' · '+d.state+' · '+d.expiresAt+'\\nCARE BACK · '+(care?care.status+' · '+care.reason:'รอหลักฐาน QA')+'\\nยอด 365 วัน · '+(care?.service_spend_365_thb==null?'ยังยืนยันไม่ได้':care.service_spend_365_thb+' บาท');\n  if(care){\n   const bonus=({approved_pending_application:'อนุมัติ 365 วันแล้ว · ยังรอเพิ่มวัน',no_matching_claim:'ไม่พบคำขอที่ตรงใน QA',application_evidence_review:'พบประวัติการใช้สิทธิ์ · ต้องตรวจสอบ'})[care.bonus_status]||'รอตรวจหลักฐาน';\n   el.textContent=el.textContent.replace('review_required · svip_owner_review','SVIP · ติดต่อเปอร์เพื่อตรวจสิทธิ์').replace('pending_verification · renewal_service_spend_unverified','รอยืนยันยอดบริการ')+'\\nโบนัส CARE BACK · '+bonus;\n  }\n  if(!admin){btn.hidden=otp.hidden=true;}\n }catch{el.textContent='เชื่อมต่อ QA ไม่สำเร็จ';}\n finally{btn.disabled=other.disabled=false;}\n}\nother.onclick=()=>run('premium');\nbtn.onclick=()=>{\n if(step!=='login')return run(step);\n if(liff.isInClient()){out.textContent='กรุณาปิดและเปิดหน้า QA ใน LINE ใหม่';return;}\n btn.disabled=true;\n otp.value='';otp.hidden=true;\n try{\n  // Clear only the stale LIFF login when an explicit reauthentication is requested.\n  if(liff.isLoggedIn())liff.logout();\n  liff.login({redirectUri:location.origin+'/member/liff?kenji_check=status&attempt='+crypto.randomUUID()});\n }catch{btn.disabled=false;out.textContent='เปิด LINE ไม่สำเร็จ กรุณาลองใหม่';}\n};\nasync function start(){\n try{\n  await liff.init({liffId:'LIFF_ID_LITERAL',withLoginOnExternalBrowser:false});\n  history.replaceState(null,'','/member/liff?kenji_check=status');\n  if(!liff.isLoggedIn()){step='login';btn.textContent='เข้าสู่ LINE';}\n  out.textContent='กรุณาใช้ LINE ของ Joeka';btn.disabled=false;\n }catch{out.textContent='เปิด LINE ไม่สำเร็จ กรุณาโหลดหน้าใหม่';}\n}\nwindow.addEventListener('pagehide',()=>{otp.value=out.textContent=result.textContent='';btn.disabled=true});\nwindow.addEventListener('pageshow',e=>{if(e.persisted)location.reload()});\nstart();";
 const ui=page.slice(0,page.indexOf('<main>')).replace('render(id)','renderStatus(id)').replace('</style>','input{font:inherit;width:100%;margin:0 0 12px;padding:10px}footer button{margin-top:10px}</style>')+
 '<main><small>MMD PRIVÉ　/　KENJI QA</small><h1>MY STATUS</h1><p>Joeka · LINE และอีเมล</p><output role="status">กำลังเตรียม LINE…</output><input hidden aria-label="รหัสยืนยัน 6 หลัก" inputmode="numeric" autocomplete="one-time-code" maxlength="6"><button disabled>ตรวจบัญชี LINE</button><footer>CARE BACK · Dry Run เท่านั้น คงสิทธิ์เดิม ปิดการจ่ายเงิน<button id="premium">ตรวจ Hiright สำหรับ Owner</button><output id="result" role="status"></output></footer></main>'+
 page.slice(page.indexOf('<script src='),page.indexOf('const btn='))+js.replaceAll('\\','\\\\').replace('LIFF_ID_LITERAL','${id}')+page.slice(page.indexOf('</script></html>'));
 const between=(a,b)=>{const i=otp.indexOf(a),j=otp.indexOf(b,i);if(i<0||j<i)throw Error('Recovery source changed');return otp.slice(i,j)};
 const original=between('  const scope = await keyedDigest(env, JSON.stringify(["recovery-v1"','  // Recheck ownership evidence');
 const helpers=between('async function hmacKey','\nfunction randomToken')+'\n'+between('async function keyedDigest','\n}')+'\n}\n';
 if(!original.includes('RECOVERY_EMAIL.send')||!original.includes('await stub.fetch')||!state.includes('function recoveryOtpState'))throw Error('Missing OTP');
 const adapter="\n// Mailbox serialization uses the isolated QA bucket's conditional put.\n// An ETag conflict never sends mail or returns a successful verification.\nfunction otpCoordinator(bucket){\n return {idFromName:k=>k,get:key=>({async fetch(url,init){\n  if(url!=='https://identity-recovery/otp')throw Error('Unexpected coordinator path');\n  const path='kenji/qa/status/'+key;\n  const row=await bucket.get(path);\n  const state={blockConcurrencyWhile:fn=>fn(),storage:{\n   get:async()=>row?row.json():undefined,\n   put:async(_,value)=>{\n    const saved=await bucket.put(path,JSON.stringify(value),{onlyIf:row?{etagMatches:row.etag}:{etagDoesNotMatch:'*'}});\n    if(!saved)throw Error('Challenge changed');\n   }\n  }};\n  return recoveryOtpState(state,JSON.parse(init.body));\n }})};\n}\nasync function statusCheck(e,data){\n const stop=(status=409)=>reply(status,{step:'verification'});\n const links=qaCustomerLinks(e);\n if(links.length!==2||links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||\n    links[0][0]!==e.QA_LINE_SUBJECT||links[0][0]===links[1][0])return stop(503);\n const premium=links[1][0];\n const reader=e.QA_STANDARD_READER;\n const show=async(line,mode)=>{\n   const result=await reader.isolatedStatus(line,premium,mode);\n   if(!result||result.payment_enabled!==false)return reply(409,{step:'registry'});\n   return reply(200,{tier:result.tier,state:result.state,expiresAt:result.expiresAt,\n      care:result.care,payment_enabled:false});\n };\n // Owner-only diagnostic of the existing Premium binding, never a member login.\n if(data?.op==='premium'&&Object.keys(data).length===1)return show(premium,'premium');\n if(!['inspect','send','verify'].includes(data?.op)||typeof data.id_token!=='string'||!data.id_token||\n    Object.keys(data).some(k=>!['op','id_token','code'].includes(k))||\n    (data.op==='verify'?(typeof data.code!=='string'||!/^[0-9]{6}$/.test(data.code)):'code' in data))return stop(400);\n const {subject:line}=await verifyLineToken(data.id_token,e.QA_LINE_CHANNEL_ID);\n if(!line)return reply(401,{step:'line'});\n if(links.some(([id])=>id.toLowerCase()===line.toLowerCase()))return reply(403,{step:'identity'});\n const readCase=()=>reader.isolatedStatus(line,premium,'target');\n const target=await readCase();\n if(!target||!/^[-a-z0-9._+]+@[-a-z0-9.]+\\.[a-z]{2,}$/i.test(target.email))return reply(403,{step:'identity'});\n if(data.op==='inspect')return reply(200,{state:'email_otp'});\n if(!e.QA_STORAGE||typeof e.QA_HOME_MEMBERSHIP_SECRET!=='string'||e.QA_HOME_MEMBERSHIP_SECRET.length<32)return stop(503);\n const env={LIFF_SESSION_SECRET:'kenji-status-otp-v1/'+e.QA_HOME_MEMBERSHIP_SECRET,\n  RECOVERY_EMAIL:e.RECOVERY_EMAIL,CUSTOMER_REQUEST_MUTATION:otpCoordinator(e.QA_STORAGE)};\n const session={recovery_binding:await keyedDigest(env,'qa-status:'+data.id_token)};\n // Domain-separated challenge, never a merge receipt. No registry writes.\n const body={op:data.op,code:data.code,merge_request_id:'kenji-qa-read-only'};\n const json=value=>reply(200,value.data);\n /* EXISTING_OTP */\n return show(line,'verified');\n}\n";
 entry=replace(entry,"url.searchParams.get('kenji_check')==='curated'","['curated','status'].includes(url.searchParams.get('kenji_check'))");
 check=replace(check,"u.searchParams.get('kenji_check')!=='curated'","!['curated','status'].includes(u.searchParams.get('kenji_check'))");
 check=replace(check,"r.headers.get('x-kenji-check')!=='curated'","!['curated','status'].includes(r.headers.get('x-kenji-check'))");
 check=replace(check,'if(!check)return render(id);',"if(!check)return u.searchParams.get('kenji_check')==='status'?renderStatus(id):render(id);");
 check=replace(check,'const data=JSON.parse(body);',"const data=JSON.parse(body);\n  if(r.headers.get('x-kenji-check')==='status'){step='status';return await statusCheck(e,data);}");
 modules['entry3250.mjs']=entry;
 modules['kenji-check.mjs']=patchAppliedGateway(check+'\n'+helpers+'\n'+state+'\n'+replace(adapter,'/* EXISTING_OTP */',original)+'\n'+ui);
}

// Existing isolated status flow only. Reuse the exact SVIP term selected by readQaStatus.
// No extra reads of membership data and no changes to grant, auth or payment paths.
export function patchAppliedReader(src) {
  const svip = "expiresAt:bangkokDay(chosen.expire_at),source:'verified_registry'};if(Object.hasOwn(KENJI_QA_EVIDENCE_CLIENTS,key)){const outcome=await kenjiCareBackDryRun(env,line,key,view);";
  src=replace(src,svip,svip.replace('key,view);','key,view,terms[0]);'));
  src=replace(src,'export async function kenjiCareBackDryRun(env,line,key,member) {',
    'export async function kenjiCareBackDryRun(env,line,key,member,term=null) {');
  src=replace(src,'await readCareBackBonus(isolated,key).catch','await readCareBackBonus(isolated,key,term).catch');
  src=replace(src,'async function readCareBackBonus(env,key) {','async function readCareBackBonus(env,key,term=null) {');
  src=replace(src,"if(f.applied_at||f.new_membership_end_at)return {...review,bonus_status:'application_evidence_review'};",
    "const recorded=!!(f.applied_at||f.new_membership_end_at||f.claim_status==='benefit_applied');");
  return replace(src,"if(a.applied_at||a.status==='applied'||a.after_json)return {...review,bonus_status:'application_evidence_review'};",`
 if(recorded||a.applied_at||a.status==='applied'||a.after_json||term?.fields?.benefit_applied_at){
   const uncertain={bonus_status:'application_evidence_review',extension_days_requested:null};
   const t=term?.fields;
   const one=(links,id)=>Array.isArray(links)&&links.length===1&&links[0]===id;
   if(!t||!isRecord(term.id)||!isRecord(records[0].id)||!one(t.client,client)||t.member_id!==key||
      t.capability!=='svip'||t.access_status!=='active'||t.member_lifecycle_status!=='active'||
      f.claim_status!=='benefit_applied'||f.review_status!=='approved'||f.approved_months!==12||
      a.status!=='applied'||t.benefit_reversed_at||t.extension_months!==12||
      !one(f['MMD — Member Entitlements'],term.id)||!one(a['MMD — Member Entitlements'],term.id)||
      !one(t['Campaign Claim'],claim.id)||!one(t['Campaign Benefit Application'],records[0].id)||
      t.campaign_code!==f.campaign_id||t.campaign_claim_id!==f.claim_id||t.benefit_application_id!==records[0].id||
      a.idempotency_key!==[f.campaign_id,f.claim_id,a.benefit_type].join(':'))return uncertain;
   let audit;
   try{audit=JSON.parse(a.after_json)}catch{return uncertain}
   const same=(v,...rest)=>validInstant(v)&&rest.every(x=>validInstant(x)&&Date.parse(x)===Date.parse(v));
   if(!audit||audit.environment!=='Kenji QA'||audit.policy!==req.policy||audit.owner_review!=='approved'||
      audit.extension_days!==365||audit.extension_months!==12||audit.payment_enabled!==false||
      audit.claim_id!==f.claim_id||audit.campaign_id!==f.campaign_id||audit.idempotency_key!==a.idempotency_key||
      !t.entitlement_id||audit.entitlement_id!==t.entitlement_id||
      !same(f.applied_at,a.applied_at,t.benefit_applied_at,audit.applied_at)||
      !same(t.expire_at,t.new_expire_at,f.new_membership_end_at,audit.new_expire_at)||
      !same(t.previous_expire_at,audit.previous_expire_at)||
      Date.parse(t.expire_at)-Date.parse(t.previous_expire_at)!==365*86400000)return uncertain;
   return {bonus_status:'applied_365',extension_days_requested:null};
 }`);
}

export function patchAppliedGateway(check) {
  const marker="const bonus=({approved_pending_application:";
  return replace(check,marker,`if(d.tier==='SVIP'&&care.bonus_status==='applied_365'&&care.bonus_grant_enabled===false&&
      care.extension_days_requested===null&&d.state==='active'&&/^\\\\d{4}-\\\\d{2}-\\\\d{2}$/.test(d.expiresAt)){
     const day=new Intl.DateTimeFormat('th-TH-u-ca-buddhist-nu-latn',
       {timeZone:'Asia/Bangkok',day:'numeric',month:'short',year:'numeric'}).format(new Date(d.expiresAt+'T00:00:00+07:00'));
     const spend=care.service_spend_365_thb==null?'ยังยืนยันไม่ได้':care.service_spend_365_thb+' บาท';
     el.textContent='MY STATUS · SVIP · active · หมดอายุ '+day+'\\\\nได้รับโบนัส CARE BACK 365 วันแล้ว\\\\nยอดบริการ 365 วัน · '+spend;
     btn.hidden=otp.hidden=true;
     return;
   }
   `+marker);
}
