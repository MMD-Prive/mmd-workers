import { createHash } from 'node:crypto';
function edit(s,a,b) {
  if (s.split(a).length !== 2) throw new Error('QA anchor drift: '+a.slice(0,60));
  return s.replace(a,()=>b);
}

// Only used by GETs to the two approved Airtable read paths. Retry once
// for transient failures, never for denials, 429s, redirects or invalid rows.
async function qaRead(get, timeout, parent) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (parent?.aborted) throw Error('read deadline');
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    parent?.addEventListener('abort', stop, {once:true});
    const timer = setTimeout(stop, timeout);
    try {
      const res = await get(ctl.signal);
      if (parent?.aborted) throw Error('read deadline');
      if (res.ok && res.body) {
        // Keep the same deadline through the body, not only until headers arrive.
        const data = await res.arrayBuffer();
        if (parent?.aborted || ctl.signal.aborted) throw Error('read deadline');
        return new Response(data,{status:res.status,headers:{'content-type':'application/json'}});
      }
      if (attempt || ![500,502,503,504].includes(res.status)) return res;
      await res.body?.cancel().catch(()=>{});
    } catch (err) {
      if (attempt || parent?.aborted || !(ctl.signal.aborted || err instanceof TypeError)) throw err;
    } finally {
      clearTimeout(timer);
      parent?.removeEventListener('abort', stop);
    }
    await new Promise(resolve=>setTimeout(resolve, 400));
  }
}

function composeReader(s) {
  s=edit(s, "const svip=line!==premium;\n if(svip?", "const svip=line!==premium;\n const display=!svip && mode==='premium-display';\n if(svip?");
  s=edit(s, ":mode!=='premium')return unavailable", ":!display && mode!=='premium')return unavailable");
  s=edit(s, "const scoped={...env,QA_ISOLATED_STATUS:true,", "const scoped={...env,QA_DISPLAY_ONLY:display,QA_ISOLATED_STATUS:true,");
  s=edit(s, "signal=AbortSignal.timeout(10000);", "signal=AbortSignal.timeout(env.QA_DISPLAY_ONLY===true ? 14000 : 10000);");
  s=edit(s,"else if(Object.hasOwn(KENJI_QA_EVIDENCE_CLIENTS,key)){const outcome=", "else if(env.QA_DISPLAY_ONLY!==true && Object.hasOwn(KENJI_QA_EVIDENCE_CLIENTS,key)){const outcome=");
  s=edit(s,"const response=await (env.AIRTABLE_HTTP?env.AIRTABLE_HTTP.fetch(read):fetch(read));",
    `const send=req=>env.AIRTABLE_HTTP?env.AIRTABLE_HTTP.fetch(req):fetch(req);
   const response=display
     ? await qaRead(signal=>send(new Request(read,{signal})),4500,request.signal)
     : await send(read);`);
  return s+'\n'+qaRead.toString()+'\n';
}
function composeDirectory(s) {
  s=edit(s,"{entry = false} = {})", "{entry = false, rc22Read = false} = {})");
  s=edit(s,"return await readQaDirectory(env, account, membershipView, mark, startLoad, gallery);",
    "return await readQaDirectory(env, account, membershipView, mark, startLoad, gallery, rc22Read);");
  s=edit(s,"startLoad = null, gallery = false) {","startLoad = null, gallery = false, rc22Read = false) {");
  s=edit(s,"const response = await fetch(url, {headers:{Authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'manual', signal:AbortSignal.timeout(5000)});",
    `const send = signal => fetch(url, {headers:{Authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'manual', signal});
    const response = rc22Read ? await qaRead(send, 5000) : await send(AbortSignal.timeout(5000));`);
  return s+'\n'+qaRead.toString()+'\n';
}
function composeGateway(s) {
  s=edit(s,"const access=await stageAccess(r,env,true);",
    `const displayRead=['rc22','rc22-renew'].includes(r.headers.get('X-Kenji-View'));
    const access=await stageAccess(r,env,true,null,null,false,{rc22Read:displayRead});`);
  s=edit(s,"if(access.status===503) return fail(503);",
    "if(access.status===503) return fail(503,displayRead && access.step==='member-read'?'qa_directory':'unavailable');");
  s=edit(s,"const m=await env.QA_STANDARD_READER.isolatedStatus(subject,access.premiumSubject,'premium');",
    `let m;
      try { m=await env.QA_STANDARD_READER.isolatedStatus(subject,access.premiumSubject,'premium-display'); }
      catch { return fail(503,'qa_reader'); }`);
  return edit(s,"return fail(503,'membership');\n      return Response.json({ok:true,simulation:true,tier:m.tier", "return fail(503,'qa_reader');\n      return Response.json({ok:true,simulation:true,tier:m.tier");
}
function composeEvidence(s) {
  s=edit(s,'const reasons=new Set([','const reasons=new Set(["qa_directory","qa_reader",');
  s=edit(s,'const clone=jsonChecks.has(check)&&response.ok?response.clone():null;',
    "const clone=(jsonChecks.has(check)&&response.ok || check==='renewal-read'&&response.status===503)?response.clone():null;");
  return edit(s,'if(!good){if(status===401',`if(check==='renewal-read' && status===503 && data?.ok===false && ['qa_directory','qa_reader'].includes(data.step))return {...e,reason:data.step};
 if(!good){if(status===401`);
}
function composeLiff(source) {
  let s=source;
  // Keep Android WebView text autosizing from pushing the last letters onto HITO.
  s=edit(s,'font-size:min(7vw,36px);font-size:min(8.4cqw,36px);',
    'font-size:min(5.75vw,31px);font-size:min(6.95cqw,31px);-webkit-text-size-adjust:100%;text-size-adjust:100%;');
  for (const key of ['CLIENT','CARE_CLIENT']) {
    const prefix='const '+key+' = ';
    const line=s.split('\n').find(l=>l.startsWith(prefix));
    let c=JSON.parse(line.slice(prefix.length,-1));
    c=edit(c,'async function verify() {\n  if (busy) return;', 'async function verify() {\n  if (busy) return;\n  let started = false;');
    c=edit(c,'const data = await start(token);','const data = await start(token);\n    started = true;');
    c=edit(c,'busy = false; failed(e, world) }','busy = false; failed(e, world, started) }');
    c=edit(c,'function failed(e, world) {',`function failed(e, world, started = false) {
  const status = MODE === 'status';
  if ((status || MODE === 'renew') &&
      (['START_NETWORK','LIFF_UNAVAILABLE'].includes(e?.message) || /^START_HTTP_5/.test(e?.message || ''))) {
    const message = !started ? 'ยังยืนยันตัวตนผ่าน LINE ไม่สำเร็จครับ กรุณาลองอีกครั้ง' :
      status ? 'ยังโหลดข้อมูลสมาชิกไม่ได้ครับ กรุณาลองอีกครั้ง' : 'ยังตรวจสิทธิ์ต่ออายุไม่ได้ครับ กรุณาลองอีกครั้ง';
    page(22, message, world);
    document.querySelector('#art small').textContent = started ? 'MEMBERSHIP' : 'LINE IDENTITY';
    document.querySelector('#art h3').textContent = !started ? 'Verify your account' : status ? 'MY STATUS' : 'Membership Renewal';
    document.querySelector('#heading').textContent = !started ? 'ยืนยันบัญชี LINE' : status ? 'สถานะสมาชิก' : 'ตรวจสิทธิ์ต่ออายุ';
    action('ลองอีกครั้ง', verify);
    action('กลับหน้าหลัก', home, 'secondary-action');
    return;
  }`);
    s=edit(s,line,prefix+JSON.stringify(c)+';');
  }
  // Do not change even the inline client for signup.
  const orig=source.split('\n').find(l=>l.startsWith('const CLIENT = '));
  s=edit(s,'const CLIENT = ',orig+'\nconst STATUS_CLIENT = ');
  return edit(s,'? QA3871_CLIENT : CLIENT}',"? QA3871_CLIENT : p.intent==='status' ? STATUS_CLIENT : CLIENT}");
}

const changes = {
  'qa-approved-3513.mjs': ['8a8935c27791251537a54f02fcf7186cde9e93fe699a5bcb30075c520d4d7a66', composeReader],
  'staging-access.mjs': ['b4f105e622a7042cd804495317bd5b03eb44346fd50bd1af910072bb5d2b13ba', composeDirectory],
  'isolated-qa-staging-worker/renewal-auto.mjs': ['fe2fec87213074deb5ffb35e6ae86c9ab975a36e1756202b0ded1859bdbdd6ac', composeGateway],
  'payment-evidence.mjs': ['21044afb2466e1a4de6104503103c857d29ab835e4c501c46290cda58b10d900', composeEvidence],
  'liff2027-rc22-qa.mjs': ['ec300bb73866e72e5c0e3402d201e2d68108a531a4950ffff255fcc01637016e', composeLiff]
};
export function compose(modules, worker) {
  if (!['reader','gateway'].includes(worker)) throw Error('Unknown QA worker');
  const output = {...modules};
  for (const [name,[expected,apply]] of Object.entries(changes)) {
    if ((worker==='reader') !== (name==='qa-approved-3513.mjs')) continue;
    if (createHash('sha256').update(modules[name]).digest('hex') !== expected) throw Error('QA module drift: '+name);
    output[name]=apply(modules[name]);
  }
  return output;
}