BEGIN;

-- Application audit writers hold the workspace lock until commit. This ordinal
-- therefore bounds committed inserts within that workspace, even for tied or
-- backdated event timestamps. It is never returned to a client.
ALTER TABLE "AuditLog" ADD COLUMN position BIGSERIAL NOT NULL;
CREATE INDEX "AuditLog_workspaceId_position_idx" ON "AuditLog" ("workspaceId", position);
CREATE INDEX "AuditLog_entity_prefix_idx" ON "AuditLog" ("workspaceId", "entityId" text_pattern_ops);

CREATE FUNCTION reject_audit_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Audit history is immutable' USING ERRCODE = '55000';
END;
$$;
CREATE TRIGGER "AuditLog_no_update" BEFORE UPDATE ON "AuditLog"
  FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
CREATE TRIGGER "AuditLog_no_truncate" BEFORE TRUNCATE ON "AuditLog"
  FOR EACH STATEMENT EXECUTE FUNCTION reject_audit_mutation();

-- Production has no deletion switch. The existing isolated fixture teardown
-- deletes its own tracked workspace/actor rows using the dedicated test role.
DO $$
BEGIN
  IF current_database() = 'clientflow_test_db' THEN
    CREATE TRIGGER "AuditLog_no_delete" BEFORE DELETE ON "AuditLog" FOR EACH ROW
      WHEN (current_user <> 'clientflow_test_app') EXECUTE FUNCTION reject_audit_mutation();
  ELSE
    CREATE TRIGGER "AuditLog_no_delete" BEFORE DELETE ON "AuditLog"
      FOR EACH ROW EXECUTE FUNCTION reject_audit_mutation();
  END IF;
END;
$$;
COMMIT;
