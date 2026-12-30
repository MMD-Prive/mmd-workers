// The arrival-time route of current source, for the preserved events-worker module.
import worker, { EtaIntentCoordinator as Coordinator } from '../../events-worker/src/model-eta-wrapper.js';

// A binding name of its own, so the preserved module cannot see the bucket and change behaviour.
const withLedger = env => ({ ...env, PRIVATE_MODEL_MEDIA: env.ETA_TRAVEL_LEDGER });

export class EtaIntentCoordinator extends Coordinator {
  constructor(state, env) { super(state, withLedger(env)); }
}
export const isEtaPath = pathname => pathname.replace(/\/{2,}/g, '/').replace(/\/+$/, '') === '/__internal/model/session/eta';
export const handleEta = (request, env, ctx) => worker.fetch(request, withLedger(env), ctx);
