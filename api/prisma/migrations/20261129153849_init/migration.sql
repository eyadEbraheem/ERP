-- CreateEnum
CREATE TYPE "MaterialType" AS ENUM ('RAW', 'PROCESSED', 'FINAL');

-- CreateEnum
CREATE TYPE "Unit" AS ENUM ('KG', 'TON');

-- CreateEnum
CREATE TYPE "DocStatus" AS ENUM ('ACTIVE', 'CANCELLED', 'REPLACED');

-- CreateEnum
CREATE TYPE "MachineType" AS ENUM ('SCREENER', 'GRINDER', 'MIXER');

-- CreateEnum
CREATE TYPE "ProcessType" AS ENUM ('SCREENING', 'GRINDING', 'MIXING');

-- CreateEnum
CREATE TYPE "MaterialSource" AS ENUM ('FACTORY', 'CUSTOMER');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('OPENING', 'PURCHASE', 'SALE', 'PROCESS_CONSUME', 'PROCESS_OUTPUT', 'ADJUSTMENT');

-- CreateEnum
CREATE TYPE "OperatingCostKind" AS ENUM ('DIESEL', 'OTHER');

-- CreateEnum
CREATE TYPE "CashDirection" AS ENUM ('IN', 'OUT');

-- CreateEnum
CREATE TYPE "CashCategory" AS ENUM ('SALE_RECEIPT', 'SERVICE_RECEIPT', 'PURCHASE_PAYMENT', 'WAGES', 'DIESEL', 'OTHER_OPERATING', 'OPENING', 'OWNER_DEPOSIT', 'OWNER_WITHDRAWAL');

-- CreateEnum
CREATE TYPE "PaymentDirection" AS ENUM ('IN', 'OUT');

-- CreateTable
CREATE TABLE "User" (
    "id" UUID NOT NULL,
    "username" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "roleId" UUID NOT NULL,
    "lastLoginAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Role" (
    "id" UUID NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Role_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Permission" (
    "code" TEXT NOT NULL,
    "module" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "Permission_pkey" PRIMARY KEY ("code")
);

-- CreateTable
CREATE TABLE "RolePermission" (
    "roleId" UUID NOT NULL,
    "permissionCode" TEXT NOT NULL,

    CONSTRAINT "RolePermission_pkey" PRIMARY KEY ("roleId","permissionCode")
);

-- CreateTable
CREATE TABLE "Session" (
    "id" UUID NOT NULL,
    "tokenHash" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ip" TEXT,
    "userAgent" TEXT,

    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "AuditLog" (
    "id" UUID NOT NULL,
    "userId" UUID,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "ip" TEXT,
    "occurredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "AuditLog_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Material" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "MaterialType" NOT NULL,
    "displayUnit" "Unit" NOT NULL DEFAULT 'KG',
    "minStockKg" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "currentQtyKg" DECIMAL(18,3) NOT NULL DEFAULT 0,
    "avgCostPerKg" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "lastMovementAt" TIMESTAMP(3),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Material_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Machine" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "type" "MachineType" NOT NULL,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Machine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Supplier" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Supplier_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Customer" (
    "id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "phone" TEXT,
    "address" TEXT,
    "notes" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Customer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ServicePrice" (
    "id" UUID NOT NULL,
    "serviceType" "ProcessType" NOT NULL,
    "pricePerTon" DECIMAL(18,2) NOT NULL,
    "effectiveFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ServicePrice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ExchangeRateReference" (
    "id" UUID NOT NULL,
    "rate" DECIMAL(18,6) NOT NULL,
    "enteredAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" UUID,
    "notes" TEXT,

    CONSTRAINT "ExchangeRateReference_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Setting" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "Setting_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "ReferenceCounter" (
    "prefix" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "last" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "ReferenceCounter_pkey" PRIMARY KEY ("prefix","year")
);

-- CreateTable
CREATE TABLE "IdempotencyKey" (
    "key" TEXT NOT NULL,
    "userId" UUID NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "IdempotencyKey_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "PurchaseInvoice" (
    "id" UUID NOT NULL,
    "refNo" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "supplierId" UUID NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "wages" DECIMAL(18,2),
    "exchangeRate" DECIMAL(18,6) NOT NULL,
    "usdEquivalent" DECIMAL(18,2) NOT NULL,
    "notes" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'ACTIVE',
    "replacesId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "PurchaseInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "PurchaseLine" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "materialId" UUID NOT NULL,
    "quantityKg" DECIMAL(18,3) NOT NULL,
    "displayUnit" "Unit" NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,
    "wageShare" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "unitCostPerKg" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "PurchaseLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesInvoice" (
    "id" UUID NOT NULL,
    "refNo" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "customerId" UUID NOT NULL,
    "subtotal" DECIMAL(18,2) NOT NULL,
    "wages" DECIMAL(18,2),
    "cogsTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "margin" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "exchangeRate" DECIMAL(18,6) NOT NULL,
    "usdEquivalent" DECIMAL(18,2) NOT NULL,
    "notes" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'ACTIVE',
    "replacesId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "SalesInvoice_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "SalesLine" (
    "id" UUID NOT NULL,
    "invoiceId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "materialId" UUID NOT NULL,
    "quantityKg" DECIMAL(18,3) NOT NULL,
    "displayUnit" "Unit" NOT NULL,
    "unitPrice" DECIMAL(18,2) NOT NULL,
    "lineTotal" DECIMAL(18,2) NOT NULL,
    "unitCostPerKg" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "costTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "margin" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "SalesLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ProcessingOperation" (
    "id" UUID NOT NULL,
    "refNo" TEXT NOT NULL,
    "type" "ProcessType" NOT NULL,
    "machineId" UUID NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "source" "MaterialSource" NOT NULL,
    "customerId" UUID,
    "durationMinutes" INTEGER NOT NULL DEFAULT 0,
    "inputQtyKg" DECIMAL(18,3) NOT NULL,
    "outputQtyKg" DECIMAL(18,3) NOT NULL,
    "lossQtyKg" DECIMAL(18,3) NOT NULL,
    "outputMaterialId" UUID,
    "inputCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "productionCost" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "outputCostPerKg" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "wagesTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "operatingTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,
    "pricePerTon" DECIMAL(18,2),
    "priceOverridden" BOOLEAN NOT NULL DEFAULT false,
    "serviceFee" DECIMAL(18,2),
    "serviceProfit" DECIMAL(18,2),
    "notes" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'ACTIVE',
    "replacesId" UUID,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "ProcessingOperation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperationInput" (
    "id" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "materialId" UUID,
    "customerMaterialName" TEXT,
    "quantityKg" DECIMAL(18,3) NOT NULL,
    "displayUnit" "Unit" NOT NULL,
    "unitCostPerKg" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "costTotal" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "OperationInput_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OperatingCost" (
    "id" UUID NOT NULL,
    "operationId" UUID NOT NULL,
    "kind" "OperatingCostKind" NOT NULL,
    "description" TEXT,
    "quantity" DECIMAL(18,3),
    "unitPrice" DECIMAL(18,2),
    "amount" DECIMAL(18,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "voided" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "OperatingCost_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "WageEntry" (
    "id" UUID NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "purchaseInvoiceId" UUID,
    "salesInvoiceId" UUID,
    "operationId" UUID,
    "voided" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "WageEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpeningBalance" (
    "id" UUID NOT NULL,
    "refNo" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "cashAmount" DECIMAL(18,2),
    "notes" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,
    "isDemo" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "OpeningBalance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OpeningBalanceLine" (
    "id" UUID NOT NULL,
    "openingId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "materialId" UUID NOT NULL,
    "quantityKg" DECIMAL(18,3) NOT NULL,
    "displayUnit" "Unit" NOT NULL,
    "unitCostPerKg" DECIMAL(18,6) NOT NULL,

    CONSTRAINT "OpeningBalanceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCount" (
    "id" UUID NOT NULL,
    "refNo" TEXT NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "StockCount_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockCountLine" (
    "id" UUID NOT NULL,
    "countId" UUID NOT NULL,
    "lineNo" INTEGER NOT NULL,
    "materialId" UUID NOT NULL,
    "systemQtyKg" DECIMAL(18,3) NOT NULL,
    "countedQtyKg" DECIMAL(18,3) NOT NULL,
    "diffKg" DECIMAL(18,3) NOT NULL,
    "unitCostPerKg" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "diffValue" DECIMAL(18,2) NOT NULL DEFAULT 0,

    CONSTRAINT "StockCountLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "StockMovement" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "materialId" UUID NOT NULL,
    "type" "MovementType" NOT NULL,
    "quantityKg" DECIMAL(18,3) NOT NULL,
    "unitCostPerKg" DECIMAL(18,6) NOT NULL,
    "totalCost" DECIMAL(18,2) NOT NULL,
    "qtyAfterKg" DECIMAL(18,3) NOT NULL,
    "avgCostAfter" DECIMAL(18,6) NOT NULL,
    "sourceKey" TEXT NOT NULL,
    "purchaseLineId" UUID,
    "salesLineId" UUID,
    "operationInputId" UUID,
    "outputOperationId" UUID,
    "openingLineId" UUID,
    "stockCountLineId" UUID,
    "reversesId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "StockMovement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "Payment" (
    "id" UUID NOT NULL,
    "direction" "PaymentDirection" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "paidAt" TIMESTAMP(3) NOT NULL,
    "purchaseInvoiceId" UUID,
    "salesInvoiceId" UUID,
    "operationId" UUID,
    "notes" TEXT,
    "voided" BOOLEAN NOT NULL DEFAULT false,
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "Payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "OwnerCashEntry" (
    "id" UUID NOT NULL,
    "refNo" TEXT NOT NULL,
    "direction" "CashDirection" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "notes" TEXT,
    "status" "DocStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" UUID NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cancelledById" UUID,
    "cancelledAt" TIMESTAMP(3),
    "cancelReason" TEXT,

    CONSTRAINT "OwnerCashEntry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CashTransaction" (
    "id" UUID NOT NULL,
    "seq" SERIAL NOT NULL,
    "occurredAt" TIMESTAMP(3) NOT NULL,
    "direction" "CashDirection" NOT NULL,
    "amount" DECIMAL(18,2) NOT NULL,
    "category" "CashCategory" NOT NULL,
    "description" TEXT,
    "sourceKey" TEXT NOT NULL,
    "paymentId" UUID,
    "wageEntryId" UUID,
    "operatingCostId" UUID,
    "ownerEntryId" UUID,
    "openingId" UUID,
    "reversesId" UUID,
    "createdById" UUID,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CashTransaction_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "User_username_key" ON "User"("username");

-- CreateIndex
CREATE UNIQUE INDEX "Role_code_key" ON "Role"("code");

-- CreateIndex
CREATE UNIQUE INDEX "Session_tokenHash_key" ON "Session"("tokenHash");

-- CreateIndex
CREATE INDEX "Session_userId_idx" ON "Session"("userId");

-- CreateIndex
CREATE INDEX "AuditLog_entity_entityId_idx" ON "AuditLog"("entity", "entityId");

-- CreateIndex
CREATE INDEX "AuditLog_occurredAt_idx" ON "AuditLog"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "Material_name_key" ON "Material"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Machine_name_key" ON "Machine"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Supplier_name_key" ON "Supplier"("name");

-- CreateIndex
CREATE UNIQUE INDEX "Customer_name_key" ON "Customer"("name");

-- CreateIndex
CREATE INDEX "ServicePrice_serviceType_effectiveFrom_idx" ON "ServicePrice"("serviceType", "effectiveFrom");

-- CreateIndex
CREATE INDEX "ExchangeRateReference_enteredAt_idx" ON "ExchangeRateReference"("enteredAt");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseInvoice_refNo_key" ON "PurchaseInvoice"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseInvoice_replacesId_key" ON "PurchaseInvoice"("replacesId");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_occurredAt_idx" ON "PurchaseInvoice"("occurredAt");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_supplierId_idx" ON "PurchaseInvoice"("supplierId");

-- CreateIndex
CREATE INDEX "PurchaseInvoice_status_idx" ON "PurchaseInvoice"("status");

-- CreateIndex
CREATE UNIQUE INDEX "PurchaseLine_invoiceId_lineNo_key" ON "PurchaseLine"("invoiceId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_refNo_key" ON "SalesInvoice"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "SalesInvoice_replacesId_key" ON "SalesInvoice"("replacesId");

-- CreateIndex
CREATE INDEX "SalesInvoice_occurredAt_idx" ON "SalesInvoice"("occurredAt");

-- CreateIndex
CREATE INDEX "SalesInvoice_customerId_idx" ON "SalesInvoice"("customerId");

-- CreateIndex
CREATE INDEX "SalesInvoice_status_idx" ON "SalesInvoice"("status");

-- CreateIndex
CREATE UNIQUE INDEX "SalesLine_invoiceId_lineNo_key" ON "SalesLine"("invoiceId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingOperation_refNo_key" ON "ProcessingOperation"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "ProcessingOperation_replacesId_key" ON "ProcessingOperation"("replacesId");

-- CreateIndex
CREATE INDEX "ProcessingOperation_occurredAt_idx" ON "ProcessingOperation"("occurredAt");

-- CreateIndex
CREATE INDEX "ProcessingOperation_type_source_idx" ON "ProcessingOperation"("type", "source");

-- CreateIndex
CREATE INDEX "ProcessingOperation_machineId_idx" ON "ProcessingOperation"("machineId");

-- CreateIndex
CREATE INDEX "ProcessingOperation_customerId_idx" ON "ProcessingOperation"("customerId");

-- CreateIndex
CREATE INDEX "ProcessingOperation_status_idx" ON "ProcessingOperation"("status");

-- CreateIndex
CREATE UNIQUE INDEX "OperationInput_operationId_lineNo_key" ON "OperationInput"("operationId", "lineNo");

-- CreateIndex
CREATE INDEX "OperatingCost_occurredAt_idx" ON "OperatingCost"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "WageEntry_purchaseInvoiceId_key" ON "WageEntry"("purchaseInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "WageEntry_salesInvoiceId_key" ON "WageEntry"("salesInvoiceId");

-- CreateIndex
CREATE UNIQUE INDEX "WageEntry_operationId_key" ON "WageEntry"("operationId");

-- CreateIndex
CREATE INDEX "WageEntry_occurredAt_idx" ON "WageEntry"("occurredAt");

-- CreateIndex
CREATE UNIQUE INDEX "OpeningBalance_refNo_key" ON "OpeningBalance"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "OpeningBalanceLine_openingId_lineNo_key" ON "OpeningBalanceLine"("openingId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "StockCount_refNo_key" ON "StockCount"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "StockCountLine_countId_lineNo_key" ON "StockCountLine"("countId", "lineNo");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_seq_key" ON "StockMovement"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_sourceKey_key" ON "StockMovement"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "StockMovement_reversesId_key" ON "StockMovement"("reversesId");

-- CreateIndex
CREATE INDEX "StockMovement_materialId_occurredAt_seq_idx" ON "StockMovement"("materialId", "occurredAt", "seq");

-- CreateIndex
CREATE INDEX "StockMovement_occurredAt_seq_idx" ON "StockMovement"("occurredAt", "seq");

-- CreateIndex
CREATE INDEX "StockMovement_type_idx" ON "StockMovement"("type");

-- CreateIndex
CREATE INDEX "Payment_paidAt_idx" ON "Payment"("paidAt");

-- CreateIndex
CREATE UNIQUE INDEX "OwnerCashEntry_refNo_key" ON "OwnerCashEntry"("refNo");

-- CreateIndex
CREATE UNIQUE INDEX "CashTransaction_seq_key" ON "CashTransaction"("seq");

-- CreateIndex
CREATE UNIQUE INDEX "CashTransaction_sourceKey_key" ON "CashTransaction"("sourceKey");

-- CreateIndex
CREATE UNIQUE INDEX "CashTransaction_reversesId_key" ON "CashTransaction"("reversesId");

-- CreateIndex
CREATE INDEX "CashTransaction_occurredAt_seq_idx" ON "CashTransaction"("occurredAt", "seq");

-- CreateIndex
CREATE INDEX "CashTransaction_category_idx" ON "CashTransaction"("category");

-- AddForeignKey
ALTER TABLE "User" ADD CONSTRAINT "User_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "Role"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "RolePermission" ADD CONSTRAINT "RolePermission_permissionCode_fkey" FOREIGN KEY ("permissionCode") REFERENCES "Permission"("code") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Session" ADD CONSTRAINT "Session_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "AuditLog" ADD CONSTRAINT "AuditLog_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT "PurchaseInvoice_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "Supplier"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseInvoice" ADD CONSTRAINT "PurchaseInvoice_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "PurchaseInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "PurchaseLine" ADD CONSTRAINT "PurchaseLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesInvoice" ADD CONSTRAINT "SalesInvoice_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLine" ADD CONSTRAINT "SalesLine_invoiceId_fkey" FOREIGN KEY ("invoiceId") REFERENCES "SalesInvoice"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "SalesLine" ADD CONSTRAINT "SalesLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingOperation" ADD CONSTRAINT "ProcessingOperation_machineId_fkey" FOREIGN KEY ("machineId") REFERENCES "Machine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingOperation" ADD CONSTRAINT "ProcessingOperation_customerId_fkey" FOREIGN KEY ("customerId") REFERENCES "Customer"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingOperation" ADD CONSTRAINT "ProcessingOperation_outputMaterialId_fkey" FOREIGN KEY ("outputMaterialId") REFERENCES "Material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ProcessingOperation" ADD CONSTRAINT "ProcessingOperation_replacesId_fkey" FOREIGN KEY ("replacesId") REFERENCES "ProcessingOperation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperationInput" ADD CONSTRAINT "OperationInput_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProcessingOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperationInput" ADD CONSTRAINT "OperationInput_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OperatingCost" ADD CONSTRAINT "OperatingCost_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProcessingOperation"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WageEntry" ADD CONSTRAINT "WageEntry_purchaseInvoiceId_fkey" FOREIGN KEY ("purchaseInvoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WageEntry" ADD CONSTRAINT "WageEntry_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "WageEntry" ADD CONSTRAINT "WageEntry_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProcessingOperation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningBalanceLine" ADD CONSTRAINT "OpeningBalanceLine_openingId_fkey" FOREIGN KEY ("openingId") REFERENCES "OpeningBalance"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "OpeningBalanceLine" ADD CONSTRAINT "OpeningBalanceLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_countId_fkey" FOREIGN KEY ("countId") REFERENCES "StockCount"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockCountLine" ADD CONSTRAINT "StockCountLine_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_materialId_fkey" FOREIGN KEY ("materialId") REFERENCES "Material"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_purchaseLineId_fkey" FOREIGN KEY ("purchaseLineId") REFERENCES "PurchaseLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_salesLineId_fkey" FOREIGN KEY ("salesLineId") REFERENCES "SalesLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_operationInputId_fkey" FOREIGN KEY ("operationInputId") REFERENCES "OperationInput"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_outputOperationId_fkey" FOREIGN KEY ("outputOperationId") REFERENCES "ProcessingOperation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_openingLineId_fkey" FOREIGN KEY ("openingLineId") REFERENCES "OpeningBalanceLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_stockCountLineId_fkey" FOREIGN KEY ("stockCountLineId") REFERENCES "StockCountLine"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "StockMovement" ADD CONSTRAINT "StockMovement_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "StockMovement"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_purchaseInvoiceId_fkey" FOREIGN KEY ("purchaseInvoiceId") REFERENCES "PurchaseInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_salesInvoiceId_fkey" FOREIGN KEY ("salesInvoiceId") REFERENCES "SalesInvoice"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_operationId_fkey" FOREIGN KEY ("operationId") REFERENCES "ProcessingOperation"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "Payment"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_wageEntryId_fkey" FOREIGN KEY ("wageEntryId") REFERENCES "WageEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_operatingCostId_fkey" FOREIGN KEY ("operatingCostId") REFERENCES "OperatingCost"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_ownerEntryId_fkey" FOREIGN KEY ("ownerEntryId") REFERENCES "OwnerCashEntry"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_openingId_fkey" FOREIGN KEY ("openingId") REFERENCES "OpeningBalance"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CashTransaction" ADD CONSTRAINT "CashTransaction_reversesId_fkey" FOREIGN KEY ("reversesId") REFERENCES "CashTransaction"("id") ON DELETE SET NULL ON UPDATE CASCADE;
