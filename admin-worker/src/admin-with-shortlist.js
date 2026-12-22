import {listApproved, readApprovedPhoto} from './shortlist-reader.js';
// Keep the existing Node-only test imports usable. Only workerd can construct the RPC entrypoint.
const {WorkerEntrypoint} = await import('cloudflare:workers').catch(error => {
  if (error.code !== 'ERR_UNSUPPORTED_ESM_URL_SCHEME') throw error;
  return {WorkerEntrypoint: class { constructor(){ throw new Error('workerd required'); } }};
});

// Service binding only. No HTTP handler or generic storage methods.
export class ApprovedShortlist extends WorkerEntrypoint {
  listApproved(id = null) { return listApproved(this.env,id); }
  readApprovedPhoto(id, version) { return readApprovedPhoto(this.env,id,version); }
}
