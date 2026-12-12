import { DurableObject } from 'cloudflare:workers';
import { exerciseRenewal } from './care-back-phase2-premium-rehearsal.mjs';

// Only used on the existing, isolated rehearsal worker, with its own SQLite
// namespace. No access to other services and no externally selected account.
export class CareBackRehearsal extends DurableObject {
  async fetch() {
    return this.ctx.blockConcurrencyWhile(async () => {
      const saved = await this.ctx.storage.get('verified-result');
      if (saved) return Response.json(saved);
      try {
        const result = await exerciseRenewal(this.ctx.storage);
        await this.ctx.storage.put('verified-result',result);
        return Response.json(result);
      } catch {
        return Response.json({ok:false,fixtureOnly:true},{status:500});
      }
    });
  }
}

export default {
  async fetch(request,env) {
    const url = new URL(request.url);
    if (request.method !== 'GET' || url.pathname !== '/rehearsal' || url.search)
      return new Response(null,{status:404});
    const id = env.REHEARSAL.idFromName('fixed-synthetic-qa-v3');
    const response = await env.REHEARSAL.get(id).fetch('https://fixture.invalid/rehearsal');
    return new Response(response.body,{status:response.status,headers:{
      'Content-Type':'application/json','Cache-Control':'no-store','X-Robots-Tag':'noindex',
    }});
  },
};
