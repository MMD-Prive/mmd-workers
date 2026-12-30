// Offline composer for the isolated Worker export only. No change to the origin.
import {bundleHash} from './staging.mjs';

export const profileBase = 'fbfd7376-f746-458d-b8ce-a3442fe134dd';
const pin = '5da7192f7b2934f403ca7ddd97311fd34a5677b8f2279111308dc718188f9134';

// skin() owns session, directory, owner, payment, evidence and term verification.
// This projection can identify a QA Home. It never grants service access.
export async function receiptProfile(request, env, read) {
  const url = new URL(request.url);
  const fail = status => ({status});
  if (env.QA_ENABLED !== 'true' || env.QA_PROFILE_PREVIEW !== 'true' ||
      env.MY_MMD_QA_MEMBER_SESSION !== 'true' ||
      url.origin !== 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev' ||
      !['/member/api/liff/profile','/my-mmd/qa/profile'].includes(url.pathname) ||
      url.search || request.method !== 'GET') return fail(403);
  const cookie = request.headers.get('cookie') || '';
  if ((cookie.match(/(?:^|;\s*)__Host-mmd-qa=/g)||[]).length !== 1) return fail(401);
  try {
    const response = await read(new Request(url.origin+'/qa/next-lv/membership',
      {headers:{cookie}, redirect:'manual'}),env);
    if (response.status!==200) return fail([401,403].includes(response.status)?response.status:503);
    const result = await response.json();
    const m = result.member;
    if (result.qaOnly!==true || result.source!=='isolated_qa_receipt' ||
        result.error || result.ok===false || result.simulated || result.reviewRequired ||
        !m || !['Premium','Standard'].includes(m.tier) || m.state!=='active' ||
        m.simulated || m.reviewRequired || m.actual_access==='restricted' ||
        typeof m.expiresAt!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(m.expiresAt) ||
        new Date(m.expiresAt).toISOString().slice(0,10)!==m.expiresAt ||
        m.expiresAt<new Date(Date.now()+7*3600000).toISOString().slice(0,10)) return fail(503);
    return {status:200,data:{qaOnly:true,source:result.source,displayOnly:true,
      tier:m.tier,membership_status:m.state,expiresAt:m.expiresAt,
      brand_audience:m.tier==='Premium'?'sigil':'public',actual_access:'checking'}};
  } catch { return fail(503); }
}

export function displayTier(d) {
  if (d?.source!=='isolated_qa_receipt' || d.qaOnly!==true || d.displayOnly!==true ||
      d.membership_status!=='active' || d.actual_access!=='checking' ||
      !/^\d{4}-\d{2}-\d{2}$/.test(d.expiresAt) ||
      !Number.isFinite(Date.parse(d.expiresAt)) ||
      new Date(d.expiresAt).toISOString().slice(0,10)!==d.expiresAt ||
      d.expiresAt<new Date(Date.now()+25200000).toISOString().slice(0,10)) return null;
  if (d.tier==='Premium' && d.brand_audience==='sigil') return 'Premium';
  if (d.tier==='Standard' && d.brand_audience==='public') return 'Curated';
  return null;
}

// No personal data is painted until the page epoch matches its request.
function guardDetail(marker) {
  const main=document.querySelector("main");
  let frame;
  function live() {
    if (!document.cookie.split(/;\s*/).includes("__Host-mmdHomeEpoch="+marker)) {
      document.body.textContent="กรุณาตรวจสอบบัญชีอีกครั้ง";
      return;
    }
    main.hidden=false;
    frame=requestAnimationFrame(live);
  }
  addEventListener("pagehide",()=>{cancelAnimationFrame(frame);main.hidden=true});
  addEventListener("pageshow",e=>{if(e.persisted)live()});
  live();
}

function once(text,anchor,patch) {
  if (text.split(anchor).length!==2) throw Error('QA profile anchor drift');
  return text.replace(anchor,()=>patch);
}

export function composeProfile(version, files) {
  if(version!==profileBase || Object.keys(files).length!==156 || bundleHash(files)!==pin)
    throw Error('QA profile baseline drift');
  const entry='entry3250.mjs', shell='liff-home-return-shell.mjs';
  let code=files[entry].toString(), line=files[shell].toString();
  // Keep the internal Festive RC adapter's original registry contract.
  code=once(code,'async fetch(r,e,c){const uRecent=', 'async fetch(r,e,c,registryOnly=false){const uRecent=');
  const rc=code.split('\n').find(s=>s.includes('const raw=await evidenceBase.fetch('));
  code=once(code,rc,rc.replace('),e,c);','),e,c,true);'));
  const before='      const a=await stageAccess(r,e,true);\n      if(a.status!==200)return reply(a.status,{ok:false});';
  const page=code.split('\n').find(s=>s.includes('<title>Profile · MY MMD QA</title>'));
  code=once(code,before,[
    '      if(!registryOnly){',
    '        const {status,data}=await receiptProfile(r,e,skin);',
    "        if(status!==200)return reply(status,{ok:false,state:'checking'});",
    '        if(!profilePage)return reply(200,{ok:true,data});',
    "        if(data.tier!=='Premium')return reply(403,{ok:false});",
    "        const label='Active';",
    "        const date=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(data.expiresAt));",
    "        const nonce=crypto.randomUUID().replaceAll('-','');",
    "        const marker=r.headers.get('cookie')?.match(/(?:^|;\\s*)__Host-mmdHomeEpoch=([a-f0-9]{64})(?:;|$)/)?.[1];",
    "        if(!marker)return reply(401,{ok:false});",
    page.replace('อ่านจากทะเบียนสมาชิกผ่าน LINE','ตรวจจากใบรับ LINE QA')
      .replace('สิทธิ์เข้าใช้บริการ · \'+accessResult+\'', 'สิทธิ์บริการอยู่ระหว่างตรวจสอบ')
      .replace('<main>', '<main hidden>')
      .replace('</main>', '</main><script nonce="\'+nonce+\'">('+guardDetail.toString().replaceAll('\n',' ').replaceAll('\\','\\\\')+')("\'+marker+\'")</script>')
      .replace("style-src 'unsafe-inline'", "script-src 'nonce-"+'"+nonce+"'+"'; style-src 'unsafe-inline'"),
    '      }',before
  ].join('\n'));
  code+='\n'+receiptProfile.toString()+'\n';

  // Run after the existing runtime digest check. Keep the pending snapshot,
  // epoch checks and final proof in #3953. Do not issue a second grant lookup.
  const privateCard=[
    "if(("+displayTier+")(data)!=='Premium'||m.packageLabel!==data.tier||",
    "   m.status!==data.membership_status||m.expiresAt!==data.expiresAt||!m.levelVerified||m.simulated)throw Error();",
    "const day=new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(data.expiresAt));",
    "rt.qaHome=[{label:'Premium · สมาชิกปัจจุบัน',date:day,verified:true,access:data.actual_access,receiptOnly:true}];",
    "rt.qaReadError=null;",
    "if(badge)badge.textContent='QA · Premium · ถาม Kenji ↗';",
    'return;'
  ].join('\n');
  const end='  return source;\n},"function watchHome';
  code=once(code,end,[
    '  once("if(data.source!==\\\'isolated_qa_receipt\\\')throw Error();",'+JSON.stringify(privateCard)+');',
    '  once("(r.verified?\\\' · สิทธิ์เข้าใช้บริการ ", "(r.verified&&!r.receiptOnly?\\\' · สิทธิ์เข้าใช้บริการ ");',
    end
  ].join('\n'));

  // Account selection is display-only. /my-mmd/entry still verifies its own
  // directory and receipt. Never carry the previous tier across an epoch.
  const from=line.indexOf('        return response.status === 200 && payload?.ok === true');
  const to=line.indexOf('\n      }',from);
  if(from<0 || to<from)throw Error('QA confirmation drift');
  line=once(line,line.slice(from,to),[
    '        const tier=response.status===200 && payload?.ok===true ? ('+displayTier+')(d) : null;',
    '        return tier ? {tier,expiresAt:d.expiresAt} : null;'
  ].join('\n'));
  line=once(line,'memberState.textContent = tier;',
    "memberState.textContent = tier+' · '+new Intl.DateTimeFormat('th-TH',{dateStyle:'medium',timeZone:'Asia/Bangkok'}).format(new Date(profile.expiresAt));");
  const read='const tier = await readMember("/member/api/liff/profile", config.profileDeadline).catch(() => null);';
  line=once(line,read,[
    "const epoch=()=>document.cookie.split(/;\\s*/).find(s=>s.startsWith('__Host-mmdHomeEpoch='));",
    '        const initial=epoch();',
    '        '+read.replace('const tier','const profile'),
    '        const tier=profile?.tier;',
    '        if(!initial || initial!==epoch()){offerRetry("กรุณาตรวจสอบบัญชีอีกครั้ง");return;}'
  ].join('\n'));
  line=once(line,'proceed.onclick = openVerifiedHome;',[
    'const live=()=>{',
    '          if(initial===epoch())return true;',
    '          proceed.hidden=true;proceed.onclick=null;proceed.textContent="";',
    '          offerRetry("กรุณาตรวจสอบบัญชีอีกครั้ง");return false;',
    '        };',
    '        const frame=()=>{if(!navigating&&live())requestAnimationFrame(frame)};',
    '        frame();',
    '        proceed.onclick=()=>{if(live())openVerifiedHome()};'
  ].join('\n'));
  return {...files,[entry]:code,[shell]:line};
}
