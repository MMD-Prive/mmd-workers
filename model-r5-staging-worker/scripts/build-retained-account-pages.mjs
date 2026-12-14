// Capture only public HTML from the preserved production module. No request
// identity, API response, session cookie or current repository UI is an input.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

export const RETAINED_BASELINE_SHA256 = "9c690fb52be4eb8f25d221402ff76c06b799a373f55119d2b89b516aa7cc017b";
const views = ["jobs", "profile", "availability", "photos", "support", "more"];
const sha256 = value => createHash("sha256").update(value).digest("hex");

export async function loadPinnedRetainedFactory(bytes) {
  assert.equal(sha256(bytes), RETAINED_BASELINE_SHA256, "retained pages require the exact preserved production module");
  // Export in memory only. The downloaded module and deployed wrapper are not
  // edited or rebuilt, and its internal response factory receives no cookies.
  const module = Buffer.concat([Buffer.from(bytes), Buffer.from("\nexport { digitalDashboardResponse as retainedLiveResponse };\n")]);
  return import("data:text/javascript;base64," + module.toString("base64"));
}

export async function buildRetainedAccountSnapshot(bytes) {
  const pinned = await loadPinnedRetainedFactory(bytes);
  const templates = {}, pages = {};
  const previousFetch = globalThis.fetch;
  globalThis.fetch = () => { throw new Error("retained public shell generation must not call a network or backend"); };
  try {
    for (const view of views) {
      const url = `https://mmdbkk.com/sigil/model/dashboard/${view}?lang=th`;
      const response = pinned.retainedLiveResponse(new Request(url));
      assert.equal(response.status, 200);
      assert.equal(response.headers.get("set-cookie"), null);
      assert.equal(response.headers.get("x-mmd-ui-source"), "worker-rendered-liff-digital");
      const html = await response.text();
      const querySlots = [...html.matchAll(/href="\/sigil\/model\/(?:dashboard(?:\/(?:jobs|profile|availability|photos|support|more))?|console)\?lang=th"/g)].length;
      assert.equal(html.split("?lang=th").length - 1, querySlots, "all language slots must be the original fixed navigation hrefs");
      assert.equal(html.split('function reverify(){var u=new URL(MINI);u.searchParams.set("source","model_dashboard_reverify");location.assign(u.toString())}').length, 2);
      templates[view] = html;
      pages[view] = { canonical_url: url, bytes: Buffer.byteLength(html), sha256: sha256(html), language_href_slots: querySlots };
    }
  } finally {
    globalThis.fetch = previousFetch;
  }
  return {
    receipt: {
      baseline_sha256: RETAINED_BASELINE_SHA256,
      baseline_bytes: bytes.length,
      renderer: "digitalDashboardResponse",
      environment: "published",
      base_language: "th",
      server_fetches: 0,
      source_rebuild: false,
      known_deployed_constraint: "The first LV15 decoration script retains its deployed __name/__name2 references; the separate canonical API script is unchanged.",
      pages,
    },
    templates,
  };
}

export function serializeRetainedAccountSnapshot(snapshot) {
  return "// Generated from the SHA-pinned production public-shell factory. Do not edit.\n" +
    "// Rebuild with MODEL_R5_LIVE_BASELINE pointing to the preserved entry.js.\n" +
    "export const RETAINED_ACCOUNT_BASELINE = Object.freeze(" + JSON.stringify(snapshot.receipt, null, 2) + ");\n" +
    "export const RETAINED_ACCOUNT_TEMPLATES = Object.freeze(" + JSON.stringify(snapshot.templates, null, 2) + ");\n";
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const baseline = process.env.MODEL_R5_LIVE_BASELINE || process.argv[2];
  assert.ok(baseline, "set MODEL_R5_LIVE_BASELINE to the preserved production entry.js");
  const snapshot = await buildRetainedAccountSnapshot(await readFile(baseline));
  const output = fileURLToPath(new URL("../src/artifacts/retained-account-templates.js", import.meta.url));
  await mkdir(dirname(output), { recursive: true });
  await writeFile(output, serializeRetainedAccountSnapshot(snapshot));
  console.log(JSON.stringify({ output, baseline_sha256: snapshot.receipt.baseline_sha256, views: views.length, bytes: Buffer.byteLength(serializeRetainedAccountSnapshot(snapshot)) }));
}
