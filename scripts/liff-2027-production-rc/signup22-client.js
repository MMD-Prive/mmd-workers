// LIFF 2027 · 22 Scenes signup client (Production RC, presentation only).
// page()/item()/action() keep the v316 Owner-accepted presentation. The data
// layer is Production: LIFF login + POST /member/api/liff/start for identity and
// GET /member/api/liff/public-membership/catalog for the public price.
// Payment is OFF: no package selection write, no payment intent, no checkout.
document.addEventListener("DOMContentLoaded", () => {
const CONFIG = window.__SIGNUP22__ || {};
const SCENES = CONFIG.scenes || [], HEROES = CONFIG.heroes || {}, ASSETS = CONFIG.assets || {};
const main = document.querySelector('main');
const status = document.querySelector('#signup-status'), plans = document.querySelector('#signup-plans');
const selectionKey = 'mmd-signup22-selection', recoveryKey = 'mmd-signup22-recovery';
const names = { mmd_member: 'MMD Member', standard: 'Standard', premium: 'Premium' };
const privateTiers = ['standard', 'premium'];
let busy = false, catalog = null, code = 'mmd_member', liffReady = null;
const asset = name => ASSETS[name] || '';
const isPrivate = tier => privateTiers.includes(tier);
function item(parent, tag, text = '', cls = '') { const n = document.createElement(tag); n.textContent = text; n.className = cls; parent.append(n); return n }
function action(text, fn, cls = 'cta') { const b = item(plans, 'button', text, cls); b.type = 'button'; b.onclick = () => { if (!busy) fn() }; return b }
function page(i, message, world = 'public') {
  const pub = world === 'public';
  const [a, b, label, title, heading] = SCENES[i - 1], art = document.querySelector('#art');
  main.dataset.step = i; main.dataset.world = world; main.classList.toggle('private', !pub);
  document.title = (pub ? 'MY MMD' : 'SĪGIL') + ' · Membership';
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
  const h = item(hero, 'div', '', 'hero-title'); item(h, 'small', label); item(h, 'h3', i === 1 && !pub ? 'MY SĪGIL' : title);
  document.querySelector('#heading').textContent = heading; status.textContent = message; main.scrollTop = 0;
}
const termText = days => days === 365 ? '1 ปี' : days === 730 ? '2 ปี' : days + ' วัน';
const priceText = p => '฿' + p.amount_thb.toLocaleString('en-US');
function remember(tier) {
  try { sessionStorage.setItem(selectionKey, tier); return true }
  catch { status.textContent = 'กรุณาเปิดใช้งานพื้นที่จัดเก็บของเบราว์เซอร์ครับ'; return false }
}
async function readCatalog() {
  if (catalog) return catalog;
  const r = await fetch(CONFIG.catalogEndpoint, { method: 'GET', credentials: 'same-origin', headers: { accept: 'application/json' }, cache: 'no-store' });
  const payload = await r.json().catch(() => null);
  if (!r.ok || payload?.ok !== true || !Array.isArray(payload.packages)) throw Error('CATALOG');
  const rows = payload.packages.filter(p => p?.package_code === 'mmd_member' && Number.isInteger(p.amount_thb) && p.amount_thb > 0 && Number.isInteger(p.duration_days) && p.duration_days > 0);
  if (rows.length !== 1) throw Error('CATALOG');
  return catalog = rows[0];
}
function unavailable(message, retry, world = 'public') {
  page(22, message, world);
  action('ลองอีกครั้ง', retry);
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
  item(row, 'strong', priceText(p)); item(row, 'span', '', 'selection');
  action('ยืนยัน LINE ก่อนสมัคร', () => { if (remember('mmd_member')) verify() });
  action('SĪGIL Private Membership', choosePrivate, 'secondary-action');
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
  item(plans, 'p', 'ยังไม่แสดงราคาในหน้านี้ · ยืนยันราคาก่อนชำระเงินทุกครั้ง', 'note');
  action('ยืนยัน LINE ก่อนสมัคร', () => { if (remember(code)) verify() });
  action('กลับไปเลือกแพ็กเกจ', choose, 'secondary-action');
}
function lineReturnUrl() { const back = new URL(location.href); back.protocol = 'https:'; back.host = 'mmdbkk.com'; return back.href }
function initLiff() {
  if (!CONFIG.liffId || !window.liff) return Promise.reject(Error('LIFF_UNAVAILABLE'));
  return liffReady ||= window.liff.init({ liffId: CONFIG.liffId }).catch(e => { liffReady = null; throw Error('LIFF_UNAVAILABLE') });
}
function outsideLine(world) {
  page(6, 'เปิดใน LINE เพื่อยืนยันตัวตนก่อนสมัครครับ', world);
  if (CONFIG.liffId) action('เปิดใน LINE', () => location.assign('https://miniapp.line.me/' + CONFIG.liffId + '/?intent=signup&view=' + encodeURIComponent(CONFIG.entryView || 'signup22')));
  action('กลับไปเลือกแพ็กเกจ', world === 'private' ? choosePrivate : choose, 'secondary-action');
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
    r = await fetch(CONFIG.startEndpoint, { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify({ id_token: token, liff_intent: 'signup' }), signal: ctl.signal });
  } catch { throw Error('START_NETWORK') } finally { clearTimeout(timer) }
  const payload = await r.json().catch(() => null);
  if (!r.ok || payload?.ok !== true) throw Error('START_HTTP_' + r.status);
  return payload.data || {};
}
function summary(world) {
  const panel = item(plans, 'div', '', 'panel');
  if (world === 'public' && catalog) { item(panel, 'b', names.mmd_member + ' · ' + termText(catalog.duration_days)); item(panel, 'p'); item(panel, 'strong', priceText(catalog)); return }
  item(panel, 'b', names[code] + ' · ' + (code === 'premium' ? 2 : 1) + ' ปี');
  item(panel, 'p', world === 'public' ? 'ยังแสดงราคาไม่ได้ในตอนนี้' : 'SĪGIL Private Membership');
}
async function confirmed(data, world) {
  try { sessionStorage.removeItem(selectionKey); sessionStorage.removeItem(recoveryKey) } catch {}
  if (data.member_resolved === true) {
    page(5, 'บัญชี LINE นี้มีสถานะสมาชิกอยู่แล้วครับ', world);
    action('ดูสถานะสมาชิก', () => location.assign(CONFIG.statusUrl));
    action('กลับหน้าหลัก', () => location.assign(CONFIG.homeUrl), 'secondary-action');
    return;
  }
  if (world === 'public') { try { await readCatalog() } catch {} }
  page(5, 'ยืนยันบัญชี LINE แล้วครับ', world);
  summary(world);
  item(plans, 'p', 'ระบบชำระเงินในหน้านี้ยังปิดอยู่ · ยังไม่มีการสร้างรายการชำระเงิน', 'note');
  action('กลับหน้าหลัก', () => location.assign(CONFIG.homeUrl));
  action('กลับไปเลือกแพ็กเกจ', world === 'private' ? choosePrivate : choose, 'secondary-action');
}
function recoverOnce() {
  // An expired or rejected LINE ID token gets one fresh LINE login per tab; never a loop.
  try { if (sessionStorage.getItem(recoveryKey)) return false; sessionStorage.setItem(recoveryKey, '1') } catch { return false }
  try { window.liff.logout() } catch {}
  window.liff.login({ redirectUri: lineReturnUrl() });
  return true;
}
function failed(e, world) {
  const retry = world === 'private' ? choosePrivate : choose;
  if (['START_NETWORK', 'LIFF_UNAVAILABLE'].includes(e?.message) || /^START_HTTP_5/.test(e?.message || '')) {
    unavailable('ตอนนี้ระบบยืนยันตัวตนยังไม่พร้อมครับ กรุณาลองใหม่อีกครั้ง', verify, world);
    action('กลับไปเลือกแพ็กเกจ', retry, 'secondary-action');
    return;
  }
  if (e?.message === 'START_HTTP_401' && recoverOnce()) return;
  page(6, 'กรุณายืนยัน LINE อีกครั้ง', world);
  action('ยืนยัน LINE อีกครั้ง', verify);
  action('กลับไปเลือกแพ็กเกจ', retry, 'secondary-action');
}
async function verify() {
  if (busy) return;
  busy = true;
  const world = isPrivate(code) ? 'private' : 'public';
  page(4, 'กำลังยืนยันตัวตนผ่าน LINE…', world);
  try {
    const token = await lineToken(world);
    if (!token) return;
    const data = await start(token);
    busy = false;
    await confirmed(data, world);
  } catch (e) { busy = false; failed(e, world) }
  finally { busy = false }
}
let saved; try { saved = sessionStorage.getItem(selectionKey) } catch {}
if (['mmd_member', ...privateTiers].includes(saved)) { code = saved; verify() }
else if (new URL(location.href).searchParams.has('code')) { page(1, 'เลือกแพ็กเกจอีกครั้งเพื่อยืนยันรายการ'); action('เลือกแพ็กเกจ', choose) }
else choose();
});
