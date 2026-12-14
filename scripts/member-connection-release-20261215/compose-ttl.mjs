import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";

export const BASELINE_SHA256 = "458d2f1a68f0cbf40a535645164a5dbf74a71fb17084f471fd59211c5f9f4be8";
export const SOURCE_PR = "https://github.com/MMD-Prive/mmd-workers/pull/3556";
export const SOURCE_MERGE = "cfb8e005347935004faa5a793377d0019d1a748f";
export const sha256 = value => createHash("sha256").update(value).digest("hex");

// Self-contained for read-only remote composition and a later reviewed upload.
// The three substitutions are exactly the merged #3556 source delta, adjusted
// only for this compiled bundle's existing identifier suffixes.
export function rewriteMemberReads3522(source) {
  if (typeof source !== "string") throw new TypeError("Expected Worker module source");
  if (/\b(?:sessionStorageTtl|MIN_KV_TTL_SECONDS2)\b/.test(source)) {
    throw new Error("TTL delta is already present or identifiers conflict");
  }
  const replaceOnce = (before, after, label) => {
    const at = source.indexOf(before);
    if (at < 0 || source.indexOf(before, at + before.length) >= 0) {
      throw new Error("Expected one exact #3556 anchor: " + label);
    }
    source = source.slice(0, at) + after + source.slice(at + before.length);
  };
  replaceOnce(
    '// member-pages-worker/src/my-mmd-canonical-entitlement-bridge.js\nvar SESSION_COOKIE14 = "__Host-mmd_liff_session";\nvar SESSION_TTL_SECONDS4 = 15 * 60;\n',
    '// member-pages-worker/src/my-mmd-canonical-entitlement-bridge.js\nvar SESSION_COOKIE14 = "__Host-mmd_liff_session";\nvar SESSION_TTL_SECONDS4 = 15 * 60;\nvar MIN_KV_TTL_SECONDS2 = 60;\n',
    "canonical retention constant"
  );
  replaceOnce(
    '    const ttl = remainingSessionTtl(refreshedSession);\n    await env.LIFF_IDENTITY_KV.put(sessionRef.key, JSON.stringify(refreshedSession), { expirationTtl: ttl });',
    '    const ttl = sessionStorageTtl(refreshedSession);\n    if (ttl === 0) return { unavailable: true };\n    await env.LIFF_IDENTITY_KV.put(sessionRef.key, JSON.stringify(refreshedSession), { expirationTtl: ttl });',
    "canonical refresh write"
  );
  replaceOnce(
    'function remainingSessionTtl(session = {}) {\n  const remaining = Math.ceil((Number(session.expires_at || 0) - Date.now()) / 1e3);\n  if (!Number.isFinite(remaining) || remaining <= 0) return 1;\n  return Math.max(1, Math.min(SESSION_TTL_SECONDS4, remaining));\n}\n__name(remainingSessionTtl, "remainingSessionTtl");',
    'function sessionStorageTtl(session) {\n  const remaining = Math.ceil((Number(session.expires_at) - Date.now()) / 1e3);\n  if (!Number.isFinite(remaining) || remaining <= 0) return 0;\n  // Workers KV requires at least 60s even for a 30s read-only overlap.\n  // Keep expires_at and all read-grace fields intact for the actual access checks.\n  return Math.max(MIN_KV_TTL_SECONDS2, Math.min(SESSION_TTL_SECONDS4, remaining));\n}\n__name(sessionStorageTtl, "sessionStorageTtl");',
    "canonical storage TTL function"
  );
  return source;
}

export function composeMemberReads3522(source) {
  const before = sha256(source);
  if (before !== BASELINE_SHA256) throw new Error("Active #3522 reader SHA mismatch: " + before);
  const output = rewriteMemberReads3522(source);
  return { output, before, after: sha256(output) };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const baseDir = dirname(fileURLToPath(import.meta.url));
  const inputPath = resolve(process.argv[2] || baseDir + "/baseline/member-reads-3522.mjs");
  const outputPath = resolve(process.argv[3] || baseDir + "/candidate/member-reads-3522.mjs");
  const result = composeMemberReads3522(await readFile(inputPath, "utf8"));
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(outputPath, result.output);
  await writeFile(baseDir + "/transform.json", JSON.stringify({ name: "rewriteMemberReads3522", function: rewriteMemberReads3522.toString(), before: result.before, after: result.after }, null, 2) + "\n");
  console.log(JSON.stringify({ module: "member-reads-3522.mjs", before: result.before, after: result.after, outputPath }));
}
