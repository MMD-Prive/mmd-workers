// Offline patch for the isolated QA export only. The member registry determines
// the Premium term. The matching QA receipt authorizes activity reads only.
import { createHash } from 'node:crypto';

const digest = source => createHash('sha256').update(source).digest('hex');
// [reviewed input, staging readback] for the three touched modules only.
const hashes = {
  "kenji-lv15.mjs": [
    "0fb1098380ae1045638d39a687faeca908dfabef75303165b120186e832bc09a",
    "99c63cdc3eab0c41f48bb7500576afe9bab4ef0e310c7503cc6b4ad4f0115099"
  ],
  "hardlock-home.mjs": [
    "29c492ea5d2815db808967e94a90c28f581f1bef24e4918c43bd6fa9a04edb07",
    "cccb795eb3fa5ba0fb148d4bc918f8d0b2be0e2f18ad56947ac7938234a5ca16"
  ],
  "kenji-page.mjs": [
    "4453ddd86b8214cfc692e2ea3b0686f591971b9d3f06d7fb98c57e05796c8d17",
    "61bc069d406a89793c492ee8a35e080c5f1218b0ef8c6b28b16a05fbbf408b00"
  ]
};

export function composeOwnerParity(modules) {
  const names = Object.keys(hashes);
  for (const name of names) {
    if (typeof modules[name] !== 'string') throw Error('Missing QA module ' + name);
  }
  if (names.every(name => digest(modules[name]) === hashes[name][1])) return {};
  for (const name of names) {
    if (digest(modules[name]) !== hashes[name][0]) throw Error('Unreviewed QA input ' + name);
  }
  const out = transform(modules);
  for (const name of names) {
    if (digest(out[name]) !== hashes[name][1]) throw Error('Unexpected QA output ' + name);
  }
  return out;
}

function once(src, a, b) {
  if (src.split(a).length !== 2) throw Error('QA source changed: ' + a.slice(0,36));
  return src.replace(a, () => b);
}

// Also exercised against reduced fixtures without shipping the staging bundle.
export function transform(modules) {
  let worker = modules['kenji-lv15.mjs'];
  let skin = modules['hardlock-home.mjs'];
  let page = JSON.parse(modules['kenji-page.mjs'].slice('export default '.length).trim().replace(/;$/, ''));
  skin = once(skin, 'base,fromKenji=false){', 'base,fromKenji=false,expectedOwner=null){');
  skin = once(skin, "     if (!access.subject) return fail(401);", `     if (!access.subject) return fail(401);
     if (expectedOwner && (!fromKenji || !expectedOwner.accountKey ||
         access.accountKey!==expectedOwner.accountKey || access.subject!==expectedOwner.subject ||
         Boolean(access.standard)!==Boolean(expectedOwner.standard))) return fail(403);`);
  skin = once(skin, "if (fromKenji === true) historyPolicy", "if (fromKenji === true && !expectedOwner) historyPolicy");
  skin = once(skin, "     if (fromKenji === true) {\n       mark('activity');", `     if (fromKenji === true && expectedOwner) {
       mark('activity');
       const [p,w] = await Promise.all(['points','wallet'].map(key =>
         activity(env,access,key,request,activityDeadline)));
       data.activity = {
         points:p?.resolution==='resolved' && !p.reviewRequired ? p.summary : null,
         walletThb:w?.state==='resolved' && w.verificationState==='verified_only' &&
           w.balance?.currency==='THB' ? w.balance.available : null
       };
     } else if (fromKenji === true) {
       mark('activity');`);

  worker = once(worker, 'async function standardView(r,e,a){','async function statusView(r,e,a,premium=null){');
  worker = once(worker, 'a.subject!==e.QA_LINE_SUBJECT||await subjectDigest(a.subject)!==e.QA_MODELING_SUBJECT_SHA256)',
    '(premium ? a.subject!==a.premiumSubject : (a.subject!==e.QA_LINE_SUBJECT||await subjectDigest(a.subject)!==e.QA_MODELING_SUBJECT_SHA256)))');
  worker = once(worker,'}),e,undefined,undefined,true);','}),e,undefined,undefined,true,a);');
  worker = once(worker, ' const {source,qaOnly,member,activity}=await response.json();', ` const {source:proofSource,qaOnly,member:receipt,activity}=await response.json();
 if(qaOnly!==true||proofSource!=='isolated_qa_receipt'||receipt?.tier!==(premium?'Premium':'Standard'))return {error:503};
 const member=premium??receipt;
 const source=premium?'verified_qa_membership':proofSource;`);
  worker = once(worker,"if(qaOnly!==true||source!=='isolated_qa_receipt'||member?.tier!=='Standard'||member.state!=='active'||",
    "if(member.state!=='active'||");
  worker = once(worker,"return {lane:'curated',source,qaOnly:true","return {lane:premium?'private':'curated',source,qaOnly:true");
  worker = once(worker,"summary:'QA · Standard · สมาชิกปัจจุบัน","summary:'QA · '+member.tier+' · สมาชิกปัจจุบัน");
  worker = once(worker,'if(curated)return standardView(r,e,a);','if(curated)return statusView(r,e,a);');
  worker = once(worker,"async function profile(r,e){","async function profile(r,e,deferPremium){");
  worker = once(worker," const p=await profile(r,e);"," let readPremium;\n  let p=await profile(r,e,chat?fn=>{readPremium=fn}:null);");
  worker = once(worker," return {lane:'private',tier:m.tier,source:'verified_qa_membership',expiry:d};",
    ` const read=()=>statusView(r,e,a,{tier:m.tier,state:m.state,expiresAt:d});
 if(!deferPremium)return read();
 deferPremium(read);
 return {lane:'private',tier:m.tier,source:'verified_qa_membership',expiry:d};`);
  worker = once(worker,"if(o.topic==='status'&&p.source==='isolated_qa_receipt')return reply(200,{...p,answer:p.summary});",
    `if(o.topic==='status'){
    if(readPremium)p=await readPremium();
    if(p.error)return reply(p.error);
    return p.qaOnly===true&&p.summary?reply(200,{...p,answer:p.summary}):reply(503);
  }`);
  page = once(page,"{tier:'SĪGIL Private · Premium',expiry:p.expiry}",
    "{tier:'SĪGIL Private · Premium',expiry:p.date||p.expiry,points:p.points?.confirmedBalance,qaStatus:true}");
  return {'kenji-lv15.mjs':worker,'hardlock-home.mjs':skin,
    'kenji-page.mjs':'export default '+JSON.stringify(page)+';\n'};
}
