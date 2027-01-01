import { reviewTimeline } from "./post-payment-concierge.mjs";
import { runSignup22PostPaymentCheck } from "./post-payment-projection-3943.mjs";
import { BUILT_IN_PRICES } from "../../../shared/membership-promotions.mjs";
import { PUBLIC_RENEWALS } from "../../../shared/public-renewal.mjs";
import { PUBLIC_MEMBERSHIP_CATALOG } from "../../../shared/payment-intelligence.mjs";

const verified=value=>({verified:true,value});
const now=Date.parse("2027-01-01T10:30:00Z");
const client="fixture-client",id="12345678";
const profileEvent={type:"profile",client,lineVerified:true,changes:{phone:verified("fixture"),email:verified("member@example.invalid"),telegram:verified(id)}};
const capability={premium:"private_premium",standard:"private_standard",mmd_member:"public_member",elite:"elite",red_card:"red_card"};

function sample(pkg="premium",intent="signup") {
  const renew=intent==="renewal", room=["standard","premium"].includes(pkg)?pkg:null;
  const amount=BUILT_IN_PRICES[intent][pkg] ?? (renew?PUBLIC_RENEWALS[pkg].regular_thb:PUBLIC_MEMBERSHIP_CATALOG[pkg].amount_thb);
  const proof={proofId:"qa4035-"+pkg+"-"+intent,sourceType:"user",sourceContext:"direct_user_image_without_context",now,
    analysis:{customer:{status:"matched"},links:{client},classification:{image_class:"bank_transfer_slip"},
      proof_precheck:{status:"clear"},job_correlation:{status:"unresolved",candidate_count:0},
      canonical_payment:{status:"unresolved",reason:"explicit_session_or_exact_duplicate_required"},
      payment_intelligence:{tracking_kind:"unresolved_payment"},extraction:{amount_thb:amount,paid_at:"2027-01-01T17:23:00+07:00"}}};
  const profile={client,...(renew?profileEvent.changes:{}),presence:renew?"member":"left",drive:renew?"present":"absent"};
  const bill={client,id:"qa-bill",proof:proof.proofId,status:"paid",proofStatus:"verified",amount,package_code:pkg,intent,
    receipt:"https://receipt.example.invalid/qa4035",lineVerified:true,previousExpiry:"2027-01-15"};
  const entitlement={client,bill:bill.id,package_code:pkg,capability:capability[pkg],status:"active",start_at:renew?"2026-01-15":"2027-01-01",
    expire_at:renew?"2028-01-15":(["premium","elite"].includes(pkg)?"2029-01-01":"2028-01-01"),bonusDays:0,
    room,telegramId:id,driveLayer:room,models:[{label:"QA New",package_code:pkg,isNew:true,approved:true},
      {label:"QA Existing",package_code:pkg,approved:true},{label:"hidden",package_code:pkg,isNew:true,approved:false},
      {label:"wrong",package_code:"other",isNew:true,approved:true}],
    services:[{label:"เพื่อนรับประทานอาหาร",package_code:pkg,approved:true}]};
  const join={room,id,nonce:"fixture-"+proof.proofId,now:now+5000,entitlement};
  return {proof,profile,paid:{type:"verified",bill,entitlement},join};
}
function expect(ok,key){if(!ok)throw Error("QA4035 "+key);}
export async function runConciergeCheck(){
  const baseline=await runSignup22PostPaymentCheck();
  const cases=[],guards=[];
  for(const pkg of Object.keys(capability))for(const intent of ["signup","renewal"]){
    const f=sample(pkg,intent), t=reviewTimeline(f.proof,f.profile);
    const renew=intent==="renewal", room=f.join.room;
    const has=k=>t.events().some(a=>a.key===k);
    const ack=t.events().find(a=>a.key==="received");
    expect(ack?.update.length===(renew?0:3)&&ack.discover.uri.endsWith("w3oDpgpB"),"discover");
    t.receive({type:"tick",minutes:14});expect(!has("remind"),"early");
    t.receive({type:"tick",minutes:15});t.receive({type:"tick",minutes:30});
    expect(has("remind")&&!has("receipt")&&!has("invite"),"pending");
    if(!renew)t.receive(profileEvent);
    t.receive(f.paid);await t.telegram(f.profile.presence);
    if(room&&!renew)await t.telegram("left",f.join);
    expect(has("receipt")&&has(renew?"new-faces":"rules")&&has("rules")!==renew,"verified");
    const card=t.events().find(a=>a.key===(renew?"new-faces":"welcome"));
    expect(card.services.length===1&&card.models.join(",")===(renew?"QA New":"QA New,QA Existing"),"catalog");
    if(room)expect(has(renew?"retain-drive":"grant-drive")&&has(renew?"retain-telegram":"approveChatJoinRequest")&&has("invite")!==renew,"access");
    else expect(!has("invite")&&!has("drive"),"no-unassigned-access");
    const snapshot=JSON.stringify(t.events());
    t.receive(f.paid);await t.telegram("left",f.join);
    expect(JSON.stringify(t.events())===snapshot,"replay");
    cases.push({pkg,intent,steps:pkg==="premium"?t.events():t.events().map(e=>e.key)});
  }
  for(const [key,change] of Object.entries({
    pending:f=>f.paid.bill.proofStatus="pending",unpaid:f=>f.paid.bill.status="pending",
    wrongBill:f=>f.paid.bill.proof="other",wrongAmount:f=>f.paid.bill.amount++,wrongClient:f=>f.paid.bill.client="other",
    unverified:f=>f.paid.bill.lineVerified=false,blocked:f=>f.paid.entitlement.blocked=true,
    expired:f=>f.paid.entitlement.expire_at="2026-12-01",wrongTier:f=>f.paid.entitlement.package_code="standard",
    duplicate:f=>f.proof.analysis.proof_precheck.status="duplicate",job:f=>f.proof.analysis.links.session="other",
    redelivery:f=>f.proof.replay=true,missing:()=>{},wrongProfile:f=>f.profile.client="other",
  })){
    const f=sample();change(f);
    const t=reviewTimeline(f.proof,f.profile);
    if(key!=="missing")t.receive(profileEvent);
    t.receive(f.paid);await t.telegram("left");await t.telegram("left",f.join);
    expect(!t.events().some(e=>["receipt","verified","invite","grant-drive","approveChatJoinRequest"].includes(e.key)),key);
    guards.push(key);
  }
  for(const key of ["wrongRoom","otherAccount","expiredInvite","wrongInvite","revoked","kicked","unknown","restricted","human","changedEmail","rejoin"]){
    const f=sample("premium","renewal");
    f.proof.humanActive=key==="human";
    const t=reviewTimeline(f.proof,f.profile);
    if(key==="changedEmail")t.receive({...profileEvent,changes:{email:verified("changed@example.invalid")}});
    t.receive(f.paid);
    const status=["kicked","unknown","restricted"].includes(key)?key:"left";
    await t.telegram(status);
    if(key==="wrongRoom")f.join.room="black";
    if(key==="otherAccount")f.join.id="00000";
    if(key==="expiredInvite")f.join.now+=600000;
    if(key==="wrongInvite")f.join.nonce="other";
    if(key==="revoked")f.join.entitlement={...f.join.entitlement,status:"revoked"};
    await t.telegram(status,f.join);
    const has=k=>t.events().some(e=>e.key===k);
    if(key==="changedEmail")expect(has("review-drive")&&!has("drive"),key);
    else expect(has("approveChatJoinRequest")===(key==="rejoin"),key);
    if(status!=="left")expect(!has("invite"),key);
    if(key==="human")expect(!t.events().some(e=>e.channel==="LINE OA private"),key);
    guards.push(key);
  }
  return {ok:baseline.ok,simulation:true,baseline:baseline.approved_packages,cases,guards};
}
