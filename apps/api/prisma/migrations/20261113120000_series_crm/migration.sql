ALTER TABLE "parties" ADD COLUMN IF NOT EXISTS "code" TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS "parties_company_id_code_key" ON "parties"("company_id", "code");

CREATE TABLE IF NOT EXISTS "master_series" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "series_key" TEXT NOT NULL,
  "prefix" TEXT NOT NULL,
  "next_number" INTEGER NOT NULL DEFAULT 1,
  "padding" INTEGER NOT NULL DEFAULT 4,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "master_series_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "master_series_company_id_series_key_key" ON "master_series"("company_id", "series_key");
ALTER TABLE "master_series" ADD CONSTRAINT "master_series_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "crm_leads" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "number" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "company_name" TEXT,
  "phone" TEXT,
  "email" TEXT,
  "source" TEXT,
  "status" TEXT NOT NULL DEFAULT 'NEW',
  "value" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "notes" TEXT,
  "extra" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "crm_leads_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "crm_leads_company_id_number_key" ON "crm_leads"("company_id", "number");
CREATE INDEX IF NOT EXISTS "crm_leads_company_id_status_idx" ON "crm_leads"("company_id", "status");
ALTER TABLE "crm_leads" ADD CONSTRAINT "crm_leads_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "crm_opportunities" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "lead_id" TEXT,
  "number" TEXT NOT NULL,
  "title" TEXT NOT NULL,
  "stage" TEXT NOT NULL DEFAULT 'QUALIFY',
  "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
  "close_date" DATE,
  "notes" TEXT,
  "extra" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "crm_opportunities_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "crm_opportunities_company_id_number_key" ON "crm_opportunities"("company_id", "number");
CREATE INDEX IF NOT EXISTS "crm_opportunities_company_id_stage_idx" ON "crm_opportunities"("company_id", "stage");
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_opportunities" ADD CONSTRAINT "crm_opportunities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "crm_tickets" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "lead_id" TEXT,
  "number" TEXT NOT NULL,
  "subject" TEXT NOT NULL,
  "priority" TEXT NOT NULL DEFAULT 'MEDIUM',
  "status" TEXT NOT NULL DEFAULT 'OPEN',
  "notes" TEXT,
  "extra" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "crm_tickets_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX IF NOT EXISTS "crm_tickets_company_id_number_key" ON "crm_tickets"("company_id", "number");
CREATE INDEX IF NOT EXISTS "crm_tickets_company_id_status_idx" ON "crm_tickets"("company_id", "status");
ALTER TABLE "crm_tickets" ADD CONSTRAINT "crm_tickets_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_tickets" ADD CONSTRAINT "crm_tickets_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;

CREATE TABLE IF NOT EXISTS "crm_activities" (
  "id" TEXT NOT NULL,
  "company_id" TEXT NOT NULL,
  "lead_id" TEXT,
  "type" TEXT NOT NULL DEFAULT 'NOTE',
  "subject" TEXT NOT NULL,
  "due_at" TIMESTAMP(3),
  "done_at" TIMESTAMP(3),
  "notes" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "crm_activities_pkey" PRIMARY KEY ("id")
);
CREATE INDEX IF NOT EXISTS "crm_activities_company_id_lead_id_idx" ON "crm_activities"("company_id", "lead_id");
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "crm_activities" ADD CONSTRAINT "crm_activities_lead_id_fkey" FOREIGN KEY ("lead_id") REFERENCES "crm_leads"("id") ON DELETE SET NULL ON UPDATE CASCADE;
