-- AlterTable
ALTER TABLE "grn_lines" ADD COLUMN     "bin_id" TEXT;

-- AlterTable
ALTER TABLE "stock_adjustment_lines" ADD COLUMN     "bin_id" TEXT;

-- AlterTable
ALTER TABLE "stock_lots" ADD COLUMN     "bin_id" TEXT;

-- AlterTable
ALTER TABLE "stock_transfer_lines" ADD COLUMN     "bin_id" TEXT;

-- CreateTable
CREATE TABLE "storage_bins" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "warehouse_id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "storage_bins_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "storage_bins_company_id_idx" ON "storage_bins"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "storage_bins_warehouse_id_code_key" ON "storage_bins"("warehouse_id", "code");

-- CreateIndex
CREATE INDEX "stock_lots_bin_id_idx" ON "stock_lots"("bin_id");

