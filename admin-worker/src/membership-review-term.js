// Before a membership payment is approved the reviewer sees the level and last day it gives, can
// correct the day, and confirms it. payments-worker calculates and enforces; this carries the answer.
const DAY = /^\d{4}-\d\d-\d\d$/;
const text = value => String(value ?? "").trim();
const error = (status, message) => Object.assign(new Error(message), { status });

// Nobody can approve a membership payment without either a confirmed day or saying that no rights are given.
export function reviewedTerm(body, approval) {
  if (approval?.payment_stage !== "membership") return {};
  const day = text(body?.membership_last_day), seen = text(body?.membership_package_code);
  if (seen && seen !== approval.package_code) throw error(409, "membership_term_changed");
  if (DAY.test(day)) return { membership_last_day: day };
  if (day) throw error(400, "membership_last_day_invalid");
  if (body?.membership_no_rights_checked === true) return { membership_no_rights_checked: true };
  throw error(409, "membership_last_day_confirmation_required");
}

export async function previewTerm(send, approval) {
  if (approval?.payment_stage !== "membership") return null;
  const response = await send({ ...approval, decision: "preview", membership_preview: true, preview_paid_at: approval.manual_paid_at || undefined, review_reason: "Membership term preview", review_actor: "preview" });
  const result = await response.json().catch(() => ({}));
  if (!response.ok || result?.ok !== true || !result.membership) throw error(response.status >= 400 && response.status < 600 ? response.status : 502, text(result?.error) || "membership_term_unavailable");
  return result.membership;
}
