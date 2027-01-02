import {test} from "node:test";
import assert from "node:assert/strict";
import {handlePaymentReviewRequest} from "../src/payment-review-runtime.js";
import {fixture} from "./owner-receive-fixture.mjs";

async function review(f,reason,decision="reject"){
  const body={decision,proof_id:f.proof.fields.proof_id,reason,idempotency_key:"reason_"+Math.random().toString(36).slice(2)};
  const res=await handlePaymentReviewRequest(new Request("https://example.invalid/v1/admin/payments/review",
    {method:"POST",body:JSON.stringify(body)}),f.env,{role:"owner",id:"fixture"});
  return {status:res.status,body:await res.json()};
}

const blank={
  "empty":"", "spaces":" ".repeat(10), "tabs and newlines":"\t\n\t\n\t\n",
  "no-break spaces":"\u00a0".repeat(6), "ideographic spaces":"\u3000".repeat(6),
  "control characters":"\u0001".repeat(6), "zero-width spaces":"\u200b".repeat(6),
  "variation selectors":"\ufe0f".repeat(6),
  "combining grapheme joiners":"\u034f".repeat(6),
  "Hangul fillers":"\u3164".repeat(6),
  "zero-width joiners and direction marks":"\u200d\u200e\u200f\u2060\ufeff\u200d",
  "invisible padding around short text":"\u200b\u200bab\u0001\u0001",
};
for(const decision of ["approve","issue","reject"]){
  for(const [name,reason] of Object.entries(blank)){
    test(`${decision}: ${name} is not a reason`,async()=>{
      const f=fixture();const r=await review(f,reason,decision);
      assert.equal(r.status,400);assert.equal(r.body.error,"admin_reason_required");
      assert.deepEqual(f.writes,[]);assert.deepEqual(f.payments,[]);
    });
  }
}
for(const decision of ["approve","issue","reject"]){
  test(`${decision}: real Thai and short reasons still pass the reason check`,async()=>{
    for(const reason of ["สลิปไม่ตรงยอด","ยอดเงินเข้าแล้ว","ab cd","ยอดไม่ตรง\u200b","รับคำ","ยืน\u034fยัน\uFE0Fแล้ว"]){
      const f=fixture();const r=await review(f,reason,decision);
      assert.notEqual(r.body.error,"admin_reason_required",`${decision} ${JSON.stringify(reason)}`);
    }
  });
}
