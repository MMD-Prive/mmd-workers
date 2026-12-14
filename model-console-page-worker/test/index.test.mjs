import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import test from "node:test";
import { JSDOM } from "jsdom";

// Load HTML the same way as Wrangler's Text module rule.
const hooks = registerHooks({
  load(url, context, nextLoad) {
    const file = new URL(url);
    if (file.protocol !== "file:" || !file.pathname.endsWith(".html")) {
      return nextLoad(url, context);
    }
    return {
      format: "module",
      shortCircuit: true,
      source: "export default " + JSON.stringify(readFileSync(file, "utf8")),
    };
  },
});
const { default: worker } = await import("../src/index.js");
hooks.deregister();

const expected = {
  candidate: "e7fb0ace722b8b4215617bbfc7fdc3a4523a81aa85976b90de6882c30356f493",
  rollback: "7dd6e42b4a4dcb292fb4830c8abd134b94ca356a8a9a3d4b5dba51128eae8965",
};
const hosts = ["mmdbkk.com", "www.mmdbkk.com"];
const path = "/sigil/model/console";
const digest = (body) => createHash("sha256").update(body).digest("hex");

test("both production hosts keep the pinned hash across staging changes and staging failure", async (t) => {
  let stage = "staging A";
  let upstreamCalls = 0;
  t.mock.method(globalThis, "fetch", async (request) => {
    upstreamCalls++;
    assert.equal(request.url, "https://mmdprive.webflow.io/sigil/model/console?lang=th");
    if (stage === null) throw new Error("staging offline");
    return new Response(stage);
  });

  const previewRequest = () => new Request("https://console-preview.example" + path + "?lang=th");
  for (stage of ["staging A", "staging B", null]) {
    if (stage === null) await assert.rejects(worker.fetch(previewRequest()), /staging offline/);
    else assert.equal(await (await worker.fetch(previewRequest())).text(), stage);

    for (const host of hosts) {
      const r = await worker.fetch(new Request("https://" + host + path + "?session_id=sess_LOCAL_B&lang=th"));
      assert.equal(r.status, 200);
      assert.equal(r.headers.get("x-mmd-origin"), "pinned-artifact");
      assert.equal(r.headers.get("x-mmd-route-owner"), "model-console-page-worker");
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(r.headers.get("x-mmd-console-html-sha256"), expected.candidate);
      assert.equal(r.headers.get("content-type"), "text/html; charset=utf-8");
      assert.equal(digest(Buffer.from(await r.arrayBuffer())), expected.candidate);
    }
  }
  assert.equal(upstreamCalls, 3);
});

test("explicit rollback serves the approved prior bytes without calling staging", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream"); });
  for (const host of hosts) {
    const url = "https://" + host + path;
    const get = await worker.fetch(new Request(url), { CONSOLE_HTML_RELEASE: "rollback" });
    assert.equal(get.status, 200);
    assert.equal(digest(Buffer.from(await get.arrayBuffer())), expected.rollback);
    const head = await worker.fetch(new Request(url, { method: "HEAD" }), { CONSOLE_HTML_RELEASE: "rollback" });
    assert.equal(head.status, 200);
    assert.equal(head.headers.get("x-mmd-console-html-sha256"), expected.rollback);
    assert.equal(await head.text(), "");
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("unrecognized release fails closed without consulting staging or accepting query overrides", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream"); });
  const request = new Request("https://mmdbkk.com" + path + "?CONSOLE_HTML_RELEASE=rollback");
  const response = await worker.fetch(request, { CONSOLE_HTML_RELEASE: "invalid" });
  assert.equal(response.status, 503);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const current = await worker.fetch(request);
  assert.equal(current.headers.get("x-mmd-console-html-sha256"), expected.candidate);
  assert.equal(upstream.mock.callCount(), 0);
});

test("legacy redirect retains host, canonical path and session query", async () => {
  const response = await worker.fetch(new Request("https://www.mmdbkk.com/model/console?session_id=sess_LOCAL_B"));
  assert.equal(response.status, 301);
  assert.equal(response.headers.get("location"), "https://mmdbkk.com/sigil/model/console?session_id=sess_LOCAL_B");
});

test("non-page methods and other paths remain guarded", async () => {
  const post = await worker.fetch(new Request("https://mmdbkk.com" + path, { method: "POST" }));
  assert.equal(post.status, 405);
  assert.equal(post.headers.get("allow"), "GET, HEAD");
  for (const apiPath of ["/v1/model/session/current", "/v1/model/session/action"]) {
    const response = await worker.fetch(new Request("https://mmdbkk.com" + apiPath));
    assert.equal(response.status, 404);
  }
});

test("the recovered deployed Console is pinned exactly and keeps same-origin session and guarded action contracts", () => {
  const candidate = readFileSync(new URL("../src/artifacts/candidate.html", import.meta.url));
  assert.equal(digest(candidate), expected.candidate);
  const dom = new JSDOM(candidate.toString("utf8"), { url: "https://mmdbkk.com" + path });
  try {
    const consoleRoot = dom.window.document.querySelector("#sigil-model-console-v3");
    assert.ok(consoleRoot);
    assert.equal(consoleRoot.dataset.currentEndpoint, "/v1/model/session/current");
    assert.equal(consoleRoot.dataset.actionEndpoint, "/v1/model/session/action");
    for (const endpoint of [consoleRoot.dataset.currentEndpoint, consoleRoot.dataset.actionEndpoint]) {
      assert.equal(new URL(endpoint, dom.window.location.href).origin, dom.window.location.origin);
    }
    const runtime = [...dom.window.document.scripts].map(script => script.textContent)
      .find(script => script.includes("n.allowed_actions.includes(e)"));
    assert.ok(runtime, "the deployed action runtime remains in the pinned artifact");
    assert.match(runtime, /fetch\(t\.dataset\.currentEndpoint,\{credentials:"include"/);
    assert.match(runtime, /fetch\(t\.dataset\.actionEndpoint,\{method:"POST",credentials:"include"/);
    assert.match(runtime, /!Array\.isArray\(n\.allowed_actions\)\|\|!n\.allowed_actions\.includes\(e\)\)return!1/);
    assert.match(runtime, /session_id:_\(n,\["session_id","id"\],""\)/);
    assert.match(runtime, /addEventListener\("pagehide"/);
    assert.ok(consoleRoot.querySelector("[data-console-tart]"));
  } finally {
    dom.window.close();
  }
});

test("disabled Fold keeps pinned releases and explicit rollback remains available when enabled", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream"); });
  for (const host of hosts) {
    for (const release of ["candidate", "rollback"]) {
      const env = { MODEL_R5_FOLD_ENABLED: release === "rollback" ? "true" : "false", CONSOLE_HTML_RELEASE: release };
      const url = "https://" + host + path + "?session_id=existing_job&lang=en";
      const response = await worker.fetch(new Request(url), env);
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-mmd-console-html-sha256"), expected[release]);
      assert.equal(response.headers.get("x-mmd-page"), "sigil-model-console");
      assert.equal(digest(Buffer.from(await response.arrayBuffer())), expected[release]);
      const head = await worker.fetch(new Request(url, { method: "HEAD" }), env);
      assert.equal(head.status, 200);
      assert.equal(head.headers.get("x-mmd-console-html-sha256"), expected[release]);
      assert.equal(await head.text(), "");
    }
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("Fold pages and assets remain absent unless the environment flag is exactly the string true", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream"); });
  let assetReads = 0;
  const binding = { get() { assetReads++; throw new Error("disabled assets must not be read"); } };
  for (const flag of [undefined, "false", false, true, "TRUE", 1, "1"]) {
    for (const suffix of ["/fold", "/fold/job", "/fold/tart", "/r5-assets/r5-home.css"]) {
      const response = await worker.fetch(new Request("https://mmdbkk.com" + path + suffix + "?MODEL_R5_FOLD_ENABLED=true"), {
        MODEL_R5_FOLD_ENABLED: flag, MODEL_R5_ASSETS: binding,
      });
      assert.equal(response.status, 404);
    }
  }
  assert.equal(assetReads, 0);
  assert.equal(upstream.mock.callCount(), 0);
});

test("enabled Fold routes keep the operational Console together with the restored shell", async (t) => {
  const upstream = t.mock.method(globalThis, "fetch", () => { throw new Error("unexpected upstream"); });
  for (const suffix of ["/fold", "/fold/", "/fold/job", "/fold/tart"]) {
    for (const method of ["GET", "HEAD"]) {
      const response = await worker.fetch(new Request("https://mmdbkk.com" + path + suffix + "?session_id=authorized-by-api&lang=en", { method }), {
        MODEL_R5_FOLD_ENABLED: "true",
      });
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("x-mmd-page"), suffix === "/fold/job" ? "my-model-r5-console" : "my-model-r5-fold");
      assert.equal(response.headers.get("cache-control"), "private, no-store");
      assert.match(response.headers.get("content-security-policy"), /connect-src 'self'/);
      assert.equal(response.headers.get("x-mmd-console-html-sha256"), null);
      const body = await response.text();
      if (method === "HEAD") assert.equal(body, "");
      else if (suffix === "/fold/job") {
        assert.match(body, /data-r5-operational-console="1"/);
        assert.match(body, /data-current-endpoint="\/v1\/model\/session\/current\?session_id=authorized-by-api"/);
        assert.doesNotMatch(body, /data-r5-fold-shell/);
      } else {
        assert.match(body, /data-r5-fold-shell/);
        assert.match(body, /src="\/sigil\/model\/console\/r5-assets\/r5-fold-runtime\.js"/);
        assert.doesNotMatch(body, /authorized-by-api|session_id|mmd_model_session_v1/);
      }
    }
  }
  assert.equal(upstream.mock.callCount(), 0);
});

test("the existing Console URL uses the same r5 document only when Fold is enabled", async () => {
  for (const host of hosts) {
    const response = await worker.fetch(new Request("https://" + host + path + "?session_id=selected_job&lang=th"), {
      MODEL_R5_FOLD_ENABLED: "true",
    });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-mmd-page"), "my-model-r5-console");
    assert.match(await response.text(), /data-current-endpoint="\/v1\/model\/session\/current\?session_id=selected_job"/);
    const rollback = await worker.fetch(new Request("https://" + host + path), { MODEL_R5_FOLD_ENABLED: "false" });
    assert.equal(rollback.headers.get("x-mmd-console-html-sha256"), expected.candidate);
  }
});

test("enabled assets fail closed without their binding while unknown paths and APIs remain unowned", async () => {
  const env = { MODEL_R5_FOLD_ENABLED: "true" };
  const asset = await worker.fetch(new Request("https://mmdbkk.com" + path + "/r5-assets/r5-home.css"), env);
  assert.equal(asset.status, 503);
  for (const otherPath of [
    path + "/fold/unknown", path + "/fold/job/more", path + "/fold-other", path + "/r5-assets/unknown.js",
    "/v1/model/profile", "/v1/model/history", "/v1/model/session/current", "/v1/model/session/action",
  ]) {
    const response = await worker.fetch(new Request("https://mmdbkk.com" + otherPath), env);
    assert.equal(response.status, 404, otherPath);
  }
});

test("the enabled Fold routes preserve the original method guard and legacy redirect", async () => {
  const env = { MODEL_R5_FOLD_ENABLED: "true" };
  for (const suffix of ["", "/fold", "/fold/job", "/fold/tart", "/r5-assets/r5-home.css"]) {
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      const response = await worker.fetch(new Request("https://mmdbkk.com" + path + suffix, { method }), env);
      assert.equal(response.status, 405);
      assert.equal(response.headers.get("allow"), "GET, HEAD");
    }
  }
  const redirect = await worker.fetch(new Request("https://www.mmdbkk.com/model/console?session_id=existing_job"), env);
  assert.equal(redirect.status, 301);
  assert.equal(redirect.headers.get("location"), "https://mmdbkk.com/sigil/model/console?session_id=existing_job");
});
