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
    return Response.json({ok:true,world,rows},{headers});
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
        const art=typeof memberCardArt==='function'&&memberCardArt(r.label);
        const card=art?'<figure class="member-card-art"><img src="member-card/'+esc(art)+'.webp" alt="บัตรสมาชิก '+esc(r.label)+'"><figcaption><strong>'+esc(r.label)+'</strong><span>ใบ …'+esc(r.ref)+'</span></figcaption></figure>':'<div class="member-card"><small>'+ (sig()?'SĪGIL SYSTEM':'MMD PRIVÉ')+
        ' · QA</small><h2>'+esc(r.label)+'</h2><p>ใบ …'+esc(r.ref)+'</p></div>';return card+'<div class="quiet-meta"><span>ใช้ได้ถึง</span><strong>'+
        esc(r.date)+'</strong></div>'}).join('');
      return head('YOUR MEMBERSHIP','สมาชิกของคุณ','สิทธิ์ที่ยืนยันแล้ว · QA')+
        (cards||(rt.qaReadError?unavailable('สิทธิ์ QA'):'<p>ยังไม่มีสิทธิ์ที่ยืนยันแล้วในพื้นที่นี้</p>'))+'<a class="secondary" href="/member/liff?intent=status&amp;view=overview&amp;world='+
        (sig()?'private':'public')+'">ดู MY STATUS</a>'+row('Points','ยอดแต้มและประวัติ','points','star')+
        row('Wallet','ยอดคงเหลือและรายการ','wallet','wallet')+row('Care Back และคูปอง','คำอวยพรและสิทธิ์พิเศษ','care','gift');
    }`);
  const override='if (strong && R.isIsolatedQa && i.level)';
  if(source.includes(override))once(override,'if (strong && !R.rt.qaHome && R.isIsolatedQa && i.level)');
  const prior='if (isIsolatedQa && m?.readStatus)';
  if(source.includes(prior))once(prior,'if (!rt.qaHome && isIsolatedQa && m?.readStatus)');
  once('if (strong) strong.textContent =',`if (strong && R.rt.qaHome) {
      strong.textContent=R.rt.qaHome.map(r=>r.label+' · '+r.date).join(' / ')||(R.rt.qaReadError?'ยังตรวจสิทธิ์ QA ไม่ได้':'ยังไม่มีสิทธิ์ที่ยืนยันแล้ว');
      strong.style.whiteSpace='normal';
      strong.style.overflowWrap='anywhere';
      if(small&&p.balance!=null)small.textContent+=' · '+R.num(p.balance)+' pts';
    } else if (strong) strong.textContent =`);
  return source;
}

async function readHome(rt,m){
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
  if(badge)badge.href='/qa/kenji-chat/'+world;
  let stage='NETWORK';
  try{
    const res=await fetch('/qa/kenji-membership/signup/home/'+world,{
      method:'POST',headers:{'X-Kenji-View':'home','Content-Type':'application/json'},body:'{}',credentials:'same-origin',
      cache:'no-store',redirect:'error',signal:AbortSignal.timeout(5000)});
    if(!res.ok){stage='HTTP_'+res.status;throw Error()}
    stage='DATA';
    const data=await res.json();
    if(!data.ok||data.world!==world||!Array.isArray(data.rows))throw Error();
    rt.qaReadError=null;
    const dates=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'});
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
