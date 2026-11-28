-- El comprobante es un documento externo confirmado; no mueve caja.
ALTER TABLE clinic_operations DROP CONSTRAINT clinic_operations_kind_check;
DO $$
DECLARE financial_check text;
BEGIN
  SELECT conname INTO STRICT financial_check FROM pg_constraint
    WHERE conrelid='clinic_operations'::regclass AND contype='c' AND pg_get_constraintdef(oid) LIKE '%amount_cents%';
  EXECUTE format('ALTER TABLE clinic_operations DROP CONSTRAINT %I', financial_check);
END $$;
ALTER TABLE clinic_operations ADD CONSTRAINT clinic_operations_kind_check CHECK
  (kind IN ('CASH_IN','CASH_OUT','STOCK_IN','STOCK_OUT','LAB','CHAT','INVOICE'));
ALTER TABLE clinic_operations ADD CONSTRAINT clinic_operations_amount_check CHECK
  ((kind IN ('CASH_IN','CASH_OUT','INVOICE') AND amount_cents>0) OR (kind NOT IN ('CASH_IN','CASH_OUT','INVOICE') AND amount_cents=0));
CREATE UNIQUE INDEX clinic_operations_invoice_number ON clinic_operations(clinic_id,reference) WHERE kind='INVOICE';
