import {createHash} from 'node:crypto';

// The receipt proves a QA term only. It never establishes a real registry link or service spend.
export async function homeTerm(env,access,subject,readers){
  if(env.QA_ENABLED!=='true'||access.status!==200||access.privateMember!==true||
     access.standard!==true||access.subject!==subject||subject!==env.QA_LINE_SUBJECT||
     !access.premiumSubject||access.premiumSubject===subject||!access.accountKey)return null;
  try {
    const {subjectDigest,readStandardReceipt}=readers;
    if(access.accountKey!==await subjectDigest('kenji-cta/checkout/v2:'+await subjectDigest(subject)))return null;
    const receipt=await readStandardReceipt(env,subject,readers);
    if(receipt?.qaOnly!==true||receipt.source!=='isolated_qa_receipt'||receipt.state!=='active'||
       receipt.tier!=='Standard'||!/^\d{4}-\d\d-\d\d$/.test(receipt.expiresAt)||
       new Date(receipt.expiresAt).toISOString().slice(0,10)!==receipt.expiresAt)return null;
    return {ok:true,simulation:true,qaOnly:true,source:'isolated_qa_receipt',tier:'Standard',
      expiresAt:receipt.expiresAt,example:null,payment_available:false};
  }catch{return null;}
}

export function composeGateway(modules){
  const path='isolated-qa-staging-worker/renewal-auto.mjs';
  if(createHash('sha256').update(modules[path]||'').digest('hex')==='4a2a6f42bf176e0d32d335577e7a0c02bfb3846ac561553a212dce60a00c2df8'){
    return {[path]:freshLogin(modules[path])};
  }
  let s=modules[path];
  if(createHash('sha256').update(s||'').digest('hex')!=='683b4cda38ae7f59313dbc4b5ddc7d92b5ada9d615c1b7fd4a194adce85e8433')throw Error('Unexpected #3807 QA renewal module');
  function patch(before,after){
    if(s.split(before).length!==2)throw Error('QA renewal anchor changed');
    s=s.replace(before,()=>after);
  }
  const missing="    if(member?.state==='not_linked') return Response.json({ok:true,state:'not_linked'},{headers});";
  patch(missing,`    if(!rc22 && member?.state==='not_linked' && Object.keys(member).length===1){
      const term=await homeTerm(env,access,subject,{readStandardReceipt,qaCustomerLinks,subjectDigest,
        readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt});
      if(term)return Response.json(term,{headers});
    }
`+missing);
  const hold="    if(!result.example) return stop('รอตรวจสอบยอด');";
  patch(hold,`    if(result.qaOnly===true){
      el('tier').textContent='Standard · บัตรทดสอบ QA';
      return stop('รอตรวจสอบยอด · พบบัตรทดสอบเดียวกับหน้า Home แต่ยังไม่พบทะเบียนสมาชิกจริงที่เชื่อมกับ LINE นี้');
    }
`+hold);
  const failure='      const failure=await res.json().catch(()=>({}));';
  patch(failure,failure+`
      if(path==='/member/api/liff/start' && res.status===403 && failure.reason==='token_expired'){
        const retry=el('retry');
        retry.textContent='ยืนยัน LINE ผ่าน Home QA';
        retry.onclick=()=>location.assign('${freshPath}');
        throw Object.assign(new Error(),{hint:'การยืนยัน LINE หมดอายุแล้ว กรุณายืนยันผ่าน Home QA แล้วเปิดลิงก์ต่ออายุอีกครั้ง'});
      }`);
  return {[path]:`import {readStandardReceipt} from '../qa-standard-receipt.mjs';
import {qaCustomerLinks,subjectDigest} from '../private-handoff/customer-identity.mjs';
import {readQaDirectory} from '../staging-access.mjs';
import {loadQaReceiptBytes,verifyLinkedQaReceipt} from '../qa-linked-receipt.mjs';
`+s+'\n'+homeTerm.toString()+'\n'};
}

const freshPath='/member/liff?intent=status&return_to=%2Fmy-mmd%2Fentry';
// Home can still be open while the ID token required by Renewal has expired.
// Use the existing explicit Home verification path. Never forward caller input.
export function freshLogin(source){
  const anchor="retry.onclick=()=>location.assign('/my-mmd/home');";
  if(source.split(anchor).length!==2)throw Error('Unexpected QA retry');
  return source.replace(anchor,`retry.onclick=()=>location.assign('${freshPath}');`);
}
