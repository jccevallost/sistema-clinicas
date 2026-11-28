ALTER TABLE practice_records DROP CONSTRAINT practice_records_kind_check;
ALTER TABLE practice_records ADD CONSTRAINT practice_records_kind_check
CHECK (kind IN ('APPOINTMENT','DENTAL','ENDO','REFERRAL','QUOTE','RECALL','TRACE','STAFF','LEAVE','PAYROLL','NOTE'));
