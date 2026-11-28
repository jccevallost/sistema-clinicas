-- =============================================================================
-- Seguridad e integridad que Prisma no expresa (prompt v2 §3.4, §5, §23):
--   1. Extensiones, CHECK e índices (búsqueda difusa de pacientes con pg_trgm)
--   2. Row-Level Security: defensa (b) de la multi-tenencia
--   3. Privilegios mínimos del rol de ejecución dental_app
--   4. Outbox: funciones del worker (sin dar al rol acceso general por encima de RLS)
--   5. Auditoría inmutable con hash encadenado por clínica
-- =============================================================================

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'dental_app') THEN
    RAISE EXCEPTION 'Falta el rol dental_app. Ejecute pnpm db:init (o créelo en el servidor) antes de migrar.';
  END IF;
END $$;

-- 1. Integridad ---------------------------------------------------------------

CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS btree_gist; -- restricciones de exclusión de la agenda (Fase 1)

CREATE FUNCTION is_e164(p text) RETURNS boolean LANGUAGE sql IMMUTABLE PARALLEL SAFE AS
$$ SELECT p ~ '^\+[1-9][0-9]{7,14}$' $$;

ALTER TABLE clinic_modules ADD CONSTRAINT clinic_modules_base_required CHECK (module_code <> 'BASE' OR enabled);
ALTER TABLE clinics  ADD CONSTRAINT clinics_ruc     CHECK (ruc IS NULL OR ruc ~ '^\d{13}$');
ALTER TABLE clinics  ADD CONSTRAINT clinics_slug    CHECK (slug ~ '^[a-z0-9][a-z0-9-]{1,62}$');
ALTER TABLE sites    ADD CONSTRAINT sites_phone     CHECK (phone_e164 IS NULL OR is_e164(phone_e164));
ALTER TABLE users    ADD CONSTRAINT users_phone     CHECK (phone_e164 IS NULL OR is_e164(phone_e164));
ALTER TABLE users    ADD CONSTRAINT users_email_lower CHECK (email = lower(email));
ALTER TABLE users    ADD CONSTRAINT users_failed_nonneg CHECK (failed_login_count >= 0);
ALTER TABLE patients ADD CONSTRAINT patients_phone  CHECK (phone_e164 IS NULL OR is_e164(phone_e164));
ALTER TABLE patients ADD CONSTRAINT patients_sex    CHECK (sex IS NULL OR sex IN ('F', 'M', 'X'));
ALTER TABLE patients ADD CONSTRAINT patients_risk   CHECK (risk_score IS NULL OR risk_score BETWEEN 0 AND 100);
ALTER TABLE patients ADD CONSTRAINT patients_cedula CHECK (id_type <> 'CEDULA' OR id_number ~ '^\d{10}$');
ALTER TABLE patients ADD CONSTRAINT patients_ruc    CHECK (id_type <> 'RUC' OR id_number ~ '^\d{13}$');
ALTER TABLE usage_counters ADD CONSTRAINT usage_period CHECK (period ~ '^\d{4}-(0[1-9]|1[0-2])$');
ALTER TABLE usage_counters ADD CONSTRAINT usage_nonneg CHECK (quantity >= 0 AND cost_usd >= 0);
ALTER TABLE pricing_config ADD CONSTRAINT pricing_nonneg CHECK (unit_cost >= 0 AND margin_pct BETWEEN 0 AND 100);
ALTER TABLE pricing_config ADD CONSTRAINT pricing_unit   CHECK (unit IN ('UNIT', 'PERCENT'));

-- Búsqueda difusa por nombre (§8.1.2, p95 < 200 ms).
CREATE INDEX patients_name_trgm ON patients USING gin ((first_name || ' ' || last_name) gin_trgm_ops);

-- 2. Row-Level Security -------------------------------------------------------
-- La API fija por transacción: set_config('app.clinic_id', …, true) y set_config('app.user_id', …, true).
-- Sin app.clinic_id no se devuelve ninguna fila (falla cerrada). El dueño de las tablas
-- (dental_owner: migraciones, provisión, seed) no está sujeto a RLS; la API nunca lo usa.

CREATE FUNCTION app_clinic_id() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT NULLIF(current_setting('app.clinic_id', true), '')::uuid $$;
CREATE FUNCTION app_user_id() RETURNS uuid LANGUAGE sql STABLE PARALLEL SAFE AS
$$ SELECT NULLIF(current_setting('app.user_id', true), '')::uuid $$;

-- Política genérica: toda tabla con clinic_id NOT NULL, salvo las tratadas aparte.
DO $$
DECLARE t text;
BEGIN
  FOR t IN
    SELECT c.table_name FROM information_schema.columns c
    JOIN information_schema.tables tb ON tb.table_name = c.table_name AND tb.table_schema = c.table_schema
    WHERE c.table_schema = 'public' AND c.column_name = 'clinic_id' AND c.is_nullable = 'NO'
      AND tb.table_type = 'BASE TABLE'
      AND c.table_name NOT IN ('clinic_memberships', 'refresh_tokens')
  LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY tenant_isolation ON %I USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id())', t);
  END LOOP;
END $$;

-- Clínicas: la activa y aquellas donde el usuario tiene membresía activa (selector del especialista).
ALTER TABLE clinics ENABLE ROW LEVEL SECURITY;
CREATE POLICY clinics_read ON clinics FOR SELECT USING (
  id = app_clinic_id()
  OR id IN (SELECT m.clinic_id FROM clinic_memberships m WHERE m.user_id = app_user_id() AND m.active)
);
CREATE POLICY clinics_update ON clinics FOR UPDATE USING (id = app_clinic_id()) WITH CHECK (id = app_clinic_id());

-- Membresías: las de la clínica activa + las propias del usuario en otras clínicas (solo lectura).
ALTER TABLE clinic_memberships ENABLE ROW LEVEL SECURITY;
CREATE POLICY memberships_read   ON clinic_memberships FOR SELECT USING (clinic_id = app_clinic_id() OR user_id = app_user_id());
CREATE POLICY memberships_insert ON clinic_memberships FOR INSERT WITH CHECK (clinic_id = app_clinic_id());
CREATE POLICY memberships_update ON clinic_memberships FOR UPDATE USING (clinic_id = app_clinic_id()) WITH CHECK (clinic_id = app_clinic_id());

-- Tarifas: las de la plataforma (clinic_id NULL) se leen desde cualquier clínica; cada una escribe las suyas.
ALTER TABLE pricing_config ENABLE ROW LEVEL SECURITY;
CREATE POLICY pricing_read  ON pricing_config FOR SELECT USING (clinic_id IS NULL OR clinic_id = app_clinic_id());
CREATE POLICY pricing_write ON pricing_config FOR INSERT WITH CHECK (clinic_id = app_clinic_id());

-- Auditoría: lectura de la clínica activa; inserción en ella o de plataforma (login fallido, sin clínica).
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;
CREATE POLICY audit_read   ON audit_logs FOR SELECT USING (clinic_id = app_clinic_id());
CREATE POLICY audit_insert ON audit_logs FOR INSERT WITH CHECK (clinic_id IS NULL OR clinic_id = app_clinic_id());

-- Tablas globales sin RLS (sin datos clínicos; la API solo las consulta por clave):
--   users (por email/id), refresh_tokens (por hash del token), webhook_events (por provider+external_id).

-- 3. Privilegios mínimos de dental_app -----------------------------------------

GRANT USAGE ON SCHEMA public TO dental_app;
GRANT SELECT, INSERT, UPDATE ON ALL TABLES IN SCHEMA public TO dental_app;
GRANT USAGE ON ALL SEQUENCES IN SCHEMA public TO dental_app;
GRANT EXECUTE ON FUNCTION app_clinic_id(), app_user_id(), is_e164(text) TO dental_app;
REVOKE INSERT ON clinics FROM dental_app;          -- las clínicas se provisionan con el rol dueño
REVOKE UPDATE ON audit_logs FROM dental_app;       -- auditoría: solo agregar
REVOKE UPDATE ON outbox_events FROM dental_app;    -- el worker usa las funciones de abajo
REVOKE SELECT ON outbox_events FROM dental_app;
GRANT DELETE ON refresh_tokens, idempotency_keys TO dental_app;
-- DELETE físico no se concede sobre datos clínicos ni financieros: se usa deleted_at.

-- 4. Outbox: funciones del worker ----------------------------------------------
-- SECURITY DEFINER: el worker reclama eventos de todas las clínicas sin que dental_app pueda leer
-- outbox_events ni ninguna otra tabla por encima de RLS.

CREATE FUNCTION outbox_claim(p_limit int, p_lease_seconds int)
RETURNS TABLE (id uuid, clinic_id uuid, type text, payload jsonb, occurred_at timestamptz, attempts int)
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE public.outbox_events o
     SET attempts = o.attempts + 1,
         available_at = now() + make_interval(secs => p_lease_seconds)
   WHERE o.id IN (
     SELECT e.id FROM public.outbox_events e
      WHERE e.processed_at IS NULL AND e.available_at <= now()
      ORDER BY e.occurred_at
      LIMIT LEAST(GREATEST(p_limit, 1), 500)
      FOR UPDATE SKIP LOCKED)
  RETURNING o.id, o.clinic_id, o.type, o.payload, o.occurred_at, o.attempts
$$;

CREATE FUNCTION outbox_mark_processed(p_ids uuid[]) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE public.outbox_events SET processed_at = now(), last_error = NULL WHERE id = ANY(p_ids) AND processed_at IS NULL
$$;

CREATE FUNCTION outbox_mark_failed(p_id uuid, p_error text, p_retry_seconds int) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
  UPDATE public.outbox_events SET last_error = left(p_error, 500), available_at = now() + make_interval(secs => p_retry_seconds)
   WHERE id = p_id AND processed_at IS NULL
$$;

REVOKE ALL ON FUNCTION outbox_claim(int, int), outbox_mark_processed(uuid[]), outbox_mark_failed(uuid, text, int) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION outbox_claim(int, int), outbox_mark_processed(uuid[]), outbox_mark_failed(uuid, text, int) TO dental_app;

-- 5. Auditoría inmutable con hash encadenado -----------------------------------
-- hash = sha256(prev_hash | to_jsonb(fila sin hash)); la fecha la pone el servidor.
-- UPDATE, DELETE y TRUNCATE quedan bloqueados para TODOS los roles (incluido el dueño).
-- La depuración por política de retención es un procedimiento documentado del DBA (docs/RUNBOOK.md).

CREATE FUNCTION audit_logs_chain() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
DECLARE prev text;
BEGIN
  PERFORM pg_advisory_xact_lock(hashtextextended('audit:' || coalesce(NEW.clinic_id::text, 'platform'), 0));
  SELECT a.hash INTO prev FROM public.audit_logs a
   WHERE a.clinic_id IS NOT DISTINCT FROM NEW.clinic_id
   ORDER BY a.id DESC LIMIT 1;
  NEW.at := clock_timestamp();
  NEW.prev_hash := prev;
  NEW.hash := NULL;
  NEW.hash := encode(sha256(convert_to(coalesce(prev, '') || '|' || (to_jsonb(NEW) - 'hash')::text, 'UTF8')), 'hex');
  RETURN NEW;
END $$;
CREATE TRIGGER audit_logs_chain BEFORE INSERT ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_chain();

CREATE FUNCTION audit_logs_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs es inmutable (operación %)', TG_OP USING ERRCODE = 'insufficient_privilege';
END $$;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE OR DELETE ON audit_logs FOR EACH ROW EXECUTE FUNCTION audit_logs_immutable();
CREATE TRIGGER audit_logs_no_truncate BEFORE TRUNCATE ON audit_logs FOR EACH STATEMENT EXECUTE FUNCTION audit_logs_immutable();

-- Verifica la cadena de la clínica activa: filas alteradas, eslabones faltantes o más de un inicio.
CREATE FUNCTION audit_verify_chain() RETURNS TABLE (id bigint, problem text) LANGUAGE sql STABLE AS $$
  WITH rows AS (
    SELECT a.*, encode(sha256(convert_to(coalesce(a.prev_hash, '') || '|' || (to_jsonb(a) - 'hash')::text, 'UTF8')), 'hex') AS expected
    FROM audit_logs a WHERE a.clinic_id = app_clinic_id()
  )
  SELECT r.id, 'hash alterado' FROM rows r WHERE r.hash <> r.expected
  UNION ALL
  SELECT r.id, 'eslabón previo inexistente' FROM rows r
   WHERE r.prev_hash IS NOT NULL AND NOT EXISTS (SELECT 1 FROM rows p WHERE p.hash = r.prev_hash)
  UNION ALL
  SELECT NULL, 'más de un inicio de cadena' WHERE (SELECT count(*) FROM rows WHERE prev_hash IS NULL) > 1
$$;
GRANT EXECUTE ON FUNCTION audit_verify_chain() TO dental_app;
