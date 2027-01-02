// Quotes describe agreed job amounts; they never prove collection or payout.
// Jobs priced before the owner's 31 Dec 2026 decision carry no split_policy and keep the old split.
export const MMS_SPLIT_LEGACY = "course_and_travel_70_v1";
export const MMS_SPLIT_CURRENT = "course_70_travel_100_v2";

/** New jobs: MMS takes 30% of the course only; the travel fee goes to the Therapist in full. */
export function mmsJobPricing(course, travel, splitPolicy = MMS_SPLIT_CURRENT) {
  if (![MMS_SPLIT_LEGACY, MMS_SPLIT_CURRENT].includes(splitPolicy)) throw new Error("MMS_JOB_SPLIT_POLICY_INVALID");
  const satang = (value) => {
    if (typeof value !== "number" && typeof value !== "string") throw new Error("MMS_JOB_AMOUNT_INVALID");
    const text = String(value).trim();
    if (!/^\d{1,7}(?:\.\d{1,2})?$/.test(text)) throw new Error("MMS_JOB_AMOUNT_INVALID");
    const [whole, decimal = ""] = text.split(".");
    const amount = Number(whole) * 100 + Number(decimal.padEnd(2, "0"));
    if (!Number.isSafeInteger(amount)) throw new Error("MMS_JOB_AMOUNT_INVALID");
    return amount;
  };
  const courseSatang = satang(course), travelSatang = satang(travel);
  if (courseSatang <= 0) throw new Error("MMS_JOB_AMOUNT_INVALID");
  const total = courseSatang + travelSatang;
  const mms = Math.round((splitPolicy === MMS_SPLIT_LEGACY ? total : courseSatang) * 30 / 100);
  return { course_amount_thb: courseSatang / 100, travel_amount_thb: travelSatang / 100, full_amount_thb: total / 100, mms_share_thb: mms / 100, therapist_share_thb: (total - mms) / 100, split_policy: splitPolicy, payment_verified: false, payout_verified: false };
}

/** Recompute a stored job with the split it was agreed under, so an old job never changes amount. */
export function storedMmsJobPricing(value) {
  return mmsJobPricing(value?.course_amount_thb, value?.travel_amount_thb, value?.split_policy ?? MMS_SPLIT_LEGACY);
}
