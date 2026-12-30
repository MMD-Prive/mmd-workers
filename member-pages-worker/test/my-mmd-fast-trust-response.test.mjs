import test from "node:test";
import assert from "node:assert/strict";
import { applyMyMmdFastTrustResponse, recordMyMmdAcceptanceEvidence } from "../src/my-mmd-fast-trust-response.js";

const SECRET = "s".repeat(64);
const TOKEN = "fast-trust-session-token";
const LINE_ID = `U${"b".repeat(32)}`;

async function hmacHex(secret, value) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const digest = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function makeEnv(rename, { canonicalClient = false, airtableStatus = 200 } = {}) {
  const hash = await hmacHex(SECRET, `session:${TOKEN}`);
  return {
    LIFF_SESSION_SECRET: SECRET,
    LIFF_IDENTITY_KV: {
      async get(key, format) {
        assert.equal(format, "json");
        if (key !== `liff:session:${hash}`) return null;
        return {
          line_user_id: LINE_ID,
          member_exists: true,
          expires_at: Date.now() + 60_000,
        };
      },
    },
    AIRTABLE_API_KEY: "test",
    AIRTABLE_BASE_ID: "appTest",
    AIRTABLE_HTTP: {
      async fetch(request) {
        const url = new URL(request.url);
        assert.equal(decodeURIComponent(url.pathname.split("/").pop()), "MMD — LINE OFC Client Import Staging");
        assert.equal(url.searchParams.get("filterByFormula"), `{LINE User ID}='${LINE_ID}'`);
        if (airtableStatus !== 200) {
          return Response.json({ error: { type: "TEST_FAILURE" } }, { status: airtableStatus });
        }
        return Response.json({
          records: [{
            id: "recFastTrust",
            fields: {
              "LINE User ID": LINE_ID,
              "Current LINE Rename": rename,
              ...(canonicalClient ? { "Canonical Client": [{ id: "recCanonicalClient" }] } : {}),
            },
          }],
        });
      },
    },
  };
}

function request(path) {
  return new Request(`https://mmdbkk.com${path}`, {
    method: "GET",
    headers: { cookie: `__Host-mmd_liff_session=${TOKEN}` },
  });
}

test("a rename ending in VIP, SVIP or Black Card never changes what the member sees", async () => {
  for (const rename of ["โจ VIP", "คิว - SVIP -", "โป้ BlackCard"]) {
    const env = await makeEnv(rename);
    for (const [path, original] of [
      ["/api/member/app/dashboard", { membership: { level: "unknown", levelVerified: false, status: "checking", access: "checking", lifecycle: "new" }, lifecycle: "new" }],
      ["/api/member/dashboard", { ok: true, data: { member: { tier: { value: null, status: "checking" }, membership_status: { value: null, status: "checking" } } } }],
      ["/member/api/liff/profile", { ok: true, data: { tier: "Member", membership_status: "checking" } }],
    ]) {
      const patched = await applyMyMmdFastTrustResponse(request(path), Response.json(original), env);
      assert.deepEqual(await patched.json(), original);
      assert.equal(patched.headers.get("x-mmd-fast-trust"), null);
    }
  }
});



test("known canonical Client never falls through to Guest/signup while membership recovery is pending", async () => {
  const env = await makeEnv("ลูกค้า Premium", { canonicalClient: true });
  const response = Response.json({
    state: "resolved",
    membership: {
      level: "guest",
      levelVerified: false,
      status: "checking",
      access: "checking",
      lifecycle: "new",
      nextAction: { kind: "signup", label: "สมัครสมาชิก", url: "/pay/membership" },
    },
    lifecycle: "new",
    nextAction: { kind: "signup", label: "สมัครสมาชิก", url: "/pay/membership" },
  });

  const patched = await applyMyMmdFastTrustResponse(request("/api/member/app/dashboard"), response, env);
  const body = await patched.json();

  assert.equal(body.state, "checking");
  assert.equal(body.membership.level, "unknown");
  assert.equal(body.membership.levelVerified, false);
  assert.equal(body.membership.lifecycle, "checking");
  assert.equal(body.lifecycle, "checking");
  assert.equal(body.nextAction.kind, "checking");
  assert.doesNotMatch(JSON.stringify(body), /"kind":"signup"/);
  assert.equal(patched.headers.get("x-mmd-member-resolution-guard"), "known_client_resolution_pending");
});

test("Fast Trust source failure fails neutral instead of showing Guest/signup", async () => {
  const env = await makeEnv("", { airtableStatus: 422 });
  const response = Response.json({
    state: "resolved",
    membership: {
      level: "guest",
      levelVerified: false,
      status: "checking",
      access: "checking",
      lifecycle: "new",
      nextAction: { kind: "signup", label: "สมัครสมาชิก", url: "/pay/membership" },
    },
    lifecycle: "new",
    nextAction: { kind: "signup", label: "สมัครสมาชิก", url: "/pay/membership" },
  });

  const patched = await applyMyMmdFastTrustResponse(request("/api/member/app/dashboard"), response, env);
  const body = await patched.json();

  assert.equal(body.state, "checking");
  assert.equal(body.membership.level, "unknown");
  assert.equal(body.membership.lifecycle, "checking");
  assert.equal(body.nextAction.kind, "checking");
  assert.equal(patched.headers.get("x-mmd-member-resolution-guard"), "fast_trust_source_unavailable");
  assert.equal(patched.headers.get("x-mmd-fast-trust-lookup"), "unavailable");
});

test("successful lookup with no canonical Client and no protected marker may remain a real Guest/new signup", async () => {
  const env = await makeEnv("ลูกค้าใหม่");
  const original = {
    state: "resolved",
    membership: {
      level: "guest",
      levelVerified: false,
      status: "checking",
      access: "checking",
      lifecycle: "new",
      nextAction: { kind: "signup", label: "สมัครสมาชิก", url: "/pay/membership" },
    },
    lifecycle: "new",
    nextAction: { kind: "signup", label: "สมัครสมาชิก", url: "/pay/membership" },
  };
  const patched = await applyMyMmdFastTrustResponse(
    request("/api/member/app/dashboard"),
    Response.json(original),
    env,
  );
  assert.deepEqual(await patched.json(), original);
  assert.equal(patched.headers.get("x-mmd-member-resolution-guard"), null);
});

test("non trusted rename leaves response unchanged", async () => {
  const env = await makeEnv("ลูกค้า Premium");
  const original = { membership: { level: "unknown", levelVerified: false, status: "checking", access: "checking" } };
  const response = Response.json(original);
  const patched = await applyMyMmdFastTrustResponse(request("/api/member/app/membership"), response, env);
  assert.deepEqual(await patched.json(), original);
  assert.equal(patched.headers.get("x-mmd-fast-trust"), null);
});


test("Fast Trust cannot override fresh canonical grace or a blocked member", async () => {
  const env = await makeEnv("โจ SVIP");
  for (const status of ["blocked", "suspended", "revoked", "expired", "pending_review", "grace"]) {
    const original = { level: "vip", status, access: "restricted" };
    const response = Response.json(original, { headers: status === "grace" ? { "x-mmd-member-display-authority": "my_mmd_entitlement_resolver_v1" } : {} });
    const patched = await applyMyMmdFastTrustResponse(request("/api/member/app/membership"), response, env);
    assert.deepEqual(await patched.json(), original);
  }
});


test("canary matrix preserves resolved Standard and Premium members", async () => {
  for (const level of ["standard", "premium"]) {
    const env = await makeEnv("ลูกค้า " + level, { canonicalClient: true });
    const original = {
      state: "resolved",
      membership: {
        level,
        levelVerified: true,
        status: "active",
        access: "granted",
        lifecycle: "active",
        nextAction: { kind: "none", label: null, url: null },
      },
      lifecycle: "active",
      nextAction: { kind: "none", label: null, url: null },
    };
    const response = Response.json(original, {
      headers: { "x-mmd-member-display-authority": "my_mmd_entitlement_resolver_v1" },
    });
    const patched = await applyMyMmdFastTrustResponse(request("/api/member/app/dashboard"), response, env);
    assert.deepEqual(await patched.json(), original);
  }
});

test("canary matrix preserves resolved Public Member, Elite and Red Card", async () => {
  for (const level of ["member", "elite", "red_card"]) {
    const env = await makeEnv("ลูกค้า " + level, { canonicalClient: true });
    const original = {
      state: "resolved",
      membership: {
        level,
        levelVerified: true,
        status: "active",
        access: "granted",
        lifecycle: "active",
        nextAction: { kind: "none", label: null, url: null },
      },
      lifecycle: "active",
      nextAction: { kind: "none", label: null, url: null },
    };
    const response = Response.json(original, {
      headers: { "x-mmd-member-display-authority": "my_mmd_entitlement_resolver_v1" },
    });
    const patched = await applyMyMmdFastTrustResponse(request("/api/member/app/dashboard"), response, env);
    assert.deepEqual(await patched.json(), original);
  }
});


test("acceptance evidence is HMAC-pseudonymous and stores no LINE id or session token", async () => {
  let stored = null;
  const env = {
    LIFF_SESSION_SECRET: SECRET,
    LIFF_IDENTITY_KV: {
      async put(key, value, options) {
        stored = { key, value: JSON.parse(value), options };
      },
    },
  };
  const out = await recordMyMmdAcceptanceEvidence(env, LINE_ID, {
    tier: "svip",
    historyState: "recovery_pending",
  }, "/api/member/app/dashboard");

  assert.equal(out.ok, true);
  assert.match(out.evidenceId, /^mmdacc_[a-f0-9]{24}$/);
  assert.match(stored.key, /^ops:my-mmd:acceptance:[a-f0-9]{24}$/);
  assert.equal(stored.value.tier, "svip");
  assert.equal(stored.value.contains_raw_line_id, false);
  assert.equal(stored.value.contains_session_token, false);
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(LINE_ID));
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(TOKEN));
  assert.equal(stored.options.expirationTtl, 60 * 60 * 24 * 30);
});


test("canonical entitlement success also records production acceptance evidence", async () => {
  const env = await makeEnv("คุณเชน SVIP", { canonicalClient: true });
  let stored = null;
  env.LIFF_IDENTITY_KV.put = async (key, value, options) => {
    stored = { key, value: JSON.parse(value), options };
  };
  const response = Response.json({
    state: "resolved",
    membership: {
      level: "svip",
      levelVerified: true,
      status: "active",
      access: "granted",
      lifecycle: "active",
      nextAction: { kind: "care_back_wish", label: "อวยพร MMD · รับ CARE BACK", url: "/promotion/6-years-care-back/wish" },
    },
    lifecycle: "active",
  }, {
    headers: { "x-mmd-member-display-authority": "my_mmd_entitlement_resolver_v1" },
  });

  const out = await applyMyMmdFastTrustResponse(request("/api/member/app/dashboard"), response, env);
  const body = await out.json();

  assert.equal(body.membership.level, "svip");
  assert.match(out.headers.get("x-mmd-acceptance-evidence") || "", /^mmdacc_[a-f0-9]{24}$/);
  assert.equal(stored.value.tier, "svip");
  assert.equal(stored.value.tier_source, "my_mmd_entitlement_resolver_v1");
  assert.equal(stored.value.history_state, "canonical_resolved");
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(LINE_ID));
  assert.doesNotMatch(JSON.stringify(stored), new RegExp(TOKEN));
});
