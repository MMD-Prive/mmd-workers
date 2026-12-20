// Applies only to the reviewed v638 entry. Keep server pricing and verification authoritative.
export function composeCheckout22(source) {
  const prefix = 'var LIFF_SIGNUP22_CLIENT = ';
  const i = source.indexOf(prefix);
  if (i < 0 || i !== source.lastIndexOf(prefix)) throw Error('unexpected client count');
  const end = source.indexOf('\n', i);
  const original = source.slice(i + prefix.length, end).trim().replace(/;$/, '');
  let js = JSON.parse(original);
  const off = "item(plans, 'p', 'ระบบชำระเงินในหน้านี้ยังปิดอยู่ · ยังไม่มีการสร้างรายการชำระเงิน', 'note');";
  if (js.split(off).length !== 3 || !js.includes('function summary(world)')) throw Error('checkout baseline changed');
  const helpers = `
function checkout22(tier, amount, kind) {
  if (!Number.isSafeInteger(amount) || amount <= 0) return;
  const button = action('ไปชำระเงิน ' + baht(amount), submit);
  const message = item(plans, 'p', 'สิทธิ์จะอัปเดตหลังตรวจสอบการชำระเงินแล้ว', 'note');
  message.setAttribute('role', 'status');
  async function post(path, body) {
    const response = await fetch('/member/api/liff/' + path, {
      method: 'POST', credentials: 'same-origin', redirect: 'error', cache: 'no-store',
      headers: { 'content-type': 'application/json', accept: 'application/json' },
      body: JSON.stringify(body), signal: globalThis.AbortSignal?.timeout?.(30000)
    });
    const payload = await response.json();
    if (!response.ok || payload?.ok !== true) throw Error('unavailable');
    return payload;
  }
  async function submit() {
    if (busy || button.disabled || !button.isConnected) return;
    busy = button.disabled = true;
    message.textContent = 'กำลังเตรียมหน้าชำระเงิน…';
    try {
      let quote, target;
      if (kind === 'private') {
        const selected = await post('package', { requested_package_code: tier });
        if (selected.data?.next_screen_key !== 'payment_start' || selected.data.member_resolved !== false) throw Error('selection');
        const { data } = await post('payment-intent', { package_code: tier, payment_stage: 'membership' });
        quote = data.payment_summary;
        if (data.payment_binding_status !== 'canonical_pending' || quote.payment_status !== 'pending' ||
            quote.verification_status !== 'pending' || quote.payment_stage !== 'membership' ||
            !data.grants || Object.values(data.grants).some(Boolean)) throw Error('review');
        target = data.customer_payment_url;
      } else {
        const result = await post(kind === 'renew' ? 'renewal/purchase' : 'public-membership/purchase', { package_code: tier });
        if (result.official_verification_required !== true || result.entitlement_granted !== false ||
            result.evidence_only_until_verified !== true) throw Error('verification');
        quote = result.package;
        target = result.customer_payment_url;
      }
      if (quote.package_code !== tier || quote.amount_thb !== amount) throw Error('quote');
      const url = new URL(target);
      if (url.origin !== 'https://mmdbkk.com' || url.username || url.password || url.hash ||
          url.pathname !== (kind === 'private' ? '/sigil/pay' : '/pay/checkout') ||
          [...url.searchParams.keys()].length !== 1 || !url.searchParams.get('t')) throw Error('destination');
      window.location.assign(url.href);
    } catch {
      message.textContent = 'ยังเปิดหน้าชำระเงินไม่ได้ กรุณาตรวจสอบรายการใน LINE ก่อนทำซ้ำ';
      busy = false;
    }
  }
}
`;
  js = js.slice(js.indexOf('document.addEventListener("DOMContentLoaded"'))
    .replace('function summary(world)', helpers + 'function summary(world)')
    .replace(off, `if (data.member_resolved === false && !data.recovery_binding && data.next_screen_key !== 'account_recovery' && !data.recovery_action && !data.account_recovery) {
    if (world === 'public' && code === 'mmd_member' && catalog) checkout22(code, catalog.amount_thb, 'public');
    if (world === 'private' && isPrivate(code) && privatePrices?.[code]?.duration_days > 0) checkout22(code, privatePrices[code].amount_thb, 'private');
  }`)
    .replace(off, `if (isPrivate(tier) && offer.payment_available === true && offer.entitlement_granted === false &&
      offer.official_verification_required === true) checkout22(tier, offer.amount_thb, 'renew');`)
    .replace("action('กลับหน้าหลัก', home);\n  action('กลับไปเลือกแพ็กเกจ', restart(world)", "action('กลับหน้าหลัก', home, 'secondary-action');\n  action('กลับไปเลือกแพ็กเกจ', restart(world)")
    .replace("bonus ? 'secondary-action' : 'cta'", "'secondary-action'");
  if (!js.startsWith('document.addEventListener') || js.includes(off)) throw Error('bad composition');
  return source.slice(0, i) + prefix + JSON.stringify(js) + ';' + source.slice(end);
}
