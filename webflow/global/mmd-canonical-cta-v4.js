(function () {
  "use strict";

  const DASHBOARD = "/member/dashboard";
  const MY_MMD = "/member/my-mmd";
  const MY_MMD_CANONICAL = "/my-mmd/";
  const CARE_BACK_COUPONS = "/my-mmd/coupons";
  const COUPON_ENTRY = "/my-mmd/coupons";
  const LIFF_STATUS = "https://miniapp.line.me/2010862595-yT4DCEMc/?intent=status";
  const CARE_BACK_WISH = "/promotion/6-years-care-back/wish";
  const PUBLIC_MEMBERSHIP = "/pay/membership";

  function setLinks(selector, target, root = document) {
    root.querySelectorAll(selector).forEach((anchor) => {
      const raw = anchor.getAttribute("href") || "";
      if (target.startsWith("/") && raw) {
        try {
          const previous = new URL(raw, location.origin);
          anchor.setAttribute("href", `${target}${previous.search}${previous.hash}`);
          return;
        } catch (_) {}
      }
      anchor.setAttribute("href", target);
    });
  }

  function memberLoginTarget() {
    const params = new URLSearchParams(location.search);
    const target = params.get("return_to") === "coupon" ? COUPON_ENTRY : MY_MMD_CANONICAL;
    const token = String(params.get("t") || "").trim();
    if (!token) return target;
    const url = new URL(target, location.origin);
    url.searchParams.set("t", token);
    return `${url.pathname}${url.search}`;
  }

  function patchCareBackTier(root, tier, duration, text) {
    const card = root.querySelector(`[data-tier="${tier}"]`);
    if (!card) return;
    const durationNode = card.querySelector(".bf4-level-top em");
    const priceUnit = card.querySelector(".bf4-price span");
    const list = card.querySelector("ul");
    let note = list && list.querySelector("[data-careback]");
    if (durationNode) durationNode.textContent = duration;
    if (priceUnit) priceUnit.textContent = `THB / ${duration}`;
    if (list && !note) {
      note = document.createElement("li");
      note.dataset.careback = "1";
      list.appendChild(note);
    }
    if (note) note.textContent = text;
  }

  function ensureContrastGuard() {
    if (document.getElementById("mmd-canonical-cta-v41-contrast")) return;
    const style = document.createElement("style");
    style.id = "mmd-canonical-cta-v41-contrast";
    style.textContent = "#mr4 .mr4-title,#mr4 .mr4-h2{color:#201816!important;-webkit-text-fill-color:#201816!important}#mr4[data-renewal-simple=\"1\"] .mr4-pay{display:none!important}#mmdBenefitsFullV4 .bf4-th,#mmdBenefitsFullV4 .bf4-en{color:#fff8ed!important;-webkit-text-fill-color:#fff8ed!important}";
    document.head.appendChild(style);
  }

  async function memberApi(path, init) {
    const response = await fetch(path, {
      credentials: "same-origin",
      cache: "no-store",
      ...init,
      headers: {
        accept: "application/json",
        ...(init && init.body ? { "content-type": "application/json" } : {}),
        ...((init && init.headers) || {}),
      },
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok || !payload || payload.ok !== true) {
      const error = new Error(payload?.error?.code || payload?.error || `member_api_${response.status}`);
      error.status = response.status;
      throw error;
    }
    return payload.data && typeof payload.data === "object" ? payload.data : payload;
  }

  function privateRenewalTier(value) {
    const tier = String(value || "").trim().toLowerCase();
    return tier === "standard" || tier === "premium" ? tier : "";
  }

  function canonicalPaymentUrl(value) {
    try {
      const url = new URL(String(value || ""), location.origin);
      if (url.protocol !== "https:" || url.hostname !== "mmdbkk.com" || url.pathname !== "/sigil/pay" || !url.searchParams.get("t")) return "";
      for (const key of url.searchParams.keys()) if (key !== "t") return "";
      return url.href;
    } catch (_) {
      return "";
    }
  }

  function renewalStatusNode(root) {
    let node = root.querySelector("[data-mr4-renewal-status]");
    if (node) return node;
    const card = root.querySelector("#mr4-rates .mr4-head") || root.querySelector(".mr4-head");
    if (!card) return null;
    node = document.createElement("p");
    node.dataset.mr4RenewalStatus = "1";
    node.className = "mr4-sub";
    node.setAttribute("role", "status");
    card.appendChild(node);
    return node;
  }

  async function startRenewalPayment(root, tier, trigger) {
    if (root.dataset.renewalPaymentBusy === "1") return;
    root.dataset.renewalPaymentBusy = "1";
    const status = renewalStatusNode(root);
    const original = trigger.textContent;
    trigger.setAttribute("aria-busy", "true");
    trigger.style.pointerEvents = "none";
    trigger.textContent = "กำลังคำนวณเรทต่ออายุ…";
    if (status) status.textContent = "ระบบกำลังตรวจสถานะเดิมและยอดใช้บริการย้อนหลัง 365 วันให้ครับ";
    try {
      // Resume the server-issued pending intent before rotating package/session
      // state again. A proof awaiting review is evidence, never a second charge.
      const payments = await memberApi("/v1/member/payments", { method: "GET" });
      const current = (Array.isArray(payments.records) ? payments.records : []).find((item) =>
        item.payment_ref && ["pending_review", "awaiting_payment"].includes(item.official_status));
      if (current) {
        const resume = current.official_status === "awaiting_payment"
          ? canonicalPaymentUrl(current.customer_payment_url) : "";
        location.assign(resume || "/my-mmd/payments");
        return;
      }
      await memberApi("/member/api/liff/intent", {
        method: "POST",
        body: JSON.stringify({ liff_intent: "renew" }),
      });
      await memberApi("/member/api/liff/package", {
        method: "POST",
        body: JSON.stringify({ requested_package_code: tier }),
      });
      const payment = await memberApi("/member/api/liff/payment-intent", {
        method: "POST",
        body: JSON.stringify({ package_code: tier, payment_stage: "renewal" }),
      });
      const target = canonicalPaymentUrl(payment.redirect_to || payment.customer_payment_url);
      if (!target) throw new Error("canonical_payment_url_missing");
      trigger.textContent = "กำลังเปิดหน้าชำระเงิน…";
      location.assign(target);
    } catch (error) {
      trigger.removeAttribute("aria-busy");
      trigger.style.pointerEvents = "";
      trigger.textContent = original;
      if (status) status.textContent = error?.status === 401
        ? "กรุณาเปิด /member/liff?world=private เพื่อยืนยันตัวตนก่อนต่ออายุครับ"
        : "ยังเตรียมรายการชำระไม่ได้ครับ เปิด Payment Center ที่ /my-mmd/payments เพื่อตรวจรายการเดิม หากชำระแล้วให้ส่งเลขอ้างอิงพร้อมสลิปในแชท LINE เดิมเพื่อให้เปอร์ตรวจ อย่าโอนหรือส่งซ้ำระหว่างรอตรวจครับ";
    } finally {
      delete root.dataset.renewalPaymentBusy;
    }
  }

  async function setupRenewalFlow(root) {
    if (root.dataset.renewalFlowBound === "1") return;
    root.dataset.renewalFlowBound = "1";
    root.dataset.renewalSimple = "1";

    const premiumCopy = root.querySelector(".mr4-card.premium .mr4-tier span");
    if (premiumCopy) {
      premiumCopy.textContent = "สมัครใหม่ 2,999 บาท / 2 ปี";
      // The owner may have changed the price; the written one stays when it cannot be read.
      Promise.resolve().then(() => fetch("/member/api/liff/public-membership/catalog", { headers: { accept: "application/json" } }))
        .then((response) => response.ok ? response.json() : null)
        .then((body) => {
          const price = body?.signup_prices?.find((row) => row.package_code === "premium")?.amount_thb;
          if (price > 0) premiumCopy.textContent = `สมัครใหม่ ${Number(price).toLocaleString("th-TH")} บาท / 2 ปี`;
        }).catch(() => {});
    }

    const legacyPay = root.querySelector("#mr4-pay");
    if (legacyPay) {
      legacyPay.hidden = true;
      legacyPay.setAttribute("aria-hidden", "true");
    }
    const legacyPaymentLink = root.querySelector("[data-mr4-payment-link]");
    if (legacyPaymentLink) legacyPaymentLink.removeAttribute("href");

    const dock = root.querySelector(".mr4-dock a");
    if (dock) {
      dock.setAttribute("href", "#mr4-rates");
      dock.textContent = "ต่ออายุสมาชิก";
    }

    const status = renewalStatusNode(root);
    if (status) status.textContent = "กำลังดูสถานะสมาชิกของคุณ เพื่อแสดงทางต่ออายุที่ตรงกับข้อมูลจริงครับ";

    let profile;
    try {
      profile = await memberApi("/member/api/liff/profile", { method: "GET" });
    } catch (error) {
      if (status) status.textContent = "เปิด MY MMD เพื่อยืนยันสถานะสมาชิกก่อน แล้วกลับมาต่ออายุได้ทันทีครับ";
      root.querySelectorAll("[data-mr4-select]").forEach((anchor) => {
        anchor.textContent = "ยืนยันผ่าน MY MMD";
        anchor.setAttribute("href", MY_MMD);
      });
      return;
    }

    const tier = privateRenewalTier(profile.tier || profile.member?.tier);
    if (!tier) {
      if (status) status.textContent = "สถานะนี้ต้องให้ MMD ตรวจทางต่ออายุที่เหมาะสมใน MY MMD ครับ";
      root.querySelectorAll("[data-mr4-select]").forEach((anchor) => {
        anchor.textContent = "กลับ MY MMD";
        anchor.setAttribute("href", MY_MMD);
      });
      return;
    }

    root.querySelectorAll("[data-mr4-select]").forEach((anchor) => {
      const anchorTier = privateRenewalTier(anchor.getAttribute("data-mr4-select"));
      const card = anchor.closest(".mr4-card");
      if (anchorTier !== tier) {
        if (card) card.hidden = true;
        return;
      }
      if (card) {
        card.hidden = false;
        card.dataset.currentRenewalTier = "1";
      }
      const label = tier === "premium" ? "Premium" : "Standard";
      anchor.textContent = `คำนวณเรทและต่ออายุ ${label}`;
      anchor.setAttribute("href", "#");
      anchor.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopImmediatePropagation();
        startRenewalPayment(root, tier, anchor);
      }, true);
    });

    const ratesTitle = root.querySelector("#mr4-rates .mr4-h2");
    const ratesSub = root.querySelector("#mr4-rates .mr4-sub");
    if (ratesTitle) ratesTitle.textContent = `ต่ออายุ ${tier === "premium" ? "Premium" : "Standard"}`;
    if (ratesSub) ratesSub.textContent = "ไม่ต้องเลือกเรทเองครับ ระบบจะใช้ประวัติที่ยืนยันแล้วใน 365 วันเพื่อคำนวณอัตราที่ถูกต้องก่อนสร้างรายการชำระ";
    if (status) status.textContent = "กดครั้งเดียว ระบบจะคำนวณเรทที่ตรงกับคุณ แล้วเปิดหน้าชำระเงินพร้อมเลขอ้างอิงให้อัตโนมัติครับ";
  }

  function patch() {
    const path = location.pathname.replace(/\/+$/, "") || "/";
    let root;
    const PUBLIC_MEMBERSHIP_SURFACES = new Set(["/", "/hall", "/profiles", "/public/access", "/services/companion", "/booking"]);
    if (PUBLIC_MEMBERSHIP_SURFACES.has(path)) {
      setLinks('a[href="/membership"],a[href^="/membership?"]', PUBLIC_MEMBERSHIP);
    }

    if (path === "/member/login") {
      const target = memberLoginTarget();
      document.querySelectorAll("[data-mml-login]").forEach((anchor) => anchor.setAttribute("href", target));
    }

    if (path === "/public/access") {
      root = document.getElementById("mmd-access-gate");
      if (root) {
        const buttons = root.querySelectorAll(".mag-button");
        if (buttons[0]) buttons[0].setAttribute("href", LIFF_STATUS);
        if (buttons[1]) buttons[1].setAttribute("href", MY_MMD);
      }
    }

    if (path === "/promotion/6-years-care-back") {
      root = document.getElementById("mmd-careback-six-v6");
      if (root) {
        root.dataset.memberUrl = MY_MMD;
        setLinks("[data-member-link]", MY_MMD, root);
        setLinks("[data-wish-link]", CARE_BACK_WISH, root);
      }
    }

    if (path === "/promotion/6-years-care-back/wish") {
      root = document.getElementById("mmd-wish");
      if (root) {
        root.dataset.dashboardUrl = CARE_BACK_COUPONS;
        setLinks('a[href*="/member/liff"],a[href*="miniapp.line.me"],a[href*="/member/my-mmd"],a[href="/my-mmd/"],a[href="/my-mmd"]', CARE_BACK_COUPONS, root);
      }
    }

    if (path === "/member/promotion") {
      root = document.querySelector("[data-mmd-member-promo-mb10]");
      if (root) setLinks("[data-mmd-mp10-dashboard]", DASHBOARD, root);
    }

    if (path === "/membership" || path === "/member/membership") {
      root = document.getElementById("mmd-member-membership");
      if (root) {
        root.dataset.dashboardRoute = DASHBOARD;
        setLinks('[data-route="dashboard"]', DASHBOARD, root);
      }
    }

    if (path === "/member/payments") {
      root = document.getElementById("mmd-payments-maxx");
      if (root) {
        root.dataset.dashboardPath = DASHBOARD;
        setLinks(".mpx__brand,.mpx__dashboard", DASHBOARD, root);
      }
    }

    if (path === "/sigil/member/membership/benefits") {
      root = document.getElementById("mmdBenefitsFullV4");
      if (root) {
        setLinks('a[href^="/sigil/member/dashboard"]', DASHBOARD, root);
        patchCareBackTier(root, "standard", "1 YEAR", "CARE BACK · สมัครใหม่ถึง 31 ธ.ค. 69 +180 วัน · ต่ออายุ +180 วัน");
        patchCareBackTier(root, "premium", "2 YEARS", "CARE BACK ถึง 31 ธ.ค. 69 · สมัครใหม่ +180 วัน · ต่ออายุ +90 วัน และ +1 ปีตามเงื่อนไข");
      }
    }

    if (path === "/member/renewal") {
      root = document.getElementById("mr4");
      if (root) {
        setLinks('a[href^="/member/my-mmd"]', MY_MMD, root);
        setupRenewalFlow(root);
      }
    }

    if (path === "/member/my-mmd") {
      setLinks('a[href*="miniapp.line.me"]', LIFF_STATUS);
    }

    ensureContrastGuard();
  }

  function boot() {
    patch();
    let timer;
    new MutationObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(patch, 50);
    }).observe(document.documentElement, { subtree: true, childList: true });
    setTimeout(patch, 500);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();


(function(){'use strict';const p=location.pathname.replace(/\/+$/,'')||'/';if(!p.startsWith('/partner'))return;const css=`
[data-mmd-partner-canon-v3] .mmd-canon-primary{background:#d7af67!important;border-color:#d7af67!important;color:#17120b!important;box-shadow:0 12px 28px rgba(215,175,103,.16)!important}
[data-mmd-partner-canon-v3] .mmd-canon-secondary{background:rgba(10,9,8,.78)!important;border-color:rgba(215,175,103,.48)!important;color:#f5e2b5!important}
.mmd-partner-friend-canon{--paper:#0a0908!important;--paper2:#0f0d0b!important;--ivory:#fff9f0!important;--ink:#fff9f0!important;--text:#d9d1c7!important;--muted:#91887f!important;--line:rgba(215,175,103,.28)!important;--wine:#d7af67!important;--wine2:#f5e2b5!important;--rose:#2a0e13!important;--soft:#12100e!important;--shadow:rgba(0,0,0,.45)!important;background:radial-gradient(circle at 84% 0,rgba(215,175,103,.12),transparent 30%),linear-gradient(180deg,#0a0908,#0f0d0b)!important;color:#d9d1c7!important}
.mmd-partner-friend-canon :is(.rm13-heroin,.rm13-block,.rm13-final,.rm13-card,.rm13-deep,.rma02-hero-in,.rma02-panel,.rma02-form-shell,.rma02-warning,.rma02-final,.rma02-form,.rma02-cards article,.rma02-routes article,.rma02-steps li,.rma02-note,.rma02-form fieldset,.rma02-prompt,.rmr04-hero-card,.rmr04-panel,.rmr04-gallery,.rmr04-final,.rmr04-card,.rmr04-steps li){background:linear-gradient(145deg,#171411,#0d0c0a)!important;color:#d9d1c7!important;box-shadow:0 18px 48px rgba(0,0,0,.28)!important}
.mmd-partner-friend-canon :is(.rm13-nav,.rma02-branch,.rmr04-branch){background:rgba(10,9,8,.88)!important;border-color:rgba(215,175,103,.28)!important}.mmd-partner-friend-canon :is(.rm13-drawer,.rma02-drawer,.rmr04-drawer,.rm13-menu,.rma02-menu,.rmr04-menu,.rm13-dock button,.rma02-dock button,.rmr04-dock button,.rm13-listnav button,.rma02-listnav button,.rma02-child button,.rmr04-drawer-list button,.rmr04-child-list button,.rmr04-back){background:#12100e!important;color:#fff9f0!important;border-color:rgba(215,175,103,.32)!important}
.mmd-partner-friend-canon :is(.rma02-form input,.rma02-form select,.rma02-form textarea){background:#0f0d0b!important;color:#fff9f0!important;border-color:rgba(215,175,103,.36)!important}.mmd-partner-friend-canon :is(h1,h2,h3,b,strong){color:#fff9f0!important}.mmd-partner-friend-canon :is(p,small,span){color:inherit}.mmd-partner-friend-canon :is(.rm13-copy h1,.rma02-copy h1,.rmr04-copy h1){font-size:clamp(2.25rem,5vw,4rem)!important;line-height:1.04!important;letter-spacing:-.04em!important}.mmd-partner-friend-canon :is(.rm13-copy h1 em,.rma02-copy h1 em,.rmr04-copy h1 em){color:#f5e2b5!important}.mmd-partner-friend-canon :is(.rm13-btn.main,.rma02-btn.main,.rma02-submit,.rmr04-btn.primary,.rma02-dock .main,.rmr04-dock .main){background:#d7af67!important;border-color:#d7af67!important;color:#17120b!important}.mmd-partner-friend-canon :is(.rm13-btn:not(.main),.rma02-btn:not(.main),.rmr04-btn.ghost){background:#12100e!important;border-color:rgba(215,175,103,.48)!important;color:#f5e2b5!important}.mmd-partner-friend-canon :is(.rmr04-hero-media::after){background:linear-gradient(180deg,transparent 38%,rgba(10,9,8,.88))!important}@media(max-width:640px){.mmd-partner-friend-canon :is(.rm13-copy h1,.rma02-copy h1,.rmr04-copy h1){font-size:clamp(2.15rem,10vw,3.15rem)!important}}
`;function style(){if(document.getElementById('mmd-partner-canon-v3'))return;const s=document.createElement('style');s.id='mmd-partner-canon-v3';s.textContent=css;document.head.append(s)}function words(){const r=[['YUKI','MMD'],['Yuki','MMD Partner Desk'],['Start Partner Review','เริ่ม Partner Intake'],['Start Partner Intake','เริ่ม Partner Intake'],['สมัคร Service Partner','เริ่ม Service Partner Intake'],['Enter Talent Review','เริ่ม Modeling Partner Intake'],['Enter Service Review','เริ่ม Service Partner Intake'],['Enter Brand Review','เริ่ม Brand / Venue Intake'],['Request Private Review','เริ่ม Private Access Intake'],['Open Referral Lane','เริ่ม Client / Referral Intake']];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);for(let n;n=w.nextNode();){if(n.parentElement&&/^(SCRIPT|STYLE)$/i.test(n.parentElement.tagName))continue;let v=n.nodeValue;for(const [a,b]of r)if(v.includes(a))v=v.split(a).join(b);if(v!==n.nodeValue)n.nodeValue=v}}function links(){document.querySelectorAll('a[href]').forEach(a=>{let h=a.getAttribute('href')||'';if(h==='/partner/login')h='/sigil/model/dashboard/partner-login';if(h==='/partner/model/recommend-model/apply'||h==='/partner/model/recommend-model-apply')h='/partner/model/recommend-model-apply?source=model-to-model';if(h.startsWith('/partner/apply')){const u=new URL(h,location.origin);if(u.searchParams.get('partner_type')==='model')u.searchParams.set('partner_type','modeling');if(u.searchParams.get('intent')==='refer_model'){u.searchParams.delete('intent');u.searchParams.set('partner_type','modeling')}h=u.pathname+u.search+u.hash}a.setAttribute('href',h)})}function ctas(){document.body.dataset.mmdPartnerCanonV3='1';document.querySelectorAll('a,button').forEach(e=>{const t=(e.textContent||'').trim().replace(/\s+/g,' ');if(/^(เริ่ม|ส่งชื่อ|ส่งเข้า|เข้าสู่ระบบด้วย LINE|เปิด Partner Dashboard|OPEN PARTNER|START$|CONTINUE)/i.test(t))e.classList.add('mmd-canon-primary');else if(/^(ดู|อ่าน|Partner Home|READ|VIEW)/i.test(t))e.classList.add('mmd-canon-secondary')})}function friendHeadings(){const set=(selector,html)=>{const el=document.querySelector(selector);if(el&&el.innerHTML!==html)el.innerHTML=html};if(p==="/partner/model/recommend-model")set(".mmd-rm13 h1","แนะนำเพื่อน<br><em>อย่างมีขอบเขต</em>");if(p==="/partner/model/recommend-model-apply")set(".mmd-rma02 h1","ส่งข้อมูลเพื่อน<br><em>เพื่อเริ่มการพิจารณาเบื้องต้น</em>")}function apply(){style();friendHeadings();if(document.querySelector('.mmd-rm13,.mmd-rma02,.mmd-rmr04'))document.querySelector('.mmd-rm13,.mmd-rma02,.mmd-rmr04').classList.add('mmd-partner-friend-canon');links();words();ctas()}apply();let q;new MutationObserver(()=>{clearTimeout(q);q=setTimeout(apply,80)}).observe(document.documentElement,{childList:true,subtree:true})})();


(function(){
  "use strict";
  const path=(location.pathname||"/").replace(/\/+$/,"")||"/";
  const isMms=path.startsWith("/male-massage")||path==="/therapists"||path.startsWith("/apply/mms-");
  const isPrivate=path.startsWith("/sigil")||path.startsWith("/blackcard")||path==="/member/private"||path==="/trust/inme"||path==="/inme"||path.startsWith("/partner");
  const isInternal=path.startsWith("/internal/");
  const isMember=path.startsWith("/member")||path.startsWith("/my-mmd");
  const world=isMms?"mms":isPrivate?"private":isInternal?"internal":isMember?"member":"public";
  document.documentElement.dataset.mmdWorld=world;
  document.documentElement.dataset.mmdGlobalSurface="v1";
  if(document.getElementById("mmd-global-surface-v1"))return;
  const style=document.createElement("style");
  style.id="mmd-global-surface-v1";
  style.textContent=`
html[data-mmd-global-surface="v1"]{min-height:100%;overflow-x:hidden;-webkit-text-size-adjust:100%;text-rendering:optimizeLegibility}
html[data-mmd-global-surface="v1"] body{min-height:100dvh;overflow-x:hidden;font-family:Inter,"Noto Sans Thai","IBM Plex Sans Thai",system-ui,-apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif;-webkit-font-smoothing:antialiased}
html[data-mmd-world="public"]{--mmd-surface:#f4efe8;--mmd-ink:#171513;--mmd-panel:#fffaf3;--mmd-line:rgba(91,61,44,.15);--mmd-accent:#8f2636;--mmd-gold:#c8a563;color-scheme:light;background:#f4efe8}
html[data-mmd-world="public"] body{background:radial-gradient(circle at 88% 0,rgba(143,38,54,.08),transparent 28%),linear-gradient(180deg,#fbf7f1,#f1eae1);color:var(--mmd-ink)}
html[data-mmd-world="member"]{--mmd-surface:#171614;--mmd-ink:#fff8ed;--mmd-panel:#211f1b;--mmd-line:rgba(210,178,108,.18);--mmd-accent:#d2b06b;--mmd-gold:#d2b06b;color-scheme:dark;background:#171614}
html[data-mmd-world="member"] body{background:radial-gradient(circle at 86% 0,rgba(210,176,107,.14),transparent 30%),linear-gradient(180deg,#171614,#22201c 58%,#171614);color:var(--mmd-ink)}
html[data-mmd-world="private"]{--mmd-surface:#070706;--mmd-ink:#fff9ef;--mmd-panel:#11100e;--mmd-line:rgba(216,184,111,.22);--mmd-accent:#d8b86f;--mmd-gold:#d8b86f;color-scheme:dark;background:#070706}
html[data-mmd-world="private"] body{background:radial-gradient(circle at 18% -8%,rgba(216,184,111,.16),transparent 32%),radial-gradient(circle at 94% 8%,rgba(93,116,149,.12),transparent 28%),linear-gradient(180deg,#070706,#11100e 58%,#070706);color:var(--mmd-ink)}
html[data-mmd-world="internal"]{--mmd-surface:#0c0b0a;--mmd-ink:#fff9ef;--mmd-panel:#15130f;--mmd-line:rgba(216,184,111,.18);--mmd-accent:#d8b86f;--mmd-gold:#d8b86f;color-scheme:dark;background:#0c0b0a}
html[data-mmd-world="internal"] body{background:linear-gradient(180deg,#0c0b0a,#15130f);color:var(--mmd-ink)}
html[data-mmd-world="mms"]{--mmd-surface:#102018;--mmd-ink:#f7f2e8;--mmd-panel:#182a20;--mmd-line:rgba(198,215,194,.18);--mmd-accent:#8ca687;--mmd-gold:#d7bf84;color-scheme:dark;background:#102018}
html[data-mmd-world="mms"] body{background:radial-gradient(circle at 84% 0,rgba(132,165,132,.16),transparent 30%),linear-gradient(180deg,#102018,#182a20);color:var(--mmd-ink)}
html[data-mmd-global-surface="v1"] :is(main,[role="main"]){max-width:100%;overflow-x:hidden}
html[data-mmd-global-surface="v1"] img,html[data-mmd-global-surface="v1"] video{max-width:100%}
html[data-mmd-global-surface="v1"] :is(button,a,input,select,textarea){font:inherit}
@media(max-width:767px){html[data-mmd-global-surface="v1"] :is(main,[role="main"]){min-height:100dvh}html[data-mmd-global-surface="v1"] body{margin:0}}
`;
  document.head.appendChild(style);
})();


(function(){
  "use strict";
  const PROFILE_PATH="/member/profile";
  const LOGIN_PATH="/member/login";
  const INTERNAL_PREFIX="/internal/";
  const path=(location.pathname||"/").replace(/\/+$/,"")||"/";
  if(path.startsWith(INTERNAL_PREFIX)||path===PROFILE_PATH)return;
  if(document.getElementById("mmd-global-member-control-v1"))return;

  const style=document.createElement("style");
  style.id="mmd-global-member-control-v1-style";
  style.textContent=`
  /* Member identity is a single-line, bounded status chip, never a second header row. */
  #mmd-global-member-control-v1{box-sizing:border-box;position:fixed;z-index:970;top:max(12px,env(safe-area-inset-top));right:10px;max-width:min(190px,45vw);height:34px;min-width:0;padding:0 10px;display:inline-flex;align-items:center;gap:7px;border:1px solid rgba(216,184,111,.22);border-radius:999px;background:rgba(12,11,10,.9);color:#fff8ed;text-decoration:none;box-shadow:0 6px 18px rgba(0,0,0,.15);backdrop-filter:blur(14px);-webkit-backdrop-filter:blur(14px);font:700 10px/1.25 Inter,"Noto Sans Thai",system-ui,sans-serif;white-space:nowrap}
  #mmd-global-member-control-v1 .mmd-gm-dot{display:block;width:7px;height:7px;flex:0 0 7px;border-radius:50%;background:#8d8479;box-shadow:0 0 0 3px rgba(255,255,255,.04)}
  #mmd-global-member-control-v1 .mmd-gm-copy{display:flex;align-items:center;gap:6px;min-width:0;max-width:100%;white-space:nowrap}
  #mmd-global-member-control-v1 .mmd-gm-copy strong,#mmd-global-member-control-v1 .mmd-gm-copy span{display:block;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
  #mmd-global-member-control-v1 .mmd-gm-copy strong{font-size:10px;color:#fff8ed}
  #mmd-global-member-control-v1 .mmd-gm-copy span{font-size:8px;color:#bfb4a2;letter-spacing:.03em}
  #mmd-global-member-control-v1[data-state="online"] .mmd-gm-dot{background:#73d39b;box-shadow:0 0 0 3px rgba(115,211,155,.09)}
  #mmd-global-member-control-v1[data-private="1"]{border-color:rgba(216,184,111,.42);background:rgba(10,9,8,.92)}
  html[data-mmd-world="public"] #mmd-global-member-control-v1{border-color:rgba(143,38,54,.22);background:rgba(255,250,243,.96);color:#25181b}
  html[data-mmd-world="public"] #mmd-global-member-control-v1 .mmd-gm-copy strong{color:#25181b}
  html[data-mmd-world="public"] #mmd-global-member-control-v1 .mmd-gm-copy span{color:#7c6f72}
  #mmd-global-member-control-v1:focus-visible{outline:2px solid #c6a16a;outline-offset:3px}

  /* Global public header: keep all top-level links to one row on desktop. */
  #mmd-global-public-header .mmdg-inner{min-height:58px;padding-block:4px;gap:10px}
  #mmd-global-public-header .mmdg-inner #mmd-global-member-control-v1{position:static;top:auto;right:auto;flex:0 1 auto;max-width:min(190px,22vw);height:34px;margin-left:auto}
  @media(min-width:1001px){
    #mmd-global-public-header .mmdg-inner .mmdg-nav{display:flex!important;grid-template-columns:none;align-items:center;justify-content:flex-end;gap:clamp(12px,2vw,26px)}
    #mmd-global-public-header .mmdg-menu-button{display:none!important}
  }
  /* The extracted global Head previously forced display:grid!important and two columns at 767px. */
  @media(max-width:1000px){
    #mmd-global-public-header .mmdg-inner{min-height:54px;padding-block:4px}
    #mmd-global-public-header .mmdg-inner .mmdg-nav{display:none!important}
    #mmd-global-public-header .mmdg-menu-button{display:flex!important}
    #mmd-global-public-header .mmdg-inner #mmd-global-member-control-v1{max-width:min(160px,40vw)}
  }
  @media(max-width:767px){
    #mmd-global-member-control-v1{right:8px;top:max(11px,env(safe-area-inset-top));height:32px;max-width:min(130px,40vw);padding:0 9px;gap:5px}
    #mmd-global-member-control-v1 .mmd-gm-copy span{display:none}
    #mmd-global-member-control-v1 .mmd-gm-copy strong{font-size:10px}
    #mmd-global-public-header .mmdg-inner #mmd-global-member-control-v1{height:32px;max-width:min(130px,40vw)}
    #mmd-global-public-header .mmdg-mobile-menu nav{grid-template-columns:minmax(0,1fr)}
  }
  @media(prefers-reduced-motion:reduce){#mmd-global-member-control-v1{transition:none}}
  `;
  document.head.appendChild(style);

  const chip=document.createElement("a");
  chip.id="mmd-global-member-control-v1";
  chip.href=LOGIN_PATH;
  chip.dataset.state="guest";
  chip.setAttribute("aria-label","Member profile");
  chip.innerHTML='<i class="mmd-gm-dot" aria-hidden="true"></i><span class="mmd-gm-copy"><strong>MEMBER</strong><span>ACCOUNT</span></span>';
  document.body.appendChild(chip);

  // Join the public header's flex row so the status never overlays navigation.
  // The header may be created at DOMContentLoaded by the separate site Head script.
  function dockMemberChip() {
    const inner=document.querySelector("#mmd-global-public-header .mmdg-inner");
    if(!inner)return false;
    if(chip.parentElement!==inner)inner.insertBefore(chip,inner.querySelector(".mmdg-menu-button"));
    return true;
  }
  if(!dockMemberChip()){
    const observer=new MutationObserver(()=>{
      if(dockMemberChip())observer.disconnect();
    });
    observer.observe(document.body,{childList:true,subtree:true});
    setTimeout(()=>observer.disconnect(),3000);
  }

  function clean(value){return String(value==null?"":value).trim()}
  function pick(obj,keys){for(const key of keys){let value=obj;for(const part of key.split(".")){value=value==null?undefined:value[part]}if(value!==undefined&&value!==null&&clean(value)!=="")return value}return""}
  function privateAccess(profile,tier){
    const raw=clean(profile.private_access||profile.private_status||pick(profile,["entitlement.private","membership.private_access","member.private_access"])).toLowerCase();
    return /^(standard|premium|vip|svip|blackcard|black card)$/.test(clean(tier).toLowerCase())||/active|granted|true|yes|private/.test(raw);
  }
  fetch("/member/api/liff/profile",{credentials:"same-origin",cache:"no-store",headers:{accept:"application/json"}})
    .then(async(response)=>{
      const payload=await response.json().catch(()=>null);
      if(!response.ok||!payload||payload.ok!==true)throw new Error("member_session_unavailable");
      return payload.data&&typeof payload.data==="object"?payload.data:payload;
    })
    .then((profile)=>{
      const name=pick(profile,["per_name","display_name","name","member.display_name","member.name","membership.per_name","membership.display_name"])||"MMD MEMBER";
      const tier=pick(profile,["membership.tier","member.tier","tier","membership_level","member_level"])||"MEMBER";
      const hasPrivate=privateAccess(profile,tier);
      chip.href=PROFILE_PATH;
      chip.dataset.state="online";
      chip.dataset.private=hasPrivate?"1":"0";
      chip.querySelector("strong").textContent=name;
      chip.querySelector(".mmd-gm-copy span").textContent=hasPrivate?"PRIVATE · "+String(tier).toUpperCase():String(tier).toUpperCase();
      chip.setAttribute("aria-label","เปิด Member Profile ของ "+name);
      chip.title="เปิด Member Profile ของ "+name;
    })
    .catch(()=>{});
})();
