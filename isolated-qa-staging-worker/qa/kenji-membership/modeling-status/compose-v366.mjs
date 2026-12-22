// Offline only. Apply to the reviewed isolated QA export after the v357 changes.
// Never write the export, account records or credentials to the repository.
import { createHash } from 'node:crypto';

const hashes = {
  "staging-access.mjs": [
    "ca48fd973112aca01f41ef5614818c78d81c21ad1f78c4a6f05f893cea46ed2c",
    "03d508de90f1acbae9319953c817f6d8c79255d40c9575a35a6237dfb017e083"
  ],
  "qa-member-activity.mjs": [
    "f65a6961a116c2c1fc28fc000bd82d2e624d5a38aa6b9d6dc21791dc86a8c2e0",
    "52effa491c7d4e0ab3b84ad7caaf168bcd5dc78e6d08ec58e6c84a69eb5b8125"
  ],
  "kenji-lv15.mjs": [
    "99c63cdc3eab0c41f48bb7500576afe9bab4ef0e310c7503cc6b4ad4f0115099",
    "8d791a97a0a933d1c59b8bf50e2d329897ebdd131b79daba18690a6d03ac8df3"
  ]
};
const digest = source => createHash('sha256').update(source).digest('hex');

export const checkpoint = String.raw`async function reconciledPoints(env,access,request,signal) {
  let phase='identity';
  try {
  const client=qaCustomerLinks(env).find(([subject])=>subject===access.subject)?.[1];
  valid(client===(access.standard?'qa-private-line-fixture':'qa-private-line-second-fixture'));
  phase='receipt';
  valid(access.accountKey && access.qaPayment?.accountKey===access.accountKey &&
    access.qaPayment.stage==='membership' && /^rec[A-Za-z0-9]{14}$/.test(access.qaDirectoryRecord));
  phase='read';
  if(env.AIRTABLE_BASE_ID && env.AIRTABLE_BASE_ID!=='appTHAbI1W34FPxUg')throw Error('QA_LINK');
  const fieldIds={"tblxfag3R3ZXbLaco":{"qa_client":"fldK5m0nZ03RNVlXw","qa_member_record":"fldszqfewYesxVuDQ","tier":"fldo4jgZPEeaz2WJx","environment":"fldAbvwB4RywHh9pM"},"tblC12ahgnwC0nmhv":{"idempotency_key":"fldeEczcfa8dVgCXn","qa_client":"fld3F47Wo0h2oSrUs","qa_member_record":"fldJz0XmESF8ZDvfd","environment":"fldgOuyU22IF7mJLI","source":"fldjui2dJjnCXV9WU","transaction_status":"fldF2SYKl7wvWruNm","points":"fld2Oug88Ahcs1Th1","pending_points":"fldWWyvkMvYcIHadB","expired_points":"fldUe19TeQPb5BhyY","remainder_after_thb":"fldoVjU6l8KATIcRh"}};
  const read=async(table,columns)=>{
    const url=new URL('https://api.airtable.com/v0/appTHAbI1W34FPxUg/'+table);
    url.searchParams.set('filterByFormula',"{qa_client}='"+client+"'");
    url.searchParams.set('maxRecords','2');url.searchParams.set('returnFieldsByFieldId','true');
    for(const field of ['qa_client','qa_member_record','environment',...columns])url.searchParams.append('fields[]',fieldIds[table][field]);
    const response=await fetch(url,{method:'GET',signal,redirect:'manual',headers:{Authorization:'Bearer '+env.AIRTABLE_API_KEY}}).catch(()=>{throw Error(columns.length===1?'QA_CLIENT_FETCH':'QA_LEDGER_FETCH')});
    if(!response.ok)console.info('QA_CHECKPOINT_HTTP',{kind:columns.length===1?'client':'ledger',code:response.status});
    if(!response.ok)throw Error('QA_HTTP_'+response.status);
    const {records,offset}=await response.json().catch(()=>{throw Error('QA_FORMAT')});
    if(offset || !Array.isArray(records) || records.length!==1)throw Error('QA_ROWS');
    const fields=records[0].fields;
    const row=Object.fromEntries(Object.entries(fieldIds[table]).map(([name,id])=>{
      if(Object.hasOwn(fields,id)&&Object.hasOwn(fields,name))valid(fields[id]===fields[name]);
      return [name,Object.hasOwn(fields,id)?fields[id]:fields[name]];
    }));
    if(row.environment!=='staging'||row.qa_client!==client||row.qa_member_record!==access.qaDirectoryRecord)throw Error('QA_LINK');
    return row;
  };
  const [value,c,p]=await Promise.all([points(env,access,request,signal).catch(()=>{throw Error('QA_JOURNAL')}),read('tblxfag3R3ZXbLaco',['tier']),read('tblC12ahgnwC0nmhv',['points','pending_points','expired_points','remainder_after_thb','transaction_status','source','idempotency_key'])]);
  phase='tier';
  valid(c.tier===(access.standard?'Standard':'Premium') && p.transaction_status==='checkpoint' &&
    p.source==='qa_journal_v359' && p.idempotency_key==='qa-opening-v1:'+client);
  phase='summary';
  const s=value.summary;
  if(!(s && Number.isFinite(s.carryThb) && s.carryThb>=0 && s.carryThb<100 &&
    s.confirmedBalance===p.points && s.pendingBalance===p.pending_points &&
    s.expiredBalance===p.expired_points && s.carryThb===p.remainder_after_thb))throw Error('QA_SUMS');
  console.info('QA_CHECKPOINT_V4',{phase:'matched',tier:c.tier});
  return value;
  } catch(e) {
    console.info('QA_CHECKPOINT_V4',{phase,reason:/^QA_(HTTP_[0-9]{3}|ROWS|LINK|SUMS|CLIENT_FETCH|LEDGER_FETCH|JOURNAL|FORMAT)$/.test(e?.message)?e.message:'validation'});
    throw e;
  }
}

`;

const changes = {
  "staging-access.mjs": [
    [
      "privateMember:true,standard:true,",
      "privateMember:true,standard:true,qaDirectoryRecord:records.find(r=>r.fields?.[\"QA Client\"]===client).id,"
    ],
    [
      "privateMember:Home === 'Private',subject:",
      "privateMember:Home === 'Private',qaDirectoryRecord:records[0].id,subject:"
    ]
  ],
  "qa-member-activity.mjs": [
    [
      "const reader = {points,wallet,history}[section];",
      "const reader = {points:reconciledPoints,wallet,history}[section];"
    ],
    [
      "export async function activity(",
      checkpoint + 'export async function activity('
    ],
    [
      "section==='wallet' ? 3450",
      "section!=='history' ? 3450"
    ],
    [
      "if (section==='wallet') console.info",
      "if(section==='points')console.info('QA_POINTS_WITHHELD',{reason});\n    if (section==='wallet') console.info"
    ],
    [
      "} catch { return withheld('read_or_validation'); }",
      "} catch(e) { return section==='points'?{...unavailable(),reason:/^QA_(HTTP_[0-9]{3}|ROWS|LINK|SUMS)$/.test(e.message)?e.message:'QA_CHECK'}:withheld('read_or_validation'); }"
    ],
    [
      "return {points:p.summary??null,walletThb:",
      "return {qaCheck:p.reason||'QA_TIME',points:p.summary??null,walletThb:"
    ]
  ],
  "kenji-lv15.mjs": [
    [
      "+' · Points '+score+",
      "+' · Points '+score+(!points&&/^QA_[A-Z0-9_]+$/.test(activity?.qaCheck)?' ('+activity.qaCheck+')':'')+"
    ]
  ]
};

export function compose(modules) {
  const result = {};
  for (const [name, [before, after]] of Object.entries(hashes)) {
    let source = modules[name];
    if (typeof source !== 'string') throw Error('Missing QA module ' + name);
    const hash = digest(source);
    if (hash === after) continue;
    if (hash !== before) throw Error('Unexpected QA source ' + name);
    for (const [from, to] of changes[name]) {
      if (source.split(from).length !== 2) throw Error('Unexpected QA anchor ' + name);
      source = source.replace(from, () => to);
    }
    if (digest(source) !== after) throw Error('Unexpected QA output ' + name);
    result[name] = source;
  }
  return result;
}
