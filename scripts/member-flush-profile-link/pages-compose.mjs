import { createHash } from 'node:crypto';

export const PAGES_BASE_VERSION = '506ede7c-a27b-4085-b929-0dccb8cf6533';
export const PAGES_BASE_SHA256 = '145707f608cbc092428d5b99add55157c3334c4cd2f650d054214595fd1c7fed';
const sha256 = value => createHash('sha256').update(value).digest('hex');

// Keep the active v627 module, including session retention, customer-request
// updates and the current consent-viewer dispatch. Intercept only the new read route.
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
