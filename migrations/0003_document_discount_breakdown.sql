-- 0003_document_discount_breakdown.sql
-- Persist invoice-level discount inputs and charge breakdown so documents can be
-- recalculated and rendered identically after reopening.

ALTER TABLE invoices
  ADD COLUMN invoice_discount_type TEXT CHECK (invoice_discount_type IN ('percent', 'fixed')),
  ADD COLUMN invoice_discount_value NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN invoice_discount_amount NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN charges_base_total NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN charges_tax_total NUMERIC(18,4) NOT NULL DEFAULT 0;

ALTER TABLE quotations
  ADD COLUMN invoice_discount_type TEXT CHECK (invoice_discount_type IN ('percent', 'fixed')),
  ADD COLUMN invoice_discount_value NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN invoice_discount_amount NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN charges_base_total NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN charges_tax_total NUMERIC(18,4) NOT NULL DEFAULT 0;

ALTER TABLE purchase_bills
  ADD COLUMN invoice_discount_type TEXT CHECK (invoice_discount_type IN ('percent', 'fixed')),
  ADD COLUMN invoice_discount_value NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN invoice_discount_amount NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN charges_base_total NUMERIC(18,4) NOT NULL DEFAULT 0,
  ADD COLUMN charges_tax_total NUMERIC(18,4) NOT NULL DEFAULT 0;
