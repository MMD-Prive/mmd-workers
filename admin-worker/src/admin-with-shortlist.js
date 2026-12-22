import {WorkerEntrypoint} from 'cloudflare:workers';
import {listApproved, readApprovedPhoto} from './shortlist-reader.js';
export {default} from './admin-login-hero-worker.js';
export * from './admin-login-hero-worker.js';

// Service binding only. No HTTP handler or generic storage methods.
export class ApprovedShortlist extends WorkerEntrypoint {
  listApproved(id = null) { return listApproved(this.env,id); }
  readApprovedPhoto(id, version) { return readApprovedPhoto(this.env,id,version); }
}
