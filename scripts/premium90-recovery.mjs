// Local build and workerd tests only. No Cloudflare credentials or deployment commands.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,mkdtempSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {execFileSync} from 'node:child_process';
const {ADMIN_V1874_PATH,PREMIUM90_V461_PATH,WORKERD_BIN}=process.env;
const manifest=JSON.parse(readFileSync(new URL('../premium90-release-manifest.json',import.meta.url)));
const sha=b=>createHash('sha256').update(b).digest('hex');
assert.deepEqual([manifest.local_only,manifest.release_ready,manifest.automatic_grants,manifest.model,manifest.send],
  [true,false,false,'OFF','SEND_LOCKED']);
function base(name,path,version,pin){
  const source=readFileSync(path), ref=manifest.baselines[name];
  assert.deepEqual([ref.version,ref.sha256,source.length,sha(source)],[version,pin,ref.bytes,pin]);
  return source;
}
import {verifyAdminBinding,checkPremium90Migration} from './prepare-premium90-binding.mjs';
// Check the offline receipt for consistency. Hosted rollback requires a fresh
// observation of the target environment's tag before selecting any build.
const migration=checkPremium90Migration(manifest,manifest.production_evidence.payments_migration_tag,'prepare');
assert.equal(checkPremium90Migration(manifest,manifest.rollback.migration_tag_after,'rollback'),null);
const admin=readFileSync(ADMIN_V1874_PATH);
verifyAdminBinding(manifest,admin);
const pay=base('payments-worker',PREMIUM90_V461_PATH,461,'4aa5e45a42d4b341175324eaf3759ce1df3e660cc44572b5543adf06b57cb6f2');
const after=Buffer.concat([pay,Buffer.from(`
import { DurableObject as RecoveryDO, WorkerEntrypoint as RecoveryRPC } from "cloudflare:workers";
export class Premium90Ledger extends RecoveryDO {
  async settleVerified() { return {status:"review"}; }
}
export class Premium90Renewals extends RecoveryRPC {
  async settleRenewal() { return {status:"review"}; }
}
`)]);
assert.ok(after.subarray(0,pay.length).equals(pay));
assert.equal(sha(after),manifest.rollback.payments_review_disabled_module_sha256);
const out=mkdtempSync(join(tmpdir(),'premium90-recovery-'));
const write=(name,b)=>writeFileSync(join(out,name),b,{flag:'wx',mode:0o600});
const files={'admin-original.mjs':admin,'payments-before.mjs':pay,'payments-preserve.mjs':after};
for(const [name,b] of Object.entries(files)) write(name,b);
const testDir=mkdtempSync(join(tmpdir(),'premium90-probes-'));
const disk=mkdtempSync(join(testDir,'db-'));
const emit=(name,b)=>writeFileSync(join(testDir,name),b,{flag:'wx',mode:0o600});
function run(name,date,modules,extra=''){
  const mods=Object.entries(modules).map(([file,src])=>{
    const dest=name+'-'+file.replaceAll('/','_');
    emit(dest,src);
    return '(name="'+file+'", esModule=embed "'+dest+'")';
  });
  emit(name+'.capnp',`using Workerd = import "/workerd/workerd.capnp";
const config :Workerd.Config = (services=[
 (name="offline",network=(allow=[])),
 (name="storage",disk=(path="${disk}",writable=true)),
 (name="probe",worker=(compatibilityDate="${date}",compatibilityFlags=[],
 globalOutbound="offline",modules=[${mods.join(',')}]${extra}))]);`);
  try {
    const log=execFileSync(WORKERD_BIN,['test',name+'.capnp'],{cwd:testDir,env:{},encoding:'utf8',stdio:'pipe'});
    console.log(name,'PASS',log.trim().slice(-90));
  } catch(e) {
    const log=String(e.stderr)+String(e.stdout);
    throw Error(name+' '+log.slice(-550));
  }
  return true;
}
const cryptoProbe={'probe.mjs':`import {premium90Digest} from "./digest.mjs";
export default {async test(){if(await premium90Digest("สิทธิ์ +90")!=="${sha('สิทธิ์ +90')}")throw Error("digest")}}`,
  'digest.mjs':readFileSync(new URL('../shared/premium90-digest.mjs',import.meta.url))};
const dates={admin:'2026-01-01',payments:'2026-01-20'};
const native={};
for(const [worker,date] of Object.entries(dates)){
  native[worker]=run('webcrypto-'+worker,date,cryptoProbe);
}
run('admin',dates.admin,{'test.mjs':`import a from './admin.mjs';
export default {test(c,e){if(typeof a.fetch!=='function'||e.PREMIUM90_RENEWALS)throw Error('detach')}}`,'admin.mjs':admin});
run('before',dates.payments,{'test.mjs':`import p from './pay.mjs';
export default {test(){if(!p.fetch||!p.scheduled)throw Error('handlers')}}`,'pay.mjs':pay});
const bindings=`,durableObjectNamespaces=[(className="Premium90Ledger",uniqueKey="mock-only",enableSql=true)],
durableObjectStorage=(localDisk="storage"),bindings=[(name="LEDGER",durableObjectNamespace=(className="Premium90Ledger")),
(name="RPC",service=(name="probe",entrypoint="Premium90Renewals"))]`;
function inspect(phase){
  run(phase,dates.payments,{'test.mjs':`import {DurableObject} from 'cloudflare:workers';
export {Premium90Renewals} from './pay.mjs';
export class Premium90Ledger extends DurableObject {
  async check(){
    const sql=this.ctx.storage.sql;
    if(${phase==='seed'}){
      sql.exec("CREATE TABLE premium90_manual_review(campaign TEXT PRIMARY KEY,state TEXT)");
      sql.exec("INSERT INTO premium90_manual_review VALUES ('mock','pending_review')");
    }
    if(sql.exec("SELECT state FROM premium90_manual_review WHERE campaign='mock'").one().state!=="pending_review"||
      sql.exec("SELECT count(*) AS n FROM premium90_manual_review").one().n!==1||
      sql.exec("SELECT name FROM sqlite_master WHERE name='premium90_grants'").toArray().length)
      throw Error("ledger changed");
  }
}
export default {async test(c,e){await e.LEDGER.getByName('mock').check()}}`,'pay.mjs':after},bindings);
}
inspect('seed');
run('preserve',dates.payments,{'test.mjs':`import p from './pay.mjs';
export {Premium90Renewals,Premium90Ledger} from './pay.mjs';
export default {async test(c,e){
  if(!p.fetch||!p.scheduled||(await e.LEDGER.getByName('mock').settleVerified({})).status!=='review')throw Error('preserve');
  if((await e.RPC.settleRenewal({eventId:"mock"})).status!=="review")throw Error('rpc');
}}`,'pay.mjs':after},bindings);
inspect('reopen');
const receipt={operation:'local_recovery_only',release_ready:false,automatic_grants:false,model:'OFF',send:'SEND_LOCKED',
  dates,flags:[],web_crypto:native,baselines:manifest.baselines,
  admin:{tag:'model-discovery-v1',detach:'PREMIUM90_RENEWALS',preserve:'PAYMENTS_WORKER'},
  payments:{before_tag:migration.previous_tag,after_tag:migration.tag,require_actual_migrated_tag:true,
    preserve:['PREMIUM90_LEDGER','Premium90Ledger'],delete_classes:false},
  order:manifest.rollback.order,hosted_verified:false,
  sha256:Object.fromEntries(Object.keys(files).map(n=>[n,sha(readFileSync(join(out,n)))]))};
write('recovery.json',JSON.stringify(receipt,null,2));
console.log(out,receipt.sha256);

// Only called by the offline pair test with synthetic records.
export function checkConnector(modules,fixture){
  const entry='payments-worker/index.session-paid-projection-wrapper.js';
  assert.ok(modules[entry].subarray(0,pay.length).equals(pay));
  const probe=reattach=>`import {Premium90Ledger as Ledger,Premium90Renewals as Renewals} from './${entry}';
import {createPremium90Authority} from './payments-worker/care-back-premium90-authority.mjs';
const f=${JSON.stringify(fixture)};
// Exercise the named RPC with a synthetic Airtable transport. Outbound networking is disabled.
export class Premium90Renewals extends Renewals {
  constructor(ctx,env){
    super(ctx,{...env,...f.env,AIRTABLE_BASE_ID:'appsV1ILPRfIjkaYg',AIRTABLE_API_KEY:'offline',
      AIRTABLE_HTTP:{async fetch(req){
        const {fields}=await req.json();
        const tables={members:'Membership Tier',payments:'Payment Status',entitlements:'entitlement_id',
          renewals:'renewal_session_id',proofs:'amount_thb',audits:'Event ID'};
        const name=Object.keys(tables).find(k=>fields.includes(tables[k]));
        if(!name)throw Error('unexpected projection');
        return Response.json({records:f.snapshot[name]});
      }}});
  }
}
export class Premium90Ledger extends Ledger {
  constructor(ctx,env){super(ctx,{...env,...f.env});}
  async prepare(){
    const a=createPremium90Authority(this.ctx.storage);
    if(${reattach}){
      // An empty namespace must fail before a retry can recreate the original row.
      return this.check();
    }else{
      if(a.read(f.member).status!=='review')throw Error('expected clean ledger');
      const result=a.initializeReconciledPremium({member:f.member,entitlementId:f.old.entitlementId,
        expiry:f.old.expiry,sourceFingerprint:f.old.fingerprint,grantHistory:{state:'absent'}});
      if(result.status!=='initialized')throw Error('init');
    }
  }
  async check(){
    const a=createPremium90Authority(this.ctx.storage);
    const rows=this.ctx.storage.sql.exec('SELECT * FROM premium90_manual_review').toArray();
    if(rows.length!==1||rows[0].payment_hash!==f.paymentHash||rows[0].event_hash!==f.eventHash||
      rows[0].state!=='pending_review'||a.read(f.member).status!=='absent'||
      a.read(f.member).expiry!==f.old.expiry)throw Error('queue or entitlement changed');
    return rows[0].revision;
  }
}
export default {async test(c,e){
  const ledger=e.PREMIUM90_LEDGER.getByName(f.member);
  await ledger.prepare();
  const call=()=>e.PREMIUM90_RENEWALS.settleRenewal(f.input);
  const results=await Promise.all([call(),call()]);
  if(results.some(r=>r.status!=='review'))throw Error('unexpected RPC result');
  if(await ledger.check()!==f.old.revision)throw Error('revision');
}}`;
  const candidateBindings=bindings.replace('name="LEDGER"','name="PREMIUM90_LEDGER"')
    .replace('name="RPC"','name="PREMIUM90_RENEWALS"');
  run('connector',dates.payments,{'test.mjs':probe(false),...modules},candidateBindings);
  run('rollback',dates.payments,{'test.mjs':`export {Premium90Ledger,Premium90Renewals} from './pay.mjs';
  export default {async test(c,e){
    if((await e.LEDGER.getByName(${JSON.stringify(fixture.member)}).settleVerified({})).status!=='review')throw Error('rollback');
  }}`,'pay.mjs':after},bindings);
  run('reattach',dates.payments,{'test.mjs':probe(true),...modules},candidateBindings);
}
