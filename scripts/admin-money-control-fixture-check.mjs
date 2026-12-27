import assert from 'node:assert/strict';
const {handlePaymentReviewRequest} = await import(process.argv[2]);
import fixture,{FIXTURE_BASE,FIXTURE_TABLES,cases} from '../money-control-3372-staging/fixtures.mjs';
globalThis.fetch=()=>{throw Error('unexpected network request')};
const env={...FIXTURE_TABLES,AIRTABLE_BASE_ID:FIXTURE_BASE,AIRTABLE_API_KEY:'offline-fixture',AIRTABLE_HTTP:{fetch(req){assert.equal(req.method,'GET');return fixture.fetch(req)}}};
const req=new Request('https://offline.invalid/v1/admin/payments/review-queue?include_context=1');
assert.equal((await handlePaymentReviewRequest(req,env)).status,401);
const response=await handlePaymentReviewRequest(req,env,{id:'owner',role:'owner'}); assert.equal(response.status,200);
const {items}=await response.json();
for(const c of cases){
 const r=items.find(i=>i.proof_id===c.id);assert.ok(r);
 assert.deepEqual([r.customer_display_state,r.verified_customer_display,r.verified_membership_status,r.status],[c.state,c.name,c.status,'pending']);
 console.log(c.channel,c.state,'passed');
}
