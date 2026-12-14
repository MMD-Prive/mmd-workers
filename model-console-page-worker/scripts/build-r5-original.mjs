import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const marker = 'if(location.hostname!==`[::1]`)throw Error(`Loopback only`);';
const router = '$y=ai({routeTree:Zy.addChildren(Qy)})';
const mount = '(0,Jy.createRoot)(document.getElementById(`root`)).render';
const prelude = 'import { readR5OriginalDeployment, installR5OriginalBoundary, prepareR5OriginalEntry } from "./r5-original-runtime.js";\nconst __r5Deployment=readR5OriginalDeployment(document,window.location);\nprepareR5OriginalEntry(__r5Deployment,window);\n';
const boundary = 'const __r5MountedRoot=(0,Jy.createRoot)(document.getElementById(`root`));\ninstallR5OriginalBoundary(__r5Deployment,{queryClient:eb,unmount:()=>__r5MountedRoot.unmount(),setRequest:value=>{Wo=value},setLineInitialization:value=>{Ds=value},setLineUrl:value=>{ys=value},setNoJobView:project=>{$s=project($s)}});\n';
const openingGate = {
  kind: "existing-opening-visibility-only",
  before: 're&&d.isSuccess&&d.data.has_active_job&&(0,F.jsx)(am,{world:d.data.skin_world},d.data.skin_world)',
  after: 're&&u.isSuccess&&!u.isFetching&&d.isSuccess&&d.data.skin_world!==`neutral`&&(0,F.jsx)(am,{world:d.data.skin_world},d.data.skin_world)',
};

export function adaptOriginalR5(source, lock) {
  assert.equal(digest(source), lock.source_sha256, "original r5 source changed");
  const original = source.toString("utf8");
  assert.equal(original.split(marker).length, 2, "QA entry boundary must be unique");
  const [prefix, suffixBody] = original.split(marker);
  const suffix = marker + suffixBody;
  assert.equal(digest(Buffer.from(prefix)), lock.component_prefix_sha256);
  assert.equal(digest(Buffer.from(suffix)), lock.qa_bootstrap_sha256);
  assert.equal(suffix.split(router).length, 2);
  assert.equal(suffix.split(mount).length, 2);
  const edits = [];
  let components = prefix;
  for (const [name, asset] of Object.entries(lock.assets)) {
    const before = '`/assets/' + name + '`';
    const count = components.split(before).length - 1;
    if (!count) continue;
    assert.equal(count, 1, "original asset reference must be unique: " + name);
    const after = '(__r5Deployment.assets+' + JSON.stringify(asset.target) + ')';
    components = components.replace(before, after);
    edits.push({ kind: "asset-path-only", before, after, source_sha256: asset.sha256 });
  }
  assert.equal(edits.length, 10, "original app must retain all ten brand/portrait references");
  assert.doesNotMatch(components, /[`"]\/assets\//, "unmapped original asset");
  // Mount the existing opening/news component for the authenticated no-job
  // view too. Its markup, copy, artwork, animation and job-only hero stay intact.
  assert.equal(components.split(openingGate.before).length, 2, "original opening gate must be unique");
  components = components.replace(openingGate.before, openingGate.after);
  let restored = components;
  restored = restored.replace(openingGate.after, openingGate.before);
  for (const edit of [...edits].reverse()) restored = restored.replace(edit.after, edit.before);
  assert.equal(restored, prefix, "component bytes outside declared resource and opening-gate edits must remain exact");
  const entry = suffixBody.replace(router, '$y=ai({routeTree:Zy.addChildren(Qy),basepath:__r5Deployment.root})')
    .replace(mount, boundary + '__r5MountedRoot.render');
  const output = Buffer.from(prelude + components + entry);
  return { output, receipt: {
    source_sha256: lock.source_sha256, source_bytes: source.length,
    component_prefix_sha256: lock.component_prefix_sha256,
    component_logic_unchanged: false, original_components_reused: true,
    resource_path_edits: edits, presentation_gate_edits: [openingGate],
    replaced_qa_bootstrap_sha256: lock.qa_bootstrap_sha256,
    original_route_count: 8, output_sha256: digest(output), output_bytes: output.length,
  }};
}

export async function buildOriginalR5() {
  const lock = JSON.parse(await readFile(resolve(repo, "r5/original/source-lock.json"), "utf8"));
  assert.equal(digest(await readFile(resolve(repo, lock.css_file))), lock.css_sha256, "original stylesheet changed");
  for (const asset of Object.values(lock.assets)) {
    assert.equal(digest(await readFile(resolve(repo, "r5/worker/assets", asset.target))), asset.sha256);
  }
  const result = adaptOriginalR5(await readFile(resolve(repo, lock.source_file)), lock);
  await mkdir(resolve(repo, ".build-r5"), { recursive: true });
  await writeFile(resolve(repo, ".build-r5/r5-original-app.js"), result.output);
  await writeFile(resolve(repo, ".build-r5/original-source-receipt.json"), JSON.stringify(result.receipt, null, 2) + "\n");
  return result.receipt;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  process.stdout.write(JSON.stringify(await buildOriginalR5(), null, 2) + "\n");
}
