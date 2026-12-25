-- CRM and Leads belong to an organization, not to a single user.
-- `user_id` stays and now means "created by"; ACCESS is decided by `organization_id`.

-- 1. Anyone who already has CRM or lead data but no personal workspace gets one,
--    so that every existing row has an organization to move into.
INSERT INTO organizations (name, slug, owner_id, personal_owner_id)
SELECT COALESCE(NULLIF(u.name, ''), split_part(u.email, '@', 1)) || '''s Workspace',
       'ws-' || replace(u.id::text, '-', ''),
       u.id,
       u.id
  FROM users u
 WHERE u.id IN (SELECT user_id FROM crm_companies
                UNION SELECT user_id FROM crm_contacts
                UNION SELECT user_id FROM crm_deals
                UNION SELECT user_id FROM crm_activities
                UNION SELECT user_id FROM leads)
   AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.personal_owner_id = u.id);

INSERT INTO memberships (organization_id, user_id, role, status, joined_at)
SELECT o.id, o.owner_id, 'OWNER', 'ACTIVE', NOW()
  FROM organizations o
 WHERE o.personal_owner_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = o.id AND m.user_id = o.owner_id);

-- 2. Add organization_id to the five tables: backfill from the creator's personal workspace,
--    then make it required.
ALTER TABLE crm_companies  ADD COLUMN organization_id UUID;
ALTER TABLE crm_contacts   ADD COLUMN organization_id UUID;
ALTER TABLE crm_deals      ADD COLUMN organization_id UUID;
ALTER TABLE crm_activities ADD COLUMN organization_id UUID;
ALTER TABLE leads          ADD COLUMN organization_id UUID;

UPDATE crm_companies  t SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = t.user_id;
UPDATE crm_contacts   t SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = t.user_id;
UPDATE crm_deals      t SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = t.user_id;
UPDATE crm_activities t SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = t.user_id;
UPDATE leads          t SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = t.user_id;

ALTER TABLE crm_companies  ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE crm_contacts   ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE crm_deals      ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE crm_activities ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE leads          ALTER COLUMN organization_id SET NOT NULL;

ALTER TABLE crm_companies  ADD CONSTRAINT crm_companies_organization_id_fkey  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE crm_contacts   ADD CONSTRAINT crm_contacts_organization_id_fkey   FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE crm_deals      ADD CONSTRAINT crm_deals_organization_id_fkey      FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE crm_activities ADD CONSTRAINT crm_activities_organization_id_fkey FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
ALTER TABLE leads          ADD CONSTRAINT leads_organization_id_fkey          FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;

CREATE INDEX idx_crm_companies_organization_id  ON crm_companies(organization_id);
CREATE INDEX idx_crm_contacts_organization_id   ON crm_contacts(organization_id);
CREATE INDEX idx_crm_deals_organization_id      ON crm_deals(organization_id);
CREATE INDEX idx_crm_deals_org_stage            ON crm_deals(organization_id, stage);
CREATE INDEX idx_crm_activities_organization_id ON crm_activities(organization_id);
CREATE INDEX idx_leads_organization_id          ON leads(organization_id);
CREATE INDEX idx_leads_org_status               ON leads(organization_id, status);
CREATE INDEX idx_leads_org_score                ON leads(organization_id, score DESC);

-- 3. Safety net in the database itself: a contact, deal or activity can never point at a
--    company or contact that belongs to a different organization, whatever the application code does.
CREATE OR REPLACE FUNCTION crm_enforce_same_organization() RETURNS trigger AS $$
BEGIN
  IF TG_TABLE_NAME = 'crm_contacts' THEN
    IF NEW.company_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM crm_companies c WHERE c.id = NEW.company_id AND c.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'crm_contacts.company_id refers to a company of another organization' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'crm_deals' THEN
    IF NOT EXISTS (SELECT 1 FROM crm_contacts c WHERE c.id = NEW.contact_id AND c.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'crm_deals.contact_id refers to a contact of another organization' USING ERRCODE = '23514';
    END IF;
    IF NEW.company_id IS NOT NULL AND NOT EXISTS (
         SELECT 1 FROM crm_companies c WHERE c.id = NEW.company_id AND c.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'crm_deals.company_id refers to a company of another organization' USING ERRCODE = '23514';
    END IF;
  ELSIF TG_TABLE_NAME = 'crm_activities' THEN
    IF NOT EXISTS (SELECT 1 FROM crm_contacts c WHERE c.id = NEW.contact_id AND c.organization_id = NEW.organization_id) THEN
      RAISE EXCEPTION 'crm_activities.contact_id refers to a contact of another organization' USING ERRCODE = '23514';
    END IF;
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER crm_contacts_same_organization   BEFORE INSERT OR UPDATE OF company_id, organization_id ON crm_contacts
  FOR EACH ROW EXECUTE FUNCTION crm_enforce_same_organization();
CREATE TRIGGER crm_deals_same_organization      BEFORE INSERT OR UPDATE OF contact_id, company_id, organization_id ON crm_deals
  FOR EACH ROW EXECUTE FUNCTION crm_enforce_same_organization();
CREATE TRIGGER crm_activities_same_organization BEFORE INSERT OR UPDATE OF contact_id, organization_id ON crm_activities
  FOR EACH ROW EXECUTE FUNCTION crm_enforce_same_organization();
