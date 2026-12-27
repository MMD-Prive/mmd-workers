import assert from "node:assert/strict";
import test from "node:test";
import { prepareMyMmdCanonicalEntitlementContext } from "../src/my-mmd-canonical-entitlement-bridge.js";

const now = Date.UTC(2026, 11, 13, 12);
const memberId = "unit-member";

async function read(t, { seconds, overlap = false, delay = 0, mismatch = false, storeFailure = false }) {
  let clock = now;
  t.mock.method(Date, "now", () => clock);
  const deadline = now + seconds * 1000;
  const session = {
    line_user_id: "U" + "a".repeat(32), member_id: memberId, member_exists: true,
    expires_at: deadline,
    ...(overlap ? { read_grace_only: true, read_grace_expires_at: deadline, superseded_at: now } : {}),
  };
  const writes = [];
  const env = {
    LIFF_SESSION_SECRET: crypto.randomUUID(),
    MEMBER_STATUS_RESOLVER_SECRET: crypto.randomUUID(),
    LIFF_IDENTITY_KV: {
      async get(key) { return key.startsWith("liff:session:") ? { ...session } : null; },
      async put(key, value, { expirationTtl }) {
        writes.push({ key, session: JSON.parse(value), ttl: expirationTtl });
        if (storeFailure || !Number.isInteger(expirationTtl) || expirationTtl < 60) throw Error("KV rejected write");
      },
    },
    MEMBER_STATUS_RESOLVER: {
      async fetch() {
        clock += delay;
        return Response.json({ ok: true, data: {
          member_exists: true, member_id: mismatch ? "other" : memberId,
          profile: { tier: "Premium", membership_status: "active" },
        } });
      },
    },
  };
  const request = new Request("https://unit.invalid/api/member/app/membership", {
    headers: { cookie: "__Host-mmd_liff_session=unit-only" },
  });
  const result = await prepareMyMmdCanonicalEntitlementContext(request, env);
  return { result, writes, session };
}

for (const [seconds, ttl] of [[1, 60], [30, 60], [59, 60], [60, 60], [61, 61], [1800, 900]]) {
  test(`membership refresh with ${seconds}s left keeps the original deadline and uses ${ttl}s KV retention`, async t => {
    const { result, writes, session } = await read(t, { seconds, overlap: seconds <= 30 });
    assert.equal(result?.profileRefreshed, true);
    assert.equal(result.memberId, memberId);
    assert.equal(writes.length, 1);
    assert.match(writes[0].key, /^liff:session:/);
    assert.equal(writes[0].ttl, ttl);
    for (const key of ["expires_at", "read_grace_only", "read_grace_expires_at", "superseded_at"]) {
      assert.equal(writes[0].session[key], session[key]);
    }
  });
}

test("an expired read does not refresh a retained KV entry", async t => {
  const { result, writes } = await read(t, { seconds: 0, overlap: true });
  assert.equal(result, null);
  assert.equal(writes.length, 0);
});

test("a session that expires during the resolver read is never written back", async t => {
  const { result, writes } = await read(t, { seconds: 1, overlap: true, delay: 1000 });
  assert.deepEqual(result, { unavailable: true });
  assert.equal(writes.length, 0);
});

test("mismatched owners remain rejected without a write", async t => {
  const { result, writes } = await read(t, { seconds: 30, overlap: true, mismatch: true });
  assert.deepEqual(result, { unavailable: true });
  assert.equal(writes.length, 0);
});

test("a real store failure is never treated as a successful refresh", async t => {
  const { result } = await read(t, { seconds: 30, overlap: true, storeFailure: true });
  assert.deepEqual(result, { unavailable: true });
});
