-- Brings the early tables in line with schema.prisma.
-- 1) creates the enum types that no earlier migration created
-- 2) converts the VARCHAR columns the schema declares as enums
-- 3) adds the few columns and the table the schema expects but the database lacked

CREATE TYPE "UserRole" AS ENUM ('USER', 'ADMIN', 'SUPPORT');
CREATE TYPE "OAuthProvider" AS ENUM ('GOOGLE_GMAIL', 'GOOGLE_DRIVE', 'GOOGLE_CALENDAR', 'GOOGLE_TASKS', 'LINKEDIN', 'FACEBOOK', 'INSTAGRAM', 'X_TWITTER', 'MICROSOFT_GRAPH', 'ASANA', 'MONDAY_COM', 'SLACK', 'GITHUB');
CREATE TYPE "SyncStatus" AS ENUM ('PENDING', 'SYNCING', 'SUCCESS', 'ERROR', 'DISCONNECTED');
CREATE TYPE "AgentType" AS ENUM ('ORCHESTRATOR', 'EMAIL', 'DRIVE', 'CONTENT', 'SOCIAL', 'CALENDAR', 'WEB', 'TASK');
CREATE TYPE "ExecutionStatus" AS ENUM ('PENDING', 'RUNNING', 'SUCCESS', 'ERROR', 'CANCELLED', 'RETRYING', 'TIMEOUT');
CREATE TYPE "MemoryType" AS ENUM ('SHORT_TERM', 'LONG_TERM', 'EPISODIC', 'SEMANTIC', 'PROCEDURAL');
CREATE TYPE "SocialPlatform" AS ENUM ('LINKEDIN', 'INSTAGRAM', 'FACEBOOK', 'X_TWITTER', 'THREADS', 'TIKTOK', 'YOUTUBE', 'PINTEREST');
CREATE TYPE "PostStatus" AS ENUM ('SCHEDULED', 'PROCESSING', 'PUBLISHED', 'FAILED', 'CANCELLED', 'RETRYING');
CREATE TYPE "ContentType" AS ENUM ('TEXT', 'IMAGE', 'VIDEO', 'AUDIO', 'CODE', 'TRANSLATION', 'SUMMARIZATION', 'ANALYSIS');
CREATE TYPE "GenerationStatus" AS ENUM ('PENDING', 'PROCESSING', 'COMPLETED', 'FAILED', 'CANCELLED');
CREATE TYPE "EmailStatus" AS ENUM ('PENDING', 'SENT', 'FAILED', 'BOUNCED', 'OPENED', 'CLICKED');

ALTER TABLE users ALTER COLUMN role DROP DEFAULT;
ALTER TABLE users ALTER COLUMN role TYPE "UserRole" USING role::text::"UserRole";
ALTER TABLE users ALTER COLUMN role SET DEFAULT 'USER'::"UserRole";
ALTER TABLE oauth_connections ALTER COLUMN provider DROP DEFAULT;
ALTER TABLE oauth_connections ALTER COLUMN provider TYPE "OAuthProvider" USING provider::text::"OAuthProvider";
ALTER TABLE oauth_connections ALTER COLUMN sync_status DROP DEFAULT;
ALTER TABLE oauth_connections ALTER COLUMN sync_status TYPE "SyncStatus" USING sync_status::text::"SyncStatus";
ALTER TABLE oauth_connections ALTER COLUMN sync_status SET DEFAULT 'PENDING'::"SyncStatus";
ALTER TABLE agent_executions ALTER COLUMN agent_type DROP DEFAULT;
ALTER TABLE agent_executions ALTER COLUMN agent_type TYPE "AgentType" USING agent_type::text::"AgentType";
ALTER TABLE agent_executions ALTER COLUMN status DROP DEFAULT;
ALTER TABLE agent_executions ALTER COLUMN status TYPE "ExecutionStatus" USING status::text::"ExecutionStatus";
ALTER TABLE agent_executions ALTER COLUMN status SET DEFAULT 'PENDING'::"ExecutionStatus";
ALTER TABLE agent_memory ALTER COLUMN agent_type DROP DEFAULT;
ALTER TABLE agent_memory ALTER COLUMN agent_type TYPE "AgentType" USING agent_type::text::"AgentType";
ALTER TABLE agent_memory ALTER COLUMN memory_type DROP DEFAULT;
ALTER TABLE agent_memory ALTER COLUMN memory_type TYPE "MemoryType" USING memory_type::text::"MemoryType";
ALTER TABLE agent_memory ALTER COLUMN memory_type SET DEFAULT 'SHORT_TERM'::"MemoryType";
ALTER TABLE scheduled_posts ALTER COLUMN platform DROP DEFAULT;
ALTER TABLE scheduled_posts ALTER COLUMN platform TYPE "SocialPlatform" USING platform::text::"SocialPlatform";
ALTER TABLE scheduled_posts ALTER COLUMN status DROP DEFAULT;
ALTER TABLE scheduled_posts ALTER COLUMN status TYPE "PostStatus" USING status::text::"PostStatus";
ALTER TABLE scheduled_posts ALTER COLUMN status SET DEFAULT 'SCHEDULED'::"PostStatus";
ALTER TABLE content_generations ALTER COLUMN type DROP DEFAULT;
ALTER TABLE content_generations ALTER COLUMN type TYPE "ContentType" USING type::text::"ContentType";
ALTER TABLE content_generations ALTER COLUMN status DROP DEFAULT;
ALTER TABLE content_generations ALTER COLUMN status TYPE "GenerationStatus" USING status::text::"GenerationStatus";
ALTER TABLE content_generations ALTER COLUMN status SET DEFAULT 'PENDING'::"GenerationStatus";
ALTER TABLE email_queue ALTER COLUMN status DROP DEFAULT;
ALTER TABLE email_queue ALTER COLUMN status TYPE "EmailStatus" USING status::text::"EmailStatus";
ALTER TABLE email_queue ALTER COLUMN status SET DEFAULT 'PENDING'::"EmailStatus";

ALTER TABLE agent_executions ADD COLUMN IF NOT EXISTS updated_at TIMESTAMP NOT NULL DEFAULT NOW();
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS metadata JSONB;
ALTER TABLE webhook_events ADD COLUMN IF NOT EXISTS user_id UUID REFERENCES users(id) ON DELETE SET NULL;
CREATE INDEX IF NOT EXISTS idx_webhook_events_user_id ON webhook_events(user_id);

CREATE TABLE IF NOT EXISTS announcements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  title VARCHAR(255) NOT NULL,
  content TEXT NOT NULL,
  type VARCHAR(50) NOT NULL DEFAULT 'info',
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  start_date TIMESTAMP NOT NULL,
  end_date TIMESTAMP,
  created_by UUID NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_announcements_is_active ON announcements(is_active);
CREATE INDEX IF NOT EXISTS idx_announcements_dates ON announcements(start_date, end_date);
