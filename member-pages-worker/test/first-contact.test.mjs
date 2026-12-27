import assert from "node:assert/strict";
import { register } from "node:module";
import { test } from "node:test";
import { FIRST_CONTACT_API, FIRST_CONTACT_PREVIEW_ISSUER } from "../../shared/first-contact.mjs";

register(`data:text/javascript,${encodeURIComponent(`
  export function resolve(specifier, context, nextResolve) {
    if (specifier === "cloudflare:workers") return {
      url: "data:text/javascript,export class WorkerEntrypoint {};export class DurableObject {}",
      shortCircuit: true,
    };
    return nextResolve(specifier, context);
  }
`)}`);
const { default: worker } = await import("../src/model-console-live-entrypoint.js");

const ORIGIN = "https://mmdbkk.com";
const UID = "U" + "a".repeat(32);
const CONTACT = { stage: "contact", name: "ลูกค้าทดสอบ", email: "TEST@example.com", phone: "+66 81-234-5678" };
const PREFERENCES = {
  stage: "preferences", world: "private", model_preference: "both", body_type: "สมส่วน", skin_tone: "ไม่จำกัด", budget: "100000_plus",
};

function fixture() {
  const saved = new Map();
  const env = {
    AIRTABLE_BASE_ID: "fake-base",
    AIRTABLE_API_KEY: "fake-key",
    LINE_LOGIN_CHANNEL_ID: "test-channel",
    LIFF_SESSION_SECRET: "first-contact-test-only-32-characters-long",
    LINE_ID_TOKEN_VERIFIER: { async fetch(request) {
      const form = new URLSearchParams(await request.text());
      if (form.get("id_token") !== "valid-token") return Response.json({}, { status: 400 });
      return Response.json({ sub: UID, aud: "test-channel", exp: Date.now() / 1000 + 300 });
    } },
    AIRTABLE_HTTP: { async fetch(request) {
      if (request.method === "GET") {
        const formula = new URL(request.url).searchParams.get("filterByFormula");
        const records = [...saved.values()].filter(({ fields }) => formula.includes(fields.inbox_id) && formula.includes(fields.line_user_id));
        return Response.json({ records });
      }
      assert.equal(request.method, "PATCH");
      const data = await request.json();
      assert.deepEqual(data.performUpsert.fieldsToMergeOn, ["inbox_id"]);
      const record = data.records[0];
      saved.set(record.fields.inbox_id, record);
      return Response.json({ records: [record] });
    } },
  };
  return {
    env, saved,
    submit(body, origin = ORIGIN) {
      return worker.fetch(new Request(ORIGIN + FIRST_CONTACT_API, {
        method: "POST",
        headers: { origin, "content-type": "application/json" },
        body: JSON.stringify({ id_token: "valid-token", ...body }),
      }), env);
    },
    issue(gender, issuer = FIRST_CONTACT_PREVIEW_ISSUER) {
      return worker.fetch(new Request(issuer, {
        method: "POST",
        headers: { "x-mmd-service-binding": "telegram-worker", "content-type": "application/json" },
        body: JSON.stringify({ gender }),
      }), env);
    },
  };
}

test("first contact page opens from nested LIFF state without starting a member session", async () => {
  const { env } = fixture();
  const state = encodeURIComponent("/?intent=first-contact");
  const response = await worker.fetch(new Request(ORIGIN + "/member/liff?liff.state=" + state), env);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("set-cookie"), null);
  const html = await response.text();
  assert.match(html, /บันทึกแล้วไปต่อ/);
  assert.match(html, /href="\/profiles#profiles-audience-female"/);
  assert.match(html, /href="\/booking"/);
  assert.doesNotMatch(html, /\/member\/api\/liff\/start/);
  const www = await worker.fetch(new Request("https://www.mmdbkk.com/member/liff?liff.state=" + state), env);
  assert.equal(www.headers.get("location"), ORIGIN + "/member/liff?liff.state=" + state);
});

test("contact persists first and the received female Preview choice opens public links", async () => {
  const f = fixture();
  const issued = await f.issue("female");
  assert.equal(issued.status, 200);
  const { handoff } = await issued.json();
  assert.doesNotMatch(handoff, /female/);
  assert.equal((await f.submit(PREFERENCES)).status, 409);
  assert.equal(f.saved.size, 0);
  const result = await f.submit({ ...CONTACT, handoff });
  assert.equal(result.status, 200);
  assert.deepEqual(await result.json(), { ok: true, stage: "contact" });
  const contact = [...f.saved.values()][0].fields;
  assert.equal(contact.member_email, "test@example.com");
  assert.equal(contact.member_phone, "+66812345678");
  assert.equal(contact.line_user_id, UID);
  const detail = JSON.parse(contact.payload_json);
  assert.equal(detail.gender, "female");
  assert.equal(detail.gender_source, "telegram_preview_self_reported");
  assert.equal((await f.submit(CONTACT)).status, 200);
  assert.equal(f.saved.size, 1);
  const finished = await f.submit(PREFERENCES);
  assert.deepEqual(await finished.json(), { ok: true, stage: "preferences", show_public_links: true });
  const preferences = JSON.parse([...f.saved.values()][1].fields.payload_json);
  assert.equal(preferences.contact_ref, contact.inbox_id);
  assert.equal(preferences.budget_max_thb, null);
  assert.equal(preferences.budget_choice, "100000_plus");
});

test("public writes ignore client-asserted identity and gender, and reject the wrong budget or origin", async () => {
  const f = fixture();
  assert.equal((await f.submit(CONTACT, "https://other.example")).status, 403);
  assert.equal((await f.submit({ ...CONTACT, id_token: "bad-token" })).status, 401);
  assert.equal((await f.issue("female", ORIGIN + "/__internal/first-contact/telegram-preview")).status, 404);
  const { handoff } = await (await f.issue("prefer_not_to_say")).json();
  const tampered = (handoff.startsWith("0") ? "1" : "0") + handoff.slice(1);
  assert.equal((await f.submit({ ...CONTACT, handoff: tampered })).status, 200);
  const expired = JSON.parse([...f.saved.values()][0].fields.payload_json);
  assert.equal(expired.entry_source, "telegram_preview");
  assert.equal(expired.handoff_status, "expired");
  assert.equal(expired.gender, undefined);
  assert.equal((await f.submit({ ...CONTACT, handoff, gender: "female", line_user_id: "forged" })).status, 200);
  const fields = [...f.saved.values()][0].fields;
  assert.equal(fields.line_user_id, UID);
  assert.equal(JSON.parse(fields.payload_json).gender, undefined);
  assert.equal((await f.submit({ ...PREFERENCES, world: "public" })).status, 400);
  const done = await f.submit({ ...PREFERENCES, world: "public", budget: "7000" });
  assert.equal((await done.json()).show_public_links, false);
  assert.equal((await f.submit({ ...PREFERENCES, world: "public", budget: "3500" })).status, 200);
  assert.equal((await f.submit({ ...PREFERENCES, world: "private", budget: "3500" })).status, 400);
});
