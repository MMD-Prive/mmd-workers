// Kenji QA. One transient timeline per proof. No env, persistence, sender or permission API.
import { classifyPaymentOpsRoute } from "../../../shared/payment-intelligence.mjs";
import { membershipReviewHint } from "../../../shared/line-membership-review.mjs";
import { resolveMemberEntitlements } from "../../../auth-worker/src/member-entitlement-resolver.js";
import { readMemberPresence } from "../../../telegram-worker/src/member-presence.js";

const home = "https://liff.line.me/2012247942-w3oDpgpB";
const discover = { label:"Discover MY MMD", uri:home, text:"ผมขอเชิญคุณยืนยันตัวตนล่วงหน้า เตรียมพบกับประสบการณ์ใหม่เร็ว ๆ นี้ครับ" };
const fields = ["phone","email","telegram"];
const missing = profile => fields.filter(k => !profile[k]?.verified || !profile[k]?.value);
const labels = { phone:"เบอร์โทร", email:"อีเมลสำหรับ Google Drive", telegram:"Telegram" };
const format = iso => new Intl.DateTimeFormat("th-TH",{timeZone:"Asia/Bangkok",dateStyle:"medium"}).format(new Date(iso));

export function reviewTimeline(proof, profile) {
  const route = classifyPaymentOpsRoute({amount_thb:proof.analysis.extraction.amount_thb});
  const hint = membershipReviewHint(proof,route,{deduped:proof.replay});
  const history = new Map();
  const once = (key,data={}) => { if (!history.has(key)) history.set(key,{key,...data}); };
  const line = (key,text,extra={}) => {
    if (proof.humanActive) return once("handoff",{channel:"HYPE"});
    once(key,{channel:"LINE OA private",text,...extra});
  };
  const review = reason => once("review-"+reason,{channel:"HYPE",reason});
  const amount = proof.analysis.extraction.amount_thb;
  const pkg = route.inference?.inferred_package_code;
  const matched = id => Boolean(id && id===proof.analysis.links.client);
  let grant, invite, joined=false, identityHold=false;
  if (hint && matched(profile.client)) {
    once("review",{channel:"HYPE",hint,amount,proof:proof.proofId,paidAt:proof.analysis.extraction.paid_at,
      missing:missing(profile),drive:profile.drive,telegram:profile.presence,admin:"/internal/admin/payments?proof_id="+encodeURIComponent(proof.proofId)+"&focus=verify"});
    line("received","ผมได้รับสลิป "+amount.toLocaleString("en-US")+" บาทแล้วครับ ยอดตรงกับ "+hint+" เบื้องต้น ขณะนี้รอตรวจสอบเงินเข้าครับ",
      {discover,update:missing(profile).map(k=>labels[k])});
  } else if (!proof.replay) review("check-purpose-or-duplicate");

  function active(g) {
    if (!g || g.capability!==({standard:"private_standard",premium:"private_premium",mmd_member:"public_member",elite:"elite",red_card:"red_card"})[pkg] || !matched(g.client) || g.package_code!==pkg || !g.capability || g.blocked) return false;
    const state=resolveMemberEntitlements([g],{now:proof.now});
    return !state.member_blocked && state.capability_state.active.includes(g.capability);
  }
  function receive(event) {
    if (!hint || !matched(profile.client)) return;
    if (event.type==="tick") {
      if (!grant && event.minutes>=15) once("remind",{channel:"HYPE",proof:proof.proofId});
      return;
    }
    if (event.type==="profile") {
      if (!matched(event.client) || !event.lineVerified || grant) return review("identity");
      for (const k of fields) {
        const v=event.changes[k];
        if (!v) continue;
        if (!v.verified || !v.value) {identityHold=true;review("verify-"+k);continue;}
        if (k==="email" && profile.email?.value && profile.email.value!==v.value) profile.drive="recheck";
        profile={...profile,[k]:v};
      }
      once("profile-checked",{missing:missing(profile)});
      return;
    }
    if (event.type!=="verified" || grant) return;
    const {bill,entitlement:g}=event;
    if (!matched(bill.client) || !bill.id || bill.proof!==proof.proofId || bill.status!=="paid" ||
        bill.proofStatus!=="verified" || bill.amount!==amount || bill.package_code!==pkg ||
        !["signup","renewal"].includes(bill.intent) || !bill.receipt || !bill.lineVerified ||
        bill.intent!==(route.inference.inferred_intent==="renewal"?"renewal":"signup"))
      return review("payment");
    if (identityHold || missing(profile).length) return review("profile");
    if (!active(g) || g.bill!==bill.id || !g.start_at || !g.expire_at ||
        (bill.intent==="renewal" && !(Date.parse(g.expire_at)>Date.parse(bill.previousExpiry)))) return review("entitlement");
    grant=g;
    once("verified",{intent:bill.intent});
    const renew=bill.intent==="renewal";
    line("receipt","ผมตรวจสอบยอดเรียบร้อยแล้วครับ "+(renew?"ต่ออายุสมาชิกแล้ว":"ยินดีต้อนรับครับ")+
      " · "+format(g.start_at)+" ถึง "+format(g.expire_at),{receipt:bill.receipt,amount,bonusDays:g.bonusDays,
      account:{label:["standard","premium"].includes(pkg)?"MY SĪGIL":"MY MMD",uri:home},status:home+"?intent=status"});
    if (g.driveLayer && g.driveLayer!==pkg) review("drive-layer");
    else if (g.driveLayer) {
      if (!["present","absent"].includes(profile.drive)) review("drive");
      else {
        once(profile.drive==="present"?"retain-drive":"grant-drive",{layer:g.driveLayer});
        line("drive","เปิด Google Drive ด้วยอีเมลที่ยืนยันแล้วครับ",{uri:"https://drive.example.invalid/"+g.driveLayer});
      }
    }
    const visible=g.models.filter(m=>m.approved && m.package_code===pkg && (!renew || m.isNew));
    const services=g.services.filter(s=>s.package_code===pkg && s.approved).map(s=>s.label);
    if (!renew) line("rules","กรุณารักษาความเป็นส่วนตัว ไม่บันทึกหรือส่งต่อข้อมูลสมาชิกและภาพในกลุ่มครับ",
      {booking:"เลือกโปรไฟล์ ระบุวันเวลาและบริการ แล้วรอผมยืนยันรายละเอียดก่อนโอนมัดจำครับ"});
    line(renew?"new-faces":"welcome",renew?"ยินดีต้อนรับกลับครับ ผมรวบรวมโปรไฟล์ใหม่ที่คุณเข้าดูได้ไว้ให้แล้วครับ":"ผมขอแนะนำบริการและโปรไฟล์ที่คุณเข้าดูได้ครับ",
      {services,models:visible.map(m=>m.label),uri:home});
  }
  async function telegram(status,request) {
    if (!grant || !grant.room || joined) return;
    const room=grant.room, id=profile.telegram.value;
    if (!["standard","premium"].includes(room) || room!==pkg || grant.telegramId!==id) return review("binding");
    const result=await readMemberPresence({room,telegram_user_id:id},
      {TELEGRAM_BOT_TOKEN:"fixture",["TELEGRAM_"+room.toUpperCase()+"_GROUP_ID"]:"fixture"},
      async ()=>Response.json({ok:true,result:{status}}));
    const current=result.body.telegram_status;
    if (["creator","administrator","member"].includes(current)) {joined=true;return once("retain-telegram");}
    if (current!=="left") return review("telegram");
    if (!request && !invite) {
      invite={room,id,nonce:"fixture-"+proof.proofId,expires:proof.now+600000};
      line("invite","ขอเข้ากลุ่มด้วยบัญชี Telegram ที่ยืนยันไว้ครับ",{uri:"https://invite.example.invalid/"+invite.nonce});
      return;
    }
    if (!request) return;
    const fresh=request.entitlement;
    if (!invite || request.room!==room || request.id!==id || request.nonce!==invite.nonce ||
        !(request.now>=proof.now && request.now<invite.expires) || !active(fresh) ||
        !(Date.parse(fresh.expire_at)>request.now) || fresh.room!==room || fresh.telegramId!==id ||
        fresh.bill!==grant.bill || proof.humanActive) return review("join");
    joined=true;
    once("approveChatJoinRequest",{room});
  }
  return {receive,telegram,events:()=>[...history.values()]};
}
