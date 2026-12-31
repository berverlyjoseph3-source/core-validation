-- Billing is per organization. Payments are an append-and-confirm record; the subscription
-- row says what an organization has paid for and until when.
CREATE TABLE billing_payments (
  id                      UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id         UUID NOT NULL REFERENCES organizations(id) ON DELETE CASCADE,
  created_by              UUID NOT NULL,
  provider                VARCHAR(20) NOT NULL CHECK (provider IN ('FLUTTERWAVE','STRIPE')),
  reference               VARCHAR(64) NOT NULL,
  provider_checkout_id    VARCHAR(255),
  provider_transaction_id VARCHAR(255),
  plan                    VARCHAR(20) NOT NULL CHECK (plan IN ('STARTER','PROFESSIONAL','ENTERPRISE')),
  billing_interval        VARCHAR(10) NOT NULL CHECK (billing_interval IN ('MONTH','YEAR')),
  amount                  INTEGER NOT NULL CHECK (amount > 0),  -- smallest unit: US cents, or whole shillings
  currency                VARCHAR(3) NOT NULL CHECK (currency IN ('USD','UGX')),
  status                  VARCHAR(10) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','PAID','REVIEW')),
  paid_at                 TIMESTAMP(6),
  created_at              TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX billing_payments_reference_key ON billing_payments(reference);
-- One transaction at a provider can pay for one thing only.
CREATE UNIQUE INDEX billing_payments_provider_provider_transaction_id_key ON billing_payments(provider, provider_transaction_id);
CREATE INDEX idx_billing_payments_org_created ON billing_payments(organization_id, created_at DESC);

CREATE TABLE organization_subscriptions (
  organization_id  UUID PRIMARY KEY REFERENCES organizations(id) ON DELETE CASCADE,
  plan             VARCHAR(20) NOT NULL CHECK (plan IN ('STARTER','PROFESSIONAL','ENTERPRISE')),
  billing_interval VARCHAR(10) NOT NULL CHECK (billing_interval IN ('MONTH','YEAR')),
  period_end       TIMESTAMP(6) NOT NULL,
  updated_at       TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
