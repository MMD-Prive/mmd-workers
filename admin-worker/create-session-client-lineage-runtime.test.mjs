import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

import {
  CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH,
  CREATE_SESSION_CLIENT_RECENT_PATH,
  handleCreateSessionClientLineageRequest,
  isCreateSessionClientLineageRequest,
} from "./src/create-session-client-lineage-runtime.js";

const here = dirname(fileURLToPath(import.meta.url));

test('assigned member host link alone is not customer identity or a historical alias', async () => {
  const saved = structuredClone(fixtures);
  const restore = installAirtableMock();
  try {
    fixtures.entitlements = [];
    fixtures.staging = [];
    fixtures.clients[0].fields = { 'Client Name': 'Customer A' };
    fixtures.members[0].fields = { 'Full Name': 'Different Host B', Clients: ['recClient1'], 'Membership Tier': 'Premium' };
    const response = await handleCreateSessionClientLineageRequest(authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
      method: 'POST', body: JSON.stringify({ query: 'Different Host B', canonical_only: true }),
    }), env);
    assert.equal(response.status, 200);
    assert.deepEqual((await response.json()).records, []);
    const direct = await handleCreateSessionClientLineageRequest(authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
      method: 'POST', body: JSON.stringify({ query: 'recClient1', canonical_only: true }),
    }), env);
    const record = (await direct.json()).records[0];
    assert.equal(record.client_name, 'Customer A');
    assert.ok(!record.member_id);
    assert.ok(!record.aliases?.includes('Different Host B'));
  } finally { Object.assign(fixtures, saved); restore(); }
});

for (const mode of [{ canonical_only: true }, { allow_manual_fallback: false }, { canonical_only: true, allow_manual_fallback: true }]) {
  test(`strict lookup returns no synthetic client: ${JSON.stringify(mode)}`, async () => {
    const restore = installAirtableMock();
    try {
      const response = await handleCreateSessionClientLineageRequest(authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
        method: "POST", body: JSON.stringify({ query: "unmatched person", ...mode }),
      }), env);
      const body = await response.json();
      assert.equal(response.status, 200);
      assert.deepEqual(body.records, []);
      assert.deepEqual(body.items, []);
      assert.equal(body.count, 0);
      assert.deepEqual(body.results, []);
      assert.equal(body.no_canonical_match, true);
      assert.equal(body.manual_fallback, false);
      assert.equal(body.canonical_only, true);
      assert.ok(!body.lineage_warnings.includes("manual_public_only_pending_reconcile"));
    } finally { restore(); }
  });
}

test("unmatched query never becomes a fabricated customer result", async () => {
  const restore = installAirtableMock();
  try {
    const response = await handleCreateSessionClientLineageRequest(authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
      method: "POST", body: JSON.stringify({ query: "unmatched person" }),
    }), env);
    const body = await response.json();
    assert.equal(body.manual_fallback, true);
    assert.deepEqual(body.records, []);
    assert.deepEqual(body.results, []);
    assert.deepEqual(body.items, []);
    assert.deepEqual(body.degraded_sources, []);
    assert.equal(body.line_candidates, undefined);
  } finally { restore(); }
});

test("canonical lookup resolves one exact Airtable Client record id", async () => {
  const restore = installAirtableMock();
  try {
    const response = await handleCreateSessionClientLineageRequest(authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
      method: "POST", body: JSON.stringify({ query: "recClient1", canonical_only: true }),
    }), env);
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.records.length, 1);
    assert.equal(body.records[0].client_id, "recClient1");
    assert.equal(body.records[0].matched_on, "client_id");
    assert.equal(body.records[0].matched_value, "recClient1");
    assert.equal(body.manual_fallback, false);
    assert.equal(body.canonical_only, true);
  } finally { restore(); }
});

test("short LINE names remain separate suggestions until explicitly linked", async () => {
  const restore = installAirtableMock();
  const original = fixtures.staging;
  fixtures.staging = [1, 2].map((n) => ({ id: `recVee${n}`, fields: {
    line_renamed_name: "ชื่อเก่า VIP", line_display_name: `วี ${n}`, line_user_id: `Uvee${n}`,
    review_status: "pending", line_tags_raw: "private note", parsed_membership_tier: "VIP",
  } }));
  try {
    const lookup = async (query) => (await handleCreateSessionClientLineageRequest(authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
      method: "POST", body: JSON.stringify({ query, canonical_only: true }),
    }), env)).json();
    const pending = await lookup("วี");
    assert.deepEqual(pending.records, []);
    assert.equal(pending.line_candidates.length, 2);
    for (const candidate of pending.line_candidates) {
      assert.equal(candidate.selectable, false);
      assert.equal(candidate.identity_status, "pending_client_link");
      assert.equal(candidate.client_id, undefined);
      assert.equal(candidate.line_tags_raw, undefined);
      assert.equal(candidate.parsed_membership_tier, undefined);
    }
    // Simulate an operator-approved link; lookup itself performs no mutation.
    fixtures.staging[0].fields.matched_client_id = "recClient1";
    const linked = await lookup("วี");
    assert.deepEqual((await lookup("ชื่อเก่า")).line_candidates || [], [], "the rename is not searched");
    assert.equal(linked.records[0].client_id, "recClient1");
    assert.equal(linked.records[0].remembered_name, "Per Premium");
    assert.equal(linked.line_candidates.length, 1);
    const calls = restore();
    assert.ok(calls.every((url) => url.hostname === "api.airtable.com"));
  } finally { fixtures.staging = original; restore(); }
});

const env = {
  AIRTABLE_API_KEY: "airtable-test",
  AIRTABLE_BASE_ID: "base-test",
  AIRTABLE_TABLE_CLIENTS_ID: "clients",
  AIRTABLE_TABLE_MEMBERS_ID: "members",
  AIRTABLE_TABLE_MEMBER_ENTITLEMENTS_ID: "entitlements",
  AIRTABLE_TABLE_LINE_OFC_CLIENT_IMPORT_STAGING_ID: "staging",
  INTERNAL_TOKEN: "internal-test",
};

const fixtures = {
  clients: [
    {
      id: "recClient1",
      createdTime: "2026-09-03T01:00:00.000Z",
      fields: {
        "Client Name": "Per Client",
        mmd_client_name: "Per Premium",
        username: "perclient",
        line_user_id: "U123",
        line_display_name: "Per LINE",
        telegram_username: "@perclient",
        email: "per@example.com",
        "Profile Photo": Array.from({ length: 9 }, (_, i) => ({
          id: `attClient${i + 1}`,
          url: `https://cdn.example/client-${i + 1}.jpg`,
          filename: `client-${i + 1}.jpg`,
        })),
      },
    },
  ],
  members: [
    {
      id: "recMember1",
      createdTime: "2026-08-01T01:00:00.000Z",
      fields: {
        "Full Name": "Per Member",
        "Contact Email": "per@example.com",
        "Membership Tier": "Premium",
        "Membership Status": "Active",
        member_id: "perpm",
        username: "perclient",
        telegram_username: "@perclient",
        Clients: ["recClient1"],
      },
    },
  ],
  entitlements: [
    {
      id: "recEnt1",
      createdTime: "2026-09-01T01:00:00.000Z",
      fields: {
        client: ["recClient1"],
        member: ["recMember1"],
        member_email: "per@example.com",
        line_user_id: "U123",
        package_code: "Premium",
        entitlement_level: "premium",
        member_lifecycle_status: "active",
        access_status: "active",
        telegram_access_status: "linked",
        expire_at: "2027-01-01T00:00:00.000Z",
        capability: "membership",
      },
    },
  ],
  staging: [
    {
      id: "recStage1",
      createdTime: "2026-08-31T01:00:00.000Z",
      fields: {
        import_id: "line-import-1",
        line_user_id: "U123",
        line_display_name: "Per LINE",
        line_renamed_name: "Old rename VIP",
        line_tags_raw: "#purchased,#mem2026",
        matched_client_id: "recClient1",
        review_status: "reviewed",
      },
    },
    {
      id: "recStageOnly",
      createdTime: "2026-09-02T01:00:00.000Z",
      fields: {
        import_id: "stage-only",
        line_user_id: "U-stage-only",
        line_display_name: "Staging Only",
        line_tags_raw: "#premium",
        review_status: "pending",
      },
    },
  ],
};

function authedRequest(path, init = {}) {
  return new Request(`https://admin-worker.internal${path}`, {
    ...init,
    headers: {
      Authorization: "Bearer internal-test",
      "Content-Type": "application/json",
      ...(init.headers || {}),
    },
  });
}

function installAirtableMock({ failTable = "" } = {}) {
  const original = globalThis.fetch;
  const calls = [];
  globalThis.fetch = async (input) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    calls.push(url);
    const table = decodeURIComponent(url.pathname.split("/").filter(Boolean).at(-1) || "");
    if (table === failTable) {
      return new Response(JSON.stringify({ error: "fixture_failure" }), {
        status: 422,
        headers: { "Content-Type": "application/json" },
      });
    }
    const records = fixtures[table] || [];
    return new Response(JSON.stringify({ records }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  };
  return () => {
    globalThis.fetch = original;
    return calls;
  };
}

test("query lookup reads independent Airtable sources concurrently", async () => {
  const source = await readFile(join(here, "src/create-session-client-lineage-runtime.js"), "utf8");
  const queryBlock = source.split("async function buildClientLineageRecords")[1].split("if (query) {")[1].split("} else {")[0];
  assert.match(queryBlock, /Promise\.all\(\[/);
  assert.match(queryBlock, /tables\.clients/);
  assert.match(queryBlock, /tables\.members/);
  assert.match(queryBlock, /tables\.entitlements/);
  assert.match(queryBlock, /tables\.lineStaging/);
});

test("route predicate covers only real lineage lookup and recent", () => {
  assert.equal(isCreateSessionClientLineageRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, "POST"), true);
  assert.equal(isCreateSessionClientLineageRequest(CREATE_SESSION_CLIENT_RECENT_PATH, "GET"), true);
  assert.equal(isCreateSessionClientLineageRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, "GET"), false);
  assert.equal(isCreateSessionClientLineageRequest("/v1/admin/models/search", "GET"), false);
});

test("lineage lookup returns canonical client enriched by member, entitlement and reviewed LINE staging", async () => {
  const restore = installAirtableMock();
  try {
    const response = await handleCreateSessionClientLineageRequest(
      authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
        method: "POST",
        body: JSON.stringify({ query: "Per Premium" }),
      }),
      env,
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-mmd-client-lineage"), "canonical-v3-remembered-name-first");
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.records.length, 1);
    assert.deepEqual(body.results, body.records);
    assert.deepEqual(body.degraded_sources, body.lineage_warnings);
    assert.equal(body.no_canonical_match, false);
    const record = body.records[0];
    assert.equal(record.client_id, "recClient1");
    assert.equal(record.member_id, "perpm");
    assert.equal(record.profile_photos.length, 8);
    assert.equal(record.profile_image_url, "https://cdn.example/client-1.jpg");
    assert.equal(record.profile_photos.at(-1), "https://cdn.example/client-8.jpg");
    assert.equal(record.remembered_name, "Per Premium");
    assert.equal(record.canonical_name, "Per Client");
    assert.equal(record.client_name, "Per Premium");
    assert.equal(record.matched_on, "owner_client_name");
    assert.equal(record.line_user_id, "U123");
    assert.equal(record.package_code, "Premium");
    assert.equal(record.tier, "premium");
    assert.equal(record.membership_status, "active");
    assert.equal(record.customer_telegram_status, "linked");
    assert.deepEqual(record.legacy_tags, ["#purchased", "#mem2026"]);
    assert.equal(record.entitlement_snapshot_source, "member_entitlements_display_only");
    assert.equal(body.records.some((item) => item.client_name === "Staging Only"), false);
    assert.deepEqual(body.lineage_warnings, []);
  } finally {
    restore();
  }
});

test("recent lineage enriches cards with the owner's own name for them before canonical name", async () => {
  const restore = installAirtableMock();
  try {
    const response = await handleCreateSessionClientLineageRequest(
      authedRequest(CREATE_SESSION_CLIENT_RECENT_PATH, { method: "GET" }),
      env,
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.records.length, 1);
    assert.deepEqual(body.results, body.records);
    assert.equal(body.no_canonical_match, false);
    assert.equal(body.records[0].client_id, "recClient1");
    assert.equal(body.records[0].remembered_name, "Per Premium");
    assert.equal(body.records[0].canonical_name, "Per Client");
    assert.equal(body.records[0].client_name, "Per Premium");
    const calls = restore();
    const stagingCall = calls.find((url) => decodeURIComponent(url.pathname).endsWith("/staging"));
    assert.ok(stagingCall, "recent clients still read LINE staging for contact details");
    assert.match(stagingCall.searchParams.get("filterByFormula") || "", /recClient1|u123/i);
  } catch (error) {
    restore();
    throw error;
  }
});

test("optional LINE staging failure does not make canonical Find Client fail", async () => {
  const restore = installAirtableMock({ failTable: "staging" });
  try {
    const response = await handleCreateSessionClientLineageRequest(
      authedRequest(CREATE_SESSION_CLIENT_LINEAGE_LOOKUP_PATH, {
        method: "POST",
        body: JSON.stringify({ query: "Per Client" }),
      }),
      env,
    );
    const body = await response.json();
    assert.equal(response.status, 200);
    assert.equal(body.ok, true);
    assert.equal(body.records.length, 1);
    assert.equal(body.records[0].client_id, "recClient1");
    assert.match(body.lineage_warnings.join(" "), /line_staging:airtable_staging_422/);
  } finally {
    restore();
  }
});

test("lineage runtime fails closed without internal authorization", async () => {
  const original = globalThis.fetch;
  let called = false;
  globalThis.fetch = async () => {
    called = true;
    return new Response("{}", { status: 200 });
  };
  try {
    const response = await handleCreateSessionClientLineageRequest(
      new Request(`https://admin-worker.internal${CREATE_SESSION_CLIENT_RECENT_PATH}`),
      env,
    );
    assert.equal(response.status, 401);
    assert.equal(called, false);
  } finally {
    globalThis.fetch = original;
  }
});

test("active composed worker wires lineage before studio fallback", async () => {
  const source = await readFile(join(here, "src/studio-telegram-worker.js"), "utf8");
  assert.match(source, /isCreateSessionClientLineageRequest\(path, method\)/);
  assert.match(source, /handleCreateSessionClientLineageRequest\(request, env\)/);
  assert.ok(
    source.indexOf("isCreateSessionClientLineageRequest(path, method)") < source.indexOf("studioWorker.fetch(request, env, ctx)"),
    "lineage handler must run before the legacy fallback",
  );
});


