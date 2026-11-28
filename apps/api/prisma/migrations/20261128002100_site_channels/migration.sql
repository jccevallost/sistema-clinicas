BEGIN;
ALTER TABLE sites ADD COLUMN whatsapp_phone_id text;
-- Retain the original branch of historical entries when editing them.
CREATE OR REPLACE FUNCTION stamp_branch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE chosen text := current_setting('app.site_scope',true);
BEGIN
  IF NEW.data ? 'chairId' AND NEW.kind IN ('APPOINTMENT','HOURS') THEN
    SELECT c.site_id INTO STRICT NEW.site_id FROM chairs c WHERE c.clinic_id=NEW.clinic_id AND c.id::text=NEW.data->>'chairId';
  ELSIF TG_OP='INSERT' AND NEW.site_id IS NULL AND (TG_TABLE_NAME='engagement_entries' OR NEW.kind IN ('QUOTE','TRACE','DENTAL','RECALL')) THEN
    IF chosen IS NOT NULL AND chosen NOT IN ('','none','all') THEN NEW.site_id:=chosen::uuid;
    ELSE SELECT (array_agg(s.id))[1] INTO NEW.site_id FROM sites s WHERE s.clinic_id=NEW.clinic_id AND s.status='ACTIVE' HAVING count(*)=1;
    END IF;
  END IF;
  RETURN NEW;
END $$;
-- Historic charges remain accessible by the recorded provider reference.
INSERT INTO engagement_entries(clinic_id,site_id,kind,key,data,updated_at)
SELECT a.clinic_id,(SELECT (array_agg(s.id))[1] FROM sites s WHERE s.clinic_id=a.clinic_id HAVING count(*)=1),
       'QR_CHARGE',a.entity_id,coalesce(a.diff,'{}'::jsonb),a.at
FROM audit_logs a JOIN clinics cl ON cl.id=a.clinic_id WHERE a.entity='qr_charge' AND a.action='CREATE' AND a.entity_id IS NOT NULL AND a.clinic_id IS NOT NULL
ON CONFLICT DO NOTHING;
DO $$
DECLARE site_check text;
BEGIN
 SELECT conname INTO STRICT site_check FROM pg_constraint WHERE conrelid='clinic_operations'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%site_id IS NULL%';
 EXECUTE format('ALTER TABLE clinic_operations DROP CONSTRAINT %I',site_check);
END $$;
ALTER TABLE clinic_operations ADD CONSTRAINT clinic_operations_site_check CHECK (kind='CHAT' OR site_id IS NOT NULL);
WITH sole AS (SELECT clinic_id,(array_agg(id))[1] AS id FROM sites GROUP BY clinic_id HAVING count(*)=1)
UPDATE clinic_operations o SET site_id=s.id FROM sole s WHERE o.clinic_id=s.clinic_id AND o.site_id IS NULL;
DROP POLICY site_scope ON clinic_operations;
CREATE POLICY site_scope ON clinic_operations AS RESTRICTIVE USING(site_visible(site_id)) WITH CHECK(site_visible(site_id));

COMMIT;
