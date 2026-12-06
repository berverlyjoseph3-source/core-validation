-- enterprise-ai-agent-platform/apps/api/prisma/migrations/20250225000000_add_marketplace_and_documents/migration.sql

CREATE TABLE "agent_configs" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" VARCHAR(255) NOT NULL,
  "description" TEXT,
  "agent_type" "AgentType" NOT NULL,
  "category" VARCHAR(100),
  "system_prompt" TEXT,
  "config" JSONB NOT NULL DEFAULT '{}',
  "price_cents" INTEGER NOT NULL DEFAULT 0,
  "is_public" BOOLEAN NOT NULL DEFAULT false,
  "is_template" BOOLEAN NOT NULL DEFAULT false,
  "install_count" INTEGER NOT NULL DEFAULT 0,
  "source_template_id" UUID REFERENCES "agent_configs"("id") ON DELETE SET NULL,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_agent_configs_user_id" ON "agent_configs"("user_id");
CREATE INDEX "idx_agent_configs_public_template" ON "agent_configs"("is_public", "is_template");
CREATE INDEX "idx_agent_configs_category" ON "agent_configs"("category");

CREATE TABLE "documents" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "file_name" VARCHAR(500) NOT NULL,
  "mime_type" VARCHAR(150) NOT NULL,
  "size_bytes" INTEGER NOT NULL,
  "s3_key" VARCHAR(1000) NOT NULL UNIQUE,
  "s3_bucket" VARCHAR(255) NOT NULL,
  "folder" VARCHAR(255) NOT NULL DEFAULT 'General',
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_documents_user_id" ON "documents"("user_id");
CREATE INDEX "idx_documents_user_folder" ON "documents"("user_id", "folder");
