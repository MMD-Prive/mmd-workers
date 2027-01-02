import test from 'node:test';
import assert from 'node:assert/strict';
import {projectJobCalendar} from './job-calendar-projection-v1.mjs';
function fixture(){return {
  session:{job_id:"JOB-SYNTHETIC-123",session_id:"sess_fixture",payment_ref:"pay_fixture",session_status:"pending",
    model_working_name:"Synthetic Model",start_time:"2027-01-04T11:30:00Z",end_time:"2027-01-04T13:00:00Z"},
  payment:{session_id:"sess_fixture",ref:"pay_fixture",status:"paid",verification:"verified",stage:"deposit"},
  proof:{session_id:"sess_fixture",payment_ref:"pay_fixture",status:"verified"},
  confirmation:{status:"issued",session_id:"sess_fixture",payment_ref:"pay_fixture",issued_at:"2027-01-02T14:00:00Z"}
};}
test("issued Job Confirm after verified deposit projects private Pending even when document does not render",()=>{
 const f=fixture(); f.confirmation.document_rendered=false; const p=projectJobCalendar(f);
 assert.equal(p.action,"upsert");assert.equal(p.state,"Pending");assert.equal(p.event.visibility,"private");
 assert.deepEqual(p.event.attendees,[]);assert.equal(p.event.notify,false);
});
test("verified LINE identity alone and job-level Confirmed do not promote Pending",()=>{
 const f=fixture();f.session.line_linked=true;f.session.session_status="confirmed";
 assert.equal(projectJobCalendar(f).state,"Pending");
});
test("explicit model acceptance updates same stable job key",()=>{
 const f=fixture(),before=projectJobCalendar(f);f.session.model_session_state="confirmed";f.session.model_ack_at="2027-01-02T14:30:00Z";
 const after=projectJobCalendar(f);assert.equal(after.state,"Confirmed");assert.equal(after.key,before.key);
});
test("reschedule updates stable job key, not a new event",()=>{
 const f=fixture(),before=projectJobCalendar(f);f.session.start_time="2027-01-05T11:30:00Z";f.session.end_time="2027-01-05T13:00:00Z";
 const after=projectJobCalendar(f);assert.equal(after.key,before.key);assert.notEqual(after.event.start_time,before.event.start_time);
});
test("cancel or decline is a review signal, not automatic deletion or cancellation",()=>{
 const f=fixture();f.session.model_session_state="declined";const p=projectJobCalendar(f);assert.equal(p.action,"review_existing");assert.equal(p.event,undefined);
});
for(const [name,mutate] of [
 ["pending or unverified ledger",f=>f.payment.status="pending"],["unverified ledger",f=>f.payment.verification="pending_review"],
 ["old payment ref",f=>f.payment.ref="other"],["other session proof",f=>f.proof.session_id="other"],["unverified proof",f=>f.proof.status="pending"],
 ["proof for stale intent",f=>f.proof.payment_ref="other"],["confirmation not issued",f=>f.confirmation.status="pending"],
 ["confirmation stale payment ref",f=>f.confirmation.payment_ref="other"],["invalid dates",f=>f.session.end_time=f.session.start_time],
 ["no assigned model name",f=>delete f.session.model_working_name]
]) test(name+" fails closed",()=>{const f=fixture();mutate(f);assert.equal(projectJobCalendar(f).action,"hold");});
test("projection never includes customer details, rates, LINE ID, proof or signed URL",()=>{
 const f=fixture();Object.assign(f.session,{customer_name:"CUSTOMER_SECRET",customer_phone:"PHONE_SECRET",customer_budget:"BUDGET_SECRET",model_payout:"RATE_SECRET",line_id:"LINE_SECRET"});
 f.confirmation.customer_url="TOKEN_SECRET";f.proof.r2_key="PROOF_SECRET";
 const p=JSON.stringify(projectJobCalendar(f));for(const s of ["CUSTOMER_SECRET","PHONE_SECRET","BUDGET_SECRET","RATE_SECRET","LINE_SECRET","TOKEN_SECRET","PROOF_SECRET"])assert.ok(!p.includes(s));
});
