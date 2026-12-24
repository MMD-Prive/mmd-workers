import assert from "node:assert/strict";
import test from "node:test";
import { modelChangedAt, modelLinkReplaced } from "./model-link-currency.mjs";

const edit = event => `[MMD JOB EDIT v1] ${JSON.stringify(event)}`;
const AT = "2026-12-24T05:00:00.700Z", second = Math.floor(Date.parse(AT) / 1000);

test("only an edit that changed the model replaces earlier model links", () => {
  const changed = { fldEcDkF7CH9VixWM: `Remark\n${edit({ at: AT, model_changed: true })}\n${edit({ at: "2026-12-25T00:00:00Z", model_changed: false })}` };
  assert.equal(modelChangedAt(changed), Date.parse(AT));
  assert.equal(modelLinkReplaced(changed, { role: "model", iat: second - 1 }), true);
  assert.equal(modelLinkReplaced(changed, { role: "model", iat: second }), false, "a link made right after the change works");
  assert.equal(modelLinkReplaced(changed, { role: "customer", iat: second - 1 }), false, "the customer keeps the same link");
});

test("price edits, earlier edits without the flag, and broken notes replace nothing", () => {
  for (const note of ["", edit({ at: AT, model_changed: false }), edit({ at: AT }), "[MMD JOB EDIT v1] {broken", edit({ at: "x", model_changed: true })]) {
    assert.equal(modelLinkReplaced({ fldwl9Gs5tYlXG5ls: note }, { role: "model", iat: 1 }), false);
  }
});
