-- AlterTable
ALTER TABLE "products" ADD COLUMN     "qc_template_id" TEXT;

-- AlterTable
ALTER TABLE "purchase_order_lines" ADD COLUMN     "qc_template_id" TEXT;

-- AlterTable
ALTER TABLE "purchase_returns" ADD COLUMN     "no_stock" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "qc_inspections" ADD COLUMN     "debit_note_id" TEXT,
ADD COLUMN     "deduction_amount" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "deduction_qty" DECIMAL(18,3) NOT NULL DEFAULT 0,
ADD COLUMN     "readings" JSONB,
ADD COLUMN     "template_id" TEXT,
ADD COLUMN     "template_name" TEXT,
ADD COLUMN     "unit_rate" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "qc_templates" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "qc_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "qc_template_params" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "seq" INTEGER NOT NULL DEFAULT 0,
    "name" TEXT NOT NULL,
    "unit" TEXT,
    "kind" TEXT NOT NULL DEFAULT 'NUMBER',
    "spec" TEXT,
    "min_value" DECIMAL(18,4),
    "max_value" DECIMAL(18,4),
    "reject_below" DECIMAL(18,4),
    "reject_above" DECIMAL(18,4),
    "deduct_method" TEXT NOT NULL DEFAULT 'NONE',
    "deduct_factor" DECIMAL(18,4) NOT NULL DEFAULT 1,
    "mandatory" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "qc_template_params_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "qc_templates_company_id_name_key" ON "qc_templates"("company_id", "name");

-- AddForeignKey
ALTER TABLE "qc_template_params" ADD CONSTRAINT "qc_template_params_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "qc_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

