import { WorkerEntrypoint } from 'cloudflare:workers';
export class VFinalCuratedQaAuthority extends WorkerEntrypoint {
  async allowsCuratedSubject(subject) {
    return this.env.QA_ENABLED === 'true' &&
      /^U[0-9a-f]{32}$/i.test(subject || '') &&
      subject === this.env.QA_LINE_SUBJECT &&
      await this.env.QA_LINE_PROFILE.readHomeAudience(subject) === 'public';
  }
}
