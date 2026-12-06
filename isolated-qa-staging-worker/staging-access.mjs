import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';

export async function stageAccess(request, env) {
  if (env.QA_ENABLED !== 'true' || new URL(request.url).hostname !== 'mmd-isolated-qa-staging.malemodel-bkk.workers.dev') return {status:403};
  const id = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
  let step = 'session';
  try {
    const session = id && await env.QA_STORAGE.get('session/' + id);
    if (!session || !(Number(await session.text()) > Date.now())) return {status:401};
    step = 'account-link';
    const account = await verifiedHomeAccount(request, env);
    const client = qaCustomerLinks(env).find(([subject]) => subject === account?.subject)?.[1];
    if (!client || !/^[a-zA-Z0-9_-]{1,100}$/.test(client)) return {status:403, step};
    step = 'member-read';
    const url = new URL('https://api.airtable.com/v0/appTHAbI1W34FPxUg/tblRxTSGFu6QZsZge');
    url.searchParams.set('filterByFormula', '{QA Client}=' + JSON.stringify(client));
    url.searchParams.set('maxRecords', '2');
    for (const field of ['QA Client', 'Active', 'Home']) url.searchParams.append('fields[]', field);
    const response = await fetch(url, {headers:{Authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'manual', signal:AbortSignal.timeout(5000)});
    if (!response.ok) return {status:503, step};
    const {records, offset} = await response.json();
    if (!Array.isArray(records) || offset || records.length !== 1 || records[0].fields['QA Client'] !== client) return {status:403};
    const {Active, Home} = records[0].fields;
    if (Active !== true || !['Curated','Private'].includes(Home)) return {status:403,step:'member-denied'};
    return {status:200, privateMember:Home === 'Private', label:'สมาชิก ' + Home};
  } catch {
    return {status:503, step};
  }
}
