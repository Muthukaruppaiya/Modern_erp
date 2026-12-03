-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "rfq_id" TEXT;

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "required_by" DATE,
    "requested_by_id" TEXT NOT NULL,
    "department" TEXT,
    "warehouse_id" TEXT,
    "branch_id" TEXT,
    "cost_centre_id" TEXT,
    "priority" TEXT NOT NULL DEFAULT 'NORMAL',
    "purpose" TEXT,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "estimated_total" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "levels_required" INTEGER NOT NULL DEFAULT 2,
    "levels_done" INTEGER NOT NULL DEFAULT 0,
    "submitted_at" TIMESTAMP(3),
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_lines" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "est_rate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "ordered_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pr_approvals" (
    "id" TEXT NOT NULL,
    "request_id" TEXT NOT NULL,
    "level" INTEGER NOT NULL,
    "level_name" TEXT NOT NULL,
    "user_id" TEXT NOT NULL,
    "user_name" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "note" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pr_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfqs" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "due_date" DATE,
    "status" TEXT NOT NULL DEFAULT 'DRAFT',
    "warehouse_id" TEXT,
    "terms" TEXT,
    "notes" TEXT,
    "created_by_id" TEXT,
    "award_note" TEXT,
    "awarded_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rfqs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfq_lines" (
    "id" TEXT NOT NULL,
    "rfq_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "qty" DECIMAL(18,3) NOT NULL,
    "pr_line_id" TEXT,
    "description" TEXT,
    "awarded_to" TEXT,

    CONSTRAINT "rfq_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfq_suppliers" (
    "id" TEXT NOT NULL,
    "rfq_id" TEXT NOT NULL,
    "party_id" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INVITED',
    "sent_at" TIMESTAMP(3),
    "quoted_at" TIMESTAMP(3),
    "quote_ref" TEXT,
    "valid_until" DATE,
    "delivery_days" INTEGER,
    "payment_terms_days" INTEGER,
    "freight" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "remarks" TEXT,
    "entered_by" TEXT,
    "po_id" TEXT,

    CONSTRAINT "rfq_suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rfq_quote_lines" (
    "id" TEXT NOT NULL,
    "rfq_supplier_id" TEXT NOT NULL,
    "rfq_line_id" TEXT NOT NULL,
    "rate" DECIMAL(18,2) NOT NULL,
    "discount_pct" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "tax_rate" DECIMAL(6,2) NOT NULL DEFAULT 18,
    "delivery_days" INTEGER,
    "remarks" TEXT,

    CONSTRAINT "rfq_quote_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "purchase_requests_company_id_status_idx" ON "purchase_requests"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_company_id_number_key" ON "purchase_requests"("company_id", "number");

-- CreateIndex
CREATE INDEX "pr_approvals_request_id_idx" ON "pr_approvals"("request_id");

-- CreateIndex
CREATE INDEX "rfqs_company_id_status_idx" ON "rfqs"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "rfqs_company_id_number_key" ON "rfqs"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_suppliers_token_key" ON "rfq_suppliers"("token");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_suppliers_rfq_id_party_id_key" ON "rfq_suppliers"("rfq_id", "party_id");

-- CreateIndex
CREATE UNIQUE INDEX "rfq_quote_lines_rfq_supplier_id_rfq_line_id_key" ON "rfq_quote_lines"("rfq_supplier_id", "rfq_line_id");

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pr_approvals" ADD CONSTRAINT "pr_approvals_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_lines" ADD CONSTRAINT "rfq_lines_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_suppliers" ADD CONSTRAINT "rfq_suppliers_rfq_id_fkey" FOREIGN KEY ("rfq_id") REFERENCES "rfqs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote_lines" ADD CONSTRAINT "rfq_quote_lines_rfq_supplier_id_fkey" FOREIGN KEY ("rfq_supplier_id") REFERENCES "rfq_suppliers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rfq_quote_lines" ADD CONSTRAINT "rfq_quote_lines_rfq_line_id_fkey" FOREIGN KEY ("rfq_line_id") REFERENCES "rfq_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

