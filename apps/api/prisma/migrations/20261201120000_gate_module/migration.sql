-- CreateTable
CREATE TABLE "gate_entries" (
    "id" TEXT NOT NULL,
    "company_id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "purpose" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'IN',
    "gate" TEXT,
    "vehicle_no" TEXT,
    "vehicle_type" TEXT,
    "transporter" TEXT,
    "driver_name" TEXT,
    "driver_phone" TEXT,
    "driver_license" TEXT,
    "visitor_name" TEXT,
    "visitor_company" TEXT,
    "visitor_phone" TEXT,
    "person_to_meet" TEXT,
    "persons_count" INTEGER NOT NULL DEFAULT 1,
    "id_proof_type" TEXT,
    "id_proof_no" TEXT,
    "party_id" TEXT,
    "ref_type" TEXT,
    "ref_id" TEXT,
    "ref_number" TEXT,
    "party_doc_no" TEXT,
    "eway_bill_no" TEXT,
    "lr_no" TEXT,
    "seal_no" TEXT,
    "material" TEXT,
    "packages" INTEGER,
    "weight_in" DECIMAL(18,3),
    "weight_out" DECIMAL(18,3),
    "in_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "out_at" TIMESTAMP(3),
    "in_by_id" TEXT,
    "out_by_id" TEXT,
    "in_remarks" TEXT,
    "out_remarks" TEXT,
    "cancel_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "gate_entries_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "gate_entries_company_id_status_idx" ON "gate_entries"("company_id", "status");

-- CreateIndex
CREATE INDEX "gate_entries_company_id_in_at_idx" ON "gate_entries"("company_id", "in_at");

-- CreateIndex
CREATE INDEX "gate_entries_company_id_vehicle_no_idx" ON "gate_entries"("company_id", "vehicle_no");

-- CreateIndex
CREATE UNIQUE INDEX "gate_entries_company_id_number_key" ON "gate_entries"("company_id", "number");

-- AddForeignKey
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "gate_entries" ADD CONSTRAINT "gate_entries_party_id_fkey" FOREIGN KEY ("party_id") REFERENCES "parties"("id") ON DELETE SET NULL ON UPDATE CASCADE;

