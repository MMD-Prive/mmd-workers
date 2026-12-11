import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { sigilPaletteCss } from "./next-lv/next-lv-assets.mjs";
import { bootstrap } from "./next-lv/next-lv-bootstrap.mjs";
import { assets as brandAssets } from "./pr23-art.mjs";

// booking-qa-gateway.mjs imports its siblings by their flat dist/ names, so it is read as source here.
const gateway = await readFile(new URL("./booking-qa-gateway.mjs", import.meta.url), "utf8");

test("Home and Booking share one SĪGIL palette from the design-system SIGIL tokens", () => {
  assert.ok(bootstrap["next-runtime.css"].includes(sigilPaletteCss));
  assert.match(gateway, /import \{curatedHeaderCss, reviewHeroAssets, sigilPaletteCss\} from '\.\/next-lv-assets\.mjs';/);
  assert.match(gateway, /export const curatedBookingCss = `\$\{curatedHeaderCss\}\n\$\{sigilPaletteCss\}\n/);
  for (const value of ["#0d0b0a", "#16120f", "rgba(255,241,218,.15)"]) assert.ok(sigilPaletteCss.includes(value), value);
  // The cool teal blacks it replaces must not come back inside the palette itself.
  const rules = sigilPaletteCss.replace(/\/\*[\s\S]*?\*\//g, "");
  for (const old of ["#0b0e0f", "#0d1111", "#131718", "#1b2020"]) assert.ok(!rules.includes(old), old);
  // Every rule is scoped to the SĪGIL app, so Curated (ivory) pages are untouched.
  for (const rule of rules.split("}").map(r => r.trim()).filter(Boolean)) {
    assert.match(rule.split("{")[0], /#app\.dark|#app#app\.dark|body\[data-world="sigil"\]/, rule);
  }
});

test("Booking hides the design-preview rail and serves the SĪGIL mark and the checking-access photo", () => {
  assert.match(gateway, /body > \.review-rail, body > \.mobile-review \{ display: none !important; \}/);
  const keys = JSON.parse(gateway.match(/const bookingBrandKeys = (\[[^\]]+\]);/)[1].replace(/'/g, '"'));
  assert.deepEqual(keys, ["brand/mmd-2027.webp", "brand/sigil-2027.webp", "booking-art/checking-access.webp"]);
  for (const key of keys) {
    const bytes = Buffer.from(brandAssets[key].split(",")[1], "base64");
    assert.match(bytes.subarray(0, 12).toString("latin1"), /^RIFF....WEBP$/s, key);
  }
});
