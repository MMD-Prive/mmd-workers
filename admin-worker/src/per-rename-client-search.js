import { parsePerRenameDateSuffix } from "./per-rename-date-suffix.js";

const AIRTABLE_API = "https://api.airtable.com/v0";

export const PER_RENAME_CLIENT_SEARCH_VERSION = "per-rename-client-search-v9-first-canonical-contract";
export const DEFAULT_PRE_SESSION_CLIENT_INDEX_TABLE = "tblwn6I9VWie5d7Ui";
const DEFAULT_CLIENTS_TABLE = "tblVv58TCbwh5j1fS";
const PER_RENAME_INDEX_SCAN_LIMIT = 2000;
const AIRTABLE_PAGE_PAUSE_MS = 210;

const INDEX_FIELDS = [
  "identity_key",
  "source_type",
  "source_record_id",
  "preferred_name",
  "line_user_id",
  "line_display_name",
  "linked_client",
  "resolution_status",
  "session_lookup_status",
  "confidence",
  "last_synced_at",
  "current_rights_source",
];

export async function enrichLineageWithPerRename(request, response, env = {}) {
  if (!isLookupPost(request) || response.status !== 200) return response;
  // The authorized lineage runtime already attempted Per Rename first.
  if (response.headers.get("X-MMD-Per-Rename-Search-Version") === PER_RENAME_CLIENT_SEARCH_VERSION) return response;

  const payload = await request.json().catch(() => ({}));
  const query = clean(payload?.query).slice(0, 160);
  if (!query) return response;

  const body = await response.clone().json().catch(() => null);
  if (!body?.ok) return response;

  try {
    const resolved = await resolvePerRenameAlias(env, query, { line_user_id: clean(payload?.line_user_id) });
    if (resolved.state === "none") return withSearchHeader(response, "none");

    if (resolved.state === "multiple") {
      const headers = lineageHeaders(response.headers, "multiple");
      return lineageResponse({
        ...body,
        records: resolved.records,
        results: resolved.records,
        items: resolved.records,
        no_canonical_match: false,
        count: resolved.records.length,
        manual_fallback: false,
        per_rename_alias: true,
        per_rename_alias_multiple: true,
        per_rename_search_version: PER_RENAME_CLIENT_SEARCH_VERSION,
        lineage_warnings: unique([
          ...(Array.isArray(body.lineage_warnings)
            ? body.lineage_warnings.filter((value) => value !== "manual_public_only_pending_reconcile")
            : []),
          "per_rename_multiple_canonical_clients_operator_selection_required",
        ]),
      }, response, headers);
    }

    if (resolved.state === "ambiguous") {
      const headers = lineageHeaders(response.headers, "ambiguous");
      return lineageResponse({
        ...body,
        records: [],
        results: [],
        items: [],
        no_canonical_match: true,
        count: 0,
        manual_fallback: false,
        per_rename_alias: false,
        per_rename_alias_ambiguous: true,
        lineage_warnings: unique([
          ...(Array.isArray(body.lineage_warnings) ? body.lineage_warnings : []),
          "per_rename_alias_ambiguous_refine_search",
        ]),
      }, response, headers);
    }

    const headers = lineageHeaders(response.headers, "resolved");
    return lineageResponse({
      ...body,
      records: [resolved.record],
      results: [resolved.record],
      items: [resolved.record],
      no_canonical_match: false,
      count: 1,
      manual_fallback: false,
      per_rename_alias: true,
      per_rename_search_version: PER_RENAME_CLIENT_SEARCH_VERSION,
      lineage_warnings: unique([
        ...(Array.isArray(body.lineage_warnings)
          ? body.lineage_warnings.filter((value) => value !== "manual_public_only_pending_reconcile")
          : []),
        "per_rename_alias_resolved_to_canonical_client",
      ]),
    }, response, headers);
  } catch (error) {
    const headers = new Headers(response.headers);
    headers.set("X-MMD-Per-Rename-Search", "unavailable");
    headers.set("X-MMD-Per-Rename-Search-Version", PER_RENAME_CLIENT_SEARCH_VERSION);
    return new Response(response.body, {
      status: response.status,
      statusText: response.statusText,
      headers,
    });
  }
}

// Called only after the lineage runtime has validated operator authorization.
export async function lookupPerRenameFirst(request, env = {}) {
  const payload = await request.clone().json().catch(() => ({}));
  const canonicalOnly = payload.canonical_only === true || payload.allow_manual_fallback === false;
  const seed = new Response(JSON.stringify({ ok: true, records: [], results: [], items: [], count: 0,
    manual_fallback: false, no_canonical_match: true, lineage_warnings: [],
    source: "canonical_client_lineage", authority: "airtable_operational_records",
    entitlement_policy: "display_snapshot_only_backend_rechecks",
    ...(canonicalOnly ? { canonical_only: true, line_candidates: [] } : {}),
  }), {
    headers: { "Content-Type": "application/json", "X-MMD-Client-Lineage": "canonical-v3-remembered-name-first" },
  });
  return enrichLineageWithPerRename(request, seed, env);
}

function lineageResponse(body, source, headers) {
  // Successful matches and operator selection are lookup outcomes, not outages.
  const informational = new Set([
    "per_rename_alias_resolved_to_canonical_client",
    "per_rename_multiple_canonical_clients_operator_selection_required",
  ]);
  body.degraded_sources = (body.lineage_warnings || []).filter((warning) => !informational.has(warning));
  return new Response(JSON.stringify(body), {
    status: source.status, statusText: source.statusText, headers,
  });
}

export async function resolvePerRenameAlias(env, query, options = {}) {
  requireStorage(env);
  const rows = await searchAuthoritativePerRenameRows(env, query);
  if (!rows.length) return { state: "none" };

  const matches = rows
    .map((row) => authoritativeMatch(row, query))
    .filter(Boolean);
  if (!matches.length) return { state: "none" };

  const expectedLineUserId = canonicalLineUserId(options?.line_user_id);
  const guardedMatches = expectedLineUserId
    ? matches.filter((match) => canonicalLineUserId(match.line_user_id) === expectedLineUserId)
    : matches;

  if (expectedLineUserId && guardedMatches.length === 0) {
    return {
      state: "ambiguous",
      reason: "per_rename_line_identity_mismatch",
      matched_names: unique(matches.map((match) => match.per_name)),
      expected_line_user_id: expectedLineUserId,
    };
  }

  const bestQuality = Math.max(...guardedMatches.map((match) => match.quality));
  const best = guardedMatches.filter((match) => match.quality === bestQuality);
  const linkedIds = unique(best.flatMap((match) => match.client_ids));

  if (!linkedIds.length) return { state: "none" };

  if (linkedIds.length !== 1) {
    // If the same exact Per Rename resolves to more than one canonical Client,
    // fail closed. A broad search, however, should return every canonical choice
    // so the operator can select the intended client instead of seeing a fake
    // name-only REVIEW result.
    if (bestQuality >= 300) {
      return {
        state: "ambiguous",
        client_ids: linkedIds,
        matched_names: unique(best.map((match) => match.per_name)),
        reason: "exact_per_rename_collision",
      };
    }

    const records = [];
    for (let index = 0; index < linkedIds.length; index += 1) {
      if (index > 0) await pause(AIRTABLE_PAGE_PAUSE_MS);
      const clientId = linkedIds[index];
      const sameClient = best.filter((match) => match.client_ids.includes(clientId));
      const chosen = sameClient.sort(compareMatches)[0];
      const client = await fetchCanonicalClient(env, clientId);
      if (!client?.id) throw new Error("per_rename_canonical_client_unavailable");
      if (!chosen) {
        return {
          state: "ambiguous",
          client_ids: linkedIds,
          matched_names: unique(best.map((match) => match.per_name)),
          reason: "canonical_fetch_incomplete",
        };
      }
      if (canonicalClientLineConflict(client, expectedLineUserId || chosen.line_user_id)) {
        return {
          state: "ambiguous",
          client_ids: linkedIds,
          matched_names: unique(best.map((match) => match.per_name)),
          reason: "canonical_line_identity_conflict",
          expected_line_user_id: expectedLineUserId,
        };
      }
      records.push(toCanonicalPerRenameRecord(client, chosen, query));
    }

    records.sort((a, b) => {
      const byName = String(a.client_name || "").localeCompare(String(b.client_name || ""), "th");
      if (byName) return byName;
      return String(a.client_id || "").localeCompare(String(b.client_id || ""));
    });

    return {
      state: "multiple",
      records,
      client_ids: linkedIds,
      matched_names: unique(best.map((match) => match.per_name)),
    };
  }

  const clientId = linkedIds[0];
  const sameClient = best.filter((match) => match.client_ids.includes(clientId));
  const chosen = sameClient.sort(compareMatches)[0];
  const client = await fetchCanonicalClient(env, clientId);
  if (!client?.id) throw new Error("per_rename_canonical_client_unavailable");
  if (canonicalClientLineConflict(client, expectedLineUserId || chosen.line_user_id)) {
    return {
      state: "ambiguous",
      client_ids: [clientId],
      matched_names: unique(best.map((match) => match.per_name)),
      reason: "canonical_line_identity_conflict",
      expected_line_user_id: expectedLineUserId,
    };
  }

  return {
    state: "resolved",
    record: toCanonicalPerRenameRecord(client, chosen, query),
  };
}

export async function searchAuthoritativePerRenameRows(env, query) {
  requireStorage(env);
  const forms = querySearchForms(query);
  if (!forms.length) return [];
  const rows = await readAuthoritativePerRenameIndex(env);
  return rows.filter((record) => forms.some((form) => rowContainsSearchTokens(record, searchTokens(form).slice(0, 6))));
}

async function readAuthoritativePerRenameIndex(env, fetcher = fetch) {
  const table = clean(env.AIRTABLE_TABLE_PRE_SESSION_CLIENT_INDEX_ID || env.AIRTABLE_TABLE_PRE_SESSION_CLIENT_INDEX) || DEFAULT_PRE_SESSION_CLIENT_INDEX_TABLE;

  // The production Airtable base rejects the former filterByFormula expression
  // with HTTP 422. The index is intentionally small and bounded, so read it in
  // pages and perform the same token containment test locally instead. This
  // avoids formula/schema drift while keeping canonical authority unchanged.
  const params = new URLSearchParams();
  params.set("pageSize", "100");
  for (const field of INDEX_FIELDS) params.append("fields[]", field);

  const rows = [];
  let offset = "";
  do {
    if (offset) params.set("offset", offset);
    else params.delete("offset");

    const url = `${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}?${params.toString()}`;
    const result = await fetcher(url, {
      headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}`, Accept: "application/json" },
    });
    if (!result.ok) throw new Error(`airtable_${table}_${result.status}`);

    const data = await result.json();
    if (!Array.isArray(data?.records)) throw new Error("per_rename_index_invalid_response");
    const page = data.records;
    rows.push(...page);
    offset = clean(data.offset);

    if (rows.length >= PER_RENAME_INDEX_SCAN_LIMIT && offset) {
      throw new Error("per_rename_index_scan_limit");
    }
    if (offset) await pause(AIRTABLE_PAGE_PAUSE_MS);
  } while (offset);

  return rows;
}

// Read-only batch projection for the authenticated By Your Request inbox.
// Match only stable request IDs; a historical filename or chat name is never
// used to link a customer. Read the existing authoritative index once per list.
export async function readRequestCustomerNames(env, items) {
  const validClient = value => /^rec[A-Za-z0-9]{14}$/.test(clean(value));
  const unresolved = state => ({ state, per_rename: null, client_name: null, source: null });
  const refs = items.map(item => ({
    id: validClient(item.canonical_client_id) ? item.canonical_client_id : '',
    line: canonicalLineUserId(item.line_user_id),
  }));
  const results = refs.map(ref => unresolved(ref.id || ref.line ? 'not_found' : 'unknown'));
  if (!refs.some(ref => ref.id || ref.line)) return results;
  try {
    requireStorage(env);
    const fetcher = env.AIRTABLE_HTTP?.fetch ? env.AIRTABLE_HTTP.fetch.bind(env.AIRTABLE_HTTP) : fetch;
    const index = await readAuthoritativePerRenameIndex(env, fetcher);
    const matches = index.map(row => {
      const line = canonicalLineUserId(row.fields?.line_user_id);
      const match = line && authoritativeMatch(row, line);
      return match ? { ...match, line, client: match.client_ids[0] } : null;
    }).filter(Boolean);
    const choices = refs.map((ref, i) => {
      if (!ref.id && !ref.line) return null;
      const relevant = matches.filter(m => (ref.id && m.client === ref.id) || (ref.line && m.line === ref.line));
      const exact = relevant.filter(m => (!ref.id || m.client === ref.id) && (!ref.line || m.line === ref.line));
      const ids = new Set(exact.map(m => m.client));
      const lines = new Set(exact.map(m => m.line));
      // Do not hide conflicting identity by selecting a preferred nickname.
      if (relevant.length !== exact.length || ids.size > 1 || lines.size > 1) {
        results[i] = unresolved('conflict');
        return null;
      }
      const match = exact.sort(compareMatches)[0];
      const id = ref.id || match?.client;
      return validClient(id) ? { id, line: ref.line || match?.line || '', match } : null;
    });
    const ids = [...new Set(choices.filter(Boolean).map(choice => choice.id))];
    const clients = new Map();
    const table = clean(env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS) || DEFAULT_CLIENTS_TABLE;
    for (let start = 0; start < ids.length; start += 30) {
      if (start || index.length) await pause(AIRTABLE_PAGE_PAUSE_MS);
      const chunk = ids.slice(start, start + 30);
      const clauses = chunk.map(id => "RECORD_ID()='" + id + "'");
      const params = new URLSearchParams({ pageSize: '100', filterByFormula: clauses.length === 1 ? clauses[0] : 'OR(' + clauses.join(',') + ')' });
      const url = AIRTABLE_API + '/' + encodeURIComponent(env.AIRTABLE_BASE_ID) + '/' + encodeURIComponent(table) + '?' + params;
      const response = await fetcher(url, { headers: { Authorization: 'Bearer ' + env.AIRTABLE_API_KEY, Accept: 'application/json' } });
      if (!response.ok) throw Error('request_customer_clients_unavailable');
      const data = await response.json();
      if (!Array.isArray(data.records) || data.offset) throw Error('request_customer_clients_incomplete');
      for (const record of data.records) if (chunk.includes(record.id) && record.fields) clients.set(record.id, record);
    }
    choices.forEach((choice, i) => {
      if (!choice) return;
      const record = clients.get(choice.id);
      if (!record) return;
      if (canonicalClientLineConflict(record, choice.line)) { results[i] = unresolved('conflict'); return; }
      const fields = record.fields;
      const name = firstText(fields['Client Name (Display)'], fields['Client Name'], fields.mmd_client_name, fields.nickname, fields.username);
      const rename = choice.match?.per_name || null;
      results[i] = {
        state: rename ? 'per_rename' : name ? 'canonical_only' : 'not_found',
        per_rename: rename,
        client_name: name || null,
        source: rename ? 'line_ofc_per_rename_linked_client' : name ? 'clients' : null,
      };
    });
    return results;
  } catch {
    // Keep the request queue readable on a dependency outage; do not imply
    // unknown identity is the same as a successful no-match.
    return results.map((result, i) => refs[i].id || refs[i].line ? unresolved('unavailable') : result);
  }
}

function rowContainsSearchTokens(record, tokens) {
  const fields = record?.fields || {};
  const searchable = [fields.preferred_name, fields.line_display_name, fields.line_user_id]
    .map(normalizeAlias)
    .filter(Boolean);
  return tokens.length > 0 && tokens.every((token) => searchable.some((value) =>
    value.includes(token) || value.replace(/\s+/g, "").includes(token.replace(/\s+/g, ""))));
}

function authoritativeMatch(record, query) {
  const fields = record?.fields || {};
  const identityKey = clean(fields.identity_key);
  const sourceType = normalizeAlias(fields.source_type);
  const resolution = normalizeAlias(fields.resolution_status);
  const lookup = normalizeAlias(fields.session_lookup_status);
  const clientIds = linkIds(fields.linked_client);
  const perName = firstText(fields.preferred_name);
  const lineDisplay = firstText(fields.line_display_name);
  const lineUserId = firstText(fields.line_user_id);

  if (!identityKey.toLowerCase().startsWith("line_ofc_per_rename:")) return null;
  if (sourceType !== "line ofc staging" && sourceType !== "line_ofc_staging") return null;
  if (resolution !== "linked") return null;
  if (lookup !== "canonical ready" && lookup !== "canonical_ready") return null;
  if (clientIds.length !== 1 || !perName || !lineUserId) return null;

  const searchForms = querySearchForms(query);
  const q = searchForms[0];
  const qTokens = searchTokens(q);
  const aliases = [perName, lineDisplay, lineUserId].filter(Boolean);
  const normalizedPerName = normalizeAlias(perName);
  const normalizedAliases = aliases.map(normalizeAlias).filter(Boolean);
  const aliasTokens = new Set(aliases.flatMap(searchTokens));

  let quality = 0;
  // Only an exact Boss/Per rename is authoritative enough to collapse the
  // candidate set. An exact LINE display name must not hide other Per Rename
  // rows that share the same broad customer token.
  if (searchForms.some((form) => normalizedPerName === form ||
    normalizedPerName.replace(/\s+/g, "") === form.replace(/\s+/g, ""))) quality = 300;
  else if (qTokens.length && qTokens.every((token) => aliasTokens.has(token))) quality = 240;
  else if (searchForms.some((form) => normalizedAliases.some((alias) => alias.startsWith(form) || form.startsWith(alias)))) quality = 200;
  else if (searchForms.some((form) => normalizedAliases.some((alias) => form.length >= 3 && alias.includes(form)))) quality = 180;
  if (!quality) return null;

  const parsedRename = parsePerRenameDateSuffix(perName);
  return {
    record_id: clean(record?.id),
    quality,
    per_name: perName,
    per_name_base: parsedRename.base_name,
    per_name_date_label: parsedRename.date_label,
    per_name_date_iso: parsedRename.date_iso,
    per_name_date_ms: parsedRename.date_ms,
    line_display_name: lineDisplay,
    line_user_id: lineUserId,
    source_record_id: firstText(fields.source_record_id),
    owner_confirmed_at_ms: fields.confidence === "owner_confirmed"
      ? Date.parse(fields.last_synced_at || "") || 0
      : 0,
    client_ids: clientIds,
  };
}

async function fetchCanonicalClient(env, clientId) {
  const table = clean(env.AIRTABLE_TABLE_CLIENTS_ID || env.AIRTABLE_TABLE_CLIENTS) || DEFAULT_CLIENTS_TABLE;
  const response = await fetch(`${AIRTABLE_API}/${encodeURIComponent(env.AIRTABLE_BASE_ID)}/${encodeURIComponent(table)}/${encodeURIComponent(clientId)}`, {
    headers: { Authorization: `Bearer ${env.AIRTABLE_API_KEY}`, Accept: "application/json" },
  });
  if (response.status === 404) return null;
  if (!response.ok) throw new Error(`airtable_${table}_${response.status}`);
  const record = await response.json();
  if (record?.id !== clientId || !record.fields || typeof record.fields !== "object" || Array.isArray(record.fields)) {
    throw new Error("per_rename_canonical_client_invalid_response");
  }
  return record;
}

function toCanonicalPerRenameRecord(record, match, query) {
  const fields = record?.fields || {};
  const canonicalName = firstText(fields["Client Name (Display)"], fields["Client Name"], fields.mmd_client_name, fields.nickname, fields.username);
  const perName = match.per_name;
  return {
    client_id: record.id,
    member_id: "",
    member_email: firstText(fields["Contact Email"], fields.email),
    remembered_name: perName,
    current_line_rename: perName,
    per_rename: perName,
    per_rename_base_name: firstText(match.per_name_base, perName),
    per_rename_date_label: firstText(match.per_name_date_label),
    per_rename_date_iso: firstText(match.per_name_date_iso),
    member_since_candidate_iso: firstText(match.per_name_date_iso),
    per_rename_date_source: match.per_name_date_iso ? "per_rename_suffix" : "none",
    canonical_name: canonicalName,
    client_name: perName || canonicalName || query,
    aliases: unique([
      perName,
      match.line_display_name,
      fields.nickname,
      fields.mmd_client_name,
      fields["Client Name (Display)"],
      fields["Client Name"],
      fields.line_display_name,
      fields.username,
      fields.email,
      fields["Contact Email"],
      fields["Phone Number"],
      match.line_user_id,
    ]),
    matched_on: "per_rename",
    matched_value: perName,
    lookup_chain: ["pre_session_client_index", "per_rename", "canonical_client"],
    username: firstText(fields.username),
    phone: firstText(fields["Phone Number"]),
    package_code: "",
    tier: "",
    membership_status: "",
    purchased_history: "Canonical Client resolved from authoritative Per Rename identity",
    line_record_id: match.record_id,
    line_user_id: match.line_user_id,
    line_display_name: firstText(match.line_display_name, fields.line_display_name),
    legacy_tags: ["per_rename", "canonical_client_linked"],
    customer_telegram_username: firstText(fields.telegram_username),
    customer_telegram_status: "missing",
    confidence: 1,
    lineage_source: "line_ofc_per_rename_linked_client",
    entitlement_snapshot_source: "none",
    identity_status: "canonical_client_linked",
    manual_public_only: false,
    per_rename_authoritative: true,
    per_rename_source_record_id: match.source_record_id,
  };
}

function compareMatches(a, b) {
  if (b.quality !== a.quality) return b.quality - a.quality;
  // An owner-confirmed rename can correct the signup date backwards. Use the
  // recorded rename time for owner confirmations before ranking legacy rows.
  if (b.owner_confirmed_at_ms !== a.owner_confirmed_at_ms) return b.owner_confirmed_at_ms - a.owner_confirmed_at_ms;
  if ((b.per_name_date_ms || 0) !== (a.per_name_date_ms || 0)) {
    return (b.per_name_date_ms || 0) - (a.per_name_date_ms || 0);
  }
  return a.per_name.localeCompare(b.per_name, "th");
}

function lineageHeaders(source, state) {
  const headers = new Headers(source);
  headers.set("Content-Type", "application/json; charset=utf-8");
  headers.set("Cache-Control", "no-store, private, max-age=0");
  headers.set("X-MMD-Per-Rename-Search", state);
  headers.set("X-MMD-Per-Rename-Search-Version", PER_RENAME_CLIENT_SEARCH_VERSION);
  return headers;
}

function withSearchHeader(response, state) {
  const headers = new Headers(response.headers);
  headers.set("X-MMD-Per-Rename-Search", state);
  headers.set("X-MMD-Per-Rename-Search-Version", PER_RENAME_CLIENT_SEARCH_VERSION);
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

function isLookupPost(request) {
  try {
    return request.method.toUpperCase() === "POST" && normalizePath(new URL(request.url).pathname) === "/v1/admin/clients/lineage-lookup";
  } catch {
    return false;
  }
}

function requireStorage(env) {
  if (!env.AIRTABLE_API_KEY || !env.AIRTABLE_BASE_ID) throw new Error("per_rename_storage_not_ready");
}

function searchTokens(value) {
  return normalizeAlias(value).split(" ").map(clean).filter(Boolean);
}

function querySearchForms(value) {
  const normalized = normalizeAlias(value);
  if (!normalized) return [];
  // Strip before alias normalization: Thai vowel marks in คุณ are removed by
  // normalizeAlias, so matching that prefix after normalization never works.
  const prefixFree = normalizeAlias(clean(value).normalize("NFKC").replace(/^คุณ\s*/u, "")) || normalized;
  return [...new Set([prefixFree, prefixFree.replace(/\s+/g, ""), normalized, normalized.replace(/\s+/g, "")])];
}

function normalizeAlias(value) {
  return clean(value)
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}@._+]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function linkIds(value) {
  if (Array.isArray(value)) return value.map(clean).filter(Boolean);
  const one = clean(value);
  return one ? [one] : [];
}

function canonicalLineUserId(value) {
  const id = clean(value, 80);
  return /^U[0-9a-f]{32}$/i.test(id) ? id.toUpperCase() : "";
}

function canonicalClientLineConflict(record = {}, expectedLineUserId = "") {
  const expected = canonicalLineUserId(expectedLineUserId);
  if (!expected) return false;
  const fields = record?.fields || {};
  const observed = canonicalLineUserId(firstText(fields.line_user_id, fields["LINE User ID"]));
  return Boolean(observed && observed !== expected);
}

function firstText(...values) {
  for (const value of values) {
    if (Array.isArray(value)) {
      const found = value.find((item) => clean(item));
      if (found !== undefined) return clean(found);
    } else if (clean(value)) return clean(value);
  }
  return "";
}

function unique(values) {
  const out = [];
  const seen = new Set();
  for (const value of values || []) {
    const text = clean(value);
    const key = normalizeAlias(text);
    if (!text || !key || seen.has(key)) continue;
    seen.add(key);
    out.push(text);
  }
  return out;
}

function normalizePath(value) {
  const pathname = String(value || "/").replace(/\/{2,}/g, "/");
  return pathname.length > 1 ? pathname.replace(/\/+$/g, "") : pathname;
}

function pause(ms) {
  return ms > 0 ? new Promise((resolve) => setTimeout(resolve, ms)) : Promise.resolve();
}

function clean(value) {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    if ("name" in value) return String(value.name ?? "").trim();
    if ("value" in value) return String(value.value ?? "").trim();
  }
  return String(value ?? "").trim();
}

