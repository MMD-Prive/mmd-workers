import assert from "node:assert/strict";
import { test } from "node:test";
import { runInNewContext } from "node:vm";

import worker, { isModelR5AccountPage } from "./src/index.js";
import { attachModelProfileReadiness } from "./src/model-profile-readiness.js";

const enabled = { MODEL_R5_FOLD_ENABLED: "true" };
const root = "https://mmdbkk.com/sigil/model/dashboard";
const views = ["jobs", "profile", "availability", "photos", "support", "more"];
const languages = ["", "?lang=th", "?lang=en", "?lang=zh"];

test("r5 account-page guard allows only the six retained views on approved HTTPS origins", () => {
  for (const origin of ["https://mmdbkk.com", "https://www.mmdbkk.com"]) {
    for (const view of views) {
      for (const ending of ["", "/"]) {
        for (const query of languages) {
          for (const method of ["GET", "HEAD"]) {
            const request = new Request(`${origin}/sigil/model/dashboard/${view}${ending}${query}`, { method });
            assert.equal(isModelR5AccountPage(request, enabled), true, request.url);
          }
        }
      }
    }
  }
});

test("account-page routing requires the exact feature flag and is independent of navigation cookies", () => {
  for (const cookie of ["", "MODEL_R5_FOLD_ENABLED=true", "mmd_liff_boot=1", "mmd_model_selected_job_session=sess_synthetic1234"]) {
    const request = new Request(root + "/profile", { headers: { cookie } });
    for (const env of [undefined, null, {}, { MODEL_R5_FOLD_ENABLED: "false" }, { MODEL_R5_FOLD_ENABLED: true }, { MODEL_R5_FOLD_ENABLED: "TRUE" }]) {
      assert.equal(isModelR5AccountPage(request, env), false);
    }
    assert.equal(isModelR5AccountPage(request, enabled), true);
  }
  assert.equal(isModelR5AccountPage(new Request(root + "/profile?MODEL_R5_FOLD_ENABLED=true"), enabled), false);
});

test("account-page guard rejects other origins, methods, path shapes and non-account destinations", () => {
  for (const origin of ["http://mmdbkk.com", "https://mmdbkk.com:8443", "https://mmdbkk.com.example.invalid", "https://model.mmdbkk.com", "https://example.invalid"]) {
    assert.equal(isModelR5AccountPage(new Request(origin + "/sigil/model/dashboard/profile"), enabled), false, origin);
  }
  for (const suffix of ["", "/", "/Profile", "/profile//", "//profile", "/%70rofile", "/profile%2f", "/profile/child", "/r5-qa/profile", "/jobs/active", "/history", "/briefs", "/wish", "/partner-login", "/manifest.webmanifest"]) {
    assert.equal(isModelR5AccountPage(new Request(root + suffix), enabled), false, suffix);
  }
  for (const method of ["POST", "PUT", "PATCH", "DELETE", "OPTIONS"]) {
    assert.equal(isModelR5AccountPage(new Request(root + "/profile", { method }), enabled), false, method);
  }
});

test("account-page guard permits one existing lowercase language value and rejects all extra query keys", () => {
  for (const query of [
    "?lang=", "?lang", "?lang=TH", "?lang=EN", "?lang=Zh", "?lang=fr", "?lang=%20en", "?lang=en%20",
    "?lang=en&lang=en", "?lang=th&lang=zh", "?Lang=en", "?=", "?lang=en&=",
    "?flow=verify", "?flow=", "?account=change", "?source=model_login", "?source=",
    "?liff.state=%2F%3Fflow%3Dverify", "?liff.state=", "?liff_state=", "?code=synthetic&state=synthetic",
    "?liff_env=review", "?launch=pwa", "?intent=job_board&job_id=JOB-SYNTHETIC", "?job_id=",
    "?session_id=sess_synthetic1234", "?return_to=console", "?next=", "?activation=", "?handoff=", "?briefs=1",
    "?lang=en&flow=", "?lang=en&unknown=", "?unknown=",
  ]) {
    assert.equal(isModelR5AccountPage(new Request(root + "/profile" + query), enabled), false, query);
  }
});

test("account-page guard serializes without dependencies for the pinned live patch", () => {
  const serialized = runInNewContext("(" + isModelR5AccountPage.toString() + ")", { URL });
  for (const suffix of ["/jobs", "/profile/?lang=en", "/more?lang=zh", "/more#history", "/photos?lang=TH", "/support?lang=en&flow=", "/profile//", "/r5-qa/profile"]) {
    const request = new Request(root + suffix);
    assert.equal(serialized(request, enabled), isModelR5AccountPage(request, enabled), suffix);
    assert.equal(serialized(request, {}), false);
  }
});

test("enabled account pages serve only the existing public shell without a UI cookie or server data access", async () => {
  const originalFetch = globalThis.fetch;
  let networkCalls = 0;
  globalThis.fetch = async () => { networkCalls += 1; throw new Error("account shell must not fetch account data"); };
  try {
    for (const host of ["mmdbkk.com", "www.mmdbkk.com"]) {
      for (const view of views) {
        for (const ending of ["", "/"]) {
          for (const query of languages) {
            for (const method of ["GET", "HEAD"]) {
              const url = `https://${host}/sigil/model/dashboard/${view}${ending}${query}`;
              // Navigation hint only: no Model session or identity is supplied.
              const expected = await worker.fetch(new Request(url, { method, headers: { cookie: "mmd_liff_boot=1" } }), {});
              const response = await worker.fetch(new Request(url, { method }), enabled);
              assert.equal(response.status, 200, url);
              assert.deepEqual([...response.headers], [...expected.headers], url);
              assert.equal(response.headers.get("x-mmd-ui-source"), "worker-rendered-liff-digital");
              assert.equal(response.headers.get("location"), null);
              assert.equal(response.headers.get("set-cookie"), null);
              const html = await response.text();
              const originalHtml = await expected.text();
              assert.equal(html, method === "HEAD" ? "" : attachModelProfileReadiness(originalHtml), url);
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
  } finally { globalThis.fetch = originalFetch; }
});

test("disabled and explicit account-page contexts retain the previous MiniApp or callback flow", async () => {
  for (const view of views) {
    for (const env of [{}, { MODEL_R5_FOLD_ENABLED: "false" }, { MODEL_R5_FOLD_ENABLED: true }]) {
      const response = await worker.fetch(new Request(`${root}/${view}`), env);
      assert.equal(response.status, 302);
      assert.equal(response.headers.get("x-mmd-model-entry"), "line-miniapp-handoff-v1");
    }
  }
  for (const query of [
    "?account=change", "?lang=TH", "?lang=en&lang=en", "?unknown=", "?flow=verify",
    "?launch=pwa", "?liff.state=%2F%3Fflow%3Dverify", "?return_to=console",
    "?intent=job_board&job_id=JOB-SYNTHETIC", "?handoff=job-confirmed&session_id=sess_synthetic1234",
  ]) {
    for (const cookie of ["", "mmd_liff_boot=1"]) {
      const request = new Request(root + "/profile" + query, { headers: { cookie } });
      const expected = await worker.fetch(request.clone(), {});
      const response = await worker.fetch(request, enabled);
      assert.equal(response.status, expected.status, query);
      assert.deepEqual([...response.headers], [...expected.headers], query);
      assert.equal(await response.text(), await expected.text(), query);
    }
  }
});
