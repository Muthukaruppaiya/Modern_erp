-- AlterTable
ALTER TABLE "grn_lines" ADD COLUMN     "batch_no" TEXT,
ADD COLUMN     "expiry_date" DATE,
ADD COLUMN     "mfg_date" DATE,
ADD COLUMN     "serial_nos" JSONB;

-- AlterTable
ALTER TABLE "journal_entries" ADD COLUMN     "branch_id" TEXT;

-- AlterTable
ALTER TABLE "journal_lines" ADD COLUMN     "cost_centre_id" TEXT;

-- AlterTable
ALTER TABLE "parties" ADD COLUMN     "tds_section_id" TEXT;

-- AlterTable
ALTER TABLE "products" ADD COLUMN     "has_expiry" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "qc_params" JSONB,
ADD COLUMN     "qc_required" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "shelf_life_days" INTEGER,
ADD COLUMN     "tracking_mode" TEXT NOT NULL DEFAULT 'NONE';

-- AlterTable
ALTER TABLE "purchase_invoices" ADD COLUMN     "cost_centre_id" TEXT,
ADD COLUMN     "tcs_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tcs_rate" DECIMAL(6,3) NOT NULL DEFAULT 0,
ADD COLUMN     "tds_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tds_rate" DECIMAL(6,3) NOT NULL DEFAULT 0,
ADD COLUMN     "tds_section_id" TEXT;

-- AlterTable
ALTER TABLE "purchase_return_lines" ADD COLUMN     "batch_no" TEXT,
ADD COLUMN     "serial_nos" JSONB;

-- AlterTable
ALTER TABLE "sales_invoice_lines" ADD COLUMN     "batch_no" TEXT,
ADD COLUMN     "serial_nos" JSONB;

-- AlterTable
ALTER TABLE "sales_invoices" ADD COLUMN     "cost_centre_id" TEXT,
ADD COLUMN     "tcs_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "tcs_rate" DECIMAL(6,3) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "sales_return_lines" ADD COLUMN     "batch_no" TEXT,
ADD COLUMN     "serial_nos" JSONB;

-- AlterTable
ALTER TABLE "stock_adjustment_lines" ADD COLUMN     "batch_no" TEXT,
ADD COLUMN     "expiry_date" DATE,
ADD COLUMN     "mfg_date" DATE,
ADD COLUMN     "serial_nos" JSONB;

-- AlterTable
ALTER TABLE "stock_ledger" ADD COLUMN     "value" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "stock_transfer_lines" ADD COLUMN     "batch_no" TEXT,
ADD COLUMN     "serial_nos" JSONB;

-- AlterTable
ALTER TABLE "warehouse_stock" ADD COLUMN     "avg_cost" DECIMAL(18,4) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "stock_lots" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "batch_no" TEXT,
    "serial_no" TEXT,
    "mfg_date" DATE,
    "expiry_date" DATE,
    "unit_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "qty_in" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qty_on_hand" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "qc_status" TEXT NOT NULL DEFAULT 'ACCEPTED',
    "source_type" TEXT NOT NULL,
    "source_id" TEXT,
    "received_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_lots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_lot_moves" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "lot_id" TEXT NOT NULL,
    "qty_delta" DECIMAL(18,3) NOT NULL,
    "unit_cost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "ref_type" TEXT NOT NULL,
    "ref_id" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_lot_moves_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_inspections" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "source_type" TEXT NOT NULL,
    "source_id" TEXT NOT NULL,
    "source_number" TEXT,
    "party_id" TEXT,
    "product_id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "lot_id" TEXT,
    "batch_no" TEXT,
    "qty" DECIMAL(18,3) NOT NULL,
    "accepted_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "rejected_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "params" JSONB,
    "remarks" TEXT,
    "inspected_by_id" TEXT,
    "inspected_at" TIMESTAMP(3),
    "return_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qc_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "cost_centres" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "notes" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "cost_centres_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budgets" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "fy_code" TEXT NOT NULL,
    "start_date" DATE NOT NULL,
    "branch_id" TEXT,
    "cost_centre_id" TEXT,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_lines" (
    "id" TEXT NOT NULL,
    "budget_id" TEXT NOT NULL,
    "account_id" TEXT NOT NULL,
    "months" JSONB NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "budget_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tds_sections" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "rate_individual" DECIMAL(6,3) NOT NULL,
    "rate_other" DECIMAL(6,3) NOT NULL,
    "rate_no_pan" DECIMAL(6,3) NOT NULL,
    "threshold_single" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "threshold_annual" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "on_excess" BOOLEAN NOT NULL DEFAULT false,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "tds_sections_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_lots_company_id_product_id_warehouse_id_idx" ON "stock_lots"("company_id", "product_id", "warehouse_id");

-- CreateIndex
CREATE INDEX "stock_lots_company_id_expiry_date_idx" ON "stock_lots"("company_id", "expiry_date");

-- CreateIndex
CREATE UNIQUE INDEX "stock_lots_company_id_product_id_serial_no_key" ON "stock_lots"("company_id", "product_id", "serial_no");

-- CreateIndex
CREATE INDEX "stock_lot_moves_company_id_ref_type_ref_id_idx" ON "stock_lot_moves"("company_id", "ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "stock_lot_moves_lot_id_idx" ON "stock_lot_moves"("lot_id");

-- CreateIndex
CREATE INDEX "qc_inspections_company_id_status_idx" ON "qc_inspections"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "qc_inspections_company_id_number_key" ON "qc_inspections"("company_id", "number");

-- CreateIndex
CREATE UNIQUE INDEX "cost_centres_company_id_code_key" ON "cost_centres"("company_id", "code");

-- CreateIndex
CREATE INDEX "budgets_company_id_idx" ON "budgets"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "budget_lines_budget_id_account_id_key" ON "budget_lines"("budget_id", "account_id");

-- CreateIndex
CREATE UNIQUE INDEX "tds_sections_company_id_code_key" ON "tds_sections"("company_id", "code");

-- CreateIndex
CREATE INDEX "journal_entries_company_id_branch_id_idx" ON "journal_entries"("company_id", "branch_id");

-- CreateIndex
CREATE INDEX "journal_lines_company_id_cost_centre_id_idx" ON "journal_lines"("company_id", "cost_centre_id");

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lots" ADD CONSTRAINT "stock_lots_warehouse_id_fkey" FOREIGN KEY ("warehouse_id") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_lot_moves" ADD CONSTRAINT "stock_lot_moves_lot_id_fkey" FOREIGN KEY ("lot_id") REFERENCES "stock_lots"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "qc_inspections" ADD CONSTRAINT "qc_inspections_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_lines" ADD CONSTRAINT "budget_lines_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------- Backfill existing data
-- Warehouses without a branch belong to the head office.
UPDATE "warehouses" w SET "branch_id" = b."id"
FROM "branches" b
WHERE w."branch_id" IS NULL AND b."company_id" = w."company_id" AND b."is_head_office" = true;

-- Legacy stock movements valued at the product purchase price (the previous valuation basis).
UPDATE "stock_ledger" l SET "value" = ROUND(l."qty_delta" * p."purchase_price", 2)
FROM "products" p WHERE p."id" = l."product_id";

UPDATE "warehouse_stock" ws SET "avg_cost" = p."purchase_price"
FROM "products" p WHERE p."id" = ws."product_id";

-- Existing stock becomes one OPENING lot per warehouse/product so FIFO and batches start from today's balance.
INSERT INTO "stock_lots" ("id", "company_id", "product_id", "warehouse_id", "batch_no", "unit_cost", "qty_in", "qty_on_hand", "qc_status", "source_type", "received_at", "updated_at")
SELECT gen_random_uuid(), p."company_id", ws."product_id", ws."warehouse_id", NULL, p."purchase_price", ws."qty_on_hand", ws."qty_on_hand", 'ACCEPTED', 'OPENING', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
FROM "warehouse_stock" ws JOIN "products" p ON p."id" = ws."product_id"
WHERE ws."qty_on_hand" > 0;

-- Tracking flags that were captured as free-form product fields become real settings.
UPDATE "products" SET "tracking_mode" = 'SERIAL' WHERE lower(coalesce("extra"->>'serialTracked', '')) IN ('yes', 'true', 'y');
UPDATE "products" SET "tracking_mode" = 'BATCH' WHERE "tracking_mode" = 'NONE' AND lower(coalesce("extra"->>'batchTracked', '')) IN ('yes', 'true', 'y');
UPDATE "products" SET "has_expiry" = true WHERE lower(coalesce("extra"->>'expiryRequired', '')) IN ('yes', 'true', 'y');
UPDATE "products" SET "shelf_life_days" = ("extra"->>'shelfLifeDays')::int WHERE coalesce("extra"->>'shelfLifeDays', '') ~ '^[0-9]{1,5}$';

-- Ledger entries of trade documents take the branch of the document's warehouse.
UPDATE "journal_entries" j SET "branch_id" = w."branch_id" FROM "sales_invoices" d JOIN "warehouses" w ON w."id" = d."warehouse_id" WHERE j."ref_type" = 'SALES_INVOICE' AND j."ref_id" = d."id";
UPDATE "journal_entries" j SET "branch_id" = w."branch_id" FROM "sales_returns" d JOIN "warehouses" w ON w."id" = d."warehouse_id" WHERE j."ref_type" = 'SALES_RETURN' AND j."ref_id" = d."id";
UPDATE "journal_entries" j SET "branch_id" = w."branch_id" FROM "purchase_invoices" d JOIN "warehouses" w ON w."id" = d."warehouse_id" WHERE j."ref_type" = 'PURCHASE_INVOICE' AND j."ref_id" = d."id";
UPDATE "journal_entries" j SET "branch_id" = w."branch_id" FROM "purchase_returns" d JOIN "warehouses" w ON w."id" = d."warehouse_id" WHERE j."ref_type" = 'PURCHASE_RETURN' AND j."ref_id" = d."id";
