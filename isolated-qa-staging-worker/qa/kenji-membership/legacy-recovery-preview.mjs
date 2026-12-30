import {legacyRecoveryScenarios,runLegacyRecoveryFixture} from './legacy-recovery-fixture.mjs';

// Test-only version preview of the existing QA Worker. NEVER deploy this
// entrypoint as the active gateway. No runtime bindings and no real mail/data.
let result;
export default {
  async fetch(request,env){
    const url=new URL(request.url);
    if(request.method!=='GET'||url.pathname!=='/qa/legacy-recovery'||
       !/^[a-f0-9]{8}-mmd-isolated-qa-staging\.malemodel-bkk\.workers\.dev$/.test(url.hostname)||
       Object.keys(env||{}).length!==0)return Response.json({ok:false,error:'fixture_only'},{status:404});
    if(!result)result=(async()=>{
      const cases=[];
      for(const scenario of legacyRecoveryScenarios){
        try{await runLegacyRecoveryFixture(scenario);cases.push({scenario,pass:true});}
        catch{cases.push({scenario,pass:false});}
      }
      return {ok:cases.every(c=>c.pass),environment:'isolated-qa-version-preview',simulation:true,
        live_bindings:0,production_writes:0,real_email:0,synthetic_owner_decision:true,canonical_rows_injected:false,
        total:cases.length,passed:cases.filter(c=>c.pass).length,cases};
    })();
    const evidence=await result;
    return Response.json(evidence,{status:evidence.ok?200:503,headers:{'cache-control':'no-store','x-mmd-qa-environment':'isolated-synthetic'}});
  }
};
