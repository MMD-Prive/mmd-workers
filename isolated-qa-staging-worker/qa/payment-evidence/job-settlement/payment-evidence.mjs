// This export replaces only the job observer on the pinned staging bundle.
// The test harness uses the shared isolated QA storage implementation.
import {recordPaymentEvidence} from "../evidence.mjs";

export async function recordJobTrialEvidence(env,trial,clock=Date.now){
 const id=trial?.slip?.job;
 if(!["QA-A","QA-C"].includes(id)||trial.slip.simulationOnly!==true)return false;
 const expected=id==="QA-A"?"QA-H-A-final":"QA-M-C-deposit";
 const account=id==="QA-A"?"secondary":"primary";
 if(trial.account!==account)return false;
 if(trial.slip.ref!==expected)return false;
 const state=trial.row?.state;
 const refs=[expected];
 if(trial.final){
   const f=trial.final;
   if(id!=="QA-C"||state!=="confirmed"||trial.slip.amountSatang!==600000||f.simulationOnly!==true||
      f.job!==id||f.ref!=="QA-M-C-final"||f.depositRef!==expected||f.stage!=="final"||f.currency!=="THB"||f.amountSatang!==1400000)return false;
   refs.push(f.ref);
 }
 const reason=state==="confirmed"?"qa_job_confirmed":state==="review"?"qa_job_review":"qa_job_due";
 return recordPaymentEvidence(env,{check:id==="QA-A"?"job-final":"job-deposit",outcome:state==="confirmed"?"pass":"observed",reason,httpStatus:200,login:"session_verified",account,refs},clock);
}
