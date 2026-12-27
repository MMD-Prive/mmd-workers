import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { bookingImages } from "./kenji-booking-art.mjs";
import { localFiles } from "./next-lv/next-lv-assets.mjs";

// booking-qa-gateway.mjs imports its siblings by their flat dist/ names, so it is read as source here.
const gateway = await readFile(new URL("./booking-qa-gateway.mjs", import.meta.url), "utf8");
const key = "kenji-booking/private-booking-cover.webp";

test("SĪGIL booking cover is its own Kenji image, 1400 × 1000 WebP", () => {
  const bytes = Buffer.from(bookingImages[key], "base64");
  assert.equal(bytes.toString("latin1", 0, 4), "RIFF");
  assert.equal(bytes.toString("latin1", 8, 12), "WEBP");
  assert.equal(bytes.toString("latin1", 12, 16), "VP8 ");
  // VP8 frame header: width and height (14 bits each) follow the start code.
  assert.equal(bytes.readUInt16LE(26) & 0x3fff, 1400);
  assert.equal(bytes.readUInt16LE(28) & 0x3fff, 1000);
  assert.ok(bytes.length < 120_000, `${bytes.length} bytes`);
});

test("Home runtime cover uses it; access screens keep the access-check portrait", () => {
  const js = localFiles["next-lv.js"];
  assert.match(js, /image\(privateMode \? 'kenji-booking\/private-booking-cover\.webp' : 'kenji-booking\/curated-mobile\.webp', privateMode \? 'Kenji หันแฟ้มเข้าหาลูกค้า'/);
  assert.ok(js.includes("booking-art/checking-access.webp"), "access page still uses checking-access");
});

test("Booking pages serve the cover and swap only the SĪGIL booking cover", () => {
  assert.match(gateway, /import \{bookingImages\} from '\.\/kenji-booking-art\.mjs';/);
  assert.match(gateway, /url\.pathname === prefix\+'kenji-booking\/private-booking-cover\.webp'/);
  assert.match(gateway, /bookingImages\['kenji-booking\/private-booking-cover\.webp'\]/);
  assert.ok(gateway.includes("app.querySelectorAll('.kenji-booking-cover.is-private .kenji-booking-photo img')"));
  assert.ok(gateway.includes("cover.src = '/booking-test/kenji-booking/private-booking-cover.webp';"));
  assert.ok(gateway.includes("if (document.body.dataset.world !== 'sigil') return;"));
});
