import assert from "node:assert/strict";
import test from "node:test";

import { handleAdminJobBoardPublish, handleAdminJobBoardEntryMode, isAdminJobBoardEntryModeRequest, normalizePublishInput } from "../src/job-board-owner-publish.js";

test("admin job board publish preserves the short broadcast URL", async () => {
  const upstreamBroadcast = "https://mmdbkk.com/j/ABCDEF123456";
  const env = {
    PUBLIC_JOB_BOARD_WORKER: {
      fetch: async (request) => {
        assert.equal(request.url, "https://public-job-board.internal/__internal/job-board/publish");
        assert.equal(request.method, "POST");
        const published = await request.json();
        assert.equal(published.area, "สาทร");
        assert.equal(published.venue_name, "Fixture Venue");
        return Response.json({
          ok: true,
          job: {
            id: "JOB-20260929-ABCDEF123456",
            broadcast_url: upstreamBroadcast,
          },
        }, { status: 201 });
      },
    },
  };

  const response = await handleAdminJobBoardPublish(
    new Request("https://mmdbkk.com/v1/admin/job-board/publish", {
      method: "POST",
      headers: { "content-type": "application/json", "idempotency-key": "test-publish-key-0001" },
      body: JSON.stringify({
        board_text: "งานถ่ายแบบ 2 ชั่วโมง\nลูกค้านิสัยดี มีมารยาท",
        customer_gender: "male",
        area: " สาทร ",
        province: "กรุงเทพมหานคร",
        venue_name: " Fixture Venue ",
      }),
    }),
    env,
    { role: "owner", id: "per" },
  );

  assert.equal(response.status, 200);
  const data = await response.json();
  assert.equal(data.ok, true);
  assert.equal(data.broadcast_url, upstreamBroadcast);
  assert.equal(data.job.broadcast_url, upstreamBroadcast);
  assert.equal(data.board_destination, "https://sigil.mmdbkk.com/public/api/jobs/JOB-20260929-ABCDEF123456");
  assert.match(data.broadcast_url, /^https:\/\/mmdbkk\.com\/j\/ABCDEF123456$/);
});

test("publish normalization preserves legacy area inputs while accepting only an explicit venue", () => {
  const base = { board_text: "Fixture brief" };
  const separate = normalizePublishInput({ ...base, area: "สาทร", district: "บางรัก", province: "กรุงเทพมหานคร", location_name: "Legacy area", venue_name: "Fixture Venue" });
  assert.equal(separate.area, "สาทร");
  assert.equal(separate.venue_name, "Fixture Venue");
  assert.equal(normalizePublishInput({ ...base, area: "สาทร", province: "กรุงเทพมหานคร" }).venue_name, undefined);
  const province = normalizePublishInput({ ...base, province: "กรุงเทพมหานคร", location_name: "Legacy area" });
  assert.equal(province.area, "กรุงเทพมหานคร");
  assert.equal(province.venue_name, undefined);
  const legacyLocation = normalizePublishInput({ ...base, location_name: " Legacy area " });
  assert.equal(legacyLocation.area, "Legacy area");
  assert.equal(legacyLocation.venue_name, undefined);
  const district = normalizePublishInput({ ...base, district: "สาทร", province: "กรุงเทพมหานคร", location_name: "Legacy area", venue_name: "" });
  assert.equal(district.area, "สาทร");
  assert.equal(district.venue_name, undefined);
  assert.equal(normalizePublishInput({ ...base, venue_name: " ", location_name: "Legacy area" }).venue_name, undefined);
  const legacyWithVenue = normalizePublishInput({ ...base, location_name: "Legacy area", venue_name: "Fixture Venue" });
  assert.equal(legacyWithVenue.area, "Legacy area");
  assert.equal(legacyWithVenue.venue_name, "Fixture Venue");
  assert.equal(normalizePublishInput({ ...base, venue_name: "x".repeat(200) }).venue_name.length, 160);
});

test("publish entry option is explicit and older retry payloads retain their fingerprint", () => {
  const base = { board_text: "Fixture brief", world: "public" };
  const legacy = normalizePublishInput(base);
  assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(legacy)), "application_entry_mode"), false);
  for (const application_entry_mode of ["my_model", "direct"]) {
    assert.equal(normalizePublishInput({ ...base, application_entry_mode }).application_entry_mode, application_entry_mode);
  }
  assert.equal(normalizePublishInput({ ...base, listing_kind: "recruitment", application_entry_mode: "my_model" }).application_entry_mode, "my_model");
  assert.throws(() => normalizePublishInput({ ...base, application_entry_mode: "automatic" }), /job_entry_mode_invalid/);
  assert.throws(() => normalizePublishInput({ ...base, application_entry_mode: null }), /job_entry_mode_invalid/);
  assert.throws(() => normalizePublishInput({ ...base, world: "private", application_entry_mode: "direct" }), /job_entry_mode_private_requires_my_model/);
  assert.equal(normalizePublishInput({ ...base, world: "private", application_entry_mode: "my_model" }).application_entry_mode, "my_model");
});

test("entry-mode owner endpoint uses the existing broadcast route and validates before bridging", async () => {
  const path = "/v1/admin/jobs/broadcast/JOB-20261214-ABCDEF123456/entry-mode";
  assert.equal(isAdminJobBoardEntryModeRequest(path, "POST"), true);
  assert.equal(isAdminJobBoardEntryModeRequest(path, "GET"), false);
  assert.equal(isAdminJobBoardEntryModeRequest(path + "/extra", "POST"), false);
  assert.equal(isAdminJobBoardEntryModeRequest("/v1/admin/job-board/JOB-20261214-ABCDEF123456/entry-mode", "POST"), false);
  let bridged = 0;
  const env = { PUBLIC_JOB_BOARD_WORKER: { fetch() { bridged++; throw new Error("unexpected bridge"); } } };
  const request = input => new Request("https://www.mmdbkk.com" + path, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
  });
  const owner = { id: "fixture-owner", role: "owner" };
  const timestamp = "2026-12-14T12:00:00.000Z";
  for (const input of [null, [], "direct"]) assert.equal((await handleAdminJobBoardEntryMode(request(input), env, owner)).status, 400);
  for (const application_entry_mode of [undefined, "", "automatic", null]) {
    const response = await handleAdminJobBoardEntryMode(request({ application_entry_mode, expected_updated_at: timestamp }), env, owner);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "job_entry_mode_invalid");
  }
  for (const expected_updated_at of [undefined, "", "invalid", null, 1]) {
    const response = await handleAdminJobBoardEntryMode(request({ application_entry_mode: "direct", expected_updated_at }), env, owner);
    assert.equal(response.status, 400);
    assert.equal((await response.json()).error, "job_updated_at_required");
  }
  assert.equal(bridged, 0);
});
