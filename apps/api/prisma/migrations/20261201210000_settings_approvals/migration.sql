-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "settings" JSONB;

-- AlterTable
ALTER TABLE "purchase_orders" ADD COLUMN     "approval_note" TEXT,
ADD COLUMN     "approval_status" TEXT,
ADD COLUMN     "approved_at" TIMESTAMP(3),
ADD COLUMN     "approved_by_id" TEXT;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "password_changed_at" TIMESTAMP(3);

