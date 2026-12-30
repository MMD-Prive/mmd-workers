import { PUBLIC_JSON_BODY_MAX_BYTES, readBoundedJsonObject } from "./bounded-json.js";

const SESSION_COOKIE = "__Host-mmd_liff_session";
const SESSION_TTL_SECONDS = 15 * 60;
const RECOVERY_PATHS = new Set([
  "/member/api/liff/recovery",
  "/member/api/liff/recovery/",
]);
const APPROVED_ORIGINS = new Set([
  "https://mmdbkk.com",
  "https://www.mmdbkk.com",
  "https://mmdprive.webflow.io",
  "https://mmdprive.com",
]);
const BODY_KEYS = new Set(["email", "member_id_candidate", "phone", "telegram_username", "nickname", "recovery_binding"]);
const BROWSER_IDENTITY_FIELDS = new Set([
  "line_user_id",
  "lineUserId",
  "line_id",
  "sub",
  "member_id",
  "member_ref",
  "mmd_member_id",
  "tier",
  "points",
  "status",
  "membership_status",
  "payment_status",
  "private_access",
  "entitlements",
  "source_channel",
  "liff_session_id",
]);

const TABLES = {
  members: "Members",
  clients: "Clients",
  preSession: "MMD — Pre-Session Client Index",
  accessEvidence: "Client Access Evidence",
  lineOfc: "LINE OFC Client Import Staging",
  mergeRequests: "MMD — Identity Merge Requests",
  memberEntitlements: "MMD — Member Entitlements",
};
const RIGHTS_SOURCE = "my_mmd_entitlement_resolver_v1";
const ACCESS_EVIDENCE_APPROVED_STATUS = "approved_evidence";

export function isMemberEmailRecoveryPath(url) {
  return RECOVERY_PATHS.has(normalizePath(url?.pathname || url || "/"));
}

// Only the verified LINE subject can resume a case. A matching email or a
// reviewed request never substitutes for a fresh canonical member lookup.
async function existingRecovery(env, subject) {
  const line = canonicalLineId(subject);
  if (!line || !env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw Error("recovery_lookup_unavailable");
  const table = tableName(env.AIRTABLE_TABLE_IDENTITY_MERGE_REQUESTS, TABLES.mergeRequests);
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}`);
  url.searchParams.set("filterByFormula", `AND({line_user_id}=${formulaString(line)},{status}!="rejected")`);
  url.searchParams.set("maxRecords", "2");
  for (const field of ["line_user_id", "status", "merge_request_id", "source_path", "email_verified_at", "match_type", "Candidate Member", "Candidate Client", "Pre-Session Candidate", "identity_email", "reviewed_at", "applied_at", "payload_json"]) url.searchParams.append("fields[]", field);
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 4000);
  try {
    const response = await airtableFetch(env, new Request(url, { headers: airtableHeaders(env), signal: controller.signal }));
    if (!response.ok) throw Error("recovery_lookup_unavailable");
    const page = await response.json();
    if (!Array.isArray(page?.records) || page.offset != null) throw Error("recovery_lookup_incomplete");
    if (!page.records.length) return null;
    const fields = page.records[0]?.fields;
    if (page.records.length !== 1 || fields?.line_user_id !== line ||
        fields.source_path !== "/member/api/liff/recovery" ||
        !["pending_verification", "email_verified", "review_required", "approved", "applied"].includes(fields.status) ||
        typeof fields.merge_request_id !== "string" || !/^IMR-[A-F0-9]{20}$/.test(fields.merge_request_id)) {
      throw Error("recovery_requires_manual_check");
    }
    return { merge_request_id: fields.merge_request_id, record_id: page.records[0].id, resumed: true,
      otp: !fields.email_verified_at && ["pending_verification","review_required"].includes(fields.status) && fields.match_type === "exact_member_email" && fields["Candidate Member"]?.length === 1 && !!fields.identity_email,
      legacyOtpFields: fields.match_type === "line_ofc_email" && !fields.email_verified_at ? fields : null,
      verified: !!fields.email_verified_at };
  } finally { clearTimeout(timer); }
}

export async function resumeStatusRecovery(request, env, session, data) {
  if (request.headers.get("x-mmd-status-view") !== "status22" || session.liff_intent !== "status" ||
      session.member_exists !== false || data.member_resolved !== false) return data;
  let recovery;
  try {
    const receipt = await existingRecovery(env, session.line_user_id);
    if (!receipt) return data;
    // A Staging hint alone is not a mailbox authorization. Check the Owner's
    // current source review before offering the same existing OTP controls.
    let legacyOtp = false;
    if (receipt.legacyOtpFields && env.RECOVERY_EMAIL?.send) {
      try { legacyOtp = !!(await reviewedLegacyOtpTarget(env, session.line_user_id, receipt.legacyOtpFields)); }
      catch { /* fail closed: keep the existing manual-review receipt */ }
    }
    recovery = { state: "review_required", merge_request_id: receipt.merge_request_id, ...((receipt.otp || legacyOtp) && env.RECOVERY_EMAIL?.send ? {email_otp:true} : {}), ...(receipt.verified ? {email_verified:true} : {}) };
  } catch {
    recovery = { state: "unavailable" };
  }
  const { recovery_binding, ...view } = data;
  return { ...view, screen: { ...data.screen, actions: [] }, identity_recovery: recovery };
}

export async function handleMemberEmailRecovery(request, env = {}) {
  if (request.method === "OPTIONS") {
    if (!isApprovedOrigin(request, env)) return json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
    return withCors(request, new Response(null, { status: 204, headers: apiHeaders("POST,OPTIONS") }));
  }
  if (request.method !== "POST") return methodNotAllowed("POST");
  if (!isApprovedOrigin(request, env)) return json({ ok: false, error: { code: "ORIGIN_NOT_ALLOWED", message: "Same-origin request required." } }, 403);
  if (!hasSessionBindings(env)) return unavailable("LIFF_IDENTITY_FOUNDATION_NOT_CONFIGURED");
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) return unavailable("IDENTITY_RECOVERY_STORAGE_NOT_CONFIGURED");

  const parsed = await readJson(request);
  if (!parsed.ok) return parsed.response;
  if (request.headers.get("x-mmd-recovery") === "email-otp") {
    try { return await recoveryEmailOtp(request, env, parsed.body); }
    catch { return unavailable("RECOVERY_OTP_UNAVAILABLE"); }
  }
  if (hasUnexpectedKeys(parsed.body, BODY_KEYS) || hasBrowserIdentityClaims(parsed.body)) return browserIdentityRejected();

  const email = normalizeEmail(parsed.body.email);
  const memberIdCandidate = normalizeMemberId(parsed.body.member_id_candidate);
  const phone = normalizePhone(parsed.body.phone);
  const telegramUsername = normalizeTelegramUsername(parsed.body.telegram_username);
  const nickname = normalizeNickname(parsed.body.nickname);
  if (!email && !memberIdCandidate && !phone && !telegramUsername && !nickname) {
    return json({ ok: false, error: { code: "RECOVERY_IDENTITY_REQUIRED", message: "กรอกอีเมล เบอร์โทร หรือชื่อเล่นที่เคยให้ MMD ไว้ครับ" } }, 400);
  }
  if (parsed.body.email && !email) {
    return json({ ok: false, error: { code: "RECOVERY_EMAIL_INVALID", message: "อีเมลไม่ถูกต้องครับ" } }, 400);
  }
  if (parsed.body.member_id_candidate && !memberIdCandidate) {
    return json({ ok: false, error: { code: "RECOVERY_MEMBER_ID_INVALID", message: "Member ID ไม่ถูกต้องครับ" } }, 400);
  }
  if (parsed.body.phone && !phone) {
    return json({ ok: false, error: { code: "RECOVERY_PHONE_INVALID", message: "เบอร์โทรไม่ถูกต้องครับ" } }, 400);
  }
  if (parsed.body.telegram_username && !telegramUsername) {
    return json({ ok: false, error: { code: "RECOVERY_TELEGRAM_INVALID", message: "Telegram username ไม่ถูกต้องครับ" } }, 400);
  }
  if (parsed.body.nickname && !nickname) {
    return json({ ok: false, error: { code: "RECOVERY_NICKNAME_INVALID", message: "ชื่อเล่นไม่ถูกต้องครับ" } }, 400);
  }

  const auth = await authenticateAndRotate(request, env);
  if (!auth.ok) return auth.response;
  const recoveryBinding = exactToken(parsed.body.recovery_binding, 256);
  if (!recoveryBinding || !auth.session.recovery_binding || recoveryBinding !== auth.session.recovery_binding) {
    return commitError(env, auth, "RECOVERY_SESSION_BINDING_MISMATCH", "LINE session changed; please reconnect LINE and try again.", 409);
  }
  if (auth.session.member_exists === true && auth.session.member_id) {
    return commitJson(env, auth, {
      ok: true,
      data: {
        state: "already_linked",
        verification_required: false,
        next_action: "open_my_mmd",
        grants: noGrants(),
      },
    }, 200);
  }

  const lineUserId = canonicalLineId(auth.session.line_user_id);
  if (!lineUserId) return commitError(env, auth, "RECOVERY_LINE_IDENTITY_MISSING", "เปิดหน้านี้ใหม่ผ่าน LINE ของ MMD เพื่อยืนยันตัวตนครับ", 409);

  try {
    // A stale form must not query other identities when review is already in progress.
    const prior = await existingRecovery(env, lineUserId);
    const result = prior ? null : await inspectRecoveryEvidence(env, { lineUserId, email, memberIdCandidate, phone, telegramUsername, nickname });
    const merge = prior || await persistMergeRequest(env, {
      lineUserId,
      email,
      memberIdCandidate,
      phone,
      telegramUsername,
      nickname,
      result,
      sessionRecordId: safeRecordId(auth.session.gateway_record_id || auth.session.renewal_session_record_id),
    });

    if (!/^IMR-[A-F0-9]{20}$/.test(merge.merge_request_id)) throw new Error("merge_request_receipt_invalid");

    auth.session.identity_recovery_state = "review_required";
    auth.session.identity_recovery_request_id = merge.merge_request_id;
    auth.session.identity_recovery_checked_at = new Date().toISOString();
    auth.session.next_screen_key = "manual_review";

    const response = await commitJson(env, auth, {
      ok: true,
      data: {
        state: "review_required",
        merge_request_id: merge.merge_request_id,
        verification_required: false,
        verification_channel: null,
        verification_available: false,
        next_action: "manual_review",
        grants: noGrants(),
      },
    }, 200);
    if (response.ok) console.info({ event: "member_email_recovery_queued", state: "review_required", resumed: merge.resumed });
    return response;
  } catch (error) {
    console.warn({ event: "member_email_recovery_failed", failure_class: safeFailure(error) });
    return commitError(env, auth, "IDENTITY_RECOVERY_UNAVAILABLE", "ตอนนี้ MMD ยังตรวจข้อมูลเดิมไม่สำเร็จครับ กรุณาลองใหม่อีกครั้ง", 503);
  }
}

export async function inspectRecoveryEvidence(env = {}, { lineUserId, email = "", memberIdCandidate = "", phone = "", telegramUsername = "", nickname = "" } = {}) {
  const lineId = canonicalLineId(lineUserId);
  if (!lineId) throw new Error("invalid_line_identity");
  const normalizedEmail = normalizeEmail(email);
  const memberHint = normalizeMemberId(memberIdCandidate);
  const normalizedPhone = normalizePhone(phone);
  const normalizedTelegramUsername = normalizeTelegramUsername(telegramUsername);
  const normalizedNickname = normalizeNickname(nickname);
  if (!normalizedEmail && !memberHint && !normalizedPhone && !normalizedTelegramUsername && !normalizedNickname) throw new Error("recovery_identity_required");

  const memberTable = tableName(env.AIRTABLE_TABLE_MEMBERS, TABLES.members);
  const clientTable = tableName(env.AIRTABLE_TABLE_CLIENTS, TABLES.clients);
  const preSessionTable = tableName(env.AIRTABLE_TABLE_PRE_SESSION_CLIENT_INDEX, TABLES.preSession);
  const accessEvidenceTable = tableName(env.AIRTABLE_TABLE_CLIENT_ACCESS_EVIDENCE, TABLES.accessEvidence);
  const lineOfcTable = tableName(env.AIRTABLE_TABLE_LINE_OFC_CLIENT_IMPORT_STAGING, TABLES.lineOfc);

  const memberEmailField = String(env.AIRTABLE_MEMBERS_EMAIL_FIELD || "Contact Email").trim();
  const memberIdField = String(env.AIRTABLE_MEMBERS_MEMBER_ID_FIELD || "member_id").trim();
  const clientEmailFields = csvFields(env.AIRTABLE_CLIENTS_EMAIL_FIELDS || "Contact Email,email");
  const clientPhoneFields = csvFields(env.AIRTABLE_CLIENTS_PHONE_FIELDS || "Phone Number,phone");
  const clientTelegramFields = csvFields(env.AIRTABLE_CLIENTS_TELEGRAM_FIELDS || "telegram_username,Telegram Username");
  const clientNicknameFields = csvFields(env.AIRTABLE_CLIENTS_NAME_FIELDS || "Client Name,Client Name (Display),mmd_client_name,nickname,username");
  const preSessionNicknameFields = csvFields(env.AIRTABLE_PRE_SESSION_NAME_FIELDS || "preferred_name,normalized_name,line_display_name");
  const accessEvidenceEmailField = String(env.AIRTABLE_CLIENT_ACCESS_EVIDENCE_EMAIL_FIELD || "identity_email").trim();
  const accessEvidenceClientField = String(env.AIRTABLE_CLIENT_ACCESS_EVIDENCE_CLIENT_FIELD || "client").trim();
  const accessEvidenceReviewStatusField = String(env.AIRTABLE_CLIENT_ACCESS_EVIDENCE_REVIEW_STATUS_FIELD || "review_status").trim();
  const lineOfcPhoneFields = csvFields(env.AIRTABLE_LINE_OFC_PHONE_FIELDS || "phone_candidate,Phone");
  const lineOfcTelegramFields = csvFields(env.AIRTABLE_LINE_OFC_TELEGRAM_FIELDS || "telegram_username_candidate,telegram_username,Telegram Username");
  const lineOfcNicknameFields = csvFields(env.AIRTABLE_LINE_OFC_NAME_FIELDS || "normalized_name,line_display_name,line_renamed_name,Display Name,Current LINE Rename");

  const queries = [];
  queries.push(normalizedEmail
    ? airtableList(env, memberTable, { filterByFormula: `LOWER({${memberEmailField}})=${formulaString(normalizedEmail)}`, maxRecords: 3 })
    : memberHint
      ? airtableList(env, memberTable, { filterByFormula: `{${memberIdField}}=${formulaString(memberHint)}`, maxRecords: 3 })
      : Promise.resolve([]));
  queries.push(normalizedEmail
    ? airtableList(env, clientTable, { filterByFormula: emailFormula(clientEmailFields, normalizedEmail), maxRecords: 3 })
    : Promise.resolve([]));
  queries.push(normalizedEmail
    ? airtableList(env, preSessionTable, { filterByFormula: `LOWER({identity_email})=${formulaString(normalizedEmail)}`, maxRecords: 6 })
    : Promise.resolve([]));
  queries.push(normalizedEmail
    ? airtableList(env, accessEvidenceTable, { filterByFormula: `LOWER({${accessEvidenceEmailField}})=${formulaString(normalizedEmail)}`, maxRecords: 12 })
    : Promise.resolve([]));
  queries.push(normalizedEmail
    ? airtableList(env, lineOfcTable, { filterByFormula: `LOWER({email_candidate})=${formulaString(normalizedEmail)}`, maxRecords: 6 })
    : Promise.resolve([]));
  queries.push(normalizedPhone
    ? airtableListOptional(env, clientTable, { filterByFormula: phoneFormula(clientPhoneFields, normalizedPhone), maxRecords: 3 })
    : Promise.resolve([]));
  queries.push(normalizedTelegramUsername
    ? airtableListOptional(env, clientTable, { filterByFormula: exactTextFormula(clientTelegramFields, normalizedTelegramUsername), maxRecords: 3 })
    : Promise.resolve([]));
  queries.push(normalizedPhone
    ? airtableListOptional(env, lineOfcTable, { filterByFormula: phoneFormula(lineOfcPhoneFields, normalizedPhone), maxRecords: 6 })
    : Promise.resolve([]));
  queries.push(normalizedTelegramUsername
    ? airtableListOptional(env, lineOfcTable, { filterByFormula: exactTextFormula(lineOfcTelegramFields, normalizedTelegramUsername), maxRecords: 6 })
    : Promise.resolve([]));
  queries.push(normalizedNickname
    ? airtableListOptional(env, clientTable, { filterByFormula: exactTextFormula(clientNicknameFields, normalizedNickname), maxRecords: 3 })
    : Promise.resolve([]));
  queries.push(normalizedNickname
    ? airtableListOptional(env, preSessionTable, { filterByFormula: exactTextFormula(preSessionNicknameFields, normalizedNickname), maxRecords: 6 })
    : Promise.resolve([]));
  queries.push(normalizedNickname
    ? airtableListOptional(env, lineOfcTable, { filterByFormula: exactTextFormula(lineOfcNicknameFields, normalizedNickname), maxRecords: 6 })
    : Promise.resolve([]));

  const [
    members,
    clients,
    preSession,
    rawAccessEvidence,
    lineOfc,
    clientsPhone,
    clientsTelegram,
    lineOfcPhone,
    lineOfcTelegram,
    clientsNickname,
    preSessionNickname,
    lineOfcNickname,
  ] = await Promise.all(queries);
  const accessEvidence = approvedLinkedAccessEvidence(rawAccessEvidence, normalizedEmail, {
    emailField: accessEvidenceEmailField,
    clientField: accessEvidenceClientField,
    reviewStatusField: accessEvidenceReviewStatusField,
  });

  let memberHintMatches = [];
  if (normalizedEmail && memberHint) {
    memberHintMatches = await airtableList(env, memberTable, {
      filterByFormula: `{${memberIdField}}=${formulaString(memberHint)}`,
      maxRecords: 3,
    });
  }

  const memberIds = recordIds(members);
  const directClientIds = recordIds(clients);
  const phoneClientIds = recordIds(clientsPhone);
  const telegramClientIds = recordIds(clientsTelegram);
  const nicknameClientIds = recordIds(clientsNickname);
  const accessClientIds = accessEvidenceClientIds(accessEvidence, accessEvidenceClientField);
  const clientIds = uniqueRecordIds([...directClientIds, ...phoneClientIds, ...telegramClientIds, ...nicknameClientIds, ...accessClientIds]);
  const preSessionIds = uniqueRecordIds([...recordIds(preSession), ...recordIds(preSessionNickname)]);
  const memberHintIds = recordIds(memberHintMatches);
  // A candidate already owned by another LINE is evidence for review only.
  const otherOwner = (records, field) => records.some(row => {
    const value = String(row?.fields?.[field] ?? "").trim();
    return value && value !== lineId;
  });
  const conflict = otherOwner([...members, ...memberHintMatches], env.AIRTABLE_MEMBERS_LINE_USER_ID_FIELD || "line_id")
    || otherOwner([...clients, ...clientsPhone, ...clientsTelegram, ...clientsNickname], env.AIRTABLE_CLIENTS_LINE_USER_ID_FIELD || "line_user_id");
  const canonicalAmbiguous = conflict || memberIds.length > 1
    || clientIds.length > 1
    || memberHintIds.length > 1
    || preSessionNickname.length > 1
    || lineOfcPhone.length > 1
    || lineOfcTelegram.length > 1
    || lineOfcNickname.length > 1;
  const hintConflict = memberIds.length === 1 && memberHintIds.length === 1 && memberIds[0] !== memberHintIds[0];
  const known = members.length
    + clients.length
    + preSession.length
    + accessEvidence.length
    + lineOfc.length
    + memberHintMatches.length
    + clientsPhone.length
    + clientsTelegram.length
    + lineOfcPhone.length
    + lineOfcTelegram.length
    + clientsNickname.length
    + preSessionNickname.length
    + lineOfcNickname.length > 0;

  if (canonicalAmbiguous || hintConflict) {
    return {
      state: "review_required",
      match_type: "ambiguous",
      lineConflict: conflict,
      confidence: 0,
      candidateMemberIds: uniqueRecordIds([...memberIds, ...memberHintIds]).slice(0, 2),
      candidateClientIds: clientIds.slice(0, 2),
      preSessionIds: preSessionIds.slice(0, 2),
      evidenceSources: evidenceSources({ members, clients, preSession, accessEvidence, lineOfc, memberHintMatches, clientsPhone, clientsTelegram, lineOfcPhone, lineOfcTelegram, clientsNickname, preSessionNickname, lineOfcNickname }),
    };
  }

  if (!known) {
    return {
      state: "review_required",
      match_type: "not_found",
      confidence: 0,
      candidateMemberIds: [],
      candidateClientIds: [],
      preSessionIds: [],
      evidenceSources: [],
    };
  }

  const match = strongestMatch({ members, clients, preSession, accessEvidence, lineOfc, memberHintMatches, clientsPhone, clientsTelegram, lineOfcPhone, lineOfcTelegram, clientsNickname, preSessionNickname, lineOfcNickname });
  return {
    state: "known_identity",
    match_type: match.type,
    confidence: match.confidence,
    candidateMemberIds: uniqueRecordIds([...memberIds, ...memberHintIds]).slice(0, 1),
    candidateClientIds: clientIds.slice(0, 1),
    preSessionIds: preSessionIds.slice(0, 1),
    legacyStageRecordId: match.type === "line_ofc_email" && lineOfc.length === 1 ? safeRecordId(lineOfc[0].id) : "",
    evidenceSources: evidenceSources({ members, clients, preSession, accessEvidence, lineOfc, memberHintMatches, clientsPhone, clientsTelegram, lineOfcPhone, lineOfcTelegram, clientsNickname, preSessionNickname, lineOfcNickname }),
  };
}

export async function persistMergeRequest(env, { lineUserId, email, memberIdCandidate, phone = "", telegramUsername = "", nickname = "", result, sessionRecordId = "" }) {
  const table = tableName(env.AIRTABLE_TABLE_IDENTITY_MERGE_REQUESTS, TABLES.mergeRequests);
  const idempotencyKey = await keyedDigest(env, `identity-recovery:${lineUserId}:${email || "-"}:${memberIdCandidate || "-"}:${phone || "-"}:${telegramUsername || "-"}:${nickname || "-"}`);
  const mergeRequestId = `IMR-${idempotencyKey.slice(0, 20).toUpperCase()}`;
  // Serialize different sets of evidence for the same person. Keep the
  // original receipt fingerprint for exact retry and lost-write reconciliation.
  const ownerKey = await keyedDigest(env, "identity-recovery-subject:" + lineUserId);
  const lease = await beginMergeRequestLease(env, idempotencyKey, ownerKey);
  if (!lease.ok) {
    const recovered = lease.error === "REQUEST_MUTATION_UNCERTAIN"
      ? await recoverMergeRequestAfterLostResponse(env, table, idempotencyKey, lease, lineUserId)
      : null;
    if (recovered) return recovered;
    throw new Error(lease.error || "merge_request_in_flight");
  }
  let existing;
  try {
    const prior = await existingRecovery(env, lineUserId);
    if (prior) {
      await finishMergeRequestLease(env, lease, "aborted");
      return prior;
    }
    existing = await airtableList(env, table, {
      filterByFormula: `{idempotency_key}=${formulaString(idempotencyKey)}`,
      maxRecords: 2,
    });
  } catch (error) {
    await finishMergeRequestLease(env, lease, "aborted");
    throw error;
  }
  if (existing.length > 1) {
    await finishMergeRequestLease(env, lease, "aborted");
    throw new Error("merge_request_ambiguous");
  }
  if (existing.length === 1) {
    if (existing[0]?.fields?.merge_request_id !== mergeRequestId || existing[0].fields.line_user_id !== lineUserId || existing[0].fields.status === "rejected") {
      await finishMergeRequestLease(env, lease, "aborted");
      throw new Error("merge_request_receipt_invalid");
    }
    await finishMergeRequestLease(env, lease, "committed");
    return { merge_request_id: mergeRequestId, record_id: existing[0].id, resumed: true };
  }

  const now = new Date().toISOString();
  const fields = {
    merge_request_id: mergeRequestId,
    // Mailbox verification never authorizes a LINE transfer. Keep manual ownership review.
    status: "review_required",
    line_user_id: lineUserId,
    line_identity_ref_hash: await keyedDigest(env, `line:${lineUserId}`),
    line_user_id_tail: lineUserId.slice(-6),
    match_type: result.match_type,
    match_confidence: result.confidence,
    verification_method: "admin_review",
    current_rights_source: RIGHTS_SOURCE,
    idempotency_key: idempotencyKey,
    source_path: "/member/api/liff/recovery",
    evidence_summary: result.evidenceSources.join(", ").slice(0, 1000),
    payload_json: JSON.stringify({
      state: result.state,
      match_type: result.match_type,
      match_confidence: result.confidence,
      evidence_sources: result.evidenceSources,
      email_hash: email ? (await keyedDigest(env, `email:${email}`)).slice(0, 24) : null,
      ...(result.legacyStageRecordId ? { legacy_stage_record_id: result.legacyStageRecordId } : {}),
      phone_hash: phone ? (await keyedDigest(env, `phone:${phone}`)).slice(0, 24) : null,
      telegram_username_hash: telegramUsername ? (await keyedDigest(env, `telegram:${telegramUsername}`)).slice(0, 24) : null,
      nickname_hint: nickname || null,
      member_id_hint_tail: memberIdCandidate ? memberIdCandidate.slice(-4) : null,
      line_conflict: result.lineConflict === true,
      access_mutated: false,
      points_mutated: false,
      membership_mutated: false,
    }),
    created_at: now,
    updated_at: now,
  };
  if (email) fields.identity_email = email;
  if (phone) fields.identity_phone = phone;
  if (telegramUsername) fields.telegram_username = telegramUsername;
  if (sessionRecordId) fields["LIFF Renewal Session"] = [sessionRecordId];
  if (result.preSessionIds.length) fields["Pre-Session Candidate"] = result.preSessionIds;
  if (result.candidateClientIds.length) fields["Candidate Client"] = result.candidateClientIds;
  if (result.candidateMemberIds.length) fields["Candidate Member"] = result.candidateMemberIds;

  try {
    await markMergeRequestWriteStarted(env, lease);
    const created = await airtableCreate(env, table, fields);
    if (created.fields?.merge_request_id !== mergeRequestId || created.fields.line_user_id !== lineUserId || created.fields.idempotency_key !== idempotencyKey) throw new Error("merge_request_receipt_invalid");
    await finishMergeRequestLease(env, lease, "committed");
    return { merge_request_id: mergeRequestId, record_id: created.id, resumed: false };
  } catch (error) {
    await finishMergeRequestLease(env, lease, "uncertain");
    throw error;
  }
}

async function beginMergeRequestLease(env, idempotencyKey, ownerKey) {
  const binding = env.CUSTOMER_REQUEST_MUTATION;
  if (!binding?.idFromName || !binding?.get) return { ok: false, error: "merge_request_mutation_unavailable" };
  const operation_id = crypto.randomUUID();
  const mutation_fingerprint = `identity-recovery:${idempotencyKey}`;
  // A pre-upgrade writer may still be awaiting a verified Airtable readback.
  const legacyId = binding.idFromName(mutation_fingerprint);
  const legacy = await binding.get(legacyId).fetch("https://identity-recovery/inspect", {
    method: "POST", body: JSON.stringify({ action: "inspect" }),
  });
  const old = legacy?.ok && await legacy.json();
  if (old?.ok !== true || !Object.hasOwn(old, "lease")) throw Error("recovery_lease_unavailable");
  if (old.lease) {
    if (!["uncertain", "writing"].includes(old.lease.status)) throw Error("merge_request_in_flight");
    return { ok: false, id: legacyId, error: "REQUEST_MUTATION_UNCERTAIN",
      operation_id: old.lease.operation_id, mutation_fingerprint: old.lease.mutation_fingerprint };
  }
  const id = binding.idFromName(`identity-recovery-subject:${ownerKey}`);
  const response = await binding.get(id).fetch("https://identity-recovery/begin", { method: "POST", body: JSON.stringify({ action: "begin", operation_id, mutation_fingerprint }) }).catch(() => null);
  const body = await response?.json().catch(() => null);
  if (!response?.ok) {
    const inspected = await binding.get(id).fetch("https://identity-recovery/inspect", { method: "POST", body: JSON.stringify({ action: "inspect" }) }).then((item) => item.json()).catch(() => null);
    const uncertain = inspected?.lease?.status === "uncertain" || inspected?.lease?.status === "writing";
    const inspectedOperation = String(inspected?.lease?.operation_id || "");
    const inspectedFingerprint = String(inspected?.lease?.mutation_fingerprint || "");
    return { ok: false, error: uncertain ? "REQUEST_MUTATION_UNCERTAIN" : (body?.error || "merge_request_in_flight"), id, operation_id: inspectedOperation || operation_id, mutation_fingerprint: inspectedFingerprint || mutation_fingerprint };
  }
  for (const action of ["prepare"]) {
    const next = await binding.get(id).fetch(`https://identity-recovery/${action}`, { method: "POST", body: JSON.stringify({ action, operation_id, mutation_fingerprint }) }).catch(() => null);
    if (!next?.ok) return { ok: false, error: `${action}_failed` };
  }
  return { ok: true, id, operation_id, mutation_fingerprint };
}

async function recoverMergeRequestAfterLostResponse(env, table, idempotencyKey, lease, lineUserId) {
  if (lease.mutation_fingerprint !== "identity-recovery:" + idempotencyKey) throw Error("REQUEST_MUTATION_UNCERTAIN");
  const rows = await airtableList(env, table, { filterByFormula: `{idempotency_key}=${formulaString(idempotencyKey)}`, maxRecords: 2 });
  if (rows.length > 1) throw new Error("merge_request_ambiguous");
  if (rows.length !== 1 || !lease.id || !lease.operation_id || !lease.mutation_fingerprint) throw new Error("REQUEST_MUTATION_UNCERTAIN");
  const expectedRequestId = `IMR-${idempotencyKey.slice(0, 20).toUpperCase()}`;
  if (rows[0]?.fields?.merge_request_id !== expectedRequestId || rows[0].fields.line_user_id !== lineUserId || rows[0].fields.idempotency_key !== idempotencyKey) throw new Error("merge_request_receipt_invalid");
  const binding = env.CUSTOMER_REQUEST_MUTATION;
  const response = await binding.get(lease.id).fetch("https://identity-recovery/reconcile", { method: "POST", body: JSON.stringify({ action: "reconcile", operation_id: lease.operation_id, readback_verified: true, mutation_fingerprint: lease.mutation_fingerprint }) }).catch(() => null);
  if (!response?.ok) throw new Error("REQUEST_MUTATION_RECONCILE_REQUIRED");
  return { merge_request_id: String(rows[0]?.fields?.merge_request_id || ""), record_id: rows[0].id, resumed: true };
}

async function markMergeRequestWriteStarted(env, lease) {
  const binding = env.CUSTOMER_REQUEST_MUTATION;
  if (!lease?.operation_id || !binding?.idFromName || !binding?.get) throw new Error("merge_request_mutation_unavailable");
  const id = lease.id;
  const response = await binding.get(id).fetch("https://identity-recovery/write_started", { method: "POST", body: JSON.stringify({ action: "write_started", operation_id: lease.operation_id, mutation_fingerprint: lease.mutation_fingerprint }) }).catch(() => null);
  if (!response?.ok) throw new Error("write_started_failed");
}

async function finishMergeRequestLease(env, lease, status) {
  const binding = env.CUSTOMER_REQUEST_MUTATION;
  if (!lease?.operation_id || !binding?.idFromName || !binding?.get) throw new Error("merge_request_mutation_unavailable");
  const id = lease.id;
  const response = await binding.get(id).fetch("https://identity-recovery/finish", { method: "POST", body: JSON.stringify({ action: "finish", operation_id: lease.operation_id, status, mutation_fingerprint: lease.mutation_fingerprint }) }).catch(() => null);
  if (!response?.ok && status !== "uncertain") throw new Error("merge_request_mutation_finish_failed");
}

function strongestMatch({ members, clients, preSession, accessEvidence, lineOfc, memberHintMatches, clientsPhone = [], clientsTelegram = [], lineOfcPhone = [], lineOfcTelegram = [], clientsNickname = [], preSessionNickname = [], lineOfcNickname = [] }) {
  if (members.length || memberHintMatches.length) return { type: "exact_member_email", confidence: 100 };
  if (clients.length) return { type: "exact_client_email", confidence: 95 };
  if (clientsPhone.length) return { type: "exact_client_phone", confidence: 92 };
  if (clientsNickname.length) return { type: "exact_client_nickname", confidence: 70 };
  if (clientsTelegram.length) return { type: "exact_client_telegram", confidence: 92 };
  if (accessEvidence.length) return { type: "client_access_evidence", confidence: 90 };
  if (preSession.length) return { type: "pre_session_email", confidence: 85 };
  if (preSessionNickname.length) return { type: "pre_session_nickname", confidence: 65 };
  if (lineOfc.length) return { type: "line_ofc_email", confidence: 80 };
  if (lineOfcPhone.length) return { type: "line_ofc_phone", confidence: 78 };
  if (lineOfcNickname.length) return { type: "line_ofc_nickname", confidence: 60 };
  if (lineOfcTelegram.length) return { type: "line_ofc_telegram", confidence: 78 };
  return { type: "manual_review_hint", confidence: 0 };
}

function evidenceSources({ members, clients, preSession, accessEvidence, lineOfc, memberHintMatches, clientsPhone = [], clientsTelegram = [], lineOfcPhone = [], lineOfcTelegram = [], clientsNickname = [], preSessionNickname = [], lineOfcNickname = [] }) {
  const sources = [];
  if (members.length) sources.push("members_email");
  if (memberHintMatches.length) sources.push("members_member_id");
  if (clients.length) sources.push("clients_email");
  if (clientsPhone.length) sources.push("clients_phone");
  if (clientsNickname.length) sources.push("clients_nickname");
  if (clientsTelegram.length) sources.push("clients_telegram_username");
  if (preSession.length) sources.push("pre_session_identity_seed");
  if (preSessionNickname.length) sources.push("pre_session_nickname");
  if (accessEvidence.length) sources.push("client_access_evidence");
  if (lineOfc.length) sources.push("line_ofc_email_candidate");
  if (lineOfcPhone.length) sources.push("line_ofc_phone_candidate");
  if (lineOfcNickname.length) sources.push("line_ofc_nickname_candidate");
  if (lineOfcTelegram.length) sources.push("line_ofc_telegram_candidate");
  return sources;
}

function approvedLinkedAccessEvidence(records, normalizedEmail, { emailField, clientField, reviewStatusField }) {
  return (Array.isArray(records) ? records : []).filter((record) => {
    const fields = record?.fields || {};
    if (normalizeEmail(fields[emailField]) !== normalizedEmail) return false;
    if (String(fields[reviewStatusField] || "").trim() !== ACCESS_EVIDENCE_APPROVED_STATUS) return false;
    return linkedRecordIds(fields[clientField]).length === 1;
  });
}

function accessEvidenceClientIds(records, clientField) {
  return uniqueRecordIds((Array.isArray(records) ? records : []).flatMap((record) => linkedRecordIds(record?.fields?.[clientField])));
}

function linkedRecordIds(value) {
  if (!Array.isArray(value)) return [];
  return uniqueRecordIds(value.map((item) => safeRecordId(typeof item === "object" ? item?.id : item)));
}

function noGrants() {
  return { membership: false, tier: false, points: false, entitlement: false, private_access: false };
}

function emailFormula(fields, email) {
  const checks = fields.map((field) => `LOWER({${field}})=${formulaString(email)}`);
  return checks.length > 1 ? `OR(${checks.join(",")})` : checks[0] || "FALSE()";
}
function phoneFormula(fields, phone) {
  const checks = fields.map((field) => `REGEX_REPLACE({${field}}&"","[^0-9]","")=${formulaString(phone)}`);
  return checks.length > 1 ? `OR(${checks.join(",")})` : checks[0] || "FALSE()";
}
function exactTextFormula(fields, value) {
  const checks = fields.map((field) => `LOWER({${field}}&"")=${formulaString(String(value || "").toLowerCase())}`);
  return checks.length > 1 ? `OR(${checks.join(",")})` : checks[0] || "FALSE()";
}
function recordIds(records) { return uniqueRecordIds((Array.isArray(records) ? records : []).map((record) => safeRecordId(record?.id))); }
function uniqueRecordIds(ids) { return [...new Set((Array.isArray(ids) ? ids : []).map(safeRecordId).filter(Boolean))]; }
function safeRecordId(value) { const id = String(value || "").trim(); return /^rec[A-Za-z0-9]{6,32}$/.test(id) ? id : ""; }
function tableName(value, fallback) { return String(value || fallback).trim() || fallback; }
function csvFields(value) { return String(value || "").split(",").map((item) => item.trim()).filter(Boolean); }
function normalizeEmail(value) { const email = String(value || "").trim().toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254 ? email : ""; }
function normalizeMemberId(value) { const id = String(value || "").trim(); return id && id.length <= 160 && /^[A-Za-z0-9._~-]+$/.test(id) ? id : ""; }
function normalizePhone(value) { const phone = String(value || "").replace(/[^0-9]/g, ""); return phone.length >= 7 && phone.length <= 15 ? phone : ""; }
function normalizeTelegramUsername(value) {
  let username = String(value || "").trim().toLowerCase();
  username = username.replace(/^https?:\/\/(?:www\.)?t\.me\//, "").replace(/^@/, "").split(/[\s/?#]/)[0];
  return /^[a-z0-9_]{5,32}$/.test(username) ? username : "";
}
function normalizeNickname(value) {
  const text = String(value || "").trim().replace(/\s+/g, " ").toLowerCase();
  return text.length >= 2 && text.length <= 80 ? text : "";
}
function canonicalLineId(value) { const id = String(value || "").trim(); return /^U[0-9a-f]{32}$/i.test(id) ? id : ""; }
function formulaString(value) { return `'${String(value || "").replace(/'/g, "\\'")}'`; }
function normalizePath(pathname) { return String(pathname || "/").toLowerCase().replace(/\/{2,}/g, "/"); }
function hasSessionBindings(env) { return Boolean(env.LIFF_IDENTITY_KV && String(env.LIFF_SESSION_SECRET || "").length >= 16); }
function hasUnexpectedKeys(body, allowed) { return Object.keys(body || {}).some((key) => !allowed.has(key)); }
function hasBrowserIdentityClaims(body) { return Object.keys(body || {}).some((key) => BROWSER_IDENTITY_FIELDS.has(key)); }
function isApprovedOrigin(request, env = {}) {
  const origin = request.headers.get("origin") || "";
  if (APPROVED_ORIGINS.has(origin)) return true;
  return env.LEGACY_STAGING_RECOVERY_ENABLED === "true" &&
    env.CARE_BACK_STAGING_MODE === "synthetic" && !!env.AIRTABLE_HTTP?.fetch && !!env.RECOVERY_EMAIL?.send &&
    origin === "https://mmd-isolated-qa-staging.malemodel-bkk.workers.dev" &&
    new URL(request.url).origin === origin;
}
function exactToken(value, maxLength = 8192) { const text = String(value || "").trim(); return text && text.length <= maxLength && /^[A-Za-z0-9._~-]+$/.test(text) ? text : ""; }
function cookieValue(request, name) { for (const part of (request.headers.get("cookie") || "").split(";")) { const [key, ...rest] = part.trim().split("="); if (key === name) return exactToken(rest.join("="), 8192); } return ""; }
function sessionCookie(value, maxAge) { return `${SESSION_COOKIE}=${value}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${maxAge}`; }
function browserIdentityRejected() { return json({ ok: false, error: { code: "BROWSER_IDENTITY_REJECTED", message: "Browser-supplied identity fields are not accepted." } }, 400); }
function authFailure(code, message) { return { ok: false, response: json({ ok: false, error: { code, message } }, 401) }; }
function methodNotAllowed(method) { return json({ ok: false, error: { code: "METHOD_NOT_ALLOWED", message: `${method} required` } }, 405, { allow: method }); }
function unavailable(code) { return json({ ok: false, error: { code, message: "MMD service is temporarily unavailable." } }, 503); }
function safeFailure(error) { return String(error?.message || error || "unknown").toLowerCase().replace(/[^a-z0-9_]+/g, "_").slice(0, 80) || "unknown"; }

async function authenticateAndRotate(request, env) {
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token) return authFailure("LIFF_SESSION_REQUIRED", "Authenticated LIFF session required.");
  const hash = await keyedDigest(env, `session:${token}`);
  const key = `liff:session:${hash}`;
  const session = await env.LIFF_IDENTITY_KV.get(key, "json");
  if (!session || Number(session.expires_at || 0) <= Date.now()) {
    if (session) await env.LIFF_IDENTITY_KV.delete(key);
    return authFailure("LIFF_SESSION_INVALID", "LIFF session is invalid or expired.");
  }
  const newToken = randomToken(32);
  const newHash = await keyedDigest(env, `session:${newToken}`);
  session.rotation = Number(session.rotation || 0) + 1;
  session.expires_at = Date.now() + SESSION_TTL_SECONDS * 1000;
  return { ok: true, session, key, newToken, newHash };
}
async function commitRotatedSession(env, auth) {
  try {
    await env.LIFF_IDENTITY_KV.put(`liff:session:${auth.newHash}`, JSON.stringify(auth.session), { expirationTtl: SESSION_TTL_SECONDS });
    await env.LIFF_IDENTITY_KV.delete(auth.key);
    return { ok: true };
  } catch {
    return { ok: false, response: unavailable("LIFF_GATEWAY_STORAGE_UNAVAILABLE") };
  }
}
async function commitJson(env, auth, payload, status) {
  const committed = await commitRotatedSession(env, auth);
  if (!committed.ok) return committed.response;
  return withCors({ headers: new Headers({ origin: "https://mmdbkk.com" }) }, json(payload, status, { cookies: [sessionCookie(auth.newToken, SESSION_TTL_SECONDS)] }));
}
async function commitError(env, auth, code, message, status) { return commitJson(env, auth, { ok: false, error: { code, message } }, status); }
async function keyedDigest(env, value) {
  const digest = await crypto.subtle.sign("HMAC", await hmacKey(env), new TextEncoder().encode(String(value)));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
async function hmacKey(env) { return crypto.subtle.importKey("raw", new TextEncoder().encode(String(env.LIFF_SESSION_SECRET)), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]); }
function randomToken(byteLength) { const bytes = new Uint8Array(byteLength); crypto.getRandomValues(bytes); return base64Url(bytes); }
function base64Url(bytes) { let binary = ""; for (const byte of bytes) binary += String.fromCharCode(byte); return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/g, ""); }
async function readJson(request) { const parsed = await readBoundedJsonObject(request, PUBLIC_JSON_BODY_MAX_BYTES); return parsed.ok ? { ok: true, body: parsed.value } : { ok: false, response: json({ ok: false, error: { code: parsed.code, message: parsed.message } }, parsed.status) }; }

async function airtableList(env, tableNameValue, params = {}) {
  const url = new URL(`https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableNameValue)}`);
  if (params.filterByFormula) url.searchParams.set("filterByFormula", params.filterByFormula);
  if (params.maxRecords) url.searchParams.set("maxRecords", String(params.maxRecords));
  const response = await airtableFetch(env, new Request(url.toString(), { headers: airtableHeaders(env) }));
  const data = await response.json().catch(() => ({}));
  if (!response.ok || !Array.isArray(data.records) || (params.complete && data.offset)) throw new Error(`airtable_${response.status || "malformed"}`);
  return data.records;
}
async function airtableListOptional(env, tableNameValue, params = {}) {
  try {
    return await airtableList(env, tableNameValue, params);
  } catch (error) {
    if (String(error?.message || "").includes("airtable_422")) return [];
    throw error;
  }
}
async function airtableCreate(env, tableNameValue, fields) {
  const url = `https://api.airtable.com/v0/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(tableNameValue)}`;
  const response = await airtableFetch(env, new Request(url, {
    method: "POST",
    headers: { ...airtableHeaders(env), "content-type": "application/json" },
    body: JSON.stringify({ records: [{ fields }], typecast: false }),
  }));
  const data = await response.json().catch(() => ({}));
  const record = Array.isArray(data.records) ? data.records[0] : null;
  if (!response.ok || !record?.id) throw new Error(`airtable_create_${response.status || "malformed"}`);
  return record;
}
function airtableHeaders(env) { return { Authorization: `Bearer ${env.AIRTABLE_API_KEY}`, accept: "application/json" }; }
function airtableFetch(env, request) { return env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch(request) : fetch(request); }
function apiHeaders(methods = "POST,OPTIONS") { return { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "access-control-allow-methods": methods, "access-control-allow-headers": "content-type", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" }; }
function json(body, status = 200, options = {}) { const headers = new Headers(apiHeaders()); if (options.allow) headers.set("allow", options.allow); for (const cookie of options.cookies || []) headers.append("set-cookie", cookie); return new Response(JSON.stringify(body), { status, headers }); }
function withCors(request, response) { const headers = new Headers(response.headers); const origin = request.headers.get("origin") || ""; if (APPROVED_ORIGINS.has(origin)) headers.set("access-control-allow-origin", origin); headers.set("vary", "Origin"); return new Response(response.body, { status: response.status, statusText: response.statusText, headers }); }

// Off by default. Enable only in an isolated QA composition with injected
// registry and mail transports. An Owner must first review the archived
// #client evidence using the existing Staging manual-review decision fields.
// The second (post-OTP) ownership review remains independent.
async function reviewedLegacyOtpTarget(env, subject, fields) {
  if (env.LEGACY_STAGING_RECOVERY_ENABLED !== "true" || env.CARE_BACK_STAGING_MODE !== "synthetic" || !env.AIRTABLE_HTTP?.fetch ||
      !env.RECOVERY_EMAIL?.send || !canonicalLineId(subject) ||
      fields?.match_type !== "line_ofc_email" || fields.line_user_id !== subject ||
      fields.source_path !== "/member/api/liff/recovery" ||
      !["pending_verification","review_required"].includes(fields.status) ||
      fields.reviewed_at || fields.applied_at ||
      ["Candidate Member","Candidate Client","Pre-Session Candidate"].some(key =>
        fields[key] != null && (!Array.isArray(fields[key]) || fields[key].length !== 0))) return null;
  const email = normalizeEmail(fields.identity_email);
  if (!email || !email.endsWith(".invalid") || /[<>,;\\\s]/.test(email)) return null;
  let payload;
  try { payload = JSON.parse(fields.payload_json || ""); } catch { return null; }
  if (!payload || payload.match_type !== "line_ofc_email" || payload.line_conflict === true ||
      payload.email_hash !== (await keyedDigest(env, `email:${email}`)).slice(0,24) ||
      !Array.isArray(payload.evidence_sources) || payload.evidence_sources.length !== 1 ||
      payload.evidence_sources[0] !== "line_ofc_email_candidate") return null;
  const stageTable = tableName(env.AIRTABLE_TABLE_LINE_OFC_CLIENT_IMPORT_STAGING, TABLES.lineOfc);
  const members = tableName(env.AIRTABLE_TABLE_MEMBERS, TABLES.members);
  const clients = tableName(env.AIRTABLE_TABLE_CLIENTS, TABLES.clients);
  const entitlements = tableName(env.AIRTABLE_TABLE_MEMBER_ENTITLEMENTS, TABLES.memberEntitlements);
  const memberLine = env.AIRTABLE_MEMBERS_LINE_USER_ID_FIELD || "line_id";
  const clientLine = env.AIRTABLE_CLIENTS_LINE_USER_ID_FIELD || "line_user_id";
  const memberEmails = [...new Set([env.AIRTABLE_MEMBERS_EMAIL_FIELD || "Contact Email", "email"])];
  const clientEmails = csvFields(env.AIRTABLE_CLIENTS_EMAIL_FIELDS || "Contact Email,email");
  const lookup = (table, filterByFormula) => airtableList(env, table, { filterByFormula, maxRecords:2, complete:true });
  const byEither = (emailFields, lineField) => `OR(${emailFormula(emailFields,email)},${exactTextFormula([lineField],subject)})`;
  const [staging, lineStages, existingMembers, existingClients, existingEntitlements] = await Promise.all([
    lookup(stageTable, emailFormula(["email_candidate"],email)),
    lookup(stageTable, exactTextFormula(["line_user_id"],subject)),
    lookup(members, byEither(memberEmails,memberLine)),
    lookup(clients, byEither(clientEmails,clientLine)),
    lookup(entitlements, byEither(["member_email"],env.AIRTABLE_ENTITLEMENT_LINE_USER_ID_FIELD || "line_user_id")),
  ]);
  // Never select one from duplicates, an existing canonical owner, or a
  // different Staging identity. All five reads must be complete and exact.
  if (staging.length !== 1 || existingMembers.length || existingClients.length || existingEntitlements.length) return null;
  const row = staging[0], f = row.fields || {};
  const pinned = payload.legacy_stage_record_id;
  if (!safeRecordId(row.id) || (pinned != null && pinned !== row.id) ||
      lineStages.some(other => other.id !== row.id || other.fields?.line_user_id !== subject) || lineStages.length > 1 ||
      normalizeEmail(f.email_candidate) !== email ||
      (f.line_user_id && f.line_user_id !== subject) ||
      (f.matched_client != null && (!Array.isArray(f.matched_client) || f.matched_client.length)) ||
      f.matched_client_id || !String(f.import_id || "").trim() ||
      !String(f.source_file_title || "").trim() ||
      !/(?:^|[\s,;])#client(?=$|[\s,;])/i.test(String(f.line_tags_raw || "")) ||
      f.dry_run_only !== true ||
      !["review_required","ready_to_commit"].includes(f.review_status) ||
      f.decision !== "create_new_client" || f.decision_source !== "manual_review" ||
      !String(f.reviewed_by || "").trim() || !String(f.review_note || "").trim() ||
      !Number.isFinite(Date.parse(f.reviewed_at)) || Date.parse(f.reviewed_at) > Date.now()) return null;
  // Bind the OTP to the exact current review/source, not to mutable browser
  // claims. Do not return raw archive text or reviewer data to the customer.
  const approvalHash = await keyedDigest(env, JSON.stringify([
    row.id, f.import_id, f.source_file_title, f.line_tags_raw, f.email_candidate,
    f.line_user_id || "", f.review_status, f.decision, f.decision_source,
    f.reviewed_by, f.reviewed_at, f.review_note, f.raw_note || "",
    f.membership_parse_json || "", f.proposed_entitlement_json || ""
  ]));
  return {email, stageRecordId:row.id, approvalHash, payload};
}

async function recoveryEmailOtp(request, env, body) {
  const stop = (status = 409) => json({ok:false, error:{code:"RECOVERY_REVIEW_REQUIRED"}}, status);
  if (request.headers.get("origin") !== new URL(request.url).origin ||
      !["inspect","send","verify"].includes(body?.op) ||
      hasUnexpectedKeys(body, new Set(["op","merge_request_id","code"])) ||
      !/^IMR-[A-F0-9]{20}$/.test(body.merge_request_id) ||
      (body.op === "verify" && (typeof body.code !== "string" || !/^[0-9]{6}$/.test(body.code)))) return stop(400);
  const token = cookieValue(request, SESSION_COOKIE);
  if (!token || String(env.LIFF_SESSION_SECRET).length < 32) return stop(401);
  const session = await env.LIFF_IDENTITY_KV.get("liff:session:" + await keyedDigest(env, "session:" + token), "json");
  const line = canonicalLineId(session?.line_user_id);
  if (!line || session.member_exists !== false || session.read_grace_only || session.liff_intent !== "status" ||
      !session.recovery_binding || !(Number(session.expires_at) > Date.now()) ||
      session.identity_key !== await keyedDigest(env, "identity:" + line)) return stop(401);

  const table = tableName(env.AIRTABLE_TABLE_IDENTITY_MERGE_REQUESTS, TABLES.mergeRequests);
  const readCase = async () => {
    const receipt = await existingRecovery(env, line);
    if (!receipt || receipt.merge_request_id !== body.merge_request_id || !safeRecordId(receipt.record_id)) return null;
    const rows = await airtableList(env, table, {filterByFormula:"RECORD_ID()=" + formulaString(receipt.record_id), maxRecords:2, complete:true});
    const f = rows[0]?.fields;
    if (rows.length !== 1 || rows[0].id !== receipt.record_id || f?.line_user_id !== line ||
        f.merge_request_id !== body.merge_request_id || f.source_path !== "/member/api/liff/recovery" ||
        !["pending_verification","review_required"].includes(f.status) || f.reviewed_at || f.applied_at) return null;
    if (f.match_type === "line_ofc_email") {
      const legacy = await reviewedLegacyOtpTarget(env, line, f);
      return legacy ? {id:receipt.record_id, ...legacy, verified:!!f.email_verified_at} : null;
    }
    if (f.match_type !== "exact_member_email" || f["Candidate Member"]?.length !== 1 ||
        !Array.isArray(f["Candidate Member"]) || !safeRecordId(f["Candidate Member"][0]) ||
        (f["Candidate Client"]?.length || 0) > 1) return null;
    const email = normalizeEmail(f.identity_email);
    if (!email || /[<>,;\\\s]/.test(email)) return null;
    const field = env.AIRTABLE_MEMBERS_EMAIL_FIELD || "Contact Email";
    const members = await airtableList(env, env.AIRTABLE_TABLE_MEMBERS || TABLES.members,
      {filterByFormula:emailFormula([field],email), maxRecords:2, complete:true});
    if (members.length !== 1 || members[0].id !== f["Candidate Member"][0] ||
        normalizeEmail(members[0].fields?.[field]) !== email) return null;
    const clientId = f["Candidate Client"]?.[0];
    if (clientId) {
      if (!safeRecordId(clientId) || !Array.isArray(f["Candidate Client"]) ||
          members[0].fields.Clients?.length !== 1 || members[0].fields.Clients[0] !== clientId) return null;
      const clients = await airtableList(env, env.AIRTABLE_TABLE_CLIENTS || TABLES.clients,
        {filterByFormula:"RECORD_ID()=" + formulaString(clientId), maxRecords:2, complete:true});
      if (clients.length !== 1 || clients[0].id !== clientId ||
          clients[0].fields.line_user_id !== members[0].fields.line_id ||
          normalizeEmail(clients[0].fields["Contact Email"]) !== email) return null;
    }
    return {id:receipt.record_id, email, member:members[0].id, client:f["Candidate Client"]?.[0] || "",
      previousLine:members[0].fields.line_id || "", verified:!!f.email_verified_at};
  };
  const target = await readCase();
  if (!target) return stop();
  if (body.op === "inspect") return json({ok:true,data:{state:target.verified ? "owner_review" : "email_otp"}});
  if (target.verified) return stop();
  const scope = await keyedDigest(env, JSON.stringify(["recovery-v1",line,session.recovery_binding,body.merge_request_id,target]));
  const mailbox = await keyedDigest(env, "recovery-mailbox:" + target.email);
  const coordinator = env.CUSTOMER_REQUEST_MUTATION;
  const stub = coordinator.get(coordinator.idFromName("recovery-otp:" + mailbox));
  let code = body.code;
  if (body.op === "send") {
    if (!env.RECOVERY_EMAIL?.send) return stop(503);
    let value;
    do { value = crypto.getRandomValues(new Uint32Array(1))[0]; } while (value >= 4294000000);
    code = String(value % 1000000).padStart(6,"0");
  }
  const proof = await keyedDigest(env, "recovery-code:" + scope + ":" + code);
  const gate = await stub.fetch("https://identity-recovery/otp", { method:"POST",
    body:JSON.stringify({action:"recovery-otp",op:body.op,scope,proof}) });
  if (!gate.ok || (await gate.json()).ok !== true) return stop(gate.status === 400 ? 400 : 429);
  if (body.op === "send") {
    // Re-read the approved Staging row just before mailing as well.
    if (target.stageRecordId && JSON.stringify(await readCase()) !== JSON.stringify(target)) return stop();
    await env.RECOVERY_EMAIL.send({from:"noreply@mmdbkk.com", to:target.email,
      subject:"ยืนยันอีเมลสำหรับ MY STATUS",
      text:"รหัสยืนยันของคุณคือ " + code + " ใช้ได้ 5 นาที กรอกใน MY STATUS เท่านั้น หากไม่ได้ขอรหัส กรุณาเพิกเฉย"});
    return json({ok:true,data:{state:"code_sent"}});
  }
  // Recheck ownership evidence after consuming the challenge. Never write member or client links.
  const current = await readCase();
  if (JSON.stringify(current) !== JSON.stringify(target) || !(Number(session.expires_at) > Date.now())) return stop();
  const url = "https://api.airtable.com/v0/" + encodeURIComponent(env.AIRTABLE_BASE_ID) + "/" + encodeURIComponent(table) + "/" + target.id;
  const at = new Date().toISOString();
  const verificationFields = {email_verified_at:at,verification_method:"email_otp"};
  if (target.stageRecordId) {
    // Preserve the receipt and attach a bounded, internal audit reference in
    // its existing JSON field. No canonical record or access mutation.
    verificationFields.payload_json = JSON.stringify({...target.payload,
      legacy_stage_record_id:target.stageRecordId,
      legacy_email_proof:{stage_record_id:target.stageRecordId,approval_hash:target.approvalHash,verified_at:at}});
  }
  const result = await airtableFetch(env, new Request(url, {method:"PATCH",
    headers:{...airtableHeaders(env),"content-type":"application/json"},
    body:JSON.stringify({fields:verificationFields})}));
  if (!result.ok) return stop(503);
  const saved = await result.json();
  if (saved.id !== target.id || saved.fields?.merge_request_id !== body.merge_request_id ||
      saved.fields?.line_user_id !== line || Date.parse(saved.fields.email_verified_at) !== Date.parse(at) ||
      saved.fields.verification_method !== "email_otp" ||
      (target.stageRecordId && saved.fields.payload_json !== verificationFields.payload_json)) return stop(503);
  return json({ok:true,data:{state:"owner_review",grants:noGrants()}});
}
