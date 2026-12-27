"""Build a delta for isolated QA v291. No upload or Production changes."""
from pathlib import Path
import hashlib, sys
source, out = map(Path,sys.argv[1:])
pins={'qa-job-ledger.mjs':'52229db6dd04d1a451a6b84655ef82c26a41e94c699b8ba5636ca89b1a3a37ea',
      'qa-job-payments.mjs':'c5bd53db47be9416aee9a5e04758e493955c473837d2517a134f0fc1efb4618c',
      'qa-job-slip-trial.mjs':'d46b18ae909def8f819312b8ac38761c88ef411ec7275341442931c825cdca3e'}
for name,digest in pins.items():
    if hashlib.sha256((source/name).read_bytes()).hexdigest()!=digest: raise ValueError(name)
out.mkdir(exist_ok=False)
adapter='qa-payments-table.mjs'
(out/adapter).write_bytes(Path(__file__).with_name(adapter).read_bytes())
ledger,history,trial=pins
s=(source/ledger).read_text().split('export function trialLedger(')[0]
s="import {readBills} from './qa-payments-table.mjs';\n"+s+"""
export async function trialLedger(env,subject,signal){
  const owner=trialOwner(env,subject);
  ensure(owner);
  const table=await readBills(env,owner,signal);
  const {id,client,prefix}=owner;
  const {total,deposit,sid}=table,date='2026-12-15';
  const doc={id,client,total,date,depositRef:prefix+'-deposit',state:id==='QA-A'?'Completed':'Pending',
    terms:{net_price_thb:total,deposit_due_thb:deposit,deposit_policy:'private_model_v1',deposit_below_minimum:false}};
  const credit={client,job:id,paid:0,bonus:0};
  const payments=table.rows.map(p=>({key:sid,client,job:id,date,ref:p['Payment Reference'],
    stage:p.payment_stage,amount:p.Amount,status:p['Payment Status'].toLowerCase(),
    intent:p['Payment Intent Status'].toLowerCase(),verification:p['Verification Status'],transaction:null}));
  return {job:{session_id:sid},db:transport(sid,doc,credit,payments,[{job:id}],client),
    data:{version:'two-owners-v1',payments,table}};
}
"""
(out/ledger).write_text(s)
s=(source/history).read_text().replace('=trialLedger(env,subject);','=await trialLedger(env,subject,signal);')
s=s.replace('  const item=await projectBalance(job,db,signal,true);','''  let item;
  try{item=await projectBalance(job,db,signal,true)}
  catch{throw Error('qa_balance_check')}''')
(out/history).write_text(s)
s="import {persistSlip,readCode} from './qa-payments-table.mjs';\n"+(source/trial).read_text()
s=s.replace("bill.intent==='pending_confirmation'","bill.intent==='pending_review'").replace('!item.review.hasProof&&item.review.due===spec.amount','item.review.hasProof&&item.review.due===0')
# A confirmed legacy deposit is evidence only. Keep amounts from the QA table.
s=s[:s.index('  if(row){')]+s[s.index('  return {account:who.account,row,view'):]
s=s.replace('return {account:who.account,row,view',"""const archive=id==='QA-C'&&row?.state==='confirmed';
  insist((archive||row?.state==='review')&&data.table.receipt===slip.slipId);
  view.trialLabel=data.table.saved?'ดูสลิปที่บันทึกใน Payments QA':'ตรวจสลิปเดิมกับ Payments QA';
  return {archive,table:data.table,account:who.account,row,view""")
s=s.replace('advance(request,store,trial)','advance(request,env,trial)').replace('advance(request,env.QA_STORAGE,trial)','advance(request,env,trial)')
s=s[:s.index('  const {owner,slip,encoded,row,key,etag}')]+"""  if(params.size!==2||params.get('fixture')!==trial.encoded||params.get('action')!==(trial.archive?'link_existing_qa':'save_qa'))return reply(400);
  const status=await persistSlip(env,trial);
  if(status!==303)return reply(status);
  return new Response(null,{status,headers:{location:path+trial.slip.job,'cache-control':'no-store'}});
}

"""+s[s.index('export async function jobTrialPage'):]
s=s.replace("(done?'':'<form","(trial.table.saved?'<p>Payments QA · บันทึกสลิปแล้ว · รอตรวจสอบ</p>':'<form")
s=s[:s.index("        '<button type=")]+"""        '<button type="submit" class="primary" name="action" value="'+(trial.archive?'link_existing_qa':'save_qa')+'">'+(trial.archive?'เชื่อมรหัสสลิปเดิมใน Payments QA':'บันทึกสลิปเดิมใน Payments QA')+'</button></form>')+
"""+s[s.index("      '<a class="):]
s=s.replace('allowPaymentForm:!done','allowPaymentForm:!trial.table.saved')
s=s.replace('const reply=status=>new Response(', "const reply=(status,code='')=>new Response(")
s=s.replace("กรุณาตรวจรายการเดิม',{status", "กรุณาตรวจรายการเดิม'+(code?' · '+code:''),{status")
s=s.replace('}catch{return reply(503)}','}catch(e){return reply(503,readCode(e))}')
assert 'reply(503,readCode(e))' in s and "code?' · '" in s
s=s[:s.index('    const status=done?')]+"""    const status=done?'ระบบจำลองเดิมยืนยันมัดจำแล้ว · Payments QA รอตรวจสอบ · ห้ามโอนซ้ำ':'ส่งสลิปแล้ว · รอตรวจสอบ';
"""+s[s.index('    const rows='):]
s=s.replace("const rows=[['ราคางาน'", "const rows=[['ราคางานใน Payments QA'").replace("if(response.ok) await recordJobTrialEvidence", "if(response.ok&&!trial.archive) await recordJobTrialEvidence")
assert 'link_existing_qa' in s and 'view.paid+=' not in s
(out/trial).write_text(s)
