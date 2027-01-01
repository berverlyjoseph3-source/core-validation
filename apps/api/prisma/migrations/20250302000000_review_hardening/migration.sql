-- 1. A contact cannot move to another organization while appointments of its current one link to it.
CREATE FUNCTION crm_contact_keeps_appointments() RETURNS trigger AS $$
BEGIN
  IF NEW.organization_id <> OLD.organization_id AND EXISTS (
    SELECT 1 FROM appointments a WHERE a.contact_id = OLD.id AND a.organization_id <> NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'contact has linked appointments in its organization' USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER crm_contacts_keep_appointments BEFORE UPDATE OF organization_id ON crm_contacts
  FOR EACH ROW EXECUTE FUNCTION crm_contact_keeps_appointments();

-- 2. What a day of the current subscription is worth (US cents), so that changes of period or plan stay exact.
ALTER TABLE organization_subscriptions ADD COLUMN daily_value DOUBLE PRECISION;
UPDATE organization_subscriptions SET daily_value =
  (CASE plan WHEN 'STARTER' THEN 3900 WHEN 'PROFESSIONAL' THEN 12900 ELSE 59900 END) / 30.4375;
UPDATE organization_subscriptions SET daily_value =
  (CASE plan WHEN 'STARTER' THEN 37440 WHEN 'PROFESSIONAL' THEN 123840 ELSE 575040 END) / 365.25
  WHERE billing_interval = 'YEAR';
ALTER TABLE organization_subscriptions ALTER COLUMN daily_value SET NOT NULL;

-- 3. A checkout that never reached the provider is marked as such.
ALTER TABLE billing_payments DROP CONSTRAINT billing_payments_status_check;
ALTER TABLE billing_payments ADD CONSTRAINT billing_payments_status_check
  CHECK (status IN ('PENDING','PAID','REVIEW','FAILED'));

-- 4. Payment history survives the deletion of a workspace or account, without blocking the deletion.
CREATE TABLE billing_payment_archive (
  id              UUID PRIMARY KEY,
  organization_id UUID NOT NULL,
  record          JSONB NOT NULL,
  archived_at     TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE FUNCTION archive_billing_payment() RETURNS trigger AS $$
BEGIN
  INSERT INTO billing_payment_archive (id, organization_id, record)
  VALUES (OLD.id, OLD.organization_id, to_jsonb(OLD)) ON CONFLICT (id) DO NOTHING;
  RETURN OLD;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER billing_payments_archive BEFORE DELETE ON billing_payments
  FOR EACH ROW EXECUTE FUNCTION archive_billing_payment();
