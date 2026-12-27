import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';

export async function stageAccess(request, env, membershipView = false) {
  if (env.QA_ENABLED !== 'true' || new URL(request.url).hostname !== 'mmd-isolated-qa-staging.malemodel-bkk.workers.dev') return {status:403};
  const id = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
  let step = 'session';
  try {
    const session = id && await env.QA_STORAGE.get('session/' + id);
    if (!session || !(Number(await session.text()) > Date.now())) return {status:401};
    step = 'account-link';
    const account = await verifiedHomeAccount(request, env);
    const links = qaCustomerLinks(env);
    const client = links.find(([subject]) => subject === account?.subject)?.[1];
    if (!client || !/^[a-zA-Z0-9_-]{1,100}$/.test(client)) return {status:403, step};
    // Membership presentation only. Do not change the authenticated session,
    // booking, checkout, or receipt owner of either LINE identity.
    const standard = membershipView && client === 'qa-private-line-fixture';
    const alias = 'qa-private-flush-standard-fixture';
    if (membershipView && (links.length !== 2 || links[0][1] !== 'qa-private-line-fixture' ||
        links[1][1] !== 'qa-private-line-second-fixture' ||
        links[0][0].toLowerCase() === links[1][0].toLowerCase() ||
        (standard && account.subject !== env.QA_LINE_SUBJECT))) return {status:403,step};
    step = 'member-read';
    const url = new URL('https://api.airtable.com/v0/appTHAbI1W34FPxUg/tblRxTSGFu6QZsZge');
    const filter = '{QA Client}=' + JSON.stringify(client);
    url.searchParams.set('filterByFormula', standard ? 'OR(' + filter + ',{QA Client}=' + JSON.stringify(alias) + ')' : filter);
    url.searchParams.set('maxRecords', standard ? '3' : '2');
    for (const field of ['QA Client', 'Active', 'Home']) url.searchParams.append('fields[]', field);
    const response = await fetch(url, {headers:{Authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'manual', signal:AbortSignal.timeout(5000)});
    if (!response.ok) return {status:503, step};
    const {records, offset} = await response.json();
    if (standard) {
      if (!Array.isArray(records) || offset || records.length !== 2) return {status:403,step};
      const original = records.find(r => r.fields?.['QA Client'] === client)?.fields;
      const linked = records.find(r => r.fields?.['QA Client'] === alias)?.fields;
      if (original?.Active !== true || original.Home !== 'Curated' ||
          linked?.Active !== true || linked.Home !== 'Private') return {status:403,step:'member-denied'};
      return {status:200,privateMember:true,standard:true,subject:account.subject,premiumSubject:links[1][0],accountKey:account.accountKey};
    }
    if (!Array.isArray(records) || offset || records.length !== 1 || records[0].fields['QA Client'] !== client) return {status:403};
    const {Active, Home} = records[0].fields;
    if (Active !== true || !['Curated','Private'].includes(Home)) return {status:403,step:'member-denied'};
    if (membershipView && (client!==links[1][1] || Home!=='Private')) return {status:403,step};
    if (membershipView) return {status:200,privateMember:Home === 'Private',subject:account.subject,premiumSubject:links[1][0],accountKey:account.accountKey};
    return {status:200, privateMember:Home === 'Private', label:'สมาชิก ' + Home};
  } catch {
    return {status:503, step};
  }
}
