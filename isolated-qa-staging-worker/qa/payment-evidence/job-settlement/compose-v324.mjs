// Offline module overlay for mmd-isolated-qa-staging only. No network or deployment.
import { createHash } from "node:crypto";
import { readFile, mkdir, writeFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const trial = "qa-job-slip-trial.mjs";
const evidence = "payment-evidence.mjs";
const before = {
  [trial]: "b18c99a5133c38b340b5492f24333b863a344c7b31daa5aac08f5ed3f4b6b42c",
  [evidence]: "109d047dda41449fd8e2a7a6526a1357671401730c63f819b038141685bb4f2c"
};
const after = {
  [trial]: "5e8baf735eade475c0a3f31602d08abe739217a1dd4ca927d32f627101d682d4",
  [evidence]: "2a95a6863cbafba93541b86c1b6a54d862a0c87c0f1dc54ab4f5e7c61cab331b"
};
function check(name, data, pins) {
  if (createHash("sha256").update(data).digest("hex") !== pins[name]) {
    throw new Error("Unexpected QA module: " + name);
  }
}

// Keep the existing v324 owner reader, renewal checks and all other observers intact.
export async function compose(input, output) {
  const modules = {};
  for (const name of [trial, evidence]) {
    modules[name] = await readFile(join(input, name), "utf8");
    check(name, modules[name], before);
  }
  // The uploaded v325 module includes one extra trailing LF.
  modules[trial] = (await readFile(new URL(trial, import.meta.url), "utf8")) + "\n";
  const observer = await readFile(new URL(evidence, import.meta.url), "utf8");
  const start = "export async function recordJobTrialEvidence(";
  const end = "// Called after the existing account-bound Black Card";
  const base = modules[evidence];
  modules[evidence] = base.slice(0, base.indexOf(start)) +
    observer.slice(observer.indexOf(start)) + base.slice(base.indexOf(end));
  for (const name of [trial, evidence]) check(name, modules[name], after);
  await mkdir(output, { recursive: false });
  for (const name of [trial, evidence]) {
    await writeFile(join(output, name), modules[name], { flag: "wx" });
  }
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , input, output] = process.argv;
  if (!input || !output) throw new Error("Expected v324 export and a new output directory");
  await compose(input, output);
}
