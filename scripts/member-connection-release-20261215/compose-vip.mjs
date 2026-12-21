// Build against the exact Home and member API exports. No deploy, storage or outbound messaging.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
const hash=s=>createHash('sha256').update(s).digest('hex');
const qa=readFileSync(new URL('../../isolated-qa-staging-worker/qa/kenji-membership/compose-renewal-home.mjs',import.meta.url),'utf8');
if(hash(qa)!=='96d4b8efddd2d7878b1537f18ae8528f5ca2bc36144c2a431ed55cdc976d897f')throw Error('Review VIP policy changes');
const rules=qa.slice(qa.indexOf('function visibility('),qa.indexOf('// QA only. The trusted fixture'));
if(!rules.includes('function specialTerm(')||/QA_STORAGE|vipNotice|synthetic/.test(rules))throw Error('Unexpected VIP policy');
export function productionReader(){
  return rules+'\nexport '+readVipTerm.toString()+'\n';
}

// Read only. Do not infer membership or privileges from a name, purchase, score or legacy label.
async function readVipTerm(env,session,base,points,now=Date.now()){
  if(base.level!=='vip'||base.levelVerified!==true||base.status!=='active')return null;
  const pending={state:'review',expiresAt:null,reminderDays:null};
  const uid=session?.lineUserId,id=session?.memberId;
  if(!session?.memberExists||session.readGraceOnly||!/^U[a-f0-9]{32}$/i.test(uid)||
      !/^[a-zA-Z0-9_-]{1,100}$/.test(id||'')||env.AIRTABLE_BASE_ID!=='appsV1ILPRfIjkaYg'||
      !env.AIRTABLE_API_KEY||!Number.isSafeInteger(points)||points<0)return pending;
  const signal=AbortSignal.timeout(4500);
  const one=(links,target)=>Array.isArray(links)&&links.length===1&&links[0]===target;
  const single=rows=>{if(rows.length!==1)throw Error('ambiguous');return rows[0]};
  const validId=value=>typeof value==='string'&&/^[a-zA-Z0-9_-]{1,100}$/.test(value);
  const bangkok=iso=>{
    if(day(iso))return iso;
    if(typeof iso!=='string'||!day(iso.slice(0,10))||!/T.*(Z|[+-]\d\d:\d\d)$/.test(iso))throw Error('missing date');
    return new Date(Date.parse(iso)+25200000).toISOString().slice(0,10);
  };
  const read=async(table,formula,fields)=>{
    const u=new URL('https://api.airtable.com/v0/'+env.AIRTABLE_BASE_ID+'/'+table);
    u.searchParams.set('filterByFormula',formula);
    for(const f of fields)u.searchParams.append('fields[]',f);
    const req=new Request(u,{signal,redirect:'error',headers:{authorization:'Bearer '+env.AIRTABLE_API_KEY}});
    const res=await (env.AIRTABLE_HTTP?.fetch?env.AIRTABLE_HTTP.fetch(req):fetch(req));
    if(!res.ok)throw Error('unavailable');
    const result=await res.json();
    if(result.offset||!Array.isArray(result.records))throw Error('incomplete');
    return result.records;
  };
  try{
    const [members,clients,terms]=await Promise.all([
      read('tblgWc5VRon5o8Mhk','{member_id}="'+id+'"',['member_id','Membership Tier','Verification Status','Membership Status','Clients']),
      read('tblVv58TCbwh5j1fS','{line_user_id}="'+uid+'"',['line_user_id','Sessions']),
      read('tblNImdF9PKAxhXGi','{line_user_id}="'+uid+'"',['line_user_id','member','client','member_id','capability','entitlement_level','package_code','start_at','access_status','member_lifecycle_status','source'])
    ]);
    const m=single(members),c=single(clients),f=m.fields;
    if(!validId(m.id)||!validId(c.id)||f.member_id!==id||f['Membership Tier']!=='VIP'||
       f['Verification Status']!=='Verified'||!['Active','active'].includes(f['Membership Status'])||
       !one(f.Clients,c.id)||c.fields.line_user_id!==uid)return pending;
    const t=single(terms.filter(({fields:x})=>x.access_status==='active'&&
      [x.capability,x.entitlement_level,x.package_code].some(v=>/^(s?vip|black_?card)$/i.test(v)))).fields;
    if(t.line_user_id!==uid||!one(t.member,m.id)||!one(t.client,c.id)||(t.member_id&&t.member_id!==id)||
       t.capability!=='vip'||t.entitlement_level!=='vip'||(t.package_code&&t.package_code!=='vip')||
       t.source!=='manual'||t.member_lifecycle_status!=='active')return pending;
    const start=bangkok(t.start_at);
    const links=c.fields.Sessions??[];
    if(!Array.isArray(links)||links.length>100||!links.every(validId)||new Set(links).size!==links.length)return pending;
    const rows=links.length?await read('tblC98mKWbzmPuNzX','OR('+links.map(k=>'RECORD_ID()="'+k+'"').join(',')+')',
      ['session_id','Client','member_id','Session Status','job_date','Session Date','import_review_status']):[];
    if(rows.length!==links.length||new Set(rows.map(x=>x.id)).size!==links.length)return pending;
    const jobs=new Map();
    const today=new Date(now+25200000).toISOString().slice(0,10);
    for(const {id:rid,fields:j} of rows){
      if(!links.includes(rid)||!one(j.Client,c.id)||(j.member_id&&j.member_id!==id))return pending;
      if(['Pending','Cancelled','Incomplete','Confirmed'].includes(j['Session Status']))continue;
      if(j['Session Status']!=='Completed')return pending;
      const date=bangkok(j.job_date||j['Session Date']);
      if(date<start)continue;
      if(date>today||!validId(j.session_id)||jobs.has(j.session_id)||
         (j.import_review_status&&!['approved','verified','materialized'].includes(j.import_review_status)))return pending;
      jobs.set(j.session_id,date);
    }
    const payments=jobs.size?await read('tblWGGJJOx5eBvBZJ','OR('+[...jobs.keys()].map(k=>'{session_id}="'+k+'"').join(',')+')',
      ['session_id','Client','Member','payment_stage','Payment Status','Verification Status','Amount','Payment Reference','needs_billing_review']):[];
    const seen=new Set(),paid=new Map();
    for(const {fields:p} of payments){
      if(!jobs.has(p.session_id)||!one(p.Client,c.id)||(p.Member&&!one(p.Member,m.id)))return pending;
      if(['tips','membership'].includes(p.payment_stage)||p['Payment Status']==='Failed')continue;
      const ref=p['Payment Reference']?.trim();
      if(!ref||seen.has(ref)||p.needs_billing_review||p['Verification Status']!=='verified'||
         !['full','final','deposit','extension'].includes(p.payment_stage)||
         !Number.isFinite(p.Amount)||p.Amount<=0)return pending;
      seen.add(ref);
      if(['Paid','Full Payment'].includes(p['Payment Status'])&&['full','final'].includes(p.payment_stage)){
        if(paid.has(p.session_id))return pending;
        paid.set(p.session_id,Math.round(p.Amount*100));
      }else if(p.payment_stage!=='deposit'||!['Paid','Deposit','Partial Payment'].includes(p['Payment Status']))return pending;
    }
    if(paid.size!==jobs.size)return pending;
    const services=[...jobs].map(([jobId,serviceDay])=>({jobId,serviceDay,lineUserId:uid,
      completed:true,verified:true,kind:'service',netSatang:paid.get(jobId)}));
    const term=specialTerm('VIP',uid,{start},{lineUserId:uid,earnedPoints:points,services,historyComplete:true},now);
    if(!term||!term.visibility)return pending;
    return {state:term.state,expiresAt:term.expiresAt,reminderDays:term.reminderDays,
      matchingBonus:term.bonus,matchingScore:term.score,visibility:term.visibility};
  }catch{return pending}
}

export function vipHome(){
  const node=document.getElementById('vip-term');
  if(!node)return;
  fetch('/api/member/app/membership',{credentials:'same-origin',redirect:'error',cache:'no-store',headers:{accept:'application/json'}})
    .then(r=>r.ok?r.json():null).then(data=>{
      const m=data?.data||data;
      if(m?.level!=='vip'||!m.levelVerified||!m.vipTerm)return;
      const t=m.vipTerm;
      if(t.state==='review')node.textContent='VIP · รอตรวจสอบวันหมดอายุและคะแนน';
      else if(t.state==='expired')node.textContent='สิทธิ์ VIP สิ้นสุดแล้ว คะแนนสะสมเดิมยังอยู่ตามอายุคะแนน';
      else if(t.state==='active'&&t.matchingBonus===1200&&Number.isSafeInteger(t.matchingScore)){
        const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(t.expiresAt));
        node.textContent=[7,30].includes(t.reminderDays)?
          'VIP จะหมดอายุใน '+t.reminderDays+' วัน ('+date+') หากไม่ได้ใช้บริการ โบนัส 1,200 คะแนนจะหมดพร้อมสิทธิ์ VIP คะแนนสะสมเดิมยังอยู่ตามอายุคะแนน':
          'VIP ถึง '+date+' · คะแนนจับคู่ '+t.matchingScore.toLocaleString('en-US')+' รวมโบนัส 1,200 คะแนน';
      }
      if(node.textContent)node.hidden=false;
    }).catch(()=>{});
}

export function compose(api,home){
  if(hash(api)!=='745efd0780a1a5193be2454c6d81d50d1d0a6b22f033e1f0b7cfbd24b1604efb'||
     hash(home)!=='63ed1b45fc7ac3cdd1dbbc190d732748f7b1027251ea4ef778ffd5cb0d60954f')throw Error('Production changed');
  function edit(s,a,b,count=1){
    if(s.split(a).length!==count+1)throw Error('Unexpected anchor: '+a);
    return s.replaceAll(a,()=>b);
  }
  const hook='const identityRecoveryState = await readIdentityRecoveryState(env, sessionSnapshot);';
  api=edit(api,hook,hook+
    '\n  if (baseMembership.level==="vip" && baseMembership.levelVerified && baseMembership.status==="active") {\n'+
    '    const summary=pointsSummaryFromDashboard(asObject(result.payload.data));\n'+
    '    baseMembership.vipTerm=identityRecoveryState!=="linked" ? {state:"review",expiresAt:null,reminderDays:null} : await readVipTerm(env,sessionSnapshot,baseMembership,summary.confirmedBalance);\n'+
    '  }',2);
  api=edit(api,'const fixedExpiry = fixedTierExpiry(membership);',
    'const fixedExpiry = membership.level==="vip" ? null : fixedTierExpiry(membership);\n'+
    '  if(membership.vipTerm){\n'+
    '    expiry=membership.vipTerm.expiresAt;\n'+
    '    lifecycle=membership.vipTerm.state==="review"?"checking":membership.vipTerm.state;\n'+
    '    membership.status=lifecycle;\n'+
    '    if(lifecycle!=="active")membership.access="restricted";\n'+
    '  }');
  api+="\n"+productionReader();
  home=edit(home,"function onHome(){","function onHome(){\n  ("+vipHome.toString()+")();");
  home=edit(home,"html=wire(html,priv)","if(priv && url.pathname===home)html=html.replace('%%POINTS%%',"+
    "'%%POINTS%%<span id=\"vip-term\" hidden role=\"status\" style=\"white-space:normal;color:#ffe2a9;background:#211e19;line-height:1.65\"></span>');\n        html=wire(html,priv)");
  return {api,home};
}
