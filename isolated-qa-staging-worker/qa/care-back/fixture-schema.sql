CREATE TABLE IF NOT EXISTS qa_entitlements (id TEXT PRIMARY KEY, member_id TEXT NOT NULL UNIQUE, expire_ms INTEGER NOT NULL, revision INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS qa_verify_audits (id TEXT PRIMARY KEY, payment_ref TEXT NOT NULL UNIQUE, entitlement_id TEXT NOT NULL REFERENCES qa_entitlements(id), member_id TEXT NOT NULL, confirmed_ms INTEGER NOT NULL, approved INTEGER NOT NULL CHECK(approved IN (0,1)));
CREATE TABLE IF NOT EXISTS qa_grant_history (member_id TEXT NOT NULL, campaign TEXT NOT NULL, audit_id TEXT NOT NULL UNIQUE REFERENCES qa_verify_audits(id), receipt_id TEXT NOT NULL UNIQUE, entitlement_id TEXT NOT NULL REFERENCES qa_entitlements(id), revision_before INTEGER NOT NULL, expiry_before_ms INTEGER NOT NULL, expiry_after_ms INTEGER NOT NULL CHECK(expiry_after_ms-expiry_before_ms=7776000000), PRIMARY KEY(member_id,campaign));
CREATE TRIGGER IF NOT EXISTS qa_grant_write_entitlement AFTER INSERT ON qa_grant_history BEGIN
  UPDATE qa_entitlements SET expire_ms=NEW.expiry_after_ms, revision=revision+1
    WHERE id=NEW.entitlement_id AND member_id=NEW.member_id
      AND revision=NEW.revision_before AND expire_ms=NEW.expiry_before_ms;
  SELECT CASE WHEN changes()<>1 THEN RAISE(ABORT,'stale entitlement revision') END;
END;
