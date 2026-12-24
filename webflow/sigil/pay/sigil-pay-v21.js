(function(){
  "use strict";

  var root=document.getElementById("sigil-pay-v21");
  if(!root||root.dataset.ready==="1")return;
  root.dataset.ready="1";

  var $=function(s){return root.querySelector(s);};
  var $$=function(s){return Array.from(root.querySelectorAll(s));};
  var clean=function(v){return String(v==null?"":v).trim();};
  var num=function(v){if(v===null||v===undefined||v==="")return null;var n=Number(v);return Number.isFinite(n)?n:null;};
  var money=function(v){
    var n=num(v);
    return n==null?"—":"฿"+n.toLocaleString("th-TH",{minimumFractionDigits:0,maximumFractionDigits:2});
  };
  var safeHttps=function(v){
    try{var u=new URL(clean(v));return u.protocol==="https:"?u.toString():"";}catch(e){return"";}
  };

  var API=clean(root.dataset.apiBase||"https://sigil.mmdbkk.com").replace(/\/+$/,"");
  var DETAILS=API+clean(root.dataset.detailsPath||"/v1/confirm/details");
  var INSTRUCTIONS=API+clean(root.dataset.instructionsPath||"/v1/confirm/payment-instructions");
  var PROOF=API+clean(root.dataset.proofPath||"/v1/pay/slip/evidence");
  var CHOICE=API+clean(root.dataset.choicePath||"/v1/confirm/payment-choice");
  var PROMO=API+clean(root.dataset.promoPath||"/v1/confirm/apply-promo");
  var params=new URLSearchParams(location.search);
  var token=tokenFromUrl();
  var payment=null;
  var instructions=null;
  var proofFile=null;
  var objectUrl="";
  var paymentChoiceBusy=false;

  function tokenFromUrl(){
    var direct=clean(params.get("t"));
    if(direct)return direct;
    var state=clean(params.get("liff.state")||params.get("liff_state"));
    if(!state)return"";
    try{
      var decoded=decodeURIComponent(state).replace(/^\?/,"");
      return clean(new URLSearchParams(decoded).get("t"));
    }catch(e){return"";}
  }

  function text(sel,value){
    var el=$(sel);
    if(el)el.textContent=value==null?"":String(value);
  }

  function setHidden(sel,hidden){
    var el=$(sel);
    if(el)el.hidden=!!hidden;
  }

  function stageLabel(v){
    var s=clean(v).toLowerCase();
    if(s==="deposit")return"มัดจำ";
    if(s==="balance"||s==="final")return"ยอดคงเหลือ";
    if(s==="full")return"ชำระเต็มจำนวน";
    if(s==="membership")return"ค่าสมาชิก";
    return"ยอดที่ต้องชำระ";
  }

  function statusMeta(data){
    var p=data&&data.payment||{};
    if(p.verified===true){
      return{label:"ยืนยันยอดแล้ว",copy:"MMD ยืนยันยอดนี้เรียบร้อยแล้วครับ",lock:true};
    }
    if(p.proof_received===true){
      return{label:"กำลังตรวจสอบ",copy:"MMD ได้รับสลิปแล้วครับ ตอนนี้กำลังตรวจยอด ไม่ต้องส่งซ้ำ",lock:true};
    }
    return{label:"รอการชำระเงิน",copy:"ชำระแล้วส่งสลิปครั้งเดียว จากนั้น MMD จะตรวจยอดต่อให้ครับ",lock:false};
  }

  function formatDate(v){
    var raw=clean(v);
    if(!raw)return"MMD กำลังยืนยัน";
    var iso=/^\d{4}-\d{2}-\d{2}$/.test(raw)?raw+"T12:00:00+07:00":raw;
    var d=new Date(iso);
    if(Number.isNaN(d.getTime()))return raw;
    try{
      return new Intl.DateTimeFormat("th-TH",{day:"numeric",month:"short",year:"numeric",timeZone:"Asia/Bangkok"}).format(d);
    }catch(e){return raw;}
  }

  function formatTime(v){
    var raw=clean(v);
    if(!raw)return"";
    var d=new Date(raw);
    if(!Number.isNaN(d.getTime())){
      try{
        return new Intl.DateTimeFormat("th-TH",{hour:"2-digit",minute:"2-digit",hour12:false,timeZone:"Asia/Bangkok"}).format(d).replace(" น.","");
      }catch(e){}
    }
    var m=raw.match(/(?:T|\s)(\d{2}:\d{2})/);
    if(m)return m[1];
    var m2=raw.match(/^(\d{1,2}:\d{2})/);
    return m2?m2[1]:raw;
  }

  function serviceLabel(v){
    var raw=clean(v);
    if(!raw)return"Private Session";
    return raw.split(/[:|]/).map(function(part){
      var p=clean(part).replace(/[_-]+/g," ");
      var low=p.toLowerCase();
      if(low==="pn")return"PN";
      if(low==="vip")return"VIP";
      if(low==="svip")return"SVIP";
      if(low==="mms")return"MMS";
      return p.charAt(0).toUpperCase()+p.slice(1);
    }).filter(Boolean).join(" · ");
  }

  async function fetchJson(url,options){
    var controller=new AbortController();
    var timer=setTimeout(function(){controller.abort();},15000);
    try{
      var res=await fetch(url,Object.assign({
        cache:"no-store",
        credentials:"omit",
        signal:controller.signal
      },options||{}));
      var data=await res.json().catch(function(){return{};});
      if(!res.ok)throw new Error(clean(data.error||data.message)||("HTTP "+res.status));
      return data;
    }finally{
      clearTimeout(timer);
    }
  }

  function showError(title,message,requiresReview){
    setHidden("[data-sp21-retry]",!!requiresReview);
    text("[data-sp21-error-title]",title);
    text("[data-sp21-error-message]",message);
    setHidden("[data-sp21-loading]",true);
    setHidden("[data-sp21-content]",true);
    setHidden("[data-sp21-error]",false);
    root.removeAttribute("aria-busy");
  }

  function showSignupReview(error){
    if(clean(error&&error.message)!=="liff_signup_legacy_amount_requires_review")return false;
    showError(
      "รายการสมัครนี้ต้องตรวจสอบก่อนครับ",
      "กรุณาติดต่อ MMD เพื่อตรวจสอบรายการเดิม หากโอนแล้วให้เก็บสลิปไว้ ไม่ต้องโอนซ้ำหรือสมัครใหม่ครับ",
      true
    );
    return true;
  }

  function syncProofLock(meta){
    var form=$("[data-sp21-proof-form]");
    var state=$("[data-sp21-proof-state]");
    if(!form||!state)return;
    if(meta.lock){
      form.hidden=true;
      state.hidden=false;
      state.textContent=meta.copy;
    }else{
      form.hidden=false;
      state.hidden=true;
      state.textContent="";
    }
  }

  function syncPromo(meta,stage,hasDiscount){
    // The server is the only authority: it rejects anything but a fresh deposit-stage
    // session. The browser merely avoids offering the field when it cannot apply.
    var show=!meta.lock&&clean(stage).toLowerCase()==="deposit"&&(!hasDiscount||promoApplied);
    setHidden("[data-sp21-promo]",!show);
  }

  var promoApplied=false;

  var PROMO_ERRORS={
    promo_code_invalid_format:"รหัสมี 6 หลัก เป็นตัวอักษรหรือตัวเลขเท่านั้นครับ",
    CARE_BACK_CODE_INVALID:"ไม่พบรหัสนี้ ตรวจตัวอักษรอีกครั้งครับ",
    CARE_BACK_CODE_NOT_FOUND:"ไม่พบรหัสนี้ ตรวจตัวอักษรอีกครั้งครับ",
    CARE_BACK_CODE_OWNER_MISMATCH:"รหัสนี้ไม่ใช่ของลูกค้ารายการนี้ครับ ตรวจรหัสอีกครั้งหรือทัก MMD",
    CARE_BACK_COUPON_USED:"รหัสนี้ถูกใช้สิทธิ์ไปแล้วครับ",
    CARE_BACK_COUPON_EXPIRED:"รหัสนี้หมดอายุแล้วครับ",
    CARE_BACK_COUPON_NOT_READY:"รหัสนี้ยังไม่พร้อมใช้งานครับ ทัก MMD ได้เลย",
    CARE_BACK_COUPON_UNAVAILABLE:"รหัสนี้ยังไม่พร้อมใช้งานครับ ทัก MMD ได้เลย",
    CARE_BACK_WISH_REQUIRED:"รหัสนี้ยังไม่พร้อมใช้งานครับ ทัก MMD ได้เลย",
    discount_already_applied:"รายการนี้มีส่วนลดอยู่แล้วครับ",
    promo_already_applied:"รายการนี้ใช้รหัสส่วนลดไปแล้วครับ",
    service_date_outside_window:"วันใช้บริการอยู่เกิน 90 วันนับจากวันนี้ ยังใช้รหัสนี้ไม่ได้ครับ",
    payment_already_verified:"ยอดนี้ยืนยันแล้วครับ ใช้รหัสเพิ่มไม่ได้",
    promo_only_on_deposit_stage:"รหัสนี้ใช้ได้ตอนชำระมัดจำเท่านั้นครับ"
  };

  function promoStatus(message,kind){
    var el=$("[data-sp21-promo-status]");
    if(!el)return;
    el.textContent=message||"";
    el.classList.toggle("is-error",kind==="error");
    el.classList.toggle("is-ok",kind==="ok");
  }

  async function refreshDetails(){
    var data=await fetchJson(DETAILS,{
      method:"POST",
      headers:{"Accept":"application/json","Content-Type":"application/json"},
      body:JSON.stringify({t:token,expected_role:"customer"})
    });
    if(data.ok!==true||data.authority!=="payments-worker"||data.schema!=="confirmation_details_v1"||data.role!=="customer")throw new Error("confirmation_details_invalid");
    renderDetails(data);
  }

  var promoToggle=$("[data-sp21-promo-toggle]");
  var promoForm=$("[data-sp21-promo-form]");
  var promoInput=$("[data-sp21-promo-input]");
  var promoSubmit=$("[data-sp21-promo-submit]");
  var promoBusy=false;

  function promoCode(){return clean(promoInput&&promoInput.value).toUpperCase().replace(/[^A-Z0-9]/g,"");}
  function syncPromoSubmit(){if(promoSubmit)promoSubmit.disabled=promoBusy||promoCode().length!==6;}

  if(promoToggle&&promoForm)promoToggle.addEventListener("click",function(){
    var open=promoForm.hidden;
    promoForm.hidden=!open;
    promoToggle.setAttribute("aria-expanded",open?"true":"false");
    var sign=promoToggle.querySelector("i");
    if(sign)sign.textContent=open?"−":"+";
    if(open&&promoInput)promoInput.focus();
  });

  if(promoInput)promoInput.addEventListener("input",function(){
    var v=promoCode();
    if(promoInput.value!==v)promoInput.value=v;
    promoStatus("");
    syncPromoSubmit();
  });

  if(promoForm)promoForm.addEventListener("submit",async function(ev){
    ev.preventDefault();
    var code=promoCode();
    if(promoBusy||code.length!==6||!token)return;
    promoBusy=true;
    syncPromoSubmit();
    promoStatus("กำลังตรวจรหัสครับ");
    try{
      var res=await fetchJson(PROMO,{
        method:"POST",
        headers:{"Accept":"application/json","Content-Type":"application/json"},
        body:JSON.stringify({t:token,code:code})
      });
      if(res.ok!==true||res.applied!==true)throw new Error("promo_apply_failed");
      var pct=res.pricing&&num(res.pricing.discount_percent);
      promoApplied=true;
      await refreshDetails();
      loadInstructions();
      if(promoToggle)promoToggle.hidden=true;
      promoForm.hidden=true;
      promoStatus("ใช้รหัสสำเร็จครับ"+(pct?" ลด "+pct+"%":"")+" · ยอดอัปเดตแล้ว","ok");
    }catch(e){
      promoStatus(PROMO_ERRORS[clean(e&&e.message)]||"ใช้รหัสไม่สำเร็จครับ กรุณาลองอีกครั้งหรือทัก MMD","error");
    }finally{
      promoBusy=false;
      syncPromoSubmit();
    }
  });

  function paymentChoiceOptions(){
    return $$("[data-sp21-payment-choice-option]");
  }

  function syncPaymentChoice(data,meta,stage,net){
    var terms=data.curated_payment_terms||{};
    var deposit=num(terms.deposit_amount_thb);
    var eligible=data.model_work_lane==="public_model"&&deposit!=null&&deposit>0&&net!=null&&deposit<net&&
      (stage==="deposit"||stage==="full")&&!meta.lock&&(data.payment||{}).accepting_payment!==false&&
      !(data.payment||{}).collection_pending;
    setHidden("[data-sp21-payment-choice]",!eligible);
    if(!eligible)return;
    text("[data-sp21-choice-deposit-amount]",money(deposit));
    text("[data-sp21-choice-full-amount]",money(net));
    if(stage==="deposit")text("[data-sp21-payment-choice-status]","เมื่อเลือกชำระเต็มจำนวนแล้ว จะเปลี่ยนกลับเป็นมัดจำไม่ได้ครับ");
    paymentChoiceOptions().forEach(function(btn){
      var selected=btn.dataset.sp21PaymentChoiceOption===stage;
      btn.classList.toggle("is-active",selected);
      btn.setAttribute("aria-selected",selected?"true":"false");
      btn.disabled=paymentChoiceBusy||stage==="full"||selected;
    });
  }

  function resetCheckoutForAmountChange(){
    payment=null;
    instructions=null;
    proofFile=null;
    selectedMethod="";
    bankRevealed=false;
    if(fileInput)fileInput.value="";
    if(consent)consent.checked=false;
    if(submit)submit.disabled=true;
    setHidden("[data-sp21-file-card]",true);
    setHidden("[data-sp21-proof-state]",true);
    setHidden("[data-sp21-proof-form]",false);
    setHidden("[data-sp21-tabs]",true);
    text("[data-sp21-file-name]","");
    text("[data-sp21-file-size]","");
    clearPreview();
    setMethod("");
  }

  async function choosePaymentAmount(choice){
    var current=clean(payment&&payment.payment&&payment.payment.stage).toLowerCase();
    if(paymentChoiceBusy||!payment||current!=="deposit"||choice!=="full")return;
    paymentChoiceBusy=true;
    syncPaymentChoice(payment,statusMeta(payment),current,num(payment.pricing&&payment.pricing.net_price_thb));
    resetCheckoutForAmountChange();
    text("[data-sp21-payment-choice-status]",choice==="full"?"กำลังเปลี่ยนเป็นชำระ 100% ครับ":"กำลังเปลี่ยนกลับเป็นมัดจำครับ");
    try{
      var res=await fetchJson(CHOICE,{
        method:"POST",
        headers:{"Accept":"application/json","Content-Type":"application/json"},
        body:JSON.stringify({t:token,expected_role:"customer",choice:choice})
      });
      if(res.ok!==true||res.authority!=="payments-worker"||res.schema!=="customer_payment_choice_v1"||
        res.choice!==choice||res.payment_stage!==choice||!(num(res.amount_due_thb)>0))throw new Error("payment_choice_invalid");
      await refreshDetails();
      var ready=await loadInstructions();
      var label=choice==="full"?"เลือกชำระ 100% แล้ว":"เลือกชำระมัดจำแล้ว";
      text("[data-sp21-payment-choice-status]",label+(ready
        ?" · ยอดและช่องทางชำระอัปเดตแล้ว"
        :" · ยังโหลดช่องทางชำระเงินไม่ได้"));
    }catch(e){
      try{await refreshDetails();await loadInstructions();}catch(recover){}
      var code=clean(e&&e.message);
      text("[data-sp21-payment-choice-status]",
        code==="payment_choice_locked"?"มีสลิปหรือการตรวจยอดแล้ว จึงเปลี่ยนยอดไม่ได้ครับ":
        code==="payment_evidence_intake_in_progress"?"มีรายการกำลังดำเนินการอยู่ กรุณารอสักครู่แล้วลองใหม่ครับ":
        "เปลี่ยนยอดไม่สำเร็จครับ ยอดที่แสดงเป็นยอดล่าสุดจากระบบ กรุณาตรวจก่อนชำระ");
    }finally{
      paymentChoiceBusy=false;
      if(payment)syncPaymentChoice(payment,statusMeta(payment),clean(payment.payment&&payment.payment.stage).toLowerCase(),num(payment.pricing&&payment.pricing.net_price_thb));
    }
  }

  paymentChoiceOptions().forEach(function(btn){
    btn.addEventListener("click",function(){choosePaymentAmount(btn.dataset.sp21PaymentChoiceOption);});
  });

  function renderDetails(data){
    payment=data;
    var p=data.payment||{};
    var pricing=data.pricing||{};
    if(data.model_work_lane === "public_model" || pricing.deposit_policy === "public_model_v1"){
      root.dataset.paymentWorld="public";
      text(".sp21__brand-copy strong","MMD Privé");
      text(".sp21__brand-copy small","ชำระเงิน");
      text(".sp21__verify-banner small","MMD PRIVÉ");
      text(".sp21__eyebrow","สรุปรายการชำระเงิน");
      for(const selector of [".sp21__private",".sp21__verify-banner",".atelier-sigil-logo",".atelier-hero"]){
        const decoration=$(selector);
        if(decoration)decoration.hidden=true;
      }
      text("footer strong","MMD Privé");
    }
    var meta=statusMeta(data);
    var due=num(p.amount_due_thb);
    var net=num(pricing.net_price_thb);
    if(net==null)net=num(data.amount_thb);
    var full=num(pricing.full_price_thb);
    var discount=num(pricing.discount_thb);
    var balance=num(pricing.balance_thb);
    var stage=clean(p.stage||data.payment_type);

    text("[data-sp21-status]",meta.label);
    text("[data-sp21-amount]",due==null?"—":due.toLocaleString("th-TH",{maximumFractionDigits:2}));
    text("[data-sp21-stage]",stageLabel(stage));
    text("[data-sp21-payment-ref]",data.payment_ref||"—");
    text("[data-sp21-session-id]",data.session_id||"—");
    text("[data-sp21-client]",data.client_name||"MMD กำลังยืนยัน");
    text("[data-sp21-model]",data.model_name||"MMD กำลังยืนยัน");
    text("[data-sp21-model-initial]",clean(data.model_name||"M").charAt(0).toUpperCase()||"M");
    text("[data-sp21-service]",serviceLabel(data.job_type));
    text("[data-sp21-date]",formatDate(data.job_date));

    var start=formatTime(data.start_time);
    var end=formatTime(data.end_time);
    text("[data-sp21-time]",[start,end].filter(Boolean).join(" – ")||"MMD กำลังยืนยัน");
    text("[data-sp21-location]",data.location_name||"MMD กำลังยืนยัน");
    text("[data-sp21-net]",money(net));
    text("[data-sp21-due]",money(due));
    var privateDeposit=stage.toLowerCase()==="deposit"&&(pricing.deposit_policy==="private_model_v1"||pricing.deposit_policy==="private_model_v2");
    text("[data-sp21-due-label]",stage.toLowerCase()==="deposit"?(privateDeposit?"มัดจำ Private Model":"มัดจำ"):"ชำระครั้งนี้");
    var publicDeposit=stage.toLowerCase()==="deposit"&&pricing.deposit_policy==="public_model_v1";
    var remark=$("[data-sp21-deposit-remark]"),remarkBreak=$("[data-sp21-deposit-remark-break]");
    if(remark){remark.hidden=!(privateDeposit||publicDeposit);if(publicDeposit)remark.textContent="มัดจำขั้นต่ำ 20% ของยอดบริการเต็มก่อนลด ไม่รวมค่าเดินทาง · ปัดขึ้นเป็นบาท โดยไม่เกินยอดบริการสุทธิ";if(privateDeposit)remark.textContent="หมายเหตุ: "+pricing.deposit_requested_percent+"% ของยอดบริการ"+(pricing.deposit_policy==="private_model_v2"?"หลังลด":"ก่อนลด")+" ไม่รวมค่าเดินทาง · ปัดขึ้นทีละ ฿500 โดยไม่เกินยอดบริการสุทธิ";}
    if(remarkBreak)remarkBreak.hidden=!(privateDeposit||publicDeposit);

    var map=$("[data-sp21-map]");
    var mapUrl=safeHttps(data.google_map_url);
    if(map){
      map.hidden=!mapUrl;
      if(mapUrl)map.href=mapUrl;
    }

    var fullRow=$("[data-sp21-full-row]");
    if(fullRow){
      root.querySelectorAll("[data-sp21-service-line]").forEach(line=>line.remove());
      var billing=data.billing;
      if(billing?.schema==="customer_billing_breakdown_v1"&&Array.isArray(billing.service_items)){
        for(const item of billing.service_items){
          const amount=num(item?.amount_thb);
          const label=clean(item?.label);
          if(!label||amount==null||amount<0)continue;
          const line=document.createElement("div");
          line.className="sp21__price";
          line.setAttribute("data-sp21-service-line","");
          const name=document.createElement("span");
          name.textContent=label;
          const value=document.createElement("strong");
          value.textContent=money(amount);
          line.append(name,value);
          fullRow.before(line);
        }
      }
    }

    var discountRow=$("[data-sp21-discount-row]");
    var hasDiscount=full!=null&&net!=null&&full>net;
    if(fullRow){
      fullRow.hidden=full==null;
      if(full!=null)text("[data-sp21-full]",money(full));
    }
    if(discountRow){
      discountRow.hidden=!hasDiscount;
      if(hasDiscount){
        var pct=num(pricing.discount_percent);
        var diff=discount!=null?discount:(full-net);
        text("[data-sp21-discount]","- "+money(diff)+(pct!=null&&pct>0?" · "+pct+"%":""));
        var labels={coupon:"คูปอง",discount:"ส่วนลด",promotion:"โปรโมชั่น",special_price:"ราคาพิเศษ"};
        var kind=labels[clean(pricing.discount_kind)]||"ส่วนลด";
        var title=discountRow.querySelector("span");
        if(title&&title.firstChild?.nodeType===3)title.firstChild.nodeValue=kind+(pricing.discount_mode==="percent"?" (%) ":" (จำนวนเงิน) ");
        var reason=clean(pricing.discount_reason).slice(0,120);
        text("[data-sp21-discount-reason]",reason&&reason!==kind?"("+kind+" · "+reason+")":"("+kind+")");
      }
    }

    var balanceRow=$("[data-sp21-balance-row]");
    var showBalance=balance!=null&&balance>=0&&stage.toLowerCase()==="deposit";
    if(balanceRow){
      balanceRow.hidden=!showBalance;
      if(showBalance)text("[data-sp21-balance]",money(balance));
    }

    syncPaymentChoice(data,meta,stage.toLowerCase(),net);
    if(stage.toLowerCase()==="full"&&!paymentChoiceBusy)text("[data-sp21-payment-choice-status]","เลือกชำระเต็มจำนวนแล้วครับ");
    if(data.model_work_lane==="public_model"&&data.curated_payment_terms?.deposit_amount_thb>0)setHidden("[data-sp21-promo]",true);
    else syncPromo(meta,stage,hasDiscount||(discount!=null&&discount>0));
    syncProofLock(meta);
    setHidden("[data-sp21-loading]",true);
    setHidden("[data-sp21-error]",true);
    setHidden("[data-sp21-content]",false);
    root.removeAttribute("aria-busy");
  }

  function methodButton(name){
    return root.querySelector('[data-sp21-method="'+name+'"]');
  }

  function setMethodVisible(name,visible){
    var btn=methodButton(name);
    if(btn)btn.hidden=!visible;
  }

  var selectedMethod="";

  function privatePaymentQr(url){
    var u=new URL(url);
    if(u.origin!=="https://promptpay.io")return url;
    if(typeof qrcode!=="function")return url;
    var match=u.pathname.match(/^\/(\d{10}|\d{13})\/(\d{1,9}\.\d{2})\.png$/);
    if(!match)throw new Error("invalid_promptpay_qr");
    var ref=match[1],amount=match[2];
    var account=ref.length===10?"01130066"+ref.slice(1):"0213"+ref;
    var merchant="0016A000000677010111"+account;
    function tlv(id,value){return id+String(value.length).padStart(2,"0")+value;}
    var payload="000201010212"+tlv("29",merchant)+"5303764"+tlv("54",amount)+"5802TH6304";
    var crc=65535;
    for(var i=0;i<payload.length;i++){crc^=payload.charCodeAt(i)<<8;for(var j=0;j<8;j++)crc=(crc&32768)?((crc<<1)^4129)&65535:(crc<<1)&65535;}
    payload+=crc.toString(16).toUpperCase().padStart(4,"0");
    var code=qrcode(0,"M");code.addData(payload,"Byte");code.make();
    return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(code.createSvgTag({cellSize:5,margin:20,scalable:true}));
  }

  var qrPanel=$('[data-sp21-panel="promptpay"]');
  var qr=$("[data-sp21-qr]");
  var qrFallback=$("[data-sp21-qr-fallback]");
  var qrRecipient=null;
  if(qrPanel&&qr){
    qrPanel.querySelectorAll(".sp21__panel-head,.sp21__qr-ref,.sp21__hint").forEach(function(node){node.remove();});
    if(qrFallback)qrFallback.textContent="โหลด QR ไม่สำเร็จ กรุณาลองใหม่หรือเลือกโอนธนาคาร";
    qrRecipient=document.createElement("strong");
    qrRecipient.hidden=true;
    qr.after(qrRecipient);
  }

  function renderQr(){
    if(!qr)return;
    var pp=(instructions&&instructions.promptpay)||{};
    var qrUrl=pp.enabled===true&&selectedMethod==="promptpay"?safeHttps(pp.qr_url):"";
    qr.hidden=true;
    if(qrRecipient)qrRecipient.hidden=true;
    if(qrFallback)qrFallback.hidden=true;
    qr.onload=null;
    qr.onerror=null;
    qr.removeAttribute("src");
    if(!qrUrl)return;

    function showQrError(){
      qr.hidden=true;
      if(qrRecipient)qrRecipient.hidden=true;
      if(qrFallback)qrFallback.hidden=false;
    }

    qr.onload=function(){
      qr.hidden=false;
      if(qrRecipient)qrRecipient.hidden=!qrRecipient.textContent;
    };
    qr.onerror=showQrError;
    try{qr.src=privatePaymentQr(qrUrl);}catch(e){showQrError();}
  }

  function renderBank(){
    var bank=(instructions&&instructions.bank_transfer)||{};
    var account=clean(bank.account_number);
    var show=bankRevealed&&selectedMethod==="bank_transfer"&&bank.enabled===true&&account!=="";
    text("[data-sp21-bank-name]",show?(bank.bank_name_th||bank.bank_name_en||bank.provider||"โอนธนาคาร"):"โอนเข้าบัญชีธนาคาร");
    text("[data-sp21-account-name]",show?(bank.account_name_th||bank.account_name_en||"MMD Privé"):"—");
    text("[data-sp21-account-number]",show?account:"••••••••••");
    var revealBtn=$("[data-sp21-bank-reveal]");
    var copyBtn=$("[data-sp21-bank-copy]");
    if(revealBtn)revealBtn.textContent=show?"ซ่อนเลขบัญชี":"ดูเลขบัญชี";
    if(copyBtn)copyBtn.disabled=!show;
  }

  var paypalFrame=null, paypalBusy=false;
  function removeCardFrame(){
    if(paypalFrame)paypalFrame.remove();
    paypalFrame=null;
  }

  function renderCardFrame(){
    var c=instructions&&instructions.paypal_card;
    if(selectedMethod!=="paypal_card"||!c||c.mode!=="paypal_sandbox"||!c.enabled){
      removeCardFrame();
      return;
    }
    var link=$("[data-sp21-paypal]");
    if(paypalFrame||!link)return;
    var frame=document.createElement("iframe");
    frame.title="PayPal Sandbox · ชำระด้วยบัตร";
    frame.referrerPolicy="no-referrer";
    frame.allow="payment";
    frame.style.cssText="width:100%;height:590px;border:0;border-radius:14px;background:#fff";
    frame.src=API+"/v1/confirm/paypal-card/widget";
    paypalFrame=frame;
    link.after(frame);
  }

  window.addEventListener("message",async function(event){
    var frame=paypalFrame, msg=event.data;
    if(!frame||event.source!==frame.contentWindow||event.origin!==new URL(API,location.href).origin||
       !msg||msg.type!=="paypal_card"||typeof msg.id!=="string"||
       !["create","capture"].includes(msg.action)||paypalBusy)return;
    var payload={t:token,action:msg.action};
    if(msg.action==="capture")payload.orderID=msg.orderID;
    paypalBusy=true;
    try{
      var data=await fetchJson(API+"/v1/confirm/paypal-card",{
        method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),referrerPolicy:"no-referrer"
      });
      if(frame!==paypalFrame)return;
      if(!data.ok)throw new Error("paypal_unavailable");
      if(msg.action==="create"){
        if(!data.orderID||data.amount_due_thb!==instructions.paypal_card.amount_due_thb)throw new Error("payment_changed");
        event.source.postMessage({id:msg.id,ok:true,orderID:data.orderID},event.origin);
      }else if(data.status==="COMPLETED"){
        event.source.postMessage({id:msg.id,ok:true,status:data.status},event.origin);
        setHidden("[data-sp21-tabs]",true);
        setHidden("[data-sp21-payment-choice]",true);
        setHidden("[data-sp21-proof-form]",true);
        setHidden("[data-sp21-promo]",true);
      }else throw new Error("unconfirmed");
    }catch(e){
      if(frame===paypalFrame)event.source.postMessage({id:msg.id,ok:false},event.origin);
    }finally{paypalBusy=false;}
  });

  function setMethod(name){
    selectedMethod=name;
    renderCardFrame();
    $$("[data-sp21-method]").forEach(function(btn){
      var on=btn.dataset.sp21Method===name;
      btn.classList.toggle("is-active",on);
      btn.setAttribute("aria-selected",on?"true":"false");
    });
    $$("[data-sp21-panel]").forEach(function(panel){
      panel.hidden=panel.dataset.sp21Panel!==name;
    });
    // Payment destinations are written only for the method the customer chose.
    if(name!=="bank_transfer")bankRevealed=false;
    renderQr();
    renderBank();
  }

  function methodUnavailable(message){
    removeCardFrame();
    var state=$("[data-sp21-method-state]");
    if(state){
      state.hidden=false;
      state.innerHTML="";
      var span=document.createElement("span");
      span.textContent=message||"ช่องทางชำระเงินยังไม่พร้อม กรุณาติดต่อ MMD";
      state.appendChild(span);
    }
    setHidden("[data-sp21-tabs]",true);
    $$("[data-sp21-panel]").forEach(function(panel){panel.hidden=true;});
  }

  function renderInstructions(data){
    instructions=data.instructions||{};
    var pp=instructions.promptpay||{};
    var bank=instructions.bank_transfer||{};
    var card=instructions.paypal_card||{};
    if(qrRecipient){
      var jobProfile=data.instruction_profile==="mmd_job_v1"||data.instruction_profile==="mmd_payment_primary_v1";
      var name=clean(bank.account_name_en);
      qrRecipient.textContent=jobProfile&&/^tatcha\s+p(?:[.\s]|$)/i.test(name)?"Tatcha P.":"";
    }

    var ppOn=pp.enabled===true&&!!safeHttps(pp.qr_url);
    var bankOn=bank.enabled===true&&clean(bank.account_number)!=="";
    var cardUrl=card.enabled===true?safeHttps(card.url):"";
    var sandboxPair=(location.origin==="https://mmdprive.webflow.io"&&
      /^https:\/\/[a-z0-9-]+-qa\.malemodel-bkk\.workers\.dev$/.test(API))||
      (location.origin==="http://127.0.0.1:43751"&&API==="http://127.0.0.1:43752");
    var sandboxCard=sandboxPair&&card.enabled===true&&card.mode==="paypal_sandbox"&&card.fee_thb===0&&
      card.amount_due_thb===data.amount_due_thb&&data.amount_due_thb>0;
    var cardOn=sandboxCard||(!card.mode&&!!cardUrl);

    setMethodVisible("promptpay",ppOn);
    setMethodVisible("bank_transfer",bankOn);
    setMethodVisible("paypal_card",cardOn);

    text("[data-sp21-card-rate]","+"+(num(card.fee_percent)!=null?num(card.fee_percent):4)+"%");
    text("[data-sp21-card-base]",money(card.service_amount_thb!=null?card.service_amount_thb:data.amount_due_thb));
    text("[data-sp21-card-fee]",card.fee_thb!=null?("+ "+money(card.fee_thb)):"—");
    text("[data-sp21-card-total]",money(card.amount_due_thb));

    var paypal=$("[data-sp21-paypal]");
    removeCardFrame();
    if(paypal){
      var cardTab=methodButton("paypal_card");
      var label=cardTab&&cardTab.querySelector("small");
      if(label&&sandboxCard)label.textContent="PayPal Sandbox · ทดสอบเท่านั้น";
      paypal.hidden=sandboxCard;
      paypal.removeAttribute("href");
      if(!card.mode&&cardUrl)paypal.href=cardUrl;
      var hint=paypal.parentElement.querySelector(".sp21__hint");
      if(hint){
        if(!hint.dataset.original)hint.dataset.original=hint.textContent;
        hint.textContent=sandboxCard?"ทดสอบเท่านั้น · ไม่มีการเรียกเก็บเงินจริง":hint.dataset.original;
      }
      if(sandboxCard){
        text("[data-sp21-card-rate]","Sandbox");
        text("[data-sp21-card-fee]",money(0));
      }
    }

    var methods=[];
    if(ppOn)methods.push("promptpay");
    if(bankOn)methods.push("bank_transfer");
    if(cardOn)methods.push("paypal_card");

    if(!methods.length){
      methodUnavailable("ช่องทางชำระเงินยังไม่พร้อม กรุณาติดต่อ MMD");
      return;
    }

    var state=$("[data-sp21-method-state]");
    if(state)state.hidden=true;
    setHidden("[data-sp21-tabs]",false);
    if(sandboxCard&&(location.hash==="#paypal-card"||selectedMethod==="paypal_card"))setMethod("paypal_card");
    // No method is preselected: QR URL, PromptPay number, bank name, account name and account digits stay out of the page until the customer chooses.
  }

  async function loadInstructions(){
    try{
      var data=await fetchJson(INSTRUCTIONS,{
        method:"POST",
        headers:{"Accept":"application/json","Content-Type":"application/json"},
        body:JSON.stringify({t:token})
      });

      if(
        data.ok!==true||
        data.authority!=="payments-worker"||
        data.schema!=="mmd_payment_instructions_v1"
      )throw new Error("payment_instructions_invalid");

      if(data.available!==true){
        var reason=clean(data.reason);
        var msg=
          reason==="proof_received_waiting_verification"?"MMD ได้รับสลิปแล้วครับ ตอนนี้กำลังตรวจยอด":
          reason==="payment_verified"?"ยอดนี้ได้รับการยืนยันแล้วครับ":
          data.price_ended===true?"ราคาของบิลนี้หมดเขตแล้ว กรุณากลับไปเปิดบิลใหม่ครับ หากโอนแล้วไม่ต้องโอนซ้ำ ให้ส่งสลิปทาง LINE":
          reason==="payment_not_accepting"?"รายการนี้ยังไม่เปิดรับการชำระเงิน":
          reason==="no_amount_due"?"รายการนี้ไม่มียอดค้างชำระ":
          "ช่องทางชำระเงินยังไม่พร้อม กรุณาติดต่อ MMD";
        methodUnavailable(msg);
        return false;
      }

      renderInstructions(data);
      return true;
    }catch(e){
      if(!showSignupReview(e))methodUnavailable("โหลดช่องทางชำระเงินไม่สำเร็จครับ กรุณาทัก MMD เพื่อเช็กก่อนชำระ");
      return false;
    }
  }

  async function load(){
    root.setAttribute("aria-busy","true");
    setHidden("[data-sp21-loading]",false);
    setHidden("[data-sp21-error]",true);
    setHidden("[data-sp21-content]",true);

    if(!token){
      showError(
        "เปิดจากลิงก์ชำระของรายการนี้ครับ",
        "หน้านี้ต้องใช้ Customer Payment Link ที่ MMD ส่งให้ หากไม่มีลิงก์ ทัก MMD ได้เลยครับ"
      );
      return;
    }

    try{
      var data=await fetchJson(DETAILS,{
        method:"POST",
        headers:{"Accept":"application/json","Content-Type":"application/json"},
        body:JSON.stringify({t:token,expected_role:"customer"})
      });

      if(
        data.ok!==true||
        data.authority!=="payments-worker"||
        data.schema!=="confirmation_details_v1"||
        data.role!=="customer"
      )throw new Error("confirmation_details_invalid");

      renderDetails(data);
      loadInstructions();
    }catch(e){
      if(showSignupReview(e))return;
      var code=clean(e&&e.message);
      var msg=
        code==="confirmation_token_expired"?"ลิงก์นี้หมดอายุแล้วครับ ทัก MMD เพื่อรับลิงก์ล่าสุดได้เลย":
        code==="session_not_found"?"ยังไม่พบรายการที่ผูกกับลิงก์นี้ครับ กรุณาทัก MMD":
        code==="origin_not_allowed"?"หน้าชำระนี้ยังไม่ได้รับสิทธิ์เชื่อมต่อ กรุณาทัก MMD":
        "MMD ยังเปิดรายละเอียดของรายการนี้ไม่ได้ครับ กรุณาลองลิงก์ล่าสุดหรือติดต่อ MMD";
      showError("เปิดรายการนี้ไม่ได้ครับ",msg);
    }
  }

  $$("[data-sp21-method]").forEach(function(btn){
    btn.addEventListener("click",function(){setMethod(btn.dataset.sp21Method);});
  });

  var reveal=$("[data-sp21-bank-reveal]");
  var copy=$("[data-sp21-bank-copy]");
  var bankRevealed=false;

  if(reveal)reveal.addEventListener("click",function(){
    var account=clean(instructions&&instructions.bank_transfer&&instructions.bank_transfer.account_number);
    if(!account)return;
    bankRevealed=!bankRevealed;
    renderBank();
  });

  if(copy)copy.addEventListener("click",async function(){
    var account=clean(instructions&&instructions.bank_transfer&&instructions.bank_transfer.account_number);
    if(!account)return;
    try{
      await navigator.clipboard.writeText(account);
      copy.textContent="คัดลอกแล้ว";
      setTimeout(function(){copy.textContent="คัดลอกเลขบัญชี";},1300);
    }catch(e){}
  });

  var fileInput=$("[data-sp21-file]");
  var consent=$("[data-sp21-consent]");
  var submit=$("[data-sp21-submit]");

  function syncSubmit(){
    if(submit)submit.disabled=!(proofFile&&consent&&consent.checked);
  }

  function clearPreview(){
    if(objectUrl){
      URL.revokeObjectURL(objectUrl);
      objectUrl="";
    }
    var prev=$("[data-sp21-preview]");
    if(prev){
      prev.innerHTML="";
      prev.textContent="FILE";
    }
  }

  if(fileInput)fileInput.addEventListener("change",function(){
    var f=fileInput.files&&fileInput.files[0];
    if(!f)return;

    var allowed=["image/jpeg","image/png","image/webp","application/pdf"];
    if(!allowed.includes(f.type)||f.size>10*1024*1024){
      fileInput.value="";
      proofFile=null;
      alert("ใช้ไฟล์ JPG, PNG, WEBP หรือ PDF ขนาดไม่เกิน 10 MB ครับ");
      syncSubmit();
      return;
    }

    proofFile=f;
    text("[data-sp21-file-name]",f.name);
    text("[data-sp21-file-size]",(f.size/1024/1024).toFixed(2)+" MB");
    setHidden("[data-sp21-file-card]",false);
    clearPreview();

    var prev=$("[data-sp21-preview]");
    if(prev&&f.type.indexOf("image/")===0){
      objectUrl=URL.createObjectURL(f);
      var img=document.createElement("img");
      img.src=objectUrl;
      img.alt="ตัวอย่างสลิป";
      prev.textContent="";
      prev.appendChild(img);
    }
    syncSubmit();
  });

  var remove=$("[data-sp21-file-remove]");
  if(remove)remove.addEventListener("click",function(){
    proofFile=null;
    if(fileInput)fileInput.value="";
    setHidden("[data-sp21-file-card]",true);
    clearPreview();
    syncSubmit();
  });

  if(consent)consent.addEventListener("change",syncSubmit);

  if(submit)submit.addEventListener("click",async function(){
    if(paymentChoiceBusy||!payment||!proofFile||!consent||!consent.checked)return;

    submit.disabled=true;
    text("[data-sp21-submit-label]","กำลังส่งสลิปครับ");
    text("[data-sp21-submit-status]","กำลังผูกหลักฐานกับรายการนี้");

    var fd=new FormData();
    fd.append("payment_ref",clean(payment.payment_ref));
    fd.append("session_id",clean(payment.session_id));
    fd.append("payment_type",clean(payment.payment&&payment.payment.stage||payment.payment_type||"full"));
    fd.append("payment_stage",clean(payment.payment&&payment.payment.stage||payment.payment_type||"full"));
    fd.append("proof_type","payment_slip");
    fd.append("source_page","sigil_pay_v21");
    fd.append("payment_method",clean(selectedMethod));
    fd.append("t",token);
    fd.append("file",proofFile);
    fd.append("note",clean(($("[data-sp21-note]")||{}).value));

    try{
      var res=await fetch(PROOF,{method:"POST",body:fd,cache:"no-store",credentials:"omit"});
      var data=await res.json().catch(function(){return{};});
      if(!res.ok||data.ok===false)throw new Error(clean(data.error||data.message)||"proof_submit_failed");

      var form=$("[data-sp21-proof-form]");
      var state=$("[data-sp21-proof-state]");
      if(form)form.hidden=true;
      if(state){
        state.hidden=false;
        state.textContent="ได้รับสลิปแล้วครับ · เดี๋ยว MMD ดูแลต่อให้";
      }
      text("[data-sp21-status]","กำลังตรวจสอบ");
      setHidden("[data-sp21-payment-choice]",true);
      methodUnavailable("MMD ได้รับสลิปแล้วครับ ตอนนี้กำลังตรวจยอด");
      text("[data-sp21-submit-status]","");
    }catch(e){
      text("[data-sp21-submit-status]","ส่งสลิปไม่สำเร็จครับ กรุณาลองอีกครั้งหรือติดต่อ MMD");
      submit.disabled=false;
      text("[data-sp21-submit-label]","ส่งสลิปให้ MMD");
    }
  });

  var retry=$("[data-sp21-retry]");
  if(retry)retry.addEventListener("click",load);

  window.addEventListener("beforeunload",clearPreview);
  load();
})();
