const BASE_ID = "app_auth_staging_fixture";

const ENTITLEMENT_ID = "recStagePrivate01";

const FIXTURES = Object.freeze({
  current: {
    lineUserId: "U00000000000000000000000000000001",
    memberId: "MMD-STAGING-CURRENT-01",
    email: "care-back-current@example.invalid",
    displayName: "สมาชิกปัจจุบัน · STAGING",
  },
  returning: {
    lineUserId: "U00000000000000000000000000000002",
    memberId: "MMD-STAGING-RETURNING-01",
    email: "care-back-returning@example.invalid",
    displayName: "สมาชิกเก่า · STAGING",
  },
});

function json(payload, status = 200) {
  return new Response(JSON.stringify(payload), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}

function fixtureFromFormula(formula = "") {
  for (const fixture of Object.values(FIXTURES)) {
    if (formula.includes(fixture.lineUserId) || formula.toLowerCase().includes(fixture.email.toLowerCase())) return fixture;
  }
  return null;
}

function members(fixture) {
  if (!fixture) return [];
  return [{
    id: fixture === FIXTURES.current ? "recStageCurrent01" : "recStageReturn01",
    fields: {
      line_id: fixture.lineUserId,
      member_id: fixture.memberId,
      "MMD — Member Entitlements": fixture === FIXTURES.current ? [ENTITLEMENT_ID] : [],
      "Full Name (Display)": fixture.displayName,
      "Contact Email": fixture.email,
    },
  }];
}

function packages(fixture) {
  if (fixture === FIXTURES.current) {
    return [{ fields: {
      member_email: fixture.email,
      package_code: "premium",
      status: "active",
      created_at: "2026-08-01T00:00:00.000Z",
      start_date: "2026-08-01",
      end_date: "2027-01-31",
      duration_days: 184,
    } }];
  }
  if (fixture === FIXTURES.returning) {
    return [{ fields: {
      member_email: fixture.email,
      package_code: "standard",
      status: "expired",
      created_at: "2025-01-01T00:00:00.000Z",
      start_date: "2025-01-01",
      end_date: "2026-01-31",
      duration_days: 396,
    } }];
  }
  return [];
}

function points(fixture) {
  if (fixture !== FIXTURES.current) return [];
  return [{ fields: {
    member_email: fixture.email,
    points: 25,
    transaction_status: "posted",
    posted_at: "2026-08-15T02:00:00.000Z",
    created_at: "2026-08-15T02:00:00.000Z",
    idempotency_key: "stage-points-current-01",
  } }];
}

function sessions(fixture) {
  if (fixture !== FIXTURES.current) return [];
  return [{ fields: {
    line_user_id: fixture.lineUserId,
    email: fixture.email,
    job_date: "2026-08-20",
    job_type: "Staging Session",
    "Session Status": "Completed",
  } }];
}

function payments(fixture) {
  if (fixture !== FIXTURES.current) return [];
  return [{ fields: {
    "Member Email": fixture.email,
    "Payment Status": "paid",
    "Verification Status": "verified",
    "Payment Date": "2026-08-01",
    "Created At": "2026-08-01T00:00:00.000Z",
    "Updated At": "2026-08-01T00:00:00.000Z",
  } }];
}

// Archive-only synthetic fixture session. The normal staging member reader
// remains read-only. No external network, credentials, or real record IDs.
export function createArchiveFixtureSession() {
  const traceTable = "tblPpkRvqCoTKVlzj";
  const syncTable = "tbl2yGlf8XyswZ0Yw";
  const accessTable = "System — Access Log";
  const rows = new Map([
    ["rec00000000000001", { id: "rec00000000000001", createdTime: "2026-12-01T00:00:00Z",
      fields: { trace_status: "completed", handler_status: 200, retention_expires_at: "2026-12-08T00:00:00Z" } }],
    ["rec00000000000002", { id: "rec00000000000002", createdTime: "2026-12-01T00:00:00Z",
      fields: { trace_status: "completed", handler_status: 401, retention_expires_at: "2026-12-08T00:00:00Z" } }],
    ["rec00000000000003", { id: "rec00000000000003", createdTime: "2026-12-01T00:00:00Z",
      fields: { trace_status: "ingress_captured", retention_expires_at: "2026-12-08T00:00:00Z" } }],
    ["rec00000000000004", { id: "rec00000000000004", createdTime: "2026-12-01T00:00:00Z",
      fields: { trace_status: "completed", handler_status: 200, retention_expires_at: "2099-01-01T00:00:00Z" } }],
  ]);
  const counts = { lineCalls: 0, writes: 0, reads: 0, deletes: 0 };
  function eligible(row, cutoff) {
    const f = row.fields;
    return f.trace_status === "completed" && f.handler_status === 200 &&
      !f.safe_error && Date.parse(f.retention_expires_at) < cutoff;
  }
  const airtable = { async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("authorization") !== "Bearer synthetic-only" ||
        url.hostname !== "api.airtable.com") return json({ error: "fixture_denied" }, 403);
    const parts = url.pathname.split("/").filter(Boolean).map(decodeURIComponent);
    if (parts.length !== 3 || parts[0] !== "v0" || parts[1] !== BASE_ID)
      return json({ error: "fixture_denied" }, 403);
    const table = parts[2];
    if (request.method === "POST" && [syncTable, accessTable].includes(table)) {
      const body = await request.json().catch(() => null);
      if (body?.records?.length !== 1 || !body.records[0].fields) return json({ error: "invalid_fixture" }, 400);
      counts.writes++;
      return json({ records: [{ id: "rec" + String(100 + counts.writes).padStart(14, "0") }] });
    }
    if (table !== traceTable) return json({ error: "fixture_denied" }, 403);
    if (request.method === "GET") {
      const formula = url.searchParams.get("filterByFormula") || "";
      let found;
      if (formula.startsWith("OR(RECORD_ID()=")) {
        const ids = [...formula.matchAll(/RECORD_ID\(\)="(rec[0-9]{14})"/g)].map(m => m[1]);
        found = ids.map(id => rows.get(id)).filter(Boolean);
      } else {
        const date = formula.match(/DATETIME_PARSE\("([^"]+)"\)/)?.[1];
        const cutoff = Date.parse(date);
        if (!formula.startsWith('AND({trace_status}="completed",{handler_status}=200,NOT({safe_error})') ||
            !Number.isFinite(cutoff)) return json({ error: "unsupported_fixture_filter" }, 400);
        found = [...rows.values()].filter(row => eligible(row, cutoff));
      }
      counts.reads++;
      return json({ records: found });
    }
    if (request.method === "DELETE") {
      const ids = url.searchParams.getAll("records[]");
      // Only the one known expired success fixture is deletable.
      if (ids.length !== 1 || ids[0] !== "rec00000000000001" || !rows.has(ids[0]))
        return json({ error: "fixture_delete_denied" }, 403);
      rows.delete(ids[0]);
      counts.deletes++;
      return json({ records: ids.map(id => ({ id, deleted: true })) });
    }
    return json({ error: "fixture_denied" }, 403);
  }};
  const line = { async fetch(request) {
    const url = new URL(request.url);
    if (request.headers.get("authorization") !== "Bearer synthetic-only" ||
        request.method !== "GET" || url.origin !== "https://api.line.me" ||
        url.pathname !== "/v2/bot/followers/ids") return json({ error: "fixture_denied" }, 403);
    counts.lineCalls++;
    return json({ message: "unsupported synthetic OA" }, 403);
  }};
  return { airtable, line, counts, remaining: () => [...rows.keys()] };
}

export default {
  async fetch(request) {
    if (request.method !== "GET") return json({ error: "method_not_allowed" }, 405);
    const url = new URL(request.url);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length < 3 || parts[0] !== "v0" || parts[1] !== BASE_ID) return json({ error: "not_found" }, 404);

    const table = decodeURIComponent(parts.slice(2).join("/"));
    const formula = url.searchParams.get("filterByFormula") || "";
    const fixture = fixtureFromFormula(formula);
    if (table.startsWith("Members/")) {
      const row = Object.values(FIXTURES).flatMap(members).find(item => "Members/" + item.id === table);
      return row ? json(row) : json({ error: "fixture_missing" }, 404);
    }
    if (table === "MMD — Member Entitlements") {
      if (formula !== 'OR(RECORD_ID()="' + ENTITLEMENT_ID + '")') return json({ error: "fixture_missing" }, 404);
      return json({ records: [{ id: ENTITLEMENT_ID, fields: {
        member: [members(FIXTURES.current)[0].id],
        capability: "private_premium",
        access_status: "active",
        member_lifecycle_status: "active",
        start_at: "2026-01-01T00:00:00Z",
        expire_at: "2099-01-01T00:00:00Z",
      } }] });
    }
    let records;
    if (table === "Members") records = members(fixture);
    else if (table === "member_packages") records = packages(fixture);
    else if (table === "MMD — Points Ledger") records = points(fixture);
    else if (table === "Sessions") records = sessions(fixture);
    else if (table === "Payments") records = payments(fixture);
    else return json({ error: "unknown_fixture_table" }, 404);

    return json({ records });
  },
};
