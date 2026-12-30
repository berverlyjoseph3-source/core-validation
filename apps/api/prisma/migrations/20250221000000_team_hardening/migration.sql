-- Team hardening: database-level guarantees for organizations and memberships.

-- A user can now decline an invitation.
-- (New enum values cannot be used in the same transaction that adds them, so nothing below uses it.)
ALTER TYPE "MembershipStatus" ADD VALUE IF NOT EXISTS 'DECLINED';

-- One personal workspace per user. The column is NULL for any other organization,
-- and a UNIQUE index allows many NULLs, so teams can still own several organizations later.
ALTER TABLE organizations ADD COLUMN IF NOT EXISTS personal_owner_id UUID;
UPDATE organizations o
   SET personal_owner_id = o.owner_id
 WHERE o.personal_owner_id IS NULL
   AND o.id = (SELECT o2.id FROM organizations o2 WHERE o2.owner_id = o.owner_id ORDER BY o2.created_at, o2.id LIMIT 1);
CREATE UNIQUE INDEX IF NOT EXISTS organizations_personal_owner_id_key ON organizations(personal_owner_id);

-- Invitation bookkeeping.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS invited_by UUID;
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS expires_at TIMESTAMP(6);

-- A person has at most one membership row per organization. Earlier behaviour could create a
-- second row (for example when an owner invited themselves); keep the oldest row of each pair.
DELETE FROM memberships m
 USING memberships d
 WHERE m.user_id IS NOT NULL
   AND m.organization_id = d.organization_id
   AND m.user_id = d.user_id
   AND (m.created_at > d.created_at OR (m.created_at = d.created_at AND m.id > d.id));
CREATE UNIQUE INDEX IF NOT EXISTS memberships_organization_id_user_id_key ON memberships(organization_id, user_id);

-- An active member always refers to a real account.
ALTER TABLE memberships DROP CONSTRAINT IF EXISTS memberships_active_requires_user;
ALTER TABLE memberships ADD CONSTRAINT memberships_active_requires_user CHECK (status <> 'ACTIVE' OR user_id IS NOT NULL);

-- One-time invitation tokens. Only the hash is stored; the raw token is emailed to the invitee.
-- Accepting an invitation needs the token as well as a verified account with the invited email.
ALTER TABLE memberships ADD COLUMN IF NOT EXISTS invite_token_hash VARCHAR(64);
CREATE INDEX IF NOT EXISTS idx_memberships_invite_token_hash ON memberships(invite_token_hash);
