-- Appointments belong to an organization. `user_id` stays and now means "created by".

INSERT INTO organizations (name, slug, owner_id, personal_owner_id)
SELECT COALESCE(NULLIF(u.name, ''), split_part(u.email, '@', 1)) || '''s Workspace',
       'ws-' || replace(u.id::text, '-', ''), u.id, u.id
  FROM users u
 WHERE u.id IN (SELECT user_id FROM appointments)
   AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.personal_owner_id = u.id);

INSERT INTO memberships (organization_id, user_id, role, status, joined_at)
SELECT o.id, o.owner_id, 'OWNER', 'ACTIVE', NOW()
  FROM organizations o
 WHERE o.personal_owner_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = o.id AND m.user_id = o.owner_id);

ALTER TABLE appointments ADD COLUMN organization_id UUID;
UPDATE appointments a SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = a.user_id;
ALTER TABLE appointments ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE appointments ADD CONSTRAINT appointments_organization_id_fkey
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
CREATE INDEX idx_appointments_org_start ON appointments(organization_id, start_time);

-- A link to another organization's contact is removed; the row as it was is kept for review.
INSERT INTO crm_migration_quarantine (source_table, source_id, reason, row_data)
SELECT 'appointments', a.id, 'appointment referenced a contact of another organization (detached)', to_jsonb(a)
  FROM appointments a JOIN crm_contacts c ON c.id = a.contact_id
 WHERE a.organization_id <> c.organization_id;
UPDATE appointments a SET contact_id = NULL FROM crm_contacts c
 WHERE c.id = a.contact_id AND a.organization_id <> c.organization_id;

-- An appointment must end after it starts. Bad rows get one hour, with the original kept.
INSERT INTO crm_migration_quarantine (source_table, source_id, reason, row_data)
SELECT 'appointments', id, 'appointment did not end after it started (set to one hour)', to_jsonb(appointments)
  FROM appointments WHERE end_time <= start_time;
UPDATE appointments SET end_time = start_time + INTERVAL '1 hour' WHERE end_time <= start_time;
ALTER TABLE appointments ADD CONSTRAINT appointments_ends_after_start CHECK (end_time > start_time);

CREATE FUNCTION appointments_contact_same_organization() RETURNS trigger AS $$
BEGIN
  IF NEW.contact_id IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM crm_contacts c WHERE c.id = NEW.contact_id AND c.organization_id = NEW.organization_id
  ) THEN
    RAISE EXCEPTION 'appointment contact belongs to another organization' USING ERRCODE = 'foreign_key_violation';
  END IF;
  RETURN NEW;
END $$ LANGUAGE plpgsql;
CREATE TRIGGER appointments_contact_organization BEFORE INSERT OR UPDATE OF contact_id, organization_id
  ON appointments FOR EACH ROW EXECUTE FUNCTION appointments_contact_same_organization();
