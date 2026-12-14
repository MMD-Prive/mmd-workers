import assert from "node:assert/strict";
import test from "node:test";
import { createR5OriginalApi } from "../src/r5-original-api.js";

const origin = "https://mmdbkk.com";
const profilePath = "/v1/model/profile";
const currentPath = "/v1/model/session/current";
const model = {
  id: "recSyntheticA", working_name: "Synthetic model",
  height_cm: null, weight_kg: null, languages: [], skills_summary: "", experience_summary: "",
  available_now: false, availability_status: "",
};
const session = {
  session_id: "session_A", state: "confirmed", model_work_lane: "public_model",
  payout_terms: { money_lane: "public_model" }, allowed_actions: ["start_travel"], pay_model_thb: 12000,
};
const completeProfile = () => ({ ok: true, model: { ...model } });
const deferred = () => {
  let resolve;
  const promise = new Promise(done => { resolve = done; });
  return { promise, resolve };
};
function backend(responses, options = {}) {
  const calls = [];
  const api = createR5OriginalApi({
    origin, ...options,
    fetcher: async (path, init) => {
      calls.push({ path, init });
      assert.ok(responses.length, "an unexpected backend write or read was attempted");
      const next = responses.shift();
      return typeof next === "function" ? next(path, init) : next;
    },
  });
  return { ...api, calls };
}
const rejectsCode = (promise, status, code, backendUnavailable) => assert.rejects(promise, error => {
  assert.equal(error.status, status);
  assert.equal(error.code, code);
  assert.equal(error.unauthorized, status === 401 || status === 403);
  if (backendUnavailable !== undefined) assert.equal(error.backendUnavailable, backendUnavailable);
  return true;
});
// This is the retained pc catch condition, including its code-only second arm.
const oldWouldShowEmpty = error => error.status === 404 && !error.backendUnavailable ||
  error.status === 404 && error.code === "session_not_found";

test("incomplete or mistyped canonical profiles never unlock PATCH", async () => {
  const fields = ["height_cm", "weight_kg", "languages", "skills_summary", "experience_summary", "available_now", "availability_status"];
  const invalid = fields.map(field => {
    const value = { ...model };
    delete value[field];
    return value;
  });
  invalid.push(...[
    { id: "guess" }, { height_cm: "180" }, { weight_kg: [] }, { languages: ["guessed"] },
    { skills_summary: null }, { experience_summary: false }, { available_now: "true" }, { availability_status: null },
  ].map(patch => ({ ...model, ...patch })));
  for (const value of invalid) {
    const api = backend([Response.json({ ok: true, model: value })]);
    await rejectsCode(api.request(profilePath), 503, "model_profile_unavailable", true);
    await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 409, "model_profile_read_required", true);
    assert.equal(api.calls.length, 1);
  }
});

test("legitimate null numbers and empty fields survive the original unwrap unchanged and enable a save", async () => {
  const saved = { ...model, height_cm: 180, languages: ["thai", "english"], skills_summary: "Saved" };
  const api = backend([Response.json({ data: completeProfile() }), Response.json({ ok: true, model: saved })]);
  assert.deepEqual(await api.request(profilePath), completeProfile());
  const body = JSON.stringify({ height_cm: 180, skills_summary: "Saved" });
  assert.deepEqual(await api.request(profilePath, { method: "PATCH", body }), { ok: true, model: saved });
  assert.equal(api.calls[1].init.body, body);
  assert.equal(api.calls[1].init.headers.get("Content-Type"), "application/json");
  assert.equal(api.calls[1].init.method, "PATCH");
});

test("profile errors and partial save responses revoke readiness until another complete read", async () => {
  for (const response of [
    Response.json({ ok: false, error: "model_session_expired" }, { status: 401 }),
    Response.json({ ok: true, model }, { status: 202 }),
    Response.json({ ok: false, data: completeProfile() }),
    Response.json({ ok: true, model: { id: model.id } }),
  ]) {
    const api = backend([Response.json(completeProfile()), response, Response.json(completeProfile()), Response.json(completeProfile())]);
    await api.request(profilePath);
    await assert.rejects(api.request(profilePath));
    await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 409, "model_profile_read_required");
    assert.equal(api.calls.length, 2);
    await api.request(profilePath);
    await api.request(profilePath, { method: "PATCH", body: "{}" });
  }
  const api = backend([Response.json(completeProfile()), Response.json({ ok: true, model: { id: model.id } })]);
  await api.request(profilePath);
  await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 503, "model_profile_unavailable");
  await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 409, "model_profile_read_required");
  assert.equal(api.calls.length, 2);
});

test("identity changes clear writes and pending results before the original cache can receive them", async () => {
  const oldSession = deferred();
  let changes = 0;
  const api = backend([
    Response.json(completeProfile()), () => oldSession.promise,
    Response.json({ ok: true, model: { ...model, id: "recSyntheticB" } }),
  ], { onIdentityChange: () => { changes++; } });
  await api.request(profilePath);
  const stale = api.request(currentPath);
  const staleRejected = rejectsCode(stale, 401, "model_identity_cleared");
  await rejectsCode(api.request(profilePath), 401, "model_identity_changed");
  await staleRejected;
  assert.equal(changes, 1);
  assert.equal(api.calls[1].init.signal.aborted, true);
  oldSession.resolve(Response.json({ ok: true, session }));
  await new Promise(resolve => setImmediate(resolve));
  await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 409, "model_profile_read_required");
  assert.equal(api.calls.length, 3);
});

test("clear also rejects a late profile body even when the transport ignores abort", async () => {
  let body;
  const response = new Response(new ReadableStream({ start(controller) { body = controller; } }));
  const api = backend([response]);
  const reading = api.request(profilePath);
  const rejected = rejectsCode(reading, 401, "model_identity_cleared");
  await Promise.resolve();
  api.clear();
  await rejected;
  body.enqueue(new TextEncoder().encode(JSON.stringify(completeProfile())));
  body.close();
  await new Promise(resolve => setImmediate(resolve));
  await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 409, "model_profile_read_required");
  assert.equal(api.calls.length, 1);
});

test("a stale profile read cannot revoke readiness established by a newer complete read", async () => {
  const oldProfile = deferred();
  const api = backend([() => oldProfile.promise, Response.json(completeProfile()), Response.json(completeProfile())]);
  const stale = api.request(profilePath);
  const staleRejected = rejectsCode(stale, 401, "model_identity_cleared");
  await api.request(profilePath);
  oldProfile.resolve(Response.json(completeProfile()));
  await staleRejected;
  await api.request(profilePath, { method: "PATCH", body: "{}" });
  assert.equal(api.calls.length, 3);
});

test("current jobs preserve backend Public and SĪGIL fields and honor the selected session", async () => {
  for (const lane of ["public_model", "private_model"]) {
    const payload = { ok: true, session: { ...session, model_work_lane: lane, payout_terms: { money_lane: lane }, extra_authoritative_field: "retained" } };
    const api = backend([Response.json(payload)], { getSessionId: () => session.session_id });
    assert.deepEqual(await api.request(currentPath), payload);
    assert.equal(api.calls[0].path, currentPath + "?session_id=session_A");
  }
  const mismatch = backend([Response.json({ ok: true, session })], { getSessionId: () => "session_B" });
  await rejectsCode(mismatch.request(currentPath), 409, "current_session_mismatch");
  for (const selected of ["", "a/b", "x".repeat(161), ["session_A", "session_B"]]) {
    const api = backend([], { getSessionId: () => selected });
    await rejectsCode(api.request(currentPath), 400, "invalid_session_id");
    assert.equal(api.calls.length, 0);
  }
  const api = backend([], { getSessionId: () => "session_A" });
  for (const suffix of ["?session_id=session_B", "?session_id=session_A&session_id=session_A"]) {
    await rejectsCode(api.request(currentPath + suffix), 400, "invalid_session_id");
  }
});

test("missing or mixed lane, action, state and pay contracts never reach the original normalizer", async () => {
  for (const patch of [
    { session_id: "bad/id" }, { model_work_lane: null }, { model_work_lane: "sigil" },
    { payout_terms: { money_lane: "private_model" } }, { payout_terms: [] },
    { allowed_actions: null }, { allowed_actions: [1] }, { pay_model_thb: "12000" },
    { pay_model_thb: -1 }, { state: "", normalized_state: "" },
  ]) {
    const api = backend([Response.json({ ok: true, session: { ...session, ...patch } })]);
    await rejectsCode(api.request(currentPath), 409, "current_session_review_required");
  }
});

test("only known JSON no-job 404s satisfy the original empty-state catch", async () => {
  for (const code of ["session_not_found", "active_session_not_found"]) {
    const api = backend([Response.json({ ok: false, error: code }, { status: 404 })]);
    await assert.rejects(api.request(currentPath), error => {
      assert.equal(error.code, code);
      assert.equal(oldWouldShowEmpty(error), true);
      return true;
    });
  }
  for (const response of [
    Response.json({ ok: false, error: "route_not_found" }, { status: 404 }),
    new Response("<html>unavailable</html>", { status: 404, headers: { "content-type": "text/html" } }),
    new Response(JSON.stringify({ error: "session_not_found" }), { status: 404, headers: { "content-type": "text/html" } }),
    Response.json({ ok: true, session }, { status: 202 }),
    Response.json({ ok: false, error: "session_not_found" }, { status: 403 }),
    Response.json({ ok: false, error: "session_not_found" }, { status: 409 }),
    Response.json({ ok: false, session }),
  ]) {
    const api = backend([response]);
    await assert.rejects(api.request(currentPath), error => {
      assert.equal(oldWouldShowEmpty(error), false);
      return true;
    });
  }
});

test("Wish, media, settings and other existing payloads and methods retain original behavior", async () => {
  const wish = { eligible: true, submitted: false, skip_allowed: true, max_length: 280 };
  const form = new FormData();
  form.set("file", new Blob(["SYNTHETIC"], { type: "image/png" }), "synthetic.png");
  const cases = [
    [currentPath + "?mode=year6_wish", {}, wish],
    [currentPath + "?mode=year6_wish", { method: "POST", body: '{"wish_text":"Synthetic"}' }, { ok: true, submitted: true }],
    ["/v1/model/media/upload", { method: "POST", body: form }, { media: { media_id: "synthetic" }, policy: "existing" }],
    ["/v1/model/settings/gps-visibility", { method: "PATCH", body: '{"enabled":false}' }, { enabled: false }],
    ["/v1/model/history", {}, { items: [], summary: { earned_total_thb: 0 } }],
    ["/v1/model/compcard/request", { method: "POST", body: "{}" }, { ok: true }],
  ];
  const api = backend(cases.map(([, , data]) => Response.json({ data })), { getSessionId: () => { throw new Error("Wish must not read job selection"); } });
  for (const [path, init, data] of cases) {
    assert.deepEqual(await api.request(path, init), data);
    const call = api.calls.at(-1);
    assert.equal(call.path, path);
    assert.equal(call.init.method, init.method || "GET");
    assert.equal(call.init.body, init.body);
    if (init.body === form) assert.equal(call.init.headers.has("Content-Type"), false);
  }
});

test("failed, pending or empty history and media reads cannot normalize into missing data or zero earnings", async () => {
  for (const path of ["/v1/model/history", "/v1/model/media"]) {
    for (const response of [
      Response.json({ ok: false, error: "schema_not_ready" }),
      Response.json({ data: { ok: false, error: "schema_not_ready" } }),
      Response.json({ ok: false, error: "identity_review_required" }, { status: 202 }),
      Response.json({ ok: true, items: [] }, { status: 202 }),
      new Response(""), Response.json(null), Response.json("unavailable"), Response.json([]),
    ]) {
      const api = backend([response]);
      await assert.rejects(api.request(path), error => {
        assert.equal(error.backendUnavailable, true);
        assert.equal(error.status === 202 || error.status === 503 || error.status === 200, true);
        return true;
      });
    }
  }
  const review = { ok: false, state: "identity_review_required", error: "identity_review_required", claim_status: "verified_unlinked", reason: "owner_model_link_required" };
  const api = backend([Response.json(review, { status: 202 })]);
  assert.deepEqual(await api.request("/v1/model/liff/exchange", { method: "POST", body: "{}" }), review);
});

test("all requests stay canonical and same-origin with the API cookie and no cache or redirects", async () => {
  const api = backend([Response.json({ data: { ok: true } })]);
  await api.request("/v1/model/history", { credentials: "omit", cache: "force-cache", redirect: "follow", headers: { "X-Test": "synthetic" } });
  const call = api.calls[0];
  assert.equal(call.path, "/v1/model/history");
  assert.equal(call.init.credentials, "include");
  assert.equal(call.init.cache, "no-store");
  assert.equal(call.init.redirect, "error");
  assert.equal(call.init.headers.get("Accept"), "application/json");
  assert.equal(call.init.headers.get("X-Test"), "synthetic");
  assert.equal(call.init.headers.has("Cookie"), false);
  assert.equal(call.init.headers.has("Authorization"), false);
  for (const path of ["https://mmdbkk.com/v1/model/profile", "//evil.example/v1/model/profile", "/v1/customer/profile", "/v1/model/../profile", "/v1/model/%2e%2e/profile", "/v1/model/\\profile", "/v1/model/profile#other"]) {
    await rejectsCode(api.request(path), 400, "invalid_api_path");
  }
  assert.equal(api.calls.length, 1);
});

test("the 15-second deadline covers stalled response headers and body, without reopening profile writes", async t => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  for (const stage of ["headers", "body"]) {
    const late = deferred();
    let body;
    const response = stage === "body" ? new Response(new ReadableStream({ start(controller) { body = controller; } })) : null;
    const api = backend([stage === "body" ? response : () => late.promise]);
    const reading = api.request(profilePath);
    const rejected = rejectsCode(reading, 503, "model_api_timeout", true);
    await Promise.resolve();
    t.mock.timers.tick(15000);
    await rejected;
    assert.equal(api.calls[0].init.signal.aborted, true);
    if (stage === "headers") late.resolve(Response.json(completeProfile()));
    else {
      body.enqueue(new TextEncoder().encode(JSON.stringify(completeProfile())));
      body.close();
    }
    await new Promise(resolve => setImmediate(resolve));
    await rejectsCode(api.request(profilePath, { method: "PATCH", body: "{}" }), 409, "model_profile_read_required");
    assert.equal(api.calls.length, 1);
  }
});
