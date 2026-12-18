/* Payment Confirmation presentation runtime. Receipt evidence remains pending review. */
(() => {
  "use strict";
  const CSS = `
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] {
      padding: 24px;
      background: #171411 !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"][data-payment-private-artwork] {
      --payment-private-photo: url("DESKTOP_IMAGE");
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"]::before {
      content: "" !important;
      display: block !important;
      position: fixed !important;
      inset: 0 !important;
      opacity: 1 !important;
      filter: none !important;
      pointer-events: none;
      background:
        linear-gradient(180deg, transparent 82%, #171411 100%) center top / 100% 56.25vw no-repeat,
        #171411 var(--payment-private-photo, none) center top / 100% auto no-repeat !important;
      z-index: 0 !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"]::after,
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .atelier-hero {
      display: none !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-shell {
      display: block !important;
      position: relative !important;
      max-width: 1152px !important;
      width: 100% !important;
      padding: 0 !important;
      margin: auto !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-brand {
      position: relative !important;
      inset: auto !important;
      display: inline-flex !important;
      min-height: 56px !important;
      padding: 0 !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-brand img {
      width: 64px !important;
      height: 32px !important;
      margin: 0 !important;
    }
    .mpc-language {
      float: right;
      position: relative;
      z-index: 2;
      min-height: 44px;
      font: inherit;
      border: 1px solid #9c8059;
      border-radius: 8px;
      color: #fff5e7;
      background: #231e19;
      padding: 8px;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-card {
      width: min(510px, 53%) !important;
      margin: clamp(46px, 7vw, 85px) 0 0 !important;
      padding: 30px !important;
      background: rgba(22, 18, 15, .95) !important;
      border: 1px solid #9c8059 !important;
      border-radius: 18px !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-card h1 {
      font-size: 32px !important;
    }
    html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-actions {
      grid-template-columns: 1fr !important;
    }
    .mpc-progress { display: flex; list-style: none; gap: 8px; padding: 0; margin: 24px 0; }
    .mpc-progress li { flex: 1; border-top: 2px solid #635b51; padding-top: 8px; font-size: 12px; color: #c1b7ab; }
    .mpc-progress .is-done, .mpc-progress .is-current { border-color: #e8c788; color: #fbe0b2; }
    @media (max-width: 767px) {
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] { padding: 16px; }
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"][data-payment-private-artwork] {
        --payment-private-photo: url("MOBILE_IMAGE");
      }
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"]::before {
        background:
          linear-gradient(180deg, transparent 28%, #171411 89%) center top / 100% 177.78vw no-repeat,
          #171411 var(--payment-private-photo, none) center top / 100% auto no-repeat !important;
      }
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-card {
        width: min(510px, 100%) !important;
        margin: 14px auto 0 !important;
        padding: 22px !important;
      }
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"][data-payment-private-artwork] .mpc-card {
        margin-top: clamp(224px, 74vw, 360px) !important;
      }
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-card h1 { font-size: 28px !important; }
      html body #mmd-payment-confirmation.atelier[data-atelier-world="private"] .mpc-brand img {
        width: 56px !important;
        height: 28px !important;
      }
      .mpc-language { max-width: 116px; }
    }
  `;
  const root = document.querySelector("[data-mpc]");
  if (!root || root.dataset.ready) return;
  root.dataset.ready = "1";
  const params = new URLSearchParams(location.search);
  const first = (...keys) => keys.map(key => (params.get(key) || "").trim()).find(Boolean) || "";
  const amount = first("amount", "amt", "balance");
  const method = first("method", "payment_method").toLowerCase();
  const reference = first("payment_ref", "ref", "booking_ref", "session_id", "s");
  const safeReference = reference.length > 22 ? reference.slice(0,10) + "…" + reference.slice(-6) : reference;
  const copy = {
    th: {lang:"th",title:"ได้รับหลักฐานแล้วครับ",lead:"MMD กำลังตรวจสอบยอดชำระให้ครับ",payment:"การชำระเงิน",status:"สถานะการชำระเงิน",review:"กำลังตรวจยอด",note:"ดูผลการตรวจสอบได้ที่ MY MMD ครับ",steps:["รับหลักฐาน","ตรวจยอด","อัปเดตสถานะ"],amount:"ยอดตามข้อมูลที่ส่งมา",method:"วิธีชำระ",details:"รายละเอียด",reference:"เลขอ้างอิง",home:"กลับไป MY MMD",payments:"ดูสถานะการชำระเงิน",chat:"คุยกับ MMD",bank:"โอนผ่านธนาคาร",card:"บัตร"},
    en: {lang:"en",title:"Proof received",lead:"MMD is checking your payment. You do not need to send your proof again.",payment:"Payment",status:"Payment status",review:"Under review",note:"Your status in SĪGIL will update once the review is complete.",steps:["Proof received","Under review","Status update"],amount:"Submitted amount",method:"Payment method",details:"Details",reference:"Reference",home:"Back to MY MMD",payments:"View payment status",chat:"Contact MMD",bank:"Bank transfer",card:"Card"},
    zh: {lang:"zh-Hans",title:"已收到付款凭证",lead:"MMD 正在核对您的付款，无需重复提交凭证。",payment:"付款",status:"付款状态",review:"核对中",note:"核对完成后，SĪGIL 中的状态将会更新。",steps:["已收到凭证","核对中","更新状态"],amount:"提交的金额",method:"付款方式",details:"详情",reference:"参考编号",home:"返回 MY MMD",payments:"查看付款状态",chat:"联系 MMD",bank:"银行转账",card:"银行卡"}
  };
  const setText = (selector, value) => {const el = root.querySelector(selector); if (el) el.textContent = value;};
  const selector = document.createElement("select");
  selector.className = "mpc-language";
  selector.setAttribute("aria-label", "Language / ภาษา / 语言");
  for (const [value,label] of [["th","ไทย"],["en","English"],["zh","简体中文"]]) {
    const option = document.createElement("option"); option.value = value; option.textContent = label; selector.append(option);
  }
  const requested = first("lang").toLowerCase();
  selector.value = requested.startsWith("zh") ? "zh" : requested === "en" ? "en" : "th";
  const brand = root.querySelector(".mpc-brand");
  brand?.after(selector);
  root.querySelector(".atelier-caption")?.remove();
  const card = root.querySelector(".mpc-card");
  if (card && !card.querySelector("h1")) {
    const heading = document.createElement("h1");
    const lead = document.createElement("p");
    lead.className = "mpc-lead";
    card.prepend(heading, lead);
  }
  let progress = root.querySelector(".mpc-progress");
  if (!progress) {progress = document.createElement("ol");progress.className = "mpc-progress";root.querySelector(".mpc-lead")?.after(progress);}
  const isPrivate = root.dataset.atelierWorld === "private";
  if (isPrivate) {
    const base = new URL(".", document.currentScript.src);
    const style = document.createElement("style");
    style.id = "mpc-kenji-runtime-design";
    style.textContent = CSS.replaceAll("DESKTOP_IMAGE", new URL("assets/payment-private-desktop.webp", base).href).replaceAll("MOBILE_IMAGE", new URL("assets/payment-private-mobile.webp", base).href);
    document.head.append(style);
    const hero = root.querySelector(".atelier-hero");
    if (hero) hero.hidden = true;
  }
  const layoutStyle = document.createElement("style");
  layoutStyle.textContent = `
    #mmd-payment-confirmation .mpc-card {max-width: 580px; margin-inline: auto}
    #mmd-payment-confirmation .mpc-quote-layout {
      display: grid; grid-template-columns: minmax(0, 1fr); gap: 12px; align-items: start; margin: 16px 0;
    }
    #mmd-payment-confirmation .mpc-quote-layout[hidden] { display: none; }
    @media (min-width: 820px) {
      #mmd-payment-confirmation .mpc-quote-layout:has(> section:not([hidden]) + section:not([hidden])) {
        grid-template-columns: minmax(0, 5fr) minmax(0, 6fr);
      }
    }
    #mmd-payment-confirmation .mpc-quote-cover {
      min-width: 0; margin: 0; padding: 14px 16px; border: 1px solid var(--at-line);
      border-radius: 14px; background: var(--at-panel); color: var(--at-text);
    }
    #mmd-payment-confirmation .mpc-quote-cover[hidden] { display: none; }
    #mmd-payment-confirmation .mpc-quote-cover h2 {
      margin: 0 0 10px; font-size: 18px; line-height: 1.4;
      color: var(--at-text); -webkit-text-fill-color: var(--at-text); background: none;
    }
    #mmd-payment-confirmation .mpc-quote-cover dl { display: grid; gap: 0; margin: 0; }
    #mmd-payment-confirmation .mpc-quote-cover .mpc-quote-row {
      display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
      gap: 12px; align-items: baseline; padding: 8px 0;
      border-top: 1px solid var(--at-line); font-size: 14px;
    }
    #mmd-payment-confirmation .mpc-quote-cover dt { color: var(--at-muted); overflow-wrap: anywhere; }
    #mmd-payment-confirmation .mpc-quote-cover dd {
      margin: 0; color: var(--at-text); -webkit-text-fill-color: var(--at-text);
      text-align: right; font-weight: 650; overflow-wrap: anywhere; font-variant-numeric: tabular-nums;
    }
    #mmd-payment-confirmation .mpc-quote-cover .is-total { font-size: 16px; }
    html body #mmd-payment-confirmation .mpc-quote-cover .mpc-quote-row.is-balance dd {
      color: var(--at-accent) !important; -webkit-text-fill-color: var(--at-accent) !important;
    }
    #mmd-payment-confirmation .mpc-quote-cover summary {
      min-height: 44px; padding: 11px 0; color: var(--at-text); -webkit-text-fill-color: var(--at-text);
      cursor: pointer; font-size: 14px;
    }
    #mmd-payment-confirmation .mpc-quote-cover summary:focus-visible { outline: 2px solid var(--at-accent); outline-offset: 3px; }
    #mmd-payment-confirmation .mpc-quote-cover details { margin-top: 4px; }
    #mmd-payment-confirmation .mpc-actions {display: grid; grid-template-columns: 1fr; gap: 10px; margin-top: 20px}
    #mmd-payment-confirmation .mpc-actions a {display: flex; align-items: center; justify-content: center; min-height: 52px; padding: 12px 18px; border-radius: 12px; text-align: center; text-decoration: none}
    #mmd-payment-confirmation .mpc-actions a:focus-visible {outline: 3px solid #c18c47; outline-offset: 3px}
    @media (max-width: 600px) {
      html body #mmd-payment-confirmation[data-confirm-curated="payment"] .mpc-curated-intro {
        min-height: clamp(248px, 75vw, 330px);
      }
    }
  `;
  document.head.append(layoutStyle);
  let details = null;
  let priceError = false;
  const layout = document.createElement("div");
  layout.className = "mpc-quote-layout";
  layout.hidden = true;
  const jobPanel = document.createElement("section");
  jobPanel.className = "mpc-quote-cover";
  const jobTitle = document.createElement("h2");
  const jobRows = document.createElement("dl");
  jobPanel.append(jobTitle, jobRows);
  const cover = document.createElement("section");
  cover.className = "mpc-quote-cover";
  cover.hidden = true;
  const coverTitle = document.createElement("h2");
  const coverRows = document.createElement("dl");
  const detailPanel = document.createElement("details");
  const detailToggle = document.createElement("summary");
  const detailRows = document.createElement("dl");
  detailPanel.append(detailToggle, detailRows);
  cover.append(coverTitle, coverRows, detailPanel);
  layout.append(jobPanel, cover);
  progress.before(layout);

  const quoteCopy = {
    th: {summary:"สรุปยอดชำระ",job:"รายละเอียดงาน",details:"ดูรายละเอียดราคา",name:"ชื่อลูกค้า",format:"ประเภทงาน",options:"บริการเสริม",before:"ราคาก่อนลด",after:"ราคาหลังลด",net:"ยอดสุทธิ",discount:"ส่วนลด",noDiscount:"ไม่มีส่วนลด",travel:"ค่าเดินทาง",included:"รวมในยอดสุทธิแล้ว",deposit:"มัดจำที่ตกลง",due:"ยอดที่ต้องชำระครั้งนี้",remaining:"ยอดคงเหลือ",collection:"กำหนดชำระยอดคงเหลือ",end:"เมื่อจบงาน",start:"ก่อนเริ่มงาน",date:"วันและเวลา",venue:"สถานที่",reason:"รายละเอียดส่วนลด",service:"ค่าบริการ"},
    en: {summary:"Payment summary",job:"Job details",details:"View price breakdown",name:"Client",format:"Job type",options:"Add-ons",before:"Before discount",after:"After discount",net:"Total",discount:"Discount",noDiscount:"No discount",travel:"Travel",included:"Included in total",deposit:"Agreed deposit",due:"Due for this payment",remaining:"Balance",collection:"Balance due",end:"After the job",start:"Before work starts",date:"Date and time",venue:"Location",reason:"Discount details",service:"Service"},
    zh: {summary:"付款摘要",job:"工作详情",details:"查看价格明细",name:"客户",format:"工作类型",options:"附加服务",before:"优惠前金额",after:"优惠后金额",net:"总额",discount:"优惠",noDiscount:"无优惠",travel:"交通费",included:"已计入总额",deposit:"约定订金",due:"本次应付",remaining:"剩余款项",collection:"剩余款项支付时间",end:"工作结束后",start:"工作开始前",date:"日期和时间",venue:"地点",reason:"优惠详情",service:"服务费"}
  };
  const jobLabels = {
    dining: ["รับประทานอาหาร", "Dining", "用餐"], event: ["อีเวนต์", "Event", "活动"], party: ["ปาร์ตี้", "Party", "派对"],
    travel: ["เดินทาง", "Travel", "旅行"], guest_care: ["ดูแลแขก", "Guest care", "宾客接待"],
    social_appearance: ["ออกงานสังคม", "Social appearance", "社交活动"], brand_guest: ["แขกของแบรนด์", "Brand guest", "品牌嘉宾"],
    city_companion: ["เพื่อนเที่ยวในเมือง", "City companion", "城市陪同"], other: ["งานอื่น ๆ", "Other job", "其他工作"],
    pn: ["PN", "PN", "PN"], vip: ["VIP", "VIP", "VIP"]
  };

  function renderPrices(lang) {
    jobRows.replaceChildren();
    coverRows.replaceChildren();
    detailRows.replaceChildren();
    const labels = quoteCopy[lang];
    coverTitle.textContent = labels.summary;
    jobTitle.textContent = labels.job;
    detailToggle.textContent = labels.details;
    if (!details || priceError) { layout.hidden = true; return; }

    const pricing = details.pricing || {};
    const billing = details.billing?.schema === "customer_billing_breakdown_v1" ? details.billing : {};
    const payment = details.payment || {};
    const terms = details.curated_payment_terms;
    const privateJob = details.model_work_lane === "private_model" && pricing.deposit_policy !== "public_model_v1";
    const job = details.job_summary;
    const locale = lang === "zh" ? "zh-CN" : lang;
    const money = value => new Intl.NumberFormat(locale, { style:"currency", currency:"THB" }).format(value);
    const validMoney = value => typeof value === "number" && Number.isFinite(value) && value >= 0;
    const row = (list, label, value, total = false) => {
      if (typeof value !== "string" || !value.trim()) return;
      const line = document.createElement("div");
      line.className = total ? "mpc-quote-row is-total" : "mpc-quote-row";
      if (label === labels.remaining || label === labels.due) line.classList.add("is-balance", "is-total");
      const key = document.createElement("dt");
      const entry = document.createElement("dd");
      key.textContent = label;
      entry.textContent = value;
      line.append(key, entry);
      list.append(line);
    };
    const cashRow = (list, label, value, total) => {
      if (validMoney(value)) row(list, label, money(value), total);
    };

    if (job?.format) {
      const format = jobLabels[job.format.toLowerCase()];
      row(jobRows, labels.name, details.client_name);
      row(jobRows, labels.format, format?.[lang === "th" ? 0 : lang === "en" ? 1 : 2] || job.format);
      if (Array.isArray(job.options) && job.options.length) {
        row(jobRows, labels.options, job.options.map(option => option.toUpperCase()).join(" · "));
      }
      if (/^\d{4}-\d{2}-\d{2}$/.test(details.job_date || "")) {
        const day = new Date(details.job_date + "T12:00:00+07:00");
        if (!Number.isNaN(day.valueOf())) {
          const time = new Intl.DateTimeFormat(locale, {
            hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: "Asia/Bangkok",
          });
          const times = [details.start_time, details.end_time].map(value => {
            if (typeof value !== "string") return "";
            if (/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) return value;
            if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return "";
            const instant = new Date(value);
            return Number.isNaN(instant.valueOf()) ? "" : time.format(instant);
          }).filter(Boolean);
          const date = new Intl.DateTimeFormat(locale, { dateStyle: "medium", timeZone: "Asia/Bangkok" }).format(day);
          row(jobRows, labels.date, [date, times.join("–")].filter(Boolean).join(" · "));
        }
      }
      row(jobRows, labels.venue, details.location_name);
    }

    const net = billing.total_thb ?? pricing.net_price_thb;
    const discount = billing.discount_thb ?? pricing.discount_thb;
    const discounted = validMoney(discount) && discount > 0;
    // Only the billing service price needs separately added travel.
    const travel = billing.travel_treatment === "added" ? billing.travel_fee_thb : 0;
    const before = validMoney(billing.original_price_thb) && validMoney(travel)
      ? billing.original_price_thb + travel : pricing.full_price_thb;
    const noDiscount = discount === 0 || (discount == null && validMoney(net) && net === before);
    cashRow(coverRows, labels.before, before ?? (noDiscount ? net : undefined));
    if (discounted) row(coverRows, labels.discount, "−" + money(discount));
    else if (noDiscount) row(coverRows, labels.discount, labels.noDiscount);
    cashRow(coverRows, discounted ? labels.after : labels.net, net, true);

    if (terms && payment.stage !== "full" && validMoney(terms.deposit_amount_thb)) {
      cashRow(coverRows, labels.deposit, terms.deposit_amount_thb);
      row(coverRows, labels.collection, terms.balance_due_when === "after_work" ? labels.end : labels.start);
    } else if (payment.stage === "deposit" && pricing.deposit_due_thb > 0) {
      cashRow(coverRows, labels.deposit, pricing.deposit_due_thb);
    }
    if (payment.collection_pending) cashRow(coverRows, labels.remaining, payment.amount_due_thb);
    else if ((terms || privateJob) && payment.stage === "deposit" && pricing.balance_thb > 0) {
      cashRow(coverRows, labels.remaining, pricing.balance_thb);
    } else if (!payment.verified && payment.accepting_payment !== false && payment.stage !== "deposit" && payment.amount_due_thb > 0) {
      cashRow(coverRows, labels.due, payment.amount_due_thb);
    }

    for (const item of Array.isArray(billing.service_items) ? billing.service_items : []) {
      if (!item || typeof item.label !== "string") continue;
      cashRow(detailRows, item.label === "ค่าบริการ" ? labels.service : item.label, item.amount_thb);
    }
    if (billing.travel_fee_thb > 0 && ["included", "added"].includes(billing.travel_treatment)) {
      cashRow(detailRows, billing.travel_treatment === "included" ? labels.travel + " · " + labels.included : labels.travel, billing.travel_fee_thb);
    }
    if (discounted) row(detailRows, labels.reason, billing.discount_reason);
    detailPanel.hidden = detailRows.childElementCount === 0;
    cover.hidden = coverRows.childElementCount === 0 && detailPanel.hidden;
    jobPanel.hidden = jobRows.childElementCount === 0;
    layout.hidden = cover.hidden && jobPanel.hidden;
  }
  const states = {
    th: {
      loading: ["กำลังเปิดสถานะการชำระเงิน", "รอสักครู่ครับ", "กำลังตรวจสถานะ", ""],
      unpaid: ["รายการชำระเงินของคุณ", "ยังไม่ได้รับหลักฐานการชำระเงินสำหรับรายการนี้ครับ", "รอหลักฐานการชำระเงิน", "ดูยอดและช่องทางชำระเงินด้านล่างได้เลยครับ"],
      received: ["ได้รับหลักฐานแล้วครับ", "MMD กำลังตรวจสอบยอดชำระให้ครับ", "กำลังตรวจยอด", "ดูผลการตรวจสอบได้ที่ MY MMD ครับ"],
      verified: ["ยืนยันยอดแล้วครับ", "MMD ตรวจสอบการชำระเงินเรียบร้อยแล้ว ขอบคุณครับ", "ยืนยันยอดแล้ว", "ดูสถานะงานต่อได้ใน MY MMD"],
      error: ["ยังเปิดสถานะไม่ได้ครับ", "กรุณาเปิดลิงก์รายการชำระเงินอีกครั้ง", "ยังยืนยันสถานะไม่ได้", ""]
    },
    en: {
      loading: ["Loading payment status", "Please wait a moment.", "Checking status", ""],
      unpaid: ["Your payment", "No payment proof has been received for this item yet.", "Awaiting payment proof", "Use your original payment link to continue."],
      received: ["Proof received", "MMD is checking your payment. You do not need to send your proof again.", "Under review", "Your status in SĪGIL will update after review."],
      verified: ["Payment confirmed", "MMD has verified your payment. Thank you.", "Payment confirmed", "View your job status in MY MMD."],
      error: ["Status unavailable", "Please reopen your payment link.", "Status could not be confirmed", ""]
    },
    zh: {
      loading: ["正在加载付款状态", "请稍候。", "正在查询状态", ""],
      unpaid: ["您的付款", "此项目尚未收到付款凭证。", "等待付款凭证", "请使用原付款链接继续操作。"],
      received: ["已收到付款凭证", "MMD 正在核对您的付款，无需重复提交凭证。", "核对中", "核对完成后，SĪGIL 中的状态将会更新。"],
      verified: ["付款已确认", "MMD 已完成付款核对，谢谢您。", "付款已确认", "请在 MY MMD 查看工作状态。"],
      error: ["暂时无法加载状态", "请重新打开付款链接。", "暂时无法确认状态", ""]
    }
  };
  function render() {
    const text = copy[selector.value];
    renderPrices(selector.value);
    document.documentElement.lang = text.lang;
    root.lang = text.lang;
    document.title = text.payment + (root.dataset.paymentWorld === "public" ? " · MMD Privé" : " · SĪGIL");
    progress.setAttribute("aria-label", text.status);
    const phase = priceError ? "error" : !details ? "loading"
      : details.payment?.verified === true ? "verified"
      : details.payment?.proof_received === true ? "received" : "unpaid";
    const waitingForJob = details?.payment?.collection_pending === true;
    const deferred = {
      th: ["ชำระเมื่อจบงาน", "ยอดคงเหลือจะเปิดให้ชำระเมื่อจบงานครับ", "รอจบงาน", ""],
      en: ["Payment due after the job", "The remaining balance can be paid once work is finished.", "Awaiting job completion", ""],
      zh: ["工作结束后付款", "工作完成后可支付剩余款项。", "等待工作结束", ""]
    };
    const stateText = waitingForJob && phase === "unpaid" ? deferred[selector.value] : states[selector.value][phase];
    setText(".mpc-card h1", stateText[0]);
    setText(".mpc-lead", stateText[1]);
    setText(".mpc-kicker", text.status);
    setText(".mpc-brand small", text.payment);
    const publicPayment = root.dataset.paymentWorld === "public";
    setText(".mpc-status strong", stateText[2]);
    setText(".mpc-status p", publicPayment ? stateText[3].replace("SĪGIL", "MY MMD") : stateText[3]);
    setText("[data-mpc-amount-wrap] span", text.amount);
    setText("[data-mpc-method-wrap] span", text.method);
    setText("[data-mpc-details] summary", text.details);
    setText("[data-mpc-ref]", text.reference + ": " + safeReference);
    root.querySelectorAll(".mpc-actions a").forEach(link => {
      const path = new URL(link.href, location.href).pathname;
      link.textContent = path === "/my-mmd/payments" ? text.payments : path === "/member/my-mmd" ? text.home : text.chat;
    });
    progress.replaceChildren(...text.steps.map((label,index) => {
      const item = document.createElement("li");item.textContent = label;
      const step = phase === "verified" ? 2 : phase === "received" ? 1 : 0;
      item.className = index < step ? "is-done" : index === step ? "is-current" : "";
      if (index === step) item.setAttribute("aria-current","step");
      return item;
    }));
    if (amount) {
      const clean = amount.replace(/[^\d.]/g, "");const number = Number(clean);
      setText("[data-mpc-amount]", clean && Number.isFinite(number) ? new Intl.NumberFormat(text.lang, {style:"currency",currency:"THB",maximumFractionDigits:2}).format(number) : amount);
      root.querySelector("[data-mpc-amount-wrap]")?.removeAttribute("hidden");
    }
    if (method) {
      const labels = {promptpay:"PromptPay",bank:text.bank,bank_transfer:text.bank,transfer:text.bank,card:text.card,paypal:"PayPal / " + text.card,paypal_card:"PayPal / " + text.card};
      setText("[data-mpc-method]", labels[method] || method);
      root.querySelector("[data-mpc-method-wrap]")?.removeAttribute("hidden");
    }
    if (reference) root.querySelector("[data-mpc-details]")?.removeAttribute("hidden");
    if (details) root.querySelector("[data-mpc-amount-wrap]")?.setAttribute("hidden", "");
  }
  selector.addEventListener("change",render);
  render();
  const signedToken = params.get("t");
  if (!signedToken) {priceError = true;render();}
  let requestVersion = 0;
  if (signedToken) {
    document.addEventListener("mmd:payment-choice-changed", refresh);
    refresh();
  }
  function refresh() {
    const version = ++requestVersion;
    fetch("https://sigil.mmdbkk.com/v1/confirm/details", {
      method: "POST", credentials: "omit", headers: {"content-type":"application/json"},
      body: JSON.stringify({t:signedToken,expected_role:"customer"})
    }).then(async response => {
      const data = await response.json();
      if (version !== requestVersion) return;
      if (!response.ok || !data.ok || data.role !== "customer") throw new Error("price_details_unavailable");
      if (data.model_work_lane === "public_model" || data.pricing?.deposit_policy === "public_model_v1") {
        root.dataset.paymentWorld = "public";
        root.dataset.atelierWorld = "public";
        root.querySelector(".atelier-hero")?.setAttribute("hidden", "");
        if (brand) {
          const name = document.createElement("strong");
          name.textContent = "MMD Privé";
          brand.setAttribute("aria-label", "MMD Privé");
          brand.replaceChildren(name, document.createElement("small"));
        }
        const style = document.createElement("style");
        style.textContent = `
          #mmd-payment-confirmation[data-payment-world="public"]{background:#fbfaf8!important;color:#211b1e}
          #mmd-payment-confirmation[data-payment-world="public"]::before,
          #mmd-payment-confirmation[data-payment-world="public"]::after,
          #mmd-payment-confirmation[data-payment-world="public"] .atelier-hero{display:none!important}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-shell{display:block;padding:24px 0 44px}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-brand{position:relative;inset:auto;display:inline-flex;min-height:44px}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-brand strong{font-size:11px;letter-spacing:.06em}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-card{margin:24px 0 0;background:#fff;box-shadow:none}
          #mmd-payment-confirmation[data-payment-world="public"] :is(.mpc-summary-item span,.mpc-status p,.mpc-brand small){color:#57454d!important;-webkit-text-fill-color:#57454d!important}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-actions a[href*="lin.ee"]{color:#79101c!important;-webkit-text-fill-color:#79101c!important;border-color:#a46b76}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-language{background:#fff;color:#211b1e;border-color:#e1d4d8}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-progress li{color:#695860;border-color:#e1d4d8}
          #mmd-payment-confirmation[data-payment-world="public"] .mpc-progress :is(.is-current,.is-done){color:#941523;border-color:#941523}
        `;
        document.head.append(style);
      } else if (isPrivate) {
        root.setAttribute("data-payment-private-artwork", "");
      }
      details = data;priceError = false;render();
    }).catch(() => {if (version === requestVersion) {priceError = true;render();}});
  }
})();
