import {store} from './qa-story-source.mjs';
import {readStandardReceipt} from './qa-standard-receipt.mjs';
import {subjectDigest} from './private-handoff/customer-identity.mjs';
import {readQaDirectory} from './staging-access.mjs';
import {verifyLinkedQaReceipt,loadQaReceiptBytes} from './qa-linked-receipt.mjs';
import {readSigilReceipt} from './qa-sigil-receipt.mjs';
import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import { WorkerEntrypoint } from 'cloudflare:workers';
export class VFinalCuratedQaAuthority extends WorkerEntrypoint {
 async consumeStoryProof(ticket,subject){return store.consume(this.env,ticket,subject)}
 async bindStoryProof(proof,targetHash,subject){return !!await store.bindTarget(this.env,proof,{targetHash},subject)}
 async currentStory(targetHash,subject){return store.verifyBoundSession(this.env,{targetHash},subject)}
 
  async readStandardReceipt(subject) {
    if (await this.isApprovedLineSubject(subject)!==true ||
        await this.allowsCuratedSubject(subject)!==true) return null;
    return readStandardReceipt(this.env,subject,{
      qaCustomerLinks,subjectDigest,readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt
    });
  }
  async readSigilReceipt(subject) {
    if (!await this.isApprovedLineSubject(subject)) return null;
    return readSigilReceipt(this.env,subject,{
      qaCustomerLinks,subjectDigest,readQaDirectory,loadQaReceiptBytes,verifyLinkedQaReceipt
    });
  }
  async isApprovedLineSubject(subject) {
    // Only the existing QA list. No profile reads, audience selection or session issuance here.
    return typeof subject === 'string' && /^U[0-9a-f]{32}$/i.test(subject) &&
      (qaCustomerLinks(this.env).some(([candidate]) => candidate === subject) || await secondAudience(this.env,subject));
  }
  async allowsSigilSubject(subject) {
    if(await secondAudience(this.env,subject))return true;
    const links = qaCustomerLinks(this.env);
    if (subject === this.env.QA_LINE_SUBJECT || !links.some(([s])=>s===subject)) return false;
    return await this.env.QA_LINE_PROFILE.readHomeAudience(subject) === 'sigil';
  }
  async allowsCuratedSubject(subject) {
    return this.env.QA_ENABLED === 'true' &&
      /^U[0-9a-f]{32}$/i.test(subject || '') &&
      subject === this.env.QA_LINE_SUBJECT &&
      await this.env.QA_LINE_PROFILE.readHomeAudience(subject) === 'public';
  }
}

function pinCheck(value) {
  return typeof value==='string' && /^U[a-f0-9]{32}$/i.test(value)
}
async function matchesPin(value, pin) {
  if(typeof pin!=='string'||!/^[0-9a-f]{64}$/.test(pin))return false
  const bytes=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value))
  return Array.from(new Uint8Array(bytes),b=>b.toString(16).padStart(2,'0')).join('')===pin
}
async function secondAudience(env,subject){
  if(env.QA_ENABLED!=='true'||!pinCheck(subject)||subject===env.QA_LINE_SUBJECT||
    qaCustomerLinks(env).some(([s])=>s===subject))return false
  if(!await matchesPin(subject,env.QA_TMIB_SECONDARY_SUBJECT_SHA256))return false
  return await env.QA_STANDARD_READER.verifyTmibSecondary(subject)===true
}
