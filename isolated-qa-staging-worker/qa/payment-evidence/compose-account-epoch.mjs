import {createHash} from 'node:crypto';
const expected='bdcadce27b8642df7676b003ed9fa88da17e87f6c41c8944b6888843ae23872d';

// The worker is assembled from the downloaded live module set, not the older
// 84-module manifest. Refuse a different entry until it has been reviewed.
export function composeAccountEpoch(entry, epochModule) {
  if(createHash('sha256').update(entry).digest('hex')!==expected)throw Error('staging entry differs from reviewed 6be6c8c3');
  if(typeof epochModule!=='string'||!epochModule.includes('export function withAccountEpoch('))throw Error('missing epoch module');
  const text=entry.toString('utf8');
  const anchor='export default {';
  if(text.split(anchor).length!==2)throw Error('ambiguous staging entry');
  const patched="import {withAccountEpoch} from './my-mmd-session-epoch.mjs';\n"+
    text.replace(anchor,'const accountEpochWorker = {')+'\nexport default withAccountEpoch(accountEpochWorker);\n';
  return {'entry3250.mjs':patched,'my-mmd-session-epoch.mjs':epochModule};
}
