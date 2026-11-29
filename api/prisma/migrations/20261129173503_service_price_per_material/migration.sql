/*
  Warnings:

  - Added the required column `materialId` to the `ServicePrice` table without a default value. This is not possible if the table is not empty.

*/
-- DropIndex
DROP INDEX "ServicePrice_serviceType_effectiveFrom_idx";

-- AlterTable
ALTER TABLE "OperationInput" ADD COLUMN     "pricePerTon" DECIMAL(18,2),
ADD COLUMN     "serviceFee" DECIMAL(18,2);

-- AlterTable
ALTER TABLE "ServicePrice" ADD COLUMN     "materialId" UUID NOT NULL,
ALTER COLUMN "pricePerTon" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "ServicePrice_materialId_serviceType_effectiveFrom_idx" ON "ServicePrice"("materialId", "serviceType", "effectiveFrom");

-- AddForeignKey
ALTER TABLE "ServicePrice" ADD CONSTRAINT "ServicePrice_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
