-- enterprise-ai-agent-platform/apps/api/prisma/migrations/20250210000000_add_appointments/migration.sql

CREATE TYPE "AppointmentStatus" AS ENUM ('SCHEDULED', 'CONFIRMED', 'CANCELLED', 'COMPLETED');

CREATE TABLE "appointments" (
  "id" UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL REFERENCES "users"("id") ON DELETE CASCADE,
  "contact_id" UUID REFERENCES "crm_contacts"("id") ON DELETE SET NULL,
  "title" VARCHAR(255) NOT NULL,
  "description" TEXT,
  "contact_name" VARCHAR(255),
  "contact_email" VARCHAR(255),
  "location" VARCHAR(255),
  "status" "AppointmentStatus" NOT NULL DEFAULT 'SCHEDULED',
  "start_time" TIMESTAMP(6) NOT NULL,
  "end_time" TIMESTAMP(6) NOT NULL,
  "created_at" TIMESTAMP(6) NOT NULL DEFAULT NOW(),
  "updated_at" TIMESTAMP(6) NOT NULL DEFAULT NOW()
);

CREATE INDEX "idx_appointments_user_id" ON "appointments"("user_id");
CREATE INDEX "idx_appointments_user_start" ON "appointments"("user_id", "start_time");
