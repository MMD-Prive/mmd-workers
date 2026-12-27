import {listApproved, readApprovedPhoto} from './shortlist-reader.js';
import {WorkerEntrypoint} from 'cloudflare:workers';
export class ApprovedShortlist extends WorkerEntrypoint {
  listApproved(id = null) { return listApproved(this.env,id); }
  readApprovedPhoto(id, version) { return readApprovedPhoto(this.env,id,version); }
}
