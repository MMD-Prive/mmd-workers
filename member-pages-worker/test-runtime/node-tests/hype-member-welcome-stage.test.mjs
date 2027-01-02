import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { readFile } from "node:fs/promises";
import { build } from "esbuild";
import { Miniflare } from "miniflare";

// Dedicated credential-free Stage QA. Bundle the actual production entry,
// but allow only an in-memory Telegram fixture transport. No live account,
// group, token, service binding, route or Cloudflare resource is involved.
test("HYPE welcome Stage: actual Workerd and SQLite claim/lease, no live transport", async () => {
  const root = fileURLToPath(new URL("../../../", import.meta.url));
  const config = await readFile(new URL("../../../telegram-worker/wrangler.toml", import.meta.url), "utf8");
  assert.match(config, /HYPE_MEMBER_JOIN_WELCOME_ENABLED = "false"/);
  const code = await build({
    stdin: {
      resolveDir: root, sourcefile: "hype-member-welcome-stage.js",
      contents: `export { default, HypeMemberWelcomeState } from "./telegram-worker/src/access-runtime.js";`,
    },
    bundle: true, write: false, format: "esm", platform: "neutral",
    external: ["cloudflare:*", "node:*"],
  });
  const standard = "-10055500001", premium = "-10055500002", preview = "-10055500003", chat = "-10055500004";
  const calls = [];
  const prohibited = [];
  let pin = null;
  let serial = 100;
  let holdGuide;
  let releaseGuide = null;
  let guideStarted;
  let resolveGuideStarted;
  let failingSend = false;
  const fixtures = {
    HYPE_MEMBER_JOIN_WELCOME_ENABLED: "true",
    TELEGRAM_WEBHOOK_SECRET_TOKEN: "stage-only-fixture",
    TELEGRAM_BOT_TOKEN: "stage-only-fake-token",
    TELEGRAM_STANDARD_GROUP_ID: standard,
    TELEGRAM_PREMIUM_GROUP_ID: premium,
    TELEGRAM_PREVIEW_GROUP_ID: preview,
    TELEGRAM_MMD_CHAT_GROUP_ID: chat,
    TELEGRAM_BOT_USERNAME: "mmdprivebot",
  };
  const fixtureOutbound = async request => {
    const url = new URL(request.url);
    if (url.hostname !== "api.telegram.org" || !url.pathname.startsWith("/botstage-only-fake-token/")) {
      prohibited.push(url.hostname);
      return new Response("External network forbidden", { status: 403 });
    }
    const method = url.pathname.split("/").at(-1);
    const payload = await request.json();
    if (![standard, premium, preview, chat].includes(String(payload.chat_id)) ||
        !["deleteMessage", "getChat", "sendMessage", "pinChatMessage"].includes(method)) {
      prohibited.push(method);
      return Response.json({ ok: false }, { status: 403 });
    }
    calls.push({ method, payload });
    if (method === "getChat") {
      if (holdGuide) { resolveGuideStarted?.(); await holdGuide; }
      return Response.json({ ok: true, result: { id: Number(premium), type: "supergroup", ...(pin ? { pinned_message: pin } : {}) } });
    }
    if (method === "sendMessage") {
      if (failingSend) { failingSend = false; return Response.json({ ok: false, error_code: 503 }, { status: 503 }); }
      return Response.json({ ok: true, result: { message_id: ++serial, text: payload.text } });
    }
    if (method === "pinChatMessage") {
      const guide = calls.findLast(c => c.method === "sendMessage" && c.payload.chat_id === premium);
      pin = { message_id: payload.message_id, text: guide?.payload.text };
    }
    return Response.json({ ok: true, result: true });
  };
  const runtime = new Miniflare({
    workers: [{
      config: {
        type: "worker", name: "hype-member-welcome-stage", compatibilityDate: "2026-01-20",
        manifest: { mainModule: "index.mjs", modules: { "index.mjs": { type: "esm", contents: code.outputFiles[0].text } } },
        env: {
          ...Object.fromEntries(Object.entries(fixtures).map(([k, value]) => [k, { type: "text", value }])),
          HYPE_MEMBER_WELCOME_STATE: { type: "durable-object", workerName: "hype-member-welcome-stage", exportName: "HypeMemberWelcomeState" },
        },
        exports: { HypeMemberWelcomeState: { type: "durable-object", storage: "sqlite" } },
      },
      dev: { outboundService: { type: "fetcher", handler: fixtureOutbound } },
    }],
  });
  const join = async (c, messageId, { bot = false, secret = fixtures.TELEGRAM_WEBHOOK_SECRET_TOKEN } = {}) => {
    const response = await runtime.dispatchFetch("https://stage-fixture.internal/telegram/webhook", {
      method: "POST", headers: { "content-type": "application/json", "X-Telegram-Bot-Api-Secret-Token": secret },
      body: JSON.stringify({ update_id: 200, message: { message_id: messageId,
        chat: { id: Number(c), type: "supergroup" },
        new_chat_members: [{ id: 10001, first_name: "stage-fixture-private-name", is_bot: bot }],
      } }),
    });
    return { status: response.status, body: await response.json() };
  };
  const messages = c => calls.filter(x => x.method === "sendMessage" && x.payload.chat_id === c);
  try {
    const standardResults = await Promise.all(Array.from({ length: 8 }, () => join(standard, 100)));
    assert.equal(standardResults.filter(x => x.body.welcome_sent).length, 1);
    assert.equal(messages(standard).length, 1);
    assert.match(messages(standard)[0].payload.text, /STANDARD/);
    assert.doesNotMatch(messages(standard)[0].payload.text, /stage-fixture-private-name/);
    assert.equal((await join(standard, 101, { bot: true })).body.welcome_sent, false);
    assert.equal((await join(standard, 102, { secret: "wrong" })).status, 401);
    assert.equal(messages(standard).length, 1);
    // Confirm a genuine rejoin has a new event ID and is welcomed once.
    assert.equal((await join(standard, 103)).body.welcome_sent, true);
    failingSend = true;
    assert.equal((await join(standard, 104)).body.welcome_sent, false);
    assert.equal((await join(standard, 104)).body.welcome_sent, false);
    assert.equal(messages(standard).length, 3); // one failed attempt, never repeated

    // Real SQLite lease: first Premium event waits during getChat, second
    // event must leave its claim available for Telegram retry, not pin twice.
    holdGuide = new Promise(resolve => { releaseGuide = resolve; });
    guideStarted = new Promise(resolve => { resolveGuideStarted = resolve; });
    const first = join(premium, 201);
    await guideStarted;
    const busy = await join(premium, 202);
    assert.equal(busy.status, 503);
    releaseGuide();
    holdGuide = null;
    assert.equal((await first).body.welcome_sent, true);
    assert.equal((await join(premium, 202)).body.welcome_sent, true);
    assert.equal((await join(premium, 202)).body.welcome_sent, false);
    assert.equal(messages(premium).length, 2);
    assert.equal(calls.filter(x => x.method === "pinChatMessage").length, 1);

    const discussion = await join(chat, 301);
    assert.equal(discussion.status, 200);
    assert.equal(discussion.body.handled, false); // existing preview discussion FAQ lane
    assert.equal(messages(chat).length, 0);
    assert.equal((await join(preview, 302)).body.welcome_sent, true);
    assert.match(messages(preview)[0].payload.text, /Preview/);
    assert.equal((await join("-10055500099", 303)).body.handled, false);
    assert.deepEqual(prohibited, []);
  } finally {
    releaseGuide?.();
    await runtime.dispose();
  }
});
