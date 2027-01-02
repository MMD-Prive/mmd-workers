// Presentation only. Keep the original session, access, points and booking providers.
export async function homeGrants(request, env, {verifiedHomeAccount,checkout}, world) {
  const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
  const fail=status=>Response.json({ok:false},{status,headers});
  const url=new URL(request.url);
  if(env.QA_ENABLED!=='true'||url.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||
     request.method!=='POST'||url.search||request.headers.get('Origin')!==url.origin||
     request.headers.get('X-Kenji-View')!=='home'||!/^application\/json(?:;|$)/i.test(request.headers.get('Content-Type')||'')||
     !['public','private'].includes(world))return fail(403);
  try{
    if(!request.body)return fail(400);
    const reader=request.body.getReader();
    let size=0;
    try{
      for(;;){
        const {done,value}=await reader.read();
        if(done)break;
        if(size+value.length>2)return fail(400);
        for(const byte of value)if(byte!==[123,125][size++])return fail(400);
      }
    }finally{reader.releaseLock()}
    if(size!==2)return fail(400);
    return await verifiedGrants(request,env,{verifiedHomeAccount,checkout},world);
  }catch{return fail(503)}
}

// Used internally after the normal Kenji QA chat session check as well as by Home.
export async function verifiedGrants(request,env,{verifiedHomeAccount,checkout},world){
  const headers={'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'};
  const fail=status=>Response.json({ok:false},{status,headers});
  const url=new URL(request.url);
  if(env.QA_ENABLED!=='true'||env.MY_MMD_QA_MEMBER_SESSION!=='true'||
     env.QA_LIFF_ID!=='2012247942-w3oDpgpB'||env.QA_LINE_CHANNEL_ID!=='2012247942'||
     url.origin!=='https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev'||
     request.headers.get('Origin')!==url.origin||request.method!=='POST'||
     !['private','public'].includes(world))return fail(403);
  try{
    const account=await verifiedHomeAccount(request,env);
    if(!account?.subject||!account.accountKey)return fail(403);
    // Read the same owner-indexed quote as MY STATUS. No creation, proof or confirmation.
    const response=await checkout(request,env,account,null,world==='public');
    if(!response.ok)return fail(503);
    const q=await response.json();
    if(!q.ok||!q.simulation||q.production_write!==false||!Array.isArray(q.plans))return fail(503);
    const rows=[];
    for(const tier of world==='public'?['mmd_member','elite']:['standard','premium']){
      const original=q.plans.find(p=>p.package_code===tier);
      const plan=original?.sample??original;
      const g=plan?.grant;
      if(!g?.count)continue;
      const [capability,label,price]={mmd_member:['public_member','MMD Member',690],
        elite:['public_member','Elite',4990],
        standard:['private_standard','Standard',1199],premium:['private_premium','Premium',2999]}[tier];
      if(tier==='elite'&&(plan.total_years!==2||plan.bonus_days!==0||plan.review_required!==false||
         plan.proof_pending!==true||original.sample||q.plans.filter(p=>p.package_code===tier).length!==1))return fail(503);
      if(plan.package_code!==tier||plan.amount_thb!==price||!plan.proof_pending||plan.review_required||
         !/^QA-[a-f0-9-]{36}$/.test(plan.ref)||g.count!==1||g.capability!==capability||
         !(Date.parse(g.start)<=Date.now()&&Date.now()<Date.parse(g.end)))return fail(503);
      rows.push({label,end:g.end,ref:plan.ref.slice(-5)});
    }
    const vip=world==='private' && rows.length ? await vipNotice(env,account.accountKey,Date.now()).catch(()=>null) : null;
    return Response.json({ok:true,world,rows,...(vip?{vip}:{})},{headers});
  }catch{return fail(503)}
}

// Inject only into the release-checked staging copy, before the existing Points adapter.
export function homeView(source){
  function once(anchor,replacement){
    if(source.split(anchor).length!==2)throw Error('Unsupported QA Home release');
    source=source.replace(anchor,()=>replacement);
  }
  once('async function boot() {',readHome.toString()+'\n  async function boot() {');
  once("rt.brand = m.brandAudience === 'sigil' ? 'sigil' : 'curated';",
    "rt.brand = m.brandAudience === 'sigil' ? 'sigil' : 'curated';\n      await readHome(rt,m);");
  once('const i = memberInfo();',`const i = memberInfo();
    if (rt.qaHome) {
      const cards=rt.qaHome.map(r=>{
        if(r.qaSummary)return '<div class="member-card qa-standard-status"><small>MY MMD · QA</small><h2>MY STATUS</h2><p>'+esc(r.qaSummary)+'</p></div>';
        if(r.verified)return '<div class="member-card"><small>SĪGIL · LINE QA</small><h2>'+esc(r.label)+'</h2><p>วันหมดอายุ '+esc(r.date)+'</p><p>สิทธิ์เข้าใช้บริการ · '+esc(r.access)+'</p></div><a class="secondary" href="/my-mmd/qa/profile">ดู Profile</a>';
        const art=typeof memberCardArt==='function'&&memberCardArt(r.label);
        const card=art?'<figure class="member-card-art"><img src="member-card/'+esc(art)+'.webp" alt="บัตรสมาชิก '+esc(r.label)+'"><figcaption><strong>'+esc(r.label)+'</strong><span>ใบ …'+esc(r.ref)+'</span></figcaption></figure>':'<div class="member-card"><small>'+ (sig()?'SĪGIL SYSTEM':'MMD PRIVÉ')+
        ' · QA</small><h2>'+esc(r.label)+'</h2><p>ใบ …'+esc(r.ref)+'</p></div>';return card+'<div class="quiet-meta"><span>'+(sig()?'ใช้ได้ถึง':'ใช้ได้ถึง · MY STATUS QA')+'</span><strong>'+
        esc(r.date)+'</strong></div>'}).join('');
      return head('YOUR MEMBERSHIP','สมาชิกของคุณ','สิทธิ์ที่ยืนยันแล้ว · QA')+
        (sig()&&rt.vipReminder?'<p class="quiet-meta" role="status" style="color:#ffe2a9;background:#211e19;padding:14px;display:block">QA · จำลองการแจ้งเตือน · '+esc(rt.vipReminder)+'</p>':'')+
        (cards||(rt.qaReadError?unavailable('สิทธิ์ QA'):'<p>ยังไม่มีสิทธิ์ที่ยืนยันแล้วในพื้นที่นี้</p>'))+((rt.qaHome[0]?.qaSummary || (rt.qaHome.length===1 && rt.qaHome[0]?.verified===true))?'<a class="secondary" href="/member/kenji?status=1#my-status">ดู MY STATUS กับ Kenji</a>':'<a class="secondary" href="/member/liff?intent=status&amp;view=overview&amp;world='+
        (sig()?'private':'public')+'">ดู MY STATUS</a>')+row('Points','ยอดแต้มและประวัติ','points','star')+
        row('Wallet','ยอดคงเหลือและรายการ','wallet','wallet')+row('Care Back และคูปอง','คำอวยพรและสิทธิ์พิเศษ','care','gift');
    }`);
  const override='if (strong && R.isIsolatedQa && i.level)';
  if(source.includes(override))once(override,'if (strong && !R.rt.qaHome && R.isIsolatedQa && i.level)');
  const prior='if (isIsolatedQa && m?.readStatus)';
  if(source.includes(prior))once(prior,'if (!rt.qaHome && isIsolatedQa && m?.readStatus)');
  once('if (strong) strong.textContent =',`if (strong && R.rt.qaHome) {
      strong.textContent=R.rt.qaHome.map(r=>r.label+(R.rt.brand==='curated'&&!r.qaSummary?' · ถึง ':' · ')+r.date+(r.verified?' · สิทธิ์เข้าใช้บริการ '+r.access:'')).join(' / ')||(R.rt.qaReadError?'ยังตรวจสิทธิ์ QA ไม่ได้':'ยังไม่มีสิทธิ์ที่ยืนยันแล้ว');
      strong.style.whiteSpace='normal';
      strong.style.overflowWrap='anywhere';
      if(small&&R.rt.brand==='curated'&&R.rt.qaHome.some(r=>!r.qaSummary))small.textContent='MY STATUS · QA';
      if(small&&p.balance!=null)small.textContent+=' · '+R.num(p.balance)+' pts';
    } else if (strong) strong.textContent =`);
  return source;
}

async function readHome(rt,m){
  rt.vipReminder='';
  let requested;
  try{
    requested=sessionStorage.getItem('kenji-qa-return-world')||history.state?.kenjiWorld;
    sessionStorage.removeItem('kenji-qa-return-world');
  }catch{}
  // Public can narrow the display. Never upgrade a public or restricted account.
  const world=requested==='public'||rt.brand==='curated'?'public':'private';
  if(world==='private'&&m.access!=='granted')return;
  if(world==='public')rt.brand='curated';
  const badge=globalThis.document?.getElementById('qa-receipt-badge');
  if(badge)badge.href='/member/kenji';
  let stage='NETWORK';
  try{
    if(world==='public'){
      const profile=await fetch('/member/kenji/profile',{headers:{'X-Kenji':'15','X-QA-View':'home'},
        credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(13500)});
      if(profile.status!==204){
        if(!profile.ok)throw Error();
        const p=await profile.json();
        if(p.source!=='isolated_qa_receipt'||p.qaOnly!==true||p.lane!=='curated'||p.tier!=='Standard'||
           p.state!=='active'||!p.date||!p.summary)throw Error();
        rt.qaHome=[{label:'Standard · สมาชิกปัจจุบัน',date:p.date,qaSummary:p.summary}];
        rt.qaReadError=null;
        if(badge)badge.textContent='QA · Standard · ถาม Kenji ↗';
        return;
      }
    }
    if(world==='private'){
      const res=await fetch('/member/api/liff/profile',{credentials:'same-origin',cache:'no-store',redirect:'error',signal:AbortSignal.timeout(13500)});
      if(!res.ok)throw Error();
      const {ok,data}=await res.json();
      if(!ok||!data?.qaOnly)throw Error();
      if(data.source==='verified_qa_membership'){
        const state={active:'Active',grace:'Grace',expired:'Expired'}[data.membership_status];
        if(!state||data.tier!=='Premium'||!data.expiresAt)throw Error();
        const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(data.expiresAt));
        const access=['granted','restricted'].includes(data.actual_access)?data.actual_access:'checking';
        rt.qaHome=[{label:data.tier+' '+state,date,verified:true,access}];
        rt.qaReadError=null;
        if(badge)badge.textContent='QA · สิทธิ์จากทะเบียน · ถาม Kenji ↗';
        return;
      }
      if(data.source!=='isolated_qa_receipt')throw Error();
    }
    const res=await fetch('/qa/kenji-membership/signup/home/'+world,{
      method:'POST',headers:{'X-Kenji-View':'home','Content-Type':'application/json'},body:'{}',credentials:'same-origin',
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok){stage='HTTP_'+res.status;throw Error()}
    stage='DATA';
    const data=await res.json();
    if(!data.ok||data.world!==world||!Array.isArray(data.rows))throw Error();
    rt.qaReadError=null;
    const dates=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'});
    rt.vipReminder=world==='private' && [7,30].includes(data.vip?.days) ?
      'VIP จะหมดอายุใน '+data.vip.days+' วัน ('+dates.format(new Date(data.vip.end))+') หากไม่ได้ใช้บริการ โบนัส 1,200 คะแนนจะหมดพร้อมสิทธิ์ VIP โดยคะแนนสะสมเดิมยังอยู่' : '';
    rt.qaHome=data.rows.map(r=>({...r,date:dates.format(new Date(r.end))}));
    try{history.replaceState({...history.state,kenjiWorld:world},'')}catch{}
  }catch{rt.qaHome=[];rt.qaReadError=stage}
}

export function confirmedStatusText(data,world,summary=''){
  if(!data?.ok||data.world!==world||!Array.isArray(data.rows))throw Error('QA status unavailable');
  const allowed=world==='public'?['MMD Member','Elite']:['Standard','Premium'];
  const dates=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'});
  const lines=data.rows.map(r=>{
    if(!allowed.includes(r.label)||!/^[a-f0-9]{5}$/.test(r.ref))throw Error('QA status mismatch');
    return r.label+' · ใบ …'+r.ref+' · ใช้ได้ถึง '+dates.format(new Date(r.end));
  });
  if(!lines.length)lines.push('ยังไม่มีสิทธิ์ที่ยืนยันแล้วในพื้นที่นี้ครับ');
  // The old BFF membership header is never a source of entitlement data.
  const details=summary.split(/\r?\n/).filter(line=>/^(Points ใช้ได้ |Wallet |คำขอและประวัติ)/.test(line));
  return [...lines,...details].join('\n');
}

function visibility(earnedPoints,bonus=0,full=false) {
  if (!Number.isSafeInteger(earnedPoints) || earnedPoints<0) return {visibility:null};
  const score=earnedPoints+bonus;
  if (!Number.isSafeInteger(score)) return {visibility:null};
  return {earnedPoints,bonus,score,visibility:full?'Full':score>=5000?'Priority Matching':
    score>=2500?'EMs Matching':score>=1200?'GWs Matching':score>=500?'Expanded':'Basic'};
}
function day(value) {
  return typeof value==='string' && /^\d{4}-\d\d-\d\d$/.test(value) &&
    Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0,10)===value;
}
function plusSixMonths(date) {
  const [y,m,d]=date.split('-').map(Number);
  const last=new Date(Date.UTC(y,m+6,0)).getUTCDate();
  return new Date(Date.UTC(y,m+5,Math.min(d,last))).toISOString().slice(0,10);
}
function specialTerm(tier,subject,grant,input,now) {
  const today=new Date(now+7*3600000).toISOString().slice(0,10);
  if (!day(grant.start) || grant.start>today || input?.lineUserId!==subject) return null;
  // Black Card follows the existing contract. Chamber admission is always a separate owner decision.
  if (tier==='SVIP') return {state:'owner_review',room:'The Chamber',visibility:null,expiresAt:null};
  let end=grant.expiresAt;
  if (tier==='VIP') {
    if (input.historyComplete!==true || !Array.isArray(input.services)) return null;
    const jobs=new Map();
    for (const row of input.services) {
      if (!row || row.lineUserId!==subject) return null;
      if (row.kind==='membership' || row.kind==='tip') continue;
      if (row.kind!=='service' || typeof row.completed!=='boolean' || typeof row.verified!=='boolean') return null;
      if (!row.completed || !row.verified) continue;
      if (!Number.isSafeInteger(row.netSatang)) return null;
      if (row.netSatang<=0) continue;
      if (!day(row.serviceDay) || typeof row.jobId!=='string' || !row.jobId.trim() ||
          (jobs.has(row.jobId) && jobs.get(row.jobId)!==row.serviceDay)) return null;
      jobs.set(row.jobId,row.serviceDay);
    }
    end=plusSixMonths(grant.start);
    for (const date of [...jobs.values()].sort()) {
      if (date>today || date>end) break;
      if (date>=grant.start) end=plusSixMonths(date);
    }
  }
  if (!day(end) || end<grant.start) return null;
  const active=today<=end;
  const remaining=(Date.parse(end)-Date.parse(today))/86400000;
  const reminder=tier==='VIP' && [30,7].includes(remaining) ? remaining : null;
  return {state:active?'active':'expired',expiresAt:end,earlyPreview:active?['EMs','GWs']:[],
    room:active && tier==='BLACKCARD'?'The Black Room':null,reminderDays:reminder,
    ...visibility(input.earnedPoints,active && tier==='VIP'?1200:0,active && tier==='BLACKCARD')};
}
async function vipNotice(env,key,now,write=false) {
  if (env.QA_ENABLED!=='true'||env.MY_MMD_QA_MEMBER_SESSION!=='true'||
      env.QA_LIFF_ID!=='2012247942-w3oDpgpB'||!/^([a-f0-9]{64})$/.test(key)) return null;
  const store=env.QA_STORAGE;
  const root='kenji-cta/home/v1/'+key+'/';
  const obj=await store.get(root+'vip.json');
  if (!obj || !obj.etag || obj.size>65536) return null;
  const v=await obj.json();
  const today=new Date(now+25200000).toISOString().slice(0,10);
  if (v.environment!=='isolated-qa'||v.synthetic!==true||v.accountKey!==key||
      v.completeThrough!==today||v.grant?.tier!=='VIP'||v.grant.verified!==true||
      v.grant.accountKey!==key||v.grant.active!==true) return null;
  const t=specialTerm('VIP',key,v.grant,v.matching,now);
  if (!t?.reminderDays) return null;
  const id=root+'notifications/vip/'+t.expiresAt+'-'+t.reminderDays+'.json';
  const notice={day:today,end:t.expiresAt,days:t.reminderDays};
  if (write) {
    await store.put(id,JSON.stringify(notice),{onlyIf:new Headers({'If-None-Match':'*'})});
  }
  const saved=await store.get(id);
  if (!saved || JSON.stringify(await saved.json())!==JSON.stringify(notice)) return null;
  return notice;
}
export async function syncVipNotices(env,keys,now) {
  if (env.QA_ENABLED!=='true'||env.PRIVATE_HANDOFF_QA!=='true'||keys.length!==2||
      keys[0]===keys[1]) return;
  await Promise.all(keys.map(key=>vipNotice(env,key,now,true)));
}
