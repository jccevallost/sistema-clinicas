-- Historia del odontograma y endodograma: cada alta, cambio o baja deja una fila que nunca se edita.
CREATE TABLE practice_record_revisions (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  clinic_id uuid NOT NULL,
  site_id uuid,
  record_id uuid NOT NULL,
  kind text NOT NULL,
  patient_id uuid,
  version integer NOT NULL,
  data jsonb NOT NULL,
  deleted boolean NOT NULL DEFAULT false,
  consult_id uuid,
  recorded_by uuid,
  recorded_at timestamptz(3) NOT NULL DEFAULT now()
);
CREATE INDEX practice_record_revisions_clinic_id_patient_id_kind_recorded_at_idx
  ON practice_record_revisions (clinic_id, patient_id, kind, recorded_at);

ALTER TABLE practice_record_revisions ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON practice_record_revisions
  USING (clinic_id=app_clinic_id()) WITH CHECK (clinic_id=app_clinic_id());
CREATE POLICY site_scope ON practice_record_revisions AS RESTRICTIVE
  USING (kind<>'DENTAL' OR site_visible(site_id)) WITH CHECK (kind<>'DENTAL' OR site_visible(site_id));
GRANT SELECT,INSERT ON practice_record_revisions TO dental_app;

-- app.consult_id lo fija la consulta rápida dentro de su transacción para agrupar sus cambios.
CREATE FUNCTION record_revision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP='UPDATE' AND NEW.data IS NOT DISTINCT FROM OLD.data
     AND NEW.deleted_at IS NOT DISTINCT FROM OLD.deleted_at THEN
    RETURN NEW;
  END IF;
  INSERT INTO practice_record_revisions
    (clinic_id,site_id,record_id,kind,patient_id,version,data,deleted,consult_id,recorded_by)
  VALUES (NEW.clinic_id,NEW.site_id,NEW.id,NEW.kind,NEW.patient_id,NEW.version,NEW.data,
    NEW.deleted_at IS NOT NULL,NULLIF(current_setting('app.consult_id',true),'')::uuid,
    COALESCE(NEW.updated_by,NEW.created_by));
  RETURN NEW;
END $$;
CREATE TRIGGER record_revision AFTER INSERT OR UPDATE ON practice_records
  FOR EACH ROW WHEN (NEW.kind IN ('DENTAL','ENDO')) EXECUTE FUNCTION record_revision();

-- Las marcas que ya existen entran como primera revisión, con su última fecha de cambio.
INSERT INTO practice_record_revisions
  (clinic_id,site_id,record_id,kind,patient_id,version,data,deleted,recorded_by,recorded_at)
SELECT clinic_id,site_id,id,kind,patient_id,version,data,deleted_at IS NOT NULL,
  COALESCE(updated_by,created_by),updated_at
FROM practice_records WHERE kind IN ('DENTAL','ENDO');
