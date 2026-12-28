// This candidate is deliberately QA-only. Production cannot opt in through
// this version, even if a misconfigured deployment sets the archive flag.
const PRODUCTION_BASE = "appsV1ILPRfIjkaYg";
const SYNTHETIC_BASES = new Set(["app_auth_staging_fixture", "app00000000000000"]);
export function archiveQaContext(env = {}) {
  const baseId = String(env.AIRTABLE_BASE_ID || "").trim();
  const allowed = String(env.MMD_AIRTABLE_ARCHIVE_QA_BASE_ID || "").trim();
  const bucket = env.MMD_AIRTABLE_ARCHIVE;
  if (env.MMD_AIRTABLE_ARCHIVE_MODE !== "qa" || !SYNTHETIC_BASES.has(baseId) ||
      baseId === PRODUCTION_BASE || allowed !== baseId || typeof env.AIRTABLE_HTTP?.fetch !== "function" ||
      typeof bucket?.put !== "function" || typeof bucket?.get !== "function") return null;
  return { baseId, bucket, prefix: `qa/${baseId}` };
}

export async function verifiedArchivePut(context, key, value) {
  const body = JSON.stringify(value);
  const path = `${context.prefix}/${key}`;
  await context.bucket.put(path, body, { httpMetadata: { contentType: "application/json" } });
  const readback = await context.bucket.get(path);
  if (!readback || await readback.text() !== body) throw new Error("archive_readback_mismatch");
  return path;
}

export async function archiveReadJson(context, key) {
  const object = await context.bucket.get(`${context.prefix}/${key}`);
  return object ? JSON.parse(await object.text()) : null;
}
