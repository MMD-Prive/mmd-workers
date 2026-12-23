// Writes the admin payments page into a module, because the Worker cannot read files.
// Run after editing webflow/internal/admin/payments/payment-review-simple.html.
import { readFileSync, writeFileSync } from "node:fs";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8").replace(/\r\n/g, "\n");
export const SOURCE = "webflow/internal/admin/payments/payment-review-simple.html";
export const TARGET = "admin-worker/src/payments-workspace-page.generated.js";
export const render = () => "// Generated from " + SOURCE + " by scripts/build-payments-workspace-page.mjs. Do not edit.\n"
  + "export const PAYMENTS_WORKSPACE_HTML = " + JSON.stringify(read(SOURCE)) + ";\n";
export const current = () => read(TARGET);
if (process.argv[1]?.endsWith("build-payments-workspace-page.mjs")) writeFileSync(new URL("../" + TARGET, import.meta.url), render());
