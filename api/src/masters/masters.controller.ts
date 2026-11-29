import { Body, Controller, Get, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { MaterialsService } from './materials.service';
import { PartiesService } from './parties.service';
import { Can, Ctx } from '../auth/decorators';
import type { RequestContext } from '../common/types';

@Controller('materials')
export class MaterialsController {
  constructor(private readonly service: MaterialsService) {}

  @Get()
  @Can('materials.view')
  list(@Query() q: Record<string, unknown>) {
    return this.service.list(q);
  }

  @Get(':id')
  @Can('materials.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.get(id);
  }

  @Get(':id/movements')
  @Can('inventory.view')
  movements(@Param('id', ParseUUIDPipe) id: string, @Query() q: Record<string, unknown>) {
    return this.service.movements(id, q);
  }

  @Post()
  @Can('materials.create')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.create(ctx, input);
  }

  @Patch(':id')
  @Can('materials.edit')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.update(ctx, id, input);
  }
}

@Controller('suppliers')
export class SuppliersController {
  constructor(private readonly service: PartiesService) {}

  @Get()
  @Can('suppliers.view')
  list(@Query() q: Record<string, unknown>) {
    return this.service.listSuppliers(q);
  }

  @Get(':id')
  @Can('suppliers.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getSupplier(id);
  }

  @Post()
  @Can('suppliers.create')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.createSupplier(ctx, input);
  }

  @Patch(':id')
  @Can('suppliers.edit')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.updateSupplier(ctx, id, input);
  }
}

@Controller('customers')
export class CustomersController {
  constructor(private readonly service: PartiesService) {}

  @Get()
  @Can('customers.view')
  list(@Query() q: Record<string, unknown>) {
    return this.service.listCustomers(q);
  }

  @Get(':id')
  @Can('customers.view')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.service.getCustomer(id);
  }

  @Post()
  @Can('customers.create')
  create(@Ctx() ctx: RequestContext, @Body() input: unknown) {
    return this.service.createCustomer(ctx, input);
  }

  @Patch(':id')
  @Can('customers.edit')
  update(@Ctx() ctx: RequestContext, @Param('id', ParseUUIDPipe) id: string, @Body() input: unknown) {
    return this.service.updateCustomer(ctx, id, input);
  }
}
