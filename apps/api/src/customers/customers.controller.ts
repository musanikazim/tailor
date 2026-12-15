import { Body, Controller, Get, HttpCode, Param, Patch, Post, Query } from '@nestjs/common';
import type { CustomerCreate, CustomerUpdate } from '@tailor/contract';
import { CurrentUser, Idempotent, RequestId, RequirePermissions } from '../common/decorators.js';
import type { PageQuery } from '../common/pagination.js';
import type { ShopPrincipal } from '../common/principal.js';
import { CustomersService } from './customers.service.js';

@Controller('customers')
export class CustomersController {
  constructor(private readonly customers: CustomersService) {}

  @Get()
  @RequirePermissions('customers.view')
  list(@Query() query: PageQuery & { q?: string }, @CurrentUser() principal: ShopPrincipal) {
    return this.customers.list(principal, query);
  }

  @Post()
  @RequirePermissions('customers.create')
  @Idempotent()
  create(
    @Body() body: CustomerCreate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.customers.create(body, { principal, requestId });
  }

  @Get(':id')
  @RequirePermissions('customers.view')
  get(@Param('id') id: string, @CurrentUser() principal: ShopPrincipal) {
    return this.customers.get(principal, id);
  }

  @Patch(':id')
  @RequirePermissions('customers.edit')
  update(
    @Param('id') id: string,
    @Body() body: CustomerUpdate,
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.customers.update(id, body, { principal, requestId });
  }

  @Post(':id/merge')
  @RequirePermissions('customers.merge')
  @HttpCode(200)
  merge(
    @Param('id') id: string,
    @Body() body: { sourceId: string; reason: string },
    @CurrentUser() principal: ShopPrincipal,
    @RequestId() requestId: string,
  ) {
    return this.customers.merge(id, body.sourceId, body.reason, { principal, requestId });
  }
}
