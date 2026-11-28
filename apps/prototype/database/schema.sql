CREATE EXTENSION IF NOT EXISTS btree_gist;

CREATE TABLE IF NOT EXISTS users (
  id text PRIMARY KEY,
  email text UNIQUE NOT NULL,
  name text NOT NULL,
  password_hash text NOT NULL,
  role text NOT NULL CHECK (role IN ('patient', 'reception')),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE IF NOT EXISTS sessions (
  token_hash text PRIMARY KEY,
  user_id text NOT NULL REFERENCES users(id),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS rate_limits (
  key text PRIMARY KEY,
  window_start timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS services (
  id text PRIMARY KEY,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0)
);

CREATE TABLE IF NOT EXISTS practitioners (
  id text PRIMARY KEY
);

CREATE TABLE IF NOT EXISTS practitioner_services (
  doctor text REFERENCES practitioners(id),
  service text REFERENCES services(id),
  PRIMARY KEY (doctor, service)
);

CREATE TABLE IF NOT EXISTS patients (
  id text PRIMARY KEY,
  name text NOT NULL,
  user_id text REFERENCES users(id),
  organization_id text NOT NULL DEFAULT 'clinica-demo',
  UNIQUE (organization_id, id)
);

CREATE SEQUENCE IF NOT EXISTS appointment_numbers START 1015;

CREATE TABLE IF NOT EXISTS appointments (
  id text PRIMARY KEY DEFAULT ('CT-' || nextval('appointment_numbers')),
  organization_id text NOT NULL DEFAULT 'clinica-demo',
  patient_id text NOT NULL,
  doctor text NOT NULL,
  service text NOT NULL,
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL,
  duration_minutes integer NOT NULL CHECK (duration_minutes > 0),
  status text NOT NULL CHECK (status IN ('pending', 'confirmed', 'cancelled')),
  channel text NOT NULL CHECK (channel IN ('Web', 'Teléfono')),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (organization_id, patient_id) REFERENCES patients(organization_id, id),
  FOREIGN KEY (doctor, service) REFERENCES practitioner_services(doctor, service),
  CHECK (ends_at > starts_at),
  CHECK (ends_at = starts_at + duration_minutes * interval '1 minute'),
  CONSTRAINT no_doctor_overlap EXCLUDE USING gist (
    organization_id WITH =,
    doctor WITH =,
    tstzrange(starts_at, ends_at, '[)') WITH &&
  ) WHERE (status IN ('pending', 'confirmed'))
);

CREATE INDEX IF NOT EXISTS appointments_patient_date ON appointments(patient_id, starts_at);

CREATE INDEX IF NOT EXISTS appointments_status_date ON appointments(status, starts_at);

CREATE TABLE IF NOT EXISTS appointment_events (
  id uuid PRIMARY KEY,
  appointment_id text NOT NULL REFERENCES appointments(id),
  actor_id text NOT NULL REFERENCES users(id),
  action text NOT NULL,
  reason text NOT NULL CHECK (char_length(reason) BETWEEN 3 AND 500),
  before_data jsonb,
  after_data jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS idempotency_keys (
  actor_id text NOT NULL REFERENCES users(id),
  key uuid NOT NULL,
  payload_hash text NOT NULL,
  appointment_id text NOT NULL REFERENCES appointments(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (actor_id, key)
);

CREATE TABLE IF NOT EXISTS staff_requests (
  id text PRIMARY KEY,
  doctor text NOT NULL REFERENCES practitioners(id),
  starts_on date NOT NULL,
  ends_on date NOT NULL,
  reason text NOT NULL,
  status text NOT NULL CHECK (status IN ('pending', 'reviewed')),
  CHECK (ends_on >= starts_on),
  updated_by text REFERENCES users(id),
  updated_at timestamptz
);
ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointments FORCE ROW LEVEL SECURITY;
ALTER TABLE patients ENABLE ROW LEVEL SECURITY;
ALTER TABLE appointment_events ENABLE ROW LEVEL SECURITY;
ALTER TABLE idempotency_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE staff_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS appointments_scope ON appointments;
CREATE POLICY appointments_scope ON appointments USING (
  organization_id = current_setting('app.organization', true) AND
  (
    current_setting('app.role', true) = 'reception'
    OR patient_id IN (SELECT id FROM patients WHERE user_id = current_setting('app.user', true))
  )
)
WITH CHECK (
  organization_id = current_setting('app.organization', true) AND
  (
    current_setting('app.role', true) = 'reception'
    OR patient_id IN (SELECT id FROM patients WHERE user_id = current_setting('app.user', true))
  )
);

DROP POLICY IF EXISTS patients_scope ON patients;
CREATE POLICY patients_scope ON patients USING (
  organization_id = current_setting('app.organization', true) AND
  (current_setting('app.role', true) = 'reception' OR user_id = current_setting('app.user', true))
);

DROP POLICY IF EXISTS events_scope ON appointment_events;
CREATE POLICY events_scope ON appointment_events USING (
  appointment_id IN (SELECT id FROM appointments)
)
WITH CHECK (actor_id = current_setting('app.user', true) AND appointment_id IN (SELECT id FROM appointments));

DROP POLICY IF EXISTS idempotency_scope ON idempotency_keys;
CREATE POLICY idempotency_scope ON idempotency_keys
USING (actor_id = current_setting('app.user', true))
WITH CHECK (actor_id = current_setting('app.user', true));

DROP POLICY IF EXISTS staff_scope ON staff_requests;
CREATE POLICY staff_scope ON staff_requests
USING (current_setting('app.role', true) = 'reception')
WITH CHECK (current_setting('app.role', true) = 'reception');

-- Disponibilidad anónima: solo profesional e intervalos; jamás pacientes ni IDs de citas.
CREATE OR REPLACE FUNCTION public.available_reservations()
RETURNS TABLE (doctor text, service text, date text, "time" text)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  SELECT
    a.doctor,
    a.service,
    to_char(a.starts_at AT TIME ZONE 'America/Guayaquil', 'YYYY-MM-DD'),
    to_char(a.starts_at AT TIME ZONE 'America/Guayaquil', 'HH24:MI')
  FROM public.appointments a
  WHERE a.status IN ('pending', 'confirmed')
    AND a.starts_at >= now() - interval '1 day'
$$;

REVOKE ALL ON FUNCTION public.available_reservations() FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO prototipo_app;
GRANT SELECT ON services, practitioners, practitioner_services, patients TO prototipo_app;
GRANT SELECT, INSERT, UPDATE ON appointments TO prototipo_app;
GRANT SELECT, INSERT ON appointment_events, idempotency_keys TO prototipo_app;
GRANT SELECT, UPDATE ON staff_requests TO prototipo_app;
GRANT SELECT, INSERT, DELETE ON sessions TO prototipo_app;
GRANT SELECT ON users TO prototipo_app;
GRANT SELECT, INSERT, UPDATE ON rate_limits TO prototipo_app;
GRANT USAGE ON SEQUENCE appointment_numbers TO prototipo_app;
GRANT EXECUTE ON FUNCTION public.available_reservations() TO prototipo_app;
