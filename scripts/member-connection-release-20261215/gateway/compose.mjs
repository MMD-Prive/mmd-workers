import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const BASELINE_SHA256 = "b1cb6d6ab3de6133d46032e02809e09064ffc1aea0eb116462e4722b2909f3f6";
export const CANDIDATE_SHA256 = "7e308c36eeab5c81695dc53b99e2bd0eb529ac743e2de7f1623ec812a897c364";
export const PREVIOUS_RELEASE = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";
export const NEXT_RELEASE = "d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45";
export const sha256 = value => createHash("sha256").update(value).digest("hex");

// Self-contained so the release guard can compose exactly the current module.
// Existing auth, Care Back routing, callbacks and static proxy remain unchanged.
export function rewriteVFinalReleaseConnection(source) {
  if (typeof source !== "string") throw new TypeError("Expected Worker module source");
  if (source.includes("VFINAL_PREVIOUS_RELEASE")) throw new Error("Previous-release alias already present");
  const replaceOnce = (before, after, label) => {
    const at = source.indexOf(before);
    if (at < 0 || source.indexOf(before, at + before.length) !== -1) {
      throw new Error("Expected one exact V Final anchor: " + label);
    }
    source = source.slice(0, at) + after + source.slice(at + before.length);
  };
  replaceOnce(
    'const VFINAL_RELEASE = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";',
    'const VFINAL_RELEASE = "d713c0ad56569f30c4457f40c5626c07c8948e99d8e593b107d24a99cd0e4d45";\nconst VFINAL_PREVIOUS_RELEASE = "6366b3ab5590d6771110de8abc7ac39c2467a07923e97d13f84f8e3608edafdb";',
    "sealed presentation release"
  );
  replaceOnce(
    '  if (asset) {\n    const prefix = PREVIEW_MOUNT + VFINAL_RELEASE + "/";',
    '  if (asset) {\n    const previousPrefix = PREVIEW_MOUNT + VFINAL_PREVIOUS_RELEASE + "/";\n    const previousFile = path.startsWith(previousPrefix) ? path.slice(previousPrefix.length) : "";\n    if (previousFile === "_home" || previousFile === "_membership") {\n      const member = previousFile === "_membership";\n      if (!COOKIE.test(request.headers.get("cookie") || "")) return verify(member);\n      return redirect(PREVIEW_MOUNT + VFINAL_RELEASE + "/" + previousFile + url.search);\n    }\n    const prefix = PREVIEW_MOUNT + VFINAL_RELEASE + "/";',
    "previous HTML entries after feature and binding guards"
  );
  return source;
}

export function composeVFinalReleaseConnection(source) {
  const before = sha256(source);
  if (before !== BASELINE_SHA256) throw new Error("Current v870 route module SHA mismatch: " + before);
  const output = rewriteVFinalReleaseConnection(source);
  const after = sha256(output);
  if (after !== CANDIDATE_SHA256) throw new Error("Reviewed route module output SHA mismatch: " + after);
  return { output, before, after };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const root = dirname(fileURLToPath(import.meta.url));
  const input = resolve(process.argv[2] || root + "/../../liff-v15-investigation/candidate/modules/my-mmd-production-next-lv.js");
  const outputPath = resolve(process.argv[3] || root + "/candidate/my-mmd-production-next-lv.js");
  const source = await readFile(input, "utf8");
  const result = composeVFinalReleaseConnection(source);
  await mkdir(root + "/baseline", { recursive: true });
  await mkdir(dirname(outputPath), { recursive: true });
  await writeFile(root + "/baseline/my-mmd-production-next-lv.js", source);
  await writeFile(outputPath, result.output);
  await writeFile(root + "/transform.json", JSON.stringify({
    name: "rewriteVFinalReleaseConnection", function: rewriteVFinalReleaseConnection.toString(),
    before: result.before, after: result.after,
  }, null, 2) + "\n");
  console.log(JSON.stringify({ module: "my-mmd-production-next-lv.js", before: result.before, after: result.after, outputPath }));
}
