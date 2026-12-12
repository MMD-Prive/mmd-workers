import { notificationDigest as hash } from "../../shared/payment-notification-outbox.mjs";

// Isolated QA has no Airtable, entitlement writer, ledger, or delivery capability.
// The caller supplies server settings only. Never accept a key/subject from the UI.
export const isQaRef = ref => typeof ref === "string" && /^pay_qaonly_[0-9a-f]{16}$/.test(ref);
const linked = (links, expected) => Array.isArray(links) && links.length === 1 &&
  typeof links[0] === "string" && /^rec[A-Za-z0-9]{14}$/.test(links[0]) && links[0] === expected;

export async function readMembershipQa(env, ref) {
  const map = env.PRIVATE_QA_CLIENT_BY_SUBJECT;
  const bucket = env.QA_STORAGE;
  if (!isQaRef(ref) || env.QA_ENABLED !== "true" || env.PRIVATE_HANDOFF_QA !== "true" ||
      (env.LINE_KENJI_MODEL_ENABLED !== undefined && env.LINE_KENJI_MODEL_ENABLED !== "false") ||
      !bucket?.get || bucket === env.LINE_SLIP_EVIDENCE ||
      !map || typeof map !== "object" || Array.isArray(map) || Object.keys(map).length !== 1) {
    return { error: "qa_source_unavailable" };
  }
  const [[uid, client]] = Object.entries(map);
  if (!/^U[a-f0-9]{32}$/.test(uid) || typeof client !== "string" || !/^[A-Za-z0-9_-]{1,100}$/.test(client)) {
    return { error: "qa_identity_unverified" };
  }
  const account = await hash("kenji-cta/checkout/v2:" + await hash(uid));
  const link = await hash(JSON.stringify(["kenji-oa-qa/v1", uid, client]));
  const key = "qa/membership-oa-review/v1/" + account + "/" + ref + ".json";
  const object = await bucket.get(key);
  if (!object) return { error: "qa_fixture_missing" };
  const invalid = { error: "qa_fixture_invalid" };
  if (object.key !== key || !Number.isSafeInteger(object.size) || object.size < 1 || object.size > 8192 ||
      object.range !== undefined) return invalid;
  const raw = await object.text();
  if (new TextEncoder().encode(raw).length !== object.size) return invalid;
  let data;
  try { data = JSON.parse(raw); } catch { return invalid; }
  if (data?.schema !== "mmd.kenji.qa.membership-oa-review.v1" ||
      data.environment !== "isolated-qa" || data.synthetic !== true || data.scope !== "membership_review_only" ||
      data.accountKey !== account || data.qa_link_sha256 !== link || data.payment_ref !== ref ||
      data.model_enabled !== false || data.send_enabled !== false || data.apply_entitlement !== false ||
      data.settle_payment !== false || data.manual_history_verified !== false || data.tags_verified !== false) return invalid;

  const p = data.payment?.fields, e = data.entitlement?.fields;
  if (!p || !e || p.payment_ref !== ref || p["Payment Reference"] !== ref || p["Package Code"] !== "premium" ||
      p["Payment Status"] !== "Paid" || p["Verification Status"] !== "Verified" ||
      e.payment_ref !== ref || e.entitlement_id !== "qa-only-" + ref || e.source_ref !== "payment:" + ref ||
      e.package_code !== "premium" || e.capability !== "private_premium" || e.access_status !== "active" ||
      e.member_status !== "active" || e.member_lifecycle_status !== "active" || e.benefit_reversed_at != null ||
      "line_user_id" in e || "line_user_id" in p || !linked(p.Client, e.client?.[0]) || !linked(e.client, p.Client[0]) ||
      !linked(p.Member, e.member?.[0]) || !linked(e.member, p.Member[0]) || e.member[0] === e.client[0]) return invalid;
  const dates = [e.start_at, e.updated_at, e.expire_at];
  const now = Date.now();
  if (!dates.every(d => typeof d === "string" && Number.isFinite(Date.parse(d)) &&
      new Date(d).toISOString() === d) || Date.parse(e.start_at) > Date.parse(e.updated_at) ||
      Date.parse(e.updated_at) > now || Date.parse(e.expire_at) <= now) return invalid;

  // Internal scope only. The Console must not serialize the target.
  return { target: { oa: "@mmdprive", line_user_id: uid, client: e.client[0], member: e.member[0],
    payment_ref: ref, qa_link_sha256: link } };
}
