import assert from "node:assert/strict";
import test from "node:test";
import { decideKenjiLineFirstContact as decide } from "../src/kenji-line-first-contact.mjs";
const event = text => ({type:"message",source:{type:"user"},message:{type:"text",text}});
test("key opens Private and interested opens the existing seven-field intake",()=>{
 const first=decide(event("🔑"),"note_only"); assert.match(first.text,/SĪGIL Private/);
 const next=decide(event("สนใจ"),"note_only",{available:true,matrix:{payload_json:{first_contact_v2:first.first_contact_state}}});
 assert.match(next.text,/SĪGIL Private/);assert.match(next.text,/7\. รู้จัก MMD/);
 assert.equal(next.first_contact_state.awaiting,"interest_form");
});
test("English interest asks country and residence, form completion enters owner review",()=>{
 const form=decide(event("Interested"),"note_only");assert.match(form.text,/Which country/);
 const done=decide(event("Alex, UK, visiting"),"note_only",{available:true,matrix:{payload_json:{first_contact_v2:form.first_contact_state}}});
 assert.equal(done.handoff_required,true);
 assert.equal(done.handoff_reason,"interest_form:owner_review");
});
test("payment and human handoff retain protected routing even with key or interest",()=>{
 for(const [text,intent] of [["🔑 สนใจ โอนเงินแล้ว","payment_slip"],["🔑","human_handoff"]]){
  assert.equal(decide(event(text),intent).guard_blocked,true);
 }
});
