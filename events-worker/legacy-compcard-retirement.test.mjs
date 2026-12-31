import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import test from "node:test";

test("shared cron never runs the retired compcard publisher, even with old flags enabled", async () => {
  const source = readFileSync(new URL("./src/model-eta-wrapper.js", import.meta.url), "utf8");
  assert.doesNotMatch(source, /compcard-daily\.js|runCompcardDailyScheduled/);
  const start = source.indexOf("  async scheduled(controller, env, ctx) {");
  const end = source.indexOf("\n  },", start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const env = new Proxy({ HYPE_COMPCARD_ENABLED: "true", HYPE_STANDARD_ENABLED: "true" }, {
    get(target, key) {
      if (String(key).startsWith("HYPE_")) throw new Error("retired compcard lane accessed");
      return target[key];
    },
  });
  const controller = { scheduledTime: Date.parse("2026-11-30T00:45:00Z") };
  const scheduled = runInNewContext("({" + source.slice(start, end + 4) + "}).scheduled", {
    runShortNoticeModelReconfirm: async actual => {
      assert.equal(actual, env);
      calls.push(["short"]);
      return { ok: true };
    },
    runModelSafetyWatch: async (actual, { now }) => {
      assert.equal(actual, env);
      calls.push(["safety", now]);
      return { ok: true, reviews: [] };
    },
    runModelReconfirmSweep: async (actual, { now }) => {
      assert.equal(actual, env);
      calls.push(["reconfirm", now]);
      return { review_required: false };
    },
    baseWorker: { scheduled: async (tick, actual) => {
      assert.equal(actual, env);
      calls.push(["legacy", tick.scheduledTime]);
    } },
    drainAftercareOwner: async (actual, now) => {
      assert.equal(actual, env);
      calls.push(["aftercare", now]);
    },
  });
  let queued;
  await scheduled(controller, env, { waitUntil(value) { queued = value; } });
  assert.ok(queued);
  assert.deepEqual(Array.from(await queued, (result) => result.status), ["fulfilled", "fulfilled", "fulfilled", "fulfilled", "fulfilled"]);
  assert.deepEqual(calls, [["short"], ...["safety", "reconfirm", "legacy", "aftercare"].map(name => [name, controller.scheduledTime])]);

  calls.length = 0;
  await scheduled({ scheduledTime: controller.scheduledTime + 60_000 }, env, { waitUntil(value) { queued = value; } });
  await queued;
  assert.deepEqual(calls, [["short"]]);

  calls.length = 0;
  await scheduled({ scheduledTime: controller.scheduledTime + 5 * 60_000 }, env, { waitUntil(value) { queued = value; } });
  await queued;
  assert.deepEqual(calls, [["short"], ["safety", controller.scheduledTime + 5 * 60_000]]);
});
