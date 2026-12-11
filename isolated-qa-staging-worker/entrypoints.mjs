import { WorkerEntrypoint } from 'cloudflare:workers';
import {permissions,submit,create,jobView,confirm,jobsFor} from './store.mjs';
// Private service bindings only. The default HTTP handler remains the existing staging gateway.
export class BookingQa extends WorkerEntrypoint {
  check(){return permissions(this.env)}
  submit(client,input){return submit(this.env,client,input)}
  job(client,ref){return jobView(this.env,'customer',client,ref)}
}
export class CreateJobQa extends WorkerEntrypoint {
  create(client,ref){return create(this.env,client,ref)}
}
export class ModelJobQa extends WorkerEntrypoint {
  confirm(model,ref){return confirm(this.env,model,ref)}
  jobs(model){return jobsFor(this.env,'model',model)}
  job(model,ref){return jobView(this.env,'model',model,ref)}
}
