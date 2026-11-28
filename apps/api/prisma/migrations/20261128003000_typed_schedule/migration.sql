BEGIN;
-- CreateEnum
CREATE TYPE "AppointmentState" AS ENUM ('SCHEDULED', 'CONFIRMED', 'CHECKED_IN', 'IN_CHAIR', 'COMPLETED', 'NO_SHOW', 'CANCELLED');

-- CreateEnum
CREATE TYPE "QuoteState" AS ENUM ('DRAFT', 'SENT', 'OPENED', 'ACCEPTED', 'REJECTED', 'EXPIRED');

-- CreateEnum
CREATE TYPE "LeaveState" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED');

-- CreateTable
CREATE TABLE "appointments" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "clinic_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "site_id" UUID NOT NULL,
    "member_id" UUID NOT NULL,
    "patient_id" UUID NOT NULL,
    "chair_id" UUID NOT NULL,
    "starts_at" TIMESTAMPTZ(3) NOT NULL,
    "ends_at" TIMESTAMPTZ(3) NOT NULL,
    "minutes" INTEGER NOT NULL,
    "status" "AppointmentState" NOT NULL,
    "reason" TEXT NOT NULL,
    "recall_days" INTEGER NOT NULL DEFAULT 0,
    "notes" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "appointments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quotes" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "clinic_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "site_id" UUID,
    "patient_id" UUID NOT NULL,
    "member_id" UUID,
    "title" TEXT NOT NULL,
    "status" "QuoteState" NOT NULL,
    "valid_until" DATE NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "facial_assessment_id" UUID,

    CONSTRAINT "quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "leaves" (
    "id" UUID NOT NULL DEFAULT uuidv7(),
    "clinic_id" UUID NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "created_by" UUID,
    "updated_by" UUID,
    "deleted_at" TIMESTAMPTZ(3),
    "member_id" UUID NOT NULL,
    "site_id" UUID,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "status" "LeaveState" NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',

    CONSTRAINT "leaves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_lines" (
    "clinic_id" UUID NOT NULL,
    "quote_id" UUID NOT NULL,
    "position" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "tooth" INTEGER,
    "quantity" INTEGER NOT NULL,
    "unit_price" DECIMAL(12,2) NOT NULL,

    CONSTRAINT "quote_lines_pkey" PRIMARY KEY ("quote_id","position")
);

-- CreateIndex
CREATE INDEX "appointments_clinic_id_site_id_starts_at_idx" ON "appointments"("clinic_id", "site_id", "starts_at");

-- CreateIndex
CREATE INDEX "appointments_clinic_id_patient_id_starts_at_idx" ON "appointments"("clinic_id", "patient_id", "starts_at");

-- CreateIndex
CREATE INDEX "quotes_clinic_id_site_id_patient_id_idx" ON "quotes"("clinic_id", "site_id", "patient_id");

-- CreateIndex
CREATE UNIQUE INDEX "quotes_clinic_id_id_key" ON "quotes"("clinic_id", "id");

-- CreateIndex
CREATE INDEX "leaves_clinic_id_member_id_starts_on_idx" ON "leaves"("clinic_id", "member_id", "starts_on");

-- CreateIndex
CREATE INDEX "quote_lines_clinic_id_quote_id_idx" ON "quote_lines"("clinic_id", "quote_id");

-- CreateIndex
CREATE UNIQUE INDEX "chairs_clinic_id_site_id_id_key" ON "chairs"("clinic_id", "site_id", "id");

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_clinic_id_site_id_fkey" FOREIGN KEY ("clinic_id", "site_id") REFERENCES "sites"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_clinic_id_member_id_fkey" FOREIGN KEY ("clinic_id", "member_id") REFERENCES "clinic_memberships"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_clinic_id_patient_id_fkey" FOREIGN KEY ("clinic_id", "patient_id") REFERENCES "patients"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "appointments" ADD CONSTRAINT "appointments_clinic_id_site_id_chair_id_fkey" FOREIGN KEY ("clinic_id", "site_id", "chair_id") REFERENCES "chairs"("clinic_id", "site_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_clinic_id_site_id_fkey" FOREIGN KEY ("clinic_id", "site_id") REFERENCES "sites"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_clinic_id_patient_id_fkey" FOREIGN KEY ("clinic_id", "patient_id") REFERENCES "patients"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quotes" ADD CONSTRAINT "quotes_clinic_id_member_id_fkey" FOREIGN KEY ("clinic_id", "member_id") REFERENCES "clinic_memberships"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_clinic_id_member_id_fkey" FOREIGN KEY ("clinic_id", "member_id") REFERENCES "clinic_memberships"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "leaves" ADD CONSTRAINT "leaves_clinic_id_site_id_fkey" FOREIGN KEY ("clinic_id", "site_id") REFERENCES "sites"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_lines" ADD CONSTRAINT "quote_lines_clinic_id_quote_id_fkey" FOREIGN KEY ("clinic_id", "quote_id") REFERENCES "quotes"("clinic_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE appointments ADD CONSTRAINT appointment_duration CHECK
  (minutes BETWEEN 15 AND 240 AND ends_at-starts_at=make_interval(mins=>minutes));
ALTER TABLE appointments ADD CONSTRAINT appointment_recall CHECK (recall_days BETWEEN 0 AND 730);
ALTER TABLE appointments ADD CONSTRAINT appointment_chair_free EXCLUDE USING gist
  (clinic_id WITH =, chair_id WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&)
  WHERE (deleted_at IS NULL AND status NOT IN ('CANCELLED','NO_SHOW'));
ALTER TABLE appointments ADD CONSTRAINT appointment_doctor_free EXCLUDE USING gist
  (clinic_id WITH =, member_id WITH =, tstzrange(starts_at,ends_at,'[)') WITH &&)
  WHERE (deleted_at IS NULL AND status NOT IN ('CANCELLED','NO_SHOW'));
ALTER TABLE leaves ADD CONSTRAINT leave_dates CHECK (ends_on>=starts_on);
ALTER TABLE quote_lines ADD CONSTRAINT quote_line_amount CHECK (position>=1 AND quantity BETWEEN 1 AND 100 AND unit_price BETWEEN 0 AND 1000000);

-- Migration runs as dental_owner. Preserve identifiers, optimistic versions, actors and timestamps.
LOCK TABLE practice_records IN ACCESS EXCLUSIVE MODE;
INSERT INTO appointments(id,clinic_id,site_id,patient_id,member_id,chair_id,starts_at,ends_at,minutes,status,reason,recall_days,notes,version,created_at,updated_at,deleted_at,created_by,updated_by)
SELECT r.id,r.clinic_id,coalesce(r.site_id,c.site_id),r.patient_id,r.member_id,(data->>'chairId')::uuid,
 (data->>'startsAt')::timestamptz,(data->>'startsAt')::timestamptz+make_interval(mins=>(data->>'minutes')::int),
 (data->>'minutes')::int,(CASE data->>'status' WHEN 'PENDING' THEN 'SCHEDULED' WHEN 'ARRIVED' THEN
 CASE WHEN data->>'blockDStatus'='IN_CHAIR' THEN 'IN_CHAIR' ELSE 'CHECKED_IN' END ELSE data->>'status' END)::"AppointmentState",
 data->>'reason',coalesce((data->>'recallDays')::int,0),coalesce(data->>'notes',''),r.version,r.created_at,r.updated_at,r.deleted_at,r.created_by,r.updated_by
FROM practice_records r LEFT JOIN chairs c ON c.clinic_id=r.clinic_id AND c.id=(r.data->>'chairId')::uuid WHERE r.kind='APPOINTMENT';

INSERT INTO quotes(id,clinic_id,site_id,patient_id,member_id,title,status,valid_until,notes,facial_assessment_id,version,created_at,updated_at,deleted_at,created_by,updated_by)
SELECT id,clinic_id,site_id,patient_id,member_id,data->>'title',
 (CASE WHEN data->>'status'='PRESENTED' THEN CASE WHEN data->>'blockDStatus' IN ('OPENED','EXPIRED') THEN data->>'blockDStatus' ELSE 'SENT' END ELSE data->>'status' END)::"QuoteState",
 (data->>'validUntil')::date,coalesce(data->>'notes',''),(data->>'facialAssessmentId')::uuid,version,created_at,updated_at,deleted_at,created_by,updated_by
FROM practice_records WHERE kind='QUOTE';

INSERT INTO quote_lines(clinic_id,quote_id,position,description,tooth,quantity,unit_price)
SELECT clinic_id,id,n,line->>'description',(line->>'tooth')::int,(line->>'quantity')::int,(line->>'unitCents')::numeric/100
FROM practice_records CROSS JOIN LATERAL jsonb_array_elements(data->'lines') WITH ORDINALITY items(line,n) WHERE kind='QUOTE';

INSERT INTO leaves(id,clinic_id,site_id,member_id,starts_on,ends_on,status,notes,version,created_at,updated_at,deleted_at,created_by,updated_by)
SELECT id,clinic_id,site_id,member_id,(data->>'startsOn')::date,(data->>'endsOn')::date,(data->>'status')::"LeaveState",
 coalesce(data->>'notes',''),version,created_at,updated_at,deleted_at,created_by,updated_by FROM practice_records WHERE kind='LEAVE';

DELETE FROM practice_records WHERE kind IN ('APPOINTMENT','QUOTE','LEAVE');
ALTER TABLE practice_records ADD CONSTRAINT practice_records_separate_domains CHECK (kind NOT IN ('APPOINTMENT','QUOTE','LEAVE'));

ALTER TABLE appointments ENABLE ROW LEVEL SECURITY;
ALTER TABLE quotes ENABLE ROW LEVEL SECURITY;
ALTER TABLE quote_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE leaves ENABLE ROW LEVEL SECURITY;
CREATE POLICY appointment_access ON appointments USING(clinic_id=app_clinic_id() AND site_visible(site_id));
CREATE POLICY quote_access ON quotes USING(clinic_id=app_clinic_id() AND site_visible(site_id));
CREATE POLICY quote_line_access ON quote_lines USING(clinic_id=app_clinic_id() AND EXISTS(
 SELECT 1 FROM quotes q WHERE q.clinic_id=quote_lines.clinic_id AND q.id=quote_lines.quote_id));
CREATE POLICY leave_access ON leaves USING(clinic_id=app_clinic_id());
GRANT SELECT,INSERT,UPDATE ON appointments,quotes,leaves TO dental_app;
GRANT SELECT,INSERT,UPDATE,DELETE ON quote_lines TO dental_app;

-- Read projection only. The caller's RLS applies independently to each relation.
CREATE VIEW practice_timeline WITH(security_invoker=true) AS
SELECT id,clinic_id,site_id,kind,patient_id,member_id,data,version,created_at,updated_at,created_by,updated_by,deleted_at FROM practice_records
UNION ALL
SELECT id,clinic_id,site_id,'APPOINTMENT',patient_id,member_id,jsonb_build_object(
 'startsAt',to_char(starts_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'minutes',minutes,'chairId',chair_id,
 'reason',reason,'status',status,'recallDays',recall_days,'notes',notes),
 version,created_at,updated_at,created_by,updated_by,deleted_at FROM appointments
UNION ALL
SELECT q.id,q.clinic_id,q.site_id,'QUOTE',q.patient_id,q.member_id,jsonb_strip_nulls(jsonb_build_object(
 'title',q.title,'validUntil',q.valid_until,'status',q.status,'notes',q.notes,'facialAssessmentId',q.facial_assessment_id,
 'lines',(SELECT jsonb_agg(jsonb_strip_nulls(jsonb_build_object('description',l.description,'tooth',l.tooth,'quantity',l.quantity,
 'unitCents',(l.unit_price*100)::integer)) ORDER BY l.position) FROM quote_lines l WHERE l.quote_id=q.id AND l.clinic_id=q.clinic_id))),
 q.version,q.created_at,q.updated_at,q.created_by,q.updated_by,q.deleted_at FROM quotes q
UNION ALL
SELECT id,clinic_id,site_id,'LEAVE',NULL::uuid,member_id,jsonb_build_object('startsOn',starts_on,'endsOn',ends_on,'status',status,'notes',notes),
 version,created_at,updated_at,created_by,updated_by,deleted_at FROM leaves;
GRANT SELECT ON practice_timeline TO dental_app;

CREATE OR REPLACE FUNCTION busy_in_other_branch(professional uuid,start_at timestamptz,end_at timestamptz,excluded uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT FROM public.appointments a WHERE a.clinic_id=public.app_clinic_id() AND NOT public.site_visible(a.site_id)
 AND a.deleted_at IS NULL AND a.member_id=professional AND a.id IS DISTINCT FROM excluded AND a.status NOT IN ('CANCELLED','NO_SHOW')
 AND tstzrange(a.starts_at,a.ends_at,'[)') && tstzrange(start_at,end_at,'[)'))
$$;
CREATE FUNCTION has_leave_appointments(professional uuid,first_day date,last_day date) RETURNS boolean
 LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT FROM public.appointments a JOIN public.sites s ON s.id=a.site_id AND s.clinic_id=a.clinic_id
 WHERE a.clinic_id=public.app_clinic_id() AND a.member_id=professional AND a.deleted_at IS NULL
 AND a.status NOT IN ('NO_SHOW','CANCELLED','COMPLETED') AND (a.starts_at AT TIME ZONE s.timezone)::date BETWEEN first_day AND last_day)
$$;
REVOKE ALL ON FUNCTION has_leave_appointments(uuid,date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION has_leave_appointments(uuid,date,date) TO dental_app;
COMMIT;
