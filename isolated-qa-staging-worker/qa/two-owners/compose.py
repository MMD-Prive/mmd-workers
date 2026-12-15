"""Build four isolated QA module deltas from an unmodified 12ee0830 export. Never uploads."""
from pathlib import Path
from hashlib import sha256
import sys
source, target = map(Path, sys.argv[1:])
pins = {'qa-session-view.mjs': '341d0dcc938a440b37ea894c550c37159ab42899e1fe40bc53963384d69022ef', 'qa-credit-read.mjs': 'f30d5d2a455749a1e5f3a980a201b474fb46e7185808086bf9dc9166dc33ac74', 'payment-evidence.mjs': '5a62b36a2b6add1823e7b96b34bfffdc321c4eaf6225c318c35e8077651de00a', 'qa-job-payments.mjs': 'e56c4b95c2ff6f6be056d214f7abd8a40d730eaf2a01285cb5eca8c36488ffab', 'qa-job-slip-trial.mjs': '92dc4bb4358d00d7b97f7d67d183b3858f75c844b11a2fcb74cf71ea9c80a701', 'qa-job-ledger.mjs': 'b161175c445e91192f746f9785e3201be2c9b448668b18d9025833b6d30385e6', 'qa-verified-read.mjs': 'a79e2d8f2b2a85a97b5012c6110686ea4873e5c33bd01a75f7d620d5da2000d6', 'private-handoff/customer-identity.mjs': 'bf450d5bf67855813ad1d44fd589d148a0782edb88df2ab93332b6dcd11e1365'}
for name, digest in pins.items():
 if sha256((source/name).read_bytes()).hexdigest()!=digest: raise ValueError('Source changed: '+name)
target.mkdir(parents=True, exist_ok=False)

def edit(name):
 global p,s
 p=target/(name+'.mjs')
 s=(source/(name+'.mjs')).read_text()
def rep(a,b):
 global s
 if s.count(a)!=1: raise ValueError(a)
 s=s.replace(a,b)
def save():p.write_text(s)
edit('qa-job-ledger')
rep('  const session={id:doc.id','''  return transport(sid,doc,credit,receipts,proofs,client);
}

function transport(sid,doc,credit,receipts,proofs,client){
  const session={id:doc.id''')
s+="""
// Independent QA-only accounts. No production Client or existing transaction is reassigned.
export function trialOwner(env,subject){
  const links=qaCustomerLinks(env);
  if(links.length!==2 || env.QA_LIFF_ID!=='2012247942-w3oDpgpB' ||
     env.QA_JOB_REVIEW_ENABLED!=='true'||env.QA_JOB_FIXTURE_LEDGER_V1?.version!=='modeling-v1'||
     links[0][1]!=='qa-private-line-fixture'||links[1][1]!=='qa-private-line-second-fixture'||
     links[0][1]!==env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT)return null;
  if(subject===links[0][0])return {id:'QA-C',account:'primary',fixture:links[0][1],client:'recQATrialM000001',prefix:'QA-M-C'};
  if(subject===links[1][0])return {id:'QA-A',account:'secondary',fixture:links[1][1],client:'recQATrialH000001',prefix:'QA-H-A'};
  return null;
}

export function trialLedger(env,subject){
  const owner=trialOwner(env,subject);
  ensure(owner);
  const {id,client,prefix}=owner;
  const final=id==='QA-A',total=final?12300:20000,deposit=final?4000:6000;
  const sid=prefix+'-session',date='2026-12-15',depositRef=prefix+'-deposit';
  const doc={id,client,total,date,depositRef,state:final?'Completed':'Pending',
    terms:{net_price_thb:total,deposit_due_thb:deposit,deposit_policy:'private_model_v1',deposit_below_minimum:false}};
  const credit={client,job:id,paid:0,bonus:0};
  const pending={key:sid,client,job:id,date,status:'pending',intent:'pending_confirmation',
    verification:'pending_review',transaction:null};
  const payments=[{...pending,ref:depositRef,stage:'deposit',amount:deposit}];
  if(final){
    Object.assign(payments[0],{status:'paid',intent:'paid',verification:'official_verified',transaction:'TEST-H-DEPOSIT'});
    payments.push({...pending,stage:'final',amount:total-deposit,ref:prefix+'-final'});
  }
  return {job:{session_id:sid},db:transport(sid,doc,credit,payments,[],client),
    data:{version:'two-owners-v1',payments}};
}
"""
save()
edit('qa-job-slip-trial')
s="import {trialOwner} from './qa-job-ledger.mjs';\n"+s
rep("const spec=specs[id],ref=id+'-'+spec.stage;","const who=trialOwner(env,subject);\n  insist(who?.id===id);\n  const spec=specs[id],ref=who.prefix+'-'+spec.stage;")
rep("!!subject&&subject===env.QA_LINE_SUBJECT&&data.version==='modeling-v2'","!!subject&&data.version==='two-owners-v1'")
rep("bill.client==='recQAModeling0001'","bill.client===who.client")
rep("return {row,view,key","return {account:who.account,row,view,key")
rep("if(!account?.subject||account.subject!==env.QA_LINE_SUBJECT||account.fixtureId!==env.PRIVATE_QA_VERIFIED_FIXTURE_CLIENT)","const who=trialOwner(env,account?.subject);\n  if(!who||who.id!==id||account.fixtureId!==who.fixture)")
rep("if(action==='confirm'&&!row)","if(action==='submit'&&row)return reply(409);\n  if(action==='confirm'&&!row)")
rep("if(!result){","if(!result){\n      if(action==='submit')return reply(409);")
save()
edit('qa-job-payments')
rep('fixtureForJob,reviewSet','fixtureForJob,reviewSet,trialOwner,trialLedger')
rep('if(simulated)env=await fixtureForJob(env,job,data);','''if(simulated)env=await fixtureForJob(env,job,data);
  return projectBalance(job,env,signal,simulated);
}

async function projectBalance(job,env,signal,simulated){''')
rep("!subject||subject!==env.QA_LINE_SUBJECT)return '';","!subject||!trialOwner(env,subject))return '';")
rep('    const owned=await ownedJobs(env,subject,signal);\n    if(!owned.length)',"""    const trial=await loadTrial(env,subject,signal);
    const panel=section(details(trial.view,1));
    if(subject!==env.QA_LINE_SUBJECT)return panel;
    const owned=await ownedJobs(env,subject,signal);
    if(!owned.length)""")
rep("return (await trialFor(env,subject,item,data))?.view??item;","return item;")
rep("const previous=section(items.map","const previous=panel+section(items.filter(item=>item?.review?.id!=='QA-C').map")
rep("if(!owned.length)return section('<p>ยังไม่มีเอกสารงานครับ</p>');","if(!owned.length)return panel;")
rep("return item;\n          } catch","return item.review?.id==='QA-A'?{...item,review:{...item.review,id:'ประวัติ A',due:0}}:item;\n          } catch")
s=s[:s.index('export function jobTrialResponse')]+"""async function loadTrial(env,subject,signal){
  const {job,db,data}=trialLedger(env,subject);
  const item=await projectBalance(job,db,signal,true);
  return trialFor(env,subject,item,data);
}

export function jobTrialResponse(request,env,account,page) {
  return jobTrialPage(request,env,account,async (id,subject)=>{
    const trial=await loadTrial(env,subject,AbortSignal.timeout(4500));
    check(trial.slip.job===id);
    return trial;
  },page);
}
"""
save()
edit('payment-evidence')
rep('const expected=id==="QA-A"?"QA-A-final":"QA-C-deposit";','''const expected=id==="QA-A"?"QA-H-A-final":"QA-M-C-deposit";
 const account=id==="QA-A"?"secondary":"primary";
 if(trial.account!==account)return false;''')
rep('account:"primary",refs:[expected]','account,refs:[expected]')
save()
