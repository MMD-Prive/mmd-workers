// LIFF 2027 · 22 Scenes client (Production RC, presentation only).
// page()/item()/action() keep the v316 Owner-accepted presentation. The data
// layer uses explicit recovery submission only on unresolved status, plus: LIFF login + POST /member/api/liff/start for
// identity, the public and private catalogs, the renewal offer and the
// membership snapshot. Payment is OFF: no package selection write, no payment
// intent, no purchase, no checkout.
document.addEventListener("DOMContentLoaded", () => {
const CONFIG = window.__SIGNUP22__ || {};
const MODE = ['signup', 'renew', 'status'].includes(CONFIG.mode) ? CONFIG.mode : 'signup';
const SCENES = CONFIG.scenes || [], HEROES = CONFIG.heroes || {}, ASSETS = CONFIG.assets || {}, ENTRIES = CONFIG.entries || {};
const main = document.querySelector('main');
const status = document.querySelector('#signup-status'), plans = document.querySelector('#signup-plans');
const selectionKey = 'mmd-signup22-selection', recoveryKey = 'mmd-liff22-recovery-' + MODE;
const names = { mmd_member: 'MMD Member', public_member: 'Member', elite: 'Elite', red_card: 'Red Card', trial_7d: '7 Days', standard: 'Standard', premium: 'Premium', vip: 'VIP', svip: 'SVIP', black_card: 'Black Card' };
const privateTiers = ['standard', 'premium'], privateLevels = ['standard', 'premium', 'vip', 'svip', 'black_card'];
const statusText = { active: 'ใช้งานอยู่', grace: 'อยู่ในช่วงต่ออายุ', expired: 'หมดอายุแล้ว', pending_review: 'รอตรวจสอบ', checking: 'กำลังตรวจสอบ', blocked: 'ระงับชั่วคราว', suspended: 'ระงับชั่วคราว', revoked: 'ยกเลิกแล้ว' };
let busy = false, catalog = null, privatePrices = null, code = 'mmd_member', liffReady = null;
const asset = name => ASSETS[name] || '';
const isPrivate = tier => privateTiers.includes(tier);
function item(parent, tag, text = '', cls = '') { const n = document.createElement(tag); n.textContent = text; n.className = cls; parent.append(n); return n }
function action(text, fn, cls = 'cta') { const b = item(plans, 'button', text, cls); b.type = 'button'; b.onclick = () => { if (!busy) fn() }; return b }
function page(i, message, world = 'public') {
  const pub = world === 'public';
  const [a, b, label, title, heading] = SCENES[i - 1], art = document.querySelector('#art');
  main.dataset.step = i; main.dataset.world = world; main.classList.toggle('private', !pub);
  document.title = (pub ? 'MY MMD' : 'SĪGIL') + ' · ' + (MODE === 'status' ? 'MY STATUS' : 'Membership');
  art.replaceChildren(); plans.replaceChildren();
  const logo = item(art, 'div', '', 'logo-line');
  const img = item(logo, 'img', '', pub ? 'mmd-mark' : ''); img.alt = pub ? 'MMD Privé' : 'SĪGIL'; img.src = asset(pub ? 'assets/mmd-2027-champagne-gold.svg' : 'assets/sigil-logo.webp');
  item(logo, 'span', 'SECURE');
  const hero = item(art, 'div', '', 'hero s' + i + (pub ? ' dark people' + (i === 2 ? ' public-full' : '') : ' portrait people') + ([1, 2, 3, 7, 8, 9].includes(i) ? '' : ' compact'));
  const photo = item(hero, 'img'); photo.alt = '';
  const original = asset('assets/hero/' + ([8, 9].includes(i) ? b : (pub && ![3, 7, 21].includes(i) ? 'public-' + a : 'private-' + b)) + '.webp');
  const selected = HEROES[String(i).padStart(2, '0') + '-' + world];
  if (selected) {
    const originalClass = hero.className;
    if ((pub && i === 4) || i === 8) hero.className += ' wide';
    photo.onerror = () => { photo.onerror = null; hero.className = originalClass; if (original) photo.src = original; else photo.remove() };
  }
  photo.src = selected || original;
  if (pub && i === 2) { hero.append(logo); img.src = asset('assets/mmd-2027-white.svg') }
  // v316 drew scene 07 for SĪGIL only; a Public renewal keeps the layout with the MMD label used on scene 02.
  const h = item(hero, 'div', '', 'hero-title'); item(h, 'small', i === 7 && pub ? 'MMD PRIVÉ' : label); item(h, 'h3', i === 1 && !pub ? 'MY SĪGIL' : title);
  document.querySelector('#heading').textContent = heading; status.textContent = message; main.scrollTop = 0;
}
const termText = days => days === 365 ? '1 ปี' : days === 730 ? '2 ปี' : days + ' วัน';
const baht = amount => '฿' + amount.toLocaleString('en-US');
const thaiDate = value => { const t = Date.parse(String(value || '')); return Number.isFinite(t) ? new Intl.DateTimeFormat('th-TH-u-ca-gregory', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'Asia/Bangkok' }).format(new Date(t)) : '' };
const entryUrl = mode => '/member/liff?intent=' + mode + '&view=' + encodeURIComponent(ENTRIES[mode] || '');
const go = mode => location.assign(entryUrl(mode));
const home = () => location.assign(CONFIG.homeUrl);
function backToLine() { try { if (window.liff?.isInClient?.()) return window.liff.closeWindow() } catch {} home() }
function remember(tier) {
  try { sessionStorage.setItem(selectionKey, tier); return true }
  catch { status.textContent = 'กรุณาเปิดใช้งานพื้นที่จัดเก็บของเบราว์เซอร์ครับ'; return false }
}
async function getJson(url) {
  const r = await fetch(url, { method: 'GET', credentials: 'same-origin', cache: 'no-store', headers: { accept: 'application/json' } });
  return { ok: r.ok, status: r.status, body: await r.json().catch(() => null) };
}
async function readCatalog() {
  if (catalog) return catalog;
  const r = await getJson(CONFIG.catalogEndpoint);
  if (!r.ok || r.body?.ok !== true || !Array.isArray(r.body.packages)) throw Error('CATALOG');
  const rows = r.body.packages.filter(p => p?.package_code === 'mmd_member' && Number.isInteger(p.amount_thb) && p.amount_thb > 0 && Number.isInteger(p.duration_days) && p.duration_days > 0);
  if (rows.length !== 1) throw Error('CATALOG');
  return catalog = rows[0];
}
async function readPrivatePrices() {
  // Read-only; only answers for a verified LINE session on the private signup route.
  const r = await getJson(CONFIG.privateCatalogEndpoint);
  if (!r.ok || r.body?.ok !== true || !Array.isArray(r.body.packages)) return null;
  const prices = {};
  for (const p of r.body.packages) if (isPrivate(p?.package_code) && Number.isSafeInteger(p.amount_thb) && p.amount_thb > 0 && Number.isInteger(p.duration_days)) prices[p.package_code] = p;
  return privateTiers.every(t => prices[t]) ? prices : null;
}
function unavailable(message, retry, world = 'public') {
  page(22, message, world);
  action('ลองอีกครั้ง', retry);
}
function info(i, world) {
  page(i, 'แยกจากรายการสมัครใหม่ · สอบถามรายละเอียดกับ Kenji ใน LINE', world);
  action('กลับไปที่ LINE', backToLine);
  action('กลับไปเลือกแพ็กเกจ', world === 'private' ? choosePrivate : choose, 'secondary-action');
}
async function choose() {
  code = 'mmd_member';
  page(2, 'กำลังโหลดแพ็กเกจ…');
  let p;
  try { p = await readCatalog() } catch { return unavailable('ตอนนี้ยังแสดงแพ็กเกจไม่ได้ครับ กรุณาลองใหม่อีกครั้ง', choose) }
  page(2, 'เลือกสมาชิกสำหรับ ' + p.duration_days + ' วัน');
  const row = action('', () => {}, 'planrow'); row.setAttribute('aria-pressed', 'true');
  const art = item(row, 'img'); art.alt = ''; art.src = asset('assets/member.webp');
  const text = item(row, 'span', '', 'text'); item(text, 'b', names.mmd_member); item(text, 'small', 'สมัครใหม่ · ' + termText(p.duration_days));
  item(row, 'strong', baht(p.amount_thb)); item(row, 'span', '', 'selection');
  action('ยืนยัน LINE ก่อนสมัคร', () => { if (remember('mmd_member')) verify() });
  action('SĪGIL Private Membership', choosePrivate, 'secondary-action');
  action('ดูสิทธิ์ CARE BACK', () => info(8, 'public'), 'secondary-action');
}
function choosePrivate() {
  if (!isPrivate(code)) code = 'standard';
  page(3, 'เลือกแพ็กเกจใหม่ใน SĪGIL ครับ', 'private');
  for (const tier of privateTiers) {
    const row = action('', () => { code = tier; for (const el of plans.querySelectorAll('.planrow')) el.setAttribute('aria-pressed', String(el === row)) }, 'planrow');
    row.setAttribute('aria-pressed', String(code === tier));
    const text = item(row, 'span', '', 'text'); item(text, 'b', names[tier]); item(text, 'small', 'สมัครใหม่ · ' + (tier === 'premium' ? 2 : 1) + ' ปี');
    item(row, 'span', '', 'selection');
  }
  item(plans, 'p', 'ราคาแสดงหลังยืนยันบัญชี LINE', 'note');
  action('ยืนยัน LINE ก่อนสมัคร', () => { if (remember(code)) verify() });
  action('เคยเป็นสมาชิก · ตรวจสิทธิ์ต่ออายุ', () => go('renew'), 'secondary-action');
  action('ดูสิทธิ์ CARE BACK', () => info(8, 'private'), 'secondary-action');
  action('Black Card', () => info(9, 'private'), 'secondary-action');
  action('กลับไปเลือกแพ็กเกจ', choose, 'secondary-action');
}
function lineReturnUrl() { const back = new URL(location.href); back.protocol = 'https:'; back.host = 'mmdbkk.com'; return back.href }
function initLiff() {
  if (!CONFIG.liffId || !window.liff) return Promise.reject(Error('LIFF_UNAVAILABLE'));
  return liffReady ||= window.liff.init({ liffId: CONFIG.liffId }).catch(() => { liffReady = null; throw Error('LIFF_UNAVAILABLE') });
}
function restart(world) { return MODE !== 'signup' ? verify : world === 'private' ? choosePrivate : choose }
function outsideLine(world) {
  page(6, MODE === 'signup' ? 'เปิดใน LINE เพื่อยืนยันตัวตนก่อนสมัครครับ' : 'เปิดใน LINE เพื่อยืนยันตัวตนก่อนครับ', world);
  if (CONFIG.liffId) action('เปิดใน LINE', () => location.assign('https://miniapp.line.me/' + CONFIG.liffId + '/?intent=' + MODE + '&view=' + encodeURIComponent(CONFIG.entryView || ENTRIES[MODE] || '')));
  if (MODE === 'signup') action('กลับไปเลือกแพ็กเกจ', restart(world), 'secondary-action');
}
async function lineToken(world) {
  await initLiff();
  if (!window.liff.isLoggedIn()) {
    if (!window.liff.isInClient()) { outsideLine(world); return null }
    window.liff.login({ redirectUri: lineReturnUrl() }); return null;
  }
  const token = window.liff.getIDToken();
  if (!token) throw Error('NO_ID_TOKEN');
  return token;
}
async function start(token) {
  const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
  let r;
  try {
    r = await fetch(CONFIG.startEndpoint, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', accept: 'application/json', ...(MODE === 'status' ? { 'x-mmd-status-view': 'status22' } : {}) }, body: JSON.stringify({ id_token: token, liff_intent: MODE }), signal: ctl.signal });
  } catch { throw Error('START_NETWORK') } finally { clearTimeout(timer) }
  const payload = await r.json().catch(() => null);
  if (!r.ok || payload?.ok !== true) throw Error('START_HTTP_' + r.status);
  return payload.data || {};
}
function summary(world) {
  const panel = item(plans, 'div', '', 'panel');
  if (world === 'public' && catalog) { item(panel, 'b', names.mmd_member + ' · ' + termText(catalog.duration_days)); item(panel, 'p'); item(panel, 'strong', baht(catalog.amount_thb)); return }
  const price = world === 'private' ? privatePrices?.[code] : null;
  item(panel, 'b', names[code] + ' · ' + (price ? termText(price.duration_days) : (code === 'premium' ? 2 : 1) + ' ปี'));
  if (price) { item(panel, 'p', 'SĪGIL Private Membership'); item(panel, 'strong', baht(price.amount_thb)); return }
  item(panel, 'p', world === 'public' ? 'ยังแสดงราคาไม่ได้ในตอนนี้' : 'SĪGIL Private Membership · ยังแสดงราคาไม่ได้ในตอนนี้');
}
async function confirmed(data, world) {
  try { sessionStorage.removeItem(selectionKey) } catch {}
  if (data.member_resolved === true) {
    page(5, 'บัญชี LINE นี้มีสถานะสมาชิกอยู่แล้วครับ', world);
    action('ดูสถานะสมาชิก', () => go('status'));
    action('กลับหน้าหลัก', home, 'secondary-action');
    return;
  }
  if (world === 'public') { try { await readCatalog() } catch {} }
  else { try { privatePrices = await readPrivatePrices() } catch { privatePrices = null } }
  page(5, 'ยืนยันบัญชี LINE แล้วครับ', world);
  summary(world);
  item(plans, 'p', 'ระบบชำระเงินในหน้านี้ยังปิดอยู่ · ยังไม่มีการสร้างรายการชำระเงิน', 'note');
  action('กลับหน้าหลัก', home);
  action('กลับไปเลือกแพ็กเกจ', restart(world), 'secondary-action');
}
function careBack(offer, world) {
  page(8, 'สิทธิ์ CARE BACK ที่มากับการต่ออายุนี้', world);
  const panel = item(plans, 'div', '', 'panel');
  const bonus = [offer.bonus_years && offer.bonus_years + ' ปี', offer.bonus_months && offer.bonus_months + ' เดือน', offer.bonus_days && offer.bonus_days + ' วัน'].filter(Boolean);
  item(panel, 'b', 'CARE BACK เพิ่ม ' + bonus.join(' · '));
  if (offer.new_expires_at) item(panel, 'p', 'ใช้ได้ถึง (หลังต่อ) ' + thaiDate(offer.new_expires_at));
  action('กลับไปตรวจสิทธิ์ต่ออายุ', () => renewalView(offer, world));
}
function renewalView(offer, world) {
  const tier = String(offer.package_code || '').toLowerCase();
  page(7, 'ตรวจสิทธิ์ต่ออายุแล้วครับ', world);
  const panel = item(plans, 'div', '', 'panel');
  item(panel, 'b', (names[tier] || (world === 'public' ? String(offer.package_label || 'Membership') : 'Membership')) + ' · ' + (Number(offer.membership_years) || 1) + ' ปี');
  if (Number.isFinite(offer.service_spend_365_thb)) item(panel, 'p', 'ยอดใช้บริการ 365 วันล่าสุด ' + baht(offer.service_spend_365_thb) + ' · ผ่านเกณฑ์ต่ออายุ');
  const rows = [
    ['เริ่มต่ออายุ', thaiDate(offer.renewal_starts_at)],
    ['ใช้ได้ถึง (ปัจจุบัน)', thaiDate(offer.current_expires_at)],
    ['ใช้ได้ถึง (หลังต่อ)', thaiDate(offer.new_expires_at)]
  ];
  for (const [label, value] of rows) if (value) item(panel, 'p', label + ' ' + value);
  item(panel, 'strong', baht(offer.amount_thb));
  if (offer.promotion_label) item(panel, 'p', String(offer.promotion_label));
  item(plans, 'p', 'ระบบชำระเงินในหน้านี้ยังปิดอยู่ · ยังไม่มีการสร้างรายการชำระเงิน', 'note');
  if (offer.bonus_days || offer.bonus_months || offer.bonus_years) action('ดูสิทธิ์ CARE BACK', () => careBack(offer, world));
  action('ดู MY STATUS', () => go('status'), offer.bonus_days || offer.bonus_months || offer.bonus_years ? 'secondary-action' : 'cta');
  action('กลับหน้าหลัก', home, 'secondary-action');
}
// Spend outcomes: the server decides; this only shows it. No payment control.
function spendView(offer, world) {
  const tier = String(offer.package_code || '').toLowerCase();
  const signup = offer.status === 'signup_terms' && Number.isSafeInteger(offer.applicable_price_thb);
  page(7, signup ? 'ยอดใช้บริการยังไม่ถึงเกณฑ์ราคาต่ออายุ ใช้ราคาและเงื่อนไขสมัครใหม่ครับ' : 'รอตรวจสอบยอดใช้บริการ จึงยังไม่แสดงราคาครับ', world);
  const panel = item(plans, 'div', '', 'panel');
  item(panel, 'b', (names[tier] || 'Membership') + (signup ? ' · ' + offer.membership_years + ' ปี' : ''));
  const spend = offer.service_spend_365_thb;
  const rows = [
    ['ยอดใช้บริการ 365 วันล่าสุด', Number.isFinite(spend) ? baht(spend) : 'รอตรวจสอบ'],
    ['ใช้ได้ถึง (ปัจจุบัน)', thaiDate(offer.current_expires_at)],
    ['เริ่มใช้สิทธิ์ใหม่', signup ? thaiDate(offer.renewal_starts_at) : ''],
    ['ใช้ได้ถึง (ใหม่)', signup ? thaiDate(offer.new_expires_at) : '']
  ];
  for (const [label, value] of rows) if (value) item(panel, 'p', label + ' ' + value);
  if (signup) item(panel, 'strong', baht(offer.applicable_price_thb));
  if (signup && offer.promotion_label) item(panel, 'p', String(offer.promotion_label));
  action('ดู MY STATUS', () => go('status'));
  action('กลับหน้าหลัก', home, 'secondary-action');
}
async function renewal() {
  let r;
  try { r = await getJson(CONFIG.renewalOfferEndpoint) } catch { throw Error('START_NETWORK') }
  if (r.status === 401) throw Error('START_HTTP_401');
  if (r.status >= 500) throw Error('START_HTTP_' + r.status);
  const offer = r.body || {};
  const world = privateLevels.includes(String(offer.package_code || '').toLowerCase()) ? 'private' : 'public';
  if (r.ok && offer.ok === true && offer.status === 'ready' && Number.isSafeInteger(offer.amount_thb) && offer.amount_thb > 0) return renewalView(offer, world);
  if (r.ok && offer.ok === true && (offer.status === 'pending_verification' || offer.status === 'signup_terms')) return spendView(offer, world);
  if (r.ok && offer.ok === true && offer.status === 'signup_instead') {
    page(7, 'สมาชิกหมดอายุเกิน 1 ปี นับเป็นการสมัครใหม่ครับ', world);
    action('สมัครสมาชิกใหม่', () => go('signup'));
    action('กลับหน้าหลัก', home, 'secondary-action');
    return;
  }
  page(7, 'รายการต่ออายุนี้ต้องตรวจสอบก่อนครับ', world);
  action('ดู MY STATUS', () => go('status'));
  action('กลับหน้าหลัก', home, 'secondary-action');
}
function showRecoveryOtp(ref, verified) {
  const note = item(plans, 'p', '');
  note.setAttribute('role','status');
  const done = () => {
    note.textContent = 'ยืนยันอีเมลแล้วครับ รอผู้ดูแลตรวจเจ้าของบัญชีก่อนเชื่อม LINE';
    send.remove(); input.remove(); confirm.remove();
  };
  const input = item(plans, 'input');
  input.hidden = true;
  input.type = 'text'; input.inputMode = 'numeric'; input.autocomplete = 'one-time-code';
  input.maxLength = 6; input.placeholder = 'รหัส 6 หลัก';
  input.setAttribute('aria-label', 'รหัสยืนยันอีเมล 6 หลัก');
  input.style.cssText = 'width:100%;box-sizing:border-box;font-size:18px;padding:12px;border-radius:10px';
  const send = action('ขอรหัสทางอีเมลเดิม', () => submit('send'));
  const confirm = action('ยืนยันรหัส', () => submit('verify'));
  confirm.hidden = true;
  async function submit(op) {
    if (busy || !note.isConnected) return;
    if (op === 'verify' && !/^[0-9]{6}$/.test(input.value.trim())) {
      note.textContent = 'กรอกรหัส 6 หลักครับ'; return;
    }
    busy = send.disabled = confirm.disabled = true;
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 20000);
    try {
      const r = await fetch('/member/api/liff/recovery', {method:'POST', credentials:'same-origin',
        signal:ctl.signal, headers:{'content-type':'application/json','x-mmd-recovery':'email-otp'},
        body:JSON.stringify({op,merge_request_id:ref,...(op === 'verify' ? {code:input.value.trim()} : {})})});
      const result = await r.json();
      if (!note.isConnected) return;
      if (r.ok && result.ok && result.data?.state === 'owner_review') return done();
      if (r.ok && result.ok && result.data?.state === 'code_sent') {
        input.hidden = confirm.hidden = false;
        input.value = ''; input.focus();
        send.textContent = 'ส่งรหัสใหม่';
        note.textContent = 'กรอกรหัสจากอีเมลเดิมภายใน 5 นาที ขอรหัสใหม่ได้หลัง 60 วินาทีครับ';
      } else if (r.status === 400) note.textContent = 'รหัสไม่ถูกต้อง กรุณาตรวจอีกครั้งครับ';
      else if (r.status === 429) note.textContent = 'รหัสหมดอายุหรือทำรายการถี่เกินไป กรุณารอก่อนขอรหัสใหม่ครับ';
      else if (r.status === 401) note.textContent = 'กรุณาตรวจสถานะอีกครั้งเพื่อยืนยัน LINE ครับ';
      else note.textContent = 'ยังยืนยันไม่ได้ครับ กรุณาแจ้งเลขอ้างอิงในแชต LINE เพื่อให้ผู้ดูแลตรวจสอบ';
    } catch { note.textContent = 'ยังไม่ทราบผล กรุณาตรวจสถานะอีกครั้งครับ'; }
    finally { clearTimeout(timer); busy = send.disabled = confirm.disabled = false; }
  }
  if (verified) done();
}
function statusRecovery(data) {
  function offerOtherLine() {
    if (MODE !== 'status' || !/^\d+-[A-Za-z0-9_-]+$/.test(CONFIG.liffId || '')) return;
    const link = 'https://liff.line.me/' + CONFIG.liffId + '/?intent=status&view=status22';
    const button = action('ใช้ LINE บัญชีอื่น', async () => {
      button.disabled = true;
      const note = button.notice ||= item(plans, 'p', 'หน้านี้ใช้บัญชี LINE ที่เปิดอยู่ครับ ให้เปิดลิงก์ใน LINE ของบัญชีที่ต้องการ คำขอเดิมจะยังอยู่');
      note.setAttribute('role', 'status');
      try {
        await navigator.clipboard.writeText(link);
        note.textContent = 'คัดลอกลิงก์แล้วครับ วางและเปิดลิงก์ใน LINE ของบัญชีที่ต้องการ คำขอเดิมจะยังอยู่';
        button.textContent = 'คัดลอกลิงก์อีกครั้ง';
      } catch {
        if (!note.isConnected) return;
        note.textContent += ' แตะค้างเพื่อคัดลอกลิงก์ด้านล่าง';
        const field = item(plans, 'input');
        field.readOnly = true;
        field.value = link;
        field.setAttribute('aria-label', 'ลิงก์ตรวจสถานะสำหรับ LINE บัญชีอื่น');
        field.style.width = '100%';
        field.onclick = () => field.select();
        button.hidden = true;
      } finally {
        button.disabled = false;
      }
    }, 'secondary-action');
  }
  if (data?.member_resolved === false && data.identity_recovery) {
    const ref = data.identity_recovery.merge_request_id;
    const pending = data.identity_recovery.state === 'review_required' && typeof ref === 'string' && /^IMR-[A-F0-9]{20}$/.test(ref);
    page(6, pending ? 'ได้รับข้อมูลแล้วครับ ไม่ต้องส่งซ้ำหรือชำระเงินใหม่ เลขอ้างอิง ' + ref
      : 'ยังตรวจคำขอเดิมไม่ได้ครับ กรุณาลองอีกครั้งหรือติดต่อเปอร์ในแชต LINE');
    document.querySelector('#heading').textContent = pending ? 'รอตรวจสอบบัญชีเดิม' : 'ยังตรวจสถานะไม่ได้';
    if (pending && (data.identity_recovery.email_otp || data.identity_recovery.email_verified))
      showRecoveryOtp(ref, data.identity_recovery.email_verified);
    action('ตรวจสถานะอีกครั้ง', verify);
    offerOtherLine();
    action('กลับไปที่ LINE', backToLine, 'secondary-action');
    return;
  }
  const endpoint = '/member/api/liff/recovery';
  const binding = data?.recovery_binding;
  const screen = data?.screen;
  const allowed = data?.member_resolved === false && screen?.key === 'status_unresolved' &&
    typeof binding === 'string' && binding.trim() && Array.isArray(screen.actions) &&
    screen.actions.some(a => a?.id === 'recovery_evidence' && a.method === 'POST' && a.endpoint === endpoint);
  page(6, allowed ? 'กรอกข้อมูลที่เคยใช้สมัครอย่างน้อย 1 ช่อง (กรอกได้ครบทั้ง 3 ช่อง) เพื่อให้เปอร์ตรวจบัญชีเดิมครับ ไม่ต้องสมัครหรือชำระเงินซ้ำ'
    : 'ยังตรวจสอบสิทธิ์ไม่ได้ครับ กรุณายืนยัน LINE อีกครั้ง ไม่ต้องสมัครหรือชำระเงินซ้ำ');
  const heroPhoto = document.querySelector('#art .hero img'), oldPhoto = heroPhoto.src;
  heroPhoto.onerror = () => { heroPhoto.onerror = null; heroPhoto.style.objectPosition = ''; heroPhoto.src = oldPhoto };
  heroPhoto.style.objectPosition = '50% 8%'; heroPhoto.src = asset('assets/hero/my-status-hiro.webp');
  if (!allowed) {
    action('ยืนยัน LINE อีกครั้ง', verify);
    offerOtherLine();
    action('กลับไปที่ LINE', backToLine, 'secondary-action');
    return;
  }
  const form = item(plans, 'form', '', 'panel');
  const fields = [
    ['email', 'อีเมล', 'email', 160],
    ['phone', 'เบอร์โทรศัพท์', 'tel', 40],
    ['nickname', 'ชื่อเล่นหรือนามแฝง', 'text', 120]
  ].map(([name, title, type, maxLength]) => {
    const label = item(form, 'label', title);
    label.style.cssText = 'display:block;margin-bottom:12px;text-align:left';
    const input = item(label, 'input');
    Object.assign(input, { name, type, maxLength });
    input.style.cssText = 'display:block;width:100%;box-sizing:border-box;font:inherit;font-size:16px;padding:10px;border:1px solid currentColor;border-radius:10px;background:transparent;color:inherit';
    return input;
  });
  const note = item(form, 'p');
  note.setAttribute('role', 'status');
  const send = item(form, 'button', 'ส่งให้เปอร์ตรวจ', 'cta');
  send.type = 'submit';
  const back = action('กลับไปที่ LINE', backToLine, 'secondary-action');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (busy || !form.isConnected) return;
    const evidence = fields.map(input => [input.name, input.value.trim()]).filter(([, value]) => value);
    if (evidence.length < 1) {
      note.textContent = 'กรุณากรอกข้อมูลเดิมอย่างน้อย 1 ช่องครับ';
      return;
    }
    busy = send.disabled = back.disabled = true;
    note.textContent = 'กำลังส่งข้อมูล…';
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 30000);
    try {
      const response = await fetch(endpoint, {
        method: 'POST', credentials: 'same-origin', signal: ctl.signal,
        headers: { 'content-type': 'application/json', accept: 'application/json' },
        body: JSON.stringify({ ...Object.fromEntries(evidence), recovery_binding: binding })
      });
      if (response.status === 401 || response.status === 409) return statusRecovery(null);
      const payload = await response.json();
      if (!response.ok || payload?.ok !== true) throw Error('recovery');
      if (payload.data?.state === 'already_linked') {
        busy = false;
        await verify();
        return;
      }
      const ref = payload.data?.merge_request_id;
      if (typeof ref !== 'string' || !/^IMR-[A-F0-9]{20}$/.test(ref)) throw Error('unconfirmed');
      page(6, 'ส่งข้อมูลให้เปอร์ตรวจแล้วครับ เลขอ้างอิง ' + ref);
      action('ตรวจสถานะอีกครั้ง', verify);
      document.querySelector('#heading').textContent = 'รอตรวจสอบบัญชีเดิม';
      offerOtherLine();
      action('กลับไปที่ LINE', backToLine);
    } catch {
      note.textContent = 'ยังยืนยันการส่งไม่ได้ครับ กรุณาติดต่อเปอร์ในแชต LINE';
    } finally {
      clearTimeout(timer);
      busy = send.disabled = back.disabled = false;
    }
  });
}
async function myStatus(data) {
  if (data?.member_resolved === false && (data.pending_identity === true || data.screen?.key === 'status_unresolved')) return statusRecovery(data);
  let r;
  try { r = await getJson(CONFIG.membershipEndpoint) } catch { throw Error('START_NETWORK') }
  if (r.status === 401) throw Error('START_HTTP_401');
  if (!r.ok || !r.body || r.body.ok === false) throw Error('START_HTTP_' + (r.status >= 500 ? r.status : 503));
  const m = r.body.data && typeof r.body.data === 'object' ? r.body.data : r.body;
  const level = String(m.level || '').trim().toLowerCase();
  const verified = m.levelVerified === true && Object.hasOwn(names, level);
  const world = verified && privateLevels.includes(level) ? 'private' : 'public';
  const lifecycle = String(m.status || m.lifecycle || '').trim();
  const expiryValue = m.expiresAt || m.renewalDueAt;
  const calendarDate = String(expiryValue || '').match(/^\d{4}-\d{2}-\d{2}(?=T|$)/)?.[0];
  const parsedDate = calendarDate && new Date(calendarDate + 'T00:00:00Z');
  // Date.parse can roll invalid calendar dates into the following month.
  const validCalendarDate = Boolean(calendarDate) &&
    Number.isFinite(parsedDate.getTime()) && parsedDate.toISOString().slice(0, 10) === calendarDate;
  const expiry = validCalendarDate ? thaiDate(expiryValue) : '';
  if (!verified) return statusRecovery(data);
  page(5, 'สิทธิ์ที่ยืนยันแล้ว', world);
  document.querySelector('#art small').textContent = world === 'private' ? 'PRIVATE' : 'PUBLIC';
  document.querySelector('#art h3').textContent = 'MY STATUS';
  document.querySelector('#heading').textContent = world === 'private' ? 'สมาชิก Private' : 'สมาชิก Public';
  if (verified) {
    const panel = item(plans, 'div', '', 'panel');
    item(panel, 'b', names[level] + (statusText[lifecycle] ? ' · ' + statusText[lifecycle] : ''));
    item(panel, 'p', expiry ? 'ใช้งานได้ถึง ' + expiry : 'ยังไม่มีวันหมดอายุที่ยืนยันได้');
  }
  if (verified && world === 'public') {
    const social = item(plans, 'nav', '', 'panel');
    social.setAttribute('aria-label', 'MMD Social Club');
    item(social, 'p', 'ระหว่างที่รอใครบางคน…');
    for (const [name, href] of [['Facebook', 'https://www.facebook.com/mmdprive.bkk'], ['Telegram', 'https://t.me/per_mmd']]) {
      const link = item(social, 'a', name + ' ↗', 'secondary-action');
      link.href = href;
      link.rel = 'noopener noreferrer';
      link.referrerPolicy = 'no-referrer';
      link.target = '_blank';
      link.addEventListener('click', () => window.dispatchEvent(new CustomEvent('mmd:social-click',
        { detail: { placement: 'status', content: name.toLowerCase() } })));
    }
  }
  if (verified && ['active', 'grace', 'expired'].includes(lifecycle)) action('ตรวจสิทธิ์ต่ออายุ', () => go('renew'));
  action('กลับหน้าหลัก', home, verified && ['active', 'grace', 'expired'].includes(lifecycle) ? 'secondary-action' : 'cta');
}
function recoverOnce() {
  // An expired or rejected LINE ID token gets one fresh LINE login per tab; never a loop.
  try { if (sessionStorage.getItem(recoveryKey)) return false; sessionStorage.setItem(recoveryKey, '1') } catch { return false }
  try { window.liff.logout() } catch {}
  window.liff.login({ redirectUri: lineReturnUrl() });
  return true;
}
function failed(e, world) {
  if (['START_NETWORK', 'LIFF_UNAVAILABLE'].includes(e?.message) || /^START_HTTP_5/.test(e?.message || '')) {
    unavailable('ตอนนี้ระบบยืนยันตัวตนยังไม่พร้อมครับ กรุณาลองใหม่อีกครั้ง', verify, world);
    if (MODE === 'signup') action('กลับไปเลือกแพ็กเกจ', restart(world), 'secondary-action');
    else action('กลับหน้าหลัก', home, 'secondary-action');
    return;
  }
  if (e?.message === 'START_HTTP_401' && recoverOnce()) return;
  page(6, 'กรุณายืนยัน LINE อีกครั้ง', world);
  action('ยืนยัน LINE อีกครั้ง', verify);
  if (MODE === 'signup') action('กลับไปเลือกแพ็กเกจ', restart(world), 'secondary-action');
  else action('กลับหน้าหลัก', home, 'secondary-action');
}
async function verify() {
  if (busy) return;
  busy = true;
  const world = MODE === 'signup' && isPrivate(code) ? 'private' : 'public';
  page(4, MODE === 'signup' ? 'กำลังยืนยันตัวตนผ่าน LINE…' : 'กำลังยืนยันตัวตนผ่าน LINE ก่อนแสดงสิทธิ์…', world);
  try {
    const token = await lineToken(world);
    if (!token) return;
    const data = await start(token);
    if (MODE === 'renew') await renewal();
    else if (MODE === 'status') await myStatus(data);
    else { busy = false; await confirmed(data, world) }
    try { sessionStorage.removeItem(recoveryKey) } catch {}
  } catch (e) { busy = false; failed(e, world) }
  finally { busy = false }
}
if (MODE !== 'signup') verify();
else {
  let saved; try { saved = sessionStorage.getItem(selectionKey) } catch {}
  if (['mmd_member', ...privateTiers].includes(saved)) { code = saved; verify() }
  else if (new URL(location.href).searchParams.has('code')) { page(1, 'เลือกแพ็กเกจอีกครั้งเพื่อยืนยันรายการ'); action('เลือกแพ็กเกจ', choose) }
  else choose();
}
});
