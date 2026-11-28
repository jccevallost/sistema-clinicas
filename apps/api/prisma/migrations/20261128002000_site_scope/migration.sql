-- AlterTable
ALTER TABLE "sites" ADD COLUMN     "timezone" TEXT NOT NULL DEFAULT 'America/Guayaquil';

-- AlterTable
ALTER TABLE "practice_records" ADD COLUMN     "site_id" UUID;

-- AlterTable
ALTER TABLE "engagement_entries" ADD COLUMN     "site_id" UUID;

-- CreateTable
CREATE TABLE "member_sites" (
    "clinic_id" UUID NOT NULL,
    "membership_id" UUID NOT NULL,
    "site_id" UUID NOT NULL,

    CONSTRAINT "member_sites_pkey" PRIMARY KEY ("membership_id","site_id")
);

-- CreateTable
CREATE TABLE "integration_settings" (
    "clinic_id" UUID NOT NULL,
    "encrypted" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "integration_settings_pkey" PRIMARY KEY ("clinic_id")
);

-- CreateIndex
CREATE INDEX "member_sites_clinic_id_site_id_idx" ON "member_sites"("clinic_id", "site_id");

-- CreateIndex
CREATE INDEX "practice_records_clinic_id_site_id_kind_idx" ON "practice_records"("clinic_id", "site_id", "kind");

-- CreateIndex
CREATE INDEX "engagement_entries_clinic_id_site_id_kind_idx" ON "engagement_entries"("clinic_id", "site_id", "kind");

-- AddForeignKey
ALTER TABLE "practice_records" ADD CONSTRAINT "practice_records_clinic_id_site_id_fkey" FOREIGN KEY ("clinic_id", "site_id") REFERENCES "sites"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "engagement_entries" ADD CONSTRAINT "engagement_entries_clinic_id_site_id_fkey" FOREIGN KEY ("clinic_id", "site_id") REFERENCES "sites"("clinic_id", "id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_sites" ADD CONSTRAINT "member_sites_clinic_id_membership_id_fkey" FOREIGN KEY ("clinic_id", "membership_id") REFERENCES "clinic_memberships"("clinic_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "member_sites" ADD CONSTRAINT "member_sites_clinic_id_site_id_fkey" FOREIGN KEY ("clinic_id", "site_id") REFERENCES "sites"("clinic_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "integration_settings" ADD CONSTRAINT "integration_settings_clinic_id_fkey" FOREIGN KEY ("clinic_id") REFERENCES "clinics"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Preserve the access that memberships had to existing branches at the time of migration.
INSERT INTO member_sites(clinic_id,membership_id,site_id)
SELECT m.clinic_id,m.id,s.id FROM clinic_memberships m JOIN sites s ON s.clinic_id=m.clinic_id WHERE s.status='ACTIVE';

-- New staff start at the first branch. An administrator can replace the assignment.
CREATE FUNCTION initialize_member_site() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_TABLE_NAME='clinic_memberships' THEN
    INSERT INTO member_sites SELECT NEW.clinic_id,NEW.id,s.id FROM sites s
      WHERE s.clinic_id=NEW.clinic_id AND s.status='ACTIVE' ORDER BY s.created_at,s.id LIMIT 1 ON CONFLICT DO NOTHING;
  ELSIF NOT EXISTS(SELECT 1 FROM sites s WHERE s.clinic_id=NEW.clinic_id AND s.id<>NEW.id) THEN
    INSERT INTO member_sites SELECT NEW.clinic_id,m.id,NEW.id FROM clinic_memberships m WHERE m.clinic_id=NEW.clinic_id ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER initialize_member_site AFTER INSERT ON clinic_memberships FOR EACH ROW EXECUTE FUNCTION initialize_member_site();
CREATE TRIGGER initialize_site_members AFTER INSERT ON sites FOR EACH ROW EXECUTE FUNCTION initialize_member_site();

UPDATE practice_records r SET site_id=c.site_id FROM chairs c WHERE c.clinic_id=r.clinic_id AND c.id::text=r.data->>'chairId';
UPDATE engagement_entries e SET site_id=c.site_id FROM chairs c WHERE c.clinic_id=e.clinic_id AND c.id::text=e.data->>'chairId';
UPDATE sites s SET timezone=c.timezone FROM clinics c WHERE c.id=s.clinic_id AND EXISTS(SELECT 1 FROM pg_timezone_names z WHERE z.name=c.timezone);
-- Attribute old records without a chair only if there was a single possible branch.
WITH sole AS (SELECT clinic_id,(array_agg(id))[1] AS id FROM sites GROUP BY clinic_id HAVING count(*)=1)
UPDATE practice_records r SET site_id=s.id FROM sole s WHERE r.clinic_id=s.clinic_id AND r.site_id IS NULL AND r.kind IN ('QUOTE','TRACE','RECALL','APPOINTMENT','DENTAL');
WITH sole AS (SELECT clinic_id,(array_agg(id))[1] AS id FROM sites GROUP BY clinic_id HAVING count(*)=1)
UPDATE engagement_entries e SET site_id=s.id FROM sole s WHERE e.clinic_id=s.clinic_id AND e.site_id IS NULL AND e.kind NOT IN ('PORTAL_OTP','INTAKE_IDENTITY','SMILE_USE');

ALTER TABLE member_sites ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON member_sites USING(clinic_id=app_clinic_id()) WITH CHECK(clinic_id=app_clinic_id());
GRANT SELECT,INSERT,DELETE ON member_sites TO dental_app;
ALTER TABLE integration_settings ENABLE ROW LEVEL SECURITY;
CREATE POLICY tenant_isolation ON integration_settings USING(clinic_id=app_clinic_id()) WITH CHECK(clinic_id=app_clinic_id());
GRANT SELECT,INSERT,UPDATE ON integration_settings TO dental_app;

CREATE FUNCTION site_visible(branch uuid) RETURNS boolean LANGUAGE sql STABLE AS $$
 SELECT CASE coalesce(nullif(current_setting('app.site_scope',true),''),'all')
 WHEN 'all' THEN true WHEN 'none' THEN false ELSE branch::text = current_setting('app.site_scope',true) END
$$;
CREATE POLICY site_scope ON chairs AS RESTRICTIVE USING (site_visible(site_id)) WITH CHECK (site_visible(site_id));
CREATE POLICY site_scope ON clinic_operations AS RESTRICTIVE USING (site_visible(site_id) OR kind='CHAT' AND site_id IS NULL)
 WITH CHECK (site_visible(site_id) OR kind='CHAT' AND site_id IS NULL);
CREATE POLICY site_scope ON practice_records AS RESTRICTIVE
 USING (kind NOT IN ('APPOINTMENT','QUOTE','TRACE','RECALL','DENTAL') OR site_visible(site_id))
 WITH CHECK (kind NOT IN ('APPOINTMENT','QUOTE','TRACE','RECALL','DENTAL') OR site_visible(site_id));
CREATE POLICY site_scope ON engagement_entries AS RESTRICTIVE
 USING (kind IN ('PORTAL_OTP','INTAKE_IDENTITY','SMILE_USE') OR site_visible(site_id))
 WITH CHECK (kind IN ('PORTAL_OTP','INTAKE_IDENTITY','SMILE_USE') OR site_visible(site_id));

CREATE FUNCTION stamp_branch() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE chosen text := current_setting('app.site_scope',true);
BEGIN
  IF NEW.data ? 'chairId' AND (NEW.kind='APPOINTMENT' OR NEW.kind='HOURS') THEN
    SELECT c.site_id INTO STRICT NEW.site_id FROM chairs c WHERE c.clinic_id=NEW.clinic_id AND c.id::text=NEW.data->>'chairId';
  ELSIF NEW.site_id IS NULL AND (TG_TABLE_NAME='engagement_entries' OR NEW.kind IN ('QUOTE','TRACE','DENTAL','RECALL')) THEN
    IF chosen IS NOT NULL AND chosen NOT IN ('','none','all') THEN NEW.site_id:=chosen::uuid;
    ELSE SELECT s.id INTO NEW.site_id FROM sites s WHERE s.clinic_id=NEW.clinic_id AND s.status='ACTIVE' ORDER BY s.created_at,s.id LIMIT 1;
    END IF;
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER set_record_branch BEFORE INSERT OR UPDATE ON practice_records FOR EACH ROW EXECUTE FUNCTION stamp_branch();
CREATE TRIGGER set_engagement_branch BEFORE INSERT OR UPDATE ON engagement_entries FOR EACH ROW EXECUTE FUNCTION stamp_branch();

-- Only disclose occupancy to a scheduler whose branch cannot read the other appointment.
CREATE FUNCTION busy_in_other_branch(professional uuid,start_at timestamptz,end_at timestamptz,excluded uuid)
 RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT EXISTS(SELECT 1 FROM public.practice_records r WHERE r.clinic_id=public.app_clinic_id()
 AND r.kind='APPOINTMENT' AND r.deleted_at IS NULL AND r.member_id=professional AND r.id IS DISTINCT FROM excluded
 AND NOT public.site_visible(r.site_id) AND r.data->>'status' NOT IN ('CANCELLED','NO_SHOW')
 AND (r.data->>'startsAt')::timestamptz < end_at
 AND (r.data->>'startsAt')::timestamptz + make_interval(mins=>(r.data->>'minutes')::int)>start_at)
$$;
REVOKE ALL ON FUNCTION busy_in_other_branch(uuid,timestamptz,timestamptz,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION busy_in_other_branch(uuid,timestamptz,timestamptz,uuid) TO dental_app;
UPDATE engagement_entries SET key = key || ':' || site_id::text WHERE kind='HOURS' AND site_id IS NOT NULL AND position(':' in key)=0;
CREATE FUNCTION configured_clinics() RETURNS SETOF uuid LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog,public AS $$
 SELECT i.clinic_id FROM public.integration_settings i JOIN public.clinics c ON c.id=i.clinic_id WHERE c.status='ACTIVE'
$$;
REVOKE ALL ON FUNCTION configured_clinics() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION configured_clinics() TO dental_app;
