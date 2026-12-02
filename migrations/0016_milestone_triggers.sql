ALTER TABLE agreement_milestones ADD COLUMN trigger_kind TEXT NOT NULL DEFAULT 'manual' CHECK(trigger_kind IN ('acceptance','delivery','manual'));
UPDATE agreement_milestones SET trigger_kind=CASE required_to_start WHEN 1 THEN 'acceptance' ELSE 'manual' END;
CREATE TRIGGER invoice_payment_after_credit BEFORE INSERT ON invoice_payments WHEN
 NEW.amount_minor+(SELECT COALESCE(SUM(amount_minor),0) FROM invoice_payments WHERE invoice_id=NEW.invoice_id)>(SELECT total_minor+COALESCE((SELECT SUM(amount_minor) FROM invoice_adjustments WHERE invoice_id=NEW.invoice_id),0) FROM invoices WHERE id=NEW.invoice_id)
BEGIN SELECT RAISE(ABORT,'payment_exceeds_balance_after_credit'); END;
