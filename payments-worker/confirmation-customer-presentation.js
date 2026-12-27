// Customer-safe presentation only. Never alters pricing, payments or entitlements.
const amount = v => v == null || v === '' ? null : Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null;
const equal = (a, b) => a != null && b != null && Math.abs(a - b) < 0.01;
export function confirmationWorkLane(fields, jobType, env = {}) {
  const lane = String(fields[env.AT_SESSIONS__MODEL_WORK_LANE || 'fldzYGziqLqTQaoaK'] || fields.model_work_lane || '').toLowerCase().trim();
  if (['private_model', 'public_model'].includes(lane)) return lane;
  const parts = String(jobType || '').toLowerCase().split(/[:+,|\s]+/);
  if (parts.includes('private') && !parts.includes('public')) return 'private_model';
  if (parts.includes('public') && !parts.includes('private')) return 'public_model';
  return null;
}
export function customerBillingBreakdown(pricing, totalValue, travelValue, service, jobType) {
  const total = amount(totalValue), full = amount(pricing?.full_price_thb), discount = amount(pricing?.discount_thb);
  const travel = amount(travelValue), net = full != null && discount != null ? full - discount : null;
  const included = travel > 0 && equal(net, total) && travel <= total;
  const added = travel > 0 && net != null && net >= 0 && equal(net + travel, total);
  const priceValid = net != null && net >= 0 && (equal(net, total) || added);
  const discountBasis = amount(pricing?.discount_basis_thb) ?? full;
  const expectedDiscount = pricing?.discount_rounding === 'floor_to_500_baht'
    ? Math.floor(discountBasis * amount(pricing?.discount_percent) / 100 / 500) * 500
    : Math.round(discountBasis * amount(pricing?.discount_percent)) / 100;
  const billing = {
    schema: 'customer_billing_breakdown_v1', total_thb: total,
    original_price_thb: priceValid ? full : null,
    discount_thb: priceValid ? discount : null,
    discount_mode: priceValid ? (pricing?.discount_mode || 'none') : null,
    discount_reason: priceValid ? String(pricing?.discount_reason || '').slice(0, 120) : null,
    discount_percent: priceValid && amount(pricing?.discount_percent) > 0 && amount(pricing?.discount_percent) <= 100
      && Math.abs(expectedDiscount - discount) <= 0.01 ? amount(pricing.discount_percent) : null,
    discount_kind: priceValid && ['coupon', 'discount', 'promotion', 'special_price'].includes(pricing?.discount_kind) ? pricing.discount_kind : null,
    travel_fee_thb: travel,
    travel_treatment: included ? 'included' : added ? 'added' : travel > 0 ? 'review_required' : 'none',
    breakdown_status: priceValid && !(travel > 0 && !included && !added) ? 'complete' : 'review_required',
    service_items: [],
  };
  const base = amount(service?.client_base_amount_thb);
  if (base == null || !Array.isArray(service?.addons)) return billing;
  const allowed = new Set(['mk', 'burn', 'kiss', 'live', 'group', 'gg', 'pk', 'other']);
  const addons = service.addons.map(a => ({ option: String(a.option || '').toLowerCase(), label: a.option === 'other' ? String(a.label || '').trim().slice(0, 40) : String(a.option || '').toUpperCase(), amount_thb: amount(a.client_amount_thb) }));
  if (addons.some(a => !allowed.has(a.option) || !a.label || a.amount_thb == null)) return billing;
  const expenses = service.customer_expenses ?? [];
  if (!Array.isArray(expenses) || expenses.length > 1 || expenses.some(e => e?.code !== 'equipment-souvenirs' || !(amount(e.amount_thb) > 0))) return billing;
  const expenseRows = expenses.map(e => ({label:'ค่าอุปกรณ์และของชำร่วย',amount_thb:amount(e.amount_thb)}));
  const gross = base + [...addons,...expenseRows].reduce((n, a) => n + a.amount_thb, 0);
  if (!priceValid || !(equal(gross, full) || (included && equal(gross + travel, full)))) return billing;
  const label = String(jobType || '').toUpperCase().split(/[:+,|\s]+/).find(x => ['PN', 'VIP'].includes(x)) || 'ค่าบริการ';
  billing.service_items = [{ label, amount_thb: base }, ...addons.map(({label, amount_thb}) => ({label, amount_thb})), ...expenseRows];
  return billing;
}
