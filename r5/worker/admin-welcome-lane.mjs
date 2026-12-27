import { resolveProfileWelcomeContext } from './welcome-context.mjs';

// Internal service entrypoint core. The binding reader must resolve the full
// verified QA account reference against the current Admin LINE binding.
export function createAdminWelcomeLane({ readVerifiedLineBinding, readApprovedLane }) {
  return {
    async resolve(modelId, accountRef) {
      if (!modelId || !/^[a-f0-9]{64}$/.test(accountRef ?? '')) return undefined;
      const binding = await readVerifiedLineBinding(accountRef, modelId);
      if (binding?.verified !== true || binding.model_id !== modelId) return undefined;
      const lane = await readApprovedLane(modelId);
      return resolveProfileWelcomeContext({ [modelId]: lane }, modelId);
    },
  };
}

// This evidence may exclude a Private lane. It never grants a job.
export function verifiedPublicOnly(proof) {
  return proof?.authority==='admin-worker' && proof.version==='model_welcome_v2' &&
    proof.resolved===true && proof.subject_bound===true &&
    proof.model_lane==='public' && proof.primary_welcome_lane==='public';
}

export async function readAdminWelcomeContext(service, { modelId, accountRef }) {
  try {
    return await service?.resolve(modelId, accountRef);
  } catch {
    // Optional presentation data must not affect the authenticated profile.
    return undefined;
  }
}

// Read the current binding by model ID and recompute the QA reference.
// LINE identity stays inside the Admin service.
export function createAdminWelcomeLaneFromRegistry({ qaSessionKey, readCurrentBinding, readApprovedLane }) {
  return createAdminWelcomeLane({
    async readVerifiedLineBinding(accountRef, modelId) {
      const binding = await readCurrentBinding(modelId);
      if (!qaSessionKey || binding?.verified !== true || binding.model_id !== modelId ||
          !/^U[0-9a-f]{32}$/.test(binding.line_user_id ?? '')) return undefined;
      const encoder = new TextEncoder();
      const key = await crypto.subtle.importKey('raw', encoder.encode(qaSessionKey), { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']);
      const signature = Uint8Array.from(accountRef.match(/../g), byte => parseInt(byte, 16));
      const matches = await crypto.subtle.verify('HMAC', key, signature, encoder.encode('QA-account:' + binding.line_user_id));
      return matches ? { verified: true, model_id: modelId } : undefined;
    },
    readApprovedLane,
  });
}

