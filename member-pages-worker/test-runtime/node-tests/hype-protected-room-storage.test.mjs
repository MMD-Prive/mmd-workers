import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

test("HYPE Owner can review a durable exception once and read its history", async () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const bundle = await build({
    stdin: {
      resolveDir: root, sourcefile: "hype-room-test.js",
      contents: `import { protectedRoomControl } from "./telegram-worker/src/protected-room-control.js";
        export { HypeProtectedRoomState } from "./telegram-worker/src/protected-room-lifecycle.js";
        export default { fetch: protectedRoomControl };`,
    },
    format: "esm", bundle: true, write: false, platform: "neutral",
  });
  const userId = "81000001";
  const runtime = new Miniflare({
    workers: [{
      config: {
        type: "worker", name: "hype-room-test", compatibilityDate: "2026-01-20",
        manifest: { mainModule: "index.mjs", modules: { "index.mjs": { type: "esm", contents: bundle.outputFiles[0].text } } },
        env: {
          HYPE_PROTECTED_ROOM_STATE: { type: "durable-object", workerName: "hype-room-test", exportName: "HypeProtectedRoomState" },
          HYPE_ROOM_OWNER_SECRET: { type: "text", value: "test-secret" },
          HYPE_PROTECTED_ROOM_TEST_USERS: { type: "text", value: userId },
        },
        exports: { HypeProtectedRoomState: { type: "durable-object", storage: "sqlite" } },
      },
    }],
  });
  async function control(body) {
    return runtime.dispatchFetch("https://telegram-worker.internal/__internal/hype/protected-rooms", {
      method: "POST", headers: { "x-hype-room-secret": "test-secret" }, body: JSON.stringify(body),
    });
  }
  try {
    const namespace = await runtime.getDurableObjectNamespace("HYPE_PROTECTED_ROOM_STATE", "hype-room-test");
    const subject = namespace.get(namespace.idFromName(userId));
    const join = await subject.fetch("https://protected-telegram.internal/", {
      method: "POST", body: JSON.stringify({ operation: "join", room: "black", userId, inviteLink: "fixture" }),
    });
    assert.equal((await join.json()).state, "pending_owner_review");
    const audit = await (await control({ operation: "audit" })).json();
    assert.equal(audit.items[0].cases.length, 1);
    const decision = {
      operation: "review", ref: audit.items[0].ref, room: "black",
      eventId: audit.items[0].cases[0].id, decision: "acknowledge",
    };
    assert.equal((await control(decision)).status, 200);
    assert.equal((await control(decision)).status, 409);
    const refreshed = await (await control({ operation: "audit" })).json();
    assert.deepEqual(refreshed.items[0].cases, []);
    assert.deepEqual(refreshed.items[0].history.map(x => x.outcome), ["owner_acknowledge", "pending_owner_review"]);
  } finally {
    await runtime.dispose();
  }
});
