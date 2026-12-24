import test from "node:test";
import assert from "node:assert/strict";
import { parseTravelOrigin } from "../src/my-mms-travel-origin.mjs";
import { computeGoogleDistanceMeters } from "../src/my-mms-travel-runtime.mjs";

test("only a precise device fix inside Thailand is accepted", () => {
  assert.deepEqual(parseTravelOrigin({ latitude: 13.7, longitude: 100.5, accuracy: 20 }), { latitude: 13.7, longitude: 100.5 });
  for (const bad of [null, [], {}, { latitude: 13.7, longitude: 100.5 }, { latitude: "13.7", longitude: 100.5, accuracy: 1 }, { latitude: 51.5, longitude: 0, accuracy: 1 },
    { latitude: 13.7, longitude: 100.5, accuracy: -1 }, { latitude: 13.7, longitude: 100.5, accuracy: 1, address: "x" }]) assert.throws(() => parseTravelOrigin(bad), { code: "TRAVEL_LOCATION_INVALID" });
  assert.throws(() => parseTravelOrigin({ latitude: 13.7, longitude: 100.5, accuracy: 1001 }), { code: "TRAVEL_LOCATION_INACCURATE" });
});

test("distance ignores traffic and fails closed", async () => {
  let sent;
  const base = { latitude: 13.7, longitude: 100.5, destination: "ปลายทาง", apiKey: "k" };
  assert.equal(await computeGoogleDistanceMeters({ ...base, fetchImpl: async (_u, init) => { sent = init; return Response.json({ routes: [{ distanceMeters: 5230 }] }); } }), 5230);
  assert.equal(sent.headers["X-Goog-FieldMask"], "routes.distanceMeters");
  assert.equal(JSON.parse(sent.body).routingPreference, "TRAFFIC_UNAWARE");
  await assert.rejects(computeGoogleDistanceMeters({ ...base, latitude: undefined }), { code: "TRAVEL_ORIGIN_UNAVAILABLE" });
  await assert.rejects(computeGoogleDistanceMeters({ ...base, apiKey: "" }), { code: "GOOGLE_ROUTES_NOT_CONFIGURED" });
  await assert.rejects(computeGoogleDistanceMeters({ ...base, fetchImpl: async () => Response.json({}) }), { code: "GOOGLE_DISTANCE_UNAVAILABLE" });
  await assert.rejects(computeGoogleDistanceMeters({ ...base, fetchImpl: async () => new Response(null, { status: 403 }) }), { code: "GOOGLE_ROUTES_UNAVAILABLE" });
  await assert.rejects(computeGoogleDistanceMeters({ ...base, fetchImpl: async () => { throw new Error("x"); } }), { code: "GOOGLE_ROUTES_UNAVAILABLE" });
});
