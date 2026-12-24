import test from "node:test";
import assert from "node:assert/strict";
import currentWorker from "../src/my-mmd-runtime-index.js";
import worker from "../src/my-mmd-line-identity-bridge.js";

const LINE_ID = `U${"a".repeat(32)}`;

for (const rename of ["Synthetic VIP", "Synthetic - SVIP -", "Synthetic Black Card"]) {
  test(`a LINE rename ending "${rename}" gives no level, profile or access`, async (t) => {
    t.mock.method(currentWorker, "fetch", async () => Response.json({ ok: true, data: { member_exists: false } }));
    const env = {
      AIRTABLE_API_KEY: "test",
      AIRTABLE_BASE_ID: "appTest",
      AIRTABLE_HTTP: { async fetch(request) {
        assert.equal(request.method, "GET", "nothing is written");
        const table = decodeURIComponent(new URL(request.url).pathname.split("/").pop());
        return Response.json({ records: table === "MMD — LINE OFC Client Import Staging"
          ? [{ id: "recRename01", fields: { "LINE User ID": LINE_ID, "Current LINE Rename": rename } }] : [] });
      } },
    };
    const response = await worker.fetch(new Request("https://auth.internal/__internal/member-status/resolve", {
      method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ line_user_id: LINE_ID }),
    }), env, {});
    const body = await response.json();
    assert.deepEqual(body, { ok: true, data: { member_exists: false } });
  });
}
