// Build only against the isolated 3898 Owner fixture. Supply #3962's original
// payment-transfer-split.js from 40623405f2efb95b098d82ad49051b218302d149.
import {createHash} from 'node:crypto';
const hash=s=>createHash('sha256').update(s).digest('hex');
export const base='f3f7406e-42b7-466a-8214-c9ab2715a254';
export function compose(version,admin,candidate){
  if(version!==base||hash(admin)!=='3f93540007044d7f9f1e1e89b87f494c7eed83ab164895da92ef1269e3506c13')throw Error('admin base drift');
  const id=createHash('sha1').update('blob '+Buffer.byteLength(candidate)+'\0'+candidate).digest('hex');
  if(id!=='401b3b233b95e68ebd73d568d01ae28d91fb58c8')throw Error('split candidate drift');
  const begin=admin.indexOf('// ../admin-worker/src/payment-transfer-split.js');
  const end=admin.indexOf('// ../admin-worker/src/membership-review-term.js',begin);
  const gate='  if(path==="/internal/admin/payments/qa3912/premium90-applied"){';
  if(begin<0||end-begin!==6239||admin.split(gate).length!==2||admin.indexOf(gate)<admin.indexOf('const auth = await env.OWNER_CHECK.fetch'))throw Error('fixture anchor drift');
  // Reuse the deployed bindingNote. Scope the source to avoid bundle name collisions.
  const body=candidate.slice(candidate.indexOf('\n')+1).replaceAll('export function ','function ').replace('export async function ','async function ');
  const split='init_deny();\nconst {splitTransfer}=(()=>{\n'+body+'\nreturn {splitTransfer};})();\n';
  const route=`  if(path==="/internal/admin/payments"&&url.searchParams.has("qa3892")){
    if(r.method!=="GET"||url.search!=="?qa3892=split")return new Response(null,{status:400});
    try{
      const result=await (${verifySplit.toString()})(splitTransfer);
      return Response.json(result,{headers:{"Cache-Control":"private, no-store"}});
    }catch{return Response.json({ok:false},{status:422,headers:{"Cache-Control":"no-store"}})}
  }\n`;
  return (admin.slice(0,begin)+split+admin.slice(end)).replace(gate,()=>route+gate);
}

// No env, tokens, input from callers, persistent storage, payment approvals or sends.
export async function verifySplit(splitTransfer){
  const requireQA=pass=>{if(!pass)throw Error('split fixture mismatch')};
  const proof={id:'recProof',fields:{proof_id:'qa3892',status:'pending',channel:'web',amount_thb:3000,
    Client:['recClient'],payment:['recJob'],payment_ref:'pay_job',
    note:'schema=mmd_web_payment_proof_v1;r2_key=payment-proofs/test.png;evidence_sha256='+'b'.repeat(64)+';free_text=ignored'}};
  const bills=[{id:'recMembership',fields:{session_id:'login_session',payment_stage:'membership',Amount:1199,
    'Payment Status':'Pending','Payment Reference':'pay_member'}}];
  const proofs=[proof],audit=[];
  const tables={clients:[{id:'recClient',fields:{line_user_id:'U1'}}],payments:bills,
    logins:[{id:'recLogin',fields:{line_user_id:'U1',payment_intent_session_id:'login_session'}}]};
  const deps={loadProof:async()=>proof,reviewable:()=>true,receiptStarted:async()=>false,
    proofsTable:'proofs',paymentsTable:'payments',clientsTable:'clients',liffTable:'logins',
    list:async t=>t==='proofs'?proofs.slice(1):tables[t],audit:async x=>audit.push(x),
    create:async fields=>proofs.push({id:'recPart',fields}),patch:async(_,fields)=>Object.assign(proof.fields,fields)};
  const body={proof_id:'qa3892',transfer_total_thb:4199,membership_thb:1199,job_thb:3000,evidence_checked:true,
    idempotency_key:'qa3892-split',admin_reason:'Synthetic combined transfer'};
  const run=()=>splitTransfer(body,{role:'owner',id:'synthetic-owner'},deps);
  bills.push({...bills[0],id:'recOther'});
  const initial=JSON.stringify(proofs);
  let rejected=false;
  try{await run()}catch(e){rejected=e.message==='transfer_split_membership_ambiguous'}
  requireQA(rejected&&JSON.stringify(proofs)===initial&&!audit.length);
  bills.pop();
  const result=await run(),again=await run();
  requireQA(result.ok&&!result.approval_performed&&!result.money_truth_changed&&again.idempotent&&proofs.length===2&&audit.length===1);
  const [job,child]=proofs.map(p=>p.fields);
  requireQA(job.amount_thb===3000&&job.payment[0]==='recJob'&&job.payment_ref==='pay_job'&&child.amount_thb===1199&&
    child.payment[0]==='recMembership'&&child.payment_ref==='pay_member'&&child['MMD — LIFF Renewal Sessions'][0]==='recLogin');
  for(const record of [job,child]){
    const n=JSON.parse(record.note);
    requireQA(n.r2_key==='payment-proofs/test.png'&&n.evidence_sha256==='b'.repeat(64)&&!Object.hasOwn(n,'free_text'));
  }
  return {ok:true,fixture_only:true,job:job.amount_thb,membership:child.amount_thb,parts:proofs.length,
    ambiguous_rejected:rejected,replay:again.idempotent,audit_count:audit.length,approval_performed:result.approval_performed};
}
