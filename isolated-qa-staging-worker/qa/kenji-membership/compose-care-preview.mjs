// Isolated QA e0218cbb. Only the existing two-person directory can select a scenario.
// No user-specified package, member lookup, sales ledger, grant or payment intent.
import {createHash} from 'node:crypto';
const ui='liff2027-rc22-qa.mjs', api='isolated-qa-staging-worker/renewal-auto.mjs';
const digest=s=>createHash('sha256').update(s).digest('hex');
function replace(s,key,value){
  if(s.split(key).length!==2)throw Error('Unexpected QA source: '+key);
  return s.replace(key,()=>value);
}

// Called only after autoRenewal verifies the token, live QA session, active
// directory entry, private access and agreement of both LINE subjects.
export function careExample(access,subject,primary,now){
  if(access.status!==200 || access.privateMember!==true || !subject ||
     access.subject!==subject || !access.accountKey || !access.qaDirectoryRecord ||
     !primary || !access.premiumSubject || primary===access.premiumSubject ||
     !Number.isFinite(now) || now>=Date.parse('2027-01-01T00:00:00+07:00'))return null;
  const standard=subject===primary && access.standard===true;
  const premium=subject===access.premiumSubject && access.standard===undefined;
  if(!standard && !premium)return null;
  return {ok:true,simulation:true,payment_available:false,production_write:false,
    scenario:'eligible_unused',tier:standard?'Standard':'Premium',
    amount:standard?1000:2500,threshold:standard?10000:20000,
    extraYears:standard?0:1,days:standard?180:90};
}

function previewButton(){
  if (MODE!=='renew')return;
  action('จำลอง CARE BACK · บัญชี QA นี้',()=>showExample(null),'secondary-action');
}
async function showExample(previous){
  if(busy)return;
  busy=true;
  try{
    const token=window.liff.getIDToken();
    if(!token)throw Error();
    const r=await fetch('/qa/renewal/current',{method:'POST',redirect:'error',
      credentials:'same-origin',cache:'no-store',headers:{'content-type':'application/json',
      'X-Kenji-View':'rc22-care-preview','X-Kenji-Step':previous?'checkout':'quote'},body:JSON.stringify({id_token:token})});
    if(!r.ok)throw Error();
    const x=await r.json();
    const standard=x.tier==='Standard';
    if(x.ok!==true||x.simulation!==true||x.payment_available!==false||x.production_write!==false||
       x.scenario!=='eligible_unused'||(!standard&&x.tier!=='Premium')||
       (previous && previous!==x.tier)||x.amount!==(standard?1000:2500)||
       x.threshold!==(standard?10000:20000)||x.days!==(standard?180:90)||
       x.extraYears!==(standard?0:1))throw Error();
    page(previous?10:7,'QA จำลองกรณีผ่านเกณฑ์และยังไม่เคยรับโบนัส · ไม่มีการเรียกเก็บเงิน','private');
    const panel=item(plans,'div','','panel quote');
    item(panel,'b','CARE BACK · '+x.tier);
    qrow(panel,'ยอดบริการ 365 วันตามเกณฑ์',baht(x.threshold)+' ขึ้นไป');
    qrow(panel,'ต่ออายุ','1 ปี');
    qrow(panel,'โบนัสจำลอง',(x.extraYears?'1 ปี + ':'')+x.days+' วัน','bonus');
    item(panel,'strong',baht(x.amount));
    item(panel,'p','ถึง 31 ธ.ค. 2569 · สิทธิ์จริงขึ้นอยู่กับยอดและประวัติการรับโบนัส');
    if(!previous)action('ไปหน้าชำระเงินจำลอง',()=>showExample(x.tier));
    else item(plans,'p','จบการทดสอบ · ไม่รับโอน ไม่รับสลิป ไม่เพิ่มสิทธิ์','note');
    if(previous)action('กลับไปดูยอดจำลอง',()=>showExample(null),'secondary-action');
  }catch{
    page(21,'ตรวจสอบบัญชี QA หรือช่วงโปรอีกครั้ง · ไม่ได้สร้างรายการชำระเงิน','private');
    action('ตรวจสอบอีกครั้ง',()=>showExample(null));
  }finally{busy=false}
}

// Server observation of a simulated quote or checkout response only.
// Never allow the simulated response to satisfy the ordinary renewal-read check.
function careEvidence(e,m,step){
  const standard=e.account==='primary';
  const bound=standard||e.account==='secondary';
  const row={...e,check:bound?'care-'+(standard?'standard':'premium'):'renewal-sample'};
  if(e.httpStatus!==200)return {...row,outcome:e.httpStatus>=400?e.outcome:'fail'};
  if(!bound||e.login!=='session_verified')return {...row,outcome:'blocked',reason:'authorization'};
  const expected={ok:true,simulation:true,payment_available:false,production_write:false,
    scenario:'eligible_unused',tier:standard?'Standard':'Premium',amount:standard?1000:2500,
    threshold:standard?10000:20000,extraYears:standard?0:1,days:standard?180:90};
  if(!['quote','checkout'].includes(step)||!m||Object.keys(m).length!==Object.keys(expected).length||
    !Object.entries(expected).every(([key,value])=>m[key]===value))
    return {...row,outcome:'fail',reason:'invalid_contract'};
  return step==='checkout'?{...row,outcome:'pass',reason:'care_mock_checkout'}:
    {...row,outcome:'observed',reason:'care_mock_quote'};
}
function composeEvidence(src){
  if(digest(src)!=='b47b3921c495c4da2e863d8c1c5f5aaea1d809df84b5570d2c647e7fb1386b53')
    throw Error('Unexpected evidence baseline');
  let s=replace(src,'["renewal-sample","ตัวอย่างต่ออายุ"],',
    '["renewal-sample","ตัวอย่างต่ออายุ"],["care-standard","CARE BACK Standard · จำลอง"],["care-premium","CARE BACK Premium · จำลอง"],');
  s=replace(s,'"unexpected_error"]);','"unexpected_error","care_mock_quote","care_mock_checkout"]);');
  s=replace(s,'function resultFor(check,status,data,account,hasSigilCookie){',
    careEvidence+'\nfunction resultFor(check,status,data,account,hasSigilCookie,step){');
  s=replace(s,' if(!good){if(status===401',` if(check==='renewal-read'&&step!==undefined)return careEvidence(e,data,step);
 if(!good){if(status===401`);
  return replace(s,'resultFor(check,response.status,data,account,hasSigilCookie)',
    "resultFor(check,response.status,data,account,hasSigilCookie,request.headers.get('X-Kenji-View')==='rc22-care-preview'?request.headers.get('X-Kenji-Step'):undefined)");
}

export function composeCarePreview(modules){
  if(digest(modules[ui])!=='f9a4a993582a262a87adca5f468fb00c3cac56fa211c3c2656077a124852b46a'||
     digest(modules[api])!=='6d7c94016f099bc520ba29a8d68e7b483f5ded2923cb801968655eb85f90b25a')
    throw Error('Unexpected Kenji QA baseline');
  const marker="    const renewal22=r.headers.get('X-Kenji-View')==='rc22-renew';";
  const server=replace(modules[api],marker,`
    if(r.headers.get('X-Kenji-View')==='rc22-care-preview'){
      const example=(${careExample})(access,subject,env.QA_LINE_SUBJECT,Date.now());
      return example?Response.json(example,{headers}):fail(403,'access');
    }
`+marker);
  const line=modules[ui].split('\n').find(l=>l.startsWith('const CLIENT = '));
  const original=JSON.parse(line.slice('const CLIENT = '.length,-1));
  let client=replace(original,'async function renewal() {',
    previewButton+'\n'+showExample+'\nasync function renewal() {');
  for(const key of ["  page(7, 'รายการต่ออายุนี้ต้องตรวจสอบก่อนครับ', world);",
    "  if (offer.promotion_label && !bonus) item(panel, 'p', String(offer.promotion_label));"])
    client=replace(client,key,key+'\n  previewButton();');
  client=replace(client,'const selected = HEROES[String(i)',"const selected = i===10 && MODE==='renew' ? HEROES['07-private'] : HEROES[String(i)");
  client=replace(client,"if (MODE === 'renew') await renewal();",
    "if (MODE === 'renew' && CONFIG.qa.care) { busy=false; await showExample(null) } else if (MODE === 'renew') await renewal();");
  let shell=replace(modules[ui],line,line+'\nconst CARE_CLIENT = '+JSON.stringify(client)+';');
  shell=replace(shell,'p.chosen ? QA3871_CLIENT : CLIENT',"p.intent==='renew' ? CARE_CLIENT : p.chosen ? QA3871_CLIENT : CLIENT");
  shell=replace(shell,'choice : {intent,view};','choice : {intent,view,care:intent==="renew" && read("qa_care")==="1"};');
  shell=replace(shell,'qa: { quote:', 'qa: { ...(p.care ? {care:true} : {}), quote:');
  return {...modules,[api]:server,[ui]:shell,
    'payment-evidence.mjs':composeEvidence(modules['payment-evidence.mjs'])};
}

