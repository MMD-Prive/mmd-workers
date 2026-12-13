import {doubleMomentAdapters as sources} from '../payments-worker/double-moment-purchase-v1.js';
import {canonicalJobEvidence} from '../payments-worker/double-moment-canonical-source.js';
import {readCreditSession,sessionCreditIdentity} from '../payments-worker/double-moment-balance.js';
import {readVerifiedSessionBalance} from '../payments-worker/verified-session-balance.js';

// Private, in-process adapter. Only a verified LINE subject and server-owned jobs
// reach here. No URL, table, amount, credit or Client supplied by the browser.
const clients='tblVv58TCbwh5j1fS', jobs='tbl0jxIjN8QYwGABX';
const sessions='tblC98mKWbzmPuNzX', payments='tblWGGJJOx5eBvBZJ';
const requireProof=ok=>{if(!ok)throw Error('registry_review_required')};

export async function registryForOwner(env,subject,signal){
  const {QA_JOB_AIRTABLE_HTTP:http,QA_JOB_BASE_ID:base,QA_JOB_READER_KEY:key,
    QA_JOB_CREDITS:credits,QA_MODELING_CLIENT_RECORD_ID:expected}=env;
  requireProof(env.QA_ENABLED==='true'&&env.QA_JOB_SOURCE==='registry'&&
    !Object.hasOwn(env,'QA_JOB_FIXTURE_LEDGER_V1')&&subject===env.QA_LINE_SUBJECT&&
    /^app[a-zA-Z0-9]{14}$/.test(base)&&key&&http?.fetch&&credits?.readBalance&&
    env.QA_JOB_SESSIONS===sessions&&env.QA_JOB_PAYMENTS===payments&&/^rec[a-zA-Z0-9]{14}$/.test(expected));
  const paths=[clients,jobs,sessions,payments].map(table=>'/v0/'+base+'/'+table);
  const db={AIRTABLE_BASE_ID:base,AIRTABLE_API_KEY:key,AIRTABLE_TABLE_CLIENTS_ID:clients,
    AIRTABLE_TABLE_SESSIONS:sessions,AIRTABLE_TABLE_PAYMENTS:payments,
    AIRTABLE_HTTP:{async fetch(req){
      signal.throwIfAborted();
      const url=new URL(req.url);
      requireProof(req.method==='GET'&&url.origin==='https://api.airtable.com'&&paths.includes(url.pathname)&&
        url.searchParams.get('filterByFormula'));
      const r=await http.fetch(new Request(req,{signal,redirect:'manual'}));
      requireProof(r.status===200&&!r.redirected);
      return r;
    }},
    DOUBLE_MOMENT_CREDIT_READER:async session=>{
      const identity=sessionCreditIdentity(session);
      requireProof(identity.client_record_id===expected);
      const c=await credits.readBalance(identity);
      requireProof(c?.paid_credit_thb===0?c.claim_id===null:/^dm(?:2)?_[a-f0-9]{24}$/.test(c?.claim_id));
      return c;
    }};
  const client=await sources.clientForLine(db,subject);
  requireProof(client===expected);
  return async sid=>{
    signal.throwIfAborted();
    const session=await readCreditSession(db,sid),identity=sessionCreditIdentity(session);
    requireProof(identity.client_record_id===client&&identity.session_id===sid);
    const proof=await canonicalJobEvidence(db,identity);
    requireProof(proof.session_id===sid&&proof.session_record_id===session.id&&proof.job_record_id);
    const summary=await readVerifiedSessionBalance(db,session);
    requireProof(summary.records.every(p=>!p.verified||(p.provider&&p.transaction&&p.status==='paid')));
    const after=await canonicalJobEvidence(db,identity);
    const latest=await readCreditSession(db,sid);
    const relevant=['fld6P6if0vDZCeV0C','fldHw5HdDDdkHXMhG','fldLTq2kZbyRv22IA','fldmwuvOaiCFdzzRa',
      'fldhwC79ndbnEXSZz','fldEcDkF7CH9VixWM','fldwl9Gs5tYlXG5ls','fldojgjSQLaO0uQLX','fldpnqoIsUMfN7y3c'];
    requireProof(proof.snapshot_hash===after.snapshot_hash&&latest.id===session.id&&
      relevant.every(k=>JSON.stringify(latest.fields[k])===JSON.stringify(session.fields[k])));
    return {session,summary};
  };
}
