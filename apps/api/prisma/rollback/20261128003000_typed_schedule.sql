BEGIN;
LOCK TABLE practice_records, appointments, quotes, quote_lines, leaves IN ACCESS EXCLUSIVE MODE;
ALTER TABLE practice_records DROP CONSTRAINT practice_records_separate_domains;
INSERT INTO practice_records(id,clinic_id,site_id,kind,patient_id,member_id,data,version,created_at,updated_at,created_by,updated_by,deleted_at)
SELECT id,clinic_id,site_id,kind,patient_id,member_id,
 CASE WHEN kind='APPOINTMENT' THEN data || CASE data->>'status'
   WHEN 'SCHEDULED' THEN '{"status":"PENDING"}'::jsonb WHEN 'CHECKED_IN' THEN '{"status":"ARRIVED"}'::jsonb
   WHEN 'IN_CHAIR' THEN '{"status":"ARRIVED","blockDStatus":"IN_CHAIR"}'::jsonb ELSE '{}'::jsonb END
 WHEN kind='QUOTE' AND data->>'status' IN ('SENT','OPENED','EXPIRED') THEN data || '{"status":"PRESENTED"}'::jsonb ||
   CASE WHEN data->>'status'='SENT' THEN '{}'::jsonb ELSE jsonb_build_object('blockDStatus',data->>'status') END
 ELSE data END,
 version,created_at,updated_at,created_by,updated_by,deleted_at
FROM practice_timeline WHERE kind IN ('APPOINTMENT','QUOTE','LEAVE');
CREATE OR REPLACE FUNCTION busy_in_other_branch(professional uuid,start_at timestamptz,end_at timestamptz,excluded uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.practice_records r WHERE r.clinic_id=public.app_clinic_id()
 AND r.kind='APPOINTMENT' AND r.deleted_at IS NULL AND r.member_id=professional AND r.id IS DISTINCT FROM excluded
 AND NOT public.site_visible(r.site_id) AND r.data->>'status' NOT IN ('CANCELLED','NO_SHOW')
 AND (r.data->>'startsAt')::timestamptz < end_at
 AND (r.data->>'startsAt')::timestamptz + make_interval(mins=>(r.data->>'minutes')::int)>start_at)
$$;
DROP FUNCTION has_leave_appointments(uuid,date,date);
DROP VIEW practice_timeline;
DROP TABLE quote_lines, quotes, appointments, leaves;
DROP TYPE "AppointmentState", "QuoteState", "LeaveState";
DROP INDEX chairs_clinic_id_site_id_id_key;
COMMIT;
