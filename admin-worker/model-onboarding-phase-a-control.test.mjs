import test from "node:test";
import assert from "node:assert/strict";
import { handleModelOnboardingControl } from "./src/model-onboarding-phase-a-control.js";
import { handlePhaseAControlDurableRequest } from "./src/model-onboarding-phase-a.js";

function harness() {
  const storage = new Map();
  let gate = Promise.resolve();
  const state = { storage: { get: async key => storage.get(key), put: async (key, value) => storage.set(key, structuredClone(value)) }, blockConcurrencyWhile(fn) { const next = gate.then(fn, fn); gate = next.catch(() => {}); return next; } };
  const env = { MODEL_ACTIVATION_COORDINATOR: { idFromName: name => name, get: () => ({ fetch: (url, init = {}) => handlePhaseAControlDurableRequest(state, new Request(url, init)) }) } };
  const actor = { id: "per", role: "owner", nonce: "signed-session-nonce" };
  return { env, actor, storage };
}

test("owner application control defaults paused and requires server role, same origin and CSRF", async () => {
  const h = harness();
  const url = "https://mmdbkk.com/v1/admin/model-onboarding/control";
  const read = await handleModelOnboardingControl(new Request(url), h.env, h.actor);
  const initial = await read.json();
  assert.equal(initial.accepting_new_applications, false);
  assert.match(initial.csrf_token, /^[0-9a-f]{64}$/);

  const forgedRole = await handleModelOnboardingControl(new Request(url), h.env, { id: "staff", role: "admin", nonce: "x" });
  assert.equal(forgedRole.status, 403);
  const forgedCsrf = await handleModelOnboardingControl(new Request(url, { method: "POST", headers: { origin: "https://mmdbkk.com", "content-type": "application/json", "x-mmd-csrf": "forged" }, body: JSON.stringify({ accepting_new_applications: true }) }), h.env, h.actor);
  assert.equal(forgedCsrf.status, 403);
  const crossOrigin = await handleModelOnboardingControl(new Request(url, { method: "POST", headers: { origin: "https://attacker.example", "content-type": "application/json", "x-mmd-csrf": initial.csrf_token }, body: JSON.stringify({ accepting_new_applications: true }) }), h.env, h.actor);
  assert.equal(crossOrigin.status, 403);

  const opened = await handleModelOnboardingControl(new Request(url, { method: "POST", headers: { origin: "https://mmdbkk.com", "content-type": "application/json", "x-mmd-csrf": initial.csrf_token }, body: JSON.stringify({ accepting_new_applications: true }) }), h.env, h.actor);
  const openedBody = await opened.json();
  assert.equal(openedBody.accepting_new_applications, true);
  assert.equal(openedBody.changed_by, "per");
  assert.ok(openedBody.changed_at);
  assert.equal(h.storage.get("phase_a_control_audit").length, 1);
});
