/* Customer Confirmation: explicit bank/amount-QR reveal without booking ACK.
 * Payment destinations, stage and amount come only from payments-worker.
 */
(function (scope, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else api.boot(scope);
})(typeof window === 'object' ? window : globalThis, function () {
  'use strict';
  const ID = 'mmd-customer-payment-access';
  const PAY = 'https://sigil.mmdbkk.com/sigil/pay';
  const LINE = 'https://miniapp.line.me/2010830159-0n1O3ANK';
  const INSTRUCTIONS = 'https://sigil.mmdbkk.com/v1/confirm/payment-instructions';
  const CHOICE = 'https://sigil.mmdbkk.com/v1/confirm/payment-choice';
  const clean = value => typeof value === 'string' ? value.trim() : '';
  const ROUTES = ['/sigil/confirm/job-confirmation', '/sigil/confirm/payment-confirmation'];
  function tokenFromUrl(href) {
    try {
      const url = new URL(href);
      if (!ROUTES.includes(url.pathname.replace(/\/+$/, ''))) return '';
      const tokens = url.searchParams.getAll('t');
      return tokens.length === 1 && /^[A-Za-z0-9_-]+\.[a-f0-9]{64}$/i.test(tokens[0]) ? tokens[0] : '';
    } catch { return ''; }
  }
  function destination(base, token) {
    const url = new URL(base);
    url.searchParams.set('t', token);
    return url.toString();
  }
  function bankView(data) {
    if (!data || data.ok !== true || data.authority !== 'payments-worker' || data.schema !== 'mmd_payment_instructions_v1') throw new Error('invalid_instructions');
    if (data.available !== true) {
      const messages = {
        payment_verified: 'ยอดในลิงก์นี้ได้รับการยืนยันแล้ว ไม่ต้องโอนซ้ำสำหรับยอดนี้ครับ',
        proof_received_waiting_verification: 'ได้รับสลิปของยอดนี้แล้วครับ กำลังตรวจยอด ไม่ต้องโอนหรือส่งสลิปซ้ำ',
        no_amount_due: 'ยอดในลิงก์นี้ไม่มียอดค้างชำระครับ',
        payment_not_accepting: 'รายการนี้ยังไม่เปิดรับชำระครับ กรุณาทัก MMD ก่อนโอน'
      };
      return { message: messages[data.reason] || 'ช่องทางชำระยังไม่พร้อมครับ กรุณาทัก MMD ก่อนโอน', bank: null };
    }
    const bank = data.instructions && data.instructions.bank_transfer;
    if (!bank || bank.enabled !== true) return { bank: null, message: 'รายการนี้ยังไม่เปิดให้โอนธนาคารครับ กด Payment เพื่อดูช่องทางที่พร้อม' };
    const number = clean(bank.account_number);
    const name = clean(bank.account_name_th) || clean(bank.account_name_en);
    const provider = clean(bank.bank_name_th) || clean(bank.bank_name_en) || clean(bank.provider);
    if (!/^[0-9 -]{6,32}$/.test(number) || number.replace(/\D/g, '').length < 6 || !name || !provider) throw new Error('incomplete_bank');
    return { message: 'ตรวจชื่อบัญชีให้ตรงก่อนโอน แล้วส่งสลิปเพียงช่องทางเดียวครับ', bank: { number, name, provider } };
  }
  function paymentView(data) {
    let bankResult;
    try { bankResult = bankView(data); }
    catch (error) {
      if (error.message !== 'incomplete_bank') throw error;
      bankResult = { bank: null, message: 'ข้อมูลบัญชียังไม่ครบครับ ใช้ QR ที่ระบบเตรียมไว้หรือทัก MMD ก่อนโอน' };
    }
    if (data.available !== true) return bankResult;
    const amount = data.amount_due_thb == null ? NaN : Number(data.amount_due_thb);
    const pp = data.instructions?.promptpay;
    let qr = null;
    if (pp?.enabled === true && Number.isFinite(amount) && amount > 0) {
      try {
        const url = new URL(pp.qr_url);
        if (url.protocol === 'https:' && !url.username && !url.password) qr = {
          url: url.toString(), embedded: pp.qr_strategy === 'dynamic_amount' && pp.amount_entry === 'embedded',
        };
      } catch {}
    }
    let card = null;
    const pc = data.instructions?.paypal_card;
    if (pc?.enabled === true && pc.mode === 'paypal_sandbox' && pc.fee_thb === 0 &&
        pc.amount_due_thb === amount && Number.isFinite(amount) && amount > 0) {
      card = { sandbox:true, total:amount };
    } else if (pc?.enabled === true && !pc.mode) {
      try {
        const url = new URL(pc.url);
        const total = Number(pc.amount_due_thb), fee = Number(pc.fee_thb), percent = Number(pc.fee_percent);
        if (url.protocol === 'https:' && !url.username && !url.password && /(^|\.)paypal\.com$/.test(url.hostname) && Number.isFinite(total) && total > 0) {
          card = { url: url.toString(), total, fee: Number.isFinite(fee) && fee >= 0 ? fee : null, percent: Number.isFinite(percent) && percent >= 0 ? percent : null };
        }
      } catch {}
    }
    return { ...bankResult, qr, card, amount: Number.isFinite(amount) && amount > 0 ? amount : null, stage: clean(data.stage), ref: clean(data.payment_ref) };
  }
  async function post(env, endpoint, body, optional = false) {
    if (env.location?.origin === 'https://mmdprive.webflow.io') {
      const qa = env.document?.getElementById('mmd-payment-confirmation')?.dataset?.apiBase;
      if (qa && /^https:\/\/[a-z0-9-]+-qa\.malemodel-bkk\.workers\.dev$/.test(qa)) {
        endpoint = qa + new URL(endpoint).pathname;
      }
    }
    const controller = new env.AbortController();
    let timer;
    try {
      return await Promise.race([
        (async () => {
          const response = await env.fetch(endpoint, {
            method: 'POST', credentials: 'omit', cache: 'no-store',
            headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
            body: JSON.stringify(body), signal: controller.signal
          });
          if (optional && (response.status === 404 || response.status === 409)) return null;
          const data = await response.json();
          if (!response.ok) throw new Error('instructions_unavailable');
          return data;
        })(),
        new Promise((_, reject) => {
          timer = env.setTimeout(() => {
            reject(new Error('instructions_timeout'));
            controller.abort();
          }, 15000);
        })
      ]);
    } finally { env.clearTimeout(timer); }
  }
  async function read(env, token) {
    return paymentView(await post(env, INSTRUCTIONS, {t:token}));
  }
  async function paymentChoice(env, token, choice) {
    const data = await post(env, CHOICE, {t:token, expected_role:'customer', choice}, choice === 'options');
    if (!data) return null;
    if (data.ok !== true || data.authority !== 'payments-worker' ||
        data.schema !== 'customer_payment_choice_v1' || !clean(data.payment_ref) ||
        !['deposit','full'].includes(data.payment_stage)) throw new Error('invalid_payment_choice');
    return data;
  }
  function mount(env) {
    const doc = env.document;
    const token = tokenFromUrl(env.location.href);
    if (!token) return true;
    const jobRoot = doc.getElementById('mmd-job-confirm-v16');
    const payRoot = doc.getElementById('mmd-payment-confirmation');
    const root = jobRoot || payRoot;
    if (!root) return false;
    if (doc.getElementById(ID)) return true;
    function el(tag, text) { const node = doc.createElement(tag); if (text) node.textContent = text; return node; }
    const card = el('section'); card.id = ID; card.setAttribute('aria-label', 'ชำระเงินและส่งสลิป');
    const title = el('h2', 'ชำระเงินและส่งสลิป');
    const intro = el('p', 'กดดูยอดที่ต้องชำระ พร้อม QR หรือเลขบัญชีได้เลยครับ มัดจำที่ยืนยันแล้วจะไม่ถูกเรียกเก็บซ้ำ');
    const reveal = el('button', 'ดูยอดชำระ / QR / เลขบัญชี'); reveal.type = 'button';
    const status = el('p'); status.setAttribute('role', 'status'); status.setAttribute('aria-live', 'polite');
    const amountLabel = el('p'); amountLabel.setAttribute('data-mmd-pay-amount', '1'); amountLabel.hidden = true;
    const qrPanel = el('figure'); qrPanel.hidden = true; qrPanel.setAttribute('data-mmd-pay-qr', '1');
    const qrImage = el('img'); qrImage.alt = 'QR ชำระเงิน'; qrImage.referrerPolicy = 'no-referrer';
    const qrCaption = el('figcaption');
    // The destination is an image source only, never a navigation link.
    qrPanel.append(qrImage, qrCaption);
    const output = el('div'); output.hidden = true;
    const provider = el('p'), name = el('p'), number = el('strong');
    const copy = el('button', 'คัดลอกเลขบัญชี'); copy.type = 'button';
    output.append(provider, name, number, copy);
    const cardNote = el('p'); cardNote.hidden = true; cardNote.setAttribute('data-mmd-pay-card-note', '1');
    const cardLink = el('a', 'ชำระด้วยบัตรเครดิต / เดบิต ผ่าน PayPal'); cardLink.hidden = true;
    cardLink.target = '_blank'; cardLink.rel = 'noopener noreferrer'; cardLink.setAttribute('data-mmd-pay-card', '1');
    const web = el('a', 'QR / บัตร / อัปโหลดสลิป'); web.href = destination(PAY, token);
    const line = root.querySelector('[data-mmd-payment-liff]') || el('a');
    line.textContent = 'เปิด Payment ใน LINE'; line.href = destination(LINE, token);
    line.removeAttribute('hidden'); line.removeAttribute('class');
    line.setAttribute('data-mmd-payment-liff', '1');
    line.setAttribute('data-mmd-canonical-target', 'sigil-payment-line-miniapp');
    const help = el('a', 'ส่งสลิปหรือขอความช่วยเหลือทาง LINE OFC');
    help.href = 'https://lin.ee/xRqsALs'; help.target = '_blank'; help.rel = 'noopener noreferrer';
    card.append(title, intro, reveal, status, amountLabel, qrPanel, output, cardNote, cardLink, web, line, help);
    // Same collapsed fold as the Compact set: one closed row, opened on tap.
    const fold = el('details'); fold.className = 'confirmation-fold'; fold.setAttribute('data-mmd-payment-fold', '1');
    fold.append(el('summary', payRoot ? 'เลือกยอดชำระ · QR / เลขบัญชี / บัตร' : 'ชำระมัดจำ · QR / เลขบัญชี / บัตร'), card);
    if (jobRoot) {
      const anchor = jobRoot.querySelector('.mjc16__paycta');
      if (anchor && anchor.parentElement) anchor.after(fold); else jobRoot.prepend(fold);
    } else {
      // Payment confirmation page: sit above the page actions inside the main card.
      const actions = payRoot.querySelector('.mpc-card .mpc-actions');
      if (actions && actions.parentElement) actions.before(fold);
      else (payRoot.querySelector('.mpc-card') || payRoot).append(fold);
    }
    let busy = false, account = '';
    qrImage.onerror = () => {
      qrImage.hidden = true;
      qrCaption.textContent = 'โหลดรูป QR ไม่สำเร็จครับ กดลองอีกครั้ง หรือใช้เลขบัญชีที่แสดงด้านล่าง';
    };
    let offer = null;
    let retryChoices = false;
    const payFull = el('button');
    payFull.type = 'button'; payFull.hidden = true;
    payFull.setAttribute('data-mmd-full-choice','');
    // Intermediate and deposit choices stack vertically above the 100% button.
    const choiceList = el('div'); choiceList.setAttribute('data-mmd-choice-list','1'); choiceList.hidden = true;
    const choiceButtons = {full: payFull};
    choiceList.append(payFull); // not a direct child of the card, so only the selected main button is highlighted
    const CHOICE_ORDER = ['deposit','deposit_30','deposit_50','full'];
    const price = amount => '฿' + amount.toLocaleString('th-TH', {maximumFractionDigits:2});
    if (payRoot) {
      card.append(reveal, choiceList, status, amountLabel, qrPanel, output, cardNote, cardLink, web, line, help);
      intro.textContent = 'ถ้าโอนแล้ว ส่งสลิปได้เลยครับ กรุณาเลือกยอดก่อนโอน';
      fold.addEventListener('toggle', () => {
        if (fold.open) return refreshChoices();
      });
      payFull.addEventListener('click', () => revealAmount('full'));
    }
    function choiceLabel(option) {
      if (option.choice === 'full') return 'ชำระเต็มจำนวน 100% · ' + price(option.amount_thb);
      if (option.choice === 'deposit') {
        const percent = [30,50].find(p => option.amount_thb * 100 === offer.full_thb * p);
        return 'ชำระมัดจำ' + (percent ? ' ' + percent + '%' : '') + ' · ' + price(option.amount_thb);
      }
      return 'ชำระมัดจำ ' + option.percent + '% · ' + price(option.amount_thb);
    }
    function hideChoices() {
      for (const button of Object.values(choiceButtons)) button.hidden = true;
      choiceList.hidden = true;
    }
    // Every choice except the selected one is a button; the selected one is the main button.
    function renderChoices() {
      const selected = offer.options.find(option => option.choice === offer.selected_choice);
      reveal.textContent = choiceLabel(selected);
      let others = 0;
      for (const choice of CHOICE_ORDER) {
        const option = offer.options.find(candidate => candidate.choice === choice);
        let button = choiceButtons[choice];
        if (option && !button) {
          button = el('button'); button.type = 'button';
          button.setAttribute('data-mmd-choice', choice);
          button.addEventListener('click', () => revealAmount(choice));
          choiceButtons[choice] = button;
          choiceList.insertBefore ? choiceList.insertBefore(button, payFull) : choiceList.append(button);
        }
        if (!button) continue;
        const show = Boolean(option) && choice !== offer.selected_choice;
        if (show) { button.textContent = choiceLabel(option); others++; }
        button.hidden = !show;
      }
      choiceList.hidden = others === 0;
      intro.textContent = 'มัดจำขั้นต่ำตามที่ตกลงกับ MMD ' + price(offer.deposit_thb) + ' เลือกชำระมากกว่านี้ได้ก่อนส่งสลิปครับ';
    }
    function resetDestinations() {
      output.hidden = true; account = '';
      if (payRoot) web.hidden = line.hidden = true;
      amountLabel.hidden = true; amountLabel.textContent = '';
      qrPanel.hidden = true; qrImage.removeAttribute('src');
      cardNote.hidden = true; cardNote.textContent = ''; cardLink.hidden = true; cardLink.removeAttribute('href');
      provider.textContent = name.textContent = number.textContent = '';
    }
    async function refreshChoices() {
      if (busy) return;
      busy = true; reveal.disabled = true;
      offer = null; hideChoices(); resetDestinations();
      retryChoices = false;
      reveal.textContent = 'ดูยอดชำระ / QR / เลขบัญชี';
      status.textContent = 'กำลังตรวจยอด…';
      try {
        const options = await paymentChoice(env, token, 'options');
        if (options) {
          if (!Number.isFinite(options.full_thb) || !Number.isFinite(options.deposit_thb) ||
              !(options.full_thb > options.deposit_thb && options.deposit_thb > 0)) throw new Error('invalid_payment_amount');
          const list = Array.isArray(options.options) && options.options.length ? options.options : [
            {choice:'deposit', percent:null, amount_thb:options.deposit_thb},
            {choice:'full', percent:100, amount_thb:options.full_thb}];
          const selected = options.selected_choice || options.payment_stage;
          if (list.length < 2 || list[0].choice !== 'deposit' || list[list.length - 1].choice !== 'full' ||
              list[0].amount_thb !== options.deposit_thb || list[list.length - 1].amount_thb !== options.full_thb ||
              !list.every((option, index) => CHOICE_ORDER.includes(option.choice) && Number.isFinite(option.amount_thb) &&
                option.amount_thb > 0 && (index === 0 || option.amount_thb > list[index - 1].amount_thb)) ||
              !list.some(option => option.choice === selected)) throw new Error('invalid_payment_amount');
          offer = {...options, options:list, selected_choice:selected};
          renderChoices();
        }
        status.textContent = '';
      } catch {
        retryChoices = true;
        status.textContent = 'ยังตรวจตัวเลือกไม่ได้ครับ';
        reveal.textContent = 'ลองตรวจตัวเลือกอีกครั้ง';
      } finally { busy = false; reveal.disabled = false; }
    }
    reveal.addEventListener('click', () => retryChoices ? refreshChoices() : revealAmount(offer?.selected_choice || null));
    async function revealAmount(choice) {
      if (busy) return;
      busy = true; reveal.disabled = true; for (const button of Object.values(choiceButtons)) button.disabled = true;
      resetDestinations();
      status.textContent = 'กำลังตรวจยอดและโหลดเลขบัญชี…';
      const previous = offer;
      try {
        const target = choice ? previous?.options?.find(option => option.choice === choice) : null;
        if (choice && !target) throw new Error('payment_choice_changed');
        const expected = target?.amount_thb;
        const expectedStage = choice === 'full' ? 'full' : 'deposit';
        if (choice && choice !== previous.selected_choice) {
          const selected = await paymentChoice(env, token, choice);
          if (selected.choice !== choice || selected.payment_stage !== expectedStage ||
              selected.amount_due_thb !== expected || selected.payment_ref !== previous.payment_ref) throw new Error('payment_choice_changed');
          offer = {...previous, selected_choice:choice, payment_stage:expectedStage};
          renderChoices();
          if (env.CustomEvent) doc.dispatchEvent(new env.CustomEvent('mmd:payment-choice-changed'));
        }
        const view = await read(env, token);
        if (choice && view.amount != null &&
            (view.ref !== previous.payment_ref || view.stage !== expectedStage || view.amount !== expected)) throw new Error('payment_choice_changed');
        if (choice && view.amount == null) {
          offer = null; hideChoices();
          reveal.textContent = 'ตรวจสถานะอีกครั้ง';
        }
        if (payRoot) {
          web.hidden = line.hidden = view.amount == null;
          if (view.amount != null) web.textContent = 'ส่งสลิป / ช่องทางชำระอื่น';
        }
        status.textContent = view.message;
        if (view.amount != null) {
          const stageLabel = ['final', 'balance'].includes(view.stage) ? 'ยอดคงเหลือที่ต้องชำระ' : view.stage === 'deposit' ? 'ยอดมัดจำที่ต้องชำระ' : 'ยอดที่ต้องชำระ';
          amountLabel.textContent = stageLabel + ' ' + view.amount.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + ' บาท';
          amountLabel.hidden = false;
        }
        if (view.qr) {
          qrCaption.textContent = view.qr.embedded ? 'QR ระบุยอดด้านบนแล้ว ตรวจชื่อผู้รับและยอดในแอปธนาคารก่อนยืนยันครับ' : 'QR นี้ต้องกรอกยอดเอง ใช้ยอดที่แสดงด้านบนครับ';
          qrImage.hidden = false; qrImage.src = view.qr.url; qrPanel.hidden = false;
        }
        if (view.card) {
          const baht = value => value.toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
          cardNote.textContent = 'บัตรเครดิต / เดบิต ผ่าน PayPal: ยอดชำระ ' + baht(view.card.total) + ' บาท'
            + (view.card.fee != null ? ' (รวมค่าดำเนินการบัตร ' + (view.card.percent != null ? view.card.percent + '% ' : '') + baht(view.card.fee) + ' บาท)' : '');
          if (view.card.sandbox) {
            // Keep the signed customer link on its original site. PayPal never receives it.
            const checkout = new URL('/sigil/pay', env.location.href);
            checkout.searchParams.set('t',token);
            checkout.hash = 'paypal-card';
            cardLink.href = checkout.toString();
            cardNote.textContent = 'PayPal Sandbox · ทดสอบชำระด้วยบัตร ' + baht(view.card.total) + ' บาท';
          } else {
            cardLink.href = view.card.url;
          }
          cardNote.hidden = false; cardLink.hidden = false;
        }
        if (view.bank) {
          provider.textContent = view.bank.provider; name.textContent = view.bank.name; number.textContent = view.bank.number;
          account = view.bank.number.replace(/[ -]/g, ''); output.hidden = false;
          if (!offer) reveal.textContent = 'ตรวจเลขบัญชีล่าสุดอีกครั้ง';
        } else if (!offer) reveal.textContent = 'ตรวจสถานะอีกครั้ง';
      } catch {
        if (choice) {
          offer = null; hideChoices();
          retryChoices = true;
          status.textContent = 'ยอดอาจเปลี่ยนไปครับ กรุณาตรวจสอบอีกครั้งก่อนโอน';
          reveal.textContent = 'ตรวจยอดล่าสุด';
        } else {
          status.textContent = 'ยังโหลดเลขบัญชีไม่สำเร็จครับ กดลองอีกครั้ง หรือทัก MMD ก่อนโอน';
          reveal.textContent = 'ลองโหลดเลขบัญชีอีกครั้ง';
        }
      } finally { busy = false; reveal.disabled = false; for (const button of Object.values(choiceButtons)) button.disabled = false; }
    }
    copy.addEventListener('click', async () => {
      if (!account || output.hidden) return;
      try { await env.navigator.clipboard.writeText(account); status.textContent = 'คัดลอกเลขบัญชีแล้วครับ'; }
      catch { status.textContent = 'คัดลอกอัตโนมัติไม่ได้ครับ แตะค้างที่เลขบัญชีเพื่อคัดลอกได้เลย'; }
    });
    const style = el('style');
    style.textContent = '#'+ID+'{margin:16px;padding:20px;border:1px solid #766446;border-radius:16px;background:#171513;color:#fff8ee;font-family:"LINE Seed Sans TH","Noto Sans Thai",sans-serif}#'+ID+' [hidden]{display:none!important}#'+ID+' h2{margin:0 0 8px;font-size:20px;color:#fff8ee!important}#'+ID+' p{font-size:14px;line-height:1.7;color:#eee2d4!important}#'+ID+' strong{display:block;font-size:26px;color:#fff8ee!important;user-select:text;overflow-wrap:anywhere}#'+ID+' button,#'+ID+' a{display:block;width:100%;box-sizing:border-box;min-height:48px;padding:12px;margin:10px 0 0;border:1px solid #766446;border-radius:10px;background:#24201a;color:#fff8ee!important;text-align:center;font:inherit;line-height:1.5;text-decoration:none;cursor:pointer}#'+ID+'>button{background:#e3bd7c;color:#171513!important;font-weight:700}#'+ID+' button:disabled{opacity:.65;cursor:wait}#'+ID+' figure{margin:12px 0;text-align:center}#'+ID+' figure img{width:min(100%,260px);height:auto;background:#fff;padding:10px;border-radius:10px}#'+ID+' figcaption{font-size:13px;line-height:1.7;color:#fff8ee!important}#'+ID+' [data-mmd-pay-amount]{font-size:20px;font-weight:700;color:#fff8ee!important}#'+ID+' *{-webkit-text-fill-color:currentColor!important}';
    doc.head.appendChild(style);
    return true;
  }
  function boot(env) {
    if (!env.document) return;
    function start() {
      if (mount(env)) return;
      const observer = new env.MutationObserver(() => { if (mount(env)) observer.disconnect(); });
      observer.observe(env.document.documentElement, { childList: true, subtree: true });
      env.setTimeout(() => observer.disconnect(), 10000);
    }
    if (env.document.readyState === 'loading') env.document.addEventListener('DOMContentLoaded', start, { once: true });
    else start();
  }
  return { tokenFromUrl, bankView, paymentView, read, mount, boot };
});
