import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import worker, { isModelOnboardingPhaseARequest, shouldServePhaseAAfterBootstrap } from "./src/index.js";
import { modelOnboardingPhaseAHtml } from "./src/model-onboarding-phase-a-page.js";

test("normal Webflow home is not replaced by Phase A after LIFF bootstrap", async () => {
  const request = new Request("https://mmdbkk.com/sigil/model/dashboard", { headers: { cookie: "mmd_liff_boot=1" } });
  assert.equal(shouldServePhaseAAfterBootstrap(request), true);
  const originalFetch = globalThis.fetch;
  const document = '<html data-wf-page="dashboard"><body>MY MODEL Webflow</body></html>';
  globalThis.fetch = async () => new Response(document, { headers: { 'content-type': 'text/html' } });
  try {
    const response = await worker.fetch(request);
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-mmd-route-owner"), "model-dashboard-presentation-worker");
    assert.equal(response.headers.get("x-mmd-ui-source"), "webflow-dashboard-proxy");
    assert.equal(response.headers.get("x-mmd-model-entry"), null);
    assert.equal(await response.text(), document);
  } finally { globalThis.fetch = originalFetch; }
  assert.equal(shouldServePhaseAAfterBootstrap(new Request("https://mmdbkk.com/sigil/model/dashboard?liff.state=%3Fflow%3Dverify", { headers: { cookie: "mmd_liff_boot=1" } })), false);
  assert.equal(shouldServePhaseAAfterBootstrap(new Request("https://mmdbkk.com/sigil/model/dashboard?return_to=wish", { headers: { cookie: "mmd_liff_boot=1" } })), false);
  assert.equal(shouldServePhaseAAfterBootstrap(new Request("https://mmdbkk.com/sigil/model/dashboard", { headers: { cookie: "mmd_liff_boot=1; mmd_model_session_v1=signed" } })), false);
});

test("explicit apply entry stays within the registered Mini App and has no media or video call controls", async () => {
  const entry = new Request("https://mmdbkk.com/sigil/model/dashboard?flow=apply");
  assert.equal(isModelOnboardingPhaseARequest(entry), true);
  const handoff = await worker.fetch(entry);
  assert.equal(handoff.status, 302);
  assert.match(handoff.headers.get("location"), /^https:\/\/miniapp\.line\.me\/2010864854-N34SgCqq\/\?flow=apply$/);

  const inLiff = await worker.fetch(new Request("https://mmdbkk.com/sigil/model/dashboard?flow=apply", { headers: { cookie: "mmd_liff_boot=1" } }));
  const html = await inLiff.text();
  assert.match(html, /private_opt_in:false/);
  assert.match(html, /per_only_remark/);
  assert.match(html, /กำลังรอ MMD ตรวจสอบ/);
  assert.match(html, /3 \/ 3 · ตรวจสอบและส่ง/);
  assert.doesNotMatch(html, /สะดวกวิดีโอคอล|เลือกเวลาที่สะดวก|preferred_at_bangkok"\)/);
  assert.doesNotMatch(html, /type=["']file["']|upload-url|upload-complete|R2|Drive/i);
  const scripts = [...html.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)];
  for (const script of scripts) new vm.Script(script[1]);
  const nested = new Request("https://mmdbkk.com/sigil/model/dashboard?liff.state=%3Fflow%3Dapply&access_token=opaque");
  assert.equal(isModelOnboardingPhaseARequest(nested), true);
  const callback = await worker.fetch(nested);
  assert.equal(callback.headers.get("x-mmd-model-entry"), "phase-a-no-media-v1");
  assert.match(callback.headers.get("set-cookie"), /^mmd_liff_boot=1; Path=\/sigil\/model\/dashboard; Max-Age=120; Secure; SameSite=Lax$/);
});

test("onboarding markup offers separate self description, Public gender and conditional Private gender", () => {
  const html = modelOnboardingPhaseAHtml("published");
  for (const id of ["selfDescription", "selfDescriptionCustom", "publicGender", "privateOpt", "privateGender", "privateGenderBox"]) assert.match(html, new RegExp(`id="${id}"`));
  assert.match(html, /if\(!privateOn\)\$\("privateGender"\)\.value=""/);
  assert.match(html, /nextBangkokReviewTime/);
  assert.match(html, /data-mmd-app-digital="v1"/);
  assert.match(html, /DIGITAL MODEL WORKSPACE/);
  assert.match(html, /--mmd-bg:#080907/);
  assert.doesNotMatch(html, /mw2-hero|background-image:url/i);
  assert.match(html, /ผู้ชาย[\s\S]*เกย์[\s\S]*ไบฯ[\s\S]*ระบุเอง[\s\S]*ยังไม่ระบุ/);
  assert.equal((html.match(/<option value="all">ทั้งคู่<\/option>/g) || []).length, 2);
  assert.match(html, /\$\("boundary"\)\.showModal\(\)/);
  assert.match(html, /6aa586601bf3d46fb15c5699_05-tiny-mark-512px\.webp/);
  assert.match(html, /family=Manrope/);
  assert.match(html, /Noto\+Sans\+Thai/);
  assert.match(html, /applications_paused/);
  assert.doesNotMatch(html, /overflow-x:\s*auto|touch-action:\s*pan-x/);
});

async function runApplicantScript(response, { sdk, fetch, location, runStallTimer = false }) {
  const js = [...(await response.text()).matchAll(/<script>([\s\S]*?)<\/script>/g)].at(-1)[1];
  const nodes = new Map();
  const makeNode = () => ({ addEventListener() {}, classList: { add() {} }, textContent: "" });
  const timers = new Map();
  await vm.runInNewContext(js, {
    window: { liff: sdk },
    document: {
      getElementById(id) {
        if (!nodes.has(id)) nodes.set(id, makeNode());
        return nodes.get(id);
      },
      querySelectorAll: () => [],
    },
    location, fetch,
    setTimeout(fn, ms) { timers.set(ms, fn); return ms; },
    clearTimeout(id) { timers.delete(id); },
  });
  await new Promise(setImmediate);
  if (runStallTimer) timers.get(8000)?.();
  return nodes.get("title").textContent;
}

test("apply consumes the primary callback and sends one inspect after the secondary callback", async () => {
  const initial = "https://mmdbkk.com/sigil/model/dashboard?liff.state=%2F%3Fflow%3Dapply";
  const secondary = "https://mmdbkk.com/sigil/model/dashboard?flow=apply";
  const calls = [];
  const location = { href: initial };
  const fetch = async (path, options) => {
    calls.push([path, options.method, JSON.parse(options.body)]);
    return Response.json({ state: "applications_paused" }, { status: 423 });
  };
  const sdk = {
    async init({ liffId }) {
      assert.equal(liffId, "2010864854-N34SgCqq");
      if (location.href === initial) location.href = secondary;
    },
    isLoggedIn: () => true,
    getIDToken: () => "mock-line-id",
    login: () => assert.fail("unexpected login redirect"),
  };
  const first = await worker.fetch(new Request(initial));
  const cookie = first.headers.get("set-cookie").split(";")[0];
  await runApplicantScript(first, { sdk, fetch, location });
  assert.equal(location.href, secondary);
  assert.equal(calls.length, 0);

  const second = await worker.fetch(new Request(location.href, { headers: { cookie } }));
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("location"), null);
  assert.equal(await runApplicantScript(second, { sdk, fetch, location }), "พักรับใบสมัครใหม่ชั่วคราว");
  assert.deepEqual(calls, [["/v1/model/liff/exchange", "POST", {
    flow: "phase_a_no_media", action: "inspect", idToken: "mock-line-id", environment: "published",
  }]]);
});

test("apply stops with an error if LIFF fails or does not leave the first callback", async () => {
  const path = "https://mmdbkk.com/sigil/model/dashboard?";
  const fetch = () => assert.fail("unexpected identity exchange");
  const fail = await worker.fetch(new Request(path + "flow=apply", { headers: { cookie: "mmd_liff_boot=1" } }));
  assert.equal(await runApplicantScript(fail, {
    sdk: { init: async () => { throw Error("mock-init-error"); } }, fetch,
  }), "ยังเริ่มสมัครไม่ได้");
  const primary = await worker.fetch(new Request(path + "liff.state=%2F%3Fflow%3Dapply", { headers: { cookie: "mmd_liff_boot=1" } }));
  assert.equal(await runApplicantScript(primary, {
    sdk: { init: async () => {} }, fetch, runStallTimer: true,
  }), "ยังเริ่มสมัครไม่ได้");
});
