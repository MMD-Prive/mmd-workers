const fs=require("fs"),read=f=>fs.readFileSync(f,"utf8"),save=(f,s)=>fs.writeFileSync(f,s);
// Offline assembly only. Run in the QA build directory with the full56 sibling artifacts and current admin.bundle.
let a=read("../full56/admin.mjs").replace(read("../full56/admin.bundle"),()=>read("admin.bundle"))
.replace("ALLOWED_ORIGINS:",'AUTH_SERVICE_ADMIN_TO_PAYMENTS:state.key, ALLOWED_ORIGINS:')
.replace(' if(body.t!==t)',` if(body.session_id===sid && r.headers.get('X-Internal-Token')===state.key){
 const path=new URL(r.url).pathname;
 if(path==='/v1/internal/payments/final/activate' && body.action==='model_mark_arrived')return json({ok:true,activated:true});
 if(path==='/v1/internal/payments/final/status' && body.action==='start_work_preflight')return json({ok:true,final_payment_confirmed:state.balance===sid && fields.model_session_state==='final_payment_confirmed'});
 }
 if(body.t!==t)`)
.replace(' if(qa.unexpected.length)'," if(qa.writes.length)calls.push('write-'+fields.model_session_state); if(qa.unexpected.length)")
let g=read('../full56/worker4049.mjs').replaceAll('full56-dff4afa','flow57-r1');
g=g.slice(0,g.indexOf('function advanceTarT'))+`
function project(state,view,sid){
 const s=view.session, phase=s.normalized_state;
 if(s.session_id!==sid || phase!==state.fields.model_session_state)throw Error("session changed");
 let next=s.allowed_actions.find(x=>["mark_arrived","mark_met_customer","start_work","mark_work_finished"].includes(x));
 if(next==="mark_arrived"&&!["active","expired"].includes(view.eta?.status))next=null;
 if(phase==="met_customer")next="pending";
 if(phase==="final_payment_pending")next="match";
 view.journey={simulation:true,next};
 return view
}
`+g.slice(g.indexOf('async function exercise4049(db'));
g=g.replace(/   const packet=await service.fetch[^]*?   return new Response\(response,\{status:res.status,headers:\{"x-qa-service".*?\n/,`
   const trace=[];
   async function call(body){
     const packet=await service.fetch("https://qa.invalid/internal",{method:"POST",body:JSON.stringify({state,op,input:body})});
     const r=await packet.json();
     if(r.service!=="admin-dff4afa")throw Error("service");
     trace.push(...r.calls);
     if(r.status===200)Object.assign(state,{patch:r.patch,fields:r.fields,job:r.job,rules:r.rules,history:r.history});
     return r;
   }
   const emit=(r)=>new Response(r.response,{status:r.status,headers:{"x-qa-service":"admin-dff4afa "+trace.join(",")}});
   if(op==="web"&&!change&&!["open","current","confirm","start_travel","send_eta"].includes(input.op))return halt4049()
   let r=await call(input);
   if(r.status!==200)return emit(r);
   if(op==="web"&&input.op==="current"){
     let view=project(state,JSON.parse(r.response),sid);
     if(change){
       const action=view.journey.next;
       if(!action||data.op!=="qa_"+action)return Response.json({ok:false},{status:409});
       if(action==="pending"||action==="match"){
         const step=resolveModelSessionTransition(action==="pending"?"mark_final_payment_pending":"confirm_final_payment",view.session.normalized_state);
         if(!step.ok)return halt4049();
         state.fields.model_session_state=step.to;
         if(action==="match")state.balance=sid;
       }else{
         const saved=await call({...input,op:action});
         if(saved.status!==200)return emit(saved);
         if(!saved.calls.includes("write-"+state.fields.model_session_state))return halt4049();
       }
       r=await call(input);
       if(r.status!==200)return emit(r);
       view=project(state,JSON.parse(r.response),sid);
     }
     r.response=JSON.stringify(view);
   }
   await tx.put("job4049",state);
   return emit(r);
`);
if(!g.includes("const trace=[]"))throw Error('replace');
const app=read(require("node:path").join(__dirname,"../job-model-web-v2.js"))
  .replaceAll("https://mmdbkk.com/v1/model/direct-job-gate/","/qa-4049/")
  .replaceAll('new URL("https://miniapp.line.me/2010864854-N34SgCqq/")','new URL("/qa-4049/login",location.origin)')
  .replaceAll('const LIFF = "https://miniapp.line.me/2010864854-N34SgCqq/";','const LIFF = location.origin+"/qa-4049/login";');

const from=g.indexOf(",web4049="),end=g.indexOf(",ack4049=",from);
if(from<0||end<=from)throw Error("Wrong QA template");
g=g.slice(0,from)+",web4049="+JSON.stringify(app)+g.slice(end);
({g,a}=require('./line-qa.cjs')(g,a));
save("worker4049.mjs",g);
save("admin.mjs",a);
save("rev.txt","flow57-r2");
