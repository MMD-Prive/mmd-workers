import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { dirname } from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { build } from "esbuild";

const tmp = await mkdtemp(join(tmpdir(), "internal-admin-gate-bridge-"));
const outfile = join(tmp, "internal-routes.mjs");
const workerRoot = dirname(dirname(fileURLToPath(import.meta.url)));

await build({
  entryPoints: [join(workerRoot, "src/internal-routes.ts")],
  outfile,
  bundle: true,
  format: "esm",
  platform: "browser",
  conditions: ["worker", "browser"],
  target: "es2022",
});

const { handleInternalRoutes } = await import(pathToFileURL(outfile).href);

test.after(async () => {
  await rm(tmp, { recursive: true, force: true });
});

function request(path, host = "mmdbkk.com", init = {}) {
  return new Request(`https://${host}${path}`, {
    headers: {
      authorization: "Bearer should-not-forward",
      cookie: "mmd_admin_gate_v1=safe-test-cookie",
      "user-agent": "bridge-test-agent",
      "x-forwarded-host": "evil.example",
      "x-mmd-public-host": "evil.example",
      ...(init.headers || {}),
    },
    ...init,
  });
}

function adminWorkerBinding(calls, status = 200) {
  return {
    fetch: async (input) => {
      calls.push(input);
      return Response.json({ ok: status >= 200 && status < 300, authenticated: status === 200 }, { status });
    },
  };
}

async function withPublicFetchTrap(run) {
  const originalFetch = globalThis.fetch;
  let calls = 0;
  globalThis.fetch = async () => {
    calls += 1;
    throw new Error("public fetch must not be used");
  };
  try {
    const result = await run();
    return { result, calls };
  } finally {
    globalThis.fetch = originalFetch;
  }
}

test("protected apex admin page verifies auth/me through admin-worker binding and then loads Lovable presentation", async () => {
  const calls = [];
  const originalFetch = globalThis.fetch;
  const presentationCalls = [];
  globalThis.fetch = async (input) => {
    presentationCalls.push(String(input));
    return new Response('<!doctype html><script type="module" src="/assets/index-test.js"></script>', {
      status: 200,
      headers: { "content-type": "text/html; charset=utf-8" },
    });
  };
  let response;
  try {
    response = await handleInternalRoutes(request("/internal/admin/control-room"), {
      ADMIN_WORKER: adminWorkerBinding(calls),
      ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
    });
  } finally {
    globalThis.fetch = originalFetch;
  }

  assert.equal(response.status, 200);
  assert.equal(presentationCalls.length, 1);
  assert.equal(presentationCalls[0], "https://mmd-os.lovable.app/internal/admin/control-room");
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://mmdbkk.com/v1/admin/auth/me");
  assert.equal(calls[0].headers.get("accept"), "application/json");
  assert.equal(calls[0].headers.get("cookie"), "mmd_admin_gate_v1=safe-test-cookie");
  assert.equal(calls[0].headers.get("user-agent"), "bridge-test-agent");
  assert.equal(calls[0].headers.get("x-mmd-auth-bridge"), "immigrate-internal-admin-gate");
  assert.equal(calls[0].headers.get("x-mmd-public-host"), "mmdbkk.com");
  assert.equal(calls[0].headers.get("authorization"), null);
  assert.equal(calls[0].headers.get("x-forwarded-host"), null);
  const html = await response.text();
  assert.match(html, /https:\/\/mmd-os\.lovable\.app\/assets\/index-test\.js/);
  assert.equal(response.headers.get("x-mmd-presentation-source"), "lovable");
});

test("protected www admin page verifies auth/me through admin-worker binding with www public host", async () => {
  const calls = [];
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/jobs/create-session", "www.mmdbkk.com"), {
    ADMIN_WORKER: adminWorkerBinding(calls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));

  assert.equal(response.status, 200);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.mmdbkk.com/v1/admin/auth/me");
  assert.equal(calls[0].headers.get("x-mmd-public-host"), "www.mmdbkk.com");
});

test("create-session page loads an existing bundled create-session asset", async () => {
  const calls = [];
  const { result: response } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/jobs/create-session"), {
    ADMIN_WORKER: adminWorkerBinding(calls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.match(html, /<script src="\/a\/create-session\.js"><\/script>/);
  assert.match(html, /adminBase:location\.origin/);
  assert.match(html, /authMe:"\/v1\/admin\/auth\/me"/);
  assert.match(html, /createSession:"\/v1\/admin\/create-session"/);
  assert.doesNotMatch(html, /create-session-v4\.js/);
  assert.doesNotMatch(html, /admin-worker\.malemodel-bkk\.workers\.dev/);
  assert.doesNotMatch(html, /immigrate-worker\.malemodel-bkk\.workers\.dev/);
});

test("canonical Create Job falls through to Webflow while legacy route redirects", async () => {
  const calls = [];
  const { result: canonical, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/jobs/create-job"), {
    ADMIN_WORKER: adminWorkerBinding(calls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));

  assert.equal(canonical, null);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 0);

  const legacy = await handleInternalRoutes(request("/internal/jobs/create-job?source=legacy"), {
    ADMIN_WORKER: adminWorkerBinding([]),
  });
  assert.equal(legacy.status, 308);
  assert.equal(legacy.headers.get("location"), "/internal/admin/jobs/create-job?source=legacy");
});

test("Job Board authenticates the separate composer and confines canonical Client lookup to the owner binding panel", async () => {
  const calls = [];
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/jobs/job-board"), {
    ADMIN_WORKER: adminWorkerBinding(calls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));
  const html = await response.text();

  assert.equal(response.status, 200);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 1);
  assert.match(html, /data-job-board-owner="separate-v1"/);
  assert.match(html, /id="job-board-form"/);
  assert.match(html, /name="board_text" maxlength="1000"/);
  assert.match(html, /name="customer_gender"/);
  assert.match(html, /name="budget_disclosure_approved"/);
  assert.match(html, /fetch\("\/v1\/admin\/job-board\/publish"/);
  assert.match(html, /broadcast_link_contract_failed/);
  assert.match(html, /mmdbkk\\\.com\\\/\(\?:j\\\/\[A-F0-9\]\{12\}\$\|sigil\\\/model\\\/login\\\?\)/);
  assert.doesNotMatch(html, /id="job-client-query"/);
  assert.doesNotMatch(html, /id="job-model-query"/);
  const ownerPanel = html.match(/<details id="jb-owner-request"[\s\S]*?<\/details><div id="jb-shortlist"[^>]*><p id="jb-shortlist-count"[^>]*><\/p><button id="jb-shortlist-next"[^>]*>[^<]*<\/button><p id="jb-shortlist-status"[^>]*><\/p><\/div><script type="text\/javascript">[\s\S]*?<\/script>/)?.[0];
  assert.ok(ownerPanel, "the owner binding panel has its own disclosure and script");
  assert.doesNotMatch(ownerPanel, /id="job-board-form"/);
  assert.match(ownerPanel, /<form data-client-search>/);
  assert.match(ownerPanel, /<button type="submit">ค้นหาลูกค้า<\/button>/);
  assert.match(ownerPanel, /\/v1\/admin\/clients\/lineage-lookup/);
  assert.match(ownerPanel, /canonical_only: true, allow_manual_fallback: false/);
  // The original composer and every other page script retain their lookup boundary.
  assert.doesNotMatch(html.replace(ownerPanel, ""), /\/v1\/admin\/clients\/lineage-lookup/);
  assert.doesNotMatch(html, /\/v1\/admin\/models\/search/);

  const alias = await handleInternalRoutes(request("/internal/admin/job-board?source=compat"), {
    ADMIN_WORKER: adminWorkerBinding([]),
  });
  assert.equal(alias.status, 308);
  assert.equal(alias.headers.get("location"), "/internal/admin/jobs/job-board?source=compat");
});

test("workers.dev and unknown hosts do not verify a public-host cookie", async () => {
  for (const host of ["immigrate-worker.malemodel-bkk.workers.dev", "evil.example"]) {
    const calls = [];
    const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/control-room", host), {
      ADMIN_WORKER: adminWorkerBinding(calls),
      ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
    }));

    assert.equal(calls.length, 0, host);
    assert.equal(publicCalls, 0, host);
    assert.equal(response.status, 302, host);
    assert.equal(response.headers.get("location"), "/internal/admin/login?next=%2Finternal%2Fadmin%2Fcontrol-room", host);
  }
});

test("apex and www remain independently host-bound by the binding verification URL", async () => {
  const cases = [
    ["mmdbkk.com", "https://mmdbkk.com/v1/admin/auth/me"],
    ["www.mmdbkk.com", "https://www.mmdbkk.com/v1/admin/auth/me"],
  ];

  for (const [host, expectedUrl] of cases) {
    const calls = [];
    const { result: response } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/control-room", host), {
      ADMIN_WORKER: adminWorkerBinding(calls, 401),
      ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
    }));

    assert.equal(calls.length, 1, host);
    assert.equal(calls[0].url, expectedUrl, host);
    assert.equal(response.status, 302, host);
  }
});

test("missing admin-worker binding fails closed without direct public fetch fallback", async () => {
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/internal/admin/control-room"), {
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));

  assert.equal(publicCalls, 0);
  assert.equal(response.status, 302);
  assert.equal(response.headers.get("location"), "/internal/admin/login?next=%2Finternal%2Fadmin%2Fcontrol-room");
});

test("admin API proxy uses admin-worker binding with original public host", async () => {
  const calls = [];
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/v1/admin/models/search?query=test"), {
    ADMIN_WORKER: adminWorkerBinding(calls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));

  assert.equal(response.status, 200);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://mmdbkk.com/v1/admin/models/search?query=test");
  assert.equal(calls[0].headers.get("authorization"), null);
  assert.equal(calls[0].headers.get("x-mmd-auth-bridge"), "immigrate-internal-admin-api");
});

test("create-job API POST without positive amount is rejected before admin-worker binding", async () => {
  const calls = [];
  const payload = JSON.stringify({ session_id: "sess_public_safe", note: "bridge only" });
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/v1/admin/create-job?source=worker-page", "mmdbkk.com", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: "mmd_admin_gate_v1=safe-test-cookie",
      authorization: "Bearer should-not-forward",
    },
    body: payload,
  }), {
    ADMIN_WORKER: {
      fetch: async (input) => {
        calls.push(input);
        return Response.json({
          ok: true,
          echoed: await input.text(),
          content_type: input.headers.get("content-type"),
        });
      },
    },
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));
  const body = await response.json();

  assert.equal(response.status, 400);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 0);
  assert.equal(body.ok, false);
  assert.equal(body.error, "invalid_amount_thb");
});

test("create-job API POST with valid amount forwards through admin-worker binding", async () => {
  const calls = [];
  const payload = JSON.stringify({ session_id: "sess_public_safe", amount_thb: 15000, note: "bridge only" });
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/v1/admin/create-job?source=worker-page", "mmdbkk.com", {
    method: "POST",
    headers: {
      "content-type": "application/json",
      cookie: "mmd_admin_gate_v1=safe-test-cookie",
      authorization: "Bearer should-not-forward",
    },
    body: payload,
  }), {
    ADMIN_WORKER: {
      fetch: async (input) => {
        calls.push(input);
        return Response.json({
          ok: true,
          echoed: await input.text(),
          content_type: input.headers.get("content-type"),
        });
      },
    },
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));
  const body = await response.json();
  const forwardedPayload = JSON.parse(body.echoed);

  assert.equal(response.status, 200);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://mmdbkk.com/v1/admin/job/create?source=worker-page");
  assert.equal(calls[0].headers.get("authorization"), null);
  assert.equal(forwardedPayload.amount_thb, 15000);
  assert.equal(forwardedPayload.session_id, "sess_public_safe");
});

test("create-job API POST rejects invalid, zero, and negative amount values", async () => {
  for (const amount_thb of ["not-a-number", 0, -100]) {
    const calls = [];
    const payload = JSON.stringify({ session_id: "sess_public_safe", amount_thb });
    const { result: response } = await withPublicFetchTrap(() => handleInternalRoutes(request("/v1/admin/create-job", "mmdbkk.com", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "mmd_admin_gate_v1=safe-test-cookie",
      },
      body: payload,
    }), {
      ADMIN_WORKER: adminWorkerBinding(calls),
      ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
    }));
    const body = await response.json();

    assert.equal(response.status, 400, String(amount_thb));
    assert.equal(calls.length, 0, String(amount_thb));
    assert.equal(body.error, "invalid_amount_thb", String(amount_thb));
  }
});

test("browser admin API aliases are rewritten to implemented admin-worker endpoints", async () => {
  for (const path of ["/v1/admin/create-session", "/v1/admin/jobs/create-session", "/v1/admin/create-job"]) {
    const calls = [];
    const payload = JSON.stringify({
      session_id: "sess_alias_safe",
      client_lineage: { client_name: "Client Alias" },
      model: { model_name: "Model Alias" },
      work: { job_lane: "public_work" },
      job_details: {
        job_date: "2026-07-24",
        start_time: "18:00",
        end_time: "20:00",
        location_name: "Bridge Desk",
      },
      payment: { amount_thb: 12000 },
      notes: { operation_note: "bridge-alias-test" },
      source: "bridge-alias-test",
    });
    const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request(`${path}?source=worker-page`, "www.mmdbkk.com", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        cookie: "mmd_admin_gate_v1=safe-test-cookie",
        authorization: "Bearer should-not-forward",
      },
      body: payload,
    }), {
      ADMIN_WORKER: {
        fetch: async (input) => {
          calls.push(input);
          return Response.json({ ok: true, echoed: await input.text() });
        },
      },
      ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
    }));
    const body = await response.json();
    const forwardedPayload = JSON.parse(body.echoed);

    assert.equal(response.status, 200, path);
    assert.equal(publicCalls, 0, path);
    assert.equal(calls.length, 1, path);
    assert.equal(calls[0].url, "https://www.mmdbkk.com/v1/admin/job/create?source=worker-page", path);
    assert.equal(calls[0].headers.get("authorization"), null, path);
    assert.equal(calls[0].headers.get("x-mmd-auth-bridge"), "immigrate-internal-admin-api", path);
    assert.equal(forwardedPayload.client_name, "Client Alias", path);
    assert.equal(forwardedPayload.model_name, "Model Alias", path);
    assert.equal(forwardedPayload.job_type, "public_work", path);
    assert.equal(forwardedPayload.job_date, "2026-07-24", path);
    assert.equal(forwardedPayload.start_time, "18:00", path);
    assert.equal(forwardedPayload.end_time, "20:00", path);
    assert.equal(forwardedPayload.location_name, "Bridge Desk", path);
    assert.equal(forwardedPayload.amount_thb, 12000, path);
  }
});

test("admin API proxy fails closed without admin-worker binding", async () => {
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/v1/admin/models/search?query=test"), {
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));

  assert.equal(publicCalls, 0);
  assert.equal(response.status, 502);
  assert.equal((await response.json()).error, "admin_worker_binding_required");
});

test("wrangler routes only expose exact immigrate bridge surfaces", async () => {
  const wrangler = await readFile(join(workerRoot, "wrangler.toml"), "utf8");
  const requiredPatterns = [
    "mmdbkk.com/internal/admin/control-room*",
    "www.mmdbkk.com/internal/admin/control-room*",
    "mmdbkk.com/internal/admin/create-session*",
    "www.mmdbkk.com/internal/admin/create-session*",
    "mmdbkk.com/internal/admin/jobs/create-session*",
    "www.mmdbkk.com/internal/admin/jobs/create-session*",
    "mmdbkk.com/internal/jobs/create-job*",
    "www.mmdbkk.com/internal/jobs/create-job*",
    "mmdbkk.com/a/create-session.js",
    "www.mmdbkk.com/a/create-session.js",
    "mmdbkk.com/v1/admin/ping*",
    "www.mmdbkk.com/v1/admin/ping*",
    "mmdbkk.com/v1/admin/clients/lineage-lookup*",
    "www.mmdbkk.com/v1/admin/clients/lineage-lookup*",
    "mmdbkk.com/v1/admin/clients/recent*",
    "www.mmdbkk.com/v1/admin/clients/recent*",
    "mmdbkk.com/v1/admin/models/search*",
    "www.mmdbkk.com/v1/admin/models/search*",
    "mmdbkk.com/v1/admin/job/draft*",
    "www.mmdbkk.com/v1/admin/job/draft*",
    "mmdbkk.com/v1/admin/create-session*",
    "www.mmdbkk.com/v1/admin/create-session*",
    "mmdbkk.com/v1/admin/jobs/create-session*",
    "www.mmdbkk.com/v1/admin/jobs/create-session*",
    "mmdbkk.com/v1/admin/create-job*",
    "www.mmdbkk.com/v1/admin/create-job*",
    "mmdbkk.com/v1/admin/line/push*",
    "www.mmdbkk.com/v1/admin/line/push*",
  ];

  for (const pattern of requiredPatterns) {
    assert.match(wrangler, new RegExp(`pattern = "${pattern.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}"`));
  }

  assert.doesNotMatch(wrangler, /pattern = "mmdbkk\.com\/internal\/admin\/jobs\/create-job\*"/);
  assert.doesNotMatch(wrangler, /pattern = "www\.mmdbkk\.com\/internal\/admin\/jobs\/create-job\*"/);
  assert.doesNotMatch(wrangler, /pattern = "mmdbkk\.com\/internal\/admin\/\*"/);
  assert.doesNotMatch(wrangler, /pattern = "www\.mmdbkk\.com\/internal\/admin\/\*"/);
  assert.match(wrangler, /binding = "ADMIN_WORKER"/);
});

test("protected-page login redirects preserve only same-origin internal next paths", async () => {
  const cases = [
    ["/internal/admin/control-room?tab=line-inbox", "/internal/admin/login?next=%2Finternal%2Fadmin%2Fcontrol-room%3Ftab%3Dline-inbox"],
    ["/internal/admin/jobs/create-session?source=bridge", "/internal/admin/login?next=%2Finternal%2Fadmin%2Fjobs%2Fcreate-session%3Fsource%3Dbridge"],
  ];

  for (const [path, location] of cases) {
    const calls = [];
    const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request(path), {
      ADMIN_WORKER: adminWorkerBinding(calls, 401),
    }));

    assert.equal(calls.length, 1, path);
    assert.equal(publicCalls, 0, path);
    assert.equal(response.status, 302, path);
    assert.equal(response.headers.get("location"), location, path);
    assert.equal(response.headers.get("location").includes("evil.example"), false, path);
  }
});


test("customer LINE push fails closed until the customer snapshot is explicitly reviewed", async () => {
  const calls = [];
  const payload = JSON.stringify({ session_id: "sess_review_guard", message: "test" });
  const { result: response, calls: publicCalls } = await withPublicFetchTrap(() => handleInternalRoutes(request("/v1/admin/line/push", "mmdbkk.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
  }), {
    ADMIN_WORKER: adminWorkerBinding(calls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  }));
  const body = await response.json();

  assert.equal(response.status, 409);
  assert.equal(publicCalls, 0);
  assert.equal(calls.length, 0);
  assert.equal(body.error, "customer_snapshot_review_required");
});

test("reviewed customer LINE push requires a session and only then forwards through the admin binding", async () => {
  const missingSessionCalls = [];
  const missingSession = await handleInternalRoutes(request("/v1/admin/line/push", "mmdbkk.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ customer_snapshot_reviewed: true, message: "test" }),
  }), {
    ADMIN_WORKER: adminWorkerBinding(missingSessionCalls),
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  });
  assert.equal(missingSession.status, 400);
  assert.equal(missingSessionCalls.length, 0);
  assert.equal((await missingSession.json()).error, "session_id_required");

  const calls = [];
  const payload = JSON.stringify({ session_id: "sess_review_guard", customer_snapshot_reviewed: true, message: "test" });
  const response = await handleInternalRoutes(request("/v1/admin/line/push", "www.mmdbkk.com", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: payload,
  }), {
    ADMIN_WORKER: {
      fetch: async (input) => {
        calls.push(input);
        return Response.json({ ok: true, echoed: await input.text() });
      },
    },
    ADMIN_WORKER_BASE_URL: "https://admin-worker.malemodel-bkk.workers.dev",
  });
  const body = await response.json();

  assert.equal(response.status, 200);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].url, "https://www.mmdbkk.com/v1/admin/line/push");
  assert.equal(calls[0].headers.get("x-mmd-customer-snapshot-reviewed"), "true");
  assert.deepEqual(JSON.parse(body.echoed), JSON.parse(payload));
});
