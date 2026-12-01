-- AlterTable
ALTER TABLE "gate_entries" ADD COLUMN     "deduction_kg" DECIMAL(18,3),
ADD COLUMN     "first_weigh_by_id" TEXT,
ADD COLUMN     "first_weight" DECIMAL(18,3),
ADD COLUMN     "first_weight_at" TIMESTAMP(3),
ADD COLUMN     "gross_weight" DECIMAL(18,3),
ADD COLUMN     "net_weight" DECIMAL(18,3),
ADD COLUMN     "office_at" TIMESTAMP(3),
ADD COLUMN     "office_by_id" TEXT,
ADD COLUMN     "office_remarks" TEXT,
ADD COLUMN     "release_reason" TEXT,
ADD COLUMN     "result_id" TEXT,
ADD COLUMN     "result_number" TEXT,
ADD COLUMN     "result_type" TEXT,
ADD COLUMN     "second_weigh_by_id" TEXT,
ADD COLUMN     "second_weight" DECIMAL(18,3),
ADD COLUMN     "second_weight_at" TIMESTAMP(3),
ADD COLUMN     "stage" TEXT,
ADD COLUMN     "tare_weight" DECIMAL(18,3),
ADD COLUMN     "warehouse_id" TEXT,
ADD COLUMN     "weigh_slip_no" TEXT,
ADD COLUMN     "weighment_required" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "gate_entry_lines" (
    "id" TEXT NOT NULL,
    "entry_id" TEXT NOT NULL,
    "product_id" TEXT NOT NULL,
    "order_line_id" TEXT,
    "expected_qty" DECIMAL(18,3) NOT NULL,
    "actual_qty" DECIMAL(18,3),
    "rate" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "by_weight" BOOLEAN NOT NULL DEFAULT false,
    "uom_code" TEXT,

    CONSTRAINT "gate_entry_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gate_entries_company_id_stage_idx" ON "gate_entries"("company_id", "stage");

-- AddForeignKey
ALTER TABLE "gate_entry_lines" ADD CONSTRAINT "gate_entry_lines_entry_id_fkey" FOREIGN KEY ("entry_id") REFERENCES "gate_entries"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_entry_lines" ADD CONSTRAINT "gate_entry_lines_product_id_fkey" FOREIGN KEY ("product_id") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

