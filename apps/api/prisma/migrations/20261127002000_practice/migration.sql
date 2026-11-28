CREATE TABLE practice_records (
  id uuid PRIMARY KEY DEFAULT uuidv7(), clinic_id uuid NOT NULL REFERENCES clinics(id),
  kind text NOT NULL CHECK (kind IN ('APPOINTMENT','DENTAL','ENDO','REFERRAL','QUOTE','RECALL','TRACE','STAFF','LEAVE','PAYROLL')),
  patient_id uuid, member_id uuid, data jsonb NOT NULL, version integer NOT NULL DEFAULT 1 CHECK(version > 0),
  created_at timestamptz(3) NOT NULL DEFAULT now(), updated_at timestamptz(3) NOT NULL,
  created_by uuid, updated_by uuid, deleted_at timestamptz(3),
  UNIQUE(clinic_id,id),
  FOREIGN KEY(clinic_id,patient_id) REFERENCES patients(clinic_id,id),
  FOREIGN KEY(clinic_id,member_id) REFERENCES clinic_memberships(clinic_id,id)
);
CREATE INDEX practice_records_clinic_id_kind_patient_id_idx ON practice_records(clinic_id,kind,patient_id);
CREATE INDEX practice_records_clinic_id_kind_member_id_idx ON practice_records(clinic_id,kind,member_id);
CREATE UNIQUE INDEX practice_staff_unique ON practice_records(clinic_id,member_id) WHERE kind='STAFF' AND deleted_at IS NULL;
CREATE UNIQUE INDEX practice_payroll_period_unique ON practice_records(clinic_id,member_id,(data->>'period')) WHERE kind='PAYROLL' AND deleted_at IS NULL;
CREATE UNIQUE INDEX practice_recall_source_unique ON practice_records(clinic_id,(data->>'sourceId')) WHERE kind='RECALL' AND data->>'sourceId' IS NOT NULL AND deleted_at IS NULL;
ALTER TABLE practice_records ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON practice_records USING (clinic_id=app_clinic_id()) WITH CHECK(clinic_id=app_clinic_id());
GRANT SELECT,INSERT,UPDATE ON practice_records TO dental_app;

ALTER TABLE patients ADD COLUMN occupation text, ADD COLUMN emergency_contact jsonb;
