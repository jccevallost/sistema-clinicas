CREATE TABLE clinic_operations (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  clinic_id uuid NOT NULL REFERENCES clinics(id) ON DELETE RESTRICT ON UPDATE CASCADE,
  site_id uuid,
  request_key uuid NOT NULL,
  kind text NOT NULL CHECK (kind IN ('CASH_IN','CASH_OUT','STOCK_IN','STOCK_OUT','LAB','CHAT')),
  day date NOT NULL,
  label text NOT NULL,
  reference text NOT NULL,
  amount_cents integer NOT NULL DEFAULT 0,
  units integer NOT NULL DEFAULT 0,
  data jsonb NOT NULL DEFAULT '{}',
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz(3) NOT NULL DEFAULT now(),
  created_by uuid NOT NULL,
  FOREIGN KEY (clinic_id,site_id) REFERENCES sites(clinic_id,id) ON DELETE RESTRICT ON UPDATE CASCADE,
  CHECK ((kind IN ('CASH_IN','CASH_OUT') AND amount_cents > 0) OR (kind NOT IN ('CASH_IN','CASH_OUT') AND amount_cents=0)),
  CHECK ((kind='STOCK_IN' AND units>0) OR (kind='STOCK_OUT' AND units<0) OR (kind NOT IN ('STOCK_IN','STOCK_OUT') AND units=0)),
  CHECK ((kind='CHAT') = (site_id IS NULL))
);
CREATE UNIQUE INDEX clinic_operations_clinic_id_request_key_key ON clinic_operations(clinic_id,request_key);
CREATE INDEX clinic_operations_clinic_id_kind_day_idx ON clinic_operations(clinic_id,kind,day);
CREATE INDEX clinic_operations_clinic_id_site_id_reference_idx ON clinic_operations(clinic_id,site_id,reference);
ALTER TABLE clinic_operations ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON clinic_operations USING (clinic_id=app_clinic_id()) WITH CHECK (clinic_id=app_clinic_id());
GRANT SELECT, INSERT ON clinic_operations TO dental_app;
GRANT UPDATE(data,version) ON clinic_operations TO dental_app;
