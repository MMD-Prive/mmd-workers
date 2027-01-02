import { register } from 'node:module';
import { origin } from './gateway.mjs';

register('./staging-entry-test-loader.mjs', import.meta.url);
const { default: entry } = await import('qa-source:/entry3250.mjs');

export { origin };

export function createStagingEntry(verify) {
  return {
    async fetch(request, env) {
      const savedFetch = globalThis.fetch;
      globalThis.fetch = async (url, options) => {
        if (String(url) !== 'https://api.line.me/oauth2/v2.1/verify') {
          throw new Error('External transport is disabled in the staging entry tests');
        }
        const aud = options.body.get('client_id');
        const sub = await verify(options.body.get('id_token'), aud);
        return Response.json({ aud, sub, exp: Date.now() / 1000 + 900 });
      };
      try {
        return await entry.fetch(request, env, { waitUntil() {} });
      } finally {
        globalThis.fetch = savedFetch;
      }
    },
  };
}
