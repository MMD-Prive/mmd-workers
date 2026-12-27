// Owner approved 2026-12-17: joining through 31 Mar 2027 (Bangkok) gives 3 years,
// from 1 Apr 2027 gives 2. Terms already granted are never shortened.
export const BLACKCARD_TWO_YEAR_FROM = '2027-04-01T00:00:00+07:00';
export function blackcardDurationYears(at = new Date()) {
  return new Date(at).getTime() < Date.parse(BLACKCARD_TWO_YEAR_FROM) ? 3 : 2;
}

// Server-owned purchase terms. Payment never grants the protected entitlement.
export const BLACKCARD_POLICY = Object.freeze({
  package_code: 'black_card', amount_thb: 35000,
  get duration_years() { return blackcardDurationYears(); },
  official_verification_required: true, entitlement_granted: false,
});
export const BLACKCARD_MEMBER_PATH = '/my-mmd/payments/blackcard';
export const BLACKCARD_API_ROOT = '/member/api/liff/blackcard';
export const BLACKCARD_INTERNAL_PATH = '/v1/internal/blackcard/member';
// Owner-supplied PayPal checkout CTA. This is display-only; payment truth still
// comes from the verified payment/evidence flow and never from this URL.
export const BLACKCARD_PAYPAL_URL = 'https://www.paypal.com/ncp/payment/M697T7AW2QZZJ';
