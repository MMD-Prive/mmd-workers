import assert from "node:assert/strict";
import test from "node:test";

import { renderApprovedAdminLogin } from "./src/admin-login-page.js";

const MMS_LOGIN = "https://mmdbkk.com/internal/admin/login?next=/internal/admin/mms";

test("MMS partner login uses MMD + SĪGIL 2027 Final composition and canonical access scope", async () => {
  const response = renderApprovedAdminLogin(new Request(MMS_LOGIN), {
    next: "/internal/admin/mms",
  });
  const html = await response.text();
  const csp = response.headers.get("content-security-policy") || "";

  assert.equal(response.status, 200);
  assert.ok(csp.includes("font-src data:"));
  assert.match(csp, /img-src https:\/\/cdn\.prod\.website-files\.com data:/);
  assert.match(html, /data-initial-lane="partner"/);
  assert.match(html, /data-layout="mmd-sigil-2027"/);
  assert.match(html, /data-density="compact"/);

  assert.equal(html.split('data:font/woff2;base64,').length - 1, 3);
  assert.ok(html.includes('Internal Admin</p>'));
  assert.ok(html.includes('<h1 class="title">Enter the <br><em>Back Office</em></h1>'));
  assert.ok(html.includes('เลือกบัญชีเพื่อเข้าสู่ระบบหลังบ้าน'));
  assert.match(html, /MANAGED ACCOUNTS/);
  assert.match(html, /data-lane="owner"[\s\S]*?<b>MMD Privé<\/b><small>SĪGIL System<\/small>/);
  assert.match(html, /data-lane="partner"[\s\S]*?<b>MMS<\/b><small>Male Massage<\/small>/);
  assert.match(html, /class="mms-brand" src="data:image\/webp;base64,/);
  assert.match(html, /class="mmd-brand" src="data:image\/webp;base64,/);
  assert.match(html, /สำหรับ MMS Partner ใช้เข้าสู่ระบบควบคุมการทำงานหลังบ้านของ Male Massage เท่านั้น/);
  assert.match(html, /MMS Partner Operations · Male Massage Back Office/);
  assert.match(html, /Enter Back Office/);

  assert.ok(html.includes('Design &amp; Code by Per · 2027'));
  assert.ok(html.includes('@media(max-width:800px)'));
  assert.ok(html.includes('.lane.is-active'));
  assert.ok(html.includes('class="privacy partner-policy"'));
  assert.ok(html.includes('name="action" value="partner_login"'));
  assert.ok(html.includes('id="partnerSignupForm"'));
  assert.ok(html.includes('id="partnerRecoverForm"'));
  assert.ok(!html.includes('ใช้รหัสจำลองเท่านั้น'));
});

test("2027 Partner keeps its own form, scope and recovery controls across lane changes", async () => {
  const { JSDOM } = await import("jsdom");
  const html = await renderApprovedAdminLogin(new Request(MMS_LOGIN), {
    next: "/internal/admin/mms",
  }).text();
  const dom = new JSDOM(html, { url: MMS_LOGIN, runScripts: "outside-only" });
  const { window } = dom;
  const { document } = window;
  const one = selector => document.querySelector(selector);
  const calls = [];
  window.fetch = async (path, options) => {
    calls.push({ path, options });
    return Response.json({ ok: false }, { status: 401 });
  };
  try {
    for (const script of document.scripts) window.eval(script.textContent);
    assert.equal(one('[data-panel="owner"]').hidden, true);
    assert.equal(one('[data-panel="partner"]').hidden, false);
    one("#partnerUsername").value = "qa-partner";
    one("#partnerPassword").value = "fixture-partner-only";
    one('[data-lane="owner"]').click();
    assert.equal(one('[data-panel="partner"]').hidden, true);
    one('[data-lane="partner"]').click();
    one('[data-toggle="partnerPassword"]').click();
    assert.equal(one("#partnerPassword").type, "text");
    one('[data-toggle="partnerPassword"]').click();
    assert.equal(one("#partnerPassword").type, "password");
    one("#partnerLoginForm .go").click();
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(calls.length, 1);
    const { path, options } = calls[0];
    assert.equal(path, "/internal/admin/login/session");
    assert.equal(options.method, "POST");
    assert.equal(options.credentials, "same-origin");
    assert.deepEqual(Object.fromEntries(new URLSearchParams(options.body)), {
      action: "partner_login", username: "qa-partner", password: "fixture-partner-only",
    });
    assert.equal(one("#partnerMessage").getAttribute("role"), "alert");
    for (const panel of ["signup", "recover"]) {
      one('[data-open="' + panel + '"]').click();
      assert.equal(one("[data-subpanel]:not([hidden])").dataset.subpanel, panel);
    }
    assert.equal(calls.length, 1);
  } finally {
    window.close();
  }
});
