// Staging v25 only. Reuse the exact main runtime, including #3963 and the PN correction.
import {createHash} from 'node:crypto';
const digest=x=>createHash('sha256').update(x).digest('hex');
export const base='9b1258f4-58cc-476a-abfb-bfb736ae99f8';
export const runtimeSha='90e0be1ea7ea4b831dab7de28b9668ab042683a1d08c367eaaafb986be49f21e';
export function compose(version,entry,runtime){
  if(version!==base||digest(entry)!=='b6aa8dd8abdafe0d5f4275946d75b3e6b99b2ad80306d2e7604efa35b2771006')throw Error('R5 base drift');
  if(digest(runtime)!==runtimeSha)throw Error('Runtime drift');
  const anchor=" if(url.pathname===STAGING_ASSET_PREFIX+'dual-runtime.js'){";
  if(entry.split(anchor).length!==2)throw Error('Stage anchor mismatch');
  const script="import {bootProductionFold} from './dual-runtime.js?qa=3935-runtime';\n("+exercise.toString()+")(window,bootProductionFold);";
  const inject=` if(url.pathname===STAGING_ASSET_PREFIX+'dual-runtime.js'&&['?qa=3935-runtime','?qa=3935'].includes(url.search)){
    if(!['GET','HEAD'].includes(request.method))return deny();
    const js=url.search==='?qa=3935-runtime'?${JSON.stringify(runtime)}:${JSON.stringify(script)};
    return new Response(request.method==='HEAD'?null:js,{headers:{'Content-Type':'text/javascript; charset=utf-8','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'}});
  }
  if(url.pathname===STAGING_FOLD_ROOT+'/job'&&url.searchParams.has('qa3935')){
    if(url.search!=='?session_id=sess_qa_eta_850a0&qa3935=dry'||!['GET','HEAD'].includes(request.method))return deny();
    const opts={foldRoot:STAGING_FOLD_ROOT,assetPrefix:STAGING_ASSET_PREFIX,loginPath:STAGING_ROOT,accountRoot:STAGING_ROOT};
    const reply=r5ShellResponse(request.method,opts);
    // Defer mount until the unmodified module is imported. Only the test window is passed to boot.
    const html=renderR5Shell(opts).replace('data-r5-fold-shell','data-qa3935-shell').replace('dual-runtime.js"','dual-runtime.js?qa=3935"');
    reply.headers.append('Content-Security-Policy',"connect-src 'none'; form-action 'none'; frame-src 'none'; base-uri 'none'");
    reply.headers.set('X-MMD-ETA','private-dry-run');
    return new Response(request.method==='HEAD'?null:html,{headers:reply.headers});
  }
`;
  return entry.replace(anchor,()=>inject+anchor);
}

// Same in-memory job shape as the existing Private action regression.
// No authentication data, service calls or external delivery. Reload resets the scenario.
export async function exercise(w,boot){
  const doc=w.document,shell=doc.querySelector('[data-qa3935-shell]');
  if(!shell||w.location.search!=='?session_id=sess_qa_eta_850a0&qa3935=dry')return;
  const id='sess_qa_eta_850a0';
  const steps={confirmed:{start_travel:'en_route'},en_route:{mark_nearby:'nearby',mark_arrived:'arrived'},nearby:{mark_arrived:'arrived'},arrived:{}};
  let state='confirmed';
  const job=()=>({session_id:id,model_work_lane:'private_model',payout_terms:{money_lane:'private_model'},
    normalized_state:state,state,allowed_actions:Object.keys(steps[state]),job_type:'pn',job_date:'2026-12-31',pay_model_thb:2500});
  const fake=async(raw,opts={})=>{
    const u=new URL(raw,w.location.href);
    if(u.origin!==w.location.origin)throw Error('unexpected origin');
    if(u.pathname==='/v1/model/profile'&&(!opts.method||opts.method==='GET'))return Response.json({ok:true,model:{id:'recTest',working_name:'QA'}});
    if(u.pathname==='/v1/model/session/current'&&u.searchParams.get('session_id')===id&&(!opts.method||opts.method==='GET'))return Response.json({ok:true,session:job()});
    if(u.pathname==='/v1/model/session/action'&&opts.method==='POST'){
      const d=JSON.parse(opts.body);
      if(d.session_id!==id||!Object.hasOwn(steps[state],d.action))return Response.json({ok:false},{status:409});
      state=steps[state][d.action];
      return Response.json({ok:true,session:job(),notification:{delivered:false}});
    }
    throw Error('Unexpected request');
  };
  // The existing "check status again" action remounts with the updated synthetic state.
  doc.addEventListener('click',e=>{if(e.target.closest('a')){e.preventDefault();e.stopImmediatePropagation()}},true);
  async function mount(){
    const root=shell.cloneNode(true);
    root.setAttribute('data-r5-fold-shell','');
    doc.body.replaceChildren(root);
    const ctx={document:doc,DOMParser:w.DOMParser,navigator:w.navigator,fetch:fake,
      location:{href:w.location.href,origin:w.location.origin,pathname:w.location.pathname,reload:mount},
      addEventListener(){},removeEventListener(){},setTimeout(){return 1},clearTimeout(){}};
    await boot(ctx);
    const flag=doc.createElement('aside');
    flag.textContent='QA · จำลองเท่านั้น · ไม่ส่ง LINE · '+state;
    flag.setAttribute('role','status');
    flag.style.cssText='position:sticky;top:0;z-index:100;background:#212121;color:#fff;padding:8px;text-align:center';
    doc.body.prepend(flag);
  }
  await mount();
}
