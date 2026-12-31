// Offline fragment only. Not a runnable Wrangler configuration or migration.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { PREMIUM90_CAMPAIGN } from '../payments-worker/care-back-premium90-authority.mjs';

const historyPin = process.env.PREMIUM90_HOLDS_SHA256;
// A proposal only. Never infer the deployed tag from a local manifest.
export function premium90MigrationPlan() {
  return {
    previous_tag:'partner-model-link-issuer-v1',
    tag:'premium90-ledger-v1',
    new_sqlite_classes:['Premium90Ledger'],
  };
}

export function checkPremium90Migration(manifest, observedTag, phase) {
  const expected=premium90MigrationPlan();
  const rollback=manifest?.rollback;
  const delta=manifest?.proposed_delta?.payments;
  if (!isDeepStrictEqual(delta?.migration_plan,expected) ||
      !isDeepStrictEqual(delta?.durable_objects?.bindings,[{name:'PREMIUM90_LEDGER',class_name:'Premium90Ledger'}]) ||
      rollback?.migration_tag_after!==expected.tag || rollback.require_actual_migrated_tag!==true ||
      rollback.preserve_namespace!==true || rollback.delete_classes!==false || rollback.replay_payments!==false)
    throw Error('premium90_migration_plan_mismatch');
  if (!['prepare','rollback'].includes(phase) ||
      observedTag!==(phase==='prepare'?expected.previous_tag:expected.tag))
    throw Error('premium90_migration_tag_mismatch');
  // Roll back handlers only. Do not replay a class creation or reverse the tag.
  return phase==='prepare' ? expected : null;
}

// Admin is binding-only: never rewrite the deployed review handler.
export function verifyAdminBinding(manifest, bundle) {
  const ref = manifest.baselines['admin-worker'];
  if (ref.version !== 1874 || ref.id !== '84d8cae9-ba37-4aaf-98d3-15adf5117542' ||
      ref.entry !== 'admin-login-hero-worker.js' || ref.change !== 'binding_only' ||
      ref.bytes !== 9484372 || ref.sha256 !== '4025f410c4345f261e088147ca6a6e76898d2eeeb95e01e8b489cf9954cc42d6' ||
      bundle.length !== ref.bytes || createHash('sha256').update(bundle).digest('hex') !== ref.sha256)
    throw Error('admin_baseline_mismatch');
  const services = manifest.proposed_delta.admin.services;
  if (services.length !== 1 || services[0].binding !== 'PREMIUM90_RENEWALS' ||
      services[0].service !== 'payments-worker' || services[0].entrypoint !== 'Premium90Renewals')
    throw Error('admin_rpc_mismatch');
}

export function prepareBinding(directory) {
  const raw = readFileSync(resolve(directory,'premium90-linked-holds.json'),'utf8');
  if (createHash('sha256').update(raw).digest('hex') !== historyPin) throw Error('history_pin_mismatch');
  const index = JSON.parse(raw);
  if (index.mode !== 'deny_only' || index.coverageComplete !== false ||
      index.campaign !== PREMIUM90_CAMPAIGN) throw Error('history_policy_mismatch');
  const db = new DatabaseSync(resolve(directory,'premium90.sqlite'),{readOnly:true});
  try {
    db.exec('PRAGMA query_only=ON; BEGIN');
    if (db.prepare('PRAGMA integrity_check').get().integrity_check !== 'ok' ||
        db.prepare('SELECT pin FROM premium90_history WHERE singleton=1').get()?.pin !== historyPin)
      throw Error('ledger_mismatch');
    const find = db.prepare('SELECT 1 FROM premium90_holds WHERE hash=? AND account_hash=? AND kind=? AND reason=?');
    const prior = [], pending = [];
    for (const row of index.holds) {
      if (row.hashes.length !== 4 || !['member','record','term','payment'].every((kind,i)=>
        find.get(row.hashes[i],row.hashes[0],kind,row.reason))) throw Error('alias_mismatch');
      if (row.reason==='legacy_plus90') prior.push(row);
      else if (['linked_member_incomplete_history','renewal_missing_session'].includes(row.reason)) pending.push(row);
      else throw Error('unknown_reason');
    }
    const aliases=db.prepare('SELECT COUNT(*) n FROM premium90_holds').get().n;
    if (prior.length!==1 || pending.length!==3 || aliases!==16 ||
        db.prepare('SELECT 1 FROM premium90_terms LIMIT 1').get() ||
        db.prepare('SELECT 1 FROM premium90_grants LIMIT 1').get()) throw Error('unexpected_ledger_state');
    return {
      local_only:true, release_ready:false, automatic_grants:false,
      admin:{services:[{binding:'PREMIUM90_RENEWALS',service:'payments-worker',entrypoint:'Premium90Renewals'}]},
      payments:{
        durable_objects:{bindings:[{name:'PREMIUM90_LEDGER',class_name:'Premium90Ledger'}]},
        migration_plan:premium90MigrationPlan(),
        vars:{PREMIUM90_ENABLED:'false',PREMIUM90_MODE:'review_only',PREMIUM90_HOLDS_SHA256:historyPin},
        required_private_inputs:['PREMIUM90_HOLDS','PREMIUM90_ACTIVATED_AT']
      },
      history:{aliases,prior:prior.length,pending:pending.length,grants:0,coverageComplete:false},
      // Only opaque aliases may be staged later; no terms or grant inserts.
      privateGroups:{prior,pending},privateIndex:raw
    };
  } finally {db.close()}
}
if(process.argv[1] && import.meta.url===pathToFileURL(process.argv[1]).href) {
  const {privateGroups,privateIndex,...summary}=prepareBinding(process.argv[2]);
  console.log(JSON.stringify(summary,null,2));
}
