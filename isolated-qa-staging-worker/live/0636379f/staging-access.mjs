import {qaCustomerLinks} from './private-handoff/customer-identity.mjs';
import {verifiedHomeAccount} from './kenji-cta-qa.mjs';


// One-use object identity, never a cookie, URL or client-provided field.
const kenjiProofs = new WeakMap();
export async function kenjiDirectory(r,e) {
 const access=await stageAccess(r,e,true,()=>{});
 if(access.status===200 && access.accountKey && access.subject && access.privateMember===true)
   kenjiProofs.set(access,{cookie:r.headers.get('cookie'),env:e,snapshot:{...access}});
 return access;
}
export async function consumeKenjiDirectory(r,e,owner,start) {
 const proof=kenjiProofs.get(owner);
 kenjiProofs.delete(owner);
 if(!proof || proof.env!==e || !proof.cookie || proof.cookie!==r.headers.get('cookie'))return {status:403};
 const a=proof.snapshot;
 const account=await verifiedHomeAccount(r,e);
 if(!account || account.accountKey!==a.accountKey || account.subject!==a.subject)return {status:403};
 start(a.standard===true,a.accountKey);
 return a;
}

export async function stageAccess(request, env, membershipView = false, mark = null, startLoad = null, gallery = false, {entry = false, rc22Read = false} = {}) {
  if (env.QA_ENABLED !== 'true' || new URL(request.url).hostname !== 'mmd-isolated-qa-staging.malemodel-bkk.workers.dev') return {status:403};
  const id = request.headers.get('cookie')?.match(/(?:^|;\s*)__Host-mmd-qa=([a-f0-9-]{36})(?:;|$)/)?.[1];
  let step = 'session';
  try {
    if (!id) return {status:401};
    // Only the isolated status reader takes this path. verifiedHomeAccount reads the
    // session and identity together and checks expiry, binding and subject digest.
    const statusRead = membershipView && typeof mark === 'function';
    const sessionLive = async () => {
      const session = await env.QA_STORAGE.get('session/' + id);
      return session && Number(await session.text()) > Date.now();
    };
    if (!statusRead && !await sessionLive()) return {status:401};
    step = 'account-link';
    const account = await verifiedHomeAccount(request, env);
    // Classify a failed check only. A later read must never turn denial into access.
    if (statusRead && !account) return {status:await sessionLive() ? 403 : 401, step};
    if (entry && account?.fixtureId === 'qa-private-line-fixture') {
      // Validate Curated and its membership alias together against the same LINE session.
      let local = await readQaDirectory(env, account, true);
      if (local.status === 503 && local.step === 'member-read') {
        await new Promise(resolve => setTimeout(resolve, 600));
        const fresh = await verifiedHomeAccount(request, env);
        if (!fresh || fresh.subject !== account.subject || fresh.accountKey !== account.accountKey ||
            fresh.fixtureId !== account.fixtureId) return {status:403,step:'account-link'};
        local = await readQaDirectory(env, fresh, true);
      }
      if (local.status !== 200) return local;
      if (!local.standard || !account.subject || local.subject !== account.subject ||
          local.accountKey !== account.accountKey) return {status:403,step:'account-link'};
      return {status:200, privateMember:false, curatedVerified:true};
    }
    return await readQaDirectory(env, account, membershipView, mark, startLoad, gallery, rc22Read);
  } catch {
    return {status:503, step};
  }
}

// Called after either the original isolated session check or the private QA service binding.
export async function readQaDirectory(env, account, membershipView, mark = null, startLoad = null, gallery = false, rc22Read = false) {
  let step = 'account-link';
  try {
    const statusRead = membershipView && typeof mark === 'function';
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
    if (statusRead) mark('directory');
    // This identity selects a fixed QA object path only. The directory decides access below.
    if (statusRead && startLoad) startLoad(standard, account.accountKey);
    const directoryStart = Date.now();
    const url = new URL('https://api.airtable.com/v0/appTHAbI1W34FPxUg/tblRxTSGFu6QZsZge');
    const filter = '{QA Client}=' + JSON.stringify(client);
    url.searchParams.set('filterByFormula', standard ? 'OR(' + filter + ',{QA Client}=' + JSON.stringify(alias) + ')' : filter);
    url.searchParams.set('maxRecords', standard ? '3' : '2');
    for (const field of ['QA Client', 'Active', 'Home']) url.searchParams.append('fields[]', field);
    const send = signal => fetch(url, {headers:{Authorization:'Bearer ' + env.AIRTABLE_API_KEY}, redirect:'manual', signal});
    const response = rc22Read ? await qaRead(send, 5000) : await send(AbortSignal.timeout(5000));
    const headerMs = Date.now() - directoryStart;
    if (!response.ok) return {status:503, step};
    const {records, offset} = await response.json();
    if (statusRead) console.info('QA_AIRTABLE_MS_V1', {headerMs, bodyMs:Date.now() - directoryStart - headerMs});
    if (standard) {
      if (!Array.isArray(records) || offset || records.length !== 2) return {status:403,step};
      const original = records.find(r => r.fields?.['QA Client'] === client)?.fields;
      const linked = records.find(r => r.fields?.['QA Client'] === alias)?.fields;
      if (original?.Active !== true || original.Home !== 'Curated' ||
          linked?.Active !== true || linked.Home !== 'Private') return {status:403,step:'member-denied'};
      return {status:200,privateMember:true,standard:true,qaDirectoryRecord:records.find(r=>r.fields?.["QA Client"]===client).id,subject:account.subject,premiumSubject:links[1][0],accountKey:account.accountKey};
    }
    if (!Array.isArray(records) || offset || records.length !== 1 || records[0].fields['QA Client'] !== client) return {status:403};
    const {Active, Home} = records[0].fields;
    if (Active !== true || !['Curated','Private'].includes(Home)) return {status:403,step:'member-denied'};
    if (membershipView && (client!==links[1][1] || Home!=='Private')) return {status:403,step};
    if (membershipView) return {status:200,privateMember:Home === 'Private',qaDirectoryRecord:records[0].id,subject:account.subject,premiumSubject:links[1][0],accountKey:account.accountKey};
    if (gallery && Home==='Curated' && account?.fixtureId===client) {
      const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode('mmd-discovery-member-v1:'+client));
      const memberRef=Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('');
      return {status:200,privateMember:false,label:'สมาชิก Curated',galleryViewer:{memberRef}};
    }
    return {status:200, privateMember:Home === 'Private', label:'สมาชิก ' + Home};
  } catch {
    return {status:503, step};
  }
}

async function qaRead(get, timeout, parent) {
  for (let attempt = 0; attempt < 2; attempt++) {
    if (parent?.aborted) throw Error('read deadline');
    const ctl = new AbortController();
    const stop = () => ctl.abort();
    parent?.addEventListener('abort', stop, {once:true});
    const timer = setTimeout(stop, timeout);
    try {
      const res = await get(ctl.signal);
      if (parent?.aborted) throw Error('read deadline');
      if (res.ok && res.body) {
        // Keep the same deadline through the body, not only until headers arrive.
        const data = await res.arrayBuffer();
        if (parent?.aborted || ctl.signal.aborted) throw Error('read deadline');
        return new Response(data,{status:res.status,headers:{'content-type':'application/json'}});
      }
      if (attempt || ![500,502,503,504].includes(res.status)) return res;
      await res.body?.cancel().catch(()=>{});
    } catch (err) {
      if (attempt || parent?.aborted || !(ctl.signal.aborted || err instanceof TypeError)) throw err;
    } finally {
      clearTimeout(timer);
      parent?.removeEventListener('abort', stop);
    }
    await new Promise(resolve=>setTimeout(resolve, 400));
  }
}
