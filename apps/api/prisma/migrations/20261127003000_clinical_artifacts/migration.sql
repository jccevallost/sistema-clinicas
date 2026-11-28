CREATE TABLE clinical_artifacts (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  patient_id uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('FACIAL','PHOTO','SIGNED_PDF','SIMULATION')),
  title text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}',
  media_type text,
  byte_length integer NOT NULL DEFAULT 0,
  sha256 text,
  content bytea,
  version integer NOT NULL DEFAULT 1,
  created_by uuid NOT NULL,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  updated_at timestamptz(3) NOT NULL,
  FOREIGN KEY(clinic_id, patient_id) REFERENCES patients(clinic_id,id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ((kind = 'FACIAL' AND content IS NULL AND byte_length = 0) OR
    (kind <> 'FACIAL' AND content IS NOT NULL AND sha256 IS NOT NULL AND byte_length BETWEEN 1 AND 8388608 AND octet_length(content) = byte_length))
);
CREATE INDEX clinical_artifacts_clinic_id_patient_id_created_at_idx ON clinical_artifacts(clinic_id, patient_id, created_at);
ALTER TABLE clinical_artifacts ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON clinical_artifacts USING (clinic_id=app_clinic_id()) WITH CHECK (clinic_id=app_clinic_id());
GRANT SELECT, INSERT, UPDATE ON clinical_artifacts TO dental_app;
