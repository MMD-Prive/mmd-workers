// Money policy is an explicit owner decision. Profile visibility, disclosure,
// job category and membership tier are not substitutes for that decision.
export const MODEL_WORK_LANES = Object.freeze(["public_model", "private_model", "needs_review"]);

export function validateModelWorkLane(value) {
  if (value === undefined || value === null || value === "") return undefined;
  if (typeof value !== "string" || !MODEL_WORK_LANES.includes(value)) {
    throw Object.assign(new Error("model_work_lane_invalid"), { code: "model_work_lane_invalid", status: 400 });
  }
  return value;
}

// A payment-link retry/reissue may fill an unassigned lane, but cannot silently
// replace an already locked Public/Private policy or downgrade it to review.
export function modelWorkLaneForWrite(requested, existing) {
  const next = validateModelWorkLane(requested);
  if (existing === undefined || existing === null || existing === "" || existing === "needs_review") return next;
  if (next === undefined) return undefined;
  if (!["public_model", "private_model"].includes(existing) || existing !== next) {
    throw Object.assign(new Error("model_work_lane_conflict"), { code: "model_work_lane_conflict", status: 409 });
  }
  return next;
}
