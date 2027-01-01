import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";

import {
  MODEL_JOB_DAY_GUIDE_ACK_PATH,
  MODEL_JOB_DAY_GUIDE_STATUS_PATH,
  MODEL_JOB_DAY_GUIDE_VERSION,
  handleModelJobDayGuideRequest,
  isModelJobDayGuideRequest,
} from "./src/model-job-day-guide.js";

const ORIGIN = "https://mmdmodel.lovable.app";
const SECRET = "test-model-session-secret";
const MODEL_ID = "recMODEL0000000001";

const env = {
  AIRTABLE_API_KEY: "pat-test",
  AIRTABLE_BASE_ID: "appTEST0000000001",
  AIRTABLE_TABLE_MODELS: "Models",
  MODEL_SESSION_SIGNING_SECRET: SECRET,
  ALLOWED_ORIGINS: ORIGIN,
};

function base64Url(value) {
  return Buffer.from(value).toString("base64url");
}

function modelSessionCookie(overrides = {}) {
  const payload = {
    kind: "model_session",
    role: "model",
    model_record_id: MODEL_ID,
    exp: Math.floor(Date.now() / 1000) + 3600,
    ...overrides,
  };
  const encoded = base64Url(JSON.stringify(payload));
  const signature = createHmac("sha256", SECRET).update(encoded).digest("hex");
  return `mmd_model_session_v1=${encoded}.${signature}`;
}

function request(path, init = {}) {
  const headers = new Headers(init.headers || {});
  if (!headers.has("origin")) headers.set("origin", ORIGIN);
  if (!headers.has("cookie")) headers.set("cookie", modelSessionCookie());
  return new Request(`https://mmdbkk.com${path}`, { ...init, headers });
}

function modelRecord(fields = {}) {
  return { id: MODEL_ID, fields: { working_name: "Model", status: "active", ...fields } };
}

async function withMockFetch(handler, run) {
  const original = globalThis.fetch;
  globalThis.fetch = handler;
  try {
    return await run();
  } finally {
    globalThis.fetch = original;
  }
}

test("route matcher is narrow and stays under the existing profile* Worker route", () => {
  assert.equal(isModelJobDayGuideRequest(MODEL_JOB_DAY_GUIDE_STATUS_PATH), true);
  assert.equal(isModelJobDayGuideRequest(MODEL_JOB_DAY_GUIDE_ACK_PATH), true);
  assert.equal(isModelJobDayGuideRequest("/v1/model/profile"), false);
  assert.equal(isModelJobDayGuideRequest("/v1/model/session/current"), false);
});

test("status fails closed without the canonical model session", async () => {
  const response = await handleModelJobDayGuideRequest(new Request(
    `https://mmdbkk.com${MODEL_JOB_DAY_GUIDE_STATUS_PATH}`,
    { headers: { origin: ORIGIN } },
  ), env);
  assert.equal(response.status, 401);
  assert.deepEqual(await response.json(), { ok: false, error: "model_session_required" });
});

test("status requires the guide when the canonical timestamp is blank", async () => {
  await withMockFetch(async () => new Response(JSON.stringify(modelRecord()), {
    status: 200,
    headers: { "content-type": "application/json" },
  }), async () => {
    const response = await handleModelJobDayGuideRequest(request(MODEL_JOB_DAY_GUIDE_STATUS_PATH), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.ok, true);
    assert.equal(body.guide_version, MODEL_JOB_DAY_GUIDE_VERSION);
    assert.equal(body.required, true);
    assert.equal(body.acknowledged_at, null);
    assert.equal(body.authority, "models.job_day_guide_acknowledged_at");
  });
});

test("ack writes one server-owned timestamp to the authenticated canonical Model", async () => {
  const seen = [];
  await withMockFetch(async (url, init = {}) => {
    seen.push({ url: String(url), init });
    if ((init.method || "GET") === "PATCH") {
      const payload = JSON.parse(init.body);
      const fields = payload.records[0].fields;
      const acknowledgedAt = fields.job_day_guide_acknowledged_at;
      assert.equal(payload.records[0].id, MODEL_ID);
      assert.match(acknowledgedAt, /^\d{4}-\d{2}-\d{2}T/);
      assert.notEqual(acknowledgedAt, "1999-01-01T00:00:00.000Z");
      return new Response(JSON.stringify({ records: [modelRecord({ job_day_guide_acknowledged_at: acknowledgedAt })] }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }
    return new Response(JSON.stringify(modelRecord()), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }, async () => {
    const response = await handleModelJobDayGuideRequest(request(MODEL_JOB_DAY_GUIDE_ACK_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        completed: true,
        guide_version: MODEL_JOB_DAY_GUIDE_VERSION,
        acknowledged_at: "1999-01-01T00:00:00.000Z",
        model_record_id: "recATTACKER00000001",
      }),
    }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.required, false);
    assert.match(body.acknowledged_at, /^\d{4}-\d{2}-\d{2}T/);
    assert.equal(seen.filter((entry) => (entry.init.method || "GET") === "PATCH").length, 1);
  });
});

test("ack is idempotent and preserves the first canonical timestamp", async () => {
  const existing = "2026-09-09T08:30:00.000Z";
  let patchCalls = 0;
  await withMockFetch(async (_url, init = {}) => {
    if ((init.method || "GET") === "PATCH") patchCalls += 1;
    return new Response(JSON.stringify(modelRecord({ job_day_guide_acknowledged_at: existing })), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  }, async () => {
    const response = await handleModelJobDayGuideRequest(request(MODEL_JOB_DAY_GUIDE_ACK_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ completed: true, guide_version: MODEL_JOB_DAY_GUIDE_VERSION }),
    }), env);
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.required, false);
    assert.equal(body.acknowledged_at, existing);
    assert.equal(patchCalls, 0);
  });
});

test("ack requires explicit completion and the current guide version", async () => {
  await withMockFetch(async () => new Response(JSON.stringify(modelRecord()), {
    status: 200,
    headers: { "content-type": "application/json" },
  }), async () => {
    const incomplete = await handleModelJobDayGuideRequest(request(MODEL_JOB_DAY_GUIDE_ACK_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ completed: false }),
    }), env);
    assert.equal(incomplete.status, 400);

    const stale = await handleModelJobDayGuideRequest(request(MODEL_JOB_DAY_GUIDE_ACK_PATH, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ completed: true, guide_version: "old-guide" }),
    }), env);
    assert.equal(stale.status, 409);
  });
});

test("cross-origin callers outside the configured Model Hub origin are rejected", async () => {
  const response = await handleModelJobDayGuideRequest(request(MODEL_JOB_DAY_GUIDE_STATUS_PATH, {
    headers: { origin: "https://example.invalid" },
  }), env);
  assert.equal(response.status, 403);
  assert.deepEqual(await response.json(), { ok: false, error: "origin_not_allowed" });
});

test("HITO pages deliver only the permitted guide and never write ACK", async () => {
  for (const page of ["model", "confirmation"]) {
    const url = MODEL_JOB_DAY_GUIDE_STATUS_PATH + "/" + page;
    assert.ok(isModelJobDayGuideRequest(url));
    assert.equal((await handleModelJobDayGuideRequest(new Request("https://mmdbkk.com" + url), env)).status, 401);
    assert.equal((await handleModelJobDayGuideRequest(request(url, {method:"POST"}), env)).status, 405);
    for (const [pub, priv, query, expected, status = "active"] of [
      [true,false,"","CURATED"], [false,true,"","SĪGIL"],
      [true,false,"?lane=sigil",null], [false,true,"?lane=curated",null],
      [true,true,"?lane=curated","CURATED"], [true,true,"?lane=sigil","SĪGIL"],
      [true,true,"?lane=sigil&lane=curated",null], [false,false,"",null],
      [false,"true","",null], [true,true,"",null,"suspended"], [true,true,"",null,""],
    ]) {
      await withMockFetch(async (_,init) => {
        assert.equal(init?.method || "GET", "GET");
        return Response.json(modelRecord({status,can_work_public:pub,can_work_private:priv}));
      }, async () => {
        const probe = await handleModelJobDayGuideRequest(request(url + query, {method:"HEAD"}), env);
        assert.equal(probe.status, expected ? 204 : 403);
        assert.equal(probe.headers.get("x-model-guide-access"), expected ? "allowed" : null);
        const res = await handleModelJobDayGuideRequest(request(url + query), env);
        assert.equal(res.status, expected ? 200 : 403);
        assert.match(res.headers.get("cache-control"), /no-store/);
        const html = await res.text();
        if (!expected) return assert.doesNotMatch(html, /base64|CURATED|SĪGIL/);
        assert.ok(html.includes("<title>" + (page === "model" ? "MY MODEL GUIDE" : "Job Confirmation") + " · " + expected + "</title>"));
        assert.ok(!html.includes(expected === "CURATED" ? "SĪGIL" : "CURATED"));
      });
    }
  }
});

test("HITO access probes cannot enable links anonymously or update ACK", async () => {
  const path = MODEL_JOB_DAY_GUIDE_STATUS_PATH;
  for (const suffix of ["/model", "/confirmation"]) {
    const res = await handleModelJobDayGuideRequest(new Request("https://mmdbkk.com" + path + suffix, { method:"HEAD" }), env);
    assert.equal(res.status, 401);
    assert.equal(res.headers.get("x-model-guide-access"), null);
  }
  for (const suffix of ["", "/ack"]) {
    assert.equal((await handleModelJobDayGuideRequest(request(path + suffix, {method:"HEAD"}), env)).status, 405);
  }
  const script = await handleModelJobDayGuideRequest(new Request("https://mmdbkk.com" + path + "/link.js"), env);
  assert.match(script.headers.get("content-type"), /javascript/);
  assert.doesNotMatch(await script.text(), /CURATED|SĪGIL|base64/);
});

test("R5 mounts the guide after the shell is replaced and drops stale grants", async () => {
  const response = await handleModelJobDayGuideRequest(new Request("https://mmdbkk.com" +
    MODEL_JOB_DAY_GUIDE_STATUS_PATH + "/link.js"), env);
  const { runInNewContext } = await import("node:vm");
  const events = {}, pending = [], shell = { isConnected: true };
  let visible = false, rendered = false, onRender;
  const link = { href: MODEL_JOB_DAY_GUIDE_STATUS_PATH + "/model",
    removeAttribute() {}, remove() { visible = false; } };
  const nav = { hidden: true, matches: () => true, querySelector: () => link };
  const history = { isConnected: true, after(a) { assert.equal(a, link); visible = true; } };
  const listen = (name, fn) => { events[name] = fn; };
  const document = {
    currentScript: { previousElementSibling: nav }, addEventListener: listen,
    querySelector: selector => selector === "[data-r5-fold-shell]" ? shell :
      selector === "a[data-r5-history-link]" && rendered ? history : null,
  };
  runInNewContext(await response.text(), {
    document, window: { addEventListener: listen }, AbortSignal,
    MutationObserver: class { constructor(fn) { onRender = fn; } observe() {} disconnect() {} },
    fetch(url, options) {
      assert.equal(url, link.href);
      assert.equal(options.method, "HEAD");
      return new Promise(resolve => pending.push(resolve));
    },
  });
  const answer = async (status, grant) => {
    pending.shift()(new Response(null, {status, headers: {"x-model-guide-access": grant}}));
    await new Promise(resolve => setImmediate(resolve));
  };
  await events.pageshow();
  assert.equal(pending.length, 0);
  shell.isConnected = false;
  rendered = true;
  onRender();
  assert.equal(visible, false);
  await answer(204, "allowed");
  assert.equal(visible, true);
  events.pagehide();
  assert.equal(visible, false);
  events.pageshow();
  events.visibilitychange();
  await answer(204, "allowed");
  assert.equal(visible, false);
  await answer(403, "");
  assert.equal(visible, false);
  events.pageshow();
  await answer(204, "");
  assert.equal(visible, false);
});
