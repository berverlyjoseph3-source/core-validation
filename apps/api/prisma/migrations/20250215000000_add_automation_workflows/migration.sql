-- enterprise-ai-agent-platform/apps/api/prisma/migrations/20250215000000_add_automation_workflows/migration.sql

CREATE TYPE "WorkflowTriggerType" AS ENUM ('LEAD_CREATED', 'DEAL_STAGE_CHANGED', 'CONTACT_TAG_ADDED', 'SCHEDULE', 'MANUAL');
CREATE TYPE "WorkflowStatus" AS ENUM ('ACTIVE', 'PAUSED', 'DRAFT');
CREATE TYPE "WorkflowActionType" AS ENUM ('SEND_EMAIL', 'SEND_WHATSAPP', 'CREATE_TASK', 'ADD_TAG', 'MOVE_DEAL_STAGE', 'WAIT', 'NOTIFY_AGENT');
CREATE TYPE "WorkflowRunStatus" AS ENUM ('SUCCESS', 'FAILED', 'RUNNING');

CREATE TABLE "workflows" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "name" VARCHAR(255) NOT NULL,
  "description" TEXT,
  "trigger_type" "WorkflowTriggerType" NOT NULL,
  "status" "WorkflowStatus" NOT NULL DEFAULT 'DRAFT',
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_workflows_user_id" ON "workflows"("user_id");
CREATE INDEX "idx_workflows_user_status" ON "workflows"("user_id", "status");

CREATE TABLE "workflow_steps" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "workflow_id" UUID NOT NULL REFERENCES "workflows"("id") ON DELETE CASCADE,
  "order" INTEGER NOT NULL,
  "action_type" "WorkflowActionType" NOT NULL,
  "config" JSONB NOT NULL DEFAULT '{}',
  "delay_minutes" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);
CREATE INDEX "idx_workflow_steps_workflow_order" ON "workflow_steps"("workflow_id", "order");

CREATE TABLE "workflow_runs" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "workflow_id" UUID NOT NULL REFERENCES "workflows"("id") ON DELETE CASCADE,
  "status" "WorkflowRunStatus" NOT NULL DEFAULT 'RUNNING',
  "message" TEXT,
  "started_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "completed_at" TIMESTAMP(6)
);
CREATE INDEX "idx_workflow_runs_user_id" ON "workflow_runs"("user_id");
CREATE INDEX "idx_workflow_runs_workflow_started" ON "workflow_runs"("workflow_id", "started_at" DESC);
