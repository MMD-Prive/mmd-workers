import assert from "node:assert/strict";
import test from "node:test";
import { localFiles } from "./next-lv/next-lv-assets.mjs";

// Pull the runtime's own date helper out of next-runtime.js and run it as shipped.
const js = localFiles["next-runtime.js"];
const start = js.indexOf("  const TH_MONTHS = [");
const end = js.indexOf("\n  };\n", start) + "\n  };\n".length;
assert.ok(start > 0 && end > start, "date helper present");
const make = (B) => new Function("B", `${js.slice(start, end)}; return date;`)(B);
const date = make(undefined);

test("calendar dates render as Thai short dates without Date parsing", () => {
  assert.equal(date("2026-12-15"), "15 ธ.ค. 2569");
  assert.equal(date("2027-01-01"), "1 ม.ค. 2570");
  assert.equal(date(" 2026-03-09 "), "9 มี.ค. 2569");
});

test("timestamps use Bangkok time, and never fall back to raw ISO", () => {
  assert.equal(date("2026-12-15T17:30:00Z"), "16 ธ.ค. 2569");
  assert.equal(date("2026-12-15 23:59:59+07:00"), "15 ธ.ค. 2569");
  // Even if the engine cannot parse a timestamp, the calendar day is still Thai.
  const realParse = Date.parse;
  Date.parse = () => NaN;
  try { assert.equal(date("2026-12-15 23:59:59+0700"), "15 ธ.ค. 2569"); } finally { Date.parse = realParse; }
});

test("empty stays empty; non-date text goes to the bridge formatter", () => {
  assert.equal(date(""), null);
  assert.equal(date(null), null);
  assert.equal(make({ formatMemberDate: (v, l) => `bridge:${v}:${l}` })("soon"), "bridge:soon:th");
  assert.ok(!js.includes("const date = (v) => (v && B ? B.formatMemberDate(v, 'th') : null);"));
});
