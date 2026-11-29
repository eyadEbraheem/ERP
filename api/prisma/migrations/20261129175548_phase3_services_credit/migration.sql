-- AlterTable
ALTER TABLE "ProcessingOperation" ADD COLUMN     "billTotal" DECIMAL(18,2),
ADD COLUMN     "extraCharges" DECIMAL(18,2) NOT NULL DEFAULT 0,
ADD COLUMN     "paidTotal" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "PurchaseInvoice" ADD COLUMN     "paidTotal" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- AlterTable
ALTER TABLE "SalesInvoice" ADD COLUMN     "paidTotal" DECIMAL(18,2) NOT NULL DEFAULT 0;

-- CreateTable
CREATE TABLE "ServiceCharge" (
    "id" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,

    CONSTRAINT "ServiceCharge_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "ServiceCharge_operationId_lineNo_key" ON "ServiceCharge"("operationId", "lineNo");

-- AddForeignKey
ALTER TABLE "ServiceCharge" ADD CONSTRAINT "ServiceCharge_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProcessingOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE;
