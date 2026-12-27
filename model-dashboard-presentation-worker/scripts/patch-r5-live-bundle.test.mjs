import assert from "node:assert/strict";
import { test } from "node:test";
import { readFile, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { runInNewContext } from "node:vm";

import { BASELINE_SHA256, OUTPUT_SHA256, buildR5LiveBundle, sha256, writeR5LiveBundle } from "./patch-r5-live-bundle.mjs";
import sourceWorker, { isModelR5AccountPage as sourceAccountPageGuard, liffPrimaryBootstrapHtml as sourceBootstrap } from "../src/index.js";
import { attachModelProfileReadiness } from "../src/model-profile-readiness.js";

// The integration gate requires the actual pinned download, never a reduced
// fixture or a freshly rebuilt repository bundle. No provider calls are made.
assert.ok(process.env.MODEL_R5_LIVE_BASELINE, "set MODEL_R5_LIVE_BASELINE to the downloaded production entry.js");
const baseline = await readFile(process.env.MODEL_R5_LIVE_BASELINE);
const result = buildR5LiveBundle(baseline);
const load = (bytes) => import("data:text/javascript;base64," + bytes.toString("base64"));
const original = await load(baseline);
const candidate = await load(result.bytes);
const enabled = { MODEL_R5_FOLD_ENABLED: "true" };
const root = "https://www.mmdbkk.com/sigil/model/dashboard";
const scriptOf = (html) => html.match(/<script>([\s\S]*?)<\/script>/)[1];

async function runBootstrap(html, { origin = "https://www.mmdbkk.com", status = 200, body = { ok: true } } = {}) {
  const events = [], redirects = [], requests = [];
  const nodes = Object.fromEntries(["status", "session-pill", "fallback", "detail", "loading-meter"].map((id) => [id, { hidden: false, textContent: "", addEventListener() {} }]));
  await runInNewContext(scriptOf(html), {
    URL, URLSearchParams, setTimeout, clearTimeout, AbortController,
    document: { getElementById: (id) => nodes[id] },
    window: {
      liff: {
        init: async () => { events.push("init"); await Promise.resolve(); events.push("ready"); },
        getIDToken: () => { events.push("token"); return "SYNTHETIC_NO_REAL_CREDENTIAL"; },
      },
      location: { origin, replace: (url) => { events.push("redirect"); redirects.push(url); } },
    },
    fetch: async (url, options) => {
      events.push("exchange"); requests.push({ url, options });
      return { status, ok: status >= 200 && status < 300, json: async () => body };
    },
  });
  return { events, redirects, requests };
}

test("pinned live build is deterministic and applies exactly fifteen replacements", () => {
  assert.equal(sha256(baseline), BASELINE_SHA256);
  assert.equal(sha256(result.bytes), OUTPUT_SHA256);
  assert.deepEqual(buildR5LiveBundle(baseline), result);
  assert.equal(result.manifest.baseline_bytes, 422441);
  assert.ok(result.manifest.output_bytes > result.manifest.baseline_bytes);
  assert.equal(result.manifest.edits.length, 15);
  assert.deepEqual(result.manifest.replacement_counts.map((item) => [item.expected, item.actual]), [[1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1], [3, 3], [1, 1], [1, 1], [1, 1], [1, 1], [1, 1]]);
  assert.ok(result.bytes.includes(Buffer.from(sourceAccountPageGuard.toString())), "serialize the source guard identically");
  assert.equal(result.manifest.source_rebuild, false);
  assert.deepEqual(Object.keys(candidate).sort(), Object.keys(original).sort());
});

test("all bytes outside the declared edits, including the deployed Fold wrapper, are retained", () => {
  let before = 0, after = 0;
  for (const edit of result.manifest.edits) {
    assert.deepEqual(result.bytes.subarray(after, edit.output_offset), baseline.subarray(before, edit.baseline_offset));
    before = edit.baseline_offset + edit.removed_bytes;
    after = edit.output_offset + edit.added_bytes;
  }
  assert.deepEqual(result.bytes.subarray(after), baseline.subarray(before));
  const marker = Buffer.from("// ../../../../../private/tmp/fold-release-checked/fold-dashboard.js");
  assert.deepEqual(result.bytes.subarray(result.bytes.indexOf(marker)), baseline.subarray(baseline.indexOf(marker)));
});

test("unknown, modified, truncated and already patched baselines fail closed", () => {
  for (const changed of [Buffer.from("repository rebuild"), Buffer.concat([baseline, Buffer.from("\n")]), baseline.subarray(0, baseline.length - 1), result.bytes]) {
    assert.throws(() => buildR5LiveBundle(changed), /baseline SHA-256 mismatch/);
  }
  const changed = Buffer.from(baseline);
  changed[0] ^= 1;
  assert.throws(() => buildR5LiveBundle(changed), /baseline SHA-256 mismatch/);
});

test("default-off bootstrap and protected explicit contexts match the deployed module exactly", () => {
  for (const suffix of ["", "?flow=verify", "?liff.state=%3Fflow%3Dverify", "?MODEL_R5_FOLD_ENABLED=true", "?account=change", "?flow=verify&account=change", "?liff.state=%3Faccount%3Dchange", "?source=model_dashboard_reverify", "?liff.state=%2F%3Fsource%3Dmodel_dashboard_reverify"]) {
    const request = new Request(root + suffix);
    for (const env of [undefined, {}, { MODEL_R5_FOLD_ENABLED: "false" }, { MODEL_R5_FOLD_ENABLED: true }]) {
      assert.equal(candidate.liffPrimaryBootstrapHtml(request, env), original.liffPrimaryBootstrapHtml(request));
    }
  }
  for (const suffix of [
    "?intent=job_board&job_id=JOB-123", "?activation=signed", "?flow=apply", "?source=model_wish", "?launch=pwa",
    "?source=unknown", "?source=model_dashboard_reverify&intent=job_board&job_id=JOB-123",
    "?source=model_dashboard_reverify&return_to=console",
    "?liff.state=%2F%3Fsource%3Dmodel_dashboard_reverify%26intent%3Djob_board%26job_id%3DJOB-123",
    "?return_to=console", "?return_to=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3Dsynthetic", "?next=%2Fprofile",
    "?handoff=job-confirmed&session_id=sess_synthetic1234", "?briefs=1", "/jobs", "/wish",
    "?liff.state=%2Fpartner-login%3Fflow%3Dverify", "?liff_state=%2Fprofile", "?liff.state=%3Fnext%3D%252Fprofile",
    "?liff.state=%2F&liff_state=%2Fpartner-login",
  ]) {
    const protectedUrl = new URL(root + suffix);
    for (const chooseAccount of [false, true]) {
      if (chooseAccount) protectedUrl.searchParams.set("account", "change");
      const request = new Request(protectedUrl);
      assert.equal(candidate.liffPrimaryBootstrapHtml(request, enabled), original.liffPrimaryBootstrapHtml(request), request.url);
      assert.equal(scriptOf(candidate.liffPrimaryBootstrapHtml(request, enabled)), scriptOf(sourceBootstrap(request, enabled)), request.url);
    }
  }
  for (const cookie of ["mmd_model_selected_job_session=sess_synthetic1234", "mmd_model_selected_job=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3Dsynthetic"]) {
    const request = new Request(root, { headers: { cookie } });
    assert.equal(candidate.liffPrimaryBootstrapHtml(request, enabled), original.liffPrimaryBootstrapHtml(request));
  }
});

test("actual patched login and dashboard reverify callbacks execute SDK and exchange before Fold, matching source", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected Webflow request before verification"); };
  try {
    for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
      for (const environment of ["published", "review", "developing"]) {
        for (const cookie of ["", "mmd_liff_boot=1; mmd_model_session_v1=SYNTHETIC_HINT_ONLY"]) {
          for (const query of [
            "liff.state=" + encodeURIComponent("/?flow=verify&source=model_login"),
            "source=model_dashboard_reverify", "flow=verify&source=model_dashboard_reverify",
            "liff.state=" + encodeURIComponent("/?source=model_dashboard_reverify"),
            "liff.state=" + encodeURIComponent("/?flow=verify&source=model_dashboard_reverify"),
          ]) {
            const url = new URL(`https://${host}/sigil/model/dashboard`);
            url.search = query;
            if (url.searchParams.has("liff.state")) {
              url.searchParams.set("liff.state", url.searchParams.get("liff.state") + `&liff_env=${environment}`);
            } else {
              url.searchParams.set("liff_env", environment);
            }
            const request = new Request(url, { headers: { cookie, "user-agent": "Line/15.0.0" } });
            const response = await candidate.default.fetch(request, enabled);
            assert.equal(response.status, 200);
            assert.equal(response.headers.get("location"), null);
            assert.equal(response.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
            const html = await response.text();
            assert.equal(html, sourceBootstrap(request, enabled));
            const run = await runBootstrap(html, { origin: url.origin });
            assert.deepEqual(run.events, ["init", "ready", "token", "exchange", "redirect"]);
            assert.equal(run.requests[0].url, "/v1/model/liff/exchange");
            assert.equal(run.requests[0].options.credentials, "include");
            assert.ok(run.requests[0].options.signal instanceof AbortSignal);
            assert.deepEqual(run.redirects, ["/sigil/model/console/fold" + (environment === "published" ? "" : `?liff_env=${environment}`)]);
            assert.equal(new URL(run.redirects[0], url).origin, url.origin);
            assert.deepEqual((await runBootstrap(html, { status: 401, body: { ok: false } })).redirects, []);
          }
        }
      }
    }
    const html = candidate.liffPrimaryBootstrapHtml(new Request(root), enabled);
    for (const reply of [{ status: 401, body: { ok: false } }, { status: 202, body: { ok: false, state: "identity_review_required" } }, { status: 202, body: { ok: true } }, { status: 200, body: { ok: true, state: "identity_review_required" } }, { status: 200, body: null }]) {
      assert.deepEqual((await runBootstrap(html, reply)).redirects, []);
    }
  } finally { globalThis.fetch = oldFetch; }
});

test("patched account chooser is source-identical, ignores only remembered jobs, and waits for a user action", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected request before account selection"); };
  try {
    for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
      for (const suffix of ["?account=change", "?flow=verify&account=change&liff_env=review", "?liff.state=%2F%3Fflow%3Dverify%26account%3Dchange"]) {
        for (const cookie of ["", "mmd_model_selected_job_session=sess_previous1234; mmd_model_selected_job=%2Fsigil%2Fconfirm%2Fjob-model%3Ft%3Dprevious-job; mmd_model_session_v1=SYNTHETIC_HINT_ONLY"]) {
          const request = new Request(`https://${host}/sigil/model/dashboard${suffix}`, {
            headers: { cookie, "user-agent": "Mozilla/5.0 external browser" },
          });
          const response = await candidate.default.fetch(request, enabled);
          assert.equal(response.status, 200);
          assert.equal(response.headers.get("location"), null);
          assert.equal(response.headers.get("x-mmd-model-entry"), "liff-primary-preboot-v1");
          const html = await response.text();
          assert.equal(html, sourceBootstrap(request, enabled));
          assert.match(html, /id="model-account-switch"/);
          assert.match(html, /ใช้ LINE บัญชีอื่น · อีเมล \/ QR/);
          assert.doesNotMatch(html, /\/v1\/model\/selected-job\/handoff|sess_previous1234|previous-job/);
          const run = await runBootstrap(html, { origin: new URL(request.url).origin });
          assert.deepEqual(run.events, []);
          assert.deepEqual(run.requests, []);
          assert.deepEqual(run.redirects, []);
        }
      }
    }
  } finally { globalThis.fetch = oldFetch; }
});

test("patched reset responds only at the enabled exact root and matches source without calling a backend", async () => {
  const oldFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls += 1; throw new Error("account reset must not call a backend"); };
  try {
    for (const origin of ["https://mmdbkk.com", "https://www.mmdbkk.com"]) {
      for (const ending of ["", "/"]) {
        const url = `${origin}/sigil/model/dashboard${ending}`;
        for (const [originHeader, action, expectedStatus] of [[origin, "restart", 200], ["https://untrusted.example", "restart", 403], ["", "restart", 403], [origin, "", 403], [origin, "logout", 403]]) {
          const headers = { "x-mmd-account-action": action, cookie: "mmd_member_session=SYNTHETIC_UNRELATED; mmd_model_session_v1=SYNTHETIC_MODEL" };
          if (originHeader) headers.origin = originHeader;
          const request = new Request(url, { method: "POST", headers });
          const expected = await sourceWorker.fetch(request.clone(), enabled);
          const actual = await candidate.default.fetch(request, enabled);
          assert.equal(actual.status, expectedStatus);
          assert.equal(actual.status, expected.status);
          assert.deepEqual([...actual.headers], [...expected.headers]);
          const body = await actual.text();
          assert.equal(body, await expected.text());
          assert.equal(actual.headers.get("cache-control"), "private, no-store");
          const cookies = actual.headers.get("set-cookie");
          if (expectedStatus === 200) {
            assert.deepEqual(JSON.parse(body), { ok: true, action: "model_browser_session_cleared" });
            assert.equal((cookies.match(/Max-Age=0/g) || []).length, 4);
            for (const name of ["mmd_model_session_v1", "mmd_liff_boot", "mmd_model_selected_job", "mmd_model_selected_job_session"]) {
              assert.ok(cookies.includes(`${name}=;`), name);
            }
            assert.match(cookies, /mmd_model_session_v1=; Path=\/v1\/model;/);
            assert.doesNotMatch(cookies, /mmd_member_session|SYNTHETIC/);
          } else {
            assert.equal(cookies, null);
          }
        }
      }
    }
    assert.equal(networkCalls, 0);
  } finally { globalThis.fetch = oldFetch; }
});

test("flag-off Webflow response and Partner callback remain deployed behavior", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response("<!doctype html><html><body>deployed presentation</body></html>", { headers: { "content-type": "text/html" } });
  try {
    for (const request of [new Request(root), new Request(root + "?liff.state=%3Fliff_env%3Dpublished", { headers: { cookie: "mmd_liff_boot=1" } })]) {
      const a = await original.default.fetch(request, {});
      const b = await candidate.default.fetch(request, {});
      assert.equal(b.status, a.status);
      assert.deepEqual([...b.headers], [...a.headers]);
      assert.equal(await b.text(), await a.text());
    }
    const partner = new Request("https://mmdbkk.com/sigil/model/dashboard?liff.state=%2Fpartner-login%3Fflow%3Dverify");
    const a = await original.default.fetch(partner, {});
    const b = await candidate.default.fetch(partner, enabled);
    assert.equal(await b.text(), await a.text());
    assert.equal(b.headers.get("x-mmd-model-entry"), "partner-liff-primary");
    for (const [path, env] of [
      [root, {}], [root, { MODEL_R5_FOLD_ENABLED: "false" }], [root, { MODEL_R5_FOLD_ENABLED: true }],
      [root + "/profile", enabled], [root + "//", enabled],
    ]) {
      const request = new Request(path, { method: "POST", headers: { origin: new URL(path).origin, "x-mmd-account-action": "restart" } });
      const oldResponse = await original.default.fetch(request.clone(), env);
      const newResponse = await candidate.default.fetch(request, env);
      assert.equal(newResponse.status, oldResponse.status);
      assert.deepEqual([...newResponse.headers], [...oldResponse.headers]);
      assert.equal(await newResponse.text(), await oldResponse.text());
    }
  } finally { globalThis.fetch = oldFetch; }
});

test("enabled retained account pages reuse the pinned live shell with only a synthetic navigation hint as reference", async () => {
  const oldFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls += 1; throw new Error("account shell must not call a backend"); };
  try {
    for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
      for (const view of ["jobs", "profile", "availability", "photos", "support", "more"]) {
        for (const ending of ["", "/"]) {
          for (const query of ["", "?lang=th", "?lang=en", "?lang=zh"]) {
            for (const method of ["GET", "HEAD"]) {
              const url = `https://${host}/sigil/model/dashboard/${view}${ending}${query}`;
              // The original needs only this navigation hint to render its
              // public shell. Neither request contains a Model auth cookie.
              const reference = await original.default.fetch(new Request(url, { method, headers: { cookie: "mmd_liff_boot=1" } }), {});
              const response = await candidate.default.fetch(new Request(url, { method }), enabled);
              assert.equal(response.status, 200, url);
              assert.equal(response.status, reference.status, url);
              assert.deepEqual([...response.headers], [...reference.headers], url);
              assert.equal(response.headers.get("x-mmd-ui-source"), "worker-rendered-liff-digital");
              assert.equal(response.headers.get("location"), null);
              assert.equal(response.headers.get("set-cookie"), null);
              const html = await response.text();
              const originalHtml = await reference.text();
              assert.equal(html, method === "HEAD" ? "" : attachModelProfileReadiness(originalHtml), "saved live renderer with profile readiness: " + url);
              if (method === "HEAD") {
                assert.equal(html, "");
              } else {
                assert.match(html, /credentials:"include",cache:"no-store"/);
                assert.match(html, /if\(e\.status===401\)return reverify\(\)/);
                assert.match(html, /e\.status===403&&\["identity_review_required","model_not_linked","model_not_found","model_identity_not_ready"\]/);
              }
            }
          }
        }
      }
    }
    assert.equal(networkCalls, 0);
  } finally { globalThis.fetch = oldFetch; }
});

test("account-page default-off and explicit contexts remain byte-identical to the saved live flow", async () => {
  const oldFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error("unexpected backend call in retained-route comparison"); };
  const sameResponse = async (request, env) => {
    let expected;
    try {
      expected = await original.default.fetch(request.clone(), env);
    } catch (error) {
      // The pinned live brief-page response has an existing renamed-variable
      // error. Preserve that explicit branch; account-page routing cannot fix it.
      assert.equal(new URL(request.url).searchParams.get("briefs"), "1");
      assert.equal(error.name, "ReferenceError");
      assert.equal(error.message, "method is not defined");
      await assert.rejects(candidate.default.fetch(request, env), { name: error.name, message: error.message });
      return;
    }
    const actual = await candidate.default.fetch(request, env);
    assert.equal(actual.status, expected.status, request.url);
    assert.deepEqual([...actual.headers], [...expected.headers], request.url);
    assert.equal(await actual.text(), await expected.text(), request.url);
  };
  try {
    for (const view of ["jobs", "profile", "availability", "photos", "support", "more"]) {
      for (const method of ["GET", "HEAD"]) {
        for (const query of ["", "?lang=th", "?lang=en", "?lang=zh"]) {
          for (const cookie of ["", "mmd_liff_boot=1"]) {
            for (const env of [{}, { MODEL_R5_FOLD_ENABLED: "false" }, { MODEL_R5_FOLD_ENABLED: true }]) {
              await sameResponse(new Request(`${root}/${view}${query}`, { method, headers: { cookie } }), env);
            }
          }
        }
      }
    }
    for (const query of [
      "?account=change", "?lang=TH", "?lang=", "?lang=en&lang=en", "?lang=en&unknown=", "?unknown=",
      "?flow=verify", "?flow=apply", "?source=model_login", "?liff_env=review", "?activation=synthetic",
      "?launch=pwa", "?liff.state=%2F%3Fflow%3Dverify", "?liff_state=", "?code=synthetic&state=synthetic",
      "?return_to=console", "?intent=job_board&job_id=JOB-SYNTHETIC", "?briefs=1", "?job_id=",
      "?handoff=job-confirmed&session_id=sess_synthetic1234",
    ]) {
      for (const cookie of ["", "mmd_liff_boot=1", "mmd_model_session_v1=SYNTHETIC_HINT_ONLY"]) {
        await sameResponse(new Request(root + "/profile" + query, { headers: { cookie } }), enabled);
      }
    }
    for (const suffix of ["/profile//", "//profile", "/%70rofile", "/profile%2f", "/profile/child", "/r5-qa/profile", "/history", "/partner-login"]) {
      await sameResponse(new Request(root + suffix), enabled);
    }
    for (const origin of ["http://mmdbkk.com", "https://mmdbkk.com:8443", "https://mmdbkk.com.example.invalid"]) {
      await sameResponse(new Request(origin + "/sigil/model/dashboard/profile"), enabled);
    }
    for (const method of ["POST", "PUT", "DELETE", "OPTIONS"]) {
      await sameResponse(new Request(root + "/profile", { method }), enabled);
    }
  } finally { globalThis.fetch = oldFetch; }
});

test("artifact writer preserves baseline and refuses conflicting or in-place output", async () => {
  const temp = await mkdtemp(join(tmpdir(), "model-r5-live-patch-"));
  try {
    const input = join(temp, "baseline.mjs"), output = join(temp, "patched.mjs");
    await writeFile(input, baseline);
    const written = await writeR5LiveBundle(input, output);
    assert.equal(written.output_sha256, OUTPUT_SHA256);
    assert.deepEqual(await readFile(input), baseline);
    assert.deepEqual(await readFile(output), result.bytes);
    assert.deepEqual(await writeR5LiveBundle(input, output), written);
    await assert.rejects(writeR5LiveBundle(input, input), /never overwrite the production baseline/);
    const conflicting = join(temp, "conflicting.mjs");
    await writeFile(conflicting, "keep");
    await assert.rejects(writeR5LiveBundle(input, conflicting), /existing output differs/);
    assert.equal(await readFile(conflicting, "utf8"), "keep");
  } finally { await rm(temp, { recursive: true, force: true }); }
});
