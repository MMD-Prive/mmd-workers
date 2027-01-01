import {createRemoteJWKSet, jwtVerify} from 'jose';

const origin = 'https://my-model-developing-console-qa.malemodel-bkk.workers.dev';
const admin = '/qa/admin/verify-fold';
let cachedKeys;

// Only the owner-only Access application for this exact route is trusted.
// Configuration comes from the Worker deployment, never request parameters.
function ownerService(config) {
  return {
    async authorize(request) {
      const url = new URL(request.url);
      if (url.origin !== origin || !(url.pathname === admin || url.pathname.startsWith(admin + '/'))) return null;
      const assertion = request.headers.get('Cf-Access-Jwt-Assertion');
      if (!assertion || !/^https:\/\/[a-z0-9-]+\.cloudflareaccess\.com$/.test(config?.issuer) ||
          !/^[0-9a-f]{64}$/.test(config.audience) || !config.ownerEmail) return null;
      const {issuer, audience, ownerEmail} = config;
      try {
        if (cachedKeys?.issuer !== issuer) {
          cachedKeys = {issuer, keys:createRemoteJWKSet(new URL('/cdn-cgi/access/certs',issuer))};
        }
        const {payload} = await jwtVerify(assertion, cachedKeys.keys, {
          issuer, audience, algorithms:['RS256'], requiredClaims:['exp','iat','sub','email'], maxTokenAge:'1h'
        });
        if (payload.type !== 'app' || !payload.sub || typeof payload.email !== 'string' ||
            payload.email.toLowerCase() !== ownerEmail.toLowerCase()) return null;
        return {role:'owner',environment:'developing'};
      } catch {
        return null;
      }
    }
  };
}

// The private QA directory is provisioned only from verified assignments.
// It cannot create a model, change the existing verified mapping or approve a claim.
function directory(rows, byRef) {
  const indexed = new Map();
  const prefixes = new Set();
  if (!Array.isArray(rows) || !rows.length) return null;
  for (const row of rows) {
    const {accountRef, modelId, modelLabel, modelRecordId, environment} = row ?? {};
    if (row?.verified !== true || environment !== 'developing' || typeof accountRef !== 'string' ||
        !/^[a-f0-9]{64}$/.test(accountRef) || typeof modelRecordId !== 'string' ||
        !/^rec[A-Za-z0-9]{14}$/.test(modelRecordId) || typeof modelId !== 'string' || !modelId.trim() ||
        typeof modelLabel !== 'string' || !modelLabel.trim() || modelLabel.length > 120) return null;
    const prefix = accountRef.slice(0,32);
    if (prefixes.has(prefix) || byRef?.[prefix] !== modelId) return null;
    prefixes.add(prefix);
    indexed.set(accountRef,Object.freeze({accountRef, modelId, modelLabel, modelRecordId, environment}));
  }
  return indexed;
}

export function developingBindings(env) {
  if (env.VERIFY_FOLD_DEVELOPING_ENABLED !== 'true' || env.VERIFY_FOLD_QA_DIRECTORY === undefined) return env;
  let config = env.VERIFY_FOLD_OWNER_ACCESS;
  if (typeof config === 'string') {
    try { config = JSON.parse(config); } catch { config = null; }
  }
  const entries = directory(env.VERIFY_FOLD_QA_DIRECTORY,env.QA_MODEL_BY_REF);
  return {
    ...env,
    VERIFY_FOLD_QA_ASSIGNED_REFS: entries ? [...entries.keys()] : [],
    VERIFY_FOLD_QA_IDENTITY: {async resolve(ref) { return entries?.get(ref) ?? null; }},
    VERIFY_FOLD_QA_ADMIN: ownerService(config)
  };
}
