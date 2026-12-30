// Offline only. No Cloudflare binding, network client or write-back to paid terms.
import { DatabaseSync } from 'node:sqlite';
import { createHash } from 'node:crypto';
import { createPremium90Authority, PREMIUM90_CAMPAIGN } from '../payments-worker/care-back-premium90-authority.mjs';

const digest = s => createHash('sha256').update(s).digest('hex');
const kinds = ['member','record','term','payment'];
const reasons = new Set(['legacy_plus90','linked_member_incomplete_history','renewal_missing_session']);
const review = () => ({status:'review', reason:'historical_grant_hold'});

export function openLocalLedger(path, raw, pin) {
  if (!raw || digest(raw) !== pin) throw Error('history_pin_mismatch');
  const index = JSON.parse(raw);
  if (index.mode !== 'deny_only' || index.coverageComplete !== false ||
      index.campaign !== PREMIUM90_CAMPAIGN || !Array.isArray(index.holds) || !index.holds.length)
    throw Error('invalid_history');
  const rows = index.holds.flatMap(({reason,hashes}) => {
    if (!reasons.has(reason) || !Array.isArray(hashes) || hashes.length !== kinds.length ||
        !hashes.every(h=>typeof h==='string' && /^[a-f0-9]{64}$/.test(h))) throw Error('invalid_alias');
    return hashes.map((hash,i)=>[hash,hashes[0],kinds[i],reason]);
  });
  const db = new DatabaseSync(path);
  function transactionSync(fn) {
    db.exec('BEGIN IMMEDIATE');
    try { const result=fn(); db.exec('COMMIT'); return result; }
    catch (err) { db.exec('ROLLBACK'); throw err; }
  }
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL');
    transactionSync(()=>{
      db.exec(`CREATE TABLE IF NOT EXISTS premium90_history (
        singleton INTEGER PRIMARY KEY CHECK(singleton=1), pin TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS premium90_holds (
        hash TEXT PRIMARY KEY, account_hash TEXT NOT NULL, kind TEXT NOT NULL,
        reason TEXT NOT NULL, UNIQUE(account_hash,kind))`);
      const old=db.prepare('SELECT pin FROM premium90_history').get();
      if (!old) {
        db.prepare('INSERT INTO premium90_history VALUES(1,?)').run(pin);
        const add=db.prepare('INSERT INTO premium90_holds VALUES(?,?,?,?)');
        for (const row of rows) add.run(...row);
      } else if (old.pin !== pin) throw Error('history_changed_requires_review');
      const check=db.prepare('SELECT 1 FROM premium90_holds WHERE hash=? AND account_hash=? AND kind=? AND reason=?');
      if (db.prepare('SELECT COUNT(*) n FROM premium90_holds').get().n !== rows.length ||
          new Set(rows.map(row=>row[0])).size !== rows.length || !rows.every(row=>check.get(...row)))
        throw Error('history_inconsistent');
    });
    const hold=db.prepare('SELECT reason FROM premium90_holds WHERE hash=? AND kind=?');
    const blocked=(kind,id)=>!!id && !!hold.get(digest(PREMIUM90_CAMPAIGN+':'+kind+':'+id),kind);
    const core=createPremium90Authority({
      transactionSync,
      sql:{exec:(sql,...args)=>{const result=db.prepare(sql).all(...args);return {toArray:()=>result};}}
    });
    // No initializer exposed here. A hold list cannot establish an absent grant.
    return {
      blocked,
      read(member) { return blocked('member',member) ? review() : core.read(member); },
      apply(input) {
        return blocked('member',input?.member) || blocked('term',input?.plan?.entitlementId) ||
          blocked('record',input?.memberRecord) || blocked('payment',input?.paymentRef)
          ? review() : core.apply(input);
      },
      summary() {
        return {
          holds:db.prepare("SELECT reason,COUNT(*) n FROM premium90_holds WHERE kind='member' GROUP BY reason ORDER BY reason").all(),
          aliases:db.prepare('SELECT COUNT(*) n FROM premium90_holds').get().n,
          terms:db.prepare('SELECT COUNT(*) n FROM premium90_terms').get().n,
          grants:db.prepare('SELECT COUNT(*) n FROM premium90_grants').get().n,
          integrity:db.prepare('PRAGMA integrity_check').get().integrity_check
        };
      },
      close:()=>db.close()
    };
  } catch(err) { db.close(); throw err; }
}
