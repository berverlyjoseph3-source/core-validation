-- enterprise-ai-agent-platform/apps/api/prisma/migrations/20250220000000_add_team_organizations/migration.sql

CREATE TYPE "MembershipRole" AS ENUM ('OWNER', 'ADMIN', 'MEMBER');
CREATE TYPE "MembershipStatus" AS ENUM ('INVITED', 'ACTIVE', 'REMOVED');

CREATE TABLE "organizations" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "name" VARCHAR(255) NOT NULL,
  "slug" VARCHAR(255) NOT NULL UNIQUE,
  "owner_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_organizations_owner_id" ON "organizations"("owner_id");

CREATE TABLE "memberships" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "organization_id" UUID NOT NULL REFERENCES "organizations"("id") ON DELETE CASCADE,
  "user_id" UUID REFERENCES "users"("id") ON DELETE SET NULL,
  "invited_email" VARCHAR(255),
  "role" "MembershipRole" NOT NULL DEFAULT 'MEMBER',
  "status" "MembershipStatus" NOT NULL DEFAULT 'INVITED',
  "invited_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "joined_at" TIMESTAMP(6),
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_memberships_organization_id" ON "memberships"("organization_id");
CREATE INDEX "idx_memberships_user_id" ON "memberships"("user_id");
CREATE UNIQUE INDEX "idx_memberships_org_invited_email" ON "memberships"("organization_id", "invited_email");
