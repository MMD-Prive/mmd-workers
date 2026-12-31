import {WorkerEntrypoint} from "cloudflare:workers";
import {readPaymentEvidence} from "./payment-evidence.mjs";
// Only a private service binding can invoke this read method; no public HTTP route.
export class KenjiPaymentQaEvidence extends WorkerEntrypoint {
  read(){return readPaymentEvidence(this.env);}
  async readYourRequests(){const {readYourRequests}=await import('./your-request-qa.mjs');return readYourRequests(this.env);}
  async readYourRequestPhoto(slot){const {readYourRequestPhoto}=await import('./your-request-qa.mjs');return readYourRequestPhoto(this.env,slot);}
}
