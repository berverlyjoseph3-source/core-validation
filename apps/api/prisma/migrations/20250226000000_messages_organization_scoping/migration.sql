-- Conversations and messages belong to an organization. `user_id` stays and now means "created by".

-- 1. Anyone with conversations but no personal workspace gets one.
INSERT INTO organizations (name, slug, owner_id, personal_owner_id)
SELECT COALESCE(NULLIF(u.name, ''), split_part(u.email, '@', 1)) || '''s Workspace',
       'ws-' || replace(u.id::text, '-', ''), u.id, u.id
  FROM users u
 WHERE u.id IN (SELECT user_id FROM conversations)
   AND NOT EXISTS (SELECT 1 FROM organizations o WHERE o.personal_owner_id = u.id);

INSERT INTO memberships (organization_id, user_id, role, status, joined_at)
SELECT o.id, o.owner_id, 'OWNER', 'ACTIVE', NOW()
  FROM organizations o
 WHERE o.personal_owner_id IS NOT NULL
   AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.organization_id = o.id AND m.user_id = o.owner_id);

-- 2. A conversation goes to its creator's workspace; a message always follows its conversation.
ALTER TABLE conversations         ADD COLUMN organization_id UUID;
ALTER TABLE conversation_messages ADD COLUMN organization_id UUID;

UPDATE conversations c SET organization_id = o.id FROM organizations o WHERE o.personal_owner_id = c.user_id;
UPDATE conversation_messages m SET organization_id = c.organization_id FROM conversations c WHERE c.id = m.conversation_id;

ALTER TABLE conversations         ALTER COLUMN organization_id SET NOT NULL;
ALTER TABLE conversation_messages ALTER COLUMN organization_id SET NOT NULL;

ALTER TABLE conversations ADD CONSTRAINT conversations_organization_id_fkey
  FOREIGN KEY (organization_id) REFERENCES organizations(id) ON DELETE CASCADE;
CREATE UNIQUE INDEX conversations_id_organization_id_key ON conversations(id, organization_id);
CREATE INDEX idx_conversations_org_last_msg ON conversations(organization_id, last_message_at DESC);

-- 3. The database itself refuses a message filed under a different organization than its conversation.
ALTER TABLE conversation_messages DROP CONSTRAINT conversation_messages_conversation_id_fkey;
ALTER TABLE conversation_messages ADD CONSTRAINT conversation_messages_conversation_id_organization_id_fkey
  FOREIGN KEY (conversation_id, organization_id) REFERENCES conversations(id, organization_id)
  ON DELETE CASCADE ON UPDATE CASCADE;
