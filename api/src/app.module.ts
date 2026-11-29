import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { PrismaModule } from './prisma/prisma.module';
import { AuthController } from './auth/auth.controller';
import { AuthService } from './auth/auth.service';
import { AuthGuard } from './auth/auth.guard';
import { AuditService } from './audit/audit.service';
import { AuditController } from './audit/audit.controller';
import { LedgerService } from './inventory/ledger.service';
import { InventoryService } from './inventory/inventory.service';
import { InventoryController } from './inventory/inventory.controller';
import { CashService } from './cash/cash.service';
import { CashController } from './cash/cash.controller';
import { MaterialsService } from './masters/materials.service';
import { PartiesService } from './masters/parties.service';
import { CustomersController, MaterialsController, SuppliersController } from './masters/masters.controller';
import { PurchasesService } from './purchases/purchases.service';
import { PurchasesController } from './purchases/purchases.controller';
import { SalesService } from './sales/sales.service';
import { SalesController } from './sales/sales.controller';
import { SettingsController } from './settings/settings.controller';
import { ServicePricesService } from './settings/service-prices.service';
import { RolesController, UsersController } from './users/users.controller';
import { DashboardController } from './dashboard/dashboard.controller';
import { HealthController } from './health.controller';
import { PaymentsService } from './cash/payments.service';
import { GeneralSettingsController, OwnerCashController, PaymentsController } from './cash/payments.controller';
import { WagesController } from './reports/wages.controller';
import { OperatingController } from './reports/operating.controller';
import { ReportsController } from './reports/reports.controller';
import { ReportsService } from './reports/reports.service';
import { ProcessingService } from './processing/processing.service';
import { ProcessingController } from './processing/processing.controller';

@Module({
  imports: [PrismaModule],
  controllers: [
    HealthController,
    AuthController,
    AuditController,
    MaterialsController,
    SuppliersController,
    CustomersController,
    InventoryController,
    PurchasesController,
    SalesController,
    ProcessingController,
    PaymentsController,
    GeneralSettingsController,
    OwnerCashController,
    WagesController,
    OperatingController,
    ReportsController,
    CashController,
    SettingsController,
    UsersController,
    RolesController,
    DashboardController,
  ],
  providers: [
    { provide: APP_GUARD, useClass: AuthGuard },
    AuthService,
    AuditService,
    LedgerService,
    InventoryService,
    CashService,
    MaterialsService,
    PartiesService,
    PurchasesService,
    SalesService,
    ProcessingService,
    ServicePricesService,
    PaymentsService,
    ReportsService,
  ],
})
export class AppModule {}
