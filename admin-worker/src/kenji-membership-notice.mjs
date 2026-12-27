import { isQaRef, readMembershipQa } from "./kenji-membership-qa.mjs";
import { resolveMemberEntitlements } from "../../auth-worker/src/member-entitlement-resolver.js";
import { notificationDigest as hash, prepareNotice, reserveNotice, readNoticeLedger, recordManualNotice } from "../../shared/payment-notification-outbox.mjs";
import { NOTICE_RPC, fingerprint, validRecipient } from "../../shared/owner-membership-line.mjs";
import { readMembershipOaEvidence, readOwnerMessageLink } from "./kenji-membership-oa-evidence.mjs";

export const MEMBERSHIP_SEND = "/v1/admin/kenji/control/messages/membership/send";
export const MEMBERSHIP_REVIEW = "/v1/admin/kenji/control/messages/membership/review";
const OA = "@mmdprive";
const table = "tblNImdF9PKAxhXGi";
const columns = ["payment_ref", "source_ref", "entitlement_id", "line_user_id", "member", "client", "member_status",
  "access_status", "member_lifecycle_status", "capability", "package_code", "start_at", "expire_at",
  "updated_at", "benefit_reversed_at"];
const response = (status, data) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
class Hold extends Error {}
const requireProof = (ok, reason) => { if (!ok) throw new Hold(reason); };
const singleLink = (links) => Array.isArray(links) && links.length === 1 && /^rec[a-zA-Z0-9]{14}$/.test(links[0]) && links[0];

async function resolveTarget(env, ref, list, controls) {
  // Only server-side readers, never chat room IDs, imported labels or operator-entered flags.
  const rows = await list(env, table, "payment_ref", ref, 2, columns);
  requireProof(rows.length === 1, "entitlement_missing_or_ambiguous");
  const f = rows[0].fields;
  const member = singleLink(f.member);
  const to = f.line_user_id;
  requireProof(member && validRecipient(to), "identity_unverified");
  const tier = { premium: "Premium", standard: "Standard" }[f.package_code];
  requireProof(typeof tier === "string" && f.capability === "private_" + f.package_code &&
    f.payment_ref === ref && f.source_ref === "payment:" + ref && f.entitlement_id && f.access_status === "active" &&
    f.member_status === "active" && !f.benefit_reversed_at &&
    (!f.member_lifecycle_status || ["active","expiring_soon"].includes(f.member_lifecycle_status)) &&
    Date.parse(f.start_at) <= Date.now() && Date.parse(f.expire_at) > Date.now() &&
    Date.parse(f.updated_at) <= Date.now(), "entitlement_invalid");

  const [history, clients, payments, switches] = await Promise.all([
    list(env, table, "line_user_id", to, 100, columns),
    list(env, "tblVv58TCbwh5j1fS", "line_user_id", to, 2, ["line_user_id"]),
    list(env, "tblWGGJJOx5eBvBZJ", "Payment Reference", ref, 2,
      ["Payment Reference", "Payment Status", "Verification Status", "Package Code", "Client", "Member"]),
    controls(),
  ]);
  // Reviewed write-through can omit the client link. Resolve by exact UID,
  // requiring independent confirmation from the canonical payment.
  const client = clients[0]?.id;
  const payment = payments[0]?.fields;
  requireProof(clients.length === 1 && /^rec[a-zA-Z0-9]{14}$/.test(client) && clients[0].fields.line_user_id === to &&
    (f.client === undefined || singleLink(f.client) === client) &&
    history.length > 0 && history.length < 100 && history.every(r => r.fields.line_user_id === to &&
      singleLink(r.fields.member) === member && (r.fields.client === undefined || singleLink(r.fields.client) === client)),
    "identity_mismatch");
  requireProof(payments.length === 1 && payment["Payment Reference"] === ref &&
    payment["Package Code"]?.toLowerCase() === f.package_code &&
    payment["Payment Status"]?.toLowerCase() === "paid" && payment["Verification Status"]?.toLowerCase() === "verified" &&
    (payment.Member || payment.Client) && (payment.Member === undefined || singleLink(payment.Member) === member) &&
    (payment.Client === undefined || singleLink(payment.Client) === client), "payment_not_verified");
  const latest = history.filter(r => r.id === rows[0].id);
  requireProof(latest.length === 1 && columns.every(k => JSON.stringify(f[k]) === JSON.stringify(latest[0].fields[k])),
    "entitlement_changed");
  const current = resolveMemberEntitlements(history);
  const active = current.entitlements.filter(e => ["active","expiring_soon"].includes(e.lifecycle) &&
    ["private_standard","private_premium"].includes(e.capability));
  requireProof(!current.member_blocked && active.length === 1 && active[0].entitlement_id === f.entitlement_id &&
    active[0].capability === f.capability && active[0].expire_at === new Date(f.expire_at).toISOString() &&
    current.capability_state.active.includes(f.capability), "entitlement_not_current");
  requireProof(switches === true, "paused_or_unknown");

  const id = await hash("membership-result:" + OA + ":" + ref);
  const target = { oa: OA, payment_ref: ref, member, client, line_user_id: to };
  return { id, target, f, tier, paymentId: payments[0].id };
}

async function snapshot(env, ref, list, controls) {
  const { id, target, f, tier } = await resolveTarget(env, ref, list, controls);
  const { line_user_id: to, member, client } = target;
  const recipientHash = await hash(JSON.stringify([OA, to, member, client]));
  const ledger = await readNoticeLedger(env.LINE_SLIP_EVIDENCE, id, recipientHash)
    .catch(() => ({ state: "unverified" }));
  // Diagnostic observations can only veto. Still require the complete live
  // reader, then the existing atomic first claim even after this precheck.
  const evidence = await reviewEvidence(env.MEMBERSHIP_OA_EVIDENCE, target, undefined, ledger);
  requireProof(!evidence.reason && evidence.provider, evidence.reason || "oa_identity_unverified");
  requireProof(!evidence.manual_ledger.hold, "prior_delivery_unresolved");

  const date = new Intl.DateTimeFormat("th-TH-u-ca-buddhist", {
    dateStyle: "long", timeZone: "Asia/Bangkok",
  }).format(new Date(f.expire_at));
  const text = "อัปเดตสมาชิก " + tier + " เรียบร้อยแล้วค่ะ วันหมดอายุ " + date +
    "\nพิมพ์ MY STATUS เพื่อตรวจสอบสถานะสมาชิกได้เลยค่ะ";
  const revision = await hash(JSON.stringify([member, client, evidence.provider, f.entitlement_id, f.updated_at,
    f.expire_at, f.start_at, f.package_code]));
  return { id, to, text, revision };
}

function requestGuard(request, actor) {
  if (actor.role !== "owner" || !actor.id || actor.id === "unknown") return response(403, { error: "owner_required" });
  if (request.method !== "POST" || request.headers.get("origin") !== new URL(request.url).origin ||
      !/^application\/json(?:;|$)/i.test(request.headers.get("content-type") || "") ||
      !request.headers.get("Idempotency-Key")?.trim()) return response(403, { error: "invalid_request" });
}

const validRef = ref => typeof ref === "string" && !ref.startsWith("pay_qaonly_") && /^pay_(?:[a-f0-9]{24}|[a-z0-9]{6,12}_[a-f0-9]{16})$/.test(ref);
const manualOutcomes = new Set(["MANUAL_SENT", "MANUAL_FAILED", "MANUAL_UNKNOWN"]);

// Manual history is independent of the Kenji transcript. An empty first-claim
// journal is not evidence of zero manual sends. QA never reads that journal.
function manualLedger(evidence, ledger) {
  const history = evidence.manual || "incomplete";
  const reason = ledger?.state === "owner_report" ? (ledger.result === "MANUAL_UNKNOWN" ? "unknown" : "prior_attempt")
    : ledger?.state === "outbox" ? "outbox_hold"
    : history !== "clear" ? history
    : !ledger ? "qa_only" : ledger.state !== "empty" ? "ledger_unverified" : null;
  return { history, hold: reason !== null, reason };
}

async function reviewEvidence(feed, target, options, ledger) {
  // Check the live source last, so an older Owner observation or a slow
  // index read cannot make a stale live result look fresh.
  const observed = await readOwnerMessageLink(feed, target).catch(() => ({ state: "unverified" }));
  const live = readMembershipOaEvidence(feed, target, options);
  // A review may still show partial evidence during an outage. In the
  // disconnected sender harness preserve the original transport failure.
  const evidence = options ? await live.catch(() => ({ error: "live_oa_evidence_unavailable" })) : await live;
  let link;
  if (observed) {
    const { provider, ...safe } = observed;
    link = evidence.provider && provider && provider !== evidence.provider ? { state: "unverified" } : safe;
  }
  const veto = link?.owner_tags?.exclusion ? "owner_exclusion_observed"
    : link && (link.state !== "matched" || !link.owner_tags?.complete) ? "owner_evidence_incomplete" : null;
  return {
    ...evidence, message_link: link, manual_ledger: manualLedger(evidence, ledger),
    reason: veto || evidence.error || null,
  };
}

// The QA source is separate: no production reader, Inbox, or journal fallback.
async function inspectQa(env, ref) {
  const locked = { mode: "isolated-qa", send_enabled: false, lock: "SEND_LOCKED" };
  const qa = await readMembershipQa(env, ref).catch(() => ({ error: "qa_source_unavailable" }));
  if (qa.error) return response(409, { ...locked, error: qa.error });
  const evidence = await reviewEvidence(env.QA_MEMBERSHIP_OA_EVIDENCE, qa.target, { liveOnly: true });
  return response(200, {
    ...locked, qa_fixture: "matched", identity: evidence.provider ? "verified" : "unverified",
    tags: evidence.tags || "unverified", history: evidence.history || "unverified",
    checks: evidence.checks, reason: evidence.reason,
    message_link: evidence.message_link, manual_ledger: evidence.manual_ledger,
  });
}

// Owner inspection is read-only. An observation can only add a permanent hold;
// it cannot fill missing live evidence, create a send preview or approve a notice.
export async function handleMembershipReview(request, env, actor, { list, controls, readContexts }) {
  const denied = requestGuard(request, actor);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const ref = body?.payment_ref;
  if (body?.action === "inspect_qa") {
    if (!isQaRef(ref) || Object.keys(body).length !== 2) return response(400, { error: "invalid_request" });
    return inspectQa(env, ref);
  }
  const liveOnly = body?.action === "inspect_oa";
  const record = body?.action === "record_manual";
  const fields = record ? ["payment_ref", "action", "review", "until", "outcome", "confirm"] : ["payment_ref", "action"];
  if (!validRef(ref) || (!record && !liveOnly && body.action !== "inspect") ||
      !Object.keys(body).every(k => fields.includes(k)) || (record &&
        (body.confirm !== true || !manualOutcomes.has(body.outcome) || !Number.isSafeInteger(body.until) ||
         typeof body.review !== "string" || !/^[a-f0-9]{64}$/.test(body.review)))) {
    return response(400, { error: "invalid_request" });
  }

  try {
    const { id, target, f, paymentId } = await resolveTarget(env, ref, list, controls);
    const bucket = env.LINE_SLIP_EVIDENCE;
    // The fallback is inspection only. Never supply it to a write or a sender.
    const inboxOnly = record ? undefined : { list: list.bind(null, env), paymentId, readContexts, liveOnly };
    const recipientHash = await hash(JSON.stringify([OA, target.line_user_id, target.member, target.client]));
    const ledger = await readNoticeLedger(bucket, id, recipientHash).catch(() => ({ state: "unverified" }));
    const evidence = record ? await readMembershipOaEvidence(env.MEMBERSHIP_OA_EVIDENCE, target)
      .catch(() => ({ error: "live_oa_evidence_unavailable" }))
      : await reviewEvidence(env.MEMBERSHIP_OA_EVIDENCE, target, inboxOnly, ledger);
    const verified = Boolean(evidence.provider);
    const data = {
      oa: OA, send_enabled: false, payment: "verified", entitlement: "current",
      identity: verified ? "verified" : "unverified",
      recipient: verified ? "…" + target.line_user_id.slice(-6) : null,
      tags: evidence.tags || "unverified", history: evidence.history || "unverified",
      reason: evidence.reason, ledger, lock: "SEND_LOCKED",
      message_link: evidence.message_link, manual_ledger: evidence.manual_ledger,
      inbox: evidence.inbox, checks: evidence.checks,
    };
    if (liveOnly) return response(200, data);
    if (!verified || ledger.state !== "empty" || !bucket?.put) {
      return record ? response(409, { error: "manual_review_required" }) : response(200, data);
    }
    const ownerHash = await hash(actor.id);
    const until = record ? body.until : Date.now() + 120000;
    const review = await hash(JSON.stringify(["manual-hold-v1", id, ownerHash, recipientHash, evidence.provider,
      f.entitlement_id, f.updated_at, f.expire_at, f.start_at, f.package_code, data.tags, data.history, until]));
    if (!record) return response(200, { ...data, review, until });
    requireProof(review === body.review && until > Date.now() && until <= Date.now() + 120000, "review_again");
    requireProof(await recordManualNotice(bucket, id, recipientHash, ownerHash, body.outcome), "already_reserved_or_attempted");
    return response(200, { result: "MANUAL_HOLD_RECORDED", send_enabled: false });
  } catch (err) {
    return err instanceof Hold ? response(409, { error: err.message }) : response(503, { error: "evidence_unavailable" });
  }
}

// Retained for isolated delivery regression tests. Not routed from the Console.
export async function handleMembershipNotice(request, env, actor, list, controls) {
  const denied = requestGuard(request, actor);
  if (denied) return denied;
  const body = await request.json().catch(() => null);
  const ref = body?.payment_ref;
  const preview = body?.action === "preview";
  const keys = preview ? ["payment_ref","action"] : ["payment_ref","action","nonce","approve"];
  if (!validRef(ref) ||
      !Object.keys(body).every(k => keys.includes(k)) ||
      (!preview && !(body.action === "send" && body.approve === true &&
        typeof body.nonce === "string" && /^[a-f0-9-]{36}$/.test(body.nonce)))) {
    return response(400, { error: "invalid_request" });
  }
  const bucket = env.LINE_SLIP_EVIDENCE;
  let reserved = false;
  try {
    requireProof(bucket?.get && bucket?.put && env.INTERNAL_TOKEN?.trim() &&
      env.MEMBER_DASHBOARD_CHAT_WORKER?.fetch, "delivery_not_connected");
    const notice = await snapshot(env, ref, list, controls);
    const payload = { ...notice, nonce: preview ? crypto.randomUUID() : body.nonce };
    const digest = await fingerprint(payload);
    const ownerHash = await hash(actor.id);
    const proof = await hash(ownerHash + digest);
    if (preview) {
      const until = Date.now() + 120000;
      requireProof(await prepareNotice(bucket, notice.id, proof, until), "already_reserved_or_attempted");
      return response(200, { oa: OA, recipient: "…" + notice.to.slice(-6), text: notice.text, nonce: payload.nonce, until });
    }
    requireProof(await reserveNotice(bucket, notice.id, proof, digest, ownerHash), "review_again_or_duplicate");
    reserved = true;
    const result = await env.MEMBER_DASHBOARD_CHAT_WORKER.fetch(new Request("https://member-dashboard-chat-worker.local" + NOTICE_RPC, {
      method: "POST", redirect: "manual", signal: AbortSignal.timeout(12000),
      headers: { "content-type": "application/json", "x-mmd-internal-call": "true",
        "x-mmd-service-binding": "admin-worker", authorization: "Bearer " + env.INTERNAL_TOKEN },
      body: JSON.stringify(payload),
    }));
    const receipt = result.ok ? await result.json() : null;
    if (receipt?.result === "LINE_API_ACCEPTED" && receipt.http_status === 200 ||
        receipt?.result === "LINE_API_REJECTED" && Number.isInteger(receipt.http_status) &&
        receipt.http_status >= 400 && receipt.http_status < 500) {
      return response(200, { result: receipt.result, http_status: receipt.http_status });
    }
    return response(502, { result: "DELIVERY_UNKNOWN",
      http_status: Number.isInteger(receipt?.http_status) ? receipt.http_status : null });
  } catch (err) {
    if (reserved) return response(502, { result: "DELIVERY_UNKNOWN" });
    return err instanceof Hold ? response(409, { error: err.message }) : response(503, { error: "evidence_unavailable" });
  }
}
