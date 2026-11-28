-- Keep the same referential actions as the existing domain and Prisma model.
ALTER TABLE practice_records DROP CONSTRAINT practice_records_clinic_id_fkey;
ALTER TABLE practice_records DROP CONSTRAINT practice_records_clinic_id_patient_id_fkey;
ALTER TABLE practice_records DROP CONSTRAINT practice_records_clinic_id_member_id_fkey;
ALTER TABLE practice_records ADD CONSTRAINT practice_records_clinic_id_fkey FOREIGN KEY(clinic_id) REFERENCES clinics(id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE practice_records ADD CONSTRAINT practice_records_clinic_id_patient_id_fkey FOREIGN KEY(clinic_id,patient_id) REFERENCES patients(clinic_id,id) ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE practice_records ADD CONSTRAINT practice_records_clinic_id_member_id_fkey FOREIGN KEY(clinic_id,member_id) REFERENCES clinic_memberships(clinic_id,id) ON DELETE RESTRICT ON UPDATE CASCADE;
