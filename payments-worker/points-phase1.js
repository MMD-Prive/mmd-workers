const AIRTABLE_API = "https://api.airtable.com/v0";
const RATE_THB = 100;
const POINTS_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const ELIGIBLE_STAGES = new Set(["deposit", "final", "full", "membership"]);
const RETRY_PREFIX = "pending_points:";
const REVIEW_PREFIX = "review_points:";
const RETRY_LIMIT = 12;
const RETRY_INTERVAL_MS = 5 * 60 * 1000;

export function computePhase1Points(priorRemainderThb, eligibleAmountThb) {
  const prior = normalizeWholeThb(priorRemainderThb);
  const eligible = normalizeWholeThb(eligibleAmountThb);
  const pool = prior + eligible;
  return {
    prior_remainder_thb: prior,
    eligible_amount_thb: eligible,
    pool_thb: pool,
    points: Math.floor(pool / RATE_THB),
    remainder_after_thb: pool % RATE_THB,
    rate_thb_per_point: RATE_THB,
  };
}

export async function awardBasePointsPhase1(env, payload) {
  const stage = canonicalPointsStage(payload.stage);
  if (!ELIGIBLE_STAGES.has(stage)) {
    return { ok: true, skipped: true, reason: "stage_not_eligible" };
  }

  requireAirtable(env);
  const paymentRef = clean(payload.payment_ref);
  if (!paymentRef) return { ok: false, skipped: true, reason: "payment_ref_required" };

  const suppliedId = canonicalMemberId(payload);
  const email = clean(payload.member_email).toLowerCase();
  const memberId = suppliedId === null ? "" : email
    ? await resolveCanonicalMemberId(env, email, suppliedId)
    : suppliedId;
  if (!memberId) {
    return { ok: true, skipped: true, awarded: false, reason: "canonical_member_id_required" };
  }

  if (!env.POINTS_PHASE1_COORDINATOR) {
    throw new Error("points_phase1_coordinator_missing");
  }

  const id = env.POINTS_PHASE1_COORDINATOR.idFromName(`member:${memberId}`);
  const stub = env.POINTS_PHASE1_COORDINATOR.get(id);
  const response = await stub.fetch("https://points.internal/award", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      payment_ref: paymentRef,
      stage,
      session_id: clean(payload.session_id),
      amount_thb: payload.amount_thb,
      payment_amount_thb: payload.payment_amount_thb ?? payload.amount_thb,
      member_id: memberId,
      member_email: clean(payload.member_email).toLowerCase(),
    }),
  });
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw new Error(result?.error || `points_phase1_coordinator_${response.status}`);
  return result;
}

export class PointsPhase1Coordinator {
  constructor(state, env) {
    this.state = state;
    this.env = env;
    this.tail = Promise.resolve();
  }

  serial(task) {
    const result = this.tail.then(task, task);
    this.tail = result.catch(() => {});
    return result;
  }

  async fetch(request) {
    if (request.method !== "POST") return json({ ok: false, error: "method_not_allowed" }, 405);
    const body = await request.json().catch(() => ({}));
    return this.serial(async () => {
      const retryEnabled = this.env.POINTS_RETRY_ENABLED === "true";
      try {
        if (!retryEnabled) return json(await writeSerializedLedgerEvent(this.env, body), 200);
        const event = normalizeRetryEvent(body);
        const key = RETRY_PREFIX + event.payment_ref;
        const storage = this.state.storage;
        const prior = await storage.get(key) || await storage.get(REVIEW_PREFIX + event.payment_ref);
        if (prior && !sameRetryEvent(prior.event, event)) throw new Error("points_retry_event_conflict");
        if (prior?.status === "review") return json({ok:true, awarded:false, pending_review:true, reason:prior.reason},200);
        // Persist first; an interrupted request must not silently lose an award.
        await storage.put(key, prior || {event, attempts:0, status:"pending"});
        await schedulePointsAlarm(storage);
        try {
          if (prior) await verifyRetryPayment(this.env, event);
          const result = await writeSerializedLedgerEvent(this.env, event);
          if (!result.record_id) throw new Error("points_ledger_write_unconfirmed");
          await storage.delete(key);
          return json(result, 200);
        } catch {
          return json({ok:true, awarded:false, pending_retry:true, reason:"points_ledger_pending"}, 200);
        }
      } catch (error) {
        return json({ ok: false, error: String(error?.message || error || "points_phase1_failed") }, 500);
      }
    });
  }

  async alarm() {
    if (this.env.POINTS_RETRY_ENABLED !== "true") return;
    return this.serial(async () => {
      const storage = this.state.storage;
      // Keep a future alarm before external I/O: eviction/timeout cannot lose the queue.
      await storage.setAlarm(Date.now() + RETRY_INTERVAL_MS);
      const rows = await storage.list({prefix:RETRY_PREFIX, limit:6});
      let processed = 0, remaining = false;
      for (const [key, row] of rows) {
        if (row.status !== "pending") continue;
        if (processed++ >= 5) { remaining = true; continue; }
        try {
          await verifyRetryPayment(this.env, row.event);
          const r = await writeSerializedLedgerEvent(this.env, row.event);
          if (!r.record_id) throw new Error("points_ledger_write_unconfirmed");
          await storage.delete(key);
        } catch {
          const attempts = row.attempts + 1;
          const status = attempts >= RETRY_LIMIT ? "review" : "pending";
          const updated = {...row, attempts, status, reason:status==="review"?"points_retry_requires_review":"points_retry_pending"};
          if (status === "review") {
            await storage.put(REVIEW_PREFIX + row.event.payment_ref, updated);
            await storage.delete(key);
            console.warn(JSON.stringify({event:"points_retry_requires_review", attempts}));
          } else { await storage.put(key, updated); remaining = true; }
        }
      }
      if (!remaining) await storage.deleteAlarm();
    });
  }
}

function canonicalPointsStage(value) {
  const stage = clean(value).toLowerCase();
  return stage === "balance" ? "final" : stage;
}

function normalizeRetryEvent(payload = {}) {
  const member_id = canonicalMemberId(payload);
  const payment_ref = clean(payload.payment_ref), stage = canonicalPointsStage(payload.stage);
  const amount_thb = Number(payload.amount_thb), payment_amount_thb = Number(payload.payment_amount_thb ?? payload.amount_thb);
  if (!member_id || !payment_ref || !ELIGIBLE_STAGES.has(stage) ||
      !Number.isFinite(amount_thb) || amount_thb < 0 ||
      !Number.isFinite(payment_amount_thb) || payment_amount_thb < amount_thb || payment_amount_thb <= 0)
    throw new Error("points_retry_invalid_event");
  return {member_id, payment_ref, stage, amount_thb, payment_amount_thb,
    session_id:clean(payload.session_id), member_email:clean(payload.member_email).toLowerCase()};
}

function sameRetryEvent(a,b) {
  return a.payment_ref===b.payment_ref && a.member_id===b.member_id && a.stage===b.stage &&
    a.session_id===b.session_id && a.amount_thb===b.amount_thb && a.payment_amount_thb===b.payment_amount_thb &&
    a.member_email===b.member_email;
}

async function schedulePointsAlarm(storage) {
  const existing = await storage.getAlarm();
  if (existing == null || existing > Date.now() + RETRY_INTERVAL_MS) {
    await storage.setAlarm(Date.now() + RETRY_INTERVAL_MS);
  }
}

// Replay only the post-verification intent captured by the original authority.
// Exact payment and wallet readbacks prevent retry against a refunded, changed,
// ambiguous or unrelated record. Never infer eligible service amount from gross.
async function verifyRetryPayment(env, event) {
  const table = clean(env.AIRTABLE_TABLE_PAYMENTS || "tblWGGJJOx5eBvBZJ");
  const q = new URLSearchParams({maxRecords:"2",pageSize:"2",filterByFormula:`{Payment Reference}=${formulaText(event.payment_ref)}`});
  const out = await airtable(env,`${encodeURIComponent(table)}?${q}`,{method:"GET"});
  if (!Array.isArray(out.records) || out.records.length !== 1 || out.offset) throw new Error("points_retry_payment_ambiguous");
  const f = out.records[0].fields || {};
  const choice = v=>clean(typeof v==="object" ? v?.name : v).toLowerCase();
  const actual = Number(f.Amount ?? f.amount_thb);
  const liveStage = canonicalPointsStage(f.payment_stage || f.payment_type || f["Payment Stage"]);
  if (choice(f["Payment Status"]) !== "paid" || choice(f["Verification Status"]) !== "verified" ||
      !Number.isFinite(actual) || Math.abs(actual-event.payment_amount_thb)>0.009 ||
      liveStage !== event.stage || clean(f.session_id)!==event.session_id ||
      /refund|revers|cancel|disput/.test(choice(f.refund_status || f["Refund Status"])))
    throw new Error("points_retry_payment_changed");
  const memberTable = clean(env.AIRTABLE_TABLE_MEMBERS || env.AIRTABLE_TABLE_MEMBERS_ID || "Members");
  const mq = new URLSearchParams({maxRecords:"2",pageSize:"2",filterByFormula:`{member_id}=${formulaText(event.member_id)}`});
  const m = await airtable(env,`${encodeURIComponent(memberTable)}?${mq}`,{method:"GET"});
  if (!Array.isArray(m.records) || m.records.length!==1 || m.offset ||
      canonicalMemberId(m.records[0].fields || {})!==event.member_id) throw new Error("points_retry_wallet_ambiguous");
  const linked = Array.isArray(f.Member) ? f.Member.map(v=>clean(typeof v==="object"?v.id:v)) : [];
  const payEmail = clean(f["Member Email"] || f.member_email).toLowerCase();
  const emails = [m.records[0].fields?.email,m.records[0].fields?.["Contact Email"],m.records[0].fields?.member_email].map(v=>clean(v).toLowerCase()).filter(Boolean);
  if ((linked.length && (linked.length!==1 || linked[0]!==m.records[0].id)) ||
      (payEmail && !emails.includes(payEmail)) ||
      (!linked.length && (!payEmail || !emails.includes(payEmail))) ||
      (event.member_email && !emails.includes(event.member_email)))
    throw new Error("points_retry_wallet_conflict");
}

async function writeSerializedLedgerEvent(env, payload) {
  requireAirtable(env);
  const paymentRef = clean(payload.payment_ref);
  const memberId = canonicalMemberId(payload);
  if (!paymentRef) throw new Error("payment_ref_required");
  if (!memberId) throw new Error("canonical_member_id_required");

  const ledgerTable = clean(env.AIRTABLE_TABLE_POINTS_LEDGER || "tbl5dfnwjUFMLbnWL");
  const duplicate = await findUniquePaymentEntry(env, ledgerTable, paymentRef);
  if (duplicate?.id) {
    if (canonicalMemberId(duplicate.fields || {}) !== memberId) throw new Error("canonical_member_id_required");
    const f=duplicate.fields || {};
    if (f.eligible_amount_thb != null && Number(f.eligible_amount_thb)!==normalizeWholeThb(payload.amount_thb)) throw new Error("points_replay_amount_conflict");
    if (clean(f.session_id)!==clean(payload.session_id)) throw new Error("points_replay_session_conflict");
    return {
      ok: true,
      duplicate: true,
      awarded: false,
      record_id: duplicate.id,
      member_id: clean(duplicate.fields?.member_id || memberId),
      points: Number(duplicate.fields?.points || 0),
      remainder_after_thb: Number(duplicate.fields?.remainder_after_thb || 0),
    };
  }

  const latest = await findLatestBaseEntry(env, ledgerTable, memberId);
  const priorRemainder = Number(latest?.fields?.remainder_after_thb || 0);
  const computed = computePhase1Points(priorRemainder, payload.amount_thb);
  const postedAt = new Date().toISOString();
  const expiresAt = new Date(Date.parse(postedAt) + POINTS_TTL_MS).toISOString();

  const record = await createRecord(env, ledgerTable, {
    member_id: memberId,
    member_email: clean(payload.member_email).toLowerCase(),
    payment_ref: paymentRef,
    session_id: clean(payload.session_id),
    amount_thb: computed.eligible_amount_thb,
    eligible_amount_thb: computed.eligible_amount_thb,
    prior_remainder_thb: computed.prior_remainder_thb,
    pool_thb: computed.pool_thb,
    points: computed.points,
    remainder_after_thb: computed.remainder_after_thb,
    points_bucket: "base_phase1",
    rate_policy: "phase1_100_thb_1_pt_remainder",
    source: "system",
    note: "Base Points. Writer: payments-worker. Each awarded lot expires 365 days after posted_at; redemption consumes the nearest expiry first.",
    idempotency_key: `base_phase1:${paymentRef}`,
    posted_at: postedAt,
    expires_at: expiresAt,
    transaction_status: "posted",
  });

  return {
    ok: true,
    awarded: computed.points > 0,
    record_id: record?.id || null,
    member_id: memberId,
    ...computed,
    expires_at: expiresAt,
  };
}

// Canonical IDs are opaque strings. Do not coerce linked-record arrays,
// objects, numbers or conflicting aliases into an identity.
function canonicalMemberId(fields = {}) {
  const values = [];
  for (const key of ["member_id", "Member ID"]) {
    const value = fields[key];
    if (value == null || value === "") continue;
    if (typeof value !== "string") return null;
    const id = value.trim();
    if (id) values.push(id);
  }
  const ids = [...new Set(values)];
  return ids.length > 1 ? null : ids[0] || "";
}

async function resolveCanonicalMemberId(env, emailRaw, suppliedId = "") {
  const email = clean(emailRaw).toLowerCase();
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return "";
  const table = clean(env.AIRTABLE_TABLE_MEMBERS || env.AIRTABLE_TABLE_MEMBERS_ID || "Members");
  const formulas = [
    `LOWER({email})=${formulaText(email)}`,
    `LOWER({Contact Email})=${formulaText(email)}`,
    `LOWER({member_email})=${formulaText(email)}`,
  ];
  const matches = new Map();
  for (const formula of formulas) {
    try {
      const qs = new URLSearchParams({ maxRecords: "2", pageSize: "2", filterByFormula: formula });
      const data = await airtable(env, `${encodeURIComponent(table)}?${qs.toString()}`, { method: "GET" });
      if (!Array.isArray(data?.records) || data.offset || data.records.length > 1) return "";
      for (const row of data.records) {
        const id = canonicalMemberId(row?.fields || {});
        if (!row?.id || !id || (suppliedId && suppliedId !== id)) return "";
        if (matches.has(row.id) && matches.get(row.id) !== id) return "";
        matches.set(row.id, id);
      }
    } catch (error) {
      // Older schemas may omit an email alias. Only that precise schema
      // rejection is skippable; authorization/network/read errors fail closed.
      if (!/^airtable_422:/.test(String(error?.message)) || !/Unknown field names?|UNKNOWN_FIELD_NAME/i.test(String(error?.message))) return "";
    }
  }
  return matches.size === 1 ? [...matches.values()][0] : "";
}

async function findLatestBaseEntry(env, table, memberId) {
  const qs = new URLSearchParams({
    maxRecords: "1",
    pageSize: "1",
    filterByFormula: `AND({member_id}=${formulaText(memberId)},{points_bucket}=${formulaText("base_phase1")})`,
  });
  qs.set("sort[0][field]", "posted_at");
  qs.set("sort[0][direction]", "desc");
  const data = await airtable(env, `${encodeURIComponent(table)}?${qs.toString()}`, { method: "GET" });
  return data?.records?.[0] || null;
}

async function findUniquePaymentEntry(env, table, paymentRef) {
  const qs = new URLSearchParams({ maxRecords: "2", pageSize: "2", filterByFormula: `{payment_ref}=${formulaText(paymentRef)}` });
  const data = await airtable(env, `${encodeURIComponent(table)}?${qs.toString()}`, { method: "GET" });
  if (!Array.isArray(data?.records) || data.offset || data.records.length>1) throw new Error("points_replay_ledger_ambiguous");
  return data.records[0] || null;
}

async function createRecord(env, table, fields) {
  const data = await airtable(env, encodeURIComponent(table), {
    method: "POST",
    body: JSON.stringify({ records: [{ fields: compact(fields) }] }),
  });
  return data?.records?.[0] || null;
}

async function airtable(env, path, init) {
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(clean(env.AIRTABLE_BASE_ID))}/${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${clean(env.AIRTABLE_API_KEY)}`,
      "content-type": "application/json",
      ...(init?.headers || {}),
    },
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(`airtable_${response.status}:${JSON.stringify(data)}`);
  return data;
}

function requireAirtable(env) {
  if (!clean(env.AIRTABLE_API_KEY) || !clean(env.AIRTABLE_BASE_ID)) throw new Error("airtable_config_missing");
}
function normalizeWholeThb(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.floor(n);
}
function formulaText(value) {
  return `"${clean(value).replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}
function clean(value) { return String(value ?? "").trim(); }
function compact(obj) { return Object.fromEntries(Object.entries(obj).filter(([, value]) => value !== undefined && value !== "")); }
function json(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" } });
}
