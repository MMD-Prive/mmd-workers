// Offline only. Never substitute the repository's QA snapshot for the deployed bundle.
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

export const version = '0daf1ddf-7b77-4ad8-a774-d2a4e8aa83c5';
const release = 'd713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45';
const host = 'https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev';
const digest = value => createHash('sha256').update(value).digest('hex');
export function bundleHash(files) {
  return digest(Object.entries(files).map(([k,v])=>k+' '+digest(v)).sort().join('\n'));
}

// Injected into the browser. The epoch is an invalidation hint only.
export function watchHome(clear) {
  function marker() {
    return document.cookie.split(/;\s*/).find(c=>c.startsWith('__Host-mmdHomeEpoch=')) || '';
  }
  const initial = marker();
  let stopped = false, proof;
  function stop() {
    if (!stopped) {
      stopped = true;
      clear();
    }
    return false;
  }
  function live() {
    return !stopped && (initial === marker() || stop());
  }
  function frame() { if (live()) requestAnimationFrame(frame); }
  frame();
  window.cookieStore?.addEventListener('change',live);
  for (const event of ['focus','pageshow','visibilitychange']) addEventListener(event,live,true);
  addEventListener('pagehide',e=>{ if (e.persisted) stop(); });
  async function checked(url,init) {
    if (!live()) throw Error('Session changed');
    const result = await window.fetch(url,init);
    const current = result.headers.get('x-mmd-qa-home-proof');
    if (result.status===401 && url==='/qa/next-lv/home-access' && live()) return result;
    if (!live() || result.status===401 || !/^[a-f0-9]{64}$/.test(current||'') ||
        (proof ? proof!==current : url!=='/qa/next-lv/home-access')) {
      stop();
      throw Error('Session unavailable');
    }
    proof = current;
    return result;
  }
  async function confirm() {
    try {
      const r=await checked('/qa/next-lv/home-proof',{cache:'no-store',credentials:'same-origin',redirect:'error',signal:AbortSignal.timeout(5000)});
      return (r.status===204 && live()) || stop();
    } catch { return stop(); }
  }
  return {live,checked,confirm};
}

function clearHome() {
  state.access = 'unchecked';
  for (const k of Object.keys(rt)) rt[k] = null;
  rt.session = 'required';
  rt.loading = {};
  delete document.documentElement.dataset.mmdWorld;
  document.body.removeAttribute('data-world');
  document.title = 'กรุณาตรวจสอบบัญชีอีกครั้ง';
  const link = document.createElement('a');
  link.href = '/my-mmd/';
  link.textContent = document.title;
  const main=document.createElement('main');
  main.setAttribute('role','status');
  main.style.cssText='display:grid;place-items:center;padding:28px;margin:20vh auto;width:fit-content';
  link.style.cssText='display:block;padding:14px 20px;background:#241e17;color:#fff4dd;border-radius:8px';
  main.append(link);
  document.body.replaceChildren(main);
}

export function adapt(source,watch,clear) {
  function once(anchor,replacement) {
    if (source.split(anchor).length!==2) throw Error('QA runtime drift');
    source=source.replace(anchor,()=>replacement);
  }
  once('async function readHome(rt,m){',
    'const guard = ('+watch+')('+clear+');\n  async function readHome(rt,m,badge){\n    const fetch=guard.checked;');
  once("const badge=globalThis.document?.getElementById('qa-receipt-badge');",'');
  once('try{history.replaceState({...history.state,kenjiWorld:world}', 'if(guard.live())try{history.replaceState({...history.state,kenjiWorld:world}');
  once("await load('membership', async () => {","await load('membership', async () => {\n        const fetch=guard.checked;");
  once("if (response.status === 401) {","if (!guard.live()) return;\n        if (response.status === 401) {");
  once("const m = rt.membership?.data;\n    if (rt.session === 'required')", "if(!guard.live())return;\n    const m = rt.membership?.data;\n    if (rt.session === 'required')");
  once('await readHome(rt,m);',[
    'const snapshot={brand:rt.brand}, badge={};',
    '// readHome narrows the requested world synchronously, before its first await.',
    'const pending=readHome(snapshot,m,badge);',
    'rt.brand=snapshot.brand;',
    "if(rt.brand==='curated')m.access='checking';",
    'pending.then(async()=>{',
    '  if(!guard.live() || !await guard.confirm() || !guard.live())return;',
    "  if(!guard.live()||rt.session!=='ok'||rt.membership?.data!==m)return;",
    '  Object.assign(rt,snapshot);',
    "  const node=document.getElementById('qa-receipt-badge');",
    '  if(node)Object.assign(node,badge);',
    "  if(['home','sigil-home','membership'].includes(current))render();",
    '});'
  ].join('\n      '));
  once('const B = window.MMDBridge;', 'const B = window.MMDBridge;\n  homeStillLive=()=>guard.live();');
  once('const RT = (() => {','let homeStillLive;\nconst RT = (() => {');
  once('render = function () {\n  const R = RT.rt;', 'render = function () {\n  if(!homeStillLive())return;\n  const R = RT.rt;');
  return source;
}

async function dispatch(request,env,ctx,base,finish,origin,id,adapt,watch,clear) {
  const url=new URL(request.url);
  if (url.origin!==origin || env.QA_ENABLED!=='true') return base.fetch(request,env,ctx);
  const confirm=url.pathname==='/qa/next-lv/home-proof';
  let response;
  if(confirm) {
    let ok=false;
    try {
      ok=request.method==='GET' && env.MY_MMD_QA_MEMBER_SESSION==='true' &&
        !!(await verifiedHomeAccount(request,env))?.accountKey;
    } catch {}
    response=new Response(null,{status:ok?204:403,headers:{'cache-control':'private, no-store'}});
  } else response=await base.fetch(request,env,ctx);
  // Legacy tabs with no marker must also see logout change the epoch.
  const out=await finish(response,{qa:true,rotateOnClear:true});
  const path=url.pathname;
  const mount='/my-mmd/_vfinal/'+id+'/';
  const sha=async value=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',
    new TextEncoder().encode(value))),n=>n.toString(16).padStart(2,'0')).join('');
  const h=new Headers(out.headers);
  if (request.method==='GET' && out.ok && env.MY_MMD_QA_MEMBER_SESSION==='true' &&
      [mount+'next-runtime.js',mount+'_qa-points-next-runtime.js'].includes(path)) {
    const source=await out.text();
    const expected=path.endsWith('_qa-points-next-runtime.js')
      ? '590454b19d757b1c4690a3d16f02d2bad3456ecb4aa75b940cfba4436b62851d'
      : '63ac6bddc848bbcfb71ce389c5336dfe6ded9009b8d923580d60c400de82469d';
    if (await sha(source)!==expected) return new Response(null,{status:503});
    for(const name of ['content-length','content-encoding','etag']) h.delete(name);
    h.set('cache-control','private, no-store');
    return new Response(adapt(source,watch,clear),{headers:h});
  }
  if (!confirm && !['/qa/next-lv/home-access','/qa/next-lv/membership','/member/kenji/profile',
        '/member/api/liff/profile','/qa/kenji-membership/signup/home/public',
        '/qa/kenji-membership/signup/home/private'].includes(path)) return out;
  // Never expose the session itself. Bind only already authorized responses.
  const sid=request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
  if (!sid || (confirm && out.status!==204)) return out;
  h.set('x-mmd-qa-home-proof',await sha('qa-home-v1:'+sid));
  h.set('cache-control','private, no-store');
  return new Response(out.body,{status:out.status,statusText:out.statusText,headers:h});
}

export function composeStaging(active,files) {
  if (active!==version || Object.keys(files).length!==156 ||
      bundleHash(files)!=='203cb3b104814df6ab408191d19390a72c126b1d9560978334c82afe815795cf')
    throw Error('Staging drift');
  const entry='entry3250.mjs';
  const boundary=readFileSync(new URL('./session-boundary.mjs',import.meta.url),'utf8').replace(/^export /gm,'');
  const wrapped=files[entry].toString().replace('export default {','const homeBase3953 = {')+
    '\nexport default (()=>{\n'+boundary+'\nreturn {...homeBase3953,fetch(r,e,c){return ('+
    dispatch+')(r,e,c,homeBase3953,finish,'+JSON.stringify(host)+','+JSON.stringify(release)+','+
    adapt+','+JSON.stringify(String(watchHome))+','+JSON.stringify(String(clearHome))+');}};\n})();\n';
  return {...files,[entry]:wrapped};
}
