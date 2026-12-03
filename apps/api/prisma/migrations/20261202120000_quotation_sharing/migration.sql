-- AlterTable
ALTER TABLE "quotations" ADD COLUMN     "responded_at" TIMESTAMP(3),
ADD COLUMN     "response" TEXT,
ADD COLUMN     "response_by" TEXT,
ADD COLUMN     "response_note" TEXT,
ADD COLUMN     "sent_at" TIMESTAMP(3),
ADD COLUMN     "share_token" TEXT,
ADD COLUMN     "viewed_at" TIMESTAMP(3);

-- CreateIndex
CREATE UNIQUE INDEX "quotations_share_token_key" ON "quotations"("share_token");

