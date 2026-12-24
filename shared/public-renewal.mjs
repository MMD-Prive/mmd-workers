// Public renewal prices (owner, 23 Dec 2026). The special price needs this much verified
// service spend in the last 365 days; otherwise the regular renewal price applies.
// Public has no CARE BACK bonus, and signup prices are never used for a renewal.
export const PUBLIC_RENEWALS = Object.freeze({
  mmd_member: Object.freeze({ label: "MMD Member", regular_thb: 590, special_thb: 490, min_spend_thb: 5000, years: 1 }),
  elite: Object.freeze({ label: "Elite", regular_thb: 4490, special_thb: 3990, min_spend_thb: 20000, years: 2 }),
  red_card: Object.freeze({ label: "Red Card", regular_thb: 10499, special_thb: 9499, min_spend_thb: 50000, years: 1, days: 365 }),
});
// True for the two prices above and for every price the owner has set for either of them since.
export const isPublicRenewalPrice = (code, amount, prices = []) => Object.hasOwn(PUBLIC_RENEWALS, code)
  && ([PUBLIC_RENEWALS[code].regular_thb, PUBLIC_RENEWALS[code].special_thb].includes(amount)
    || prices.some(row => row.package_code === code && ["renewal", "renewal_special"].includes(row.audience) && row.amount_thb === amount));

// Server-made payment session ids of the LINE renewal card, Private and Public.
export const LIFF_RENEWAL_SESSION = /^liffrenew_(standard|premium|mmd_member|elite|red_card)_[a-f0-9]{24}$/;
export function publicRenewalPackage(sessionId) {
  const code = LIFF_RENEWAL_SESSION.exec(String(sessionId || "").trim())?.[1] || "";
  return Object.hasOwn(PUBLIC_RENEWALS, code) ? code : "";
}
