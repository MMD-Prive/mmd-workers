import { createHash } from 'node:crypto';

export const PAGES_BASE_VERSION = '93d9c4d6-afc3-48f0-bf58-1176040d2440';
export const PAGES_BASE_SHA256 = '5073933513e6ca671b8a64d9e2b94c59d9f5fd65c6e2f6bce32e5a3db158ea66';
const sha256 = value => createHash('sha256').update(value).digest('hex');

// Keep the active v626 module, including the #3612 session retention fix and
// the customer-request mutation follow-up. Intercept only the new read route.
export function composeMemberFlushPages(source) {
  if (sha256(source) !== PAGES_BASE_SHA256) throw new Error('pages_live_baseline_changed');
  const anchor = '  model_console_live_entrypoint_default as default,';
  if (source.indexOf(anchor) < 0 || source.indexOf(anchor) !== source.lastIndexOf(anchor)) throw new Error('pages_export_changed');
  return 'import {isMemberFlushDiscoveryRequest,handleMemberFlushDiscovery} from "./member-flush-discovery.mjs";\n'
    + source.replace(anchor, '  member_flush_live_entrypoint as default,')
    + '\nconst member_flush_live_entrypoint = {\n'
    + '  ...model_console_live_entrypoint_default,\n'
    + '  async fetch(request, env = {}, ctx) {\n'
    + '    if (isMemberFlushDiscoveryRequest(request)) return handleMemberFlushDiscovery(request, env);\n'
    + '    return model_console_live_entrypoint_default.fetch(request, env, ctx);\n'
    + '  }\n};\n';
}
