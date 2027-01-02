import {WorkerEntrypoint} from "cloudflare:workers";
import {qaCustomerLinks} from "./private-handoff/customer-identity.mjs";
import {verifyQA,qaMedia,qaReceiptPreview} from "./pr3943/isolated-qa-staging-worker/qa/kenji-membership/kenji-inbound.mjs";
export class KenjiInboundQA extends WorkerEntrypoint {
  async check(raw,sig){const {status,ids}=await verifyQA(this.env,qaCustomerLinks(this.env),raw,sig);return {status,ids};}
  async image(raw,sig,id){return qaMedia(await verifyQA(this.env,qaCustomerLinks(this.env),raw,sig),id);}
  async preview(raw,sig,id,amount,paidAt){return qaReceiptPreview(await verifyQA(this.env,qaCustomerLinks(this.env),raw,sig),id,amount,paidAt);}
}
