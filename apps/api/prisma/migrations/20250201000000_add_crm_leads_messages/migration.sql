-- enterprise-ai-agent-platform/apps/api/prisma/migrations/20250201000000_add_crm_leads_messages/migration.sql
-- Adds CRM (companies/contacts/deals/activity), Leads, and Messages (unified inbox) tables.

-- ============================================
-- ENUMS
-- ============================================

CREATE TYPE "ContactStatus" AS ENUM ('ACTIVE', 'LEAD', 'CUSTOMER', 'CHURNED');
CREATE TYPE "CompanySize" AS ENUM ('STARTUP', 'SMALL', 'MEDIUM', 'ENTERPRISE');
CREATE TYPE "DealStage" AS ENUM ('LEAD', 'QUALIFIED', 'PROPOSAL', 'NEGOTIATION', 'WON', 'LOST');
CREATE TYPE "CrmActivityType" AS ENUM ('NOTE', 'CALL', 'EMAIL', 'MEETING', 'STAGE_CHANGE', 'TASK');
CREATE TYPE "LeadStatus" AS ENUM ('NEW', 'CONTACTED', 'QUALIFIED', 'UNQUALIFIED', 'CONVERTED');
CREATE TYPE "LeadSource" AS ENUM ('WEBSITE', 'REFERRAL', 'COLD_OUTREACH', 'SOCIAL', 'EVENT', 'AGENT_GENERATED');
CREATE TYPE "MessageChannel" AS ENUM ('WHATSAPP', 'EMAIL', 'CHAT');
CREATE TYPE "MessageSender" AS ENUM ('CONTACT', 'USER', 'AI_SUGGESTION');

-- ============================================
-- CRM: COMPANIES
-- ============================================

CREATE TABLE "crm_companies" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" VARCHAR(255) NOT NULL,
  "domain" VARCHAR(255),
  "industry" VARCHAR(120),
  "size" "CompanySize",
  "location" VARCHAR(255),
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_crm_companies_user_id" ON "crm_companies"("user_id");

-- ============================================
-- CRM: CONTACTS
-- ============================================

CREATE TABLE "crm_contacts" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "company_id" UUID REFERENCES "crm_companies"("id") ON DELETE SET NULL,
  "name" VARCHAR(255) NOT NULL,
  "email" VARCHAR(255) NOT NULL,
  "phone" VARCHAR(50),
  "title" VARCHAR(150),
  "status" "ContactStatus" NOT NULL DEFAULT 'LEAD',
  "tags" TEXT[] NOT NULL DEFAULT '{}',
  "avatar_color" VARCHAR(20) NOT NULL DEFAULT '#7C3AED',
  "last_activity_at" TIMESTAMP(6),
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_crm_contacts_user_id" ON "crm_contacts"("user_id");
CREATE INDEX "idx_crm_contacts_company_id" ON "crm_contacts"("company_id");
CREATE INDEX "idx_crm_contacts_user_email" ON "crm_contacts"("user_id", "email");

-- ============================================
-- CRM: DEALS
-- ============================================

CREATE TABLE "crm_deals" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "contact_id" UUID NOT NULL REFERENCES "crm_contacts"("id") ON DELETE CASCADE,
  "company_id" UUID REFERENCES "crm_companies"("id") ON DELETE SET NULL,
  "title" VARCHAR(255) NOT NULL,
  "stage" "DealStage" NOT NULL DEFAULT 'LEAD',
  "value_cents" INTEGER NOT NULL DEFAULT 0,
  "currency" VARCHAR(10) NOT NULL DEFAULT 'USD',
  "probability" INTEGER NOT NULL DEFAULT 0,
  "expected_close_date" TIMESTAMP(6),
  "owner_name" VARCHAR(150),
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_crm_deals_user_id" ON "crm_deals"("user_id");
CREATE INDEX "idx_crm_deals_contact_id" ON "crm_deals"("contact_id");
CREATE INDEX "idx_crm_deals_user_stage" ON "crm_deals"("user_id", "stage");

-- ============================================
-- CRM: ACTIVITIES
-- ============================================

CREATE TABLE "crm_activities" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "contact_id" UUID NOT NULL REFERENCES "crm_contacts"("id") ON DELETE CASCADE,
  "type" "CrmActivityType" NOT NULL DEFAULT 'NOTE',
  "content" TEXT NOT NULL,
  "author_name" VARCHAR(150) NOT NULL DEFAULT 'You',
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_crm_activities_user_id" ON "crm_activities"("user_id");
CREATE INDEX "idx_crm_activities_contact_created" ON "crm_activities"("contact_id", "created_at" DESC);

-- ============================================
-- LEADS
-- ============================================

CREATE TABLE "leads" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" VARCHAR(255) NOT NULL,
  "email" VARCHAR(255) NOT NULL,
  "company" VARCHAR(255),
  "source" "LeadSource" NOT NULL DEFAULT 'WEBSITE',
  "status" "LeadStatus" NOT NULL DEFAULT 'NEW',
  "score" INTEGER NOT NULL DEFAULT 0,
  "conversion_probability" INTEGER NOT NULL DEFAULT 0,
  "assigned_agent" "AgentType",
  "estimated_value_cents" INTEGER,
  "last_activity_at" TIMESTAMP(6),
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_leads_user_id" ON "leads"("user_id");
CREATE INDEX "idx_leads_user_status" ON "leads"("user_id", "status");
CREATE INDEX "idx_leads_user_score" ON "leads"("user_id", "score" DESC);

-- ============================================
-- MESSAGES: UNIFIED INBOX
-- ============================================

CREATE TABLE "conversations" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "contact_name" VARCHAR(255) NOT NULL,
  "contact_email" VARCHAR(255),
  "channel" "MessageChannel" NOT NULL DEFAULT 'EMAIL',
  "avatar_color" VARCHAR(20) NOT NULL DEFAULT '#3B82F6',
  "unread_count" INTEGER NOT NULL DEFAULT 0,
  "last_message_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_conversations_user_id" ON "conversations"("user_id");
CREATE INDEX "idx_conversations_user_last_msg" ON "conversations"("user_id", "last_message_at" DESC);

CREATE TABLE "conversation_messages" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "conversation_id" UUID NOT NULL REFERENCES "conversations"("id") ON DELETE CASCADE,
  "sender" "MessageSender" NOT NULL DEFAULT 'CONTACT',
  "content" TEXT NOT NULL,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_conversation_messages_conv_created" ON "conversation_messages"("conversation_id", "created_at");
