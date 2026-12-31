import {persistSlip,readCode} from './qa-payments-table.mjs';
import {trialOwner} from './qa-job-ledger.mjs';
import {recordJobTrialEvidence} from './payment-evidence.mjs';
// QA fixtures only. No bank, receipt provider, production, LINE or membership writes.
import {subjectDigest} from './private-handoff/customer-identity.mjs';
const origin='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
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

export async function trialFor(env,subject,item,data){
  const id=item?.review?.id;
  if(!Object.hasOwn(specs,id)) return null;
  const who=trialOwner(env,subject);
  insist(who?.id===id);
  const spec=specs[id],ref=who.prefix+'-'+spec.stage;
  const bill=data.payments.find(p=>p.ref===ref);
  insist(env.QA_ENABLED==='true'&&env.PRIVATE_HANDOFF_QA==='true'&&env.QA_JOB_REVIEW_ENABLED==='true'&&
    env.QA_LIFF_ID==='2012247942-w3oDpgpB'&&env.QA_JOB_FIXTURE_LEDGER_V1?.version==='modeling-v1'&&
    !!subject&&data.version==='two-owners-v1'&&
    bill?.job===id&&bill.stage===spec.stage&&bill.status==='pending'&&bill.intent==='pending_review'&&
    bill.amount*100===spec.amount&&bill.transaction===null&&bill.client===who.client&&
    item.total===spec.total&&item.paid===spec.paid&&item.received===spec.paid&&item.deposit===spec.deposit&&
    item.credit===0&&item.left===spec.total-spec.paid&&item.review.hasProof&&item.review.due===0);
  const owner=await subjectDigest('job-slip-trial-v1:'+subject+':'+bill.key);
  const key='qa-job-simulation/v1/'+owner+'/'+ref+'.json';
  const slip={simulationOnly:true,job:id,ref,stage:spec.stage,amountSatang:spec.amount,currency:'THB',slipId:'TEST-'+ref+'-01'};
  const encoded=encodeURIComponent(JSON.stringify(slip));
  const stored=await env.QA_STORAGE.get(key);
  const row=stored?await stored.json():null;
  if(stored){
    insist(stored.size<=2048&&stored.etag&&row?.owner===owner&&row.schema==='job-trial-v1'&&
      JSON.stringify(row.slip)===JSON.stringify(slip)&&stamp(row.sentAt)&&
      ((row.state==='review'&&row.receipt===null&&row.confirmedAt===null)||
       (row.state==='confirmed'&&stamp(row.confirmedAt)&&row.confirmedAt>=row.sentAt&&
        row.receipt==='QA-R-'+id.slice(-1)+'-'+owner.slice(0,10))));
  }
  const view={...item,review:{...item.review},trialLink:path+id,trialLabel:'จำลอง'+spec.label};
  const archive=id==='QA-C'&&row?.state==='confirmed';
  insist((archive||row?.state==='review')&&data.table.receipt===slip.slipId);
  view.trialLabel=data.table.saved?'ดูสลิปที่บันทึกใน Payments QA':'ตรวจสลิปเดิมกับ Payments QA';
  const trial={archive,table:data.table,account:who.account,row,view,key,owner,encoded,slip,spec,etag:stored.etag};
  const version=env.QA_PAYMENT_EVIDENCE_VERSION?.id;
  // Only a separate per-version QA simulation may project this pending bill.
  // Never promote an archived slip, touch Airtable or change the original receipt.
  if(data.table.saved===true && env.QA_PAYMENT_EVIDENCE_ENABLED==='true' &&
     env.QA_LINE_CHANNEL_ID==='2012247942' && /^[0-9a-f-]{36}$/.test(version)){
    const token=await subjectDigest(JSON.stringify([owner,stored.etag,data.table.record,slip,version]));
    trial.simKey='qa-job-confirmation/v1/'+version+'/'+token+'.json';
    trial.simValue=JSON.stringify({simulationOnly:true,ref,amountSatang:slip.amountSatang,slipId:slip.slipId});
    // Read the exact prior QA fixture receipt without copying or rewriting it.
    // Its key binds owner, source etag, payment record and slip.
    const previous='08cb0a4a-ec40-4ac6-885a-5d1fa9e24411';
    const oldToken=await subjectDigest(JSON.stringify([owner,stored.etag,data.table.record,slip,previous]));
    const oldKey='qa-job-confirmation/v1/'+previous+'/'+oldToken+'.json';
    const prior=version===previous?null:await env.QA_STORAGE.get(oldKey);
    const sim=prior||await env.QA_STORAGE.get(trial.simKey);
    if(sim){
      insist(sim.size<=512 && await sim.text()===trial.simValue);
      view.paid+=slip.amountSatang;
      if(slip.stage==='deposit')view.received+=slip.amountSatang;
      view.left=view.total-view.paid;
      insist(view.left>=0 && (slip.stage==='final'?view.left===0:view.left>0));
      view.trialConfirmed=true;
      view.review.hasProof=false;
      view.trialLabel='ดูผลยืนยันจำลองใน MY MMD QA';
      if(id==='QA-C'){
        insist(who.account==='primary' && slip.ref==='QA-M-C-deposit' &&
          view.received===600000 && view.paid===view.received && view.left===1400000);
        const final={simulationOnly:true,job:id,ref:'QA-M-C-final',stage:'final',
          depositRef:slip.ref,amountSatang:view.left,currency:'THB'};
        const finalKey='qa-job-confirmation/v1/final-c/'+(prior?oldToken:token)+'.json';
        const finalValue=JSON.stringify(final);
        const saved=await env.QA_STORAGE.get(finalKey);
        if(saved){
          insist(saved.size<=512 && await saved.text()===finalValue);
          view.paid+=final.amountSatang;
          view.left=view.total-view.paid;
          insist(view.left===0);
          trial.final=final;
        }else{
          trial.next={key:finalKey,value:finalValue,fixture:encodeURIComponent(finalValue)};
        }
      }
    }
  }
  return trial;
}

async function advance(request,env,trial){
  if(request.headers.get('origin')!==origin ||
    request.headers.get('content-type')?.split(';')[0]!=='application/x-www-form-urlencoded' ||
    Number(request.headers.get('content-length'))>1600)return reply(403);
  const raw=await request.text();
  if(raw.length>1600)return reply(400);
  const params=new URLSearchParams(raw);
  if(params.size!==2)return reply(400);
  if(params.get('action')==='simulate_final_c'){
    if(!trial.next||!trial.view.trialConfirmed||trial.account!=='primary'||trial.slip.job!=='QA-C')return reply(409);
    if(params.get('fixture')!==trial.next.fixture)return reply(400);
    const saved=await env.QA_STORAGE.put(trial.next.key,trial.next.value,
      {onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
    if(!saved)return reply(409);
    return new Response(null,{status:303,headers:{location:path+'QA-C','cache-control':'no-store'}});
  }
  if(params.get('fixture')!==trial.encoded)return reply(400);
  if(params.get('action')==='simulate_confirmation'){
    if(!trial.simKey||trial.view.trialConfirmed)return reply(409);
    const saved=await env.QA_STORAGE.put(trial.simKey,trial.simValue,{onlyIf:{etagDoesNotMatch:'*'},httpMetadata:{contentType:'application/json'}});
    if(!saved)return reply(409);
    return new Response(null,{status:303,headers:{location:path+trial.slip.job,'cache-control':'no-store'}});
  }
  if(params.get('action')!==(trial.archive?'link_existing_qa':'save_qa'))return reply(400);
  const status=await persistSlip(env,trial);
  if(status!==303)return reply(status);
  return new Response(null,{status,headers:{location:path+trial.slip.job,'cache-control':'no-store'}});
}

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
    if(view.trialConfirmed){
      const settled=view.left===0;
      const body='<section class="flow content"><p><strong>STAGING · ยืนยันจำลองเท่านั้น</strong></p>'+
        '<h2>'+id+' · '+(settled?'ชำระครบแล้ว':'ยืนยันมัดจำแล้ว')+'</h2>'+
        '<h2>คงเหลือ '+amount(view.left)+'</h2>'+
        '<p>ราคางาน '+amount(view.total)+'</p><p>มัดจำที่ยืนยันแล้ว '+amount(view.received)+'</p>'+
        '<p>ยอดที่ยืนยันจำลองครั้งนี้ '+amount(trial.final?.amountSatang??slip.amountSatang)+'</p><p>ชำระแล้วรวมมัดจำ '+amount(view.paid)+'</p>'+
        '<p>'+(id==='QA-C'?'สลิปมัดจำทดสอบ ':'สลิปทดสอบ ')+slip.slipId+'</p>'+
        (trial.final?'<p>งวดสุดท้ายจำลอง '+trial.final.ref+'</p>':'')+
        (trial.next?'<form method="post" action="'+path+id+'"><input type="hidden" name="fixture" value="'+trial.next.fixture+'">'+
        '<button type="submit" class="primary" name="action" value="simulate_final_c">จำลองชำระส่วนที่เหลือ '+amount(view.left)+' · เฉพาะ QA</button></form>':'')+
        '<p>ไม่ต้องโอนเงินจริง · ไม่เปลี่ยนทะเบียน Payments</p>'+
        '<a class="promotion-link" href="'+history+'">กลับไปดูยอดงานจอง</a></section>';
      const response=page(id+' · ผลยืนยันจำลอง',body,{active:'history',allowPaymentForm:!!trial.next});
      if(response.ok&&!await recordJobTrialEvidence(env,{account:trial.account,slip,final:trial.final,row:{state:'confirmed'}}))return reply(503);
      return response;
    }
    const done=row?.state==='confirmed',review=row?.state==='review';
    const status=done?'ระบบจำลองเดิมยืนยันมัดจำแล้ว · Payments QA รอตรวจสอบ · ห้ามโอนซ้ำ':'ส่งสลิปแล้ว · รอตรวจสอบ';
    const rows=[['ราคางานใน Payments QA',view.total],['มัดจำที่ยืนยันแล้ว',view.received],['ชำระแล้วรวมมัดจำ',view.paid],['คงเหลือ',view.left]];
    const body='<section class="flow content"><p><strong>STAGING · ข้อมูลจำลองเท่านั้น</strong></p>'+
      '<h2>'+id+' · '+spec.label+'</h2><h2>'+amount(spec.amount)+'</h2><p><strong>'+status+'</strong></p>'+
      '<p>สลิปทดสอบ '+slip.slipId+'</p>'+
      (done?'<p>ใบรับจำลอง <strong>'+row.receipt+'</strong></p>':'')+
      rows.map(([k,v])=>'<p>'+k+' <strong>'+amount(v)+'</strong></p>').join('')+
      '<p>'+(review?'ยังไม่นับยอดนี้ · ไม่ต้องโอนซ้ำ':'ไม่ต้องโอนเงินจริง')+'</p>'+
      (trial.simKey?'<form method="post" action="'+path+id+'"><input type="hidden" name="fixture" value="'+encoded+'"><button type="submit" class="primary" name="action" value="simulate_confirmation">ยืนยันจำลอง '+amount(slip.amountSatang)+' · เฉพาะ QA</button></form>':'')+
      (trial.table.saved?'<p>Payments QA · บันทึกสลิปแล้ว · รอตรวจสอบ</p>':'<form method="post" action="'+path+id+'"><input type="hidden" name="fixture" value="'+encoded+'">'+
        '<button type="submit" class="primary" name="action" value="'+(trial.archive?'link_existing_qa':'save_qa')+'">'+(trial.archive?'เชื่อมรหัสสลิปเดิมใน Payments QA':'บันทึกสลิปเดิมใน Payments QA')+'</button></form>')+
      '<a class="promotion-link" href="'+history+'">กลับไปดูยอดงานจอง</a></section>';
    const response=page(id+' · จำลองชำระเงิน',body,{active:'history',allowPaymentForm:!!trial.simKey||!trial.table.saved});
    if(response.ok&&!trial.archive) await recordJobTrialEvidence(env,trial);
    // trialFor verified pending_review. The archived receipt is not a Payments confirmation.
    if(response.ok&&trial.archive&&id==='QA-C'&&trial.table.saved===true&&trial.table.receipt===slip.slipId){
      await recordJobTrialEvidence(env,{account:trial.account,slip,row:{state:'review'}});
    }
    return response;
  }catch(e){return reply(503,readCode(e))}
}

