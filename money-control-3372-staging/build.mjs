// Run with esbuild 0.28.1 installed locally or ESBUILD_MODULE pointing to that version.
import { createRequire } from "node:module";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { ORIGIN } from "./origin.mjs";
const require = createRequire(import.meta.url);
const { build, version } = require(process.env.ESBUILD_MODULE || "esbuild");
if (version !== "0.28.1") throw Error("Expected esbuild 0.28.1");
const directory = fileURLToPath(new URL(".", import.meta.url));
const stagingAuthHost = {
  name: "money-control-staging-owner-host",
  setup(builder) {
    builder.onLoad({filter:/\/(credential-bound-admin-session|admin-login-hero-worker-core)\.js$/}, async ({path}) => {
      let contents = await readFile(path, "utf8");
      const replace = (pattern, value) => {
        const matches = [...contents.matchAll(new RegExp(pattern.source, "g"))];
        if (matches.length !== 1) throw Error("Pinned Owner source changed: " + path);
        contents = contents.replace(pattern, () => value);
      };
      if (path.endsWith("/credential-bound-admin-session.js")) {
        replace(/const ALLOWED_ORIGINS = new Set\(\[[\s\S]*?\]\);/, "const ALLOWED_ORIGINS = new Set([" + JSON.stringify(ORIGIN) + "]);");
      } else {
        replace(/const ADMIN_GATE_ALLOWED_BASE_URLS = new Set\(\[[\s\S]*?\]\);/, "const ADMIN_GATE_ALLOWED_BASE_URLS = new Set([" + JSON.stringify(ORIGIN) + "]);");
        replace(/new URL\(raw, "https:\/\/mmdbkk\.com"\)/, "new URL(raw, " + JSON.stringify(ORIGIN) + ")");
      }
      return { contents, loader: "js" };
    });
  },
};
await build({
  absWorkingDir: directory,
  entryPoints: ["adapter.mjs", "fixtures.mjs"],
  outdir: ".build", outExtension: {".js":".mjs"}, bundle: true, format: "esm",
  platform: "neutral", target: "es2022", plugins: [stagingAuthHost],
});
