CREATE TABLE engagement_entries (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON UPDATE CASCADE ON DELETE RESTRICT,
  kind text NOT NULL, key text NOT NULL, data jsonb NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(), updated_at timestamptz(3) NOT NULL
);
CREATE UNIQUE INDEX engagement_entries_clinic_id_kind_key_key ON engagement_entries(clinic_id,kind,key);
ALTER TABLE engagement_entries ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON engagement_entries USING (clinic_id=app_clinic_id()) WITH CHECK (clinic_id=app_clinic_id());
GRANT SELECT, INSERT, UPDATE ON engagement_entries TO dental_app;
