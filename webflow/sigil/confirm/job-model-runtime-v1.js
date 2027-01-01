/*!
 * Job Model — runtime v1 (footer)
 * Source of truth for the Webflow inline footer scripts of /sigil/confirm/job-model: direct-private first-job gate (must run first),
 * confirm runtime v15.1, current-photo, work navigation. TH/EN interface; order preserved.
 */
/* script: mmd-direct-private-first-job-gate-v1 */
(()=>{"use strict";if(window.__mmdDirectPrivateFirstJobGateV1)return;window.__mmdDirectPrivateFirstJobGateV1=!0;const c=window.fetch.bind(window),y="https://mmdbkk.com/v1/model/direct-job-gate/status",j="/v1/confirm/details",E="https://miniapp.line.me/2010864854-N34SgCqq/",x=15e3,h="mmd_dfjg_reentry_at",S=180*1e3;let l=null;const a=e=>String(e??"").trim(),_=()=>{const e=a(new URL(location.href).searchParams.get("lang")||document.documentElement.lang||"th").toLowerCase();return /^en(?:-|$)/.test(e)?"en":"th"};function b(e){return"/sigil/confirm/job-model?t="+encodeURIComponent(e)}function f(e){const r=new URL(E);return r.searchParams.set("handoff","job-confirmed"),r.searchParams.set("return_to",b(e)),r.searchParams.set("lang",_()),r.toString()}function M(e,r){m(({en:"Verify with the assigned LINE account, then return here to accept the job and send your ETA.",zh:"请用接单的 LINE 账号验证，再返回此页接单并发送 ETA。"})[_()]||"ยืนยัน LINE ด้วยบัญชีที่รับงาน แล้วกลับมาที่หน้านี้เพื่อรับงานและแจ้งเวลาเดินทาง (ETA)",r||"model_session_required",f(e));return false}function w(){if(document.getElementById("mmd-direct-private-first-job-gate-style"))return;const e=document.createElement("style");e.id="mmd-direct-private-first-job-gate-style",e.textContent=`
      .mmd-dfjg{position:fixed;inset:0;z-index:2147483000;background:#080808;color:#f8f3ea;font-family:"LINE Seed Sans TH","Noto Sans Thai",-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;display:grid;place-items:center;padding:max(18px,env(safe-area-inset-top)) 16px max(18px,env(safe-area-inset-bottom))}
      .mmd-dfjg__card{width:min(100%,480px);border:1px solid rgba(224,190,112,.28);border-radius:24px;background:linear-gradient(180deg,rgba(255,255,255,.055),rgba(255,255,255,.018)),#11100f;padding:24px;box-shadow:0 28px 90px rgba(0,0,0,.48)}
      .mmd-dfjg__k{margin:0 0 10px;color:#d9b969;font-size:10px;font-weight:850;letter-spacing:.14em}
      .mmd-dfjg h1{margin:0;color:#fff3c7;font-size:clamp(27px,8vw,38px);line-height:1.05;letter-spacing:-.035em}
      .mmd-dfjg p{margin:14px 0 0;color:#ded7cd;font-size:14px;line-height:1.7}
      .mmd-dfjg__btn{display:flex;align-items:center;justify-content:center;min-height:50px;margin-top:22px;border-radius:14px;background:linear-gradient(135deg,#efd58d,#c79d48);color:#171109;text-decoration:none;font-size:14px;font-weight:900}
      .mmd-dfjg__state{margin-top:10px;color:#9f978c;font-size:11px;line-height:1.45}
    `,document.head.appendChild(e)}function N(e,r){const t=new URL(e.rules_url||"/rules/model/private/job-day","https://mmdbkk.com");return t.searchParams.set("lang",_()),t.searchParams.set("source","direct_first_job"),t.searchParams.set("rules_version",e.rules_version||"job-day-v2"),t.searchParams.set("t",r),e.job_id&&t.searchParams.set("job_id",e.job_id),t.searchParams.set("return_to",b(r)),t.pathname+t.search}
function gateLanguage(card) {
  // The modal covers the page switcher. Reopen the same signed link in the other language.
  const link = document.createElement("a");
  const url = new URL(location.href);
  const lang = _() === "en" ? "th" : "en";
  url.searchParams.set("lang", lang);
  link.href = url.pathname + url.search + url.hash;
  link.lang = lang;
  link.referrerPolicy = "no-referrer";
  link.textContent = lang === "en" ? "English" : "ภาษาไทย";
  link.style.cssText = "display:inline-block;padding:10px 0;color:#efd58d;text-decoration:underline";
  card.prepend(link);
}
function I(e,r){w();let t=document.querySelector("[data-mmd-direct-first-job-gate]");t||(t=document.createElement("section"),t.className="mmd-dfjg",t.setAttribute("data-mmd-direct-first-job-gate","1"),t.setAttribute("role","dialog"),t.setAttribute("aria-modal","true"),t.innerHTML=`
        <div class="mmd-dfjg__card">
          <p class="mmd-dfjg__k">${_()==="en"?"DIRECT PRIVATE JOB · FIRST TIME":"งานส่วนตัวครั้งแรก"}</p>
          <h1>${_()==="en"?"Before your first job":"ก่อนดูรายละเอียดงานแรก"}</h1>
          <p>${_()==="en"?"This job comes directly from MMD. Please read the job-day guide before viewing the details.":"งานนี้เป็นงานโดยตรงจาก MMD<br>กรุณาอ่านกติกาวันทำงานก่อนเปิดรายละเอียดงาน"}</p>
          <p>${_()==="en"?"The guide covers timing, meeting points, travel, status updates and how to contact MMD.":"กติกานี้ช่วยให้เข้าใจเรื่องเวลา สถานที่ การเดินทาง การอัปเดตสถานะ และวิธีติดต่อ MMD ระหว่างวันงาน"}</p>
          <a class="mmd-dfjg__btn" data-mmd-read-job-day-rules>${_()==="en"?"Read the first-job guide":"กดอ่าน ทำครั้งแรก"}</a>
          <div class="mmd-dfjg__state">${_()==="en"?"Identity verified. Acknowledge the guide to view this job.":"ยืนยันตัวตนแล้ว · ยังไม่เปิดรายละเอียดงานจนกว่าจะรับทราบกติกา"}</div>
        </div>`,gateLanguage(t.firstElementChild),document.body.appendChild(t));const n=t.querySelector("[data-mmd-read-job-day-rules]");n&&(n.href=N(e,r))}function m(e,r,t){w();let n=document.querySelector("[data-mmd-direct-first-job-gate]");n||(n=document.createElement("section"),n.className="mmd-dfjg",n.setAttribute("data-mmd-direct-first-job-gate","1"),n.setAttribute("role","alert"),document.body.appendChild(n)),n.setAttribute("data-mmd-gate-state","blocked");const o=document.createElement("div");o.className="mmd-dfjg__card";const i=document.createElement("p");i.className="mmd-dfjg__k",i.textContent="MY MODEL";const u=document.createElement("h1");u.textContent=(_()==="en"?"Verify your identity to view this job":"ยืนยันตัวตนเพื่อดูงาน");const g=document.createElement("p");if(g.textContent=e||(_()==="en"?"We could not verify access. Reopen this link in LINE.":"ระบบยังตรวจสิทธิ์ของงานนี้ไม่ครบ กรุณาเปิดลิงก์ผ่าน LINE อีกครั้ง"),o.append(i,u,g),gateLanguage(o),t){const d=document.createElement("a");d.className="mmd-dfjg__btn",d.href=t,d.referrerPolicy="no-referrer",d.textContent=({en:"Verify with LINE",zh:"通过 LINE 验证"})[_()]||"ยืนยันตัวตนผ่าน LINE",o.appendChild(d)}const s=document.createElement("a");s.className="mmd-dfjg__btn",s.href=location.pathname+location.search,s.textContent=(_()==="en"?"Try again":"ลองใหม่"),s.style.background="transparent",s.style.border="1px solid rgba(224,190,112,.4)",s.style.color="#efd58d",o.appendChild(s);const p=document.createElement("div");p.className="mmd-dfjg__state",p.textContent=`${_()==="en"?"Reference for MMD":"รหัสอ้างอิงสำหรับแจ้ง MMD"}: MC-G-${a(r||"gate_blocked").replace(/[^a-z0-9_]/gi,"").slice(0,60)}`,o.appendChild(p),n.replaceChildren(o);try{console.warn("[mmd-direct-first-job-gate]",{code:a(r)})}catch{}}async function T(e){const r=typeof AbortController=="function"?new AbortController:null;let t=null;const n=c(y,{method:"POST",credentials:"include",cache:"no-store",headers:{"content-type":"application/json",accept:"application/json"},body:JSON.stringify({t:e}),signal:r?.signal});n.catch(()=>{});const o=new Promise((i,u)=>{t=setTimeout(()=>{try{r?.abort()}catch{}u(new Error("direct_job_gate_timeout"))},x)});try{return await Promise.race([n,o])}catch(i){throw new Error(a(i?.message)==="direct_job_gate_timeout"?"direct_job_gate_timeout":"direct_job_gate_network")}finally{clearTimeout(t)}}async function P(e){let r;try{r=await T(e)}catch(n){throw m((_()==="en"?"Check your connection and try again.":"เชื่อมต่อระบบตรวจสิทธิ์งานไม่ได้ กรุณาเช็กอินเทอร์เน็ตแล้วกดลองใหม่"),n.message),n}const t=await r.json().catch(()=>({}));if(r.status===401&&/^model_session_(required|invalid|expired)$/.test(a(t.error)))throw M(e,a(t.error))?new Error("model_identity_reentry"):new Error(a(t.error));if(!r.ok||t.ok!==!0)throw m((_()==="en"?"We could not check the first-job requirements. Reopen this job in LINE.":"ระบบยังตรวจ First Direct Job Gate ไม่ครบ กรุณาเปิดงานผ่าน LINE อีกครั้ง"),a(t.error)||`http_${r.status}`),new Error(a(t.error)||"direct_job_gate_unavailable");return typeof CustomEvent=="function"&&window.dispatchEvent&&window.dispatchEvent(new CustomEvent("mmd:model-job-brand",{detail:t})),t.applies!==!0||t.required!==!0?!0:(I(t,e),!1)}async function k(e,r){try{if(e instanceof Request)return await e.clone().json();if(typeof r?.body=="string")return JSON.parse(r.body)}catch{}return null}window.fetch=async function(e,r){let t;try{t=new URL(e instanceof Request?e.url:e,location.href)}catch{return c(e,r)}if(t.pathname!==j)return c(e,r);const n=await k(e,r);if(a(n?.expected_role).toLowerCase()!=="model"||!a(n?.t)||(l||(l=P(a(n.t)).catch(i=>{throw l=null,i})),await l))return c(e,r);throw new Error("job_day_rules_required")}})();
;
/* script: mmd-model-confirm-runtime-v15-1 */
(()=>{"use strict";const X="mmd-model-confirm-v15",ge="/sigil/confirm/job-model";function he(){if((window.location.pathname.replace(/\/+$/,"")||"/")!==ge||!document.body||document.querySelector("[data-mmd-model-confirm-fallback]"))return;const S=document.createElement("div");S.setAttribute("data-mmd-model-confirm-fallback","1"),S.setAttribute("role","alert"),S.style.cssText="margin:24px 16px;padding:18px;border:1px solid rgba(217,185,105,.4);border-radius:16px;background:#11100f;color:#f8f3ea;font:14px/1.6 -apple-system,BlinkMacSystemFont,'Noto Sans Thai',sans-serif";const en=/^en(?:-|$)/i.test(new URL(location.href).searchParams.get("lang")||document.documentElement.lang);const j=document.createElement("strong");j.textContent=en?"Can’t open this page yet":"ยังเปิดหน้ายืนยันงานไม่ได้";const D=document.createElement("p");D.style.margin="8px 0 0",D.textContent=(en?"Please reopen the link or send this code to MMD":"กรุณาเปิดลิงก์อีกครั้ง หรือส่งรหัสนี้ให้ MMD")+": MC-ROOT-missing",S.appendChild(j),S.appendChild(D),document.body.appendChild(S),console.warn("[mmd-model-confirm]",{code:"root_missing"})}function ee(){const f=document.getElementById(X);if(!f){he();return}if(f.dataset.i18nReady)return;const S="https://sigil.mmdbkk.com",j="mmd_sigil_lang",D=new URL(window.location.href).searchParams,q=D.get("t")||"",ye=e=>{try{return window.localStorage?.getItem(e)||""}catch{return""}},be=(e,n)=>{try{window.localStorage?.setItem(e,n)}catch{}};f.dataset.i18nReady="1";const te=Object.freeze({th:{loadingPill:"กำลังโหลดรายละเอียด",title:"ยืนยันรับงาน",introKicker:"คืนนี้ในกรุงเทพ",intro:"เช็กเวลา สถานที่ และยอดเงินถึงตัวก่อนรับงานนะครับ",payout:"ยอดเงินถึงตัว",payoutKicker:"ยอดถึงตัว",payoutBreakdown:"แยกตามรูปแบบงาน",standardRate:"เรทอ้างอิง",jobAdjustment:"เพิ่มเฉพาะงานนี้",payoutMissingWarning:"ยังไม่พบเรทถึงตัว Model — ขอให้ MMD ระบุเรทก่อนกดยืนยัน",details:"รายละเอียดงาน",client:"ลูกค้า",job:"งาน",date:"วัน",time:"เวลา",location:"สถานที่",map:"เปิด Google Maps ↗",remark:"บรีฟจาก MMD",briefMissing:"ยังไม่มีข้อมูลบรีฟ",meeting:"จุดนัดพบ",readyKicker:"พร้อมสำหรับคืนนี้?",loadingStatus:"กำลังโหลดรายละเอียดงาน…",retry:"ลองใหม่",check:"ผมตรวจสอบรายละเอียดและพร้อมรับงานนี้",confirm:"ยืนยันรับงาน",successKicker:"✓ พร้อม",successTitle:"ยืนยันเรียบร้อยแล้ว",successText:"เช็กเวลาและสถานที่อีกครั้ง แล้วกดแจ้งการเดินทางเมื่อพร้อมครับ",dashboard:"ไปที่ Model Dashboard",readyPill:"รอยืนยัน",badLinkPill:"เปิดลิงก์ไม่ได้",badLinkStatus:"ลิงก์นี้ไม่สมบูรณ์ กรุณาขอลิงก์ใหม่จาก MMD",detailErrorPill:"เปิดรายละเอียดไม่ได้",detailErrorStatus:"ยังเปิดรายละเอียดงานไม่ได้ กรุณาลองใหม่",confirming:"กำลังยืนยัน…",confirmed:"ยืนยันแล้ว",confirmError:"ยังยืนยันไม่ได้ กรุณาลองอีกครั้ง",checkFirst:"กรุณาติ๊ก ✓ ว่าตรวจรายละเอียดแล้ว ก่อนกดยืนยันรับงาน",alreadyPill:"รับทราบแล้ว",alreadyTitle:"รับทราบแล้ว",alreadyText:"คุณยืนยันงานนี้ไว้เรียบร้อยแล้ว ไม่ต้องกดซ้ำ เช็กเวลาและสถานที่อีกครั้งก่อนออกเดินทางครับ",expiredStatus:"ลิงก์นี้หมดอายุแล้ว กรุณาขอลิงก์ใหม่จาก MMD",replacedStatus:"ลิงก์นี้ถูกแทนที่ด้วยลิงก์ใหม่แล้ว กรุณาเปิดลิงก์ล่าสุดที่ MMD ส่งให้",sessionMissingStatus:"ไม่พบงานนี้ในระบบ กรุณาแจ้ง MMD พร้อมรหัสอ้างอิงด้านล่าง",changePendingStatus:"MMD กำลังอัปเดตรายละเอียดงานนี้ กรุณารอสักครู่แล้วลองใหม่",detailsChangedStatus:"รายละเอียดงานเพิ่งถูกอัปเดต กรุณาตรวจรายละเอียดใหม่แล้วกดยืนยันอีกครั้ง",networkStatus:"เชื่อมต่อไม่ได้ กรุณาเช็กอินเทอร์เน็ตแล้วลองใหม่",timeoutStatus:"ระบบตอบช้ากว่าปกติ กรุณาลองใหม่",confirmUnknownStatus:"ยังตรวจผลการรับงานไม่ได้ กรุณาตรวจสถานะงานกับ MMD ก่อนกดยืนยันซ้ำ",temporaryStatus:"ระบบขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง",reentryStatus:"กำลังเปิดใน LINE เพื่อยืนยันตัวตน…",refLabel:"รหัสอ้างอิงสำหรับแจ้ง MMD"},en:{loadingPill:"Loading details",title:"Confirm this job",introKicker:"TONIGHT IN BANGKOK",intro:"Check the time, location and payout before you accept.",payout:"Rate to you",payoutKicker:"YOUR PAYOUT",payoutBreakdown:"Rate breakdown",standardRate:"Reference rate",jobAdjustment:"Extra for this job",payoutMissingWarning:"Model payout is not available yet — ask MMD to set the payout before confirming.",details:"Job details",client:"Client",job:"Job",date:"Date",time:"Time",location:"Location",map:"Open Google Maps ↗",remark:"Brief from MMD",briefMissing:"No brief has been added yet.",meeting:"Meeting point",readyKicker:"READY FOR TONIGHT?",loadingStatus:"Loading job details…",retry:"Try again",check:"I’ve checked the details and I’m ready to accept.",confirm:"Confirm job",successKicker:"✓ READY",successTitle:"Confirmed",successText:"Check the time and location, then open My Console to update your ETA.",dashboard:"Go to Model Dashboard",readyPill:"Awaiting confirmation",badLinkPill:"Link unavailable",badLinkStatus:"This link is incomplete. Please request a new link from MMD.",detailErrorPill:"Details unavailable",detailErrorStatus:"We can’t load the job details right now. Please try again.",confirming:"Confirming…",confirmed:"Confirmed",confirmError:"Couldn’t confirm yet. Please try again.",checkFirst:"Please tick ✓ to confirm you reviewed the details, then tap Confirm.",alreadyPill:"Already confirmed",alreadyTitle:"Already confirmed",alreadyText:"You already confirmed this job. No need to confirm again — check the time and location before heading out.",expiredStatus:"This link has expired. Please request a new link from MMD.",replacedStatus:"This link was replaced by a newer one. Please open the latest link from MMD.",sessionMissingStatus:"We can’t find this job. Please send MMD the reference code below.",changePendingStatus:"MMD is updating this job’s details. Please wait a moment and try again.",detailsChangedStatus:"The job details were just updated. Please review them and confirm again.",networkStatus:"Can’t connect. Check your internet and try again.",timeoutStatus:"The system is slower than usual. Please try again.",confirmUnknownStatus:"The result is not confirmed. Check the job status with MMD before confirming again.",temporaryStatus:"Temporary system issue. Please try again.",reentryStatus:"Opening in LINE to verify it’s you…",refLabel:"Reference for MMD"},zh:{loadingPill:"正在加载详情",title:"确认接单",introKicker:"今晚 · 曼谷",intro:"出发前请确认时间、地点、工作详情和到手金额。",payout:"到手金额",payoutKicker:"到手金额",payoutBreakdown:"报酬明细",standardRate:"参考费率",jobAdjustment:"本次工作加价",payoutMissingWarning:"尚未设置 Model 到手金额 — 请先让 MMD 设置金额再确认接单。",details:"工作详情",client:"客户",job:"工作",date:"日期",time:"时间",location:"地点",map:"打开 Google Maps ↗",remark:"MMD 工作简报",briefMissing:"尚未添加工作简报。",meeting:"见面地点",readyKicker:"今晚准备好了吗？",loadingStatus:"正在加载工作详情…",retry:"重试",check:"我已核对工作详情，并确认可以接单。",confirm:"确认接单",successKicker:"✓ 已准备",successTitle:"已确认",successText:"出发前请确认时间和地点，然后打开行程通知。",dashboard:"前往 Model Dashboard",readyPill:"可以确认",badLinkPill:"链接不可用",badLinkStatus:"此链接不完整，请向 MMD 获取新链接。",detailErrorPill:"无法打开详情",detailErrorStatus:"暂时无法加载工作详情，请重试。",confirming:"正在确认…",confirmed:"已确认",confirmError:"暂时无法确认，请再试一次。",checkFirst:"请先勾选 ✓ 确认已核对详情，再点击确认接单。",alreadyPill:"已确认",alreadyTitle:"已确认",alreadyText:"你已确认过此工作，无需再次确认。出发前请再次确认时间和地点。",expiredStatus:"此链接已过期，请向 MMD 获取新链接。",replacedStatus:"此链接已被新链接取代，请打开 MMD 发送的最新链接。",sessionMissingStatus:"找不到此工作，请将下方参考编号发给 MMD。",changePendingStatus:"MMD 正在更新此工作详情，请稍候再试。",detailsChangedStatus:"工作详情刚刚更新，请重新核对后再次确认。",networkStatus:"无法连接，请检查网络后重试。",timeoutStatus:"系统响应较慢，请重试。",confirmUnknownStatus:"尚未确认处理结果，请先向 MMD 查询工作状态，再决定是否重新确认。",temporaryStatus:"系统暂时异常，请再试一次。",reentryStatus:"正在 LINE 中打开以验证身份…",refLabel:"MMD 参考编号"}}),ne={th:"th-TH",en:"en-US",zh:"zh-CN"},ae=e=>{const n=String(e||"").trim().toLowerCase();return n==="en"||n.startsWith("en-")?"en":"th"};let b=ae(D.get("lang")||ye(j)||"th"),K=null,N=!1,k=!1,M=!1,z=!1,B="",re="load",F="loadingStatus",W=!1,U="loadingPill",R="",G=!1,w="";const ke=2e4,l=e=>f.querySelector(e),g=()=>te[b]||te.th,Y=()=>ne[b]||ne.th,u=e=>String(e??"").trim(),t={pill:l("[data-m-pill]"),status:l("[data-m-status]"),retry:l("[data-m-retry]"),client:l("[data-m-client]"),type:l("[data-m-type]"),date:l("[data-m-date]"),time:l("[data-m-time]"),location:l("[data-m-location]"),vipRow:l("[data-m-vip-row]"),vip:l("[data-m-vip]"),map:l("[data-m-map]"),payoutCard:l("[data-m-payout-card]"),payout:l("[data-m-payout]"),check:l("[data-m-check]"),confirm:l("[data-m-confirm]"),success:l("[data-m-success]"),payWarn:l("[data-m-paywarn]"),feedback:null,diag:null};function we(){if(document.querySelector("style[data-mmd-model-i18n]"))return;const e=document.createElement("style");e.dataset.mmdModelI18n="1",e.textContent=`
      #mmd-model-confirm-v15 .mm15__tools{display:flex;align-items:center;justify-content:flex-end;gap:8px;flex-wrap:wrap}
      #mmd-model-confirm-v15 .mmd-lang{display:inline-flex;gap:2px;padding:3px;border:1px solid rgba(217,185,105,.22);border-radius:999px;background:rgba(0,0,0,.2)}
      #mmd-model-confirm-v15 .mmd-lang button{min-width:34px;min-height:28px;border:0;border-radius:999px;padding:0 8px;background:transparent;color:#aaa29a;font:900 10px/1 inherit;cursor:pointer}
      #mmd-model-confirm-v15 .mmd-lang button[aria-pressed="true"]{background:rgba(217,185,105,.13);color:#fff5b1;-webkit-text-fill-color:#fff5b1}
      #mmd-model-confirm-v15 .mm15__intro::before{content:attr(data-mmd-i18n-kicker)}
      #mmd-model-confirm-v15 .mm15__payout::before{content:attr(data-mmd-i18n-kicker)}
      #mmd-model-confirm-v15 .mm15__confirm::after{content:attr(data-mmd-i18n-kicker)}
      #mmd-model-confirm-v15 .mm15__success::before{content:attr(data-mmd-i18n-kicker)}
      html[lang="zh-CN"] #mmd-model-confirm-v15{font-family:"Noto Sans SC","PingFang SC","Microsoft YaHei","Noto Sans Thai","Inter",sans-serif}
      @media(max-width:560px){#mmd-model-confirm-v15 .mm15__header{align-items:flex-start}#mmd-model-confirm-v15 .mm15__tools{max-width:58%}}
      #mmd-model-confirm-v15 [data-m-confirm][aria-disabled="true"]{opacity:.62}
      #mmd-model-confirm-v15 [data-m-confirm][aria-busy="true"]{opacity:.8;cursor:progress}
      #mmd-model-confirm-v15 .mm15__feedback{margin:10px 0 0;font-size:13px;line-height:1.55;color:#ded7cd}
      #mmd-model-confirm-v15 .mm15__feedback.is-error{color:#ffb4a8}
      #mmd-model-confirm-v15 .mm15__diag{margin:8px 0 0;font-size:11px;line-height:1.45;color:#9f978c;word-break:break-all;user-select:all;-webkit-user-select:all}
      #mmd-model-confirm-v15 .is-attention{outline:2px solid #efd58d;outline-offset:4px;border-radius:10px}
    `,document.head.appendChild(e)}function Se(){if(l("[data-mmd-lang-switch]"))return;const e=document.createElement("div");e.className="mm15__tools";const n=document.createElement("div");n.className="mmd-lang",n.dataset.mmdLangSwitch="1",n.setAttribute("aria-label","Language"),[["th","TH"],["en","EN"]].forEach(([r,s])=>{const m=document.createElement("button");m.type="button",m.dataset.lang=r,m.textContent=s,n.appendChild(m)});const a=l(".mm15__header");a&&(e.appendChild(n),t.pill&&e.appendChild(t.pill),a.appendChild(e),n.addEventListener("click",r=>{const s=r.target.closest("button[data-lang]");s&&Pe(s.dataset.lang)}))}function x(e,n){const a=l(e);a&&(a.textContent=n)}function I(e,n,a){const r=l(e);r&&r.setAttribute(n,a)}function h(e,n=!1){F=e||"",W=!!e&&n;const a=e?g()[e]||e:"";t.status&&(t.status.textContent=a,t.status.classList.toggle("is-error",W),t.status.hidden=!a)}function y(e){f.dataset.mmdState=e}function H(e,n){return a=>(e?.parentNode?e.parentNode.insertBefore(a,e.nextSibling):(n||f).appendChild(a),a)}function xe(){if(t.feedback)return t.feedback;const e=document.createElement("p");return e.className="mm15__feedback",e.setAttribute("data-m-confirm-feedback","1"),e.setAttribute("role","status"),e.setAttribute("aria-live","polite"),e.hidden=!0,t.feedback=H(t.confirm||t.status)(e),t.feedback}function C(e,n=!1){R=e||"",G=!!e&&n;const a=xe(),r=e?g()[e]||e:"";a.textContent=r,a.classList.toggle("is-error",G),a.hidden=!r}function Ce(){if(t.diag)return t.diag;const e=document.createElement("p");return e.className="mm15__diag",e.setAttribute("data-m-diag","1"),e.hidden=!0,t.diag=H(t.feedback||t.status||t.confirm)(e),t.diag}function oe(){const e=Ce();e.textContent=w?`${g().refLabel}: ${w}`:"",e.hidden=!w,w?f.dataset.mmdDiag=w:delete f.dataset.mmdDiag}function E(e){w=e||"",oe()}function ie(){if(t.retry)return t.retry;const e=document.createElement("button");return e.type="button",e.setAttribute("data-m-retry","1"),e.className=t.confirm?.className||"",e.hidden=!0,e.textContent=g().retry,t.retry=H(t.status||t.confirm)(e),t.retry}function etaSession(){try{const e=q.split(".")[0]||"";if(!/^[A-Za-z0-9_-]{1,4096}$/.test(e))return"";const n=e.replace(/-/g,"+").replace(/_/g,"/")+"=".repeat((4-e.length%4)%4),a=Uint8Array.from(atob(n),s=>s.charCodeAt(0)),r=JSON.parse(new TextDecoder().decode(a));return typeof r?.session_id==="string"?r.session_id:""}catch{return""}}
function ve(){return etaSession().replace(/[^A-Za-z0-9_]/g,"").slice(-6)}
function bindTravel(details){
  // Navigation hint only. Console verifies ownership and the exact session.
  const id=etaSession()||details.session_id;
  if(typeof id==="string" && /^[A-Za-z0-9][A-Za-z0-9_.:-]{0,159}$/.test(id) &&
    (details.session_id==null||details.session_id===id)) f.dataset.etaSession=id;
  else delete f.dataset.etaSession;
}
const se="mmd_model_ack_receipts_v1",Me=new Set(["model_identity_reentry","confirmation_token_expired","confirmation_token_not_active","confirmation_token_record_mismatch","confirmation_token_record_invalid","confirmation_session_mismatch","confirmation_role_mismatch","confirmation_token_required","expected_role_required","confirmation_token_not_yet_valid","invalid_confirmation_token","invalid_confirmation_token_signature","invalid_confirmation_token_purpose","invalid_confirmation_token_subject","invalid_confirmation_token_lifetime","session_not_found","session_id_ambiguous","confirmation_change_pending","confirmation_details_changed_reload_required","timeout","network_error","airtable_request_failed","airtable_not_ready","confirmation_signing_not_ready","confirmation_token_store_not_ready","confirmation_ack_failed","invalid_response"]);function A(e){const n=u(e?.code||e?.message);return Me.has(n)?n:"confirmation_ack_failed"}function ce(e,n){const a=u(e?.receipt?.request_id||n?.receipt?.request_id),r=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(a)?a:"",s=Number(n?.status)||(e?200:0),m={schema:"mmd_model_ack_browser_receipt_v1",timestamp:new Date().toISOString(),request_id:r,status:s,code:n?A(n):"ok",outcome:n?n.receipt?.outcome==="unknown"||!s||s>=500||A(n)==="invalid_response"?"unknown":"rejected":"success"};try{const d=JSON.parse(window.sessionStorage?.getItem(se)||"[]"),p=Array.isArray(d)?d.slice(-9).filter(i=>i&&i.schema===m.schema).map(i=>({schema:m.schema,timestamp:/^\d{4}-\d\d-\d\dT[0-9:.]+Z$/.test(i.timestamp)?i.timestamp:"",request_id:/^[0-9a-f-]{36}$/i.test(i.request_id)?i.request_id:"",status:Number.isInteger(i.status)&&i.status>=0&&i.status<=599?i.status:0,code:i.code==="ok"?"ok":A({code:i.code}),outcome:["success","unknown","rejected"].includes(i.outcome)?i.outcome:"unknown"})):[];window.sessionStorage?.setItem(se,JSON.stringify([...p.slice(-9),m]))}catch{}return r}function J(e,n){const a=A(e),r=Number(e?.status)||0,s=new Date,m=`${String(s.getHours()).padStart(2,"0")}${String(s.getMinutes()).padStart(2,"0")}`,d=ve(),p=["MC",`${n==="confirm"?"A":"D"}${r||"000"}`,a,d||"nosess",m].join("-"),i=u(e?.receipt?.request_id);return/^[0-9a-f-]{36}$/i.test(i)?`${p} · ${i}`:p}const Ee=new Set(["confirmation_token_not_active","confirmation_token_record_mismatch","confirmation_token_record_invalid","confirmation_session_mismatch"]),Te=new Set(["confirmation_role_mismatch","confirmation_token_required","expected_role_required","confirmation_token_not_yet_valid"]);function de(e,n){const a=u(e?.code||e?.message)||"unknown",r=Number(e?.status)||0;return n==="confirm"&&(e?.receipt?.outcome==="unknown"||["timeout","network_error","invalid_response"].includes(a)||r>=500)?{key:"confirmUnknownStatus",error:!0,retry:!1,diag:!0}:a==="model_identity_reentry"?{key:"reentryStatus",error:!1,retry:!1,diag:!1}:a==="confirmation_token_expired"||r===410?{key:"expiredStatus",error:!0,retry:!1,diag:!0}:Ee.has(a)?{key:"replacedStatus",error:!0,retry:!1,diag:!0}:/^invalid_confirmation_token/.test(a)||Te.has(a)?{key:"badLinkStatus",error:!0,retry:!1,diag:!0}:a==="session_not_found"||a==="session_id_ambiguous"?{key:"sessionMissingStatus",error:!0,retry:!1,diag:!0}:a==="confirmation_change_pending"?{key:"changePendingStatus",error:!0,retry:!0,diag:!0}:a==="confirmation_details_changed_reload_required"?{key:"detailsChangedStatus",error:!0,retry:!0,diag:!0,reload:!0}:a==="timeout"?{key:"timeoutStatus",error:!0,retry:!0,diag:!0}:a==="network_error"?{key:"networkStatus",error:!0,retry:!0,diag:!0}:r>=500||/^airtable_|_unavailable$|_not_ready$/.test(a)?{key:"temporaryStatus",error:!0,retry:!0,diag:!0}:{key:n==="confirm"?"confirmError":"detailErrorStatus",error:!0,retry:!0,diag:!0}}function De(){return!!document.querySelector("[data-mmd-direct-first-job-gate]")}function le(e,n){try{console.warn("[mmd-model-confirm]",{stage:n,code:A(e),status:Number(e?.status)||0})}catch{}}function v(e){U=e||"",t.pill&&(t.pill.textContent=e?g()[e]||e:"")}
function syncJobTitle() {
  const html = document.documentElement;
  if (html.hasAttribute("data-mmd-neutral")) return;
  const brand = {private_model: "SĪGIL System", public_model: "MMD"}[html.dataset.modelJobBrand];
  document.title = (brand ? brand + " · " : "") + g().title;
}
// The head script sets the brand asynchronously after the initial render.
window.addEventListener("mmd:model-job-brand", syncJobTitle);
function V(){const e=g();document.documentElement.lang=b,syncJobTitle(),I("[data-mmd-lang-switch]","aria-label",b==="en"?"Language":"ภาษา"),be(j,b),f.querySelectorAll("[data-mmd-lang-switch] button[data-lang]").forEach(a=>{a.setAttribute("aria-pressed",a.dataset.lang===b?"true":"false")}),I(".mm15__intro","data-mmd-i18n-kicker",e.introKicker),I(".mm15__confirm","data-mmd-i18n-kicker",e.readyKicker),I(".mm15__success","data-mmd-i18n-kicker",e.successKicker),x(".mm15__intro h1",e.title),x(".mm15__intro p",e.intro),I(".mm15__payout","data-mmd-i18n-kicker",e.payoutKicker),x(".mm15__card h2",e.details);[t.client,t.type,t.date,t.time,t.location,t.vip].forEach((field,index)=>{const label=field?.previousElementSibling;if(label)label.textContent=[e.client,e.job,e.date,e.time,e.location,"VIP"][index]}),t.map&&(t.map.textContent=e.map),x(".mm15__payout > span",e.payout),t.payWarn&&(t.payWarn.textContent=e.payoutMissingWarning),t.retry&&(t.retry.textContent=e.retry),x(".mm15__check > span",e.check),t.confirm&&(t.confirm.textContent=M?e.confirmed:k&&N?e.confirming:e.confirm),x(".mm15__success > strong",z?e.alreadyTitle:e.successTitle),x(".mm15__success > span",z?e.alreadyText:e.successText),x(".mm15__success > a",e.dashboard),F&&h(F,W),U&&v(U),R&&C(R,G),w&&oe(),K&&pe(K,!1)}function Pe(e){b=ae(e),V();const n=new URL(window.location.href);n.searchParams.set("lang",b);const a=`${n.pathname}${n.search}${n.hash}`;try{window.history.replaceState(window.history.state,"",a)}catch{window.location.replace(a);return}f.dispatchEvent(new CustomEvent("mmd:sigil-language-change",{detail:{lang:b}}))}function O(e){const n=Number(e);return Number.isFinite(n)&&n>0?new Intl.NumberFormat(Y(),{maximumFractionDigits:0}).format(n)+" THB":"—"}function je(e){const n=u(e);if(!n)return"—";const a=new Date(n.length===10?n+"T00:00:00":n);return Number.isNaN(a.getTime())?n:a.toLocaleDateString(Y(),{day:"numeric",month:"short",year:"numeric"})}function me(e){const n=u(e);if(!n)return"";if(/^\d{2}:\d{2}$/.test(n))return n;const a=new Date(n);return Number.isNaN(a.getTime())?n:a.toLocaleTimeString(Y(),{hour:"2-digit",minute:"2-digit",hour12:!1})}function Ne(e,n){const a=me(e),r=me(n);return a&&r?`${a}–${r}`:a||r||"—"}const Ae=Object.freeze({private:"Private",public:"Public",exclusive:"Exclusive",standard:"Standard",premium:"Premium",vip:"VIP",straight:"Straight",gay:"Gay",pn:"PN",mk:"MK",gg:"GG",pk:"PK",burn:"Burn",kiss:"Kiss",live:"Live"});function Le(e){return u(e).split(/[:+,|]/).map(n=>n.trim()).filter(Boolean).map(n=>Ae[n.toLowerCase()]||n).join(" · ")||"—"}function qe(e,n,a,r){if(!e)return;let s=e.querySelector("[data-m-payout-breakdown]");const m=Array.isArray(a)?a.slice(0,8).map(o=>({label:u(o?.label).slice(0,40),amount_thb:Number(o?.amount_thb),standard_amount_thb:o?.standard_amount_thb==null?null:Number(o.standard_amount_thb),job_adjustment_thb:o?.job_adjustment_thb==null?null:Number(o.job_adjustment_thb)})).filter(o=>o.label&&Number.isFinite(o.amount_thb)&&o.amount_thb>0):[],d=m.length>0&&Math.abs(m.reduce((o,_)=>o+_.amount_thb,0)-r)<.01,p=m.every(o=>o.standard_amount_thb==null&&o.job_adjustment_thb==null||Number.isFinite(o.standard_amount_thb)&&Number.isFinite(o.job_adjustment_thb)&&Math.abs(o.standard_amount_thb+o.job_adjustment_thb-o.amount_thb)<.01);if(!d||!p){s&&(s.hidden=!0);return}if(!s){s=document.createElement("div"),s.setAttribute("data-m-payout-breakdown","1"),s.style.cssText="display:grid;gap:8px;padding:14px 0 4px;border-top:1px solid rgba(255,255,255,.12);margin-top:14px";const o=document.createElement("span");o.setAttribute("data-m-payout-breakdown-title","1"),o.style.cssText="font-size:12px;color:#c9bea9",s.appendChild(o);const _=document.createElement("div");_.setAttribute("data-m-payout-breakdown-rows","1"),_.style.cssText="display:grid;gap:6px",s.appendChild(_);const P=n?.parentNode;e.insertBefore(s,P&&P.parentNode===e?P:null)}s.hidden=!1;s.classList.toggle("tart-single-rate",m.length===1&&!m[0].job_adjustment_thb);const i=s.querySelector("[data-m-payout-breakdown-title]");i&&(i.textContent=g().payoutBreakdown);const c=s.querySelector("[data-m-payout-breakdown-rows]");if(c){c.replaceChildren();for(const o of m){const _=document.createElement("div");_.style.cssText="display:grid;grid-template-columns:1fr auto;gap:2px 12px;font-size:14px;line-height:1.5";const P=document.createElement("span");P.textContent=o.label;const _e=document.createElement("strong");if(_e.textContent=O(o.amount_thb),_.append(P,_e),o.standard_amount_thb!=null&&o.job_adjustment_thb!=null){const Q=document.createElement("small");Q.style.cssText="grid-column:1/-1;color:#c9bea9;font-size:12px";const $e=o.job_adjustment_thb>0?"+":o.job_adjustment_thb<0?"−":"";Q.textContent=`${g().standardRate} ${O(o.standard_amount_thb)} · ${g().jobAdjustment} ${$e}${O(Math.abs(o.job_adjustment_thb))}`,_.appendChild(Q)}c.appendChild(_)}}}function L(e,n=0){const a=new Error(e||"request_failed");return a.code=e||"request_failed",a.status=n,a}function Re(e){if(e?.code)return e.code;if(e?.name==="AbortError")return"timeout";const n=u(e?.message);return!(e instanceof TypeError)&&/^[a-z0-9_]{3,80}$/.test(n)?n:"network_error"}async function ue(e,n){const a=typeof AbortController=="function"?new AbortController:null;let r=null;const s=(async()=>{let d;try{d=await fetch(S+e,{method:"POST",headers:{"content-type":"application/json",accept:"application/json"},credentials:"omit",body:JSON.stringify(n),signal:a?.signal})}catch(c){throw L(Re(c),0)}let p="";try{p=await d.text()}catch{}let i={};try{i=p?JSON.parse(p):{}}catch{}if(!d.ok||i.ok===!1){const c=L(u(i.error||i.message)||`http_${d.status}`,d.status);throw c.receipt={request_id:i.receipt?.request_id,outcome:e==="/v1/confirm/ack"&&["unknown","rejected"].includes(i.receipt?.outcome)?i.receipt.outcome:void 0},c}if(e==="/v1/confirm/ack"&&(i.ok!==true || i.role!=="model" ||
      (i.session_id!=null && i.session_id!==f.dataset.etaSession) ||
      (i.receipt?.outcome!=null && i.receipt.outcome!=="success")))throw L("invalid_response",d.status);return i})();s.catch(()=>{});const m=new Promise((d,p)=>{r=setTimeout(()=>{try{a?.abort()}catch{}p(L("timeout",0))},ke)});try{const d=await Promise.race([s,m]);return e==="/v1/confirm/ack"&&ce(d),d}catch(d){throw e==="/v1/confirm/ack"&&ce(null,d),d}finally{clearTimeout(r)}}function $(){return!!t.check&&!t.check.checked}function T(){if(!t.confirm)return;t.confirm.disabled=k||M||!N;const e=N&&!M&&!k&&$();t.confirm.setAttribute("aria-disabled",e?"true":"false"),t.confirm.classList.toggle("is-waiting",e),!$()&&R==="checkFirst"&&C(""),$()||(t.check?.closest("label")||t.check)?.classList.remove("is-attention")}function fe(){
  // Webflow's shared Confirm Flow V3 checks this per-entry marker before redirecting.
  // Keep the receipt on screen for explicit R5 navigation, including on re-entry.
  try {
    const previous = history.state;
    if (previous == null || (typeof previous === "object" && !Array.isArray(previous))) {
      history.replaceState({...previous, __mmdWebConfirmVisitedV3:true}, "");
    }
  } catch { /* V3 also skips automatic navigation if history is unavailable. */ }
  t.success&&(t.success.hidden=!1),t.check&&(t.check.checked=!0,t.check.disabled=!0),t.confirm&&(t.confirm.textContent=g().confirmed),V()}function Ie(e){if(!t.payWarn&&e){const n=document.createElement("p");n.className="mm15__feedback is-error",n.setAttribute("data-m-paywarn","1"),n.setAttribute("role","alert"),n.textContent=g().payoutMissingWarning,(t.payoutCard||t.check||f).parentNode?.insertBefore?.(n,(t.payoutCard||t.check||f).nextSibling)||f.appendChild(n),t.payWarn=n}t.payWarn&&(t.payWarn.textContent=g().payoutMissingWarning,t.payWarn.hidden=!e),f.dataset.mmdPayout=e?"missing":"ok"}function pe(e,n=!0){if(n)bindTravel(e);K=e,t.client&&(t.client.textContent=u(e.client_name)||"—"),t.type&&(t.type.textContent=Le(e.job_type)),t.date&&(t.date.textContent=je(e.job_date)),t.time&&(t.time.textContent=Ne(e.start_time,e.end_time)),t.location&&(t.location.textContent=u(e.location_name)||"—"),e.vip_detail?(t.vip&&(t.vip.textContent=u(e.vip_detail)),t.vipRow&&(t.vipRow.hidden=!1)):t.vipRow&&(t.vipRow.hidden=!0);const a=u(e.model_meeting_point).slice(0,500),r=f.querySelector(".mm15__rows");if(r){let c=r.querySelector("[data-m-model-meeting]");if(!c&&a){c=document.createElement("div"),c.setAttribute("data-m-model-meeting","1");const o=document.createElement("span");o.setAttribute("data-m-model-meeting-label","1");const _=document.createElement("strong");_.setAttribute("data-m-model-meeting-text","1"),c.append(o,_),r.appendChild(c)}c&&(c.hidden=!a,c.querySelector("[data-m-model-meeting-label]").textContent=g().meeting,c.querySelector("[data-m-model-meeting-text]").textContent=a)}const s=u(e.model_remark).slice(0,2e3),m=f.querySelector(".mm15__rows");if(m){let c=m.querySelector("[data-m-model-remark]");if(!c){c=document.createElement("div"),c.setAttribute("data-m-model-remark","1");const o=document.createElement("span");o.setAttribute("data-m-model-remark-label","1");const _=document.createElement("strong");_.setAttribute("data-m-model-remark-text","1"),_.style.whiteSpace="pre-wrap",c.append(o,_),m.appendChild(c)}c&&(c.hidden=!1,c.querySelector("[data-m-model-remark-label]").textContent=g().remark,c.querySelector("[data-m-model-remark-text]").textContent=s||g().briefMissing)}const x=u(e.google_map_url),d=/^https:\/\//i.test(x)?x:u(e.location_name)?`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(u(e.location_name))}`:"";t.map&&d?(t.map.href=d,t.map.hidden=!1):t.map&&(t.map.hidden=!0);const p=Number(e.model_payout_thb),i=Number.isFinite(p)&&p>0;qe(t.payoutCard,t.payout,e.model_payout_breakdown,p),i?(t.payout&&(t.payout.textContent=O(p)),t.payoutCard&&(t.payoutCard.hidden=!1)):t.payoutCard&&(t.payout&&(t.payout.textContent="—"),t.payoutCard.hidden=!1),Ie(!i),n&&(N=!0,B=u(e.confirmation_revision).slice(0,80),t.retry&&(t.retry.hidden=!0),E(""),C(""),e.already_confirmed===!0||u(e.model_acknowledged_at)?(z=!0,M=!0,v("alreadyPill"),h(""),y("already_confirmed"),fe()):(t.check&&(t.check.disabled=!1),v("readyPill"),e.confirmation_change_pending===!0?h("changePendingStatus",!0):h(""),y("ready")),T())}async function Z(e=""){if(!k){if(k=!0,re="load",N=!1,t.check&&(t.check.disabled=!0),t.retry&&(t.retry.hidden=!0),v("loadingPill"),h("loadingStatus"),C(""),E(""),y("loading"),T(),!q){k=!1,v("badLinkPill"),h("badLinkStatus",!0),E(J(L("confirmation_token_required",0),"load")),y("bad_link"),T();return}try{pe(await ue("/v1/confirm/details",{t:q,expected_role:"model"})),e&&!M&&h(e)}catch(n){if(le(n,"load"),De())v(""),h(""),y("gate");else{const a=de(n,"load");v(a.key==="reentryStatus"?"loadingPill":a.retry?"detailErrorPill":"badLinkPill"),h(a.key,a.error),a.retry&&(ie().hidden=!1),a.diag&&E(J(n,"load")),y(a.key==="reentryStatus"?"reentry":"load_failed")}}finally{k=!1,T()}}}async function Oe(e){if(k||M||!N)return;if($()){e?.preventDefault?.(),C("checkFirst",!0),(t.check.closest("label")||t.check).classList.add("is-attention");try{t.check.focus({preventScroll:!1})}catch{}y("needs_check");return}k=!0,re="confirm",y("confirming"),E(""),t.confirm&&(t.confirm.textContent=g().confirming,t.confirm.setAttribute("aria-busy","true")),C("confirming"),T();let n="";try{const a={t:q,expected_role:"model"};if(B)a.confirmation_revision=B;
    const id=f.dataset.etaSession;
    if(!id || id!==etaSession())throw L("confirmation_session_mismatch",0);
    await ue("/v1/confirm/ack",a);
    M=true;
    if(id!==f.dataset.etaSession || id!==etaSession())throw L("confirmation_session_mismatch",0);
    // Only the explicit, successful confirmation continues. Re-opening a receipt never submits again.
    const target=new URL("/sigil/model/console/fold/job","https://mmdbkk.com");
    target.searchParams.set("session_id",id);
    target.searchParams.set("lang",b);
    v("confirmed");h("");C("");y("confirmed");
    location.replace(target.href);
  }catch(a){le(a,"confirm");const r=de(a,"confirm");t.confirm&&(t.confirm.textContent=g().confirm),C(r.key,r.error),h(r.key,r.error),r.diag&&E(J(a,"confirm")),y("confirm_failed"),r.reload&&(n=r.key)}finally{k=!1,t.confirm?.removeAttribute("aria-busy"),T()}if(n){const a=w;await Z(n),!w&&a&&E(a)}}we(),Se(),V(),ie().addEventListener("click",()=>Z()),t.check?.addEventListener("change",T),t.confirm?.addEventListener("click",Oe),Z()}!document.getElementById(X)&&document.readyState==="loading"?document.addEventListener("DOMContentLoaded",ee,{once:!0}):ee()})();
;
/* script: mmd-model-confirm-current-photo-v1 */
(()=>{'use strict';if(window.__mmdModelCurrentPhotoV1)return;window.__mmdModelCurrentPhotoV1=true;
function boot(){const root=document.getElementById('mmd-model-confirm-v15');if(!root)return false;if(root.querySelector('.mmd-model-current-photo-v1'))return true;const target=root.querySelector('.mm15__confirm')||root.querySelector('.mm15__summary')||root.querySelector('.mm15__card')||root;const box=document.createElement('section');box.className='mmd-model-current-photo-v1';box.innerHTML='<p></p><a></a>';
function localizePhoto(){
const en=document.documentElement.lang==="en";
const back=location.pathname+location.search;const u=new URL('/sigil/model/dashboard/photos',location.origin);u.searchParams.set('source','selected_job');u.searchParams.set('return_to',back);u.searchParams.set('lang',en?'en':'th');
box.querySelector('p').textContent=en?'You can submit a current photo for MMD to review before accepting this job.':'ถ้ารูปปัจจุบันยังไม่มีหรืออยากอัปเดต สามารถส่งรูปให้ MMD ตรวจได้ก่อนยืนยันงาน';
box.querySelector('a').textContent=en?'Update current photo →':'อัปเดตรูปปัจจุบัน →';
box.querySelector('a').href=u.pathname+u.search;
}
localizePhoto();
root.addEventListener('mmd:sigil-language-change',localizePhoto);
target.appendChild(box);return true}
if(!boot()){let n=0;const t=setInterval(()=>{n++;if(boot()||n>80)clearInterval(t)},250)}
})();
;
/* script: mmd-model-work-navigation-v1 */
/* Model confirmation work navigation. Navigation only; no job/payment authority. */
(() => {
  "use strict";
  if (location.pathname.replace(/\/+$/, "") !== "/sigil/confirm/job-model") return;
  if (window.__mmdModelWorkNavigationV1) return;
  window.__mmdModelWorkNavigationV1 = true;

  const consoleJobPath = "/sigil/model/console/fold/job";
  const routes = [
    ["Jobs", "/sigil/model/dashboard/jobs"],
    ["แจ้งการเดินทาง · ETA", consoleJobPath],
    ["Rule/model", "/rules/model"],
  ];

  // Job Model uses the same authenticated Model API and exact job as R5.
  // Never send the confirmation token to the travel endpoints.
  let panel;
  function showEta(root, receipt, link, lang, accepted) {
    const id = root.dataset.etaSession;
    const valid = () => id && root.dataset.etaSession === id &&
      root.dataset.mmdPayout === "ok" && !document.querySelector("[data-mmd-direct-first-job-gate]");
    const active = () => valid() && !receipt.hidden &&
      ["confirmed","already_confirmed"].includes(root.dataset.mmdState);
    if (!valid() || !receipt) { panel?.remove(); panel = null; return; }
    const key = [id,lang,!!accepted && active()].join("/");
    if (panel?.key === key) return;
    panel?.remove();
    const copy = ({
      th:["เวลาเดินทางโดยประมาณ (ETA)","ยืนยันรับงานก่อน แล้วกดเริ่มเดินทางเมื่อออกจากจุดเริ่มต้น","กำลังตรวจสถานะงาน…","เริ่มเดินทาง","อีกกี่นาทีจะถึงจุดนัดหมาย","นาที","ส่ง ETA","ตรวจสอบสถานะใน My Console ด้านล่าง","ตรวจสอบสถานะอีกครั้ง","ยังยืนยันผลไม่ได้ กรุณาตรวจใน My Console ก่อนทำรายการอีกครั้ง","บันทึกแล้ว · คาดว่าจะถึง","ระบบยังไม่ยืนยันการแจ้งลูกค้า","ยังไม่เปิดให้แจ้งการเดินทาง","กำลังบันทึก…","ถึงจุดนัดหมายแล้ว"],
      en:["Estimated arrival (ETA)","Accept the job first. Tap Start travelling when you leave.","Checking job status…","Start travelling","Minutes until arrival","min","Send ETA","Check the job in My Console below.","Refresh status","Result unknown. Check My Console before trying again.","Saved · Estimated arrival","Customer notification unconfirmed.","Travel updates unavailable.","Saving…","Arrived"],
      zh:["预计到达时间 (ETA)","请先确认接单，出发时点击开始行程。","正在查看工作状态…","开始行程","预计几分钟后到达","分钟","发送 ETA","请在下方 My Console 查看工作状态。","刷新状态","尚未确认结果，请先查看 My Console。","已保存 · 预计到达","尚未确认客户通知。","暂时无法更新行程。","正在保存…","已到达"]
    })[lang] || null;
    if (!copy) return;
    const box = document.createElement("section");
    box.className = "mm15__eta";
    box.setAttribute("aria-label",copy[0]);
    const add = (tag, value, parent=box) => {
      const item = document.createElement(tag);
      item.textContent = value;
      parent.append(item);
      return item;
    };
    add("strong",copy[0]);
    const status = add("div",copy[1]);
    status.setAttribute("role","status");
    const controls = add("div","");
    const button = (label,handler) => {
      const el = add("button",label,controls);
      el.type = "button";
      el.onclick = handler;
      return el;
    };
    link.before(box);
    panel = {key, box, remove:()=>box.remove()};
    if (!accepted || !active()) return;
    const live = () => box.isConnected && active();
    let pending = false;
    const api = async (action) => {
      if (!live()) throw Error();
      const path = action ? "action" : "current?session_id=" + encodeURIComponent(id);
      const res = await fetch("https://mmdbkk.com/v1/model/session/"+path,{
        credentials:"include",cache:"no-store",redirect:"error",referrerPolicy:"no-referrer",
        signal:AbortSignal.timeout(20000),
        ...(action ? {method:"POST",headers:{"content-type":"application/json"},
          body:JSON.stringify({...action,session_id:id})} : {})
      });
      const result = await res.json();
      if (!res.ok || result.ok !== true || !live() ||
        (result.session_id && result.session_id!==id) ||
        (result.session && result.session.session_id!==id)) throw Error();
      return result;
    };
    const run = async action => {
      if (pending || !live()) return;
      pending = true;
      controls.replaceChildren();
      status.textContent = copy[action?13:2];
      try {
        if (action) {
          const saved = await api(action);
          if (action.action==="send_eta") {
            const at = Date.parse(saved.eta?.arrival_at);
            if (saved.session?.session_id!==id || !Number.isFinite(at) ||
              saved.eta.eta_minutes!==action.eta_minutes) throw Error();
            const time = new Intl.DateTimeFormat("en-GB",{timeZone:"Asia/Bangkok",hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(at);
            status.textContent = copy[10]+" "+time+" (ICT)"+(saved.delivery?.delivered===true?"":" · "+copy[11]);
            return;
          }
        }
        const {session} = await api();
        if (session?.session_id!==id || !Array.isArray(session.allowed_actions)) throw Error();
        const state = session.normalized_state || session.state;
        if (state==="confirmed" && session.allowed_actions.includes("start_travel") && !action) {
          status.textContent = "";
          button(copy[3],()=>run({action:"start_travel"}));
        } else if (["en_route","nearby"].includes(state) && session.allowed_actions.includes("send_eta")) {
          status.textContent = "";
          const label = add("label",copy[4]+" (1–240)",controls);
          const input = add("input","",label);
          Object.assign(input,{type:"number",inputMode:"numeric",min:"1",max:"240",step:"1",required:true});
          button("15 "+copy[5],()=>{input.value="15";input.focus()});
          button(copy[6],()=>{
            if (!input.reportValidity() || !Number.isInteger(input.valueAsNumber)) return;
            // First ETA only. The server rejects an existing ETA instead of overwriting it.
            run({action:"send_eta",eta_minutes:input.valueAsNumber,intent_key:crypto.randomUUID(),expected_eta_updated_at:null});
          });
        } else {
          status.textContent = copy[state==="arrived"?14:action?7:12];
          if (!action && state==="confirmed") button(copy[8],()=>run());
        }
      } catch {
        if (!live()) return;
        status.textContent = copy[action?9:7];
        if (!action) button(copy[8],()=>run());
      } finally { pending=false; }
    };
    run();
  }

  // Keep the live rows and controls. Only customer details belong in the disclosure.
  function arrangeTarTCard(root, fold) {
    const card = fold?.closest(".mm15__card");
    const summary = fold?.querySelector("summary");
    if (!card || !summary || !root.dataset.etaSession) return;
    if (!card.querySelector(".tart-overview")) {
      const rows = ["type", "date", "time", "location"].map(key =>
        fold.querySelector("[data-m-" + key + "]")?.parentElement);
      const title = card.querySelector("h2");
      const pill = root.querySelector("[data-m-pill]");
      if (!title || !pill || !rows.every(Boolean)) return;
      const top = document.createElement("div");
      top.className = "tart-heading";
      const overview = document.createElement("div");
      overview.className = "tart-overview";
      fold.before(top, overview);
      top.append(title, pill);
      overview.append(...rows);
      // The shared fold script keeps the original map anchor inside details.
      // Mirror only its public destination and label above the disclosure.
      const map = document.createElement("a");
      map.className = "tart-map";
      map.target = "_blank";
      map.rel = "noopener noreferrer";
      map.hidden = true;
      overview.append(map);
      fold.open = false;
      fold.classList.add("tart-client");
      const brand = document.createElement("span");
      brand.className = "tart-wordmark";
      brand.textContent = "MY MODEL";
      root.querySelector(".mm15__header")?.prepend(brand);
      root.classList.add("tart-ready");
    }
    const en = document.documentElement.lang === "en";
    const label = en ? "Client and VIP details" : "ลูกค้าและรายละเอียด VIP";
    if (summary.getAttribute("aria-label") !== label) summary.setAttribute("aria-label", label);
    const map = card.querySelector("[data-m-map]");
    const link = card.querySelector(".tart-map");
    if (link) {
      const show = !!map && !map.hidden && map.protocol === "https:";
      if (show && link.href !== map.href) link.href = map.href;
      if (!show && link.hasAttribute("href")) link.removeAttribute("href");
      if (show && link.textContent !== map.textContent) link.textContent = map.textContent;
      if (link.hidden === show) link.hidden = !show;
    }
    const value = card.querySelector("[data-m-payout]");
    if (value) {
      let label = card.querySelector(".tart-payout-caption");
      if (!label) {
        label = document.createElement("div");
        label.className = "tart-payout-caption";
        value.before(label);
      }
      const caption = en ? "Your payout" : "ยอดเงินถึงตัว";
      if (label.textContent !== caption) label.textContent = caption;
    }
  }

  function wire() {
    const root = document.getElementById("mmd-model-confirm-v15");
    if (!root) return;
    if (!root.querySelector("[data-mmd-model-work-nav]")) {
      const nav = document.createElement("nav");
      nav.setAttribute("data-mmd-model-work-nav", "1");
      nav.setAttribute("aria-label", "MY MODEL");
      for (const [label, path] of routes) {
        const link = document.createElement("a");
        const url = new URL(path, location.origin);
        const lang = new URL(location.href).searchParams.get("lang");
        if (["th", "en", "zh"].includes(lang)) url.searchParams.set("lang", lang);
        if(path===consoleJobPath){
          link.dataset.travelEta="1";
          link.referrerPolicy="no-referrer";
        } else link.href = url.pathname + url.search;
        link.textContent = label;
        nav.appendChild(link);
      }
      root.appendChild(nav);
    }
    const fold = root.querySelector(".mm15__rows")?.closest("details");
    if (fold && !fold.hasAttribute("data-initial-open")) {
      fold.setAttribute("data-initial-open", "1");
      fold.open = true;
    }
    arrangeTarTCard(root, fold);
    const receipt = root.querySelector("[data-m-success]");
    const eta=root.querySelector("[data-travel-eta]");
    if(eta){
      const accepted = receipt && !receipt.hidden && !!root.dataset.etaSession;
      if (receipt && receipt.nextElementSibling !== eta && receipt.nextElementSibling !== panel?.box) receipt.after(eta);
      if (eta.hidden !== !accepted) eta.hidden = !accepted;
      if (receipt) receipt.querySelectorAll("a[data-mmd-canonical-target=model-website],a[href^='/sigil/model/dashboard?handoff=job-confirmed']").forEach(a=>{ if(!a.hidden) a.hidden=true; });
      const lang=(document.documentElement.lang||"th").split("-")[0];
      const label=({en:"Open My Console · Travel & ETA",zh:"进入 My Console · 行程与预计到达时间"})[lang]||"เข้า My Console · แจ้งการเดินทาง (ETA)";
      if (eta.textContent !== label) eta.textContent = label;
      const id=root.dataset.etaSession;
      if(id && root.querySelector("[data-m-success]:not([hidden])")){
        const url=new URL(consoleJobPath,"https://mmdbkk.com");
        url.searchParams.set("session_id",id);
        if(["th","en","zh"].includes(lang)) url.searchParams.set("lang",lang);
        if(eta.href!==url.href) eta.href=url.href;
        eta.removeAttribute("aria-disabled");
      }else{
        eta.removeAttribute("href");
        eta.setAttribute("aria-disabled","true");
      }
    }
    if (eta && receipt) {
      const lang = (document.documentElement.lang||"th").toLowerCase().split("-")[0];
      showEta(root, receipt, eta, ["th","en","zh"].includes(lang)?lang:"th", !eta.hidden);
    }
    // Remove only customer checkout actions inside the model confirmation.
    // Payout details, alerts, account collection and admin navigation stay intact.
    root.querySelectorAll("a[href]").forEach(link => {
      let url;
      try { url = new URL(link.getAttribute("href"), location.origin); } catch (_) { return; }
      if (![location.hostname, "mmdbkk.com", "www.mmdbkk.com"].includes(url.hostname)) return;
      if (!/^\/(?:sigil\/pay|member\/payments|my-mmd\/payments|pay)(?:\/|$)/.test(url.pathname)) return;
      if (!link.hidden) link.hidden = true;
      if (link.getAttribute("aria-hidden") !== "true") link.setAttribute("aria-hidden", "true");
    });
    // This button exists only when the authenticated server gate requires it.
    // Preserve its signed job context, return URL and mandatory acknowledgement.
    const en = document.documentElement.lang === "en";
    const setLabel = (el, label) => { if (el && el.textContent !== label) el.textContent = label; };
    setLabel(document.querySelector("[data-mmd-read-job-day-rules]"), en ? "Read the first-job guide" : "กดอ่าน ทำครั้งแรก");
    setLabel(root.querySelector("[data-line-new]"), en ? "Request a new link via LINE" : "ขอลิงก์ใหม่ทาง LINE");
    for (const link of root.querySelectorAll("[data-mmd-model-work-nav] a[href]")) {
      const url = new URL(link.href);
      if (url.pathname === "/sigil/model/dashboard/jobs") setLabel(link, en ? "My jobs" : "งานของฉัน");
      else if (url.pathname === "/rules/model") setLabel(link, en ? "Model guidelines" : "กติกาสำหรับโมเดล");
      else continue;
      url.searchParams.set("lang", en ? "en" : "th");
      if (link.href !== url.href) link.href = url.href;
    }
  }

  function boot() {
    const style = document.createElement("style");
    style.textContent = '#mmd-model-confirm-v15 [data-travel-eta][hidden],#mmd-model-confirm-v15 [data-m-success] a[hidden]{display:none!important}[data-travel-eta][aria-disabled]{opacity:.48;cursor:default}html body #mmd-model-confirm-v15 [data-mmd-model-work-nav] a[data-travel-eta]{padding-inline:1px!important;font-size:clamp(10px,3.1vw,13px)!important;line-height:1.45}html body #mmd-model-confirm-v15 [data-mmd-model-work-nav] a[data-travel-eta] small{font-size:11px!important;color:inherit!important}[data-mmd-model-work-nav]{display:grid;grid-template-columns:1fr;gap:8px;margin-top:20px}[data-mmd-model-work-nav] a{display:flex;align-items:center;justify-content:center;min-height:48px;padding:12px;border:1px solid rgba(227,189,124,.4);border-radius:12px;background:#171510;color:#f4dfb3;font-family:inherit;font-size:14px;font-weight:600;line-height:1.4;text-decoration:none}[data-mmd-model-work-nav] a:first-child{background:#e3bd7c;color:#17120b}[data-mmd-model-work-nav] a:focus-visible{outline:2px solid #fff3c7;outline-offset:3px}#mmd-model-confirm-v15 a[hidden]{display:none!important}';
    style.textContent += `
      #mmd-model-confirm-v15 .mm15__eta{margin:16px 0 0;padding:16px;border:1px solid currentColor;border-radius:14px;line-height:1.6;font:inherit;overflow-wrap:anywhere}
      #mmd-model-confirm-v15 .mm15__eta :is(label,strong){color:inherit;display:block}
      #mmd-model-confirm-v15 .mm15__eta div{margin-top:6px;font-size:14px;line-height:1.6}
      #mmd-model-confirm-v15 .mm15__eta :is(input,button){font:inherit;font-size:16px;border:1px solid currentColor;border-radius:10px;min-height:46px;padding:10px;margin:8px 6px 0 0;background:transparent;color:inherit}
      #mmd-model-confirm-v15 .mm15__eta input{display:block;box-sizing:border-box;width:100%}
      #mmd-model-confirm-v15 .mm15__eta button:last-child{background:#ffcf65;color:#241800;border:0;font-weight:700;min-width:52%}
      html body #mmd-model-confirm-v15 [data-travel-eta]:not([hidden]){
        display:flex!important;justify-content:center;align-items:center;text-align:center;
        min-height:52px;margin:16px 0 4px;padding:14px 12px;border-radius:14px;
        background:linear-gradient(105deg,#ffe598,#ffc944)!important;color:#241800!important;
        font:inherit;font-weight:700;text-decoration:none;line-height:1.5
      }
      html body #mmd-model-confirm-v15 .mm15__confirm:has([data-m-success]:not([hidden])) [data-m-confirm]:disabled{display:none!important}
      #mmd-model-confirm-v15 .mm15__card>h2:has(+details[data-initial-open]){display:none!important}
      #mmd-model-confirm-v15 .mm15__rows strong{overflow-wrap:anywhere;white-space:normal;line-height:1.55}
    `;
    document.head.appendChild(style);
    wire();
    new MutationObserver(wire).observe(document.documentElement, { childList: true, subtree: true, attributes: true, attributeFilter: ["href","hidden","data-eta-session","lang"] });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", boot, { once: true });
  else boot();
})();
